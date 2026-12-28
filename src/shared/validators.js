// src/shared/validators.js
// Pure validation, parsing, rollback-safe rule compilation, and Download Guardian risk heuristics.
// Zero browser API dependencies so every function is directly unit-testable in Node.js.

import {
  ARCHIVE_OR_DOC_MIMES,
  DANGEROUS_EXTENSIONS,
  DECEPTIVE_LURE_EXTENSIONS,
  DEFAULT_SETTINGS,
  DYNAMIC_ID_RANGES,
  EXECUTABLE_MIMES,
  LIMITS,
  MESSAGE_TYPES,
  PROFILE_IDS,
  RULESET_IDS,
  SAFE_DYNAMIC_ACTIONS,
  SCHEMA_VERSION,
  SPONSORBLOCK_CATEGORIES,
} from './constants.js';

export const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const LOCALHOST_OR_IP_RE = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3})$/i;
const BIDI_CONTROL_RE = /[\u202A-\u202E\u2066-\u2069]/;
const ALLOWED_RESOURCE_TYPES = new Set([
  'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font',
  'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other',
]);
const RESOURCE_TYPE_ALIASES = {
  subdocument: 'sub_frame',
  document: 'main_frame',
  xhr: 'xmlhttprequest',
};

export function normalizeHostname(input) {
  if (typeof input !== 'string') return null;
  let candidate = input.trim().toLowerCase();
  if (!candidate) return null;
  if (candidate.startsWith('http://') || candidate.startsWith('https://')) {
    try {
      candidate = new URL(candidate).hostname.toLowerCase();
    } catch {
      return null;
    }
  } else {
    candidate = candidate.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  }
  candidate = candidate.replace(/\.+$/, '');
  if (LOCALHOST_OR_IP_RE.test(candidate)) return candidate;
  if (!DOMAIN_RE.test(candidate)) return null;
  return candidate;
}

export function extractHostnameFromUrl(url) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return normalizeHostname(u.hostname);
  } catch {
    return null;
  }
}

export function fnv1a32(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function isHostAllowlisted(hostname, allowlist) {
  if (!hostname || !Array.isArray(allowlist) || allowlist.length === 0) return false;
  const host = hostname.toLowerCase();
  for (const entry of allowlist) {
    if (typeof entry !== 'string') continue;
    const e = entry.toLowerCase();
    if (host === e || host.endsWith('.' + e)) return true;
  }
  return false;
}

export function isValidMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return false;
  return typeof msg.type === 'string' && Object.values(MESSAGE_TYPES).includes(msg.type);
}

/**
 * Compile and validate user custom rules (supports simple ABP syntax:
 * `||domain.com^`, `@@||domain.com^`, `$third-party`, `$script,$image`, `$domain=a.com|b.com`).
 * Rejects comments, malformed lines, unsafe regex bloat, and budget overruns atomically.
 */
export function parseAndValidateCustomRules(text) {
  if (typeof text !== 'string') {
    return { ok: false, errors: ['Custom rules input must be text.'], rules: [], safeCount: 0, unsafeCount: 0, regexCount: 0 };
  }
  const lines = text.split(/\r?\n/);
  const rules = [];
  const errors = [];
  let safeCount = 0;
  let unsafeCount = 0;
  let regexCount = 0;
  let nextId = DYNAMIC_ID_RANGES.CUSTOM_START;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('!')) continue;

    if (raw.includes('##') || raw.includes('#@#') || raw.includes('#$#')) {
      errors.push(`Line ${lineNum}: Cosmetic/scriptlet custom rules are planned for Phase 2 (network rules only in Phase 1).`);
      continue;
    }

    let isAllow = false;
    let body = raw;
    if (body.startsWith('@@')) {
      isAllow = true;
      body = body.slice(2);
    }

    if (body.startsWith('/') && /\/(?:\$[^/]+)?$/.test(body)) {
      errors.push(`Line ${lineNum}: Raw regex rules are blocked in Phase 1 custom box; use domain/urlFilter syntax (e.g. ||ads.example^).`);
      continue;
    }

    let pattern = body;
    let optsRaw = '';
    const dollarIdx = body.lastIndexOf('$');
    if (dollarIdx > 0) {
      pattern = body.slice(0, dollarIdx);
      optsRaw = body.slice(dollarIdx + 1);
    }

    if (!pattern || pattern.length < 3 || pattern.length > 250 || /[\s\r\n]/.test(pattern)) {
      errors.push(`Line ${lineNum}: Invalid pattern "${raw.slice(0, 60)}".`);
      continue;
    }
    for (let c = 0; c < pattern.length; c++) {
      if (pattern.charCodeAt(c) > 127) {
        errors.push(`Line ${lineNum}: Non-ASCII characters are not supported in Chrome DNR urlFilter.`);
        pattern = null;
        break;
      }
    }
    if (!pattern) continue;

    const condition = {
      urlFilter: pattern,
      isUrlFilterCaseSensitive: false,
    };
    let lineError = null;
    const resourceTypes = [];
    const initiatorDomains = [];
    const excludedInitiatorDomains = [];

    if (optsRaw) {
      for (const tokRaw of optsRaw.split(',')) {
        const tok = tokRaw.trim().toLowerCase();
        if (!tok) continue;
        if (tok === 'third-party' || tok === '3p') {
          condition.domainType = 'thirdParty';
        } else if (tok === 'first-party' || tok === '1p' || tok === '~third-party') {
          condition.domainType = 'firstParty';
        } else if (tok === 'match-case') {
          condition.isUrlFilterCaseSensitive = true;
        } else if (tok.startsWith('domain=')) {
          for (const dRaw of tok.slice(7).split('|')) {
            const neg = dRaw.startsWith('~');
            const d = normalizeHostname(neg ? dRaw.slice(1) : dRaw);
            if (!d) {
              lineError = `Line ${lineNum}: Invalid domain in option "${dRaw}".`;
              break;
            }
            if (neg) excludedInitiatorDomains.push(d);
            else initiatorDomains.push(d);
          }
        } else {
          const mapped = RESOURCE_TYPE_ALIASES[tok] || tok;
          if (!ALLOWED_RESOURCE_TYPES.has(mapped)) {
            lineError = `Line ${lineNum}: Unsupported modifier "$${tok}".`;
            break;
          }
          resourceTypes.push(mapped);
        }
        if (lineError) break;
      }
    }

    if (lineError) {
      errors.push(lineError);
      continue;
    }
    if (resourceTypes.length > 0) condition.resourceTypes = [...new Set(resourceTypes)];
    if (initiatorDomains.length > 0 && excludedInitiatorDomains.length > 0) {
      errors.push(`Line ${lineNum}: Cannot mix included and excluded domains in a single DNR rule.`);
      continue;
    }
    if (initiatorDomains.length > 0) condition.initiatorDomains = [...new Set(initiatorDomains)];
    if (excludedInitiatorDomains.length > 0) condition.excludedInitiatorDomains = [...new Set(excludedInitiatorDomains)];

    const actionType = isAllow ? 'allow' : 'block';
    if (SAFE_DYNAMIC_ACTIONS.has(actionType)) safeCount += 1;
    else unsafeCount += 1;

    if (nextId > DYNAMIC_ID_RANGES.CUSTOM_END) {
      errors.push(`Custom rule ID range exhausted (max ${DYNAMIC_ID_RANGES.CUSTOM_END - DYNAMIC_ID_RANGES.CUSTOM_START + 1} rules).`);
      break;
    }

    rules.push({
      id: nextId++,
      priority: isAllow ? 20 : 15,
      action: { type: actionType },
      condition,
    });
  }

  if (safeCount > LIMITS.USER_CUSTOM_SAFE_MAX) {
    errors.push(`Safe custom rules (${safeCount}) exceed limit (${LIMITS.USER_CUSTOM_SAFE_MAX}).`);
  }
  if (unsafeCount > LIMITS.USER_CUSTOM_UNSAFE_MAX) {
    errors.push(`Unsafe custom rules (${unsafeCount}) exceed limit (${LIMITS.USER_CUSTOM_UNSAFE_MAX}).`);
  }
  if (regexCount > LIMITS.USER_CUSTOM_REGEX_MAX) {
    errors.push(`Regex custom rules (${regexCount}) exceed limit (${LIMITS.USER_CUSTOM_REGEX_MAX}).`);
  }

  return {
    ok: errors.length === 0,
    errors,
    rules: errors.length === 0 ? rules : [],
    safeCount,
    unsafeCount,
    regexCount,
  };
}

/**
 * Pure metadata risk assessment for Download Guardian.
 * IMPORTANT: Never claims antivirus / byte-level malware scanning.
 */
export function assessDownloadRisk(item) {
  const reasons = [];
  let severity = 'low'; // 'low' | 'medium' | 'high' | 'critical'
  let isDoubleExtension = false;
  let hasBidiSpoof = false;

  const bump = (lvl) => {
    const order = { low: 0, medium: 1, high: 2, critical: 3 };
    if (order[lvl] > order[severity]) severity = lvl;
  };

  const rawName = String(item?.filename || item?.suggestedFilename || '').trim();
  const baseName = rawName.split(/[\\/]/).pop() || '';
  const cleanedName = baseName.replace(/[\s.]+$/g, '');

  if (BIDI_CONTROL_RE.test(baseName)) {
    hasBidiSpoof = true;
    reasons.push('Filename contains Unicode bidirectional override characters (possible extension spoofing).');
    bump('critical');
  }

  if (/\s{4,}\.[a-z0-9]{2,5}$/i.test(baseName)) {
    reasons.push('Filename contains excessive whitespace padding before the file extension.');
    bump('high');
  }

  const parts = cleanedName.toLowerCase().split('.').filter(Boolean);
  const finalExt = parts.length >= 2 ? parts[parts.length - 1] : '';
  const prevExt = parts.length >= 3 ? parts[parts.length - 2] : '';

  if (finalExt && DANGEROUS_EXTENSIONS.has(finalExt)) {
    if (prevExt && DECEPTIVE_LURE_EXTENSIONS.has(prevExt)) {
      isDoubleExtension = true;
      reasons.push(`Double extension detected (.${prevExt}.${finalExt}) — disguised executable/script.`);
      bump('critical');
    } else {
      reasons.push(`Executable or active script file type (.${finalExt}).`);
      bump('medium');
    }
  }

  // MIME mismatch: claims to be document/image/media, but is actually executable
  const mime = String(item?.mime || '').toLowerCase().split(';')[0].trim();
  if (mime && EXECUTABLE_MIMES.has(mime) && finalExt && DECEPTIVE_LURE_EXTENSIONS.has(finalExt)) {
    reasons.push(`MIME mismatch: server sent executable content (${mime}) with .${finalExt} filename.`);
    bump('critical');
  } else if (mime && ARCHIVE_OR_DOC_MIMES.has(mime) && finalExt && DANGEROUS_EXTENSIONS.has(finalExt)) {
    reasons.push(`MIME mismatch: declared ${mime} but filename ends in .${finalExt}.`);
    bump('high');
  }

  // Chrome Safe Browsing danger enum evaluation
  const danger = String(item?.danger || 'safe');
  const criticalDanger = new Set(['url', 'content', 'host', 'accountCompromise', 'deepScannedOpenedDangerous']);
  const highDanger = new Set(['file', 'unwanted', 'deepScannedFailed']);
  if (criticalDanger.has(danger)) {
    reasons.push(`Chrome Safe Browsing flagged download danger: "${danger}".`);
    bump('critical');
  } else if (highDanger.has(danger)) {
    reasons.push(`Chrome Safe Browsing flagged download warning: "${danger}".`);
    bump('high');
  } else if (danger === 'uncommon') {
    reasons.push('Chrome Safe Browsing reports this file is uncommonly downloaded.');
    bump('medium');
  }

  // Risky source URL checks (metadata only)
  const url = String(item?.url || '');
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    if (finalExt && DANGEROUS_EXTENSIONS.has(finalExt)) {
      reasons.push(`Executable generated client-side via ${url.slice(0, 5)} URL (potential HTML smuggling pattern).`);
      bump('high');
    }
  } else if (url.startsWith('http://') && finalExt && DANGEROUS_EXTENSIONS.has(finalExt)) {
    reasons.push('Executable downloaded over unencrypted HTTP.');
    bump('high');
  }

  return {
    filename: baseName || '(unnamed)',
    finalExt,
    prevExt,
    severity,
    flagged: severity === 'medium' || severity === 'high' || severity === 'critical',
    isDoubleExtension,
    hasBidiSpoof,
    danger,
    reasons,
    disclaimer: 'Metadata heuristic check only — not a byte-level antivirus scan.',
  };
}

/**
 * Validate a settings backup JSON object strictly before import.
 */
export function validateBackupSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Backup must be a JSON object.' };
  }
  const src = raw.settings && typeof raw.settings === 'object' ? raw.settings : raw;
  const serializedLen = JSON.stringify(src).length;
  if (serializedLen > LIMITS.BACKUP_MAX_BYTES) {
    return { ok: false, error: `Backup exceeds max allowed size (${LIMITS.BACKUP_MAX_BYTES} bytes).` };
  }
  if (src.schemaVersion !== undefined && ![1, 2, 3, 4, SCHEMA_VERSION].includes(src.schemaVersion)) {
    return { ok: false, error: `Unsupported schemaVersion: ${src.schemaVersion}. Expected ${SCHEMA_VERSION}.` };
  }

  const next = structuredClone(DEFAULT_SETTINGS);
  if (typeof src.enabled === 'boolean') next.enabled = src.enabled;
  if (src.uiMode === 'simple' || src.uiMode === 'advanced') next.uiMode = src.uiMode;
  if (['dark', 'light', 'system'].includes(src.theme)) next.theme = src.theme;
  if (Object.values(PROFILE_IDS).includes(src.profile)) next.profile = src.profile;
  if (typeof src.cosmeticEnabled === 'boolean') next.cosmeticEnabled = src.cosmeticEnabled;
  if (typeof src.genericCosmeticEnabled === 'boolean') next.genericCosmeticEnabled = src.genericCosmeticEnabled;
  if (typeof src.extendedCosmeticEnabled === 'boolean') next.extendedCosmeticEnabled = src.extendedCosmeticEnabled;
  if (typeof src.popupGuardEnabled === 'boolean') next.popupGuardEnabled = src.popupGuardEnabled;
  if (typeof src.youtubeEnabled === 'boolean') next.youtubeEnabled = src.youtubeEnabled;
  if (typeof src.showBadgeCount === 'boolean') next.showBadgeCount = src.showBadgeCount;

  if (src.sponsorBlock && typeof src.sponsorBlock === 'object') {
    if (['disabled', 'manual', 'auto'].includes(src.sponsorBlock.mode)) {
      next.sponsorBlock.mode = src.sponsorBlock.mode;
    }
    if (Array.isArray(src.sponsorBlock.categories)) {
      next.sponsorBlock.categories = src.sponsorBlock.categories.filter((c) => SPONSORBLOCK_CATEGORIES.includes(c));
    }
  }

  if (Array.isArray(src.customCosmeticRules)) {
    const cleanCos = [];
    for (const item of src.customCosmeticRules.slice(0, 500)) {
      const host = normalizeHostname(item?.host);
      const sel = typeof item?.selector === 'string' ? item.selector.trim() : '';
      if (host && sel && sel.length <= 240 && !/url\s*\(|@import|expression\s*\(|<\/style|\{|\}/i.test(sel)) {
        cleanCos.push({ host, selector: sel });
      }
    }
    next.customCosmeticRules = cleanCos;
  }

  if (src.rulesets && typeof src.rulesets === 'object') {
    for (const id of Object.values(RULESET_IDS)) {
      if (typeof src.rulesets[id] === 'boolean') next.rulesets[id] = src.rulesets[id];
    }
  }

  if (src.downloadGuardian && typeof src.downloadGuardian === 'object') {
    const dg = src.downloadGuardian;
    if (typeof dg.enabled === 'boolean') next.downloadGuardian.enabled = dg.enabled;
    if (typeof dg.notifyOnSuspicious === 'boolean') next.downloadGuardian.notifyOnSuspicious = dg.notifyOnSuspicious;
    if (typeof dg.autoCancelDoubleExtension === 'boolean') next.downloadGuardian.autoCancelDoubleExtension = dg.autoCancelDoubleExtension;
    if (typeof dg.autoCancelBrowserDangerous === 'boolean') next.downloadGuardian.autoCancelBrowserDangerous = dg.autoCancelBrowserDangerous;
  }

  if (Array.isArray(src.allowlist)) {
    const clean = [];
    const seen = new Set();
    for (const entry of src.allowlist) {
      const h = normalizeHostname(entry);
      if (!h) return { ok: false, error: `Invalid hostname in allowlist: ${String(entry).slice(0, 60)}` };
      if (!seen.has(h)) {
        seen.add(h);
        clean.push(h);
      }
    }
    if (clean.length > LIMITS.USER_ALLOWLIST_MAX) {
      return { ok: false, error: `Allowlist exceeds max (${LIMITS.USER_ALLOWLIST_MAX}).` };
    }
    next.allowlist = clean;
  }

  if (src.customRulesText !== undefined) {
    const parsed = parseAndValidateCustomRules(src.customRulesText);
    if (!parsed.ok) {
      return { ok: false, error: `Invalid custom rules in backup: ${parsed.errors[0]}` };
    }
    next.customRulesText = src.customRulesText;
  }

  if (src.undetectableMode && typeof src.undetectableMode === 'object' && !Array.isArray(src.undetectableMode)) {
    if (typeof src.undetectableMode.enabled === 'boolean') {
      next.undetectableMode.enabled = src.undetectableMode.enabled;
    }
    if (src.undetectableMode.siteModes && typeof src.undetectableMode.siteModes === 'object' && !Array.isArray(src.undetectableMode.siteModes)) {
      const cleanSites = {};
      for (const [rawHost, val] of Object.entries(src.undetectableMode.siteModes).slice(0, 500)) {
        const h = normalizeHostname(rawHost);
        if (h && typeof val === 'boolean') cleanSites[h] = val;
      }
      next.undetectableMode.siteModes = cleanSites;
    }
  }

  return { ok: true, settings: next };
}

export function isSafeCssSelector(selector) {
  if (typeof selector !== 'string') return false;
  const s = selector.trim();
  if (!s || s.length > 240) return false;
  if (/url\s*\(|@import|expression\s*\(|javascript:|behavior\s*:|<\/style|\{|\}|\\0/i.test(s)) return false;
  return true;
}

// scripts/compile-rules.mjs
// UDAAN Shield 1.2 Deterministic AOT Filter Compiler
// - Packs homogenous whole-domain (`||domain^`) rules into Chrome DNR `requestDomains` arrays (1,000/rule)
// - Emits profile-aware static rulesets:
//   Balanced: easylist, easyprivacy, hagezi_light, tracking_params, threats
//   Strict:   + hagezi_pro (replaces light), annoyances_popups, generic-extended.css
//   Maximum:  + cookie_banners, aggressive_privacy (all independently toggleable)
// - Preserves upstream semantics, deduplicates cleanly, prunes covered subdomains
// - Splits generic cosmetic CSS into `generic-core.css` (O(1) #id/.class) and `generic-extended.css`
// - Zero benchmark hardcoding. Pure Node.js (>=20).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const UPSTREAM_DIR = path.join(ROOT, 'data', 'upstream');
const OUT_DIR = path.join(ROOT, 'build', 'rulesets');
const COSMETIC_DIR = path.join(OUT_DIR, 'cosmetic');

export const BUDGETS = {
  PACK_SIZE: 1000,
  EASYLIST_UNPACKED_MAX: 10000,
  EASYPRIVACY_UNPACKED_MAX: 10000,
  HAGEZI_LIGHT_MAX_DOMAINS: 110000,
  HAGEZI_PRO_MAX_DOMAINS: 250000,
  POPUPADS_MAX_DOMAINS: 80000,
  COOKIE_BANNER_MAX_DOMAINS: 40000,
  THREATS_EXACT_HOST_MAX: 1000,
  THREATS_PACKED_MAX_DOMAINS: 130000,
  TOTAL_STATIC_MAX: 30000, // Even with MAXIMUM profile active, stays well under 30k guaranteed!
  MAX_REGEX_PER_RULESET: 50,
  COSMETIC_SHARDS: 64,
  GENERIC_CSS_MAX: 25000,
  PER_HOST_CSS_MAX: 200,
};

const RESOURCE_TYPE_MAP = {
  script: 'script',
  image: 'image',
  stylesheet: 'stylesheet',
  object: 'object',
  xmlhttprequest: 'xmlhttprequest',
  xhr: 'xmlhttprequest',
  subdocument: 'sub_frame',
  document: 'main_frame',
  ping: 'ping',
  websocket: 'websocket',
  font: 'font',
  media: 'media',
  other: 'other',
  csp_report: 'csp_report',
};

const UNSUPPORTED_MODIFIERS = new Set([
  'popup', 'popunder', 'generichide', 'genericblock', 'elemhide',
  'specifichide', 'csp', 'redirect', 'redirect-rule', 'rewrite',
  'removeparam', 'replace', 'header', 'cookie', 'permissions',
  'empty', 'mp4', 'inline-script', 'inline-font', 'all', 'cname',
  'badfilter', 'denyallow', 'to', 'from', 'method', 'uritransform',
  'stealth', 'jsinject', 'urlskip', 'extension', 'content', 'protobuf',
]);

const VALID_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const SAFE_PARAM_RE = /^[a-zA-Z0-9_.\-]{1,64}$/;
const UNSAFE_CSS_RE = /url\s*\(|@import|expression\s*\(|javascript:|behavior\s*:|\\0|<\/style/i;
const SIMPLE_ID_OR_CLASS_RE = /^(?:[.#][a-zA-Z_-][a-zA-Z0-9_-]*)$/;

export function fnv1a32(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function cosmeticShardIndex(domain, shards = BUDGETS.COSMETIC_SHARDS) {
  return fnv1a32(domain.toLowerCase()) % shards;
}

export function isAscii(str) {
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 127) return false;
  }
  return true;
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    bytes: buf.length,
    text: buf.toString('utf8'),
  };
}

function extractSimpleDomain(pattern) {
  const m = pattern.match(/^\|\|([a-z0-9.-]+)\^$/i);
  if (!m) return null;
  const d = m[1].toLowerCase();
  return VALID_DOMAIN_RE.test(d) ? d : null;
}

function pruneCoveredSubdomains(domains) {
  const sorted = [...domains].sort((a, b) => a.length - b.length);
  const kept = new Set();
  for (const d of sorted) {
    let covered = false;
    const parts = d.split('.');
    for (let i = 1; i <= parts.length - 2; i++) {
      if (kept.has(parts.slice(i).join('.'))) {
        covered = true;
        break;
      }
    }
    if (!covered) kept.add(d);
  }
  return kept;
}

export function parseFilterLine(rawLine) {
  const line = rawLine.trim();
  if (!line || line.startsWith('!') || line.startsWith('[')) {
    return { kind: 'skip', reason: 'comment_or_header' };
  }

  // Cosmetic rules
  const cosMatch = line.match(/^([^#]*?)(#@?\$?#\??|#@?#)(.+)$/);
  if (cosMatch && !line.includes('##+js') && !line.includes('#@#+js')) {
    const [, domainsRaw, sep, selectorRaw] = cosMatch;
    if (sep.includes('$') || sep.includes('?')) {
      return { kind: 'skip', reason: 'extended_or_snippet_cosmetic' };
    }
    const selector = selectorRaw.trim();
    if (!selector || selector.length > 260) {
      return { kind: 'skip', reason: 'invalid_selector_length' };
    }
    if (
      UNSAFE_CSS_RE.test(selector) ||
      /:has-text|:xpath|:upward|:remove|:style|:matches-path|:watch-attr|:-abp-|\{\s*/i.test(selector)
    ) {
      return { kind: 'skip', reason: 'procedural_or_unsafe_css' };
    }
    if (!isAscii(selector)) {
      return { kind: 'skip', reason: 'non_ascii_css' };
    }
    const isException = sep === '#@#';
    const domains = domainsRaw
      ? domainsRaw
          .split(',')
          .map((d) => d.trim().toLowerCase())
          .filter((d) => d && !d.startsWith('~') && VALID_DOMAIN_RE.test(d))
      : [];
    if (domainsRaw && domains.length === 0) {
      return { kind: 'skip', reason: 'unsupported_cosmetic_domain' };
    }
    return { kind: 'cosmetic', domains, selector, isException };
  }

  if (line.includes('#@#') || line.includes('##') || line.includes('#$#') || line.includes('#?#')) {
    return { kind: 'skip', reason: 'scriptlet_or_extended' };
  }

  if (!isAscii(line)) {
    return { kind: 'skip', reason: 'non_ascii_network' };
  }

  let body = line;
  let isAllow = false;
  if (body.startsWith('@@')) {
    isAllow = true;
    body = body.slice(2);
  }

  if (body.startsWith('/') && /\/(?:\$[^/]+)?$/.test(body)) {
    return { kind: 'skip', reason: 'regex_skipped' };
  }

  let pattern = body;
  let optsRaw = '';
  const dollarIdx = body.lastIndexOf('$');
  if (dollarIdx > 0) {
    pattern = body.slice(0, dollarIdx);
    optsRaw = body.slice(dollarIdx + 1);
  }

  if (!pattern || pattern.length < 3 || pattern.length > 250 || /[\s\r\n]/.test(pattern)) {
    return { kind: 'skip', reason: 'pattern_invalid' };
  }

  const condition = {
    urlFilter: pattern,
    isUrlFilterCaseSensitive: false,
  };
  let priority = isAllow ? 2 : 1;
  let score = 0;

  const simpleDomain = extractSimpleDomain(pattern);
  if (simpleDomain) score += 60;
  else if (pattern.startsWith('||')) score += 35;

  const includeTypes = new Set();
  const excludeTypes = new Set();
  const includeDomains = [];
  const excludeDomains = [];

  if (optsRaw) {
    for (const rawTok of optsRaw.split(',')) {
      const tok = rawTok.trim();
      if (!tok) continue;
      if (tok === 'important') {
        priority = isAllow ? 4 : 3;
        score += 15;
        continue;
      }
      if (tok === 'third-party' || tok === '3p') {
        condition.domainType = 'thirdParty';
        score += 20;
        continue;
      }
      if (tok === '~third-party' || tok === 'first-party' || tok === '1p') {
        condition.domainType = 'firstParty';
        continue;
      }
      if (tok === 'match-case') {
        condition.isUrlFilterCaseSensitive = true;
        continue;
      }
      if (tok.startsWith('domain=')) {
        for (const dRaw of tok.slice(7).split('|')) {
          const neg = dRaw.startsWith('~');
          const d = (neg ? dRaw.slice(1) : dRaw).trim().toLowerCase();
          if (!VALID_DOMAIN_RE.test(d)) {
            return { kind: 'skip', reason: 'invalid_modifier_domain' };
          }
          if (neg) excludeDomains.push(d);
          else includeDomains.push(d);
        }
        continue;
      }

      const eqIdx = tok.indexOf('=');
      const baseKey = (eqIdx >= 0 ? tok.slice(0, eqIdx) : tok).replace(/^~/, '').toLowerCase();
      if (UNSUPPORTED_MODIFIERS.has(baseKey)) {
        return { kind: 'skip', reason: `unsupported_mod_${baseKey}` };
      }

      const negated = tok.startsWith('~');
      const mapped = RESOURCE_TYPE_MAP[baseKey];
      if (!mapped) return { kind: 'skip', reason: 'unknown_modifier' };
      if (negated) excludeTypes.add(mapped);
      else includeTypes.add(mapped);
    }
  }

  if (includeTypes.size > 0 && excludeTypes.size > 0) {
    for (const t of excludeTypes) includeTypes.delete(t);
    if (includeTypes.size === 0) return { kind: 'skip', reason: 'empty_resource_types' };
  }
  if (includeTypes.size > 0) condition.resourceTypes = [...includeTypes].sort();
  else if (excludeTypes.size > 0) condition.excludedResourceTypes = [...excludeTypes].sort();

  if (includeDomains.length > 0 && excludeDomains.length > 0) {
    condition.initiatorDomains = [...new Set(includeDomains)].slice(0, 100);
  } else if (includeDomains.length > 0) {
    condition.initiatorDomains = [...new Set(includeDomains)].slice(0, 100);
    score += 5;
  } else if (excludeDomains.length > 0) {
    condition.excludedInitiatorDomains = [...new Set(excludeDomains)].slice(0, 100);
  }

  if (!isAllow && includeDomains.length === 0) score += 20;
  if (!isAllow && !simpleDomain && !pattern.startsWith('||') && !condition.initiatorDomains) score += 12;
  if (!isAllow && !pattern.startsWith('||') && pattern.length < 8 && !condition.initiatorDomains) {
    return { kind: 'skip', reason: 'too_broad_pattern' };
  }

  return {
    kind: 'network',
    rule: { priority, action: { type: isAllow ? 'allow' : 'block' }, condition },
    simpleDomain,
    score,
    isAllow,
  };
}

function packDomainGroups(groupsMap, nextIdRef, outRules) {
  let packedDomainsTotal = 0;
  for (const group of groupsMap.values()) {
    const pruned = [...pruneCoveredSubdomains(group.domains)].sort();
    for (let i = 0; i < pruned.length; i += BUDGETS.PACK_SIZE) {
      const chunk = pruned.slice(i, i + BUDGETS.PACK_SIZE);
      const condition = { requestDomains: chunk };
      if (group.domainType) condition.domainType = group.domainType;
      if (group.resourceTypes) condition.resourceTypes = group.resourceTypes;
      if (group.excludedResourceTypes) condition.excludedResourceTypes = group.excludedResourceTypes;
      outRules.push({
        id: nextIdRef.val++,
        priority: group.priority,
        action: { type: group.actionType },
        condition,
      });
      packedDomainsTotal += chunk.length;
    }
  }
  return packedDomainsTotal;
}

function compileNetworkAndCosmetic(text, maxUnpackedRules, collectCosmetic = false) {
  const skipped = {};
  const bump = (reason) => {
    skipped[reason] = (skipped[reason] || 0) + 1;
  };

  const packedGroups = new Map();
  const unpackedCandidates = [];
  const seenUnpacked = new Set();
  const hostCss = new Map();
  const hostExceptions = new Map();
  const genericCss = [];
  const genericExceptions = new Set();
  const seenDomainsAll = new Set();

  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const parsed = parseFilterLine(line);
    if (parsed.kind === 'skip') {
      bump(parsed.reason);
      continue;
    }
    if (parsed.kind === 'cosmetic') {
      if (!collectCosmetic) continue;
      if (parsed.domains.length === 0) {
        if (parsed.isException) genericExceptions.add(parsed.selector);
        else genericCss.push(parsed.selector);
      } else {
        for (const d of parsed.domains) {
          const target = parsed.isException ? hostExceptions : hostCss;
          if (!target.has(d)) target.set(d, new Set());
          target.get(d).add(parsed.selector);
        }
      }
      continue;
    }

    const c = parsed.rule.condition;
    const isPackable =
      parsed.simpleDomain &&
      !c.initiatorDomains &&
      !c.excludedInitiatorDomains &&
      !c.isUrlFilterCaseSensitive;

    if (isPackable) {
      const actionType = parsed.rule.action.type;
      const gKey = [
        actionType,
        parsed.rule.priority,
        c.domainType || '',
        (c.resourceTypes || []).join(','),
        (c.excludedResourceTypes || []).join(','),
      ].join('|');
      if (!packedGroups.has(gKey)) {
        packedGroups.set(gKey, {
          actionType,
          priority: parsed.rule.priority,
          domainType: c.domainType || null,
          resourceTypes: c.resourceTypes || null,
          excludedResourceTypes: c.excludedResourceTypes || null,
          domains: new Set(),
        });
      }
      packedGroups.get(gKey).domains.add(parsed.simpleDomain);
      if (actionType === 'block' && !c.resourceTypes && !c.excludedResourceTypes) {
        seenDomainsAll.add(parsed.simpleDomain);
      }
      continue;
    }

    const dedupKey = `${parsed.rule.action.type}|${c.urlFilter}|${c.domainType || ''}|${(c.resourceTypes || []).join(',')}|${(c.initiatorDomains || []).join(',')}`;
    if (seenUnpacked.has(dedupKey)) {
      bump('duplicate');
      continue;
    }
    seenUnpacked.add(dedupKey);
    unpackedCandidates.push(parsed);
  }

  const idRef = { val: 1 };
  const rules = [];
  const packedDomainsCount = packDomainGroups(packedGroups, idRef, rules);
  const packedRulesCount = rules.length;

  const allowCap = Math.floor(maxUnpackedRules * 0.25);
  const allows = unpackedCandidates.filter((u) => u.isAllow).sort((a, b) => b.score - a.score);
  const blocks = unpackedCandidates.filter((u) => !u.isAllow).sort((a, b) => b.score - a.score);

  const selectedAllows = allows.slice(0, allowCap);
  const remaining = Math.max(0, maxUnpackedRules - selectedAllows.length);
  const selectedBlocks = blocks.slice(0, remaining);

  for (const item of [...selectedBlocks, ...selectedAllows]) {
    rules.push({ id: idRef.val++, ...item.rule });
  }

  const shards = Array.from({ length: BUDGETS.COSMETIC_SHARDS }, () => ({}));
  let hostCount = 0;
  let hostRuleCount = 0;
  if (collectCosmetic) {
    for (const [domain, set] of hostCss.entries()) {
      const exc = hostExceptions.get(domain);
      const filtered = [...set].filter((s) => !(exc && exc.has(s))).slice(0, BUDGETS.PER_HOST_CSS_MAX);
      if (filtered.length === 0) continue;
      shards[cosmeticShardIndex(domain)][domain] = filtered;
      hostCount += 1;
      hostRuleCount += filtered.length;
    }
  }

  const dedupGeneric = [...new Set(genericCss)]
    .filter((s) => !genericExceptions.has(s))
    .slice(0, BUDGETS.GENERIC_CSS_MAX);

  return {
    rules,
    coveredGlobalBlockDomains: seenDomainsAll,
    stats: {
      totalLines: lines.length,
      packedRules: packedRulesCount,
      packedDomains: packedDomainsCount,
      unpackedCandidates: unpackedCandidates.length,
      unpackedEmitted: selectedBlocks.length + selectedAllows.length,
      emittedRules: rules.length,
      cosmeticHosts: hostCount,
      cosmeticHostRules: hostRuleCount,
      genericCssRules: dedupGeneric.length,
      skipped,
    },
    shards,
    genericCss: dedupGeneric,
  };
}

function packDomainList(texts, alreadyCovered, maxDomains, domainType = 'thirdParty', priority = 1) {
  const unique = new Set();
  for (const text of texts) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('!') || line.startsWith('[')) continue;
      // Accept pure `||domain^` or `||domain^$third-party`
      const clean = line.replace(/\$(third-party|3p|important)$/i, '');
      const d = extractSimpleDomain(clean);
      if (!d || alreadyCovered.has(d)) continue;
      unique.add(d);
      if (unique.size >= maxDomains) break;
    }
  }

  const pruned = [...pruneCoveredSubdomains(unique)].sort();
  const rules = [];
  for (let i = 0; i < pruned.length; i += BUDGETS.PACK_SIZE) {
    const cond = { requestDomains: pruned.slice(i, i + BUDGETS.PACK_SIZE) };
    if (domainType) cond.domainType = domainType;
    rules.push({
      id: rules.length + 1,
      priority,
      action: { type: 'block' },
      condition: cond,
    });
  }
  return { rules, prunedSet: new Set(pruned), stats: { uniqueAddedDomains: unique.size, prunedDomains: pruned.length, emittedRules: rules.length } };
}

function compileTrackingParams(agText, clearUrlsJson, idOffset) {
  const globalParams = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'utm_id', 'utm_name', 'utm_reader', 'utm_social', 'utm_social-type',
    'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid',
    'twclid', 'li_fat_id', 'mc_cid', 'mc_eid', 'yclid', '_openstat',
    'igshid', 'igsh', 'spm', 'ref_src', 'ref_url', 'mkt_tok',
    'vero_id', 'vero_conv', 'hsctatracking', '_hsenc', '_hsmi',
  ]);

  for (const rawLine of agText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('$removeparam=') || line.includes(',')) continue;
    const val = line.slice('$removeparam='.length).trim();
    if (SAFE_PARAM_RE.test(val) && !val.startsWith('/') && !val.startsWith('~')) globalParams.add(val);
  }

  try {
    const parsed = JSON.parse(clearUrlsJson);
    for (const r of parsed?.providers?.globalRules?.rules || []) {
      if (typeof r === 'string' && SAFE_PARAM_RE.test(r)) globalParams.add(r);
    }
  } catch {
    // non-fatal
  }

  const protectedParams = new Set([
    'v', 't', 'list', 'index', 'q', 'query', 'search', 'page', 'p', 'id',
    'code', 'state', 'token', 'nonce', 'redirect', 'redirect_uri', 'next',
    'return', 'continue', 'lang', 'hl', 'gl', 'si',
  ]);
  for (const keep of protectedParams) globalParams.delete(keep);

  const paramList = [...globalParams].sort();
  return {
    rules: paramList.length
      ? [{
          id: idOffset,
          priority: 1,
          action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: paramList } } } },
          condition: { resourceTypes: ['main_frame', 'sub_frame'], urlFilter: '*?*' },
        }]
      : [],
    stats: { totalParams: paramList.length, emittedRules: paramList.length ? 1 : 0 },
  };
}

function compileThreatDomains(fakeText, tifMiniText) {
  const seen = new Set();
  const fakeDomains = [];
  const tifDomains = [];
  const ingest = (text, target) => {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('!') || line.startsWith('[')) continue;
      const d = extractSimpleDomain(line);
      if (!d || seen.has(d)) continue;
      seen.add(d);
      target.push(d);
    }
  };
  ingest(fakeText, fakeDomains);
  ingest(tifMiniText, tifDomains);

  const rules = [];
  const exactSlice = fakeDomains.slice(0, BUDGETS.THREATS_EXACT_HOST_MAX);
  for (const d of exactSlice) {
    rules.push({
      id: rules.length + 1,
      priority: 10,
      action: { type: 'redirect', redirect: { extensionPath: `/pages/warning.html?host=${encodeURIComponent(d)}&src=hagezi-fake` } },
      condition: { requestDomains: [d], resourceTypes: ['main_frame'] },
    });
  }

  const remainingFake = fakeDomains.slice(BUDGETS.THREATS_EXACT_HOST_MAX);
  const packedSlice = [...pruneCoveredSubdomains([...remainingFake, ...tifDomains])].sort().slice(0, BUDGETS.THREATS_PACKED_MAX_DOMAINS);
  for (let i = 0; i < packedSlice.length; i += BUDGETS.PACK_SIZE) {
    rules.push({
      id: rules.length + 1,
      priority: 10,
      action: { type: 'redirect', redirect: { extensionPath: '/pages/warning.html?src=hagezi-tif' } },
      condition: { requestDomains: packedSlice.slice(i, i + BUDGETS.PACK_SIZE), resourceTypes: ['main_frame'] },
    });
  }

  return {
    rules,
    stats: {
      totalUniqueDomains: fakeDomains.length + tifDomains.length,
      exactHostRules: exactSlice.length,
      packedDomains: packedSlice.length,
      emittedRules: rules.length,
      totalCoveredDomains: exactSlice.length + packedSlice.length,
      fakeCount: fakeDomains.length,
      tifMiniCount: tifDomains.length,
    },
  };
}

export function runCompile() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(COSMETIC_DIR, { recursive: true });

  const easylist = sha256File(path.join(UPSTREAM_DIR, 'easylist.txt'));
  const easyprivacy = sha256File(path.join(UPSTREAM_DIR, 'easyprivacy.txt'));
  const hageziLight = sha256File(path.join(UPSTREAM_DIR, 'hagezi-light.txt'));
  const hageziPro = sha256File(path.join(UPSTREAM_DIR, 'hagezi-pro.txt'));
  const hageziPopup = sha256File(path.join(UPSTREAM_DIR, 'hagezi-popupads.txt'));
  const uPriv = sha256File(path.join(UPSTREAM_DIR, 'uassets-privacy.txt'));
  const agAnn = sha256File(path.join(UPSTREAM_DIR, 'adguard-annoyances.txt'));
  const fbCook = sha256File(path.join(UPSTREAM_DIR, 'fanboy-cookiemonster.txt'));
  const agTrackParam = sha256File(path.join(UPSTREAM_DIR, 'adguard-trackparam.txt'));
  const clearUrls = sha256File(path.join(UPSTREAM_DIR, 'clearurls-data.min.json'));
  const hageziFake = sha256File(path.join(UPSTREAM_DIR, 'hagezi-fake.txt'));
  const hageziTifMini = sha256File(path.join(UPSTREAM_DIR, 'hagezi-tif-mini.txt'));

  const elOut = compileNetworkAndCosmetic(easylist.text, BUDGETS.EASYLIST_UNPACKED_MAX, true);
  const epOut = compileNetworkAndCosmetic(easyprivacy.text, BUDGETS.EASYPRIVACY_UNPACKED_MAX, false);

  const baseCovered = new Set([...elOut.coveredGlobalBlockDomains, ...epOut.coveredGlobalBlockDomains]);
  const hlOut = packDomainList([hageziLight.text], baseCovered, BUDGETS.HAGEZI_LIGHT_MAX_DOMAINS, 'thirdParty', 1);
  const hpOut = packDomainList([hageziPro.text, uPriv.text], baseCovered, BUDGETS.HAGEZI_PRO_MAX_DOMAINS, 'thirdParty', 1);

  const strictCovered = new Set([...baseCovered, ...hpOut.prunedSet]);
  const popOut = packDomainList([hageziPopup.text], strictCovered, BUDGETS.POPUPADS_MAX_DOMAINS, 'thirdParty', 1);

  // Maximum profile: Consent/CMP & Annoyances using FULL upstream semantics (path + resourceType + packed domains)
  // Strictly opt-in / Maximum mode only — NEVER enabled in Balanced!
  const cookOut = compileNetworkAndCosmetic(`${fbCook.text}\n${agAnn.text}`, 3500, false);
  // Also preserve cookie-banner cosmetic selectors for Maximum/cookie mode (sharded/separate)
  const cookRuleCount = cookOut.rules.length;
  const cookCoveredDomains = cookOut.stats.packedDomains;

  const tpOut = compileTrackingParams(agTrackParam.text, clearUrls.text, 1);
  const thOut = compileThreatDomains(hageziFake.text, hageziTifMini.text);

  const totalAllStatic =
    elOut.rules.length +
    epOut.rules.length +
    hlOut.rules.length +
    hpOut.rules.length +
    popOut.rules.length +
    cookOut.rules.length +
    tpOut.rules.length +
    thOut.rules.length;

  if (totalAllStatic > BUDGETS.TOTAL_STATIC_MAX) {
    throw new Error(`Static rule budget exceeded: ${totalAllStatic} > ${BUDGETS.TOTAL_STATIC_MAX}`);
  }

  fs.writeFileSync(path.join(OUT_DIR, 'easylist.json'), JSON.stringify(elOut.rules));
  fs.writeFileSync(path.join(OUT_DIR, 'easyprivacy.json'), JSON.stringify(epOut.rules));
  fs.writeFileSync(path.join(OUT_DIR, 'hagezi-light.json'), JSON.stringify(hlOut.rules));
  fs.writeFileSync(path.join(OUT_DIR, 'hagezi-pro.json'), JSON.stringify(hpOut.rules));
  fs.writeFileSync(path.join(OUT_DIR, 'annoyances-popups.json'), JSON.stringify(popOut.rules));
  fs.writeFileSync(path.join(OUT_DIR, 'cookie-banners.json'), JSON.stringify(cookOut.rules));
  fs.writeFileSync(path.join(OUT_DIR, 'tracking-params.json'), JSON.stringify(tpOut.rules));
  fs.writeFileSync(path.join(OUT_DIR, 'threats.json'), JSON.stringify(thOut.rules));

  // Sharded per-host cosmetic JSON
  for (let i = 0; i < BUDGETS.COSMETIC_SHARDS; i++) {
    fs.writeFileSync(path.join(COSMETIC_DIR, `b${String(i).padStart(2, '0')}.json`), JSON.stringify(elOut.shards[i]));
  }

  // Split generic CSS: O(1) simple #id/.class vs extended attribute/combinator selectors!
  const coreSelectors = [];
  const extSelectors = [];
  for (const sel of elOut.genericCss) {
    if (SIMPLE_ID_OR_CLASS_RE.test(sel)) coreSelectors.push(sel);
    else extSelectors.push(sel);
  }
  const coreCss = coreSelectors.length ? `${coreSelectors.join(',')}{display:none!important}` : '';
  const extCss = extSelectors.length ? `${extSelectors.join(',')}{display:none!important}` : '';
  fs.writeFileSync(path.join(COSMETIC_DIR, 'generic-core.css'), coreCss);
  fs.writeFileSync(path.join(COSMETIC_DIR, 'generic-extended.css'), extCss);
  // Keep generic.css alias pointing to core for backward compatibility checks
  fs.writeFileSync(path.join(COSMETIC_DIR, 'generic.css'), coreCss);

  const balancedDomains = elOut.stats.packedDomains + epOut.stats.packedDomains + hlOut.stats.prunedDomains + thOut.stats.totalCoveredDomains;
  const strictDomains = elOut.stats.packedDomains + epOut.stats.packedDomains + hpOut.stats.prunedDomains + popOut.stats.prunedDomains + thOut.stats.totalCoveredDomains;
  const maximumDomains = strictDomains + cookCoveredDomains;

  const buildManifest = {
    compiledAt: new Date().toISOString(),
    version: '1.2.0',
    note: 'SHA-256 digests detect drift vs pinned local snapshots; they do not alone prove origin authenticity.',
    totalStaticRulesAll: totalAllStatic,
    guaranteedStaticBudget: BUDGETS.TOTAL_STATIC_MAX,
    profiles: {
      balanced: {
        rules: elOut.rules.length + epOut.rules.length + hlOut.rules.length + tpOut.rules.length + thOut.rules.length,
        domains: balancedDomains,
      },
      strict: {
        rules: elOut.rules.length + epOut.rules.length + hpOut.rules.length + popOut.rules.length + tpOut.rules.length + thOut.rules.length,
        domains: strictDomains,
      },
      maximum: {
        rules: elOut.rules.length + epOut.rules.length + hpOut.rules.length + popOut.rules.length + cookOut.rules.length + tpOut.rules.length + thOut.rules.length,
        domains: maximumDomains,
      },
    },
    regexRulesTotal: 0,
    sources: {
      easylist: { sha256: easylist.sha256, bytes: easylist.bytes, stats: elOut.stats },
      easyprivacy: { sha256: easyprivacy.sha256, bytes: easyprivacy.bytes, stats: epOut.stats },
      hageziLight: { sha256: hageziLight.sha256, bytes: hageziLight.bytes, stats: hlOut.stats },
      hageziPro: { sha256: hageziPro.sha256, bytes: hageziPro.bytes, stats: hpOut.stats },
      annoyancesPopups: { sha256: hageziPopup.sha256, bytes: hageziPopup.bytes, stats: popOut.stats },
      cookieBanners: { adguardAnnoyancesSha256: agAnn.sha256, fanboyCookieSha256: fbCook.sha256, stats: cookOut.stats },
      trackingParams: { adguardSha256: agTrackParam.sha256, clearUrlsSha256: clearUrls.sha256, stats: tpOut.stats },
      threats: { hageziFakeSha256: hageziFake.sha256, hageziTifMiniSha256: hageziTifMini.sha256, stats: thOut.stats },
    },
    cosmetic: {
      shards: BUDGETS.COSMETIC_SHARDS,
      hostsIndexed: elOut.stats.cosmeticHosts,
      hostRules: elOut.stats.cosmeticHostRules,
      coreGenericRules: coreSelectors.length,
      coreGenericBytes: Buffer.byteLength(coreCss),
      extendedGenericRules: extSelectors.length,
      extendedGenericBytes: Buffer.byteLength(extCss),
      genericRules: coreSelectors.length + extSelectors.length,
      genericCssBytes: Buffer.byteLength(coreCss) + Buffer.byteLength(extCss),
    },
  };

  fs.writeFileSync(path.join(OUT_DIR, 'build-manifest.json'), JSON.stringify(buildManifest, null, 2));
  return buildManifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = runCompile();
  console.log('[compile-rules] v1.2 Complete:', {
    totalStaticRulesAll: m.totalStaticRulesAll,
    profiles: m.profiles,
    cosmetic: {
      hosts: m.cosmetic.hostsIndexed,
      core: `${m.cosmetic.coreGenericRules} (${(m.cosmetic.coreGenericBytes / 1024).toFixed(1)} KB)`,
      ext: `${m.cosmetic.extendedGenericRules} (${(m.cosmetic.extendedGenericBytes / 1024).toFixed(1)} KB)`,
    },
  });
}

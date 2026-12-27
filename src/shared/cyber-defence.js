// src/shared/cyber-defence.js — UDAAN Shield 1.4
// Pure, deterministic, explainable local security engines (zero network calls, zero AI, zero DOM).
// Provides:
//  - assessWebsiteRisk()        -> No known threats / Suspicious / Known dangerous (no arbitrary score)
//  - detectSuspiciousRedirect() -> Preserves OAuth, SSO, payment, banking, checkout, user gestures
//  - cleanTrackingUrl()         -> Strips tracking query params while keeping functional params
//  - assessDownloadRiskPro()    -> Multi-signal Download Guardian Pro (allow / warn / interrupt)
//  - analyzeFakeDownloadButton()-> High-confidence deceptive download-ad detection

import {
  ARCHIVE_OR_DOC_MIMES,
  DANGEROUS_EXTENSIONS,
  DECEPTIVE_LURE_EXTENSIONS,
  EXECUTABLE_MIMES,
} from './constants.js';

const BIDI_CONTROL_RE = /[\u202A-\u202E\u2066-\u2069]/;
const IP_HOST_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

// Well-known brands commonly impersonated on fake login/support pages
const IMPERSONATED_BRANDS = [
  { brand: 'paypal', official: ['paypal.com', 'paypalobjects.com'] },
  { brand: 'google', official: ['google.com', 'google.co.in', 'accounts.google.com', 'youtube.com', 'googleapis.com'] },
  { brand: 'microsoft', official: ['microsoft.com', 'live.com', 'office.com', 'microsoftonline.com', 'outlook.com'] },
  { brand: 'apple', official: ['apple.com', 'icloud.com'] },
  { brand: 'amazon', official: ['amazon.com', 'amazon.in', 'amazon.co.uk', 'amazonaws.com'] },
  { brand: 'netflix', official: ['netflix.com'] },
  { brand: 'github', official: ['github.com', 'githubusercontent.com'] },
  { brand: 'facebook', official: ['facebook.com', 'fb.com', 'meta.com'] },
  { brand: 'instagram', official: ['instagram.com'] },
  { brand: 'whatsapp', official: ['whatsapp.com', 'whatsapp.net'] },
  { brand: 'chase', official: ['chase.com'] },
  { brand: 'hdfcbank', official: ['hdfcbank.com'] },
  { brand: 'icicibank', official: ['icicibank.com'] },
  { brand: 'sbi', official: ['onlinesbi.sbi', 'sbi.co.in'] },
];

const RISKY_TLDS = new Set([
  'zip', 'mov', 'xyz', 'top', 'click', 'gq', 'ml', 'cf', 'tk', 'ga', 'buzz', 'work', 'support', 'rest', 'cam', 'monster',
]);

const LURE_TOKENS_RE = /(?:login|signin|sign-in|verify|verification|security-alert|account-locked|update-chrome|browser-update|antivirus|virus-detected|tech-support|claim-reward|free-gift|urgent|suspended|wallet-connect|seed-phrase|recover-account)/i;

const SCAM_PAGE_PATTERNS = [
  { re: /(?:your computer (?:is|has been) infected|windows defender alert|call (?:microsoft|apple|support) immediately)/i, label: 'Fake antivirus or tech-support warning text detected.' },
  { re: /(?:chrome update required|your browser is out of date.*download|urgent browser security update)/i, label: 'Possible fake browser update prompt detected.' },
  { re: /(?:enter your (?:seed phrase|recovery phrase|12-word|24-word))/i, label: 'Potential wallet/credential harvesting request detected.' },
  { re: /(?:account (?:will be )?suspended within 24 hours|confirm your password immediately)/i, label: 'Urgent credential-harvesting language detected.' },
];

const SUSPICIOUS_ARCHIVE_RE = /(?:crack|keygen|patch|loader|activator|invoice[_\s-]*scan|payment[_\s-]*receipt|tax[_\s-]*form|urgent[_\s-]*doc|resume[_\s-]*cv|setup[_\s-]*update)\.(?:zip|rar|7z|iso|img)$/i;

const SAFE_REDIRECT_FLOW_RE = /(?:oauth|oauth2|authorize|signin|sign-in|login|logout|sso|saml|oidc|auth|checkout|payment|billing|verify|2fa|mfa|stripe\.com|paypal\.com|razorpay\.com|accounts\.google\.com|login\.microsoftonline\.com|appleid\.apple\.com|github\.com\/login)/i;

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'msclkid', 'yclid', 'ttclid', 'twclid', 'li_fat_id',
  'igshid', 'igsh', 'mc_cid', 'mc_eid', 'vero_id', 'mkt_tok', 'oly_anon_id', 'oly_enc_id',
  '_hsenc', '_hsmi', 'hsctatracking', 's_kwcid', 'rb_clickid', 'wickedid', 'spm', 'ref_src',
]);

const FUNCTIONAL_PARAMS = new Set([
  'v', 't', 'q', 'query', 's', 'search', 'code', 'state', 'scope', 'redirect_uri',
  'list', 'index', 'si', 'page', 'p', 'id', 'lang', 'locale', 'tab', 'next', 'token',
]);

function isOfficialForBrand(hostname, officialList) {
  const h = hostname.toLowerCase();
  return officialList.some((d) => h === d || h.endsWith('.' + d));
}

function hasMixedConfusableScript(hostname) {
  // Detects punycode labels or non-ASCII homograph risks in hostname
  if (hostname.includes('xn--')) return { hit: true, reason: 'Uses internationalized Punycode (xn--) domain encoding — verify spelling carefully.' };
  if (/[^\x00-\x7F]/.test(hostname)) {
    const hasLatin = /[a-z]/i.test(hostname);
    const hasCyrillicOrGreek = /[\u0400-\u04FF\u0370-\u03FF]/.test(hostname);
    if (hasLatin && hasCyrillicOrGreek) {
      return { hit: true, reason: 'Mixes Latin and Cyrillic/Greek characters (possible look-alike domain spoofing).' };
    }
    return { hit: true, reason: 'Contains non-ASCII Unicode characters in the website address.' };
  }
  return { hit: false };
}

/**
 * Deterministic, explainable website risk analysis.
 * Never returns arbitrary numeric scores and never guarantees unknown websites are safe.
 */
export function assessWebsiteRisk({
  url = '',
  hostname = '',
  isKnownThreat = false,
  threatSource = null,
  formActions = [],
  hasPasswordField = false,
  pageTitle = '',
  pageTextSample = '',
  redirectCount = 0,
  downloadBurst = 0,
} = {}) {
  const signals = [];
  let host = String(hostname || '').trim().toLowerCase();
  let parsed = null;

  if (url) {
    try {
      parsed = new URL(url);
      if (!host) host = parsed.hostname.toLowerCase();
    } catch {
      signals.push({ level: 'warn', code: 'malformed_url', message: 'The web address could not be parsed cleanly.' });
    }
  }

  // 1. High-confidence threat-intelligence match
  if (isKnownThreat) {
    signals.unshift({
      level: 'danger',
      code: 'known_threat',
      message: threatSource
        ? `Matches verified threat list (${threatSource}).`
        : 'Matches a known phishing, scam, or malware domain list.',
    });
    return {
      classification: 'known_dangerous',
      label: 'Known dangerous website',
      summary: threatSource
        ? `This website may be unsafe. UDAAN Shield detected a known dangerous address (${threatSource}).`
        : 'This website may be unsafe. UDAAN Shield detected a known phishing or malware address.',
      hostname: host || '(unknown)',
      signals,
      disclaimer: 'Based on local threat intelligence and deterministic checks.',
    };
  }

  // 2. Punycode / IDN homograph checks
  if (host) {
    const confusable = hasMixedConfusableScript(host);
    if (confusable.hit) {
      signals.push({ level: 'warn', code: 'idn_confusable', message: confusable.reason });
    }

    // 3. IP-address hosting for web navigation
    if (IP_HOST_RE.test(host) && (hasPasswordField || LURE_TOKENS_RE.test(url))) {
      signals.push({ level: 'warn', code: 'ip_lure', message: 'Login or security prompt served from a raw IP address instead of a domain name.' });
    }

    // 4. Deep misleading subdomains & brand impersonation
    const labels = host.split('.');
    const tld = labels[labels.length - 1] || '';
    if (labels.length >= 4 && LURE_TOKENS_RE.test(host)) {
      signals.push({ level: 'warn', code: 'deep_subdomain', message: 'Unusually deep subdomain containing login/security keywords.' });
    }

    for (const entry of IMPERSONATED_BRANDS) {
      if (isOfficialForBrand(host, entry.official)) continue;
      const mentionsBrand = host.includes(entry.brand);
      if (mentionsBrand && (LURE_TOKENS_RE.test(url) || hasPasswordField || RISKY_TLDS.has(tld) || labels.length >= 3)) {
        signals.push({
          level: 'warn',
          code: 'brand_impersonation',
          message: `Address mentions "${entry.brand}" but is not an official ${entry.brand} domain.`,
        });
        break;
      }
    }

    // 5. Risky TLD combined with lure keyword or password form
    if (RISKY_TLDS.has(tld) && (LURE_TOKENS_RE.test(url) || hasPasswordField)) {
      signals.push({ level: 'warn', code: 'risky_tld_lure', message: `Uses high-abuse top-level domain (.${tld}) with login or alert keywords.` });
    }
  }

  // 6. Suspicious URL structure
  if (parsed) {
    if (parsed.username || parsed.password || url.includes('@')) {
      signals.push({ level: 'warn', code: 'url_at_trick', message: 'URL contains an "@" symbol, which can disguise the real website address.' });
    }
    if (url.length > 260 && LURE_TOKENS_RE.test(url)) {
      signals.push({ level: 'warn', code: 'long_suspicious_url', message: 'Unusually long URL containing verification or login keywords.' });
    }
    if (parsed.protocol === 'http:' && hasPasswordField) {
      signals.push({ level: 'warn', code: 'insecure_password_form', message: 'Password field appears on an unencrypted HTTP page.' });
    }
  }

  // 7. Cross-origin credential form destination check (never reads form values!)
  if (hasPasswordField && Array.isArray(formActions) && host) {
    for (const action of formActions.slice(0, 10)) {
      try {
        const dest = new URL(action, url || `https://${host}/`);
        const destHost = dest.hostname.toLowerCase();
        if (destHost && destHost !== host && !destHost.endsWith('.' + host) && !host.endsWith('.' + destHost)) {
          if (dest.protocol === 'http:') {
            signals.push({ level: 'warn', code: 'cross_origin_http_form', message: `Password form submits unencrypted to external host (${destHost}).` });
          } else if (RISKY_TLDS.has(destHost.split('.').pop() || '')) {
            signals.push({ level: 'warn', code: 'cross_origin_risky_form', message: `Password form submits to a suspicious external host (${destHost}).` });
          }
        }
      } catch {
        // ignore unparseable form action
      }
    }
  }

  // 8. Scam page text indicators (only benign local text check)
  const combinedText = `${pageTitle || ''} ${pageTextSample || ''}`.slice(0, 4000);
  if (combinedText.trim()) {
    for (const pat of SCAM_PAGE_PATTERNS) {
      if (pat.re.test(combinedText)) {
        signals.push({ level: 'warn', code: 'scam_page_text', message: pat.label });
        break;
      }
    }
  }

  // 9. Behavioral runtime signals
  if (redirectCount >= 3) {
    signals.push({ level: 'warn', code: 'redirect_chain', message: `Multiple rapid redirects observed (${redirectCount} hops).` });
  }
  if (downloadBurst >= 3) {
    signals.push({ level: 'warn', code: 'download_burst', message: `Multiple unexpected downloads triggered (${downloadBurst} files).` });
  }

  if (signals.length > 0) {
    return {
      classification: 'suspicious',
      label: 'Suspicious activity detected',
      summary: 'This page shows warning signs commonly seen on scam or phishing websites. Proceed carefully.',
      hostname: host || '(unknown)',
      signals,
      disclaimer: 'Heuristic warning only — not a definitive malware verdict.',
    };
  }

  return {
    classification: 'no_known_threats',
    label: 'No known threats detected',
    summary: 'No matches were found in local threat lists or URL warning checks. Unknown websites are not guaranteed safe.',
    hostname: host || '(unknown)',
    signals: [],
    disclaimer: 'No known threats detected does not guarantee a website is completely safe.',
  };
}

/**
 * Removes known tracking query parameters locally while preserving functional parameters.
 */
export function cleanTrackingUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || ''));
  } catch {
    return { ok: false, error: 'Invalid URL.', cleanedUrl: rawUrl, removedParams: [] };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTP/HTTPS links can be cleaned.', cleanedUrl: rawUrl, removedParams: [] };
  }

  const removedParams = [];
  for (const key of [...u.searchParams.keys()]) {
    const k = key.toLowerCase();
    if (FUNCTIONAL_PARAMS.has(k)) continue;
    if (TRACKING_PARAMS.has(k) || k.startsWith('utm_') || k.startsWith('ga_')) {
      u.searchParams.delete(key);
      removedParams.push(key);
    }
  }

  return {
    ok: true,
    originalUrl: rawUrl,
    cleanedUrl: u.toString(),
    changed: removedParams.length > 0,
    removedParams: [...new Set(removedParams)],
  };
}

/**
 * Redirect Shield evaluation.
 * Preserves legitimate OAuth, SSO, banking, checkout, payment, and user-initiated navigation.
 */
export function detectSuspiciousRedirect({
  fromUrl = '',
  toUrl = '',
  userGesture = false,
  isKnownThreatDest = false,
  recentHopCount = 0,
} = {}) {
  const combined = `${fromUrl} ${toUrl}`;
  if (isKnownThreatDest) {
    return { action: 'block', layer: 'pre_request', reason: 'Destination matches a known malicious or scam domain.' };
  }
  if (SAFE_REDIRECT_FLOW_RE.test(combined)) {
    return { action: 'allow', layer: 'policy', reason: 'Preserved legitimate sign-in, OAuth, or payment flow.' };
  }
  try {
    const src = new URL(fromUrl);
    const dst = new URL(toUrl);
    if (src.origin === dst.origin) {
      return { action: 'allow', layer: 'policy', reason: 'Same-origin navigation.' };
    }
    if (!userGesture && recentHopCount >= 2) {
      return { action: 'warn', layer: 'post_navigation', reason: 'Automatic cross-site redirect chain detected without a recent click.' };
    }
    if (!userGesture && (dst.hostname.includes('xn--') || RISKY_TLDS.has(dst.hostname.split('.').pop() || ''))) {
      return { action: 'warn', layer: 'post_navigation', reason: 'Unexpected automatic redirect to a suspicious domain.' };
    }
  } catch {
    // ignore invalid URLs
  }
  return { action: 'allow', layer: 'policy', reason: 'No suspicious redirect signals observed.' };
}

/**
 * Download Guardian Pro: multi-signal evaluation producing allow / warn / interrupt.
 * Never treats every executable/archive as malicious and never claims AV scanning.
 */
export function assessDownloadRiskPro(item, context = {}) {
  const reasons = [];
  let severity = 'low'; // 'low' | 'medium' | 'high' | 'critical'
  let isDoubleExtension = false;
  let hasBidiSpoof = false;
  let signalCount = 0;

  const bump = (lvl) => {
    const order = { low: 0, medium: 1, high: 2, critical: 3 };
    if (order[lvl] > order[severity]) severity = lvl;
  };
  const addSignal = (lvl, msg) => {
    reasons.push(msg);
    signalCount += 1;
    bump(lvl);
  };

  const rawName = String(item?.filename || item?.suggestedFilename || '').trim();
  const baseName = rawName.split(/[\\/]/).pop() || '';
  const cleanedName = baseName.replace(/[\s.]+$/g, '');

  if (BIDI_CONTROL_RE.test(baseName)) {
    hasBidiSpoof = true;
    addSignal('critical', 'Filename contains hidden Unicode characters that can disguise the real extension.');
  }

  if (/\s{4,}\.[a-z0-9]{2,5}$/i.test(baseName)) {
    addSignal('high', 'Filename uses excessive spaces to hide its true file extension.');
  }

  const parts = cleanedName.toLowerCase().split('.').filter(Boolean);
  const finalExt = parts.length >= 2 ? parts[parts.length - 1] : '';
  const prevExt = parts.length >= 3 ? parts[parts.length - 2] : '';

  const isExec = Boolean(finalExt && DANGEROUS_EXTENSIONS.has(finalExt));
  if (isExec && prevExt && DECEPTIVE_LURE_EXTENSIONS.has(prevExt)) {
    isDoubleExtension = true;
    addSignal('critical', `Disguised double extension detected (.${prevExt}.${finalExt}).`);
  }

  if (!isDoubleExtension && SUSPICIOUS_ARCHIVE_RE.test(cleanedName)) {
    addSignal('medium', 'Suspicious archive filename commonly used in scams or unwanted software.');
  }

  const mime = String(item?.mime || '').toLowerCase().split(';')[0].trim();
  if (mime && EXECUTABLE_MIMES.has(mime) && finalExt && DECEPTIVE_LURE_EXTENSIONS.has(finalExt)) {
    addSignal('critical', `File type mismatch: executable content disguised as .${finalExt}.`);
  } else if (mime && ARCHIVE_OR_DOC_MIMES.has(mime) && isExec) {
    addSignal('high', `File type mismatch: declared ${mime} but ends in .${finalExt}.`);
  }

  // Known malicious source or referrer domain
  if (context.isMaliciousOrigin) {
    addSignal('critical', 'Download originated from a known dangerous or scam website.');
  }

  // Behavioral context signals
  if (context.hadUserGesture === false && (isExec || SUSPICIOUS_ARCHIVE_RE.test(cleanedName))) {
    addSignal('high', 'Download started without an obvious user click.');
  }
  if ((context.recentBurstCount || 0) >= 3) {
    addSignal('high', `Multiple unexpected downloads started rapidly (${context.recentBurstCount} files).`);
  }
  if (context.suspiciousRedirect) {
    addSignal('high', 'Download followed a suspicious redirect chain.');
  }

  // URL risk signals
  const url = String(item?.url || '');
  if ((url.startsWith('blob:') || url.startsWith('data:')) && isExec) {
    addSignal('high', 'Executable was created inside the webpage (possible drive-by download).');
  } else if (url.startsWith('http://') && isExec) {
    addSignal('high', 'Executable downloaded over an unencrypted HTTP connection.');
  }

  // Chrome Safe Browsing danger enum
  const danger = String(item?.danger || 'safe');
  const criticalDanger = new Set(['url', 'content', 'host', 'accountCompromise', 'deepScannedOpenedDangerous']);
  const highDanger = new Set(['file', 'unwanted', 'deepScannedFailed']);
  if (criticalDanger.has(danger)) {
    addSignal('critical', `Chrome Safe Browsing flagged this download as dangerous (${danger}).`);
  } else if (highDanger.has(danger)) {
    addSignal('high', `Chrome Safe Browsing warned about this file (${danger}).`);
  } else if (danger === 'uncommon') {
    addSignal('medium', 'Chrome Safe Browsing notes this file is rarely downloaded.');
  }

  // Multi-signal policy: a single ordinary executable from HTTPS with user gesture is NOT treated as malicious
  if (isExec && signalCount === 0) {
    if (context.trustedOrigin) {
      return {
        filename: baseName || '(unnamed)',
        finalExt,
        prevExt,
        severity: 'low',
        outcome: 'allow',
        flagged: false,
        isDoubleExtension: false,
        hasBidiSpoof: false,
        danger,
        reasons: [],
        signalCount: 0,
        disclaimer: 'Metadata heuristic check only — not a byte-level antivirus scan.',
      };
    }
    return {
      filename: baseName || '(unnamed)',
      finalExt,
      prevExt,
      severity: 'low',
      outcome: 'allow',
      flagged: false,
      isDoubleExtension: false,
      hasBidiSpoof: false,
      danger,
      reasons: [`Normal executable file (.${finalExt}) — only run software from sources you trust.`],
      signalCount: 0,
      disclaimer: 'Metadata heuristic check only — not a byte-level antivirus scan.',
    };
  }

  // Trusted site override avoids warning on benign multi-file or custom downloads unless Safe Browsing critical
  if (context.trustedOrigin && !criticalDanger.has(danger) && !isDoubleExtension && !hasBidiSpoof) {
    return {
      filename: baseName || '(unnamed)',
      finalExt,
      prevExt,
      severity: 'low',
      outcome: 'allow',
      flagged: false,
      isDoubleExtension,
      hasBidiSpoof,
      danger,
      reasons: [],
      signalCount,
      disclaimer: 'Metadata heuristic check only — not a byte-level antivirus scan.',
    };
  }

  let outcome = 'allow';
  if (severity === 'critical') outcome = 'interrupt';
  else if (severity === 'high' || severity === 'medium') outcome = 'warn';

  return {
    filename: baseName || '(unnamed)',
    finalExt,
    prevExt,
    severity,
    outcome,
    flagged: outcome !== 'allow',
    isDoubleExtension,
    hasBidiSpoof,
    danger,
    reasons,
    signalCount,
    disclaimer: 'Metadata heuristic check only — not a byte-level antivirus scan.',
  };
}

/**
 * Fake Download Button detector using multiple explainable signals.
 * NEVER flags legitimate buttons solely because their label says "Download".
 */
export function analyzeFakeDownloadButton({
  label = '',
  href = '',
  pageOrigin = '',
  insideAdContainer = false,
  competingDownloadButtons = 0,
  redirectsViaAdDomain = false,
  hasGenericImageOnly = false,
} = {}) {
  const txt = String(label || '').trim().toLowerCase();
  const looksLikeDownloadCta = /\b(download|free download|get file|start download|install now|update now|fast download)\b/i.test(txt);
  if (!looksLikeDownloadCta && !hasGenericImageOnly) {
    return { suspicious: false, confidence: 'none', reasons: [] };
  }

  const reasons = [];
  if (insideAdContainer) reasons.push('Appears inside a known advertisement container.');
  if (redirectsViaAdDomain) reasons.push('Links through a known advertising or redirect host.');

  let external = false;
  if (href && pageOrigin) {
    try {
      const target = new URL(href, pageOrigin);
      const origin = new URL(pageOrigin);
      if (target.origin !== origin.origin) {
        external = true;
        const tld = target.hostname.split('.').pop()?.toLowerCase() || '';
        if (RISKY_TLDS.has(tld) || target.hostname.includes('xn--')) {
          reasons.push(`Points to a suspicious external domain (${target.hostname}).`);
        }
      }
    } catch {
      // ignore unparseable href
    }
  }

  if (external && competingDownloadButtons >= 3) {
    reasons.push('Multiple competing download buttons point to different external websites.');
  }
  if (hasGenericImageOnly && external && insideAdContainer) {
    reasons.push('Image-only advertisement button mimicking a download control.');
  }

  // Require strong multi-signal match (or ad-container + download CTA) to avoid hiding legitimate buttons
  const highConfidence = (insideAdContainer && (external || redirectsViaAdDomain)) || reasons.length >= 2;
  return {
    suspicious: highConfidence,
    confidence: highConfidence ? 'high' : reasons.length === 1 ? 'low' : 'none',
    reasons,
  };
}

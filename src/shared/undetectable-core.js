// src/shared/undetectable-core.js — UDAAN Shield 2.1.0
// Original, pure, dependency-free decision logic for Undetectable Mode.
// Zero browser API dependencies so every rule is directly unit-testable in Node.js.
// Strictly preserves authentication, login, payment, checkout, and paywall UIs.

export const AD_PROBE_URL_RE = new RegExp(
  [
    '^https?:\\/\\/(?:[^/]+\\.)?googlesyndication\\.com\\/pagead\\/js\\/adsbygoogle\\.js(?:[?#]|$)',
    '^https?:\\/\\/(?:[^/]+\\.)?doubleclick\\.net\\/(?:tag\\/js\\/gpt\\.js|instream\\/ad_status\\.js)(?:[?#]|$)',
    '^https?:\\/\\/(?:[^/]+\\.)?googletagservices\\.com\\/tag\\/js\\/gpt\\.js(?:[?#]|$)',
    '^https?:\\/\\/(?:[^/]+\\.)?securepubads\\.g\\.doubleclick\\.net\\/tag\\/js\\/gpt\\.js(?:[?#]|$)',
    '^https?:\\/\\/(?:[^/]+\\.)?imasdk\\.googleapis\\.com\\/js\\/sdkloader\\/ima3\\.js(?:[?#]|$)',
    '^https?:\\/\\/[^/]+\\/(?:pagead\\/js\\/adsbygoogle|adsbox|adframe|ad-banner|banner-ad|ads|ad|prebid|pubads_impl)\\.js(?:[?#]|$)',
  ].join('|'),
  'i'
);

export const BAIT_SELECTORS = Object.freeze([
  '.adsbox',
  '.adsbygoogle',
  '.ad-banner',
  '.banner-ad',
  '.pub_300x250',
  '.pub_300x250m',
  '.pub_728x90',
  '.text-ad',
  '.textAd',
  '.text_ad',
  '.text-ad-links',
  '.ad-slot',
  '.ad-unit',
  '.ad-placement',
  '.ad-container',
  '#AD_300',
  '#adsbox',
  '#ad-container',
  '#ad-banner',
  '#ad_box',
  '#google_ads_frame',
  '[id^="div-gpt-ad"]',
]);

// Strong phrasing indicating an anti-adblock notice (NOT paywall/subscription/auth)
export const ANTI_ADBLOCK_TEXT_RE = new RegExp(
  [
    'ad\\s*-?\\s*blocker\\s+(?:is\\s+)?detected',
    'we\\s+(?:noticed|detected|see)\\s+(?:that\\s+)?(?:you(?:\'re|\\s+are)\\s+using|an?)\\s+ad\\s*-?\\s*blocker',
    '(?:please\\s+)?(?:disable|turn\\s+off|pause|deactivate)\\s+your\\s+ad\\s*-?\\s*blocker',
    '(?:please\\s+)?allow\\s+ads\\s+(?:on|to\\s+continue|for)\\b',
    '(?:please\\s+)?whitelist\\s+(?:us|this\\s+(?:site|website))',
    'ad\\s*-?\\s*blocking\\s+(?:software|extension|plugin)\\s+(?:detected|is\\s+enabled|may)',
    'ad\\s*-?\\s*blockers\\s+(?:are\\s+not\\s+allowed|violate\\s+youtube)',
    'video\\s+player\\s+will\\s+be\\s+blocked\\s+after\\s+\\d+\\s+video',
  ].join('|'),
  'i'
);

// Hard safety denylist: NEVER touch login, auth, checkout, payments, CAPTCHA, or paywalls
export const PROTECTED_OVERLAY_RE = new RegExp(
  [
    '\\b(?:sign\\s*in|log\\s*in|sign\\s*up|create\\s+(?:an\\s+)?account|forgot\\s+password|two-?factor|verification\\s+code|oauth|sso)\\b',
    '\\b(?:paywall|subscribe\\s+to\\s+(?:read|continue|unlock)|subscription\\s+required|members?-?only|become\\s+a\\s+member|free\\s+trial|start\\s+your\\s+trial|billing|checkout|credit\\s+card|payment\\s+(?:method|details|required))\\b',
    '\\b(?:captcha|verify\\s+you\\s+are\\s+human|i\\s+am\\s+not\\s+a\\s+robot|cookie\\s+(?:consent|preferences|settings))\\b',
  ].join('|'),
  'i'
);

// YouTube-specific non-adblock dialogs that must ALWAYS stay intact
export const YT_PROTECTED_DIALOG_RE = new RegExp(
  [
    '\\b(?:sign\\s*in|youtube\\s+premium|try\\s+it\\s+free|channel\\s+membership|join\\s+this\\s+channel|age-?restricted|confirm\\s+your\\s+age|buy\\s+or\\s+rent|rent\\s+or\\s+buy|community\\s+guidelines)\\b',
  ].join('|'),
  'i'
);

/**
 * Determine whether Undetectable Mode is active for a given hostname.
 * Respects global enable, pause timer, site allowlist, siteRelaxed, and per-site overrides.
 */
export function isUndetectableActiveForHost(settings, hostname) {
  if (!settings || settings.enabled === false) return false;
  if (settings.pausedUntil && settings.pausedUntil > Date.now()) return false;

  const host = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
  if (!host) return false;

  if (Array.isArray(settings.allowlist)) {
    for (const entry of settings.allowlist) {
      if (typeof entry !== 'string') continue;
      const e = entry.toLowerCase();
      if (host === e || host.endsWith('.' + e)) return false;
    }
  }

  if (settings.siteRelaxed?.[host]?.undetectable === true) return false;

  const um = settings.undetectableMode;
  const siteModes = um?.siteModes && typeof um.siteModes === 'object' ? um.siteModes : {};

  // Exact host override takes highest precedence, then nearest parent domain
  const parts = host.split('.').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const candidate = parts.slice(i).join('.');
    if (Object.prototype.hasOwnProperty.call(siteModes, candidate)) {
      if (typeof siteModes[candidate] === 'boolean') return siteModes[candidate];
    }
  }

  return um?.enabled === true;
}

/**
 * Returns true if a URL is strictly one of the known narrow ad-probe script URLs.
 * Never matches authentication, paywall, API, media, or normal site endpoints.
 */
export function isAdProbeUrl(url, baseUrl = 'https://example.invalid/') {
  if (typeof url !== 'string' || !url) return false;
  if (url.length > 512) return false;
  let candidate = url;
  if (!/^https?:\/\//i.test(candidate)) {
    try {
      candidate = new URL(candidate, baseUrl).href;
    } catch {
      return false;
    }
  }
  return AD_PROBE_URL_RE.test(candidate);
}

/**
 * Pure predicate deciding whether a bait-selector element is strictly an empty/decoy probe
 * (and NOT a real ad containing media, iframes, links, or promotional text).
 */
export function isEmptyBaitDescriptor(desc) {
  if (!desc || typeof desc !== 'object') return false;
  if (desc.hasIframe || desc.hasImg || desc.hasVideo || desc.hasAudio || desc.hasLink || desc.hasSvg || desc.hasCanvas) {
    return false;
  }
  if (desc.hasForm || desc.hasPasswordInput) return false;
  const childCount = Number(desc.elementChildCount) || 0;
  if (childCount > 0) return false;
  const text = typeof desc.trimmedText === 'string' ? desc.trimmedText : '';
  // Allow empty, single NBSP/whitespace, or tiny 1-2 char probe placeholders like "ad" / "."
  if (text.length > 3) return false;
  return true;
}

/**
 * Pure classifier for anti-adblock overlays.
 * Returns { match: boolean, reason: string } — conservative by design.
 */
export function classifyOverlayDescriptor(desc) {
  if (!desc || typeof desc !== 'object') return { match: false, reason: 'invalid' };
  const tag = String(desc.tagName || '').toLowerCase();
  if (['html', 'body', 'main', 'article', 'header', 'nav', 'footer', 'form'].includes(tag)) {
    return { match: false, reason: 'protected_tag' };
  }
  if (desc.hasPasswordInput || desc.hasPaymentInput || desc.hasVideoPlayer) {
    return { match: false, reason: 'protected_content' };
  }

  const text = String(desc.text || '').slice(0, 1200);
  if (!text) return { match: false, reason: 'empty' };

  const isYouTube = Boolean(desc.isYouTube);
  const isYtEnforcementTag = tag === 'ytd-enforcement-message-view-model';

  // Hard safety denylist — never bypass login, paywalls, subscriptions, or checkout
  if (PROTECTED_OVERLAY_RE.test(text)) {
    return { match: false, reason: 'protected_text' };
  }
  if (isYouTube && YT_PROTECTED_DIALOG_RE.test(text)) {
    return { match: false, reason: 'yt_protected_dialog' };
  }

  const isModalLike = Boolean(
    isYtEnforcementTag ||
    desc.role === 'dialog' ||
    desc.role === 'alertdialog' ||
    desc.position === 'fixed' ||
    desc.position === 'sticky' ||
    tag === 'tp-yt-paper-dialog'
  );

  if (!isModalLike) return { match: false, reason: 'not_modal' };

  if (ANTI_ADBLOCK_TEXT_RE.test(text)) {
    return { match: true, reason: isYtEnforcementTag ? 'yt_enforcement' : 'anti_adblock_phrase' };
  }

  return { match: false, reason: 'no_phrase_match' };
}

/**
 * Check if any per-website override explicitly enables Undetectable Mode.
 */
export function hasAnySiteEnabled(settings) {
  const siteModes = settings?.undetectableMode?.siteModes;
  if (!siteModes || typeof siteModes !== 'object') return false;
  return Object.values(siteModes).some((v) => v === true);
}

/**
 * List normalized hostnames explicitly disabled in siteModes.
 */
export function getDisabledSiteOverrides(settings) {
  const siteModes = settings?.undetectableMode?.siteModes;
  if (!siteModes || typeof siteModes !== 'object') return [];
  return Object.entries(siteModes)
    .filter(([, v]) => v === false)
    .map(([h]) => h.toLowerCase())
    .sort();
}

/**
 * List normalized hostnames explicitly enabled in siteModes.
 */
export function getEnabledSiteOverrides(settings) {
  const siteModes = settings?.undetectableMode?.siteModes;
  if (!siteModes || typeof siteModes !== 'object') return [];
  return Object.entries(siteModes)
    .filter(([, v]) => v === true)
    .map(([h]) => h.toLowerCase())
    .sort();
}

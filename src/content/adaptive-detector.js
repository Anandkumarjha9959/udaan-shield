// src/content/adaptive-detector.js — UDAAN Shield 2.0 RC
// Lightweight, event-driven, privacy-preserving Adaptive Shield detector & cosmetic applier.
// - Applies confirmed website-scoped learned cosmetic rules immediately via <style id="udaan-adaptive-rules">.
// - Runs a single bounded idle scan (max 120 candidate containers) + optional single debounced rescan.
// - ZERO continuous high-frequency polling. ZERO page text/credential/form-value collection.
// - Unconditionally protects <video>, #movie_player, captions, player controls, login/checkout forms & nav.

(() => {
  'use strict';
  if (window.__udaanAdaptiveLoaded) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  window.__udaanAdaptiveLoaded = true;

  const AD_ATTR_RE = /(?:data-ad|data-ads|data-ad-slot|data-ad-unit|data-sponsored|data-promoted|data-google-query-id|data-gpt)/i;
  const AD_NAME_RE = /(?:^|[-_\s])(?:ad|ads|advert|advertisement|sponsored|promoted|adslot|ad-slot|ad-unit|ad-container|ad-box|promo-banner|banner-ad|native-ad)(?:$|[-_\s])/i;
  const AD_HOST_RE = /(?:doubleclick|googlesyndication|adservice|adnxs|taboola|outbrain|pubmatic|rubiconproject|criteo|mgid|revcontent|popads|adsterra)/i;
  const YT_PROMO_SEL = 'ytd-ad-slot-renderer, ytd-promoted-video-renderer, ytd-promoted-sparkles-web-renderer, ytd-banner-promo-renderer, ytd-in-feed-ad-layout-renderer, ytd-statement-banner-renderer';

  const MAX_NODES = 120;
  let active = false;
  let paused = false;
  let host = location.hostname.toLowerCase();
  let isYouTube = /(?:^|\.)youtube\.com$/.test(host);

  function buildSafeSelector(el) {
    if (!(el instanceof Element)) return null;
    const tag = el.tagName.toLowerCase();
    if (['html', 'body', 'main', 'nav', 'header', 'footer', 'form', 'input', 'video', 'audio', 'button'].includes(tag)) {
      return null;
    }
    if (el.id && /^[a-zA-Z][\w-]{1,50}$/.test(el.id) && !/\d{6,}/.test(el.id)) {
      return `#${CSS.escape(el.id)}`;
    }
    const classes = [...el.classList].filter((c) => /^[a-zA-Z][\w-]{2,38}$/.test(c) && !/\d{5,}/.test(c)).slice(0, 2);
    if (classes.length) return `${tag}.${classes.map((c) => CSS.escape(c)).join('.')}`;
    return null;
  }

  function touchesProtected(el) {
    return {
      touchesEssentialUi: Boolean(el.closest('[role="main"], [role="dialog"], [role="alertdialog"]')),
      touchesFormOrAuth: Boolean(el.querySelector('input[type="password"], input[autocomplete*="cc-"], form') || el.closest('form')),
      touchesVideoPlayer: Boolean(el.matches('video, #movie_player, .html5-video-player') || el.querySelector('video, #movie_player, .html5-video-player, .ytp-chrome-bottom') || el.closest('#movie_player, .html5-video-player')),
      touchesNavigation: Boolean(el.closest('nav, header, [role="navigation"], [role="banner"]')),
    };
  }

  function extractSignals(el) {
    const f = {};
    const attrNames = el.getAttributeNames ? el.getAttributeNames() : [];
    const idAndClass = `${el.id || ''} ${el.className && typeof el.className === 'string' ? el.className : ''}`;
    const aria = el.getAttribute('aria-label') || '';

    if (attrNames.some((n) => AD_ATTR_RE.test(n))) f.attr_ad_token = true;
    if (AD_NAME_RE.test(idAndClass)) f.container_ad_struct = true;
    if (/\b(?:sponsored|promoted|advertisement)\b/i.test(aria) || el.querySelector('[aria-label*="Sponsored" i], [aria-label*="Promoted" i], [data-sponsored], [data-ad-label]')) {
      f.sponsored_label = true;
    }

    const iframe = el.tagName === 'IFRAME' ? el : el.querySelector('iframe[src]');
    if (iframe) {
      const src = iframe.getAttribute('src') || '';
      if (src.startsWith('http') && AD_HOST_RE.test(src)) {
        f.iframe_ad_shape = true;
        f.third_party_ad_rel = true;
      }
    }

    const link = el.querySelector('a[href^="http"]');
    if (link && AD_HOST_RE.test(link.getAttribute('href') || '')) {
      f.third_party_ad_rel = true;
    }

    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (rect && rect.height >= 40 && el.children.length === 0 && AD_NAME_RE.test(idAndClass)) {
      f.placeholder_shape = true;
    }

    if (rect) {
      const st = getComputedStyle(el);
      if ((st.position === 'fixed' || st.position === 'sticky') && (f.attr_ad_token || f.sponsored_label || f.container_ad_struct)) {
        f.promo_overlay = true;
      }
    }

    if (isYouTube && el.matches?.(YT_PROMO_SEL)) {
      f.yt_promo_slot = true;
      f.container_ad_struct = true;
    }

    const prot = touchesProtected(el);
    if (prot.touchesFormOrAuth) f.is_auth_or_payment = true;
    if (prot.touchesVideoPlayer) f.is_video_player = true;
    if (prot.touchesNavigation || prot.touchesEssentialUi) f.is_nav_or_essential = true;
    return { features: f, prot };
  }

  function applyLearnedRules(rules) {
    const styleId = 'udaan-adaptive-rules';
    let styleEl = document.getElementById(styleId);
    const matching = (rules || []).filter((r) => r.siteHost === host && typeof r.selector === 'string');
    if (!matching.length) {
      styleEl?.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = matching.map((r) => `${r.selector}{display:none!important}`).join('\n');
  }

  function scanOnce() {
    if (!active || paused || document.hidden) return;
    const query = isYouTube
      ? `${YT_PROMO_SEL}, [data-ad-slot], [data-ad-unit], [data-sponsored], [class*="ad-slot"], [class*="sponsored-card"]`
      : '[data-ad], [data-ad-slot], [data-ad-unit], [data-sponsored], [data-promoted], [class*="ad-slot"], [class*="ad-unit"], [class*="sponsored"], [class*="promo-banner"], iframe[src*="doubleclick"], iframe[src*="googlesyndication"]';

    const nodes = document.querySelectorAll(query);
    const cap = Math.min(nodes.length, MAX_NODES);
    let sent = 0;

    for (let i = 0; i < cap && sent < 10; i++) {
      const el = nodes[i];
      if (el.dataset.udaanAsSeen === '1') continue;
      el.dataset.udaanAsSeen = '1';

      const sel = buildSafeSelector(el);
      if (!sel) continue;

      const { features, prot } = extractSignals(el);
      const positiveCount = Object.keys(features).filter((k) => !k.startsWith('is_') && features[k]).length;
      if (positiveCount < 2) continue;

      let matchCount = 1;
      try {
        matchCount = document.querySelectorAll(sel).length;
      } catch {
        continue;
      }

      sent += 1;
      chrome.runtime.sendMessage({
        type: 'ADAPTIVE_OBSERVE',
        payload: {
          siteHost: host,
          selector: sel,
          selectorShape: sel.replace(/#[\w-]+/, '#id'),
          matchCount,
          features,
          ...prot,
        },
      }).then((res) => {
        if (res?.action === 'promoted' && res.state?.learnedRules) {
          applyLearnedRules(res.state.learnedRules);
        }
      }).catch(() => {});
    }
  }

  async function init() {
    try {
      const { settings, adaptiveState } = await chrome.storage.local.get(['settings', 'adaptiveState']);
      if (!settings?.enabled || settings.pausedUntil > Date.now()) return;
      if (settings.adaptiveShield?.enabled === false) return;
      if (settings.adaptiveShield?.pausedUntil > Date.now()) { paused = true; return; }
      if (Array.isArray(settings.allowlist) && settings.allowlist.some((h) => host === h || host.endsWith('.' + h))) return;
      if (Array.isArray(adaptiveState?.disabledSites) && adaptiveState.disabledSites.includes(host)) return;

      active = true;
      applyLearnedRules(adaptiveState?.learnedRules || []);

      const schedule = () => {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(scanOnce, { timeout: 2000 });
        } else {
          setTimeout(scanOnce, 600);
        }
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', schedule, { once: true });
      } else {
        schedule();
      }
    } catch {
      // non-fatal
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.adaptiveState?.newValue) {
      applyLearnedRules(changes.adaptiveState.newValue.learnedRules || []);
    }
    if (changes.settings?.newValue) {
      active = Boolean(changes.settings.newValue.enabled && changes.settings.newValue.adaptiveShield?.enabled !== false);
      if (!active) document.getElementById('udaan-adaptive-rules')?.remove();
    }
  });

  if (isYouTube) {
    document.addEventListener('yt-navigate-finish', () => {
      if (active) setTimeout(scanOnce, 800);
    }, { passive: true });
  }

  init();
})();

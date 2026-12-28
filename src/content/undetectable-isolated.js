// src/content/undetectable-isolated.js — UDAAN Shield 2.1.0 (ISOLATED world)
// Event-driven, bounded compatibility module for Undetectable Mode:
// 1. Restores layout geometry strictly on EMPTY/DECOY bait elements (never unhides real ads!).
// 2. Dismisses high-confidence anti-adblock warning overlays (never login, paywall, checkout, or cookie dialogs).
// 3. Handles YouTube ad-blocker enforcement modals safely while preserving playback, captions, and auth.
// 4. Cleanly restores original inline styles and disconnects observers when disabled globally or per-site.
// Zero setInterval, zero continuous polling, zero uncontrolled DOM observers, zero telemetry.

(() => {
  'use strict';

  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  if (window.__udaanUmIsolatedLoaded) return;
  window.__udaanUmIsolatedLoaded = true;

  const BAIT_SELECTORS = [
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
  ];

  const ANTI_ADBLOCK_TEXT_RE = new RegExp(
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

  const PROTECTED_OVERLAY_RE = new RegExp(
    [
      '\\b(?:sign\\s*in|log\\s*in|sign\\s*up|create\\s+(?:an\\s+)?account|forgot\\s+password|two-?factor|verification\\s+code|oauth|sso)\\b',
      '\\b(?:paywall|subscribe\\s+to\\s+(?:read|continue|unlock)|subscription\\s+required|members?-?only|become\\s+a\\s+member|free\\s+trial|start\\s+your\\s+trial|billing|checkout|credit\\s+card|payment\\s+(?:method|details|required))\\b',
      '\\b(?:captcha|verify\\s+you\\s+are\\s+human|i\\s+am\\s+not\\s+a\\s+robot|cookie\\s+(?:consent|preferences|settings))\\b',
    ].join('|'),
    'i'
  );

  const YT_PROTECTED_DIALOG_RE = new RegExp(
    '\\b(?:sign\\s*in|youtube\\s+premium|try\\s+it\\s+free|channel\\s+membership|join\\s+this\\s+channel|age-?restricted|confirm\\s+your\\s+age|buy\\s+or\\s+rent|rent\\s+or\\s+buy|community\\s+guidelines)\\b',
    'i'
  );

  const host = location.hostname.toLowerCase();
  const isYouTube = /(?:^|\.)youtube\.com$/.test(host);

  let active = false;
  let observer = null;
  let stopTimer = null;
  let scanTimer = null;
  let passCount = 0;
  const MAX_PASSES = 16;

  // Track exact inline mutations so turning Undetectable Mode OFF restores normal behavior cleanly
  const baitOriginals = new Map();
  const overlayOriginals = new Map();
  let savedBodyOverflow = null;
  let savedDocOverflow = null;
  let savedYtOverflow = null;

  function isActiveForHost(settings) {
    if (!settings || settings.enabled === false) return false;
    if (settings.pausedUntil && settings.pausedUntil > Date.now()) return false;
    if (Array.isArray(settings.allowlist) && settings.allowlist.some((e) => typeof e === 'string' && (host === e.toLowerCase() || host.endsWith('.' + e.toLowerCase())))) {
      return false;
    }
    if (settings.siteRelaxed?.[host]?.undetectable === true) return false;

    const siteModes = settings.undetectableMode?.siteModes;
    if (siteModes && typeof siteModes === 'object') {
      const parts = host.split('.').filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const candidate = parts.slice(i).join('.');
        if (Object.prototype.hasOwnProperty.call(siteModes, candidate) && typeof siteModes[candidate] === 'boolean') {
          return siteModes[candidate];
        }
      }
    }
    return settings.undetectableMode?.enabled === true;
  }

  function isEmptyBaitElement(el) {
    if (!(el instanceof Element)) return false;
    if (el.querySelector('iframe, img, video, audio, a[href], svg, canvas, form, input[type="password"]')) {
      return false;
    }
    if (el.children.length > 0) return false;
    const text = (el.textContent || '').replace(/\u00a0/g, ' ').trim();
    return text.length <= 3;
  }

  function handleBaitElements() {
    if (!active) return;
    let nodes;
    try {
      nodes = document.querySelectorAll(BAIT_SELECTORS.join(','));
    } catch {
      return;
    }
    const cap = Math.min(nodes.length, 60);
    for (let i = 0; i < cap; i++) {
      const el = nodes[i];
      if (!isEmptyBaitElement(el)) continue;
      if (baitOriginals.has(el)) continue;

      let cs;
      try {
        cs = getComputedStyle(el);
      } catch {
        continue;
      }
      const hidden = cs.display === 'none' || cs.visibility === 'hidden' || el.offsetHeight === 0 || el.offsetWidth === 0;
      if (!hidden) continue;

      // Save exact previous inline style so disabling restores cleanly
      baitOriginals.set(el, el.getAttribute('style'));

      // Restore non-zero measurable geometry off-screen without showing any visual gap or real ad
      el.style.setProperty('display', 'block', 'important');
      el.style.setProperty('visibility', 'visible', 'important');
      el.style.setProperty('position', 'absolute', 'important');
      el.style.setProperty('left', '-9999px', 'important');
      el.style.setProperty('top', '-9999px', 'important');
      el.style.setProperty('width', el.style.width && parseInt(el.style.width, 10) > 0 ? el.style.width : '300px', 'important');
      el.style.setProperty('height', el.style.height && parseInt(el.style.height, 10) > 0 ? el.style.height : '250px', 'important');
      el.style.setProperty('pointer-events', 'none', 'important');
      el.setAttribute('aria-hidden', 'true');
    }
  }

  function isProtectedTag(el) {
    const tag = el.tagName.toLowerCase();
    return ['html', 'body', 'main', 'article', 'header', 'nav', 'footer', 'form'].includes(tag);
  }

  function shouldHideOverlay(el) {
    if (!(el instanceof Element) || isProtectedTag(el)) return false;
    if (overlayOriginals.has(el)) return false;
    if (el.id === 'udaan-risk-host') return false;
    if (el.querySelector('input[type="password"], input[autocomplete*="cc-"], video, #movie_player, .html5-video-player')) {
      return false;
    }

    const tag = el.tagName.toLowerCase();
    const isYtEnforcementTag = tag === 'ytd-enforcement-message-view-model';
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!text) return false;

    if (PROTECTED_OVERLAY_RE.test(text)) return false;
    if (isYouTube && YT_PROTECTED_DIALOG_RE.test(text)) return false;

    let role = el.getAttribute('role') || '';
    let pos = '';
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      pos = cs.position;
    } catch {
      return false;
    }

    const isModalLike =
      isYtEnforcementTag ||
      role === 'dialog' ||
      role === 'alertdialog' ||
      tag === 'tp-yt-paper-dialog' ||
      pos === 'fixed' ||
      pos === 'sticky';

    if (!isModalLike) return false;
    return ANTI_ADBLOCK_TEXT_RE.test(text);
  }

  function unlockScrollIfLocked() {
    try {
      if (document.body && getComputedStyle(document.body).overflow === 'hidden') {
        if (savedBodyOverflow === null) savedBodyOverflow = document.body.getAttribute('style');
        document.body.style.setProperty('overflow', 'auto', 'important');
      }
      if (document.documentElement && getComputedStyle(document.documentElement).overflow === 'hidden') {
        if (savedDocOverflow === null) savedDocOverflow = document.documentElement.getAttribute('style');
        document.documentElement.style.setProperty('overflow', 'auto', 'important');
      }
    } catch {
      // non-fatal
    }
  }

  function hideOverlayElement(el) {
    // On YouTube, if the enforcement view-model lives inside tp-yt-paper-dialog, hide the dialog container
    const target = isYouTube && el.tagName.toLowerCase() === 'ytd-enforcement-message-view-model'
      ? (el.closest('tp-yt-paper-dialog') || el)
      : el;

    if (overlayOriginals.has(target)) return;
    overlayOriginals.set(target, target.getAttribute('style'));
    target.style.setProperty('display', 'none', 'important');
    target.style.setProperty('visibility', 'hidden', 'important');
    target.style.setProperty('pointer-events', 'none', 'important');
    unlockScrollIfLocked();

    if (isYouTube) {
      // Hide matching overlay backdrop without touching unrelated menus
      const backdrop = document.querySelector('tp-yt-iron-overlay-backdrop.opened, tp-yt-iron-overlay-backdrop');
      if (backdrop && !overlayOriginals.has(backdrop)) {
        overlayOriginals.set(backdrop, backdrop.getAttribute('style'));
        backdrop.style.setProperty('display', 'none', 'important');
      }
      const ytApp = document.querySelector('ytd-app');
      if (ytApp && ytApp.style.overflow === 'hidden') {
        if (savedYtOverflow === null) savedYtOverflow = ytApp.getAttribute('style');
        ytApp.style.setProperty('overflow', 'auto', 'important');
      }
      // Resume playback only when a YouTube adblock enforcement dialog was just suppressed
      const video = document.querySelector('#movie_player video, video.html5-main-video');
      if (video && video.paused) {
        try {
          const p = video.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // Safe no-op if autoplay policy prevents resume
        }
      }
    }
  }

  function handleOverlays() {
    if (!active) return;
    const selector = isYouTube
      ? 'ytd-enforcement-message-view-model, tp-yt-paper-dialog, [role="dialog"], [role="alertdialog"]'
      : '[role="dialog"], [role="alertdialog"], [id*="adblock" i], [class*="adblock" i], [id*="anti-ad" i], [class*="anti-ad" i], [class*="adb-overlay" i], [class*="blocker-overlay" i], body > div';

    let candidates;
    try {
      candidates = document.querySelectorAll(selector);
    } catch {
      return;
    }
    const cap = Math.min(candidates.length, 40);
    for (let i = 0; i < cap; i++) {
      const el = candidates[i];
      if (shouldHideOverlay(el)) {
        hideOverlayElement(el);
      }
    }
  }

  function runPass() {
    if (!active || document.hidden) return;
    if (passCount >= MAX_PASSES) {
      stopObserver();
      return;
    }
    passCount += 1;
    handleBaitElements();
    handleOverlays();
  }

  function schedulePass() {
    if (!active || scanTimer !== null) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      runPass();
    }, 120);
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (stopTimer !== null) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (scanTimer !== null) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
  }

  function startObserver() {
    if (observer || !document.body) return;
    try {
      observer = new MutationObserver((mutations) => {
        if (!active) return;
        for (const m of mutations) {
          if (m.addedNodes && m.addedNodes.length > 0) {
            schedulePass();
            return;
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      // Bounded lifetime: auto-disconnect after 15 seconds to keep idle CPU/RAM near zero
      stopTimer = setTimeout(stopObserver, 15000);
    } catch {
      // non-fatal
    }
  }

  function restoreAttrStyle(el, prevStyle) {
    try {
      if (!el || !el.isConnected) return;
      if (prevStyle === null) el.removeAttribute('style');
      else el.setAttribute('style', prevStyle);
    } catch {
      // non-fatal
    }
  }

  function restoreAll() {
    stopObserver();
    for (const [el, prev] of baitOriginals.entries()) {
      restoreAttrStyle(el, prev);
      try { el.removeAttribute('aria-hidden'); } catch {}
    }
    baitOriginals.clear();

    for (const [el, prev] of overlayOriginals.entries()) {
      restoreAttrStyle(el, prev);
    }
    overlayOriginals.clear();

    if (savedBodyOverflow !== null && document.body) {
      restoreAttrStyle(document.body, savedBodyOverflow);
      savedBodyOverflow = null;
    }
    if (savedDocOverflow !== null && document.documentElement) {
      restoreAttrStyle(document.documentElement, savedDocOverflow);
      savedDocOverflow = null;
    }
    if (savedYtOverflow !== null) {
      const ytApp = document.querySelector('ytd-app');
      if (ytApp) restoreAttrStyle(ytApp, savedYtOverflow);
      savedYtOverflow = null;
    }
  }

  function activate() {
    active = true;
    passCount = 0;
    runPass();
    if (document.body) startObserver();
  }

  async function init() {
    try {
      const { settings } = await chrome.storage.local.get('settings');
      if (!isActiveForHost(settings)) return;
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', activate, { once: true });
      } else {
        activate();
      }
      if (isYouTube) {
        document.addEventListener('yt-navigate-finish', () => {
          if (!active) return;
          passCount = Math.max(0, passCount - 4);
          schedulePass();
          startObserver();
        }, { passive: true });
      }
    } catch {
      // Fail safely
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings?.newValue) return;
    const nextActive = isActiveForHost(changes.settings.newValue);
    if (nextActive && !active) {
      activate();
    } else if (!nextActive && active) {
      active = false;
      restoreAll();
    }
  });

  init();
})();

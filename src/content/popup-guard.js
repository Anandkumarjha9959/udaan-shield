// src/content/popup-guard.js — UDAAN Shield 1.2 (MAIN world, enabled in Strict/Maximum)
// Blocks un-gestured window.open pop-ups / pop-unders while ALWAYS preserving:
// - Legitimate same-origin opens
// - OAuth / SSO / Login popups
// - Payment / Checkout popups
// - Active user clicks within 1.5s

(() => {
  'use strict';
  if (window.__udaanPopupGuardInstalled) return;
  window.__udaanPopupGuardInstalled = true;

  let lastGestureAt = 0;
  const markGesture = () => { lastGestureAt = Date.now(); };
  window.addEventListener('pointerdown', markGesture, { capture: true, passive: true });
  window.addEventListener('keydown', markGesture, { capture: true, passive: true });

  const SAFE_FLOW_RE = /(oauth|authorize|signin|login|sso|auth|checkout|stripe\.com|paypal\.com|razorpay\.com|accounts\.google\.com|login\.microsoftonline\.com|github\.com\/login)/i;

  const origOpen = window.open;
  window.open = function udaanWindowOpen(url, target, features) {
    const urlStr = String(url || '');
    const hadRecentGesture = Date.now() - lastGestureAt < 1500;

    // Always allow auth, SSO, payment, or blank/same-origin user-initiated opens
    if (SAFE_FLOW_RE.test(urlStr)) {
      return origOpen.call(this, url, target, features);
    }
    try {
      const parsed = new URL(urlStr, location.href);
      if (parsed.origin === location.origin && hadRecentGesture) {
        return origOpen.call(this, url, target, features);
      }
    } catch {
      // fall through to gesture check
    }

    if (!hadRecentGesture) {
      return null;
    }
    return origOpen.call(this, url, target, features);
  };
})();

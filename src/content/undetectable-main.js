// src/content/undetectable-main.js — UDAAN Shield 2.1.0 (MAIN world, document_start)
// Minimal, original, standards-safe compatibility shims for Undetectable Mode.
// - Injected ONLY when Undetectable Mode is enabled (excluded per-site via script-manager excludeMatches).
// - Provides inert, writable, configurable stubs for common ad-script availability checks
//   (only if undefined, so legitimate scripts can overwrite them cleanly).
// - Provides a narrow fetch() fallback strictly for known ad-probe script URLs returning network/4xx failure.
// - NEVER modifies navigator, Reflect, Object.prototype, Function.prototype, cookies, or XMLHttpRequest.
// - NEVER bypasses authentication, paywalls, subscriptions, or paid content entitlements.

(() => {
  'use strict';

  const guardKey = Symbol.for('udaan.um.v1');
  try {
    if (globalThis[guardKey]) return;
    Object.defineProperty(globalThis, guardKey, {
      value: true,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  } catch {
    return;
  }

  const AD_PROBE_URL_RE = new RegExp(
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

  function defineSafeIfAbsent(name, value) {
    try {
      if (typeof window[name] !== 'undefined') return;
      Object.defineProperty(window, name, {
        value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    } catch {
      // Fail safely if page froze or sealed window property
    }
  }

  // 1. Minimal inert stubs for common ad-script availability checks
  defineSafeIfAbsent('canRunAds', true);
  defineSafeIfAbsent('isAdBlockActive', false);
  defineSafeIfAbsent('google_ad_status', 1);

  try {
    if (typeof window.adsbygoogle === 'undefined') {
      const queue = [];
      queue.loaded = true;
      queue.push = function push() {
        return 0;
      };
      defineSafeIfAbsent('adsbygoogle', queue);
    }
  } catch {
    // non-fatal
  }

  try {
    if (typeof window.googletag === 'undefined') {
      const noop = () => undefined;
      const stubSlot = {};
      stubSlot.addService = () => stubSlot;
      stubSlot.setTargeting = () => stubSlot;
      stubSlot.setCollapseEmptyDiv = () => stubSlot;
      stubSlot.defineSizeMapping = () => stubSlot;

      const pubadsObj = {
        enableSingleRequest: noop,
        collapseEmptyDivs: noop,
        disableInitialLoad: noop,
        setTargeting: () => pubadsObj,
        clearTargeting: () => pubadsObj,
        addEventListener: noop,
        removeEventListener: noop,
        refresh: noop,
        getSlots: () => [],
        enableVideoAds: noop,
      };

      const cmd = [];
      cmd.push = function push(fn) {
        if (typeof fn === 'function') {
          try {
            fn();
          } catch {
            // Do not crash host page from deferred ad callbacks
          }
        }
        return 0;
      };

      defineSafeIfAbsent('googletag', {
        apiReady: true,
        pubadsReady: true,
        cmd,
        pubads: () => pubadsObj,
        companionAds: () => ({ setRefreshUnfilledSlots: noop }),
        content: () => ({ setContent: noop }),
        enableServices: noop,
        display: noop,
        defineSlot: () => stubSlot,
        defineOutOfPageSlot: () => stubSlot,
        destroySlots: () => false,
        sizeMapping: () => ({
          addSize() { return this; },
          build: () => [],
        }),
      });
    }
  } catch {
    // non-fatal
  }

  // 2. Narrow fetch() fallback strictly for known ad-probe script URLs
  // Leaves all normal API calls, auth flows, media streams, and non-probe requests completely untouched.
  try {
    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      const wrappedFetch = async function fetch(...args) {
        let url = '';
        try {
          const raw = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
          if (raw && raw.length <= 512) {
            url = /^https?:\/\//i.test(raw) ? raw : new URL(raw, location.href).href;
          }
        } catch {
          return origFetch.apply(this, args);
        }

        const isProbe = url.length > 0 && url.length <= 512 && AD_PROBE_URL_RE.test(url);
        if (!isProbe) {
          return origFetch.apply(this, args);
        }

        try {
          const response = await origFetch.apply(this, args);
          if (response && (response.ok || response.type === 'opaque')) {
            return response;
          }
          return new Response('/* ok */', {
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': 'application/javascript; charset=utf-8' },
          });
        } catch {
          return new Response('/* ok */', {
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': 'application/javascript; charset=utf-8' },
          });
        }
      };

      // Keep fetch function non-breaking if wrapped alongside youtube-main.js
      window.fetch = wrappedFetch;
    }
  } catch {
    // Fail safely if fetch is read-only
  }
})();

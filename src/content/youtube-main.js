// src/content/youtube-main.js — UDAAN Shield 1.2 (MAIN world, youtube.com ONLY)
// Safely prunes ad metadata fields (`adPlacements`, `playerAds`, `adSlots`) from player JSON payloads.
// Preserves streamingData, captions, quality controls, live streams, and account auth.
// NEVER spoofs YouTube Premium subscriptions or bypasses paid-content entitlements.

(() => {
  'use strict';
  if (window.__udaanYtMainInstalled) return;
  window.__udaanYtMainInstalled = true;

  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots'];

  function stripAds(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    for (const k of AD_KEYS) {
      if (k in obj) delete obj[k];
    }
    if (obj.playerResponse && typeof obj.playerResponse === 'object') {
      for (const k of AD_KEYS) {
        if (k in obj.playerResponse) delete obj.playerResponse[k];
      }
    }
    if (Array.isArray(obj.entries)) {
      for (const entry of obj.entries) {
        if (entry?.command?.reelWatchEndpoint?.adClientParams?.isAd) {
          entry.command.reelWatchEndpoint.adClientParams.isAd = false;
        }
      }
    }
    return obj;
  }

  function isTargetUrl(url) {
    return typeof url === 'string' && /\/youtubei\/v1\/(player|reel\/reel_watch_sequence)/.test(url);
  }

  // Wrap fetch() strictly for YouTube player/shorts JSON endpoints
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function udaanFetch(...args) {
      const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
      const response = await origFetch.apply(this, args);
      if (!isTargetUrl(url) || !response.ok) return response;
      const ct = response.headers.get('content-type') || '';
      if (!ct.includes('json')) return response;
      try {
        const clone = response.clone();
        const json = await clone.json();
        stripAds(json);
        return new Response(JSON.stringify(json), {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      } catch {
        return response;
      }
    };
  }

  // Wrap JSON.parse lightly when parsing ytInitialPlayerResponse ad payloads
  const origParse = JSON.parse;
  JSON.parse = function udaanJsonParse(text, reviver) {
    const parsed = origParse.call(this, text, reviver);
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed.adPlacements || parsed.playerAds || parsed.adSlots) &&
      parsed.videoDetails
    ) {
      stripAds(parsed);
    }
    return parsed;
  };
})();

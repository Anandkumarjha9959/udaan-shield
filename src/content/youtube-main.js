// src/content/youtube-main.js — UDAAN Shield 2.2.0 (MAIN world, youtube.com ONLY)
// Block-first YouTube ad-blocking engine:
// 1. Intercepts SSR globals (`ytInitialPlayerResponse`, `ytInitialData`) before player reads them.
// 2. Short-circuits `/youtubei/v1/player/ad_break` & `/get_midroll_info` pre-request (fetch + XHR)
//    with a clean empty payload so zero network delay, retry loop, or black flash occurs.
// 3. Filters ad payloads/slots/renderers from `fetch()`, `XMLHttpRequest`, and `JSON.parse()` across
//    player, next (watch/playlist), browse (home/channel), search, and Shorts endpoints.
// 4. Reports genuinely prevented ads (`postMessage` -> isolated bridge -> REPORT_YT_BLOCKED).
// Preserves streamingData, captions/subtitles, storyboards/seeking, quality, playlists,
// live streams, playabilityStatus, account auth, Premium, and member-only gates.

(() => {
  'use strict';

  const guardKey = Symbol.for('udaan.yt.main.v22');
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

  const YT_AD_BREAK_URL_RE = /^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtube-nocookie\.com)\/(?:youtubei\/v1\/player\/ad_break|get_midroll_info)(?:[?#]|$)/i;
  const YT_TARGET_JSON_URL_RE = /^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtube-nocookie\.com)\/youtubei\/v1\/(?:player|next|browse|search|reel\/reel_watch_sequence|reel\/reel_item_watch)(?:[?#]|$)/i;

  const PLAYER_AD_KEYS = [
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreaks',
    'adBreakHeartbeatParams',
    'adBreakParams',
  ];

  const FEED_AD_KEYS = [
    'adSlotRenderer',
    'promotedSparklesWebRenderer',
    'promotedSparklesTextSearchRenderer',
    'promotedVideoRenderer',
    'displayAdRenderer',
    'bannerPromoRenderer',
    'statementBannerRenderer',
    'actionCompanionAdRenderer',
    'companionSlotRenderer',
    'searchPyvRenderer',
    'inFeedAdLayoutRenderer',
    'fullWidthSquareImageLayoutRenderer',
    'carouselAdRenderer',
    'videoDisplayButtonGroupRenderer',
    'linearAdSequenceRenderer',
    'instreamAdPlayerOverlayRenderer',
  ];

  const PROTECTED_KEYS = new Set([
    'streamingData',
    'captions',
    'videoDetails',
    'playabilityStatus',
    'storyboards',
    'microformat',
    'attestation',
    'heartbeatParams',
    'endscreen',
    'cards',
    'paidContentOverlay',
    'playerLegacyDesktopYpcOfferRenderer',
    'ypcTrailerRenderer',
  ]);

  let pendingBlocked = 0;
  let flushTimer = null;

  function reportBlocked(count, source) {
    if (!Number.isFinite(count) || count <= 0) return;
    pendingBlocked += count;
    if (flushTimer !== null) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      const total = Math.min(50, pendingBlocked);
      pendingBlocked = 0;
      if (total <= 0) return;
      try {
        window.postMessage(
          { __udaanYtEvent: 'blocked', count: total, source: String(source || 'player') },
          location.origin
        );
      } catch {
        // non-fatal
      }
    }, 250);
  }

  function resolveUrl(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > 2048) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    try {
      return new URL(raw, location.href).href;
    } catch {
      return '';
    }
  }

  function isAdListItem(item) {
    if (!item || typeof item !== 'object') return false;
    for (let i = 0; i < FEED_AD_KEYS.length; i++) {
      const k = FEED_AD_KEYS[i];
      if (k in item && item[k]) return true;
    }
    const rich = item.richItemRenderer?.content;
    if (rich && typeof rich === 'object') {
      for (let i = 0; i < FEED_AD_KEYS.length; i++) {
        const k = FEED_AD_KEYS[i];
        if (k in rich && rich[k]) return true;
      }
    }
    if (item.command?.reelWatchEndpoint?.adClientParams?.isAd === true) return true;
    if (item.reelItemRenderer?.adClientParams?.isAd === true) return true;
    if (item.reelPlayerOverlayRenderer?.adBadgeRenderer) return true;
    if (item.engagementPanelSectionListRenderer?.targetId === 'engagement-panel-ads') return true;
    return false;
  }

  function stripPlayerAds(obj) {
    if (!obj || typeof obj !== 'object') return 0;
    let removed = 0;

    const stripKeys = (target) => {
      if (!target || typeof target !== 'object') return;
      for (let i = 0; i < PLAYER_AD_KEYS.length; i++) {
        const k = PLAYER_AD_KEYS[i];
        if (!(k in target)) continue;
        const val = target[k];
        if (Array.isArray(val)) {
          if (val.length > 0) removed += val.length;
        } else if (val !== undefined && val !== null && val !== '' && val !== false) {
          removed += 1;
        }
        delete target[k];
      }
      if (target.playerConfig?.adConfig && typeof target.playerConfig.adConfig === 'object') {
        delete target.playerConfig.adConfig;
        removed += 1;
      }
    };

    stripKeys(obj);
    if (obj.playerResponse && typeof obj.playerResponse === 'object') {
      stripKeys(obj.playerResponse);
    }

    if (Array.isArray(obj.entries)) {
      const filtered = [];
      for (let i = 0; i < obj.entries.length; i++) {
        const entry = obj.entries[i];
        if (isAdListItem(entry)) {
          removed += 1;
          continue;
        }
        if (entry?.command?.reelWatchEndpoint?.adClientParams?.isAd) {
          entry.command.reelWatchEndpoint.adClientParams.isAd = false;
          removed += 1;
        }
        filtered.push(entry);
      }
      if (filtered.length !== obj.entries.length) {
        obj.entries = filtered;
      }
    }

    if (Array.isArray(obj.engagementPanels)) {
      const filteredPanels = obj.engagementPanels.filter((p) => {
        if (p?.engagementPanelSectionListRenderer?.targetId === 'engagement-panel-ads') {
          removed += 1;
          return false;
        }
        return true;
      });
      if (filteredPanels.length !== obj.engagementPanels.length) {
        obj.engagementPanels = filteredPanels;
      }
    }

    return removed;
  }

  function stripFeedAds(root, maxDepth = 10, maxVisits = 2500) {
    if (!root || typeof root !== 'object') return 0;
    let removed = stripPlayerAds(root);
    let visits = 0;
    const stack = [{ node: root, depth: 0 }];

    while (stack.length > 0 && visits < maxVisits) {
      const { node, depth } = stack.pop();
      if (!node || typeof node !== 'object' || depth > maxDepth) continue;
      visits += 1;

      if (Array.isArray(node)) {
        let write = 0;
        for (let i = 0; i < node.length; i++) {
          const item = node[i];
          if (isAdListItem(item)) {
            removed += 1;
            continue;
          }
          node[write++] = item;
          if (item && typeof item === 'object' && depth + 1 <= maxDepth) {
            stack.push({ node: item, depth: depth + 1 });
          }
        }
        node.length = write;
        continue;
      }

      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (PROTECTED_KEYS.has(key)) continue;
        if (key === 'playerResponse' && node[key] && typeof node[key] === 'object') {
          removed += stripPlayerAds(node[key]);
          continue;
        }
        if (FEED_AD_KEYS.includes(key)) {
          if (node[key]) removed += 1;
          delete node[key];
          continue;
        }
        const child = node[key];
        if (child && typeof child === 'object' && depth + 1 <= maxDepth) {
          stack.push({ node: child, depth: depth + 1 });
        }
      }
    }

    return removed;
  }

  function installGlobalTrap(propName, filterFn, source) {
    try {
      let current = window[propName];
      if (current && typeof current === 'object') {
        const count = filterFn(current);
        if (count > 0) reportBlocked(count, source);
      }
      const desc = Object.getOwnPropertyDescriptor(window, propName);
      if (desc && desc.configurable === false) return;

      Object.defineProperty(window, propName, {
        configurable: true,
        enumerable: true,
        get() {
          return current;
        },
        set(val) {
          if (val && typeof val === 'object') {
            try {
              const count = filterFn(val);
              if (count > 0) reportBlocked(count, source);
            } catch {
              // Fail safely — never prevent player init
            }
          }
          current = val;
        },
      });
    } catch {
      // Fail safely if property is sealed
    }
  }

  // 1. Intercept SSR globals before YouTube's player script reads them
  installGlobalTrap('ytInitialPlayerResponse', stripPlayerAds, 'ssr_player');
  installGlobalTrap('ytInitialData', stripFeedAds, 'ssr_feed');

  function makeEmptyAdBreakResponse() {
    return new Response(JSON.stringify({ playerAds: [], adSlots: [], adBreaks: [] }), {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  // 2. Wrap fetch() strictly for YouTube ad-break short-circuit & InnerTube JSON filtering
  try {
    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = async function fetch(...args) {
        let absUrl = '';
        try {
          const raw = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
          absUrl = resolveUrl(raw);
        } catch {
          return origFetch.apply(this, args);
        }

        // Pre-request short-circuit: mid-roll ad_break never hits the network
        if (absUrl && YT_AD_BREAK_URL_RE.test(absUrl)) {
          reportBlocked(1, 'ad_break_fetch');
          return makeEmptyAdBreakResponse();
        }

        const response = await origFetch.apply(this, args);
        if (!absUrl || !YT_TARGET_JSON_URL_RE.test(absUrl) || !response.ok) return response;
        const ct = response.headers.get('content-type') || '';
        if (!ct.includes('json')) return response;

        try {
          const json = await response.clone().json();
          const isPlayer = /\/youtubei\/v1\/(?:player|reel\/)/.test(absUrl);
          const removed = isPlayer ? stripPlayerAds(json) : stripFeedAds(json);
          if (removed > 0) {
            reportBlocked(removed, isPlayer ? 'fetch_player' : 'fetch_feed');
          } else {
            return response;
          }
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
  } catch {
    // non-fatal
  }

  // 3. Wrap XMLHttpRequest strictly for YouTube ad-break short-circuit & InnerTube JSON filtering
  try {
    const xhrMeta = new WeakMap();
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function open(method, url, ...rest) {
      const absUrl = resolveUrl(typeof url === 'string' ? url : String(url || ''));
      xhrMeta.set(this, { url: absUrl, isAdBreak: Boolean(absUrl && YT_AD_BREAK_URL_RE.test(absUrl)), isTarget: Boolean(absUrl && YT_TARGET_JSON_URL_RE.test(absUrl)) });
      return origOpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function send(...args) {
      const meta = xhrMeta.get(this);
      if (meta?.isAdBreak) {
        reportBlocked(1, 'ad_break_xhr');
        const body = JSON.stringify({ playerAds: [], adSlots: [], adBreaks: [] });
        try {
          Object.defineProperty(this, 'readyState', { value: 4, configurable: true });
          Object.defineProperty(this, 'status', { value: 200, configurable: true });
          Object.defineProperty(this, 'statusText', { value: 'OK', configurable: true });
          Object.defineProperty(this, 'responseText', { value: body, configurable: true });
          Object.defineProperty(this, 'response', { value: this.responseType === 'json' ? JSON.parse(body) : body, configurable: true });
        } catch {
          // fallback if sealed
        }
        queueMicrotask(() => {
          this.dispatchEvent(new Event('readystatechange'));
          this.dispatchEvent(new ProgressEvent('load'));
          this.dispatchEvent(new ProgressEvent('loadend'));
        });
        return;
      }

      if (meta?.isTarget) {
        const self = this;
        const onLoad = () => {
          try {
            if (self.status < 200 || self.status >= 300) return;
            const isPlayer = /\/youtubei\/v1\/(?:player|reel\/)/.test(meta.url);
            if (self.responseType === 'json' && self.response && typeof self.response === 'object') {
              const removed = isPlayer ? stripPlayerAds(self.response) : stripFeedAds(self.response);
              if (removed > 0) reportBlocked(removed, isPlayer ? 'xhr_player' : 'xhr_feed');
              return;
            }
            if ((self.responseType === '' || self.responseType === 'text') && typeof self.responseText === 'string' && self.responseText.startsWith('{')) {
              const parsed = JSON.parse(self.responseText);
              const removed = isPlayer ? stripPlayerAds(parsed) : stripFeedAds(parsed);
              if (removed > 0) {
                reportBlocked(removed, isPlayer ? 'xhr_player' : 'xhr_feed');
                const nextText = JSON.stringify(parsed);
                Object.defineProperty(self, 'responseText', { value: nextText, configurable: true });
                Object.defineProperty(self, 'response', { value: nextText, configurable: true });
              }
            }
          } catch {
            // fail safely
          }
        };
        this.addEventListener('readystatechange', () => {
          if (this.readyState === 4) onLoad();
        });
      }

      return origSend.apply(this, args);
    };
  } catch {
    // non-fatal
  }

  // 4. Filter JSON.parse() payloads carrying YouTube ad structures (player, ad_break, Shorts)
  try {
    const origParse = JSON.parse;
    JSON.parse = function parse(text, reviver) {
      const parsed = origParse.call(this, text, reviver);
      if (parsed && typeof parsed === 'object') {
        const hasPlayerAds =
          parsed.adPlacements ||
          parsed.playerAds ||
          parsed.adSlots ||
          parsed.adBreaks ||
          parsed.adBreakHeartbeatParams ||
          (parsed.playerResponse && (parsed.playerResponse.adPlacements || parsed.playerResponse.playerAds || parsed.playerResponse.adSlots));
        if (hasPlayerAds && (parsed.videoDetails || parsed.adBreaks || parsed.playerResponse || parsed.entries)) {
          try {
            const removed = stripPlayerAds(parsed);
            if (removed > 0) reportBlocked(removed, 'json_parse');
          } catch {
            // fail safely
          }
        }
      }
      return parsed;
    };
  } catch {
    // non-fatal
  }
})();

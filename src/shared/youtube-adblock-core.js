// src/shared/youtube-adblock-core.js — UDAAN Shield 2.2.0
// Original, pure, dependency-free block-first YouTube ad filtering core.
// Zero browser API dependencies so every rule is directly unit-testable in Node.js.
// Strictly preserves streamingData, captions/subtitles, seeking storyboards, quality,
// live stream metadata, playlists, playabilityStatus, auth, Premium, and member-only gates.

export const YT_AD_BREAK_URL_RE = /^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtube-nocookie\.com)\/(?:youtubei\/v1\/player\/ad_break|get_midroll_info)(?:[?#]|$)/i;

export const YT_TARGET_JSON_URL_RE = /^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtube-nocookie\.com)\/youtubei\/v1\/(?:player|next|browse|search|reel\/reel_watch_sequence|reel\/reel_item_watch)(?:[?#]|$)/i;

export const YT_PLAYER_AD_KEYS = Object.freeze([
  'adPlacements',
  'playerAds',
  'adSlots',
  'adBreaks',
  'adBreakHeartbeatParams',
  'adBreakParams',
]);

// Renderer keys representing pure ads in feed, search, watch-next, playlist, and Shorts JSON
export const YT_FEED_AD_RENDERER_KEYS = Object.freeze([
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
]);

// Keys that must NEVER be descended into or modified (preserves video/audio/captions/auth/seeking/paywalls)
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

export function resolveAbsoluteUrl(rawUrl, baseUrl = 'https://www.youtube.com/') {
  if (typeof rawUrl !== 'string' || !rawUrl) return '';
  if (rawUrl.length > 2048) return '';
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  try {
    return new URL(rawUrl, baseUrl).href;
  } catch {
    return '';
  }
}

export function isAdBreakEndpoint(rawUrl, baseUrl = 'https://www.youtube.com/') {
  const abs = resolveAbsoluteUrl(rawUrl, baseUrl);
  return abs ? YT_AD_BREAK_URL_RE.test(abs) : false;
}

export function isTargetInnerTubeJsonUrl(rawUrl, baseUrl = 'https://www.youtube.com/') {
  const abs = resolveAbsoluteUrl(rawUrl, baseUrl);
  return abs ? YT_TARGET_JSON_URL_RE.test(abs) : false;
}

export function buildEmptyAdBreakPayload() {
  return {
    playerAds: [],
    adSlots: [],
    adBreaks: [],
  };
}

function isAdListItem(item) {
  if (!item || typeof item !== 'object') return false;

  // Direct ad renderer keys
  for (const k of YT_FEED_AD_RENDERER_KEYS) {
    if (k in item && item[k]) return true;
  }

  // Feed item wrapping an adSlotRenderer (richItemRenderer.content.adSlotRenderer)
  if (item.richItemRenderer?.content) {
    const content = item.richItemRenderer.content;
    for (const k of YT_FEED_AD_RENDERER_KEYS) {
      if (k in content && content[k]) return true;
    }
  }

  // Shorts entry marked explicitly as an ad
  if (item.command?.reelWatchEndpoint?.adClientParams?.isAd === true) return true;
  if (item.reelItemRenderer?.adClientParams?.isAd === true) return true;
  if (item.reelPlayerOverlayRenderer?.adBadgeRenderer) return true;

  // Explicit ad companion engagement panel
  if (item.engagementPanelSectionListRenderer?.targetId === 'engagement-panel-ads') return true;

  return false;
}

/**
 * Remove pre-roll / mid-roll / Shorts ad metadata from a YouTube playerResponse object.
 * Mutates obj in-place for zero-copy performance and returns the number of ad items/fields stripped.
 */
export function stripPlayerAds(obj) {
  if (!obj || typeof obj !== 'object') return 0;
  let removed = 0;

  const stripKeys = (target) => {
    if (!target || typeof target !== 'object') return;
    for (const k of YT_PLAYER_AD_KEYS) {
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

  // Nested auxiliaryUi companion ads
  if (Array.isArray(obj.auxiliaryUi?.messageRenderers?.upsellDialogRenderer)) {
    // intentionally untouched (non-ad UI)
  }

  // Shorts reelWatchSequenceResponse entries
  if (Array.isArray(obj.entries)) {
    const before = obj.entries.length;
    const filtered = [];
    for (const entry of obj.entries) {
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
    if (filtered.length !== before) {
      obj.entries = filtered;
    }
  }

  // Strip top-level adSlots / companion panels while keeping organic video/playlist data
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

/**
 * Bounded recursive filter for InnerTube feed / search / watch-next / playlist / Shorts payloads.
 * Removes ad renderers from arrays while preserving organic videos, playlists, comments,
 * live chat, chapters, captions, streamingData, and paywall/auth gates.
 */
export function stripFeedAds(root, maxDepth = 10, maxVisits = 2500) {
  if (!root || typeof root !== 'object') return 0;
  let removed = 0;
  let visits = 0;

  // First handle top-level player fields if present
  removed += stripPlayerAds(root);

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

    for (const key of Object.keys(node)) {
      if (PROTECTED_KEYS.has(key)) continue;
      if (key === 'playerResponse' && node[key] && typeof node[key] === 'object') {
        removed += stripPlayerAds(node[key]);
        continue;
      }
      if (YT_FEED_AD_RENDERER_KEYS.includes(key)) {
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

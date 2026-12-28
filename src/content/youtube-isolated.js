// src/content/youtube-isolated.js — UDAAN Shield 2.2.0 (ISOLATED world, youtube.com ONLY)
// Companion to block-first `youtube-main.js`:
// - Runs at document_start so cosmetic CSS prevents ad flashes and postMessage bridge catches SSR blocks.
// - Reports genuinely prevented ads via `REPORT_YT_BLOCKED` (separate from fallback skips!).
// - Retains fast-forward / auto-skip STRICTLY as a fallback when an ad still enters `#movie_player`
//   (e.g., server-side stitched ad / SSAI).
// - Saves and restores BOTH `video.muted` and `video.playbackRate` when fallback finishes.
// - Preserves live streams, captions, seeking, playlists, Shorts, fullscreen, PiP, and auth.
// - Zero setInterval, zero documentElement observers.

(() => {
  'use strict';

  if (window.__udaanYtIsolatedLoaded) return;
  window.__udaanYtIsolatedLoaded = true;

  const SKIP_SELECTORS = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-modern',
    '.videoAdUiSkipButton',
  ].join(',');

  const host = location.hostname.toLowerCase();
  let enabledForHost = true;
  let playerObserver = null;
  let adChildObserver = null;
  let attachObserver = null;
  let attachStopTimer = null;
  let watchedPlayer = null;
  let savedMute = null;
  let savedRate = null;
  let lastReportedSkip = 0;

  function checkRelaxed(settings) {
    if (!settings) return false;
    if (settings.enabled === false || (settings.pausedUntil && settings.pausedUntil > Date.now())) return true;
    if (settings.youtubeEnabled === false) return true;
    if (settings.siteRelaxed?.[host]?.youtube === true) return true;
    return Array.isArray(settings.allowlist) && settings.allowlist.some((e) => typeof e === 'string' && (host === e.toLowerCase() || host.endsWith('.' + e.toLowerCase())));
  }

  // Receive genuinely blocked-ad counts from `youtube-main.js` (same window & origin only)
  window.addEventListener('message', (event) => {
    if (!enabledForHost) return;
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.__udaanYtEvent !== 'blocked') return;
    const count = Math.max(1, Math.min(50, Math.floor(Number(data.count) || 0)));
    if (!count) return;
    try {
      chrome.runtime.sendMessage({
        type: 'REPORT_YT_BLOCKED',
        count,
        source: typeof data.source === 'string' ? data.source.slice(0, 32) : 'player',
      }).catch(() => {});
    } catch {
      // non-fatal
    }
  });

  function isLivePlayer(player) {
    if (!player) return false;
    if (player.classList.contains('ytp-live')) return true;
    const badge = player.querySelector('.ytp-live-badge');
    return Boolean(badge && getComputedStyle(badge).display !== 'none' && !badge.hasAttribute('disabled'));
  }

  function restoreVideoState(video) {
    if (!video) return;
    if (savedMute !== null) {
      try { video.muted = savedMute; } catch {}
      savedMute = null;
    }
    if (savedRate !== null) {
      try { video.playbackRate = savedRate; } catch {}
      savedRate = null;
    }
  }

  function stopAdChildObserver() {
    if (adChildObserver) {
      adChildObserver.disconnect();
      adChildObserver = null;
    }
  }

  function tryClickSkipButton(player) {
    const skipBtn = player.querySelector(SKIP_SELECTORS);
    if (!skipBtn) return false;
    if (skipBtn.disabled || skipBtn.getAttribute('aria-disabled') === 'true') return false;
    try {
      skipBtn.click();
      return true;
    } catch {
      return false;
    }
  }

  // Fallback ONLY — runs strictly if an ad slipped past network + payload + SSR blocking
  function handleFallbackAdState(player) {
    if (!player || !enabledForHost) return;
    const video = player.querySelector('video');
    if (!video) return;

    const adActive = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
    if (!adActive) {
      stopAdChildObserver();
      restoreVideoState(video);
      return;
    }

    // Watch player subtree ONLY while an ad is actively showing so skip buttons click immediately
    if (!adChildObserver) {
      adChildObserver = new MutationObserver(() => {
        if (!player.classList.contains('ad-showing') && !player.classList.contains('ad-interrupting')) {
          stopAdChildObserver();
          restoreVideoState(player.querySelector('video'));
          return;
        }
        tryClickSkipButton(player);
      });
      adChildObserver.observe(player, { childList: true, subtree: true });
    }

    const clickedSkip = tryClickSkipButton(player);

    // Never fast-forward/seek live streams or unbounded durations
    const live = isLivePlayer(player);
    const finiteAd = Number.isFinite(video.duration) && video.duration > 0 && video.duration < 180;
    if (!live && finiteAd) {
      if (savedMute === null) savedMute = video.muted;
      if (savedRate === null) savedRate = video.playbackRate || 1;
      video.muted = true;
      if (!clickedSkip && video.currentTime < video.duration - 0.15) {
        try {
          video.currentTime = video.duration;
        } catch {
          // If seeking fails during transition, gently accelerate as last resort
          try { video.playbackRate = 8; } catch {}
        }
      }
      const now = Date.now();
      if (now - lastReportedSkip > 3500) {
        lastReportedSkip = now;
        try {
          chrome.runtime.sendMessage({ type: 'REPORT_YT_SKIP' }).catch(() => {});
        } catch {
          // non-fatal
        }
      }
    } else if (clickedSkip) {
      const now = Date.now();
      if (now - lastReportedSkip > 3500) {
        lastReportedSkip = now;
        try {
          chrome.runtime.sendMessage({ type: 'REPORT_YT_SKIP' }).catch(() => {});
        } catch {
          // non-fatal
        }
      }
    }
  }

  function disconnectAll() {
    stopAdChildObserver();
    if (playerObserver) {
      playerObserver.disconnect();
      playerObserver = null;
    }
    if (attachObserver) {
      attachObserver.disconnect();
      attachObserver = null;
    }
    if (attachStopTimer !== null) {
      clearTimeout(attachStopTimer);
      attachStopTimer = null;
    }
    if (watchedPlayer) {
      restoreVideoState(watchedPlayer.querySelector('video'));
    }
    watchedPlayer = null;
  }

  function bindPlayer(player) {
    if (!player || player === watchedPlayer || !enabledForHost) return false;
    playerObserver?.disconnect();
    stopAdChildObserver();
    watchedPlayer = player;
    playerObserver = new MutationObserver(() => handleFallbackAdState(player));
    playerObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
    handleFallbackAdState(player);
    return true;
  }

  function tryAttachPlayer() {
    if (!enabledForHost) return;
    const player = document.getElementById('movie_player');
    if (player) {
      if (attachObserver) {
        attachObserver.disconnect();
        attachObserver = null;
      }
      if (attachStopTimer !== null) {
        clearTimeout(attachStopTimer);
        attachStopTimer = null;
      }
      bindPlayer(player);
      return;
    }
    // Bounded wait for #movie_player during document_start load (never infinite!)
    if (!attachObserver && document.documentElement) {
      attachObserver = new MutationObserver(() => {
        const p = document.getElementById('movie_player');
        if (p) {
          attachObserver?.disconnect();
          attachObserver = null;
          if (attachStopTimer !== null) {
            clearTimeout(attachStopTimer);
            attachStopTimer = null;
          }
          bindPlayer(p);
        }
      });
      attachObserver.observe(document.documentElement, { childList: true, subtree: true });
      attachStopTimer = setTimeout(() => {
        attachObserver?.disconnect();
        attachObserver = null;
        attachStopTimer = null;
      }, 15000);
    }
  }

  async function init() {
    try {
      const { settings } = await chrome.storage.local.get('settings');
      enabledForHost = !checkRelaxed(settings);
      if (!enabledForHost) return;
      tryAttachPlayer();
    } catch {
      // fail safely
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings?.newValue) return;
    const nextEnabled = !checkRelaxed(changes.settings.newValue);
    if (nextEnabled === enabledForHost) return;
    enabledForHost = nextEnabled;
    if (!enabledForHost) disconnectAll();
    else tryAttachPlayer();
  });

  document.addEventListener('yt-navigate-finish', () => {
    if (enabledForHost) tryAttachPlayer();
  }, { passive: true });
  document.addEventListener('yt-page-data-updated', () => {
    if (enabledForHost && !watchedPlayer) tryAttachPlayer();
  }, { passive: true });

  init();
})();

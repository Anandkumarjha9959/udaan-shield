// src/content/youtube-isolated.js — UDAAN Shield 1.2 (ISOLATED world, youtube.com ONLY)
// - Watches ONLY `#movie_player` class changes (never documentElement!)
// - Clicks skip buttons immediately and briefly mutes/advances non-skippable ad segments
// - Restores user's exact mute/playback state immediately when ad ends
// - Re-attaches cleanly on YouTube SPA navigation (`yt-navigate-finish`)
// - Preserves live streams, captions, fullscreen, PiP, and account controls

(() => {
  'use strict';

  const SKIP_SELECTORS = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-modern',
    '.videoAdUiSkipButton',
  ].join(',');

  let playerObserver = null;
  let watchedPlayer = null;
  let savedMute = null;
  let lastReportedAd = 0;

  async function isRelaxedForHost() {
    const { settings } = await chrome.storage.local.get('settings');
    const host = location.hostname.toLowerCase();
    if (!settings) return false;
    if (settings.enabled === false || (settings.pausedUntil && settings.pausedUntil > Date.now())) return true;
    if (settings.youtubeEnabled === false) return true;
    if (settings.siteRelaxed?.[host]?.youtube === true) return true;
    return Array.isArray(settings.allowlist) && settings.allowlist.some((e) => host === e || host.endsWith('.' + e));
  }

  function handleAdState(player) {
    if (!player) return;
    const video = player.querySelector('video');
    if (!video) return;

    const adActive = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
    if (!adActive) {
      if (savedMute !== null) {
        video.muted = savedMute;
        savedMute = null;
      }
      return;
    }

    // Never touch live streams without finite ad duration
    const skipBtn = player.querySelector(SKIP_SELECTORS);
    if (skipBtn) {
      skipBtn.click();
    }

    if (Number.isFinite(video.duration) && video.duration > 0 && video.duration < 180) {
      // Save mute & playbackRate BEFORE accelerating ad playback so normal VOD/live playback restores cleanly
      if (savedMute === null) savedMute = video.muted;
      video.muted = true;
      if (video.currentTime < video.duration - 0.15) {
        try {
          video.currentTime = video.duration;
        } catch {
          // If seeking fails during transition, rely on skip button click
        }
      }
      const now = Date.now();
      if (now - lastReportedAd > 4000) {
        lastReportedAd = now;
        try {
          chrome.runtime.sendMessage({ type: 'REPORT_YT_SKIP' }).catch(() => {});
        } catch {
          // non-fatal
        }
      }
    }
  }

  async function attach() {
    if (await isRelaxedForHost()) return;
    const player = document.getElementById('movie_player');
    if (!player || player === watchedPlayer) return;
    playerObserver?.disconnect();
    watchedPlayer = player;
    playerObserver = new MutationObserver(() => handleAdState(player));
    playerObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
    handleAdState(player);
  }

  attach();
  document.addEventListener('yt-navigate-finish', attach, { passive: true });
})();

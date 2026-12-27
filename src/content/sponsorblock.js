// src/content/sponsorblock.js — UDAAN Shield 1.2 (STRICT OPT-IN, youtube.com ONLY)
// Privacy-preserving k-anonymity SponsorBlock client:
// - Disabled by default (only registered after explicit user opt-in + optional_host_permissions grant)
// - Hashes videoId via WebCrypto SHA-256 and transmits ONLY the first 4 hex characters
// - Supports `manual` (floating Obsidian Aurora skip button) or `auto` skip modes

(() => {
  'use strict';

  let currentVideoId = null;
  let segments = [];
  let attachedVideo = null;
  let skipBtn = null;
  let mode = 'disabled';
  let categories = ['sponsor', 'intro', 'outro', 'selfpromo', 'interaction'];

  async function sha256Prefix4(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return hex.slice(0, 4);
  }

  function getVideoId() {
    if (location.pathname !== '/watch') return null;
    return new URLSearchParams(location.search).get('v');
  }

  function removeSkipBtn() {
    skipBtn?.remove();
    skipBtn = null;
  }

  function showSkipBtn(seg, video) {
    if (!skipBtn) {
      skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.id = 'udaan-sb-skip-btn';
      skipBtn.style.cssText = 'position:fixed;right:24px;bottom:84px;z-index:2147483640;padding:9px 16px;border-radius:999px;background:#111a2b;color:#f5f8ff;border:1px solid #42e8d0;font:600 13px -apple-system,Segoe UI,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.45);';
      document.body.appendChild(skipBtn);
    }
    const label = seg.category.charAt(0).toUpperCase() + seg.category.slice(1);
    skipBtn.textContent = `Skip ${label}`;
    skipBtn.onclick = () => {
      video.currentTime = seg.segment[1];
      removeSkipBtn();
    };
  }

  function onTimeUpdate() {
    if (!attachedVideo || segments.length === 0 || mode === 'disabled') return removeSkipBtn();
    const t = attachedVideo.currentTime;
    const hit = segments.find((s) => t >= s.segment[0] && t < s.segment[1] - 0.5);
    if (!hit) return removeSkipBtn();
    if (mode === 'auto') {
      attachedVideo.currentTime = hit.segment[1];
      removeSkipBtn();
    } else if (mode === 'manual') {
      showSkipBtn(hit, attachedVideo);
    }
  }

  async function loadForCurrentVideo() {
    const { settings } = await chrome.storage.local.get('settings');
    mode = settings?.sponsorBlock?.mode || 'disabled';
    categories = Array.isArray(settings?.sponsorBlock?.categories)
      ? settings.sponsorBlock.categories
      : ['sponsor', 'intro', 'outro', 'selfpromo', 'interaction'];

    if (mode === 'disabled' || !settings?.enabled) {
      segments = [];
      removeSkipBtn();
      return;
    }

    const vid = getVideoId();
    if (!vid || vid === currentVideoId) return;
    currentVideoId = vid;
    segments = [];
    removeSkipBtn();

    try {
      const prefix = await sha256Prefix4(vid);
      const qs = encodeURIComponent(JSON.stringify(categories));
      const res = await fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${qs}`);
      if (!res.ok) return;
      const buckets = await res.json();
      const match = Array.isArray(buckets) ? buckets.find((b) => b.videoID === vid) : null;
      segments = Array.isArray(match?.segments) ? match.segments : [];
    } catch {
      // Offline or API unavailable — silent graceful fallback
    }

    const video = document.querySelector('video');
    if (video && video !== attachedVideo) {
      attachedVideo?.removeEventListener('timeupdate', onTimeUpdate);
      attachedVideo = video;
      attachedVideo.addEventListener('timeupdate', onTimeUpdate, { passive: true });
    }
  }

  loadForCurrentVideo();
  document.addEventListener('yt-navigate-finish', loadForCurrentVideo, { passive: true });
})();

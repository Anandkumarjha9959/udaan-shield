// src/content/youtube-studio.js — UDAAN Shield 1.3 Native YouTube Studio
// - Integrates a compact UDAAN button directly inside YouTube's `.ytp-right-controls` bar
//   with a safe non-overlapping fallback pill if YouTube changes its DOM.
// - Livestream-only controls stay hidden on normal VOD videos.
// - Tolerance band + oscillation cooldown + ad-recovery + DVR hold + manual speed preservation.
// - 5 Audio presets: Normal, Clear Voice, Bass Boost, Music, Night Mode (lazy Web Audio init).
// - Zero innerHTML, zero telemetry, zero high-frequency polling.

(() => {
  'use strict';
  if (window.__udaanYtStudioLoaded) return;
  window.__udaanYtStudioLoaded = true;

  const EQ_FREQS = [60, 230, 910, 3600, 14000];
  const EQ_PRESETS = {
    normal: { label: 'Normal', gains: [0, 0, 0, 0, 0], normalize: false },
    clear_voice: { label: 'Clear Voice', gains: [-2, 1, 4, 3, -1], normalize: true },
    bass_boost: { label: 'Bass Boost', gains: [6, 4, 0, 0, 0], normalize: false },
    music: { label: 'Music', gains: [3, 1, 0, 2, 3], normalize: false },
    night_mode: { label: 'Night Mode', gains: [-3, 1, 2, -1, -3], normalize: true },
  };
  const LATENCY_MODES = {
    gentle: { target: 4.5, maxRate: 1.08, tol: 1.5, cooldown: 4000, hardSeek: 25, ms: 2500 },
    balanced: { target: 2.5, maxRate: 1.14, tol: 1.0, cooldown: 3000, hardSeek: 20, ms: 2000 },
    ultra_low: { target: 1.5, maxRate: 1.25, tol: 0.75, cooldown: 2500, hardSeek: 14, ms: 1500 },
  };

  let youtubeEnabled = true;
  let sponsorMode = 'disabled';
  let studio = {
    panelVisible: true,
    latency: { enabled: true, mode: 'balanced', targetLatencySec: 2.5, maxCatchUpRate: 1.14, toleranceSec: 1.0, cooldownMs: 3000, allowHardSeek: false },
    playback: { preferredSpeed: 1.0, speedStep: 0.1, preferredQuality: 'auto', autoResume: true, autoPauseOnTabSwitch: false, autoCinema: false, shortcutsEnabled: true },
    video: { brightness: 100, contrast: 100, saturation: 100 },
    audio: { volumeBoostPct: 100, volumeNormalize: false, eqPreset: 'normal', eqGains: [0, 0, 0, 0, 0] },
    layout: { hideShorts: false, hideRecommended: false, hideComments: false, hideEndScreens: false, distractionFree: false },
  };

  let currentVideo = null;
  let audioCtx = null;
  let gainNode = null;
  let limiterNode = null;
  let eqNodes = [];
  let syncTimer = null;
  let manualDvrHold = false;
  let manualSpeedOverride = false;
  let recentStalls = 0;
  let lastStallTs = 0;
  let lastRateChangeAt = 0;
  let lastHardSeekAt = 0;
  let overlayDismissed = false;
  let lastTime = 0;
  let abLoop = { a: null, b: null };
  let popoverOpen = false;
  let userSpeed = 1.0;
  let ui = null;
  let osdTimer = null;
  let osdHideTimer = null;

  function el(tag, props = {}, children = []) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'textContent') n.textContent = v;
      else if (k === 'className') n.className = v;
      else n.setAttribute(k, v);
    }
    for (const c of children) if (c !== null && c !== undefined) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return n;
  }

  function createShieldSvg() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none');
    const shield = document.createElementNS(ns, 'path');
    shield.setAttribute('d', 'M12 2L20 5.5V11.5C20 16.5 16.5 20.5 12 22C7.5 20.5 4 16.5 4 11.5V5.5L12 2Z');
    shield.setAttribute('stroke', '#42E8D0');
    shield.setAttribute('stroke-width', '2');
    const chevron = document.createElementNS(ns, 'path');
    chevron.setAttribute('d', 'M8.5 13L12 9.5L15.5 13');
    chevron.setAttribute('stroke', '#8B7CFF');
    chevron.setAttribute('stroke-width', '2.1');
    chevron.setAttribute('stroke-linecap', 'round');
    chevron.setAttribute('stroke-linejoin', 'round');
    svg.append(shield, chevron);
    return svg;
  }

  function isWatchPage() {
    return location.pathname === '/watch' || location.pathname.startsWith('/live/');
  }

  function getVideoId() {
    return location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
  }

  function isLivestream() {
    const badge = document.querySelector('.ytp-live-badge');
    if (badge && getComputedStyle(badge).display !== 'none' && !badge.hasAttribute('disabled')) {
      const player = document.getElementById('movie_player');
      if (player?.classList.contains('ytp-live') || badge.textContent?.toLowerCase().includes('live')) return true;
    }
    return Boolean(document.getElementById('movie_player')?.classList.contains('ytp-live'));
  }

  function getLiveEdgeTime(video) {
    if (!video?.seekable?.length) return null;
    return video.seekable.end(video.seekable.length - 1);
  }

  function isAdActive() {
    const p = document.getElementById('movie_player');
    return Boolean(p?.classList.contains('ad-showing') || p?.classList.contains('ad-interrupting'));
  }

  function applyLayoutCss() {
    const l = studio.layout || {};
    const rules = [];
    if (l.hideShorts || l.distractionFree) {
      rules.push('ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]), ytd-reel-shelf-renderer, a[title="Shorts"], ytd-guide-entry-renderer:has(a[href="/shorts"]) { display: none !important; }');
    }
    if (l.hideRecommended || l.distractionFree) rules.push('#related, #secondary { display: none !important; }');
    if (l.hideComments || l.distractionFree) rules.push('#comments { display: none !important; }');
    if (l.hideEndScreens || l.distractionFree) rules.push('.ytp-ce-element, .ytp-endscreen-content { display: none !important; }');
    let styleEl = document.getElementById('udaan-yt-studio-custom');
    if (!rules.length) {
      styleEl?.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'udaan-yt-studio-custom';
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = rules.join('\n');
  }

  function applyVideoFilters(video) {
    if (!video) return;
    const { brightness = 100, contrast = 100, saturation = 100 } = studio.video || {};
    video.style.filter = (brightness === 100 && contrast === 100 && saturation === 100)
      ? ''
      : `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
  }

  function ensureAudioGraph(video) {
    if (!video || audioCtx) return Boolean(audioCtx);
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      audioCtx = new Ctx();
      const source = audioCtx.createMediaElementSource(video);
      gainNode = audioCtx.createGain();
      eqNodes = EQ_FREQS.map((freq, idx) => {
        const f = audioCtx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.1;
        f.gain.value = 0;
        return f;
      });
      limiterNode = audioCtx.createDynamicsCompressor();
      limiterNode.threshold.value = -1.5;
      limiterNode.knee.value = 6;
      limiterNode.ratio.value = 12;
      limiterNode.attack.value = 0.003;
      limiterNode.release.value = 0.12;

      let prev = source;
      prev.connect(gainNode);
      prev = gainNode;
      for (const n of eqNodes) { prev.connect(n); prev = n; }
      prev.connect(limiterNode);
      limiterNode.connect(audioCtx.destination);
      return true;
    } catch {
      return false;
    }
  }

  function applyAudio(video) {
    const boost = Math.max(100, Math.min(250, Number(studio.audio?.volumeBoostPct) || 100));
    const gains = Array.isArray(studio.audio?.eqGains) ? studio.audio.eqGains : [0, 0, 0, 0, 0];
    const normalize = Boolean(studio.audio?.volumeNormalize);
    if (boost === 100 && !normalize && gains.every((g) => Number(g) === 0) && !audioCtx) return;
    if (!ensureAudioGraph(video)) return;
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    gainNode.gain.setValueAtTime(boost / 100, audioCtx.currentTime);
    // Gentle normalization profile via compressor threshold when enabled
    limiterNode.threshold.setValueAtTime(normalize ? -14 : -1.5, audioCtx.currentTime);
    limiterNode.ratio.setValueAtTime(normalize ? 4 : 12, audioCtx.currentTime);
    eqNodes.forEach((n, i) => n.gain.setValueAtTime(Math.max(-12, Math.min(12, Number(gains[i]) || 0)), audioCtx.currentTime));
  }

  function showSpeedOsd(rate) {
    const label = `${Number(rate).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}×`;
    // Mount inside #movie_player so the indicator stays centered & visible in fullscreen, theater, and normal views
    const host = document.getElementById('movie_player') || currentVideo?.parentElement || document.body;
    let osd = document.getElementById('udaan-speed-osd');
    if (!osd) {
      osd = el('div', { id: 'udaan-speed-osd', className: 'udaan-speed-osd', role: 'status', 'aria-live': 'polite' });
    }
    if (osd.parentElement !== host) {
      host.appendChild(osd);
    }
    osd.textContent = label;
    osd.hidden = false;
    osd.classList.add('visible');

    if (osdTimer) clearTimeout(osdTimer);
    if (osdHideTimer) clearTimeout(osdHideTimer);
    osdTimer = setTimeout(() => {
      osd.classList.remove('visible');
      osdHideTimer = setTimeout(() => {
        if (!osd.classList.contains('visible')) osd.hidden = true;
      }, 180);
    }, 950);
  }

  function setSpeed(rate, isManual = false, { minRate = 0.1, showOsd = false } = {}) {
    const raw = Number(rate);
    const clamped = Number(Math.max(minRate, Math.min(16, Number.isFinite(raw) ? raw : 1.0)).toFixed(2));
    userSpeed = clamped;
    if (isManual) manualSpeedOverride = clamped !== 1.0;
    if (currentVideo) {
      try { currentVideo.playbackRate = clamped; } catch { /* unsupported rate */ }
    }
    if (ui?.speedVal) ui.speedVal.textContent = `${clamped.toFixed(2)}×`;
    if (ui?.speedSlider) ui.speedSlider.value = String(Math.min(4, clamped));
    if (showOsd) showSpeedOsd(clamped);
    if (isManual && isLivestream()) tickLiveSync();
  }

  function isEditableTarget(e) {
    const nodes = typeof e.composedPath === 'function' ? e.composedPath() : [e.target, document.activeElement];
    for (const node of nodes) {
      if (!node || node.nodeType !== 1) continue;
      const tag = node.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (node.isContentEditable) return true;
      const role = node.getAttribute?.('role');
      if (role === 'textbox' || role === 'combobox' || role === 'searchbox') return true;
      if (node.matches?.('yt-live-chat-text-input-field-renderer, #contenteditable-root, ytd-searchbox input, ytd-commentbox')) {
        return true;
      }
    }
    return false;
  }

  function captureScreenshot() {
    if (!currentVideo?.videoWidth) return;
    try {
      const c = document.createElement('canvas');
      c.width = currentVideo.videoWidth;
      c.height = currentVideo.videoHeight;
      c.getContext('2d').drawImage(currentVideo, 0, 0);
      c.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `youtube-frame-${Math.floor(currentVideo.currentTime)}s.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch {
      // DRM or cross-origin frames cannot be exported
    }
  }

  function getBufferHealthSec(video) {
    if (!video?.buffered?.length) return 0;
    const t = video.currentTime;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= t + 0.2 && video.buffered.end(i) >= t) {
        return Math.max(0, video.buffered.end(i) - t);
      }
    }
    return Math.max(0, video.buffered.end(video.buffered.length - 1) - t);
  }

  function formatElapsed(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function ensureLiveOverlay() {
    let box = document.getElementById('udaan-live-overlay');
    if (box) return box;
    const host = document.getElementById('movie_player') || document.body;
    const lines = el('div', { className: 'ulo-lines' });
    const hideBtn = el('button', { type: 'button', className: 'ulo-hide', textContent: '×', title: 'Hide live overlay', 'aria-label': 'Hide live overlay' });
    hideBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      overlayDismissed = true;
      box.hidden = true;
    });
    box = el('div', { id: 'udaan-live-overlay', className: 'udaan-live-overlay' }, [lines, hideBtn]);
    box.hidden = true;

    // Simple drag-to-reposition
    let dragging = false;
    let ox = 0; let oy = 0;
    box.addEventListener('pointerdown', (e) => {
      if (e.target === hideBtn) return;
      dragging = true;
      const r = box.getBoundingClientRect();
      ox = e.clientX - r.left;
      oy = e.clientY - r.top;
      box.setPointerCapture?.(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const pRect = host.getBoundingClientRect();
      box.style.right = 'auto';
      box.style.left = `${Math.max(8, Math.min(pRect.width - 140, e.clientX - pRect.left - ox))}px`;
      box.style.top = `${Math.max(8, Math.min(pRect.height - 60, e.clientY - pRect.top - oy))}px`;
    });
    box.addEventListener('pointerup', () => { dragging = false; });

    host.appendChild(box);
    return box;
  }

  function renderLiveOverlay({ live, delay, rate, bufSec, etaSec, elapsedSec, status }) {
    const l = studio.latency || {};
    const anyDisplay = Boolean(
      l.displayLiveLatency || l.displayPlaybackRate || l.displayBufferHealth || l.displayEta || l.displayElapsedTime
    );
    const shouldShow = live && l.overlayVisible !== false && !overlayDismissed && anyDisplay;
    const box = document.getElementById('udaan-live-overlay') || (shouldShow ? ensureLiveOverlay() : null);
    if (!box) return;
    box.hidden = !shouldShow;
    if (!shouldShow) return;

    const lines = box.querySelector('.ulo-lines');
    while (lines.firstChild) lines.removeChild(lines.firstChild);

    const push = (txt) => lines.appendChild(el('div', { className: 'ulo-line', textContent: txt }));
    if (l.displayLiveLatency) push(`LIVE DELAY: ${delay.toFixed(1)}s`);
    if (l.displayPlaybackRate || status === 'Synchronizing') {
      push(status === 'Synchronizing' ? `CATCHING UP: ${rate.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}x` : `RATE: ${rate.toFixed(2)}x`);
    }
    if (l.displayBufferHealth) push(`BUFFER: ${bufSec.toFixed(1)}s`);
    if (l.displayEta && etaSec !== null) push(`ETA: ${etaSec}s`);
    if (l.displayElapsedTime) push(`ELAPSED: ${formatElapsed(elapsedSec)}`);
  }

  function stopSyncLoop() {
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
  }

  function tickLiveSync() {
    stopSyncLoop();
    const live = isLivestream();
    if (ui?.liveCard) ui.liveCard.hidden = !live;
    if (ui?.liveDot) ui.liveDot.hidden = !live || !studio.latency?.enabled;
    if (!live) {
      const box = document.getElementById('udaan-live-overlay');
      if (box) box.hidden = true;
      return;
    }
    if (!currentVideo || !isWatchPage() || document.hidden) return;

    const l = studio.latency || {};
    const aggressive = Boolean(l.aggressiveMode);
    const cfg = aggressive ? LATENCY_MODES.ultra_low : (LATENCY_MODES[l.mode] || LATENCY_MODES.balanced);
    const edge = getLiveEdgeTime(currentVideo);
    if (edge === null) {
      syncTimer = setTimeout(tickLiveSync, cfg.ms);
      return;
    }

    const now = Date.now();
    if (now - lastStallTs > 20000) recentStalls = 0;

    const delay = Math.max(0, edge - currentVideo.currentTime);
    const bufSec = getBufferHealthSec(currentVideo);
    const baseBufThreshold = Math.max(0, Number(l.bufferHealthThresholdSec ?? 2.0));
    const bufThreshold = l.autoAdjustBufferThreshold !== false ? baseBufThreshold + Math.min(4, recentStalls * 0.75) : baseBufThreshold;

    const maxDelay = Math.max(0.5, Number(l.maxDelaySec ?? cfg.target));
    const catchUpCap = Math.max(1.05, Math.min(16.0, Number(l.catchUpRate ?? l.maxCatchUpRate ?? cfg.maxRate)));
    const effMax = (recentStalls >= 2 && !aggressive) ? Math.min(catchUpCap, 1.05) : catchUpCap;
    const seekEnabled = Boolean(l.seekToLiveHead ?? l.allowHardSeek);
    const inCooldown = lastRateChangeAt > 0 && now - lastRateChangeAt < (Number(l.cooldownMs) || cfg.cooldown);

    let status = 'Live';
    let applied = currentVideo.playbackRate;

    if (!l.enabled) {
      status = 'Rate Off';
    } else if (isAdActive()) {
      status = 'Ad Playback';
    } else if (currentVideo.paused) {
      status = 'Paused';
    } else if (manualDvrHold) {
      status = 'DVR Hold';
      applied = userSpeed;
    } else if (manualSpeedOverride) {
      status = 'Custom Speed';
      applied = userSpeed;
    } else if (currentVideo.readyState < 3 || (bufThreshold > 0 && bufSec < bufThreshold)) {
      status = 'Buffering';
      applied = 1.0;
    } else if (seekEnabled && delay > maxDelay && now - lastHardSeekAt > 6000 && recentStalls === 0) {
      currentVideo.currentTime = Math.max(0, edge - Math.min(0.8, maxDelay));
      applied = 1.0;
      status = 'Live';
      lastHardSeekAt = now;
      lastRateChangeAt = now;
    } else if (delay <= maxDelay + (aggressive ? 0.25 : 0.75)) {
      status = 'Live';
      applied = inCooldown && Math.abs(currentVideo.playbackRate - 1.0) > 0.01 ? currentVideo.playbackRate : 1.0;
    } else if (aggressive) {
      applied = effMax;
      status = 'Synchronizing';
    } else {
      const ramp = Math.min(1, (delay - maxDelay) / 10);
      const desired = Number((1.0 + Math.max(0.05, (effMax - 1.0) * ramp)).toFixed(2));
      applied = inCooldown && Math.abs(desired - currentVideo.playbackRate) < 0.04 ? currentVideo.playbackRate : Math.min(effMax, desired);
      status = 'Synchronizing';
    }

    if (l.enabled && !isAdActive() && Math.abs(currentVideo.playbackRate - applied) >= 0.01) {
      try { currentVideo.playbackRate = applied; lastRateChangeAt = now; } catch { /* unsupported rate */ }
    }

    const etaSec = status === 'Synchronizing' && applied > 1.01 ? Math.max(0, Math.round(delay / (applied - 1.0))) : null;
    renderLiveOverlay({ live, delay, rate: applied, bufSec, etaSec, elapsedSec: currentVideo.currentTime, status });

    if (ui?.liveDelay) ui.liveDelay.textContent = `${delay.toFixed(1)} s`;
    if (ui?.liveStatus) ui.liveStatus.textContent = status;
    if (ui?.liveRateRow) ui.liveRateRow.hidden = status !== 'Synchronizing';
    if (ui?.liveRate) ui.liveRate.textContent = `${applied.toFixed(2)}×`;
    if (ui?.liveDot) ui.liveDot.classList.toggle('syncing', status === 'Synchronizing');

    syncTimer = setTimeout(tickLiveSync, cfg.ms);
  }

  let lastSavedResume = 0;
  function saveResumeTime() {
    if (!studio.playback?.autoResume || !currentVideo || isLivestream()) return;
    const vid = getVideoId();
    if (!vid || !Number.isFinite(currentVideo.duration) || currentVideo.duration < 60) return;
    const now = Date.now();
    if (now - lastSavedResume < 15000) return;
    lastSavedResume = now;
    const t = currentVideo.currentTime;
    chrome.storage.local.get('ytResumeMap').then(({ ytResumeMap = {} }) => {
      if (t > 10 && t < currentVideo.duration * 0.95) ytResumeMap[vid] = Math.floor(t);
      else delete ytResumeMap[vid];
      const keys = Object.keys(ytResumeMap);
      if (keys.length > 50) delete ytResumeMap[keys[0]];
      chrome.storage.local.set({ ytResumeMap });
    }).catch(() => {});
  }

  async function restoreResumeTime(video) {
    if (!studio.playback?.autoResume || isLivestream()) return;
    const vid = getVideoId();
    if (!vid) return;
    try {
      const { ytResumeMap = {} } = await chrome.storage.local.get('ytResumeMap');
      const saved = ytResumeMap[vid];
      if (saved && saved > 10 && video.currentTime < 3 && video.duration > saved + 5) video.currentTime = saved;
    } catch { /* non-fatal */ }
  }

  function saveStudioPatch(partial) {
    chrome.runtime.sendMessage({ type: 'SET_SETTINGS_PATCH', patch: partial }).catch(() => {});
  }

  function togglePopover(force) {
    popoverOpen = typeof force === 'boolean' ? force : !popoverOpen;
    if (ui?.popover) ui.popover.hidden = !popoverOpen;
    if (ui?.trigger) ui.trigger.setAttribute('aria-expanded', String(popoverOpen));
  }

  function buildPopover() {
    const existing = document.getElementById('udaan-yt-popover');
    if (existing) existing.remove();

    const closeBtn = el('button', { type: 'button', className: 'uyt-close', textContent: 'Close' });
    closeBtn.addEventListener('click', () => togglePopover(false));

    // Livestream-only card (hidden on normal VODs!)
    const liveDelay = el('strong', { className: 'uyt-val', textContent: '—' });
    const liveStatus = el('strong', { className: 'uyt-val', textContent: 'Live' });
    const liveRate = el('strong', { className: 'uyt-val', textContent: '1.00×' });
    const liveRateRow = el('div', { className: 'uyt-row' }, [el('span', { className: 'uyt-label', textContent: 'Catch-up speed' }), liveRate]);
    liveRateRow.hidden = true;
    const liveToggle = el('input', { type: 'checkbox' });
    liveToggle.checked = studio.latency?.enabled !== false;
    liveToggle.addEventListener('change', () => {
      studio.latency.enabled = liveToggle.checked;
      saveStudioPatch({ youtubeStudio: { latency: { enabled: liveToggle.checked } } });
      tickLiveSync();
    });
    const goLiveBtn = el('button', { type: 'button', className: 'uyt-btn primary', textContent: 'Go Live' });
    goLiveBtn.addEventListener('click', () => {
      manualDvrHold = false;
      manualSpeedOverride = false;
      const edge = getLiveEdgeTime(currentVideo);
      if (currentVideo && edge !== null) {
        currentVideo.currentTime = Math.max(0, edge - (Number(studio.latency.targetLatencySec) || 2.5));
        currentVideo.playbackRate = 1.0;
      }
      tickLiveSync();
    });
    const liveCard = el('div', { className: 'uyt-live-card' }, [
      el('div', { className: 'uyt-live-title' }, ['LIVE SYNC', liveStatus]),
      el('div', { className: 'uyt-row' }, [el('span', { className: 'uyt-label', textContent: 'Smart Live Sync' }), liveToggle]),
      el('div', { className: 'uyt-row' }, [el('span', { className: 'uyt-label', textContent: 'Estimated delay' }), liveDelay]),
      liveRateRow,
      goLiveBtn,
    ]);
    liveCard.hidden = !isLivestream();

    // Primary YouTube AdBlock popover (Adblock for YouTube simplicity):
    // UDAAN — YouTube AdBlock | Ad blocking: ON/OFF | compact Settings link
    const adStateBtn = el('button', {
      type: 'button',
      className: `uyt-btn ${youtubeEnabled ? 'primary' : ''}`,
      textContent: youtubeEnabled ? 'Ad blocking: ON' : 'Ad blocking: OFF',
    });
    adStateBtn.addEventListener('click', () => {
      youtubeEnabled = !youtubeEnabled;
      adStateBtn.textContent = youtubeEnabled ? 'Ad blocking: ON' : 'Ad blocking: OFF';
      adStateBtn.className = `uyt-btn ${youtubeEnabled ? 'primary' : ''}`;
      saveStudioPatch({ youtubeEnabled });
    });

    const settingsBtn = el('button', { type: 'button', className: 'uyt-btn', textContent: 'Live & Player Settings ›' });
    settingsBtn.addEventListener('click', () => {
      window.open(chrome.runtime.getURL('options/options.html#youtube'), '_blank', 'noopener');
      togglePopover(false);
    });

    const popover = el('div', { id: 'udaan-yt-popover' }, [
      el('div', { className: 'uyt-head' }, [el('span', { className: 'uyt-brand', textContent: 'UDAAN — YouTube AdBlock' }), closeBtn]),
      adStateBtn,
      settingsBtn,
    ]);
    popover.hidden = !popoverOpen;
    document.body.appendChild(popover);

    return { popover };
  }

  function mountControls() {
    if (!isWatchPage() || !studio.panelVisible) {
      document.getElementById('udaan-ytp-btn')?.remove();
      document.getElementById('udaan-yt-fallback')?.remove();
      document.getElementById('udaan-yt-popover')?.remove();
      ui = null;
      return;
    }

    const popParts = buildPopover();
    const rightControls = document.querySelector('.ytp-right-controls');
    let trigger = document.getElementById('udaan-ytp-btn');
    let liveDot = trigger?.querySelector('.udaan-live-dot') || null;

    if (rightControls) {
      document.getElementById('udaan-yt-fallback')?.remove();
      if (!trigger) {
        trigger = el('button', {
          type: 'button',
          id: 'udaan-ytp-btn',
          className: 'ytp-button udaan-ytp-btn',
          title: 'UDAAN YouTube Studio',
          'aria-label': 'Open UDAAN YouTube Studio',
          'aria-expanded': 'false',
        });
        liveDot = el('span', { className: 'udaan-live-dot' });
        liveDot.hidden = true;
        trigger.append(createShieldSvg(), liveDot);
        trigger.addEventListener('click', (e) => {
          e.stopPropagation();
          togglePopover();
        });
        rightControls.insertBefore(trigger, rightControls.firstChild);
      }
    } else {
      // Safe fallback pill if YouTube changes player bar DOM
      let fb = document.getElementById('udaan-yt-fallback');
      if (!fb) {
        fb = el('button', { type: 'button', id: 'udaan-yt-fallback', 'aria-expanded': 'false' }, [createShieldSvg(), 'UDAAN']);
        fb.addEventListener('click', () => togglePopover());
        document.body.appendChild(fb);
      }
      trigger = fb;
    }

    ui = { ...popParts, trigger, liveDot };
  }

  function attachVideo() {
    const video = document.querySelector('#movie_player video') || document.querySelector('video');
    if (!video) return;
    if (video === currentVideo) {
      applyVideoFilters(video);
      tickLiveSync();
      return;
    }

    currentVideo = video;
    manualDvrHold = false;
    manualSpeedOverride = false;
    recentStalls = 0;
    abLoop = { a: null, b: null };

    if (!isLivestream() && studio.playback?.preferredSpeed && studio.playback.preferredSpeed !== 1.0) {
      setSpeed(studio.playback.preferredSpeed, false);
    }
    applyVideoFilters(video);
    applyAudio(video);
    restoreResumeTime(video);

    video.addEventListener('waiting', () => { recentStalls += 1; lastStallTs = Date.now(); }, { passive: true });
    video.addEventListener('seeking', () => {
      if (isLivestream() && lastTime - video.currentTime > 5) manualDvrHold = true;
    }, { passive: true });
    video.addEventListener('timeupdate', () => {
      lastTime = video.currentTime;
      if (abLoop.a !== null && abLoop.b !== null && video.currentTime >= abLoop.b) video.currentTime = abLoop.a;
      saveResumeTime();
    }, { passive: true });

    if (studio.playback?.autoCinema && isWatchPage()) {
      const flexy = document.querySelector('ytd-watch-flexy');
      if (flexy && !flexy.hasAttribute('theater')) document.querySelector('.ytp-size-button')?.click();
    }

    tickLiveSync();
  }

  async function init() {
    const { settings } = await chrome.storage.local.get('settings');
    if (settings) {
      youtubeEnabled = settings.youtubeEnabled !== false;
      sponsorMode = settings.sponsorBlock?.mode || 'disabled';
      if (settings.youtubeStudio) {
        studio = {
          ...studio,
          ...settings.youtubeStudio,
          latency: { ...studio.latency, ...(settings.youtubeStudio.latency || {}) },
          playback: { ...studio.playback, ...(settings.youtubeStudio.playback || {}) },
          video: { ...studio.video, ...(settings.youtubeStudio.video || {}) },
          audio: { ...studio.audio, ...(settings.youtubeStudio.audio || {}) },
          layout: { ...studio.layout, ...(settings.youtubeStudio.layout || {}) },
        };
      }
    }
    userSpeed = studio.playback.preferredSpeed || 1.0;
    applyLayoutCss();
    if (isWatchPage()) {
      mountControls();
      attachVideo();
    } else {
      togglePopover(false);
      document.getElementById('udaan-ytp-btn')?.remove();
      document.getElementById('udaan-yt-fallback')?.remove();
      document.getElementById('udaan-yt-popover')?.remove();
      stopSyncLoop();
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSyncLoop();
      if (studio.playback?.autoPauseOnTabSwitch && currentVideo && !currentVideo.paused) currentVideo.pause();
    } else if (isWatchPage()) {
      tickLiveSync();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!studio.playback?.shortcutsEnabled || !isWatchPage()) return;
    if (e.ctrlKey || e.metaKey || e.altKey && !e.shiftKey) return;
    if (isEditableTarget(e)) return;

    // +, -, * (standard keyboard & numeric keypad) — 0.25x step, 0.25x–16x range, * resets to 1x
    if (!e.altKey) {
      const baseRate = currentVideo?.playbackRate || userSpeed || 1.0;
      if (e.key === '+' || e.code === 'NumpadAdd') {
        e.preventDefault();
        e.stopPropagation();
        const next = Math.round((baseRate + 0.25) * 100) / 100;
        setSpeed(next, true, { minRate: 0.25, showOsd: true });
        return;
      }
      if (e.key === '-' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        e.stopPropagation();
        const next = Math.round((baseRate - 0.25) * 100) / 100;
        setSpeed(next, true, { minRate: 0.25, showOsd: true });
        return;
      }
      if (e.key === '*' || e.code === 'NumpadMultiply') {
        e.preventDefault();
        e.stopPropagation();
        setSpeed(1.0, true, { minRate: 0.25, showOsd: true });
        return;
      }
    }

    if (e.key === '[') setSpeed((currentVideo?.playbackRate || 1) - (studio.playback.speedStep || 0.1), true);
    else if (e.key === ']') setSpeed((currentVideo?.playbackRate || 1) + (studio.playback.speedStep || 0.1), true);
    else if (e.key === '\\') setSpeed(1.0, true);
    else if (e.key === 'S' && e.shiftKey) captureScreenshot();
    else if (e.key === 'Escape' && popoverOpen) togglePopover(false);
    else if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'u') {
      studio.panelVisible = !studio.panelVisible;
      mountControls();
    }
  }, { capture: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings?.newValue) init();
  });

  document.addEventListener('yt-navigate-finish', () => setTimeout(init, 250), { passive: true });
  init();
})();

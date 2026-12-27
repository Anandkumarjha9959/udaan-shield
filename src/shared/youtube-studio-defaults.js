// src/shared/youtube-studio-defaults.js — UDAAN Shield 2.0 (pure constants & live-sync math)
// Zero DOM/browser API dependencies for direct Node.js unit testing.

export const LATENCY_MODES = Object.freeze({
  gentle: {
    id: 'gentle',
    label: 'Gentle',
    description: 'Smooth catch-up with minimal speed changes.',
    targetLatencySec: 4.5,
    maxCatchUpRate: 1.08,
    toleranceSec: 1.5,
    cooldownMs: 4000,
    hardSeekThresholdSec: 25,
    sampleIntervalMs: 2500,
  },
  balanced: {
    id: 'balanced',
    label: 'Automatic',
    description: 'Balances low delay and smooth playback.',
    targetLatencySec: 2.5,
    maxCatchUpRate: 1.14,
    toleranceSec: 1.0,
    cooldownMs: 3000,
    hardSeekThresholdSec: 20,
    sampleIntervalMs: 2000,
  },
  ultra_low: {
    id: 'ultra_low',
    label: 'Aggressive',
    description: 'Faster catch-up within safe limits (may buffer on weak networks).',
    targetLatencySec: 1.5,
    maxCatchUpRate: 1.4,
    toleranceSec: 0.75,
    cooldownMs: 2000,
    hardSeekThresholdSec: 14,
    sampleIntervalMs: 1000,
  },
});

// Optional preset matching the user's reference latency configuration (never silently forced)
export const ULTRA_LIVE_PRESET = Object.freeze({
  enabled: true,
  catchUpRate: 1.4,
  aggressiveMode: true,
  bufferHealthThresholdSec: 1.0,
  autoAdjustBufferThreshold: true,
  seekToLiveHead: true,
  maxDelaySec: 1.0,
  displayPlaybackRate: false,
  displayLiveLatency: true,
  displayBufferHealth: false,
  displayEta: true,
  displayElapsedTime: false,
  overlayVisible: true,
});

export const EQ_FREQUENCIES = Object.freeze([60, 230, 910, 3600, 14000]);

export const EQ_PRESETS = Object.freeze({
  normal: { label: 'Normal', gains: [0, 0, 0, 0, 0], normalize: false },
  clear_voice: { label: 'Clear Voice', gains: [-2, 1, 4, 3, -1], normalize: true },
  bass_boost: { label: 'Bass Boost', gains: [6, 4, 0, 0, 0], normalize: false },
  music: { label: 'Music', gains: [3, 1, 0, 2, 3], normalize: false },
  night_mode: { label: 'Night Mode', gains: [-3, 1, 2, -1, -3], normalize: true },
});

export const DEFAULT_YOUTUBE_STUDIO = Object.freeze({
  panelVisible: true,
  latency: {
    enabled: true,
    mode: 'balanced',
    targetLatencySec: 2.5,
    maxCatchUpRate: 1.14,
    toleranceSec: 1.0,
    cooldownMs: 3000,
    allowHardSeek: false,
    // Extended Live Stream Latency controls
    catchUpRate: 1.2,
    aggressiveMode: false,
    bufferHealthThresholdSec: 2.0,
    autoAdjustBufferThreshold: true,
    seekToLiveHead: false,
    maxDelaySec: 4.0,
    displayPlaybackRate: false,
    displayLiveLatency: true,
    displayBufferHealth: false,
    displayEta: true,
    displayElapsedTime: false,
    overlayVisible: true,
  },
  playback: {
    preferredSpeed: 1.0,
    speedStep: 0.25,
    preferredQuality: 'auto',
    autoResume: true,
    autoPauseOnTabSwitch: false,
    autoCinema: false,
    shortcutsEnabled: true,
  },
  video: {
    brightness: 100,
    contrast: 100,
    saturation: 100,
  },
  audio: {
    volumeBoostPct: 100,
    volumeNormalize: false,
    eqPreset: 'normal',
    eqGains: [0, 0, 0, 0, 0],
  },
  layout: {
    hideShorts: false,
    hideRecommended: false,
    hideComments: false,
    hideEndScreens: false,
    distractionFree: false,
  },
});

/**
 * Computes estimated time to reach live head at the given catch-up rate.
 * Returns seconds or null when not catching up.
 */
export function estimateLiveEtaSec(delaySec, catchUpRate) {
  const d = Number(delaySec);
  const r = Number(catchUpRate);
  if (!Number.isFinite(d) || d <= 0.1 || !Number.isFinite(r) || r <= 1.01) return null;
  return Math.max(0, Math.round(d / (r - 1.0)));
}

/**
 * Adaptive live-edge sync decision with tolerance band, oscillation cooldown,
 * ad-playback pause, DVR hold, buffering backoff, buffer-health guard, and manual speed preservation.
 * Note: Estimated live-edge delay is NOT actual broadcaster-to-viewer latency.
 */
export function computeLiveSyncDecision({
  isLive,
  paused,
  adPlaying = false,
  buffering = false,
  manualDvrHold = false,
  manualSpeedOverride = false,
  currentTime,
  liveEdgeTime,
  bufferHealthSec = null,
  bufferHealthThresholdSec = 0,
  baseRate = 1.0,
  mode = 'balanced',
  targetLatencySec,
  maxCatchUpRate,
  toleranceSec,
  cooldownMs,
  lastRateChangeAt = 0,
  now = 0,
  allowHardSeek = false,
  recentBufferStalls = 0,
  previousRate = 1.0,
}) {
  if (!isLive) return { action: 'none', status: 'VOD', targetRate: baseRate, estimatedDelaySec: null, rateChanged: false };
  if (adPlaying) return { action: 'hold', status: 'Ad Playback', targetRate: previousRate, estimatedDelaySec: null, rateChanged: false };
  if (paused) return { action: 'hold', status: 'Paused', targetRate: baseRate, estimatedDelaySec: null, rateChanged: false };
  if (!Number.isFinite(liveEdgeTime) || !Number.isFinite(currentTime) || liveEdgeTime <= 0) {
    return { action: 'hold', status: 'Unavailable', targetRate: baseRate, estimatedDelaySec: null, rateChanged: false };
  }

  const delay = Math.max(0, liveEdgeTime - currentTime);
  if (manualDvrHold) {
    return { action: 'hold', status: 'DVR Hold', targetRate: baseRate, estimatedDelaySec: delay, rateChanged: previousRate !== baseRate };
  }
  if (manualSpeedOverride) {
    return { action: 'hold', status: 'Custom Speed', targetRate: baseRate, estimatedDelaySec: delay, rateChanged: false };
  }
  if (buffering || (bufferHealthSec !== null && bufferHealthThresholdSec > 0 && bufferHealthSec < bufferHealthThresholdSec)) {
    return { action: 'backoff', status: 'Buffering', targetRate: 1.0, estimatedDelaySec: delay, rateChanged: previousRate !== 1.0 };
  }

  const cfg = LATENCY_MODES[mode] || LATENCY_MODES.balanced;
  const target = Number.isFinite(targetLatencySec) ? Math.max(0.5, Math.min(30, targetLatencySec)) : cfg.targetLatencySec;
  const tol = Number.isFinite(toleranceSec) ? Math.max(0.25, Math.min(10, toleranceSec)) : cfg.toleranceSec;
  const cd = Number.isFinite(cooldownMs) ? Math.max(0, Math.min(15000, cooldownMs)) : cfg.cooldownMs;
  const maxRate = Number.isFinite(maxCatchUpRate) ? Math.max(1.05, Math.min(16.0, maxCatchUpRate)) : cfg.maxCatchUpRate;

  const effectiveMaxRate = recentBufferStalls >= 2 ? Math.min(maxRate, 1.05) : maxRate;
  const inCooldown = lastRateChangeAt > 0 && now > 0 && now - lastRateChangeAt < cd;

  if (allowHardSeek && delay > Math.max(cfg.hardSeekThresholdSec, target + 8) && recentBufferStalls === 0) {
    return {
      action: 'seek',
      status: 'Jumping to Live',
      seekTo: Math.max(0, liveEdgeTime - target),
      targetRate: 1.0,
      estimatedDelaySec: delay,
      rateChanged: previousRate !== 1.0,
    };
  }

  if (delay <= target + tol) {
    if (previousRate !== baseRate && inCooldown) {
      return { action: 'hold', status: 'Stabilizing', targetRate: previousRate, estimatedDelaySec: delay, rateChanged: false };
    }
    return { action: 'sync', status: 'Live', targetRate: baseRate, estimatedDelaySec: delay, rateChanged: previousRate !== baseRate };
  }

  const excess = delay - target;
  const ramp = Math.min(1, excess / 10);
  const desired = Number((1.0 + Math.max(0.05, (effectiveMaxRate - 1.0) * ramp)).toFixed(2));
  const capped = Math.min(effectiveMaxRate, desired);

  if (inCooldown && Math.abs(capped - previousRate) < 0.04) {
    return { action: 'catchup', status: 'Synchronizing', targetRate: previousRate, estimatedDelaySec: delay, rateChanged: false };
  }

  return {
    action: 'catchup',
    status: 'Synchronizing',
    targetRate: capped,
    estimatedDelaySec: delay,
    rateChanged: Math.abs(capped - previousRate) >= 0.01,
  };
}

export function clampPlaybackRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n)) return 1.0;
  return Number(Math.max(0.1, Math.min(16, n)).toFixed(2));
}

export function resolveSpeedShortcut(event) {
  if (!event || event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = event.key;
  const code = event.code;
  if (key === '+' || code === 'NumpadAdd') return { type: 'delta', delta: 0.25 };
  if (key === '-' || code === 'NumpadSubtract') return { type: 'delta', delta: -0.25 };
  if (key === '*' || code === 'NumpadMultiply') return { type: 'reset', rate: 1.0 };
  return null;
}

export function computeShortcutSpeed(currentRate, action) {
  if (!action) return null;
  if (action.type === 'reset') return 1.0;
  const base = Number.isFinite(Number(currentRate)) ? Number(currentRate) : 1.0;
  const next = base + Number(action.delta || 0);
  return Number(Math.max(0.25, Math.min(16, Math.round(next * 100) / 100)).toFixed(2));
}

// tests/v12-features.test.mjs
// Tests UDAAN Shield 1.2 & 1.3 features:
// - Smart Live Latency Engine (VOD, paused, ad hold, DVR hold, custom speed, tolerance, cooldown, backoff, hard seek)
// - Playback rate clamping (0.1x–16x) and 5 v1.3 audio presets
// - Friendly protection profiles (Recommended / Stronger protection / Maximum privacy)
// - Declarative filter updater parser & budget caps
// - Custom CSS selector sanitization
// - Honest SponsorBlock permission model (no redundant optional_host_permissions)

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PROFILE_CONFIG, DEFAULT_SETTINGS, DYNAMIC_ID_RANGES } from '../src/shared/constants.js';
import { isSafeCssSelector } from '../src/shared/validators.js';
import { computeLiveSyncDecision, clampPlaybackRate, computeShortcutSpeed, EQ_PRESETS, estimateLiveEtaSec, resolveSpeedShortcut, ULTRA_LIVE_PRESET } from '../src/shared/youtube-studio-defaults.js';
import { parseQuickFixTextToRules } from '../src/background/filter-updater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');

test('Smart Live Latency Engine handles VOD, paused, ad hold, DVR hold, custom speed, tolerance, cooldown, buffering, catch-up, sync, and hard seek', () => {
  // VOD does nothing
  assert.equal(computeLiveSyncDecision({ isLive: false, paused: false, currentTime: 10, liveEdgeTime: 50 }).action, 'none');

  // Ad playback pauses latency adjustments
  const ad = computeLiveSyncDecision({ isLive: true, paused: false, adPlaying: true, currentTime: 10, liveEdgeTime: 40, previousRate: 1.05 });
  assert.equal(ad.action, 'hold');
  assert.equal(ad.status, 'Ad Playback');
  assert.equal(ad.targetRate, 1.05);

  // Paused holds
  assert.equal(computeLiveSyncDecision({ isLive: true, paused: true, currentTime: 10, liveEdgeTime: 20 }).status, 'Paused');

  // Manual DVR rewind holds user speed
  const dvr = computeLiveSyncDecision({ isLive: true, paused: false, manualDvrHold: true, currentTime: 10, liveEdgeTime: 40, baseRate: 1.0 });
  assert.equal(dvr.action, 'hold');
  assert.equal(dvr.status, 'DVR Hold');

  // Manual speed override preserves user-chosen speed
  const custom = computeLiveSyncDecision({ isLive: true, paused: false, manualSpeedOverride: true, currentTime: 10, liveEdgeTime: 40, baseRate: 1.5 });
  assert.equal(custom.action, 'hold');
  assert.equal(custom.status, 'Custom Speed');
  assert.equal(custom.targetRate, 1.5);

  // Buffering backs off to 1.0x
  const buf = computeLiveSyncDecision({ isLive: true, paused: false, buffering: true, currentTime: 10, liveEdgeTime: 20 });
  assert.equal(buf.action, 'backoff');
  assert.equal(buf.targetRate, 1.0);

  // Smooth catch-up when behind target + tolerance
  const catchup = computeLiveSyncDecision({ isLive: true, paused: false, currentTime: 90, liveEdgeTime: 98, mode: 'balanced' });
  assert.equal(catchup.action, 'catchup');
  assert.equal(catchup.status, 'Synchronizing');
  assert.ok(catchup.targetRate > 1.0 && catchup.targetRate <= 1.14);

  // Cooldown prevents oscillating tiny speed adjustments
  const cool = computeLiveSyncDecision({
    isLive: true,
    paused: false,
    currentTime: 90,
    liveEdgeTime: 98,
    mode: 'balanced',
    previousRate: 1.08,
    lastRateChangeAt: 10000,
    now: 11000,
    cooldownMs: 3000,
  });
  assert.equal(cool.rateChanged, false);
  assert.equal(cool.targetRate, 1.08);

  // Repeated buffer stalls clamp max catch-up rate to 1.05x
  const clamped = computeLiveSyncDecision({ isLive: true, paused: false, currentTime: 80, liveEdgeTime: 100, mode: 'ultra_low', recentBufferStalls: 3 });
  assert.ok(clamped.targetRate <= 1.05);

  // Within tolerance restores base rate cleanly
  const synced = computeLiveSyncDecision({ isLive: true, paused: false, currentTime: 97.2, liveEdgeTime: 100, mode: 'balanced', baseRate: 1.0, toleranceSec: 1.0 });
  assert.equal(synced.action, 'sync');
  assert.equal(synced.status, 'Live');
  assert.equal(synced.targetRate, 1.0);

  // Hard seek fires only when enabled and zero recent stalls
  const jump = computeLiveSyncDecision({ isLive: true, paused: false, currentTime: 70, liveEdgeTime: 100, mode: 'balanced', allowHardSeek: true, recentBufferStalls: 0 });
  assert.equal(jump.action, 'seek');
  assert.ok(jump.seekTo > 95);
});

test('clampPlaybackRate bounds values to 0.1x–16x and v1.3 audio presets match expected set', () => {
  assert.equal(clampPlaybackRate(0.01), 0.1);
  assert.equal(clampPlaybackRate(50), 16);
  assert.equal(clampPlaybackRate('bad'), 1.0);
  assert.equal(clampPlaybackRate(1.75), 1.75);
  assert.deepEqual(Object.keys(EQ_PRESETS), ['normal', 'clear_voice', 'bass_boost', 'music', 'night_mode']);
  for (const preset of Object.values(EQ_PRESETS)) {
    assert.equal(preset.gains.length, 5);
  }
});

test('Protection profiles expose friendly consumer labels and safe defaults', () => {
  assert.equal(PROFILE_CONFIG.balanced.label, 'Recommended');
  assert.equal(PROFILE_CONFIG.strict.label, 'Stronger protection');
  assert.equal(PROFILE_CONFIG.maximum.label, 'Maximum privacy');
  assert.equal(PROFILE_CONFIG.balanced.rulesets.cookie_banners, false);
  assert.equal(PROFILE_CONFIG.strict.rulesets.cookie_banners, false);
  assert.equal(PROFILE_CONFIG.maximum.rulesets.cookie_banners, true);
  assert.equal(PROFILE_CONFIG.balanced.rulesets.hagezi_light, true);
  assert.equal(PROFILE_CONFIG.strict.rulesets.hagezi_pro, true);
  assert.equal(PROFILE_CONFIG.strict.popupGuard, true);
  assert.equal(PROFILE_CONFIG.balanced.popupGuard, false);
  assert.equal(DEFAULT_SETTINGS.sponsorBlock.mode, 'disabled');
  assert.equal(DEFAULT_SETTINGS.sponsorBlock.consentAcknowledged, false);
  assert.equal(DEFAULT_SETTINGS.uiMode, 'simple');
});

test('Declarative filter updater ignores comments/scripts and emits packed rules in quick-fix range', () => {
  const sample = [
    '! comment',
    '[Adblock Plus 2.0]',
    '||ads-one.example.test^',
    '||track-one.example.test^$third-party',
    'example.com##+js(alert, 1)',
    '<!doctype html>bad',
  ].join('\n');
  const { rules, domainCount } = parseQuickFixTextToRules(sample);
  assert.equal(domainCount, 2);
  assert.equal(rules.length, 2);
  assert.ok(rules.every((r) => r.id >= DYNAMIC_ID_RANGES.QUICKFIX_START && r.id <= DYNAMIC_ID_RANGES.QUICKFIX_END));
});

test('isSafeCssSelector blocks injection sinks and allows normal selectors', () => {
  assert.equal(isSafeCssSelector('.promo-banner'), true);
  assert.equal(isSafeCssSelector('#cookie-notice'), true);
  assert.equal(isSafeCssSelector('.x { background: url(https://evil.test) }'), false);
  assert.equal(isSafeCssSelector('@import "x.css"'), false);
  assert.equal(isSafeCssSelector('</style><script>alert(1)</script>'), false);
});

test('YouTube +, -, * keyboard and numpad shortcuts step by 0.25x within 0.25x–16x and reset to 1x', () => {
  assert.deepEqual(resolveSpeedShortcut({ key: '+', code: 'Equal' }), { type: 'delta', delta: 0.25 });
  assert.deepEqual(resolveSpeedShortcut({ key: '+', code: 'NumpadAdd' }), { type: 'delta', delta: 0.25 });
  assert.deepEqual(resolveSpeedShortcut({ key: '-', code: 'Minus' }), { type: 'delta', delta: -0.25 });
  assert.deepEqual(resolveSpeedShortcut({ key: '-', code: 'NumpadSubtract' }), { type: 'delta', delta: -0.25 });
  assert.deepEqual(resolveSpeedShortcut({ key: '*', code: 'Digit8' }), { type: 'reset', rate: 1.0 });
  assert.deepEqual(resolveSpeedShortcut({ key: '*', code: 'NumpadMultiply' }), { type: 'reset', rate: 1.0 });

  // Modifier keys (e.g. Ctrl+ / Ctrl- zoom) must not be hijacked
  assert.equal(resolveSpeedShortcut({ key: '+', ctrlKey: true }), null);
  assert.equal(resolveSpeedShortcut({ key: '-', metaKey: true }), null);
  assert.equal(resolveSpeedShortcut({ key: '*', altKey: true }), null);

  assert.equal(computeShortcutSpeed(1.0, { type: 'delta', delta: 0.25 }), 1.25);
  assert.equal(computeShortcutSpeed(1.0, { type: 'delta', delta: -0.25 }), 0.75);
  assert.equal(computeShortcutSpeed(0.25, { type: 'delta', delta: -0.25 }), 0.25);
  assert.equal(computeShortcutSpeed(16.0, { type: 'delta', delta: 0.25 }), 16.0);
  assert.equal(computeShortcutSpeed(2.5, { type: 'reset', rate: 1.0 }), 1.0);

  // Confirm content script avoids duplicate listeners, uses capture phase, guards editable fields & shows OSD
  const ytJs = fs.readFileSync(path.join(DIST, 'content', 'youtube-studio.js'), 'utf8');
  assert.ok(ytJs.includes('window.__udaanYtStudioLoaded'));
  assert.ok(ytJs.includes('NumpadAdd') && ytJs.includes('NumpadSubtract') && ytJs.includes('NumpadMultiply'));
  assert.ok(ytJs.includes('isEditableTarget(e)'));
  assert.ok(ytJs.includes('udaan-speed-osd'));
  assert.ok(ytJs.includes('{ capture: true }'));
});

test('Ultra Live preset matches exact reference settings and ETA math + compact overlay exist', () => {
  assert.equal(ULTRA_LIVE_PRESET.enabled, true);
  assert.equal(ULTRA_LIVE_PRESET.catchUpRate, 1.4);
  assert.equal(ULTRA_LIVE_PRESET.aggressiveMode, true);
  assert.equal(ULTRA_LIVE_PRESET.bufferHealthThresholdSec, 1.0);
  assert.equal(ULTRA_LIVE_PRESET.autoAdjustBufferThreshold, true);
  assert.equal(ULTRA_LIVE_PRESET.seekToLiveHead, true);
  assert.equal(ULTRA_LIVE_PRESET.maxDelaySec, 1.0);
  assert.equal(ULTRA_LIVE_PRESET.displayPlaybackRate, false);
  assert.equal(ULTRA_LIVE_PRESET.displayLiveLatency, true);
  assert.equal(ULTRA_LIVE_PRESET.displayBufferHealth, false);
  assert.equal(ULTRA_LIVE_PRESET.displayEta, true);
  assert.equal(ULTRA_LIVE_PRESET.displayElapsedTime, false);
  assert.equal(estimateLiveEtaSec(0.8, 1.4), 2);
  assert.equal(estimateLiveEtaSec(0.8, 1.0), null);

  // Buffer-health guard backs off cleanly when buffer drops below threshold
  const lowBuf = computeLiveSyncDecision({ isLive: true, paused: false, currentTime: 90, liveEdgeTime: 98, bufferHealthSec: 0.4, bufferHealthThresholdSec: 1.0 });
  assert.equal(lowBuf.action, 'backoff');
  assert.equal(lowBuf.targetRate, 1.0);

  const ytJs = fs.readFileSync(path.join(DIST, 'content', 'youtube-studio.js'), 'utf8');
  assert.ok(ytJs.includes('UDAAN — YouTube AdBlock'));
  assert.ok(ytJs.includes('Ad blocking: ON'));
  assert.ok(ytJs.includes('udaan-live-overlay'));
  assert.ok(ytJs.includes('LIVE DELAY:'));
  assert.ok(ytJs.includes('CATCHING UP:'));
});

test('ERROR 2 regression: manifest omits redundant optional_host_permissions for sponsor.ajay.app and SponsorBlock keeps k-anonymity', () => {
  const m = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
  const opt = m.optional_host_permissions || [];
  assert.equal(opt.includes('https://sponsor.ajay.app/*'), false, 'sponsor.ajay.app must not be redundantly declared as optional when <all_urls> is present');
  const sb = fs.readFileSync(path.join(DIST, 'content', 'sponsorblock.js'), 'utf8');
  assert.ok(sb.includes('SHA-256'));
  assert.ok(sb.includes('slice(0, 4)'));
});

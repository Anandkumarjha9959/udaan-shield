// tests/undetectable-mode.test.mjs — Unit & integration tests for Undetectable Mode (v2.1.0)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isUndetectableActiveForHost,
  isAdProbeUrl,
  isEmptyBaitDescriptor,
  classifyOverlayDescriptor,
  hasAnySiteEnabled,
  getDisabledSiteOverrides,
  getEnabledSiteOverrides,
} from '../src/shared/undetectable-core.js';
import { validateBackupSettings } from '../src/shared/validators.js';
import { DEFAULT_SETTINGS, EXTENSION_VERSION } from '../src/shared/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('version is bumped cleanly to 2.2.0 across manifest, package.json, constants, and popup', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'));
  const popup = fs.readFileSync(path.join(ROOT, 'src', 'popup', 'popup.html'), 'utf8');
  assert.equal(EXTENSION_VERSION, '2.2.0');
  assert.equal(pkg.version, '2.2.0');
  assert.equal(manifest.version, '2.2.0');
  assert.ok(popup.includes('v2.2.0'));
});

test('isUndetectableActiveForHost respects global toggle, pause, allowlist, relaxation, and per-site overrides', () => {
  const base = structuredClone(DEFAULT_SETTINGS);
  assert.equal(isUndetectableActiveForHost(base, 'news.example.com'), true);

  base.enabled = false;
  assert.equal(isUndetectableActiveForHost(base, 'news.example.com'), false);

  base.enabled = true;
  base.pausedUntil = Date.now() + 60_000;
  assert.equal(isUndetectableActiveForHost(base, 'news.example.com'), false);

  base.pausedUntil = 0;
  base.allowlist = ['example.com'];
  assert.equal(isUndetectableActiveForHost(base, 'news.example.com'), false);
  assert.equal(isUndetectableActiveForHost(base, 'other.org'), true);

  base.allowlist = [];
  base.siteRelaxed = { 'relaxed.org': { undetectable: true } };
  assert.equal(isUndetectableActiveForHost(base, 'relaxed.org'), false);

  // Per-site override beats global toggle
  base.undetectableMode.siteModes = {
    'example.com': false,
    'sub.example.com': true,
    'special.org': true,
  };
  assert.equal(isUndetectableActiveForHost(base, 'example.com'), false);
  assert.equal(isUndetectableActiveForHost(base, 'other.example.com'), false);
  assert.equal(isUndetectableActiveForHost(base, 'sub.example.com'), true);

  base.undetectableMode.enabled = false;
  assert.equal(isUndetectableActiveForHost(base, 'plain.org'), false);
  assert.equal(isUndetectableActiveForHost(base, 'special.org'), true);
  assert.equal(hasAnySiteEnabled(base), true);
  assert.deepEqual(getDisabledSiteOverrides(base), ['example.com']);
  assert.deepEqual(getEnabledSiteOverrides(base), ['special.org', 'sub.example.com']);
});

test('isAdProbeUrl strictly matches known ad probes and never matches auth/API/payment/video URLs', () => {
  assert.equal(isAdProbeUrl('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'), true);
  assert.equal(isAdProbeUrl('https://securepubads.g.doubleclick.net/tag/js/gpt.js'), true);
  assert.equal(isAdProbeUrl('https://example.com/pagead/js/adsbygoogle.js'), true);
  assert.equal(isAdProbeUrl('http://127.0.0.1:8080/ads.js'), true);
  assert.equal(isAdProbeUrl('http://127.0.0.1:8080/adsbox.js?v=1'), true);
  assert.equal(isAdProbeUrl('/pagead/js/adsbygoogle.js', 'http://127.0.0.1:8080/test'), true);
  assert.equal(isAdProbeUrl('/ads.js', 'http://127.0.0.1:8080/test'), true);

  assert.equal(isAdProbeUrl('/api/login', 'http://127.0.0.1:8080/test'), false);
  assert.equal(isAdProbeUrl('https://example.com/api/login'), false);
  assert.equal(isAdProbeUrl('https://example.com/api/articles/ads-strategy'), false);
  assert.equal(isAdProbeUrl('https://checkout.stripe.com/pay/cs_test'), false);
  assert.equal(isAdProbeUrl('https://www.youtube.com/youtubei/v1/player'), false);
  assert.equal(isAdProbeUrl('https://example.com/app.js'), false);
  assert.equal(isAdProbeUrl(''), false);
});

test('isEmptyBaitDescriptor restores only empty/whitespace bait probes, never real ads', () => {
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: '' }), true);
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: ' ' }), true);
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: 'ad' }), true);

  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: 'Buy now — 50% off!' }), false);
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 1, trimmedText: '' }), false);
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: '', hasIframe: true }), false);
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: '', hasImg: true }), false);
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: '', hasLink: true }), false);
  assert.equal(isEmptyBaitDescriptor({ elementChildCount: 0, trimmedText: '', hasForm: true }), false);
});

test('classifyOverlayDescriptor matches anti-adblock warnings and blocks false positives on auth/paywall/YouTube protected dialogs', () => {
  assert.equal(
    classifyOverlayDescriptor({
      tagName: 'div',
      role: 'dialog',
      position: 'fixed',
      text: 'Ad blocker detected! Please disable your ad blocker to continue reading.',
    }).match,
    true
  );

  assert.equal(
    classifyOverlayDescriptor({
      tagName: 'ytd-enforcement-message-view-model',
      isYouTube: true,
      text: 'Ad blockers violate YouTube\'s Terms of Service. Video player will be blocked after 3 videos.',
    }).match,
    true
  );

  // Hard safety: auth, paywall, subscription, checkout, cookie, and YouTube protected dialogs
  for (const text of [
    'Sign in to continue reading your saved articles.',
    'Paywall: Subscribe to read the full article. Start your free trial.',
    'Subscription required. Members-only content.',
    'Complete your payment details to finish checkout.',
    'Cookie consent preferences — manage your settings.',
    'Please verify you are human to continue (CAPTCHA).',
    'Ad blocker detected. Subscribe to continue without ads.',
  ]) {
    assert.equal(
      classifyOverlayDescriptor({ tagName: 'div', role: 'dialog', position: 'fixed', text }).match,
      false,
      `Should NOT hide protected dialog: ${text}`
    );
  }

  for (const ytText of [
    'YouTube Premium — try it free for 1 month.',
    'Join this channel to get access to members-only perks.',
    'Sign in to confirm your age. This video is age-restricted.',
  ]) {
    assert.equal(
      classifyOverlayDescriptor({
        tagName: 'tp-yt-paper-dialog',
        isYouTube: true,
        text: ytText,
      }).match,
      false,
      `Should NOT hide protected YouTube dialog: ${ytText}`
    );
  }

  // Never hide main/article/header/nav or video containers
  assert.equal(
    classifyOverlayDescriptor({
      tagName: 'main',
      position: 'fixed',
      text: 'Ad blocker detected guide: how to disable your ad blocker.',
    }).match,
    false
  );
  assert.equal(
    classifyOverlayDescriptor({
      tagName: 'div',
      role: 'dialog',
      hasVideoPlayer: true,
      text: 'Ad blocker detected.',
    }).match,
    false
  );
});

test('validateBackupSettings preserves valid undetectableMode and strips invalid entries', () => {
  const res = validateBackupSettings({
    settings: {
      schemaVersion: 5,
      undetectableMode: {
        enabled: false,
        siteModes: {
          'example.com': true,
          'off.example.org': false,
          'not a domain!': true,
          'str.example.com': 'yes',
        },
      },
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.settings.undetectableMode.enabled, false);
  assert.deepEqual(res.settings.undetectableMode.siteModes, {
    'example.com': true,
    'off.example.org': false,
  });
});

test('script-manager gates udaan-um-main with matches and excludeMatches cleanly', async () => {
  const registered = new Map();
  globalThis.chrome = {
    scripting: {
      getRegisteredContentScripts: async () => structuredClone([...registered.values()]),
      registerContentScripts: async (list) => { for (const s of list) registered.set(s.id, structuredClone(s)); },
      updateContentScripts: async (list) => { for (const s of list) registered.set(s.id, structuredClone(s)); },
      unregisterContentScripts: async ({ ids = [] }) => { for (const id of ids) registered.delete(id); },
    },
  };
  const { syncScopedScripts } = await import(`../src/background/script-manager.js?um=${Date.now()}`);

  // 1. Global ON + site exclusion
  const s1 = structuredClone(DEFAULT_SETTINGS);
  s1.undetectableMode = { enabled: true, siteModes: { 'off.example.com': false } };
  const r1 = await syncScopedScripts(s1);
  assert.equal(r1.ok, true);
  assert.ok(registered.has('udaan-um-main'));
  assert.ok(registered.has('udaan-um-isolated'));
  assert.deepEqual(registered.get('udaan-um-main').excludeMatches, ['*://*.off.example.com/*', '*://off.example.com/*']);

  // 2. Global OFF + single site ON
  const s2 = structuredClone(DEFAULT_SETTINGS);
  s2.undetectableMode = { enabled: false, siteModes: { 'only.example.com': true } };
  const r2 = await syncScopedScripts(s2);
  assert.equal(r2.ok, true);
  assert.deepEqual(registered.get('udaan-um-main').matches, ['*://*.only.example.com/*', '*://only.example.com/*']);

  // 3. Global OFF + no overrides => completely unregistered (zero injection overhead!)
  const s3 = structuredClone(DEFAULT_SETTINGS);
  s3.undetectableMode = { enabled: false, siteModes: {} };
  const r3 = await syncScopedScripts(s3);
  assert.equal(r3.ok, true);
  assert.equal(registered.has('udaan-um-main'), false);
  assert.equal(registered.has('udaan-um-isolated'), false);
});

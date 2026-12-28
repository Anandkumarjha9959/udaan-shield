// tests/youtube-block-first.test.mjs — Block-first YouTube ad-blocking engine tests (v2.2.0)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  isAdBreakEndpoint,
  isTargetInnerTubeJsonUrl,
  stripPlayerAds,
  stripFeedAds,
  buildEmptyAdBreakPayload,
} from '../src/shared/youtube-adblock-core.js';
import { DEFAULT_SETTINGS, DEFAULT_STATS, RULESET_IDS } from '../src/shared/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('URL classifiers target YouTube ad endpoints and never touch playback/subtitles/auth', () => {
  assert.equal(isAdBreakEndpoint('/youtubei/v1/player/ad_break?key=abc'), true);
  assert.equal(isAdBreakEndpoint('https://www.youtube.com/youtubei/v1/player/ad_break'), true);
  assert.equal(isAdBreakEndpoint('https://www.youtube.com/get_midroll_info?v=123'), true);
  assert.equal(isAdBreakEndpoint('https://www.youtube.com/youtubei/v1/player'), false);
  assert.equal(isAdBreakEndpoint('https://www.youtube.com/api/timedtext?v=123'), false);

  assert.equal(isTargetInnerTubeJsonUrl('/youtubei/v1/player?prettyPrint=false'), true);
  assert.equal(isTargetInnerTubeJsonUrl('https://www.youtube.com/youtubei/v1/next'), true);
  assert.equal(isTargetInnerTubeJsonUrl('https://www.youtube.com/youtubei/v1/browse'), true);
  assert.equal(isTargetInnerTubeJsonUrl('https://www.youtube.com/youtubei/v1/search'), true);
  assert.equal(isTargetInnerTubeJsonUrl('https://www.youtube.com/youtubei/v1/reel/reel_watch_sequence'), true);
  assert.equal(isTargetInnerTubeJsonUrl('https://www.youtube.com/youtubei/v1/reel/reel_item_watch'), true);
  assert.equal(isTargetInnerTubeJsonUrl('https://www.youtube.com/api/timedtext?lang=en'), false);
  assert.equal(isTargetInnerTubeJsonUrl('https://accounts.google.com/ServiceLogin'), false);
});

test('stripPlayerAds removes pre-roll/mid-roll/Shorts ad metadata while preserving streamingData, captions, videoDetails, playabilityStatus', () => {
  const payload = {
    videoDetails: { videoId: 'vid1', title: 'Live Coding', isLive: false, lengthSeconds: '600' },
    streamingData: { formats: [{ itag: 22, url: 'https://rr1.googlevideo.com/videoplayback?itag=22' }], adaptiveFormats: [{ itag: 137 }] },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: 'en' }] } },
    storyboards: { playerStoryboardSpecRenderer: { spec: 'https://i.ytimg.com/sb' } },
    playabilityStatus: { status: 'OK' },
    adPlacements: [{ adPlacementRenderer: { config: {} } }, { adPlacementRenderer: { config: {} } }],
    playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
    adSlots: [{ adSlotRenderer: {} }],
    adBreaks: [{ adBreakRenderer: {} }],
    adBreakHeartbeatParams: 'abc123',
    adBreakParams: 'xyz',
    playerConfig: { audioConfig: { loudnessDb: 0 }, adConfig: { enabled: true } },
    entries: [
      { id: 'organic-short', command: { reelWatchEndpoint: { videoId: 's1' } } },
      { id: 'ad-short', command: { reelWatchEndpoint: { videoId: 'ad1', adClientParams: { isAd: true } } } },
    ],
    engagementPanels: [
      { engagementPanelSectionListRenderer: { targetId: 'engagement-panel-comments-section' } },
      { engagementPanelSectionListRenderer: { targetId: 'engagement-panel-ads' } },
    ],
  };

  const removed = stripPlayerAds(payload);
  assert.ok(removed >= 8, `Expected >=8 removed ad items, got ${removed}`);
  assert.equal('adPlacements' in payload, false);
  assert.equal('playerAds' in payload, false);
  assert.equal('adSlots' in payload, false);
  assert.equal('adBreaks' in payload, false);
  assert.equal('adBreakHeartbeatParams' in payload, false);
  assert.equal('adBreakParams' in payload, false);
  assert.equal('adConfig' in payload.playerConfig, false);
  assert.equal(payload.playerConfig.audioConfig.loudnessDb, 0);

  // Legitimate playback metadata completely preserved
  assert.equal(payload.streamingData.formats[0].itag, 22);
  assert.equal(payload.captions.playerCaptionsTracklistRenderer.captionTracks[0].languageCode, 'en');
  assert.equal(payload.storyboards.playerStoryboardSpecRenderer.spec, 'https://i.ytimg.com/sb');
  assert.equal(payload.videoDetails.videoId, 'vid1');
  assert.equal(payload.playabilityStatus.status, 'OK');
  assert.equal(payload.entries.length, 1);
  assert.equal(payload.entries[0].id, 'organic-short');
  assert.equal(payload.engagementPanels.length, 1);
  assert.equal(payload.engagementPanels[0].engagementPanelSectionListRenderer.targetId, 'engagement-panel-comments-section');
});

test('stripFeedAds removes feed/search/playlist/companion ads and preserves organic videos & paid/member gates', () => {
  const data = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [{
          content: {
            richGridRenderer: {
              contents: [
                { richItemRenderer: { content: { videoRenderer: { videoId: 'org1' } } } },
                { richItemRenderer: { content: { adSlotRenderer: { adSlotMetadata: {} } } } },
                { promotedSparklesWebRenderer: { title: 'Buy!' } },
                { richItemRenderer: { content: { videoRenderer: { videoId: 'org2' } } } },
              ],
            },
          },
        }],
      },
    },
    playerLegacyDesktopYpcOfferRenderer: { itemId: 'member-gate' },
    streamingData: { formats: [{ itag: 18 }] },
  };

  const removed = stripFeedAds(data);
  assert.equal(removed, 2);
  const grid = data.contents.twoColumnBrowseResultsRenderer.tabs[0].content.richGridRenderer.contents;
  assert.equal(grid.length, 2);
  assert.equal(grid[0].richItemRenderer.content.videoRenderer.videoId, 'org1');
  assert.equal(grid[1].richItemRenderer.content.videoRenderer.videoId, 'org2');
  // Never bypasses paid/member offers or touches streamingData
  assert.equal(data.playerLegacyDesktopYpcOfferRenderer.itemId, 'member-gate');
  assert.equal(data.streamingData.formats[0].itag, 18);
  assert.deepEqual(buildEmptyAdBreakPayload(), { playerAds: [], adSlots: [], adBreaks: [] });
});

test('youtube-ads.json DNR ruleset is valid, tight, and has zero broad playback false positives', () => {
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'rulesets', 'youtube-ads.json'), 'utf8'));
  assert.ok(rules.length >= 18);
  const ids = new Set();
  for (const r of rules) {
    assert.ok(Number.isInteger(r.id) && r.id > 0);
    assert.equal(ids.has(r.id), false, `Duplicate rule id ${r.id}`);
    ids.add(r.id);
    const uf = r.condition?.urlFilter || '';
    // Ensure we never have unsafe wildcards matching download=, preload=, upload=
    assert.equal(/\?\*oad=/.test(uf), false, `Unsafe wildcard in ${uf}`);
    assert.equal(/\?\*adformat=/.test(uf), false, `Unsafe wildcard in ${uf}`);
    // Ensure core playback/subtitles endpoints are never blocked
    assert.equal(uf === '||youtube.com/youtubei/v1/player', false);
    assert.equal(uf.includes('timedtext'), false);
    assert.equal(uf.includes('initplayback'), false);
  }
});

test('script-manager runs udaan-yt-isolated at document_start and excludes allowlisted YouTube hosts', async () => {
  const registered = new Map();
  globalThis.chrome = {
    scripting: {
      getRegisteredContentScripts: async () => structuredClone([...registered.values()]),
      registerContentScripts: async (list) => { for (const s of list) registered.set(s.id, structuredClone(s)); },
      updateContentScripts: async (list) => { for (const s of list) registered.set(s.id, structuredClone(s)); },
      unregisterContentScripts: async ({ ids = [] }) => { for (const id of ids) registered.delete(id); },
    },
  };
  const { syncScopedScripts } = await import(`../src/background/script-manager.js?yt=${Date.now()}`);

  const s = structuredClone(DEFAULT_SETTINGS);
  s.youtubeEnabled = true;
  s.allowlist = ['youtube.com'];
  const r = await syncScopedScripts(s);
  assert.equal(r.ok, true);
  assert.equal(registered.get('udaan-yt-isolated').runAt, 'document_start');
  assert.deepEqual(registered.get('udaan-yt-main').excludeMatches, ['*://*.youtube.com/*', '*://youtube.com/*']);

  s.youtubeEnabled = false;
  await syncScopedScripts(s);
  assert.equal(registered.has('udaan-yt-main'), false);
  assert.equal(registered.has('udaan-yt-isolated'), false);
});

test('dnr-manager toggles youtube_ads strictly with settings.youtubeEnabled', async () => {
  let enabled = [];
  globalThis.chrome = {
    declarativeNetRequest: {
      updateEnabledRulesets: async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
        const set = new Set(enabled);
        for (const id of disableRulesetIds) set.delete(id);
        for (const id of enableRulesetIds) set.add(id);
        enabled = [...set];
      },
      setExtensionActionOptions: async () => {},
    },
  };
  const { syncStaticRulesets } = await import(`../src/background/dnr-manager.js?yt=${Date.now()}`);
  const s = structuredClone(DEFAULT_SETTINGS);
  s.youtubeEnabled = true;
  await syncStaticRulesets(s);
  assert.ok(enabled.includes(RULESET_IDS.YOUTUBE_ADS));

  s.youtubeEnabled = false;
  await syncStaticRulesets(s);
  assert.equal(enabled.includes(RULESET_IDS.YOUTUBE_ADS), false);
});

test('DEFAULT_STATS distinguishes youtubeAdsBlocked from youtubeAdsSkipped', () => {
  assert.equal(DEFAULT_STATS.youtubeAdsBlocked, 0);
  assert.equal(DEFAULT_STATS.youtubeAdsSkipped, 0);
  assert.equal(DEFAULT_STATS.byRuleset.youtube_ads, 0);
});

test('youtube-main.js SSR traps, ad_break short-circuit, fetch filtering, and blocked reporting work in sandbox', async () => {
  const code = fs.readFileSync(path.join(ROOT, 'src', 'content', 'youtube-main.js'), 'utf8');
  let networkCalls = 0;
  const posted = [];

  function MockXHR() {
    this._listeners = {};
    this.readyState = 0;
    this.status = 0;
    this.responseText = '';
    this.response = null;
    this.responseType = '';
  }
  MockXHR.prototype.open = function open() {};
  MockXHR.prototype.send = function send() { networkCalls += 1; };
  MockXHR.prototype.addEventListener = function addEventListener(t, fn) {
    (this._listeners[t] ||= []).push(fn);
  };
  MockXHR.prototype.dispatchEvent = function dispatchEvent(ev) {
    for (const fn of this._listeners[ev.type] || []) fn(ev);
  };

  const sandbox = {
    URL,
    Response,
    Event,
    ProgressEvent: Event,
    XMLHttpRequest: MockXHR,
    setTimeout: (fn) => { queueMicrotask(fn); return 1; },
    queueMicrotask,
    location: { href: 'https://www.youtube.com/watch?v=abc', origin: 'https://www.youtube.com' },
    postMessage: (msg, origin) => posted.push({ msg, origin }),
    fetch: async (url) => {
      networkCalls += 1;
      if (String(url).includes('/youtubei/v1/player')) {
        return new Response(JSON.stringify({
          videoDetails: { videoId: 'v2' },
          streamingData: { formats: [{ itag: 22 }] },
          adPlacements: [{ a: 1 }],
          playerAds: [{ b: 2 }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('ok', { status: 200 });
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);

  // 1. SSR ytInitialPlayerResponse trap
  sandbox.ytInitialPlayerResponse = {
    videoDetails: { videoId: 'ssr1' },
    streamingData: { formats: [{ itag: 18 }] },
    adPlacements: [{ pre: true }],
    adSlots: [{ slot: true }],
    adBreakHeartbeatParams: 'hb',
  };
  assert.equal('adPlacements' in sandbox.ytInitialPlayerResponse, false);
  assert.equal('adSlots' in sandbox.ytInitialPlayerResponse, false);
  assert.equal('adBreakHeartbeatParams' in sandbox.ytInitialPlayerResponse, false);
  assert.equal(sandbox.ytInitialPlayerResponse.streamingData.formats[0].itag, 18);

  // 2. fetch ad_break short-circuit (ZERO network call!)
  const beforeNet = networkCalls;
  const abRes = await sandbox.fetch('/youtubei/v1/player/ad_break?key=123');
  assert.equal(abRes.status, 200);
  assert.deepEqual(await abRes.json(), { playerAds: [], adSlots: [], adBreaks: [] });
  assert.equal(networkCalls, beforeNet, 'ad_break fetch must NOT hit the network');

  // 3. fetch /youtubei/v1/player filters ad payloads
  const plRes = await sandbox.fetch('/youtubei/v1/player?prettyPrint=false');
  const plJson = await plRes.json();
  assert.equal('adPlacements' in plJson, false);
  assert.equal('playerAds' in plJson, false);
  assert.equal(plJson.streamingData.formats[0].itag, 22);

  // 4. XHR ad_break short-circuit (ZERO network call!)
  const beforeXhrNet = networkCalls;
  const xhr = new sandbox.XMLHttpRequest();
  let xhrLoaded = false;
  xhr.addEventListener('load', () => { xhrLoaded = true; });
  xhr.open('POST', '/youtubei/v1/player/ad_break');
  xhr.send('{}');
  await new Promise((r) => queueMicrotask(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(xhrLoaded, true);
  assert.equal(xhr.status, 200);
  assert.equal(networkCalls, beforeXhrNet, 'ad_break XHR must NOT hit the network');

  // 5. Blocked ad counts reported via postMessage
  const totalBlockedReported = posted.reduce((sum, p) => sum + (p.msg?.count || 0), 0);
  assert.ok(totalBlockedReported >= 6, `Expected >=6 blocked ads reported, got ${totalBlockedReported}`);
});

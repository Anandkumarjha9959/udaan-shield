// tests/sw-lifecycle.test.mjs
// Simulates Chrome MV3 APIs in Node to verify:
// - ERROR 1 regression: idempotent, mutex-serialized script registration (no Duplicate script ID 'udaan-yt-main')
// - Settings migration v1/v2 -> v3 (including EQ preset rename)
// - Fresh install opens onboarding; update skips onboarding
// - Atomic DNR transactions, rollback, pause/alarm recovery, Download Guardian
// - FIX_THIS_WEBSITE / RESTORE_THIS_WEBSITE, RESET_MODULE, real health reporting

import test from 'node:test';
import assert from 'node:assert/strict';

function createMockChrome({ rejectNextDnr = false } = {}) {
  const localStore = {};
  const sessionStore = {};
  let dynamicRules = [];
  let enabledRulesets = ['easylist', 'easyprivacy', 'hagezi_light', 'tracking_params', 'threats'];
  const registeredScripts = new Map();
  const updateDynamicCalls = [];
  const cancelledDownloads = [];
  const notifications = [];
  const createdTabs = [];
  const alarms = new Map();

  const listeners = {
    onInstalled: [],
    onStartup: [],
    onAlarm: [],
    onMessage: [],
    onDeterminingFilename: [],
    onChanged: [],
    onRuleMatchedDebug: [],
  };

  let failNext = rejectNextDnr;

  const chrome = {
    runtime: {
      id: 'udaan-test-ext-id',
      getURL: (p) => `chrome-extension://udaan-test-ext-id/${p.replace(/^\//, '')}`,
      onInstalled: { addListener: (fn) => listeners.onInstalled.push(fn) },
      onStartup: { addListener: (fn) => listeners.onStartup.push(fn) },
      onMessage: { addListener: (fn) => listeners.onMessage.push(fn) },
    },
    tabs: {
      create: async (opts) => createdTabs.push(opts),
    },
    action: {
      setTitle: async () => {},
    },
    alarms: {
      create: async (name, info) => alarms.set(name, info),
      clear: async (name) => alarms.delete(name),
      get: async (name) => alarms.get(name) || null,
      onAlarm: { addListener: (fn) => listeners.onAlarm.push(fn) },
    },
    scripting: {
      getRegisteredContentScripts: async () => structuredClone([...registeredScripts.values()]),
      registerContentScripts: async (scripts) => {
        // Strict Chrome behavior: throw immediately on duplicate ID!
        for (const s of scripts) {
          if (registeredScripts.has(s.id)) {
            throw new Error(`Duplicate script ID '${s.id}'`);
          }
        }
        for (const s of scripts) registeredScripts.set(s.id, structuredClone(s));
      },
      updateContentScripts: async (scripts) => {
        for (const s of scripts) {
          if (!registeredScripts.has(s.id)) {
            throw new Error(`Script with ID '${s.id}' does not exist`);
          }
          registeredScripts.set(s.id, structuredClone(s));
        }
      },
      unregisterContentScripts: async ({ ids = [] } = {}) => {
        for (const id of ids) {
          if (!registeredScripts.has(id)) {
            throw new Error(`Nonexistent script ID '${id}'`);
          }
        }
        for (const id of ids) registeredScripts.delete(id);
      },
      executeScript: async () => [],
    },
    notifications: {
      create: (opts) => notifications.push(opts),
    },
    storage: {
      session: {
        get: async (keys) => {
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) if (k in sessionStore) out[k] = structuredClone(sessionStore[k]);
          return out;
        },
        set: async (obj) => {
          for (const [k, v] of Object.entries(obj)) sessionStore[k] = structuredClone(v);
        },
      },
      local: {
        get: async (keys) => {
          if (!keys) return structuredClone(localStore);
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) if (k in localStore) out[k] = structuredClone(localStore[k]);
          return out;
        },
        set: async (obj) => {
          for (const [k, v] of Object.entries(obj)) localStore[k] = structuredClone(v);
        },
        getBytesInUse: async () => JSON.stringify(localStore).length,
      },
    },
    declarativeNetRequest: {
      getDynamicRules: async () => structuredClone(dynamicRules),
      updateDynamicRules: async ({ removeRuleIds = [], addRules = [] }) => {
        updateDynamicCalls.push({ removeRuleIds, addRules });
        if (failNext) {
          failNext = false;
          throw new Error('Simulated DNR rejection');
        }
        const rm = new Set(removeRuleIds);
        dynamicRules = dynamicRules.filter((r) => !rm.has(r.id)).concat(structuredClone(addRules));
      },
      getEnabledRulesets: async () => [...enabledRulesets],
      updateEnabledRulesets: async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
        const set = new Set(enabledRulesets);
        for (const id of disableRulesetIds) set.delete(id);
        for (const id of enableRulesetIds) set.add(id);
        enabledRulesets = [...set];
      },
      getAvailableStaticRuleCount: async () => 30000 - 20000,
      setExtensionActionOptions: async () => {},
      onRuleMatchedDebug: { addListener: (fn) => listeners.onRuleMatchedDebug.push(fn) },
    },
    downloads: {
      onDeterminingFilename: { addListener: (fn) => listeners.onDeterminingFilename.push(fn) },
      onChanged: { addListener: (fn) => listeners.onChanged.push(fn) },
      cancel: async (id) => cancelledDownloads.push(id),
      search: async ({ id }) => [{ id, filename: 'bad.pdf.exe', url: 'https://example.test/bad.pdf.exe', mime: 'application/x-msdownload', danger: 'url' }],
    },
    contextMenus: {
      removeAll: async () => {},
      create: () => {},
      onClicked: { addListener: () => {} },
    },
    privacy: {
      network: {
        webRTCIPHandlingPolicy: {
          get: async () => ({ value: 'default', levelOfControl: 'controllable_by_this_extension' }),
          set: async () => {},
        },
      },
    },
    contentSettings: {
      notifications: { get: async () => ({ setting: 'ask' }) },
      camera: { get: async () => ({ setting: 'ask' }) },
      microphone: { get: async () => ({ setting: 'ask' }) },
      location: { get: async () => ({ setting: 'ask' }) },
      popups: { get: async () => ({ setting: 'block' }) },
      automaticDownloads: { get: async () => ({ setting: 'ask' }) },
    },
    browsingData: {
      remove: async () => {},
    },
  };

  async function sendMessage(msg, senderId = chrome.runtime.id) {
    return new Promise((resolve) => {
      const fn = listeners.onMessage[0];
      fn(msg, { id: senderId }, (res) => resolve(res));
    });
  }

  return {
    chrome,
    listeners,
    localStore,
    registeredScripts,
    updateDynamicCalls,
    cancelledDownloads,
    notifications,
    createdTabs,
    alarms,
    getDynamicRules: () => dynamicRules,
    getEnabledRulesets: () => enabledRulesets,
    setFailNextDnr: (v) => { failNext = v; },
    sendMessage,
  };
}

test('ERROR 1 regression: concurrent and repeated syncScopedScripts never produce Duplicate script ID', async () => {
  const mock = createMockChrome();
  globalThis.chrome = mock.chrome;

  const { syncScopedScripts } = await import(`../src/background/script-manager.js?t=${Date.now()}`);
  const settings = {
    enabled: true,
    pausedUntil: 0,
    youtubeEnabled: true,
    popupGuardEnabled: true,
    youtubeStudio: { panelVisible: true },
    sponsorBlock: { mode: 'manual', consentAcknowledged: true },
  };

  // Fire 5 concurrent registrations simultaneously — mutex must serialize cleanly
  const results = await Promise.all([
    syncScopedScripts(settings),
    syncScopedScripts(settings),
    syncScopedScripts(settings),
    syncScopedScripts(settings),
    syncScopedScripts(settings),
  ]);
  for (const r of results) {
    assert.equal(r.ok, true, `syncScopedScripts failed: ${r.error}`);
  }
  assert.ok(mock.registeredScripts.has('udaan-yt-main'));
  assert.ok(mock.registeredScripts.has('udaan-yt-studio'));
  assert.ok(mock.registeredScripts.has('udaan-popup-guard'));
  assert.ok(mock.registeredScripts.has('udaan-sponsorblock'));

  // Disabling SponsorBlock removes ONLY SponsorBlock cleanly
  const res2 = await syncScopedScripts({
    ...settings,
    sponsorBlock: { mode: 'disabled', consentAcknowledged: false },
  });
  assert.equal(res2.ok, true);
  assert.equal(mock.registeredScripts.has('udaan-sponsorblock'), false);
  assert.equal(mock.registeredScripts.has('udaan-yt-main'), true);

  // Re-enabling works without duplicate error
  const res3 = await syncScopedScripts(settings);
  assert.equal(res3.ok, true);
  assert.equal(mock.registeredScripts.has('udaan-sponsorblock'), true);

  // Persisted legacy v1.2 script with reordered matches + obsolete ID reconciles cleanly with 0 duplicate errors
  mock.registeredScripts.set('udaan-yt-main', {
    id: 'udaan-yt-main',
    matches: ['*://*.youtube.com/*'],
    js: ['content/youtube-main.js'],
    runAt: 'document_start',
    world: 'MAIN',
    allFrames: false,
    persistAcrossSessions: false, // triggers updateContentScripts path
  });
  mock.registeredScripts.set('udaan-legacy-obsolete', {
    id: 'udaan-legacy-obsolete',
    matches: ['*://*.youtube.com/*'],
    js: ['content/old.js'],
    runAt: 'document_idle',
  });
  const res4 = await syncScopedScripts(settings);
  assert.equal(res4.ok, true);
  assert.equal(mock.registeredScripts.has('udaan-legacy-obsolete'), false);
  assert.equal(mock.registeredScripts.get('udaan-yt-main').persistAcrossSessions, true);

  // Second consecutive call is a pure no-op (added=0, updated=0, removed=0)
  const res5 = await syncScopedScripts(settings);
  assert.equal(res5.ok, true);
  assert.equal(res5.added, 0);
  assert.equal(res5.updated, 0);
  assert.equal(res5.removed, 0);
});

test('service worker handles install/onboarding, v2->v3 migration, Fix This Website, Reset Module, atomic rules, rollback, and download guardian', async () => {
  const mock = createMockChrome();
  globalThis.chrome = mock.chrome;

  await import(`../src/background/service-worker.js?t=${Date.now()}`);

  // 1. Fresh install opens onboarding page and records healthy module init
  await Promise.all(mock.listeners.onInstalled.map((fn) => fn({ reason: 'install' })));
  assert.equal(mock.createdTabs.length, 1);
  assert.ok(mock.createdTabs[0].url.endsWith('pages/onboarding.html'));

  const initState = await mock.sendMessage({ type: 'GET_STATE' });
  assert.equal(initState.ok, true);
  assert.equal(initState.settings.enabled, true);
  assert.equal(initState.settings.schemaVersion, 5);
  assert.equal(initState.health.scripts.status, 'ok');
  assert.equal(initState.health.dnr.status, 'ok');

  // Complete onboarding
  const obRes = await mock.sendMessage({ type: 'COMPLETE_ONBOARDING', profile: 'strict' });
  assert.equal(obRes.ok, true);
  assert.equal(obRes.settings.onboardingCompleted, true);
  assert.equal(obRes.settings.profile, 'strict');

  // Update event must NOT reopen onboarding even if flag was missing
  mock.localStore.settings.schemaVersion = 2;
  mock.localStore.settings.onboardingCompleted = false;
  mock.localStore.settings.youtubeStudio.audio.eqPreset = 'voice';
  await Promise.all(mock.listeners.onInstalled.map((fn) => fn({ reason: 'update' })));
  assert.equal(mock.createdTabs.length, 1, 'Update must never open onboarding');
  const migrated = await mock.sendMessage({ type: 'GET_STATE' });
  assert.equal(migrated.settings.schemaVersion, 5);
  assert.equal(migrated.settings.onboardingCompleted, true);
  assert.equal(migrated.settings.youtubeStudio.audio.eqPreset, 'clear_voice');

  // 1b. Emergency Protection Mode activates strict protections and cleanly restores prior config
  const emOn = await mock.sendMessage({ type: 'ACTIVATE_EMERGENCY_MODE' });
  assert.equal(emOn.ok, true);
  assert.equal(emOn.settings.cyberDefence.emergencyMode.active, true);
  assert.equal(emOn.settings.downloadGuardian.interruptHighConfidence, true);
  assert.equal(emOn.settings.rulesets.annoyances_popups, true);

  const emOff = await mock.sendMessage({ type: 'RESTORE_EMERGENCY_MODE' });
  assert.equal(emOff.ok, true);
  assert.equal(emOff.settings.cyberDefence.emergencyMode.active, false);
  assert.equal(emOff.settings.downloadGuardian.interruptHighConfidence, false);
  assert.equal(emOff.settings.profile, 'strict');

  // 2. Reject external sender
  const extReject = await mock.sendMessage({ type: 'GET_STATE' }, 'malicious-other-ext');
  assert.equal(extReject.ok, false);

  // 3. FIX_THIS_WEBSITE & RESTORE_THIS_WEBSITE
  const fx = await mock.sendMessage({ type: 'FIX_THIS_WEBSITE', hostname: 'broken.example.com' });
  assert.equal(fx.ok, true);
  assert.equal(fx.settings.siteRelaxed['broken.example.com'].cosmetic, true);
  assert.equal(fx.settings.rulesets.threats, true, 'Fix This Website must keep threat shield active');

  const rs = await mock.sendMessage({ type: 'RESTORE_THIS_WEBSITE', hostname: 'broken.example.com' });
  assert.equal(rs.ok, true);
  assert.equal(rs.settings.siteRelaxed['broken.example.com'], undefined);

  // 4. RESET_MODULE restores YouTube defaults cleanly
  await mock.sendMessage({ type: 'SET_SETTINGS_PATCH', patch: { youtubeStudio: { audio: { volumeBoostPct: 210 } } } });
  const rmod = await mock.sendMessage({ type: 'RESET_MODULE', module: 'youtube' });
  assert.equal(rmod.ok, true);
  assert.equal(rmod.settings.youtubeStudio.audio.volumeBoostPct, 100);

  // 5. Apply valid custom rule atomically
  const beforeCalls = mock.updateDynamicCalls.length;
  const applyOk = await mock.sendMessage({
    type: 'UPDATE_CUSTOM_RULES',
    customRulesText: '||ads.fixture.test^$third-party',
  });
  assert.equal(applyOk.ok, true);
  assert.equal(applyOk.appliedCount, 1);
  assert.equal(mock.updateDynamicCalls.length, beforeCalls + 1);
  assert.equal(mock.getDynamicRules().length, 1);

  // 6. Invalid custom rule is rejected without wiping active rule
  const applyBad = await mock.sendMessage({
    type: 'UPDATE_CUSTOM_RULES',
    customRulesText: '/invalid-regex/',
  });
  assert.equal(applyBad.ok, false);
  assert.equal(mock.getDynamicRules().length, 1);

  // 7. Simulated Chrome DNR rejection preserves prior rules cleanly
  mock.setFailNextDnr(true);
  const applyDnrErr = await mock.sendMessage({
    type: 'UPDATE_CUSTOM_RULES',
    customRulesText: '||another.fixture.test^',
  });
  assert.equal(applyDnrErr.ok, false);
  assert.equal(mock.getDynamicRules()[0].condition.urlFilter, '||ads.fixture.test^');

  // 8. Apply second rule, then rollback
  const applySecond = await mock.sendMessage({
    type: 'UPDATE_CUSTOM_RULES',
    customRulesText: '||one.fixture.test^\n||two.fixture.test^',
  });
  assert.equal(applySecond.ok, true);
  const rb = await mock.sendMessage({ type: 'ROLLBACK_CUSTOM_RULES' });
  assert.equal(rb.ok, true);
  assert.equal(rb.restoredCount, 1);
  assert.equal(mock.getDynamicRules()[0].condition.urlFilter, '||ads.fixture.test^');

  // 9. Pause sets alarm & disables static rulesets; alarm expiry resumes automatically
  const paused = await mock.sendMessage({ type: 'PAUSE_PROTECTION', minutes: 15 });
  assert.equal(paused.ok, true);
  assert.equal(mock.getEnabledRulesets().length, 0);
  await Promise.all(mock.listeners.onAlarm.map((fn) => fn({ name: 'udaan_pause_expire' })));
  assert.equal(mock.getEnabledRulesets().length, 7);
  assert.ok(mock.getEnabledRulesets().includes('youtube_ads'));

  // 10. Download Guardian calls suggest() once and cancels double extension when enabled
  await mock.sendMessage({
    type: 'SET_SETTINGS_PATCH',
    patch: { downloadGuardian: { autoCancelDoubleExtension: true, notifyOnSuspicious: true } },
  });
  let suggestCount = 0;
  await new Promise((resolve) => {
    const fn = mock.listeners.onDeterminingFilename[0];
    fn(
      { id: 42, filename: 'invoice.pdf.exe', mime: 'application/x-msdownload', url: 'https://fixture.test/invoice.pdf.exe', danger: 'safe' },
      () => { suggestCount += 1; resolve(); }
    );
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(suggestCount, 1);
  assert.ok(mock.cancelledDownloads.includes(42));
  assert.ok(mock.notifications.length >= 1);

  // 11. Dev-mode onRuleMatchedDebug updates aggregate counter without storing URLs
  await Promise.all(
    mock.listeners.onRuleMatchedDebug.map((fn) =>
      fn({ rule: { rulesetId: 'easylist', ruleId: 1 }, request: { url: 'https://secret-url.test/never-store' } })
    )
  );
  await Promise.all(
    mock.listeners.onRuleMatchedDebug.map((fn) =>
      fn({ rule: { rulesetId: 'youtube_ads', ruleId: 3 }, request: { url: 'https://www.youtube.com/youtubei/v1/player/ad_break' } })
    )
  );
  await mock.sendMessage({ type: 'REPORT_YT_BLOCKED', count: 4 });
  await mock.sendMessage({ type: 'REPORT_YT_SKIP' });
  const finalState = await mock.sendMessage({ type: 'GET_STATE' });
  assert.equal(finalState.stats.byRuleset.easylist, 1);
  assert.equal(finalState.stats.byRuleset.youtube_ads, 1);
  assert.equal(finalState.stats.youtubeAdsBlocked, 5);
  assert.equal(finalState.stats.youtubeAdsSkipped, 1);
  assert.equal(JSON.stringify(mock.localStore).includes('secret-url.test'), false);
});

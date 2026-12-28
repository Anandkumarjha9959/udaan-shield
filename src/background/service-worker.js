// src/background/service-worker.js — UDAAN Shield 1.3 (Smart Experience Update)
// Event-driven MV3 service worker with:
// - Serialized idempotent script registration (fixes Duplicate script ID 'udaan-yt-main')
// - Real module health tracking & bounded retries
// - Safe v1/v2 -> v3 settings migration & healing
// - One-click Fix This Website & Restore This Website
// - Individual module reset-to-default
// - First-time skippable onboarding (fresh install only — never on update)
// Zero keep-alives, zero telemetry, zero setInterval.

import {
  ALARM_NAMES,
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  EXTENSION_VERSION,
  MESSAGE_TYPES,
  PROFILE_CONFIG,
  PROFILE_IDS,
  RULESET_IDS,
  SCHEMA_VERSION,
  SPONSORBLOCK_CATEGORIES,
} from '../shared/constants.js';
import { DEFAULT_YOUTUBE_STUDIO } from '../shared/youtube-studio-defaults.js';
import {
  isSafeCssSelector,
  isValidMessage,
  normalizeHostname,
  parseAndValidateCustomRules,
  validateBackupSettings,
} from '../shared/validators.js';
import {
  getDnrDiagnostics,
  syncDynamicRulesAtomic,
  syncStaticRulesets,
} from './dnr-manager.js';
import { registerDownloadGuardian } from './download-guardian.js';
import { syncScopedScripts } from './script-manager.js';
import { runDeclarativeFilterUpdate } from './filter-updater.js';
import { getHealth, recordHealth } from './health.js';
import { ensureLinkInspectorMenus, registerLinkInspectorListener } from './link-inspector.js';
import { applyWebRtcPolicy, cleanBrowsingData, getPermissionGuardianStatus, getWebRtcStatus } from './privacy-manager.js';
import { clearSecurityEvents, getSecurityEvents, recordSecurityEvent } from './security-log.js';
import { assessWebsiteRisk, cleanTrackingUrl } from '../shared/cyber-defence.js';
import {
  deleteAdaptiveRule,
  getAdaptiveState,
  promoteAdaptiveCandidate,
  recordAdaptiveFeedback,
  recordAdaptiveObservation,
  resetAdaptiveState,
  toggleAdaptiveSite,
  undoAdaptiveRule,
} from './adaptive-manager.js';

function healSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return structuredClone(DEFAULT_SETTINGS);
  }
  const ys = raw.youtubeStudio && typeof raw.youtubeStudio === 'object' ? raw.youtubeStudio : {};
  const dYs = DEFAULT_SETTINGS.youtubeStudio;
  const profile = Object.values(PROFILE_IDS).includes(raw.profile) ? raw.profile : PROFILE_IDS.BALANCED;
  const uiMode = raw.uiMode === 'advanced' ? 'advanced' : 'simple';
  const theme = ['dark', 'light', 'system'].includes(raw.theme) ? raw.theme : 'dark';

  // Safe v1/v2 -> v3 preset migration ('flat' -> 'normal', 'voice' -> 'clear_voice')
  let eqPreset = ys.audio?.eqPreset || 'normal';
  if (eqPreset === 'flat') eqPreset = 'normal';
  else if (eqPreset === 'voice') eqPreset = 'clear_voice';
  else if (eqPreset === 'cinema' || eqPreset === 'podcast' || eqPreset === 'treble_boost') eqPreset = 'clear_voice';

  return {
    ...structuredClone(DEFAULT_SETTINGS),
    ...raw,
    schemaVersion: SCHEMA_VERSION,
    uiMode,
    theme,
    profile,
    rulesets: { ...DEFAULT_SETTINGS.rulesets, ...(raw.rulesets || {}) },
    downloadGuardian: { ...DEFAULT_SETTINGS.downloadGuardian, ...(raw.downloadGuardian || {}) },
    cyberDefence: {
      ...structuredClone(DEFAULT_SETTINGS.cyberDefence),
      ...(raw.cyberDefence || {}),
      emergencyMode: {
        ...DEFAULT_SETTINGS.cyberDefence.emergencyMode,
        ...(raw.cyberDefence?.emergencyMode || {}),
      },
    },
    adaptiveShield: {
      ...structuredClone(DEFAULT_SETTINGS.adaptiveShield),
      ...(raw.adaptiveShield || {}),
    },
    undetectableMode: {
      enabled: typeof raw.undetectableMode?.enabled === 'boolean'
        ? raw.undetectableMode.enabled
        : DEFAULT_SETTINGS.undetectableMode.enabled,
      siteModes: raw.undetectableMode?.siteModes && typeof raw.undetectableMode.siteModes === 'object' && !Array.isArray(raw.undetectableMode.siteModes)
        ? Object.fromEntries(
            Object.entries(raw.undetectableMode.siteModes)
              .map(([h, v]) => [normalizeHostname(h), v])
              .filter(([h, v]) => Boolean(h) && typeof v === 'boolean')
          )
        : {},
    },
    sponsorBlock: {
      mode: ['disabled', 'manual', 'auto'].includes(raw.sponsorBlock?.mode) ? raw.sponsorBlock.mode : 'disabled',
      categories: Array.isArray(raw.sponsorBlock?.categories)
        ? raw.sponsorBlock.categories.filter((c) => SPONSORBLOCK_CATEGORIES.includes(c))
        : [...SPONSORBLOCK_CATEGORIES],
      consentAcknowledged: Boolean(raw.sponsorBlock?.consentAcknowledged),
    },
    filterUpdates: { ...DEFAULT_SETTINGS.filterUpdates, ...(raw.filterUpdates || {}) },
    youtubeStudio: {
      ...structuredClone(dYs),
      ...ys,
      latency: { ...dYs.latency, ...(ys.latency || {}) },
      playback: { ...dYs.playback, ...(ys.playback || {}) },
      video: { ...dYs.video, ...(ys.video || {}) },
      audio: { ...dYs.audio, ...(ys.audio || {}), eqPreset },
      layout: { ...dYs.layout, ...(ys.layout || {}) },
    },
    allowlist: Array.isArray(raw.allowlist) ? raw.allowlist : [],
    customCosmeticRules: Array.isArray(raw.customCosmeticRules) ? raw.customCosmeticRules : [],
    siteProfiles: raw.siteProfiles && typeof raw.siteProfiles === 'object' ? raw.siteProfiles : {},
    siteRelaxed: raw.siteRelaxed && typeof raw.siteRelaxed === 'object' ? raw.siteRelaxed : {},
  };
}

async function getSettings() {
  try {
    const data = await chrome.storage.local.get('settings');
    return healSettings(data.settings);
  } catch (err) {
    await recordHealth('storage', 'error', err?.message || 'Storage read failed');
    return structuredClone(DEFAULT_SETTINGS);
  }
}

async function saveSettings(next) {
  await chrome.storage.local.set({ settings: next });
}

async function getStats() {
  const data = await chrome.storage.local.get('stats');
  const devSupported = Boolean(chrome.declarativeNetRequest.onRuleMatchedDebug);
  const raw = data.stats && typeof data.stats === 'object' ? data.stats : structuredClone(DEFAULT_STATS);
  return {
    ...structuredClone(DEFAULT_STATS),
    ...raw,
    devModeSupported: devSupported,
    byRuleset: { ...DEFAULT_STATS.byRuleset, ...(raw.byRuleset || {}) },
  };
}

async function updateIconTitle(settings) {
  const paused = settings.pausedUntil > Date.now();
  const label = PROFILE_CONFIG[settings.profile]?.label || 'Recommended';
  const title = !settings.enabled ? 'UDAAN Shield (Off)' : paused ? 'UDAAN Shield (Paused)' : `UDAAN Shield (${label})`;
  try {
    await chrome.action.setTitle({ title });
  } catch {
    // non-fatal
  }
}

async function applyAllProtectionState(settings, explicitCustomRules = null) {
  try {
    await syncStaticRulesets(settings);
    await syncDynamicRulesAtomic(settings, explicitCustomRules);
    await recordHealth('dnr', 'ok', settings.enabled ? 'Rules synchronized' : 'Protection turned off');
  } catch (err) {
    await recordHealth('dnr', 'error', err?.message || 'DNR sync failed');
    throw err;
  }

  const scriptRes = await syncScopedScripts(settings);
  if (scriptRes.ok) {
    await recordHealth('scripts', 'ok', `${scriptRes.registeredIds.length} scoped script(s) ready`);
  } else {
    await recordHealth('scripts', 'error', scriptRes.error || 'Script registration failed');
  }

  await updateIconTitle(settings);
}

async function ensureFilterUpdateAlarm(settings) {
  try {
    if (settings.filterUpdates?.autoUpdate) {
      const days = Math.max(1, Math.min(30, Number(settings.filterUpdates.intervalDays) || 7));
      const existing = await chrome.alarms.get(ALARM_NAMES.FILTER_UPDATE);
      if (!existing) await chrome.alarms.create(ALARM_NAMES.FILTER_UPDATE, { periodInMinutes: days * 24 * 60 });
    } else {
      await chrome.alarms.clear(ALARM_NAMES.FILTER_UPDATE);
    }
  } catch {
    // non-fatal
  }
}

function applyProfileToSettings(settings, profileId) {
  const cfg = PROFILE_CONFIG[profileId];
  if (!cfg) return settings;
  settings.profile = cfg.id;
  settings.rulesets = { ...cfg.rulesets };
  settings.extendedCosmeticEnabled = cfg.extendedCosmetic;
  settings.popupGuardEnabled = cfg.popupGuard;
  settings.youtubeEnabled = cfg.youtubeProtection;
  return settings;
}

// --- Lifecycle Listeners ---

chrome.runtime.onInstalled.addListener(async (details) => {
  const settings = await getSettings();
  if (details?.reason === 'update') {
    // Never force existing users through onboarding after an update!
    settings.onboardingCompleted = true;
  }
  await saveSettings(settings);

  const data = await chrome.storage.local.get(['stats', 'lastGoodCustomRulesText']);
  if (!data.stats) await chrome.storage.local.set({ stats: structuredClone(DEFAULT_STATS) });
  if (typeof data.lastGoodCustomRulesText !== 'string') {
    await chrome.storage.local.set({ lastGoodCustomRulesText: settings.customRulesText || '' });
  }

  await ensureFilterUpdateAlarm(settings);
  await ensureLinkInspectorMenus();
  if (settings.cyberDefence?.webrtcPolicy === 'disable_non_proxied_udp') {
    await applyWebRtcPolicy('disable_non_proxied_udp');
  }
  try {
    await applyAllProtectionState(settings);
  } catch (err) {
    console.error('[UDAAN] Install/update sync error:', err);
  }

  // Open skippable onboarding ONLY on fresh install
  if (details?.reason === 'install' && !settings.onboardingCompleted) {
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL('pages/onboarding.html') });
    } catch {
      // non-fatal
    }
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  if (settings.pausedUntil && settings.pausedUntil <= Date.now()) {
    settings.pausedUntil = 0;
    await saveSettings(settings);
  }
  await ensureFilterUpdateAlarm(settings);
  try {
    await applyAllProtectionState(settings);
  } catch (err) {
    console.error('[UDAAN] Startup sync error:', err);
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAMES.PAUSE_EXPIRE) {
    const settings = await getSettings();
    settings.pausedUntil = 0;
    await saveSettings(settings);
    await applyAllProtectionState(settings);
    return;
  }
  if (alarm.name === ALARM_NAMES.FILTER_UPDATE) {
    const settings = await getSettings();
    if (!settings.filterUpdates?.autoUpdate) return;
    const result = await runDeclarativeFilterUpdate();
    settings.filterUpdates.lastStatus = result.status;
    if (result.ok) {
      settings.filterUpdates.lastUpdated = result.updatedAt;
      await recordHealth('filters', 'ok', result.status);
    } else {
      await recordHealth('filters', 'warning', result.status);
    }
    await saveSettings(settings);
  }
});

if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(async (info) => {
    try {
      const rulesetId = info?.rule?.rulesetId;
      const bucket = Object.values(RULESET_IDS).includes(rulesetId) ? rulesetId : 'custom';
      const data = await chrome.storage.local.get('stats');
      const stats = data.stats && typeof data.stats === 'object' ? data.stats : structuredClone(DEFAULT_STATS);
      stats.devModeSupported = true;
      stats.totalMatched = (stats.totalMatched || 0) + 1;
      stats.byRuleset = { ...DEFAULT_STATS.byRuleset, ...(stats.byRuleset || {}) };
      stats.byRuleset[bucket] = (stats.byRuleset[bucket] || 0) + 1;
      if (bucket === RULESET_IDS.YOUTUBE_ADS) {
        stats.youtubeAdsBlocked = (stats.youtubeAdsBlocked || 0) + 1;
      }
      stats.lastUpdated = new Date().toISOString();
      await chrome.storage.local.set({ stats });
    } catch {
      // non-fatal
    }
  });
}

registerDownloadGuardian(getSettings);
registerLinkInspectorListener();

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !isValidMessage(msg)) {
    sendResponse({ ok: false, error: 'Invalid sender or message.' });
    return false;
  }

  (async () => {
    try {
      switch (msg.type) {
        case MESSAGE_TYPES.GET_STATE: {
          const [settings, stats, dl, health] = await Promise.all([
            getSettings(),
            getStats(),
            chrome.storage.local.get(['downloadLog', 'lastGoodCustomRulesText']),
            getHealth(),
          ]);
          return {
            ok: true,
            version: EXTENSION_VERSION,
            settings,
            stats,
            health,
            downloadLog: Array.isArray(dl.downloadLog) ? dl.downloadLog : [],
            lastGoodCustomRulesText: dl.lastGoodCustomRulesText || '',
          };
        }

        case MESSAGE_TYPES.GET_HEALTH: {
          return { ok: true, health: await getHealth() };
        }

        case MESSAGE_TYPES.ADAPTIVE_GET_STATE: {
          const adaptive = await getAdaptiveState();
          return { ok: true, adaptive };
        }

        case MESSAGE_TYPES.ADAPTIVE_OBSERVE: {
          const settings = await getSettings();
          if (!settings.enabled || settings.adaptiveShield?.enabled === false || settings.adaptiveShield?.pausedUntil > Date.now()) {
            return { ok: true, action: 'disabled' };
          }
          return recordAdaptiveObservation(msg.payload || {}, {
            autoApplyHigh: settings.adaptiveShield?.autoApplyHighConfidence !== false,
          });
        }

        case MESSAGE_TYPES.ADAPTIVE_FEEDBACK: {
          return recordAdaptiveFeedback(msg.payload || {});
        }

        case MESSAGE_TYPES.ADAPTIVE_UNDO: {
          return undoAdaptiveRule();
        }

        case MESSAGE_TYPES.ADAPTIVE_DELETE_RULE: {
          return deleteAdaptiveRule(msg.ruleId);
        }

        case MESSAGE_TYPES.ADAPTIVE_PROMOTE_CANDIDATE: {
          return promoteAdaptiveCandidate(msg.candidateId);
        }

        case MESSAGE_TYPES.ADAPTIVE_TOGGLE_SITE: {
          return toggleAdaptiveSite(msg.hostname, msg.enabled === true);
        }

        case MESSAGE_TYPES.ADAPTIVE_RESET: {
          return resetAdaptiveState();
        }

        case MESSAGE_TYPES.SET_UNDETECTABLE_SITE: {
          const host = normalizeHostname(msg.hostname);
          if (!host) return { ok: false, error: 'Invalid hostname.' };
          const settings = await getSettings();
          if (msg.mode === null || msg.mode === 'default' || msg.mode === undefined) {
            delete settings.undetectableMode.siteModes[host];
          } else if (typeof msg.mode === 'boolean') {
            settings.undetectableMode.siteModes[host] = msg.mode;
          } else {
            return { ok: false, error: 'Invalid mode. Expected true, false, or default.' };
          }
          await saveSettings(settings);
          await syncScopedScripts(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.APPLY_STEALTH_COSMETIC_CSS: {
          const tabId = sender?.tab?.id;
          if (!Number.isInteger(tabId) || tabId < 0 || !chrome.scripting?.insertCSS) {
            return { ok: false, error: 'Stealth CSS injection unavailable.' };
          }
          const frameIds = Number.isInteger(sender?.frameId) ? [sender.frameId] : [0];
          const allowedFiles = new Set([
            'rulesets/cosmetic/generic-core.css',
            'rulesets/cosmetic/generic-extended.css',
          ]);
          const files = Array.isArray(msg.files) ? msg.files.filter((f) => allowedFiles.has(f)) : [];
          const css = typeof msg.css === 'string' && msg.css.length <= 200000 ? msg.css : '';
          for (const f of files) {
            await chrome.scripting.insertCSS({ target: { tabId, frameIds }, files: [f], origin: 'AUTHOR' });
          }
          if (css.trim().length > 0) {
            await chrome.scripting.insertCSS({ target: { tabId, frameIds }, css, origin: 'AUTHOR' });
          }
          return { ok: true, injectedFiles: files.length, injectedCss: css.trim().length > 0 };
        }

        case MESSAGE_TYPES.CHECK_LINK_SAFETY: {
          const url = typeof msg.url === 'string' ? msg.url : '';
          const risk = assessWebsiteRisk({ url });
          const cleaned = cleanTrackingUrl(url);
          return { ok: true, risk, cleaned };
        }

        case MESSAGE_TYPES.CLEAN_LINK: {
          return cleanTrackingUrl(msg.url);
        }

        case MESSAGE_TYPES.GET_PERMISSION_STATUS: {
          const [perms, webrtc] = await Promise.all([
            getPermissionGuardianStatus(msg.url || 'https://example.com/'),
            getWebRtcStatus(),
          ]);
          return { ok: true, ...perms, webrtc };
        }

        case MESSAGE_TYPES.SET_WEBRTC_POLICY: {
          const res = await applyWebRtcPolicy(msg.policy);
          if (res.ok) {
            const settings = await getSettings();
            settings.cyberDefence.webrtcPolicy = res.policy;
            await saveSettings(settings);
            return { ...res, settings };
          }
          return res;
        }

        case MESSAGE_TYPES.CLEAN_BROWSING_DATA: {
          const res = await cleanBrowsingData({
            categories: msg.categories || {},
            range: msg.range || 'hour',
            confirmed: msg.confirmed === true,
          });
          if (res.ok) {
            await recordSecurityEvent({
              category: 'privacy_cleaner',
              severity: 'info',
              title: 'Browsing data cleaned',
              detail: `Cleaned: ${res.removed.join(', ')} (${res.range}). Passwords and bookmarks preserved.`,
            });
          }
          return res;
        }

        case MESSAGE_TYPES.ACTIVATE_EMERGENCY_MODE: {
          const settings = await getSettings();
          if (!settings.cyberDefence.emergencyMode.active) {
            settings.cyberDefence.emergencyMode.previousSnapshot = {
              profile: settings.profile,
              rulesets: { ...settings.rulesets },
              popupGuardEnabled: settings.popupGuardEnabled,
              extendedCosmeticEnabled: settings.extendedCosmeticEnabled,
              downloadGuardian: { ...settings.downloadGuardian },
              scamShieldEnabled: settings.cyberDefence.scamShieldEnabled,
              redirectShieldEnabled: settings.cyberDefence.redirectShieldEnabled,
              fakeDownloadDetectorEnabled: settings.cyberDefence.fakeDownloadDetectorEnabled,
            };
          }
          settings.cyberDefence.emergencyMode.active = true;
          settings.cyberDefence.emergencyMode.activatedAt = new Date().toISOString();
          settings.rulesets.threats = true;
          settings.rulesets.annoyances_popups = true;
          settings.rulesets.hagezi_pro = true;
          settings.popupGuardEnabled = true;
          settings.cyberDefence.scamShieldEnabled = true;
          settings.cyberDefence.redirectShieldEnabled = true;
          settings.cyberDefence.fakeDownloadDetectorEnabled = true;
          settings.downloadGuardian.interruptHighConfidence = true;
          settings.downloadGuardian.autoCancelDoubleExtension = true;
          settings.downloadGuardian.autoCancelBrowserDangerous = true;
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          await recordSecurityEvent({
            category: 'emergency_mode',
            severity: 'warn',
            title: 'Emergency Protection Mode enabled',
            detail: 'Strict threat blocking, pop-up blocking, and high-confidence download interruption activated.',
          });
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.RESTORE_EMERGENCY_MODE: {
          const settings = await getSettings();
          const snap = settings.cyberDefence.emergencyMode.previousSnapshot;
          if (snap) {
            settings.profile = snap.profile || settings.profile;
            settings.rulesets = { ...settings.rulesets, ...(snap.rulesets || {}) };
            settings.popupGuardEnabled = Boolean(snap.popupGuardEnabled);
            settings.extendedCosmeticEnabled = Boolean(snap.extendedCosmeticEnabled);
            settings.downloadGuardian = { ...settings.downloadGuardian, ...(snap.downloadGuardian || {}) };
            settings.cyberDefence.scamShieldEnabled = snap.scamShieldEnabled !== false;
            settings.cyberDefence.redirectShieldEnabled = snap.redirectShieldEnabled !== false;
            settings.cyberDefence.fakeDownloadDetectorEnabled = snap.fakeDownloadDetectorEnabled !== false;
          }
          settings.cyberDefence.emergencyMode.active = false;
          settings.cyberDefence.emergencyMode.activatedAt = null;
          settings.cyberDefence.emergencyMode.previousSnapshot = null;
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          await recordSecurityEvent({
            category: 'emergency_mode',
            severity: 'info',
            title: 'Emergency Protection Mode restored',
            detail: 'Returned to your previous protection configuration.',
          });
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.GET_SECURITY_EVENTS: {
          return { ok: true, events: await getSecurityEvents() };
        }

        case MESSAGE_TYPES.CLEAR_SECURITY_EVENTS: {
          await clearSecurityEvents();
          return { ok: true };
        }

        case MESSAGE_TYPES.RECORD_SECURITY_EVENT: {
          await recordSecurityEvent(msg.event || {});
          return { ok: true };
        }

        case MESSAGE_TYPES.RUN_SECURITY_CHECKUP: {
          const [settings, health, webrtc] = await Promise.all([
            getSettings(),
            getHealth(),
            getWebRtcStatus(),
          ]);
          const checks = [
            { id: 'global', label: 'Core protection active', ok: Boolean(settings.enabled && !(settings.pausedUntil > Date.now())) },
            { id: 'threats', label: 'Scam & phishing shield active', ok: Boolean(settings.rulesets?.threats && settings.cyberDefence?.scamShieldEnabled !== false) },
            { id: 'downloads', label: 'Download Guardian Pro active', ok: Boolean(settings.downloadGuardian?.enabled) },
            { id: 'privacy', label: 'Tracking link protection active', ok: Boolean(settings.rulesets?.tracking_params) },
            { id: 'scripts', label: 'Content scripts registered cleanly', ok: health?.scripts?.status !== 'error' },
            { id: 'webrtc', label: `WebRTC privacy (${webrtc.value === 'disable_non_proxied_udp' ? 'Reduced IP exposure' : 'Default — calls preserved'})`, ok: true },
          ];
          return { ok: true, checks, emergencyActive: Boolean(settings.cyberDefence?.emergencyMode?.active) };
        }

        case MESSAGE_TYPES.COMPLETE_ONBOARDING: {
          const settings = await getSettings();
          settings.onboardingCompleted = true;
          if (msg.profile && Object.values(PROFILE_IDS).includes(msg.profile)) {
            applyProfileToSettings(settings, msg.profile);
          }
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.SET_ENABLED: {
          if (typeof msg.enabled !== 'boolean') return { ok: false, error: 'enabled must be boolean.' };
          const settings = await getSettings();
          settings.enabled = msg.enabled;
          if (msg.enabled) settings.pausedUntil = 0;
          await chrome.alarms.clear(ALARM_NAMES.PAUSE_EXPIRE);
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.SET_PROFILE: {
          if (!Object.values(PROFILE_IDS).includes(msg.profile)) {
            return { ok: false, error: 'Invalid protection profile.' };
          }
          const settings = applyProfileToSettings(await getSettings(), msg.profile);
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.FIX_THIS_WEBSITE: {
          // One-click safe relaxation: disables cosmetic, extended selectors, and pop-up tweaks
          // for this host while KEEPING malware/phishing & core protection active!
          const host = normalizeHostname(msg.hostname);
          if (!host) return { ok: false, error: 'Invalid hostname.' };
          const settings = await getSettings();
          settings.siteRelaxed[host] = { cosmetic: true, extendedCosmetic: true, popups: true, youtube: true, undetectable: true };
          await saveSettings(settings);
          return { ok: true, settings, fixed: true };
        }

        case MESSAGE_TYPES.RESTORE_THIS_WEBSITE: {
          const host = normalizeHostname(msg.hostname);
          if (!host) return { ok: false, error: 'Invalid hostname.' };
          const settings = await getSettings();
          delete settings.siteRelaxed[host];
          settings.allowlist = settings.allowlist.filter((h) => h !== host);
          await syncDynamicRulesAtomic(settings);
          await syncScopedScripts(settings);
          await saveSettings(settings);
          return { ok: true, settings, restored: true };
        }

        case MESSAGE_TYPES.SET_SITE_PROFILE: {
          const host = normalizeHostname(msg.hostname);
          if (!host) return { ok: false, error: 'Invalid hostname.' };
          const settings = await getSettings();
          if (!msg.profile || msg.profile === 'default') delete settings.siteProfiles[host];
          else if (Object.values(PROFILE_IDS).includes(msg.profile)) settings.siteProfiles[host] = msg.profile;
          else return { ok: false, error: 'Invalid profile.' };
          await saveSettings(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.SET_SITE_RELAXED: {
          const host = normalizeHostname(msg.hostname);
          if (!host || !msg.relaxed || typeof msg.relaxed !== 'object') {
            return { ok: false, error: 'Invalid site relaxation request.' };
          }
          const settings = await getSettings();
          const cur = settings.siteRelaxed[host] || {};
          for (const key of ['cosmetic', 'extendedCosmetic', 'popups', 'youtube', 'undetectable']) {
            if (typeof msg.relaxed[key] === 'boolean') cur[key] = msg.relaxed[key];
          }
          if (Object.values(cur).some(Boolean)) settings.siteRelaxed[host] = cur;
          else delete settings.siteRelaxed[host];
          await saveSettings(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.RESET_MODULE: {
          const settings = await getSettings();
          if (msg.module === 'youtube') {
            settings.youtubeStudio = structuredClone(DEFAULT_YOUTUBE_STUDIO);
            settings.youtubeEnabled = true;
            settings.sponsorBlock = { mode: 'disabled', categories: [...SPONSORBLOCK_CATEGORIES], consentAcknowledged: false };
          } else if (msg.module === 'protection') {
            applyProfileToSettings(settings, PROFILE_IDS.BALANCED);
            settings.cosmeticEnabled = true;
            settings.genericCosmeticEnabled = true;
          } else if (msg.module === 'downloads') {
            settings.downloadGuardian = structuredClone(DEFAULT_SETTINGS.downloadGuardian);
          } else {
            return { ok: false, error: 'Unknown module.' };
          }
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.SET_RULESET_ENABLED: {
          if (!Object.values(RULESET_IDS).includes(msg.rulesetId) || typeof msg.enabled !== 'boolean') {
            return { ok: false, error: 'Invalid rulesetId or enabled flag.' };
          }
          const settings = await getSettings();
          settings.rulesets[msg.rulesetId] = msg.enabled;
          await saveSettings(settings);
          await syncStaticRulesets(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.SET_SETTINGS_PATCH: {
          const p = msg.patch;
          if (!p || typeof p !== 'object') return { ok: false, error: 'Invalid patch.' };
          const settings = await getSettings();
          if (p.uiMode === 'simple' || p.uiMode === 'advanced') settings.uiMode = p.uiMode;
          if (['dark', 'light', 'system'].includes(p.theme)) settings.theme = p.theme;
          if (typeof p.cosmeticEnabled === 'boolean') settings.cosmeticEnabled = p.cosmeticEnabled;
          if (typeof p.genericCosmeticEnabled === 'boolean') settings.genericCosmeticEnabled = p.genericCosmeticEnabled;
          if (typeof p.extendedCosmeticEnabled === 'boolean') settings.extendedCosmeticEnabled = p.extendedCosmeticEnabled;
          if (typeof p.popupGuardEnabled === 'boolean') settings.popupGuardEnabled = p.popupGuardEnabled;
          if (typeof p.youtubeEnabled === 'boolean') settings.youtubeEnabled = p.youtubeEnabled;
          if (typeof p.showBadgeCount === 'boolean') settings.showBadgeCount = p.showBadgeCount;

          if (p.sponsorBlock && typeof p.sponsorBlock === 'object') {
            if (['disabled', 'manual', 'auto'].includes(p.sponsorBlock.mode)) settings.sponsorBlock.mode = p.sponsorBlock.mode;
            if (typeof p.sponsorBlock.consentAcknowledged === 'boolean') settings.sponsorBlock.consentAcknowledged = p.sponsorBlock.consentAcknowledged;
            if (Array.isArray(p.sponsorBlock.categories)) {
              settings.sponsorBlock.categories = p.sponsorBlock.categories.filter((c) => SPONSORBLOCK_CATEGORIES.includes(c));
            }
          }
          if (p.filterUpdates && typeof p.filterUpdates === 'object') {
            if (typeof p.filterUpdates.autoUpdate === 'boolean') settings.filterUpdates.autoUpdate = p.filterUpdates.autoUpdate;
          }
          if (p.downloadGuardian && typeof p.downloadGuardian === 'object') {
            for (const k of ['enabled', 'notifyOnSuspicious', 'autoCancelDoubleExtension', 'autoCancelBrowserDangerous', 'burstDetection', 'respectTrustedSites', 'interruptHighConfidence']) {
              if (typeof p.downloadGuardian[k] === 'boolean') settings.downloadGuardian[k] = p.downloadGuardian[k];
            }
          }
          if (p.cyberDefence && typeof p.cyberDefence === 'object') {
            for (const k of ['scamShieldEnabled', 'redirectShieldEnabled', 'fakeDownloadDetectorEnabled', 'linkInspectorEnabled']) {
              if (typeof p.cyberDefence[k] === 'boolean') settings.cyberDefence[k] = p.cyberDefence[k];
            }
          }
          if (p.adaptiveShield && typeof p.adaptiveShield === 'object') {
            if (typeof p.adaptiveShield.enabled === 'boolean') settings.adaptiveShield.enabled = p.adaptiveShield.enabled;
            if (typeof p.adaptiveShield.autoApplyHighConfidence === 'boolean') settings.adaptiveShield.autoApplyHighConfidence = p.adaptiveShield.autoApplyHighConfidence;
            if (Number.isFinite(Number(p.adaptiveShield.pausedUntil))) settings.adaptiveShield.pausedUntil = Math.max(0, Number(p.adaptiveShield.pausedUntil));
          }
          if (p.undetectableMode && typeof p.undetectableMode === 'object' && !Array.isArray(p.undetectableMode)) {
            if (typeof p.undetectableMode.enabled === 'boolean') {
              settings.undetectableMode.enabled = p.undetectableMode.enabled;
            }
            if (p.undetectableMode.siteModes && typeof p.undetectableMode.siteModes === 'object' && !Array.isArray(p.undetectableMode.siteModes)) {
              const clean = {};
              for (const [rawHost, val] of Object.entries(p.undetectableMode.siteModes).slice(0, 500)) {
                const h = normalizeHostname(rawHost);
                if (h && typeof val === 'boolean') clean[h] = val;
              }
              settings.undetectableMode.siteModes = clean;
            }
          }
          if (p.youtubeStudio && typeof p.youtubeStudio === 'object') {
            const ys = p.youtubeStudio;
            if (typeof ys.panelVisible === 'boolean') settings.youtubeStudio.panelVisible = ys.panelVisible;
            if (ys.latency && typeof ys.latency === 'object') {
              const l = ys.latency;
              const sl = settings.youtubeStudio.latency;
              if (typeof l.enabled === 'boolean') sl.enabled = l.enabled;
              if (['gentle', 'balanced', 'ultra_low'].includes(l.mode)) sl.mode = l.mode;
              if (Number.isFinite(Number(l.targetLatencySec))) sl.targetLatencySec = Math.max(0.5, Math.min(30, Number(l.targetLatencySec)));
              if (Number.isFinite(Number(l.maxCatchUpRate))) sl.maxCatchUpRate = Math.max(1.02, Math.min(16, Number(l.maxCatchUpRate)));
              if (Number.isFinite(Number(l.catchUpRate))) sl.catchUpRate = Math.max(1.05, Math.min(16, Number(l.catchUpRate)));
              if (Number.isFinite(Number(l.bufferHealthThresholdSec))) sl.bufferHealthThresholdSec = Math.max(0, Math.min(30, Number(l.bufferHealthThresholdSec)));
              if (Number.isFinite(Number(l.maxDelaySec))) sl.maxDelaySec = Math.max(0.5, Math.min(60, Number(l.maxDelaySec)));
              if (Number.isFinite(Number(l.toleranceSec))) sl.toleranceSec = Math.max(0.25, Math.min(10, Number(l.toleranceSec)));
              if (Number.isFinite(Number(l.cooldownMs))) sl.cooldownMs = Math.max(0, Math.min(15000, Number(l.cooldownMs)));
              for (const k of ['allowHardSeek', 'aggressiveMode', 'autoAdjustBufferThreshold', 'seekToLiveHead', 'displayPlaybackRate', 'displayLiveLatency', 'displayBufferHealth', 'displayEta', 'displayElapsedTime', 'overlayVisible']) {
                if (typeof l[k] === 'boolean') sl[k] = l[k];
              }
            }
            if (ys.playback && typeof ys.playback === 'object') {
              if (Number.isFinite(Number(ys.playback.preferredSpeed))) settings.youtubeStudio.playback.preferredSpeed = Math.max(0.1, Math.min(16, Number(ys.playback.preferredSpeed)));
              if (Number.isFinite(Number(ys.playback.speedStep))) settings.youtubeStudio.playback.speedStep = Math.max(0.05, Math.min(1, Number(ys.playback.speedStep)));
              if (typeof ys.playback.preferredQuality === 'string') settings.youtubeStudio.playback.preferredQuality = ys.playback.preferredQuality;
              for (const k of ['autoResume', 'autoPauseOnTabSwitch', 'autoCinema', 'shortcutsEnabled']) {
                if (typeof ys.playback[k] === 'boolean') settings.youtubeStudio.playback[k] = ys.playback[k];
              }
            }
            if (ys.video && typeof ys.video === 'object') {
              for (const k of ['brightness', 'contrast', 'saturation']) {
                if (Number.isFinite(Number(ys.video[k]))) settings.youtubeStudio.video[k] = Math.max(50, Math.min(200, Number(ys.video[k])));
              }
            }
            if (ys.audio && typeof ys.audio === 'object') {
              if (Number.isFinite(Number(ys.audio.volumeBoostPct))) settings.youtubeStudio.audio.volumeBoostPct = Math.max(100, Math.min(250, Number(ys.audio.volumeBoostPct)));
              if (typeof ys.audio.volumeNormalize === 'boolean') settings.youtubeStudio.audio.volumeNormalize = ys.audio.volumeNormalize;
              if (typeof ys.audio.eqPreset === 'string') settings.youtubeStudio.audio.eqPreset = ys.audio.eqPreset;
              if (Array.isArray(ys.audio.eqGains) && ys.audio.eqGains.length === 5) {
                settings.youtubeStudio.audio.eqGains = ys.audio.eqGains.map((g) => Math.max(-12, Math.min(12, Number(g) || 0)));
              }
            }
            if (ys.layout && typeof ys.layout === 'object') {
              for (const k of ['hideShorts', 'hideRecommended', 'hideComments', 'hideEndScreens', 'distractionFree']) {
                if (typeof ys.layout[k] === 'boolean') settings.youtubeStudio.layout[k] = ys.layout[k];
              }
            }
          }
          await saveSettings(settings);
          await ensureFilterUpdateAlarm(settings);
          await Promise.all([syncStaticRulesets(settings), syncScopedScripts(settings)]);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.PAUSE_PROTECTION: {
          const minutes = Number(msg.minutes);
          if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
            return { ok: false, error: 'Pause duration must be 1–1440 minutes.' };
          }
          const settings = await getSettings();
          settings.pausedUntil = Date.now() + minutes * 60 * 1000;
          await chrome.alarms.create(ALARM_NAMES.PAUSE_EXPIRE, { when: settings.pausedUntil });
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.RESUME_PROTECTION: {
          const settings = await getSettings();
          settings.pausedUntil = 0;
          await chrome.alarms.clear(ALARM_NAMES.PAUSE_EXPIRE);
          await saveSettings(settings);
          await applyAllProtectionState(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.TOGGLE_SITE_ALLOWLIST:
        case MESSAGE_TYPES.ALLOW_SITE_TEMPORARY: {
          const host = normalizeHostname(msg.hostname);
          if (!host) return { ok: false, error: 'Invalid hostname.' };
          const settings = await getSettings();
          const idx = settings.allowlist.indexOf(host);
          if (msg.type === MESSAGE_TYPES.ALLOW_SITE_TEMPORARY) {
            if (idx === -1) settings.allowlist.push(host);
          } else {
            if (msg.allow === true && idx === -1) settings.allowlist.push(host);
            else if (msg.allow === false && idx !== -1) settings.allowlist.splice(idx, 1);
            else if (idx === -1) settings.allowlist.push(host);
            else settings.allowlist.splice(idx, 1);
          }
          settings.allowlist.sort();
          await syncDynamicRulesAtomic(settings);
          await syncScopedScripts(settings);
          await saveSettings(settings);
          return { ok: true, settings, allowlisted: settings.allowlist.includes(host) };
        }

        case MESSAGE_TYPES.UPDATE_CUSTOM_RULES: {
          const text = typeof msg.customRulesText === 'string' ? msg.customRulesText : '';
          const parsed = parseAndValidateCustomRules(text);
          if (!parsed.ok) return { ok: false, errors: parsed.errors, error: parsed.errors.join('\n') };
          const settings = await getSettings();
          const prevText = settings.customRulesText || '';
          const nextSettings = { ...settings, customRulesText: text };
          await syncDynamicRulesAtomic(nextSettings, parsed.rules);
          await chrome.storage.local.set({ lastGoodCustomRulesText: prevText });
          await saveSettings(nextSettings);
          return { ok: true, settings: nextSettings, appliedCount: parsed.rules.length };
        }

        case MESSAGE_TYPES.ROLLBACK_CUSTOM_RULES: {
          const data = await chrome.storage.local.get('lastGoodCustomRulesText');
          const rollbackText = typeof data.lastGoodCustomRulesText === 'string' ? data.lastGoodCustomRulesText : '';
          const parsed = parseAndValidateCustomRules(rollbackText);
          if (!parsed.ok) return { ok: false, error: 'Saved rollback snapshot failed validation.' };
          const settings = await getSettings();
          settings.customRulesText = rollbackText;
          await syncDynamicRulesAtomic(settings, parsed.rules);
          await saveSettings(settings);
          return { ok: true, settings, restoredCount: parsed.rules.length };
        }

        case MESSAGE_TYPES.ADD_CUSTOM_COSMETIC: {
          const host = normalizeHostname(msg.hostname);
          const selector = typeof msg.selector === 'string' ? msg.selector.trim() : '';
          if (!host || !isSafeCssSelector(selector)) return { ok: false, error: 'Invalid host or CSS selector.' };
          const settings = await getSettings();
          if (!settings.customCosmeticRules.some((r) => r.host === host && r.selector === selector)) {
            settings.customCosmeticRules.push({ host, selector });
          }
          await saveSettings(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.REMOVE_CUSTOM_COSMETIC: {
          const host = normalizeHostname(msg.hostname);
          const selector = typeof msg.selector === 'string' ? msg.selector.trim() : '';
          const settings = await getSettings();
          settings.customCosmeticRules = settings.customCosmeticRules.filter(
            (r) => !(r.host === host && r.selector === selector)
          );
          await saveSettings(settings);
          return { ok: true, settings };
        }

        case MESSAGE_TYPES.START_ELEMENT_PICKER: {
          const tabId = Number(msg.tabId);
          if (!Number.isInteger(tabId) || tabId < 0) return { ok: false, error: 'Invalid active tab.' };
          await chrome.scripting.executeScript({ target: { tabId }, files: ['content/element-picker.js'] });
          return { ok: true };
        }

        case MESSAGE_TYPES.RUN_FILTER_UPDATE: {
          const settings = await getSettings();
          const result = await runDeclarativeFilterUpdate();
          settings.filterUpdates.lastStatus = result.status;
          if (result.ok) {
            settings.filterUpdates.lastUpdated = result.updatedAt;
            await recordHealth('filters', 'ok', result.status);
          } else {
            await recordHealth('filters', 'warning', result.status);
          }
          await saveSettings(settings);
          return { ...result, settings };
        }

        case MESSAGE_TYPES.REPORT_YT_BLOCKED: {
          const inc = Math.max(1, Math.min(50, Math.floor(Number(msg.count) || 1)));
          const data = await chrome.storage.local.get('stats');
          const stats = data.stats && typeof data.stats === 'object' ? data.stats : structuredClone(DEFAULT_STATS);
          stats.youtubeAdsBlocked = (stats.youtubeAdsBlocked || 0) + inc;
          stats.lastUpdated = new Date().toISOString();
          await chrome.storage.local.set({ stats });
          return { ok: true, youtubeAdsBlocked: stats.youtubeAdsBlocked };
        }

        case MESSAGE_TYPES.REPORT_YT_SKIP: {
          const data = await chrome.storage.local.get('stats');
          const stats = data.stats && typeof data.stats === 'object' ? data.stats : structuredClone(DEFAULT_STATS);
          stats.youtubeAdsSkipped = (stats.youtubeAdsSkipped || 0) + 1;
          stats.lastUpdated = new Date().toISOString();
          await chrome.storage.local.set({ stats });
          return { ok: true, youtubeAdsSkipped: stats.youtubeAdsSkipped };
        }

        case MESSAGE_TYPES.GET_DIAGNOSTICS: {
          const [dnr, bytesInUse, health, buildManifestRes] = await Promise.all([
            getDnrDiagnostics(),
            chrome.storage.local.getBytesInUse(null),
            getHealth(),
            fetch(chrome.runtime.getURL('rulesets/build-manifest.json')).then((r) => r.json()).catch(() => null),
          ]);
          return { ok: true, version: EXTENSION_VERSION, schemaVersion: SCHEMA_VERSION, storageBytesInUse: bytesInUse, health, dnr, buildManifest: buildManifestRes };
        }

        case MESSAGE_TYPES.CLEAR_DOWNLOAD_LOG: {
          await chrome.storage.local.set({ downloadLog: [] });
          return { ok: true };
        }

        case MESSAGE_TYPES.RESET_STATS: {
          await chrome.storage.local.set({ stats: structuredClone(DEFAULT_STATS) });
          return { ok: true, stats: await getStats() };
        }

        case MESSAGE_TYPES.EXPORT_BACKUP: {
          const settings = await getSettings();
          return { ok: true, backup: { app: 'UDAAN Shield', exportedAt: new Date().toISOString(), version: EXTENSION_VERSION, schemaVersion: SCHEMA_VERSION, settings } };
        }

        case MESSAGE_TYPES.IMPORT_BACKUP: {
          const validated = validateBackupSettings(msg.backup);
          if (!validated.ok) return { ok: false, error: validated.error };
          await applyAllProtectionState(validated.settings);
          await ensureFilterUpdateAlarm(validated.settings);
          await saveSettings(validated.settings);
          return { ok: true, settings: validated.settings };
        }

        default:
          return { ok: false, error: 'Unhandled message type.' };
      }
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  })().then(sendResponse);

  return true;
});

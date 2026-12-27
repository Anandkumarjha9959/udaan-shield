// src/background/privacy-manager.js — UDAAN Shield 1.4
// Manages supported native Chrome privacy controls:
// - WebRTC IP handling policy (chrome.privacy.network.webRTCIPHandlingPolicy)
// - Permission Guardian (chrome.contentSettings read-only configuration audit)
// - Privacy Cleaner (chrome.browsingData with explicit confirmation; NEVER deletes passwords/bookmarks/files)

const PERMISSION_KEYS = [
  { key: 'notifications', label: 'Notifications', settingsUrl: 'chrome://settings/content/notifications' },
  { key: 'camera', label: 'Camera', settingsUrl: 'chrome://settings/content/camera' },
  { key: 'microphone', label: 'Microphone', settingsUrl: 'chrome://settings/content/microphone' },
  { key: 'location', label: 'Location', settingsUrl: 'chrome://settings/content/location' },
  { key: 'popups', label: 'Pop-ups & redirects', settingsUrl: 'chrome://settings/content/popups' },
  { key: 'automaticDownloads', label: 'Automatic downloads', settingsUrl: 'chrome://settings/content/automaticDownloads' },
];

export async function applyWebRtcPolicy(policy) {
  const safePolicy = policy === 'disable_non_proxied_udp' ? 'disable_non_proxied_udp' : 'default';
  if (!chrome.privacy?.network?.webRTCIPHandlingPolicy?.set) {
    return { ok: false, supported: false, error: 'WebRTC privacy API unavailable in this browser context.' };
  }
  try {
    const details = await chrome.privacy.network.webRTCIPHandlingPolicy.get({});
    if (details?.levelOfControl === 'not_controllable' || details?.levelOfControl === 'controlled_by_other_extensions') {
      return {
        ok: false,
        supported: true,
        levelOfControl: details.levelOfControl,
        error: `WebRTC policy is currently controlled by: ${details.levelOfControl}.`,
      };
    }
    await chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: safePolicy });
    return { ok: true, supported: true, policy: safePolicy };
  } catch (err) {
    return { ok: false, supported: true, error: err?.message || String(err) };
  }
}

export async function getWebRtcStatus() {
  if (!chrome.privacy?.network?.webRTCIPHandlingPolicy?.get) {
    return { supported: false, value: 'default', levelOfControl: 'unknown' };
  }
  try {
    const details = await chrome.privacy.network.webRTCIPHandlingPolicy.get({});
    return {
      supported: true,
      value: details?.value || 'default',
      levelOfControl: details?.levelOfControl || 'controllable_by_this_extension',
    };
  } catch {
    return { supported: false, value: 'default', levelOfControl: 'unknown' };
  }
}

/**
 * Reads default permission settings via chrome.contentSettings.
 * HONEST LIMITATION: Reports configured permission policy only — Chrome MV3 does not expose
 * real-time camera/microphone hardware usage telemetry to extensions.
 */
export async function getPermissionGuardianStatus(sampleUrl = 'https://example.com/') {
  const results = [];
  for (const item of PERMISSION_KEYS) {
    const api = chrome.contentSettings?.[item.key];
    if (!api?.get) {
      results.push({ ...item, supported: false, setting: 'unavailable' });
      continue;
    }
    try {
      const res = await api.get({ primaryUrl: sampleUrl });
      results.push({ ...item, supported: true, setting: res?.setting || 'ask' });
    } catch {
      results.push({ ...item, supported: false, setting: 'unavailable' });
    }
  }
  return {
    permissions: results,
    note: 'Shows configured Chrome permission policy — not live hardware usage. Chrome does not expose real-time camera/mic activity to extensions.',
  };
}

/**
 * User-triggered Privacy Cleaner using chrome.browsingData.
 * NEVER deletes saved passwords, bookmarks, or downloaded files on disk.
 * Requires explicit confirmed === true.
 */
export async function cleanBrowsingData({ categories = {}, range = 'hour', confirmed = false } = {}) {
  if (confirmed !== true) {
    return { ok: false, error: 'Explicit user confirmation is required before clearing browsing data.' };
  }
  if (!chrome.browsingData?.remove) {
    return { ok: false, error: 'Browsing data cleanup API unavailable.' };
  }

  const now = Date.now();
  const ranges = {
    hour: now - 60 * 60 * 1000,
    day: now - 24 * 60 * 60 * 1000,
    week: now - 7 * 24 * 60 * 60 * 1000,
    all: 0,
  };
  const since = range in ranges ? ranges[range] : ranges.hour;

  // Allowlist ONLY safe user-selected categories (never passwords/formData/bookmarks)
  const dataToRemove = {};
  if (categories.history) dataToRemove.history = true;
  if (categories.cache) dataToRemove.cache = true;
  if (categories.cookies) dataToRemove.cookies = true;
  if (categories.downloads) dataToRemove.downloads = true; // history list only, NEVER disk files!
  if (categories.storage) {
    dataToRemove.localStorage = true;
    dataToRemove.indexedDB = true;
    dataToRemove.cacheStorage = true;
  }

  if (Object.keys(dataToRemove).length === 0) {
    return { ok: false, error: 'Select at least one data type to clean.' };
  }

  try {
    await chrome.browsingData.remove({ since }, dataToRemove);
    return {
      ok: true,
      removed: Object.keys(dataToRemove),
      range,
      note: 'Saved passwords, bookmarks, and downloaded files on disk were preserved.',
    };
  } catch (err) {
    return { ok: false, error: err?.message || 'Cleanup failed.' };
  }
}

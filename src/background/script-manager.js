// src/background/script-manager.js — UDAAN Shield 1.4
// Permanent, idempotent, concurrency-safe MV3 content-script reconciler.
// Eliminates "Duplicate script ID 'udaan-yt-main'" across restarts, updates, and concurrent calls:
// 1. Deduplicates desired scripts by ID before any Chrome scripting API call.
// 2. Serializes all reconciliations through a promise-queue mutex (syncChain).
// 3. Reads getRegisteredContentScripts() FIRST and reconciles remove / update / add cleanly.
// 4. Sorts array fields in scriptsEqual() so Chrome normalization never causes churn.
// 5. Uses bounded recovery: if registerContentScripts ever races, clears only the conflicting
//    managed IDs explicitly and retries once.

const MANAGED_PREFIX = 'udaan-';

const KNOWN_MANAGED_IDS = Object.freeze([
  'udaan-yt-main',
  'udaan-yt-isolated',
  'udaan-yt-studio',
  'udaan-sponsorblock',
  'udaan-popup-guard',
  'udaan-fake-dl',
  'udaan-risk-banner',
  'udaan-adaptive-detector',
  'udaan-um-main',
  'udaan-um-isolated',
]);

function buildDesiredScripts(settings) {
  const isPaused = Boolean(settings.pausedUntil && settings.pausedUntil > Date.now());
  if (!settings.enabled || isPaused) return [];

  const desiredById = new Map();
  const put = (spec) => {
    if (spec && typeof spec.id === 'string' && !desiredById.has(spec.id)) {
      desiredById.set(spec.id, spec);
    }
  };

  const ytAllowExcluded = Array.isArray(settings.allowlist)
    ? settings.allowlist
        .map((h) => String(h).toLowerCase())
        .filter((h) => h === 'youtube.com' || h.endsWith('.youtube.com'))
        .flatMap((h) => [`*://${h}/*`, `*://*.${h}/*`])
        .sort()
    : [];

  if (settings.youtubeEnabled !== false) {
    const ytMainSpec = {
      id: 'udaan-yt-main',
      matches: ['*://*.youtube.com/*'],
      js: ['content/youtube-main.js'],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: false,
      persistAcrossSessions: true,
    };
    if (ytAllowExcluded.length > 0) ytMainSpec.excludeMatches = [...new Set(ytAllowExcluded)];
    put(ytMainSpec);

    put({
      id: 'udaan-yt-isolated',
      matches: ['*://*.youtube.com/*'],
      css: ['content/youtube-cosmetic.css'],
      js: ['content/youtube-isolated.js'],
      runAt: 'document_start',
      world: 'ISOLATED',
      allFrames: false,
      persistAcrossSessions: true,
    });
  }

  // UDAAN YouTube Studio — scoped strictly to youtube.com
  put({
    id: 'udaan-yt-studio',
    matches: ['*://*.youtube.com/*'],
    css: ['content/youtube-studio.css'],
    js: ['content/youtube-studio.js'],
    runAt: 'document_idle',
    world: 'ISOLATED',
    allFrames: false,
    persistAcrossSessions: true,
  });

  // SponsorBlock — registered ONLY when user explicitly opts in (zero default network requests)
  if (settings.sponsorBlock && settings.sponsorBlock.mode !== 'disabled' && settings.sponsorBlock.consentAcknowledged !== false) {
    put({
      id: 'udaan-sponsorblock',
      matches: ['*://*.youtube.com/*'],
      js: ['content/sponsorblock.js'],
      runAt: 'document_idle',
      world: 'ISOLATED',
      allFrames: false,
      persistAcrossSessions: true,
    });
  }

  const emergency = Boolean(settings.cyberDefence?.emergencyMode?.active);
  if (settings.popupGuardEnabled || emergency) {
    put({
      id: 'udaan-popup-guard',
      matches: ['http://*/*', 'https://*/*'],
      js: ['content/popup-guard.js'],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: false,
      persistAcrossSessions: true,
    });
  }

  if (settings.cyberDefence?.fakeDownloadDetectorEnabled !== false) {
    put({
      id: 'udaan-fake-dl',
      matches: ['http://*/*', 'https://*/*'],
      js: ['content/fake-download-detector.js'],
      runAt: 'document_idle',
      world: 'ISOLATED',
      allFrames: false,
      persistAcrossSessions: true,
    });
  }

  if (settings.cyberDefence?.scamShieldEnabled !== false) {
    put({
      id: 'udaan-risk-banner',
      matches: ['http://*/*', 'https://*/*'],
      js: ['content/risk-banner.js'],
      runAt: 'document_idle',
      world: 'ISOLATED',
      allFrames: false,
      persistAcrossSessions: true,
    });
  }

  if (settings.adaptiveShield?.enabled !== false && !(settings.adaptiveShield?.pausedUntil > Date.now())) {
    put({
      id: 'udaan-adaptive-detector',
      matches: ['http://*/*', 'https://*/*'],
      js: ['content/adaptive-detector.js'],
      runAt: 'document_idle',
      world: 'ISOLATED',
      allFrames: false,
      persistAcrossSessions: true,
    });
  }

  const umGlobalOn = settings.undetectableMode?.enabled === true;
  const umSiteModes = settings.undetectableMode?.siteModes && typeof settings.undetectableMode.siteModes === 'object'
    ? settings.undetectableMode.siteModes
    : {};
  const umEnabledHosts = Object.entries(umSiteModes).filter(([, v]) => v === true).map(([h]) => h.toLowerCase()).sort();
  const umDisabledHosts = Object.entries(umSiteModes).filter(([, v]) => v === false).map(([h]) => h.toLowerCase()).sort();
  const toMatchPatterns = (hosts) => {
    const out = [];
    for (const h of hosts) {
      out.push(`*://${h}/*`);
      if (h !== 'localhost' && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) {
        out.push(`*://*.${h}/*`);
      }
    }
    return [...new Set(out)].sort();
  };

  if (umGlobalOn || umEnabledHosts.length > 0) {
    const mainMatches = umGlobalOn ? ['http://*/*', 'https://*/*'] : toMatchPatterns(umEnabledHosts);
    const excludeHosts = [...new Set([
      ...(umGlobalOn ? umDisabledHosts : []),
      ...(Array.isArray(settings.allowlist) ? settings.allowlist.map((h) => String(h).toLowerCase()) : []),
    ])].sort();
    const mainSpec = {
      id: 'udaan-um-main',
      matches: mainMatches,
      js: ['content/undetectable-main.js'],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: false,
      persistAcrossSessions: true,
    };
    const mainExcludes = toMatchPatterns(excludeHosts);
    if (mainExcludes.length > 0) mainSpec.excludeMatches = mainExcludes;
    put(mainSpec);

    put({
      id: 'udaan-um-isolated',
      matches: ['http://*/*', 'https://*/*'],
      js: ['content/undetectable-isolated.js'],
      runAt: 'document_start',
      world: 'ISOLATED',
      allFrames: false,
      persistAcrossSessions: true,
    });
  }

  return [...desiredById.values()];
}

function sortedJson(arr) {
  return JSON.stringify([...(arr || [])].sort());
}

function scriptsEqual(existing, next) {
  if (!existing) return false;
  return (
    existing.runAt === next.runAt &&
    (existing.world || 'ISOLATED') === (next.world || 'ISOLATED') &&
    Boolean(existing.allFrames) === Boolean(next.allFrames) &&
    Boolean(existing.persistAcrossSessions ?? true) === Boolean(next.persistAcrossSessions ?? true) &&
    sortedJson(existing.matches) === sortedJson(next.matches) &&
    sortedJson(existing.excludeMatches) === sortedJson(next.excludeMatches) &&
    sortedJson(existing.js) === sortedJson(next.js) &&
    sortedJson(existing.css) === sortedJson(next.css)
  );
}

let syncChain = Promise.resolve();

async function getManagedExisting() {
  if (typeof chrome.scripting?.getRegisteredContentScripts !== 'function') return [];
  const all = await chrome.scripting.getRegisteredContentScripts();
  const byId = new Map();
  for (const s of all) {
    if (typeof s?.id === 'string' && s.id.startsWith(MANAGED_PREFIX)) {
      byId.set(s.id, s);
    }
  }
  return [...byId.values()];
}

async function unregisterIdsSafely(ids) {
  if (!ids || ids.length === 0) return;
  try {
    await chrome.scripting.unregisterContentScripts({ ids });
  } catch {
    // Fallback per ID so a single vanished registration cannot block cleanup of others
    for (const id of ids) {
      try {
        await chrome.scripting.unregisterContentScripts({ ids: [id] });
      } catch {
        // already unregistered
      }
    }
  }
}

async function reconcileOnce(settings) {
  if (!chrome.scripting?.registerContentScripts) {
    return { ok: true, registeredIds: [], skipped: true };
  }

  const desired = buildDesiredScripts(settings);
  const desiredMap = new Map(desired.map((s) => [s.id, s]));

  // Inspect existing registered scripts first (safe when empty)
  const managedExisting = await getManagedExisting();
  const existingMap = new Map(managedExisting.map((s) => [s.id, s]));

  const toRemoveIds = managedExisting.filter((s) => !desiredMap.has(s.id)).map((s) => s.id);
  const toUpdate = [];
  const toAdd = [];

  for (const spec of desired) {
    const cur = existingMap.get(spec.id);
    if (!cur) {
      toAdd.push(spec);
    } else if (!scriptsEqual(cur, spec)) {
      if (typeof chrome.scripting.updateContentScripts === 'function') {
        toUpdate.push(spec);
      } else {
        toRemoveIds.push(spec.id);
        toAdd.push(spec);
      }
    }
  }

  if (toRemoveIds.length > 0) {
    await unregisterIdsSafely(toRemoveIds);
  }
  if (toUpdate.length > 0) {
    await chrome.scripting.updateContentScripts(toUpdate);
  }
  if (toAdd.length > 0) {
    await chrome.scripting.registerContentScripts(toAdd);
  }

  return {
    ok: true,
    registeredIds: desired.map((s) => s.id),
    added: toAdd.length,
    updated: toUpdate.length,
    removed: toRemoveIds.length,
  };
}

/**
 * Concurrency-safe, idempotent script reconciliation with bounded retry (max 2 attempts).
 */
export function syncScopedScripts(settings) {
  const run = async () => {
    const maxAttempts = 2;
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await reconcileOnce(settings);
      } catch (err) {
        lastError = err;
        // Clear both discovered managed IDs and known legacy IDs before final retry
        if (attempt < maxAttempts) {
          const discovered = await getManagedExisting().catch(() => []);
          const ids = [...new Set([...discovered.map((s) => s.id), ...KNOWN_MANAGED_IDS])];
          await unregisterIdsSafely(ids);
        }
      }
    }
    const msg = lastError?.message || String(lastError);
    console.error('[UDAAN] Scoped script reconciliation failed:', msg);
    return { ok: false, error: msg, registeredIds: [] };
  };

  syncChain = syncChain.then(run, run);
  return syncChain;
}

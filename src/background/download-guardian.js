// src/background/download-guardian.js — Download Guardian Pro (UDAAN Shield 1.4)
// Multi-signal download inspection using chrome.downloads metadata & Safe Browsing states.
// Three outcomes: allow / warn / interrupt.
// - Never executes downloaded files.
// - Never silently deletes user files from disk.
// - Never claims metadata analysis is antivirus scanning.
// - Always calls suggest() exactly once so downloads never stall.

import { LIMITS } from '../shared/constants.js';
import { assessDownloadRiskPro } from '../shared/cyber-defence.js';
import { extractHostnameFromUrl, isHostAllowlisted } from '../shared/validators.js';
import { recordSecurityEvent } from './security-log.js';

// In-memory sliding window for unexpected download burst detection (no polling!)
const recentDownloads = [];
const BURST_WINDOW_MS = 10000;

function trackBurstAndGetCount(now) {
  recentDownloads.push(now);
  while (recentDownloads.length > 0 && now - recentDownloads[0] > BURST_WINDOW_MS) {
    recentDownloads.shift();
  }
  return recentDownloads.length;
}

async function appendDownloadEvent(entry) {
  const data = await chrome.storage.local.get(['downloadLog', 'stats']);
  const log = Array.isArray(data.downloadLog) ? data.downloadLog : [];
  log.unshift({
    ...entry,
    timestamp: new Date().toISOString(),
  });
  if (log.length > LIMITS.DOWNLOAD_LOG_MAX) log.length = LIMITS.DOWNLOAD_LOG_MAX;

  const stats = data.stats || {};
  stats.downloadsChecked = (stats.downloadsChecked || 0) + 1;
  if (entry.flagged) stats.downloadsFlagged = (stats.downloadsFlagged || 0) + 1;
  if (entry.cancelled) stats.downloadsCancelled = (stats.downloadsCancelled || 0) + 1;
  stats.lastUpdated = new Date().toISOString();

  await chrome.storage.local.set({ downloadLog: log, stats });
}

function notifyUser(title, message) {
  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message: message.slice(0, 220),
      priority: 2,
    });
  } catch {
    // Non-fatal if OS notifications are suppressed
  }
}

export function registerDownloadGuardian(getSettingsFn) {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    let suggested = false;
    const safeSuggest = (opts) => {
      if (suggested) return;
      suggested = true;
      try {
        suggest(opts);
      } catch {
        // Guard against duplicate suggest() calls
      }
    };

    (async () => {
      try {
        const settings = await getSettingsFn();
        if (!settings.enabled || settings.pausedUntil > Date.now() || !settings.downloadGuardian?.enabled) {
          safeSuggest();
          return;
        }

        const now = Date.now();
        const originHost = extractHostnameFromUrl(item.referrer || item.url || '');
        const trustedOrigin =
          settings.downloadGuardian.respectTrustedSites !== false &&
          Boolean(originHost && isHostAllowlisted(originHost, settings.allowlist));
        const burstCount = settings.downloadGuardian.burstDetection !== false ? trackBurstAndGetCount(now) : 1;

        const risk = assessDownloadRiskPro(item, {
          trustedOrigin,
          recentBurstCount: burstCount,
          isMaliciousOrigin: false,
        });

        const emergency = Boolean(settings.cyberDefence?.emergencyMode?.active);
        const shouldCancel =
          (risk.isDoubleExtension && (settings.downloadGuardian.autoCancelDoubleExtension || emergency)) ||
          (risk.severity === 'critical' &&
            risk.danger !== 'safe' &&
            (settings.downloadGuardian.autoCancelBrowserDangerous || emergency)) ||
          (risk.outcome === 'interrupt' && (settings.downloadGuardian.interruptHighConfidence || emergency));

        safeSuggest({ filename: item.filename, conflictAction: 'uniquify' });

        if (shouldCancel) {
          try {
            await chrome.downloads.cancel(item.id);
          } catch {
            // May already be cancelled by Chrome Safe Browsing
          }
        }

        await appendDownloadEvent({
          downloadId: item.id,
          filename: risk.filename,
          originHost: originHost || '',
          severity: risk.severity,
          outcome: shouldCancel ? 'interrupt' : risk.outcome,
          flagged: risk.flagged,
          cancelled: shouldCancel,
          isDoubleExtension: risk.isDoubleExtension,
          hasBidiSpoof: risk.hasBidiSpoof,
          danger: risk.danger,
          reasons: risk.reasons,
        });

        if (risk.flagged) {
          await recordSecurityEvent({
            category: 'download',
            severity: risk.severity === 'critical' ? 'danger' : 'warn',
            title: shouldCancel ? `Blocked risky download: ${risk.filename}` : `Suspicious download: ${risk.filename}`,
            detail: risk.reasons[0] || 'Suspicious download metadata detected.',
            host: originHost || '',
          });
          if (settings.downloadGuardian.notifyOnSuspicious) {
            const actionLabel = shouldCancel ? 'Stopped' : 'Warning';
            notifyUser(
              `UDAAN Shield — Download ${actionLabel}`,
              `${risk.filename}: ${risk.reasons[0] || 'Suspicious download metadata detected.'}`
            );
          }
        }
      } catch {
        safeSuggest();
      }
    })();

    return true;
  });

  // Track late Safe Browsing danger transitions
  chrome.downloads.onChanged.addListener(async (delta) => {
    if (!delta.danger || !delta.danger.current || delta.danger.current === 'safe') return;
    try {
      const settings = await getSettingsFn();
      if (!settings.enabled || settings.pausedUntil > Date.now() || !settings.downloadGuardian?.enabled) return;
      const [item] = await chrome.downloads.search({ id: delta.id });
      if (!item) return;

      const originHost = extractHostnameFromUrl(item.referrer || item.url || '');
      const risk = assessDownloadRiskPro({ ...item, danger: delta.danger.current }, { trustedOrigin: false });
      const emergency = Boolean(settings.cyberDefence?.emergencyMode?.active);
      let cancelled = false;
      if (risk.severity === 'critical' && (settings.downloadGuardian.autoCancelBrowserDangerous || emergency)) {
        try {
          await chrome.downloads.cancel(item.id);
          cancelled = true;
        } catch {
          // Safe Browsing may have already halted it
        }
      }
      await appendDownloadEvent({
        downloadId: item.id,
        filename: risk.filename,
        originHost: originHost || '',
        severity: risk.severity,
        outcome: cancelled ? 'interrupt' : risk.outcome,
        flagged: risk.flagged,
        cancelled,
        danger: risk.danger,
        reasons: risk.reasons,
        lateTransition: true,
      });
      if (risk.flagged) {
        await recordSecurityEvent({
          category: 'download',
          severity: 'danger',
          title: `Safe Browsing alert: ${risk.filename}`,
          detail: risk.reasons[0] || `Flagged as ${risk.danger}`,
          host: originHost || '',
        });
        if (settings.downloadGuardian.notifyOnSuspicious) {
          notifyUser('UDAAN Shield — Safe Browsing Alert', `${risk.filename}: ${risk.reasons[0] || `danger=${risk.danger}`}`);
        }
      }
    } catch {
      // Non-fatal
    }
  });
}

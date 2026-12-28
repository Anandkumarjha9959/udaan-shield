// src/popup/popup.js — Compact Frosted-Glass Consumer Popup (UDAAN Shield 2.0)
import { MESSAGE_TYPES } from '../shared/constants.js';
import { extractHostnameFromUrl, isHostAllowlisted } from '../shared/validators.js';

const gpDot = document.getElementById('gp-dot');
const siteHostEl = document.getElementById('site-host');
const globalPill = document.getElementById('btn-global-pill');
const emergencyBanner = document.getElementById('emergency-banner');
const siteProtectToggle = document.getElementById('input-site-protect');
const cookieToggle = document.getElementById('input-cookie-banners');
const adaptiveToggle = document.getElementById('input-adaptive-toggle');
const asSub = document.getElementById('as-sub');
const undetectableToggle = document.getElementById('input-undetectable-toggle');
const umSub = document.getElementById('um-sub');
const ytToggle = document.getElementById('input-yt-toggle');
const ytCard = document.getElementById('yt-card');
const btnPick = document.getElementById('btn-pick-element');
const btnRestore = document.getElementById('btn-restore-elements');
const statPage = document.getElementById('stat-page');
const statTotal = document.getElementById('stat-total');
const versionLabel = document.getElementById('version-label');
const errorEl = document.getElementById('popup-error');

let currentHost = null;
let currentTabId = null;
let globalEnabled = true;
let customRulesForHost = [];

function showError(msg) {
  errorEl.hidden = !msg;
  errorEl.textContent = msg || '';
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = ['dark', 'light', 'system'].includes(theme) ? theme : 'dark';
}

function openDashboard(hash = 'home') {
  chrome.tabs.create({ url: chrome.runtime.getURL(`options/options.html#${hash}`) });
}

function render(state, adaptive) {
  const { settings, stats, version } = state;
  versionLabel.textContent = `v${version}`;
  applyTheme(settings.theme);

  const isPaused = Boolean(settings.pausedUntil && settings.pausedUntil > Date.now());
  globalEnabled = Boolean(settings.enabled);
  const active = globalEnabled && !isPaused;

  gpDot.classList.toggle('off', !active);
  globalPill.textContent = active ? 'ON' : isPaused ? 'PAUSED' : 'OFF';
  globalPill.classList.toggle('off', !active);
  emergencyBanner.hidden = !settings.cyberDefence?.emergencyMode?.active;

  cookieToggle.checked = Boolean(settings.rulesets?.cookie_banners);
  adaptiveToggle.checked = settings.adaptiveShield?.enabled !== false;
  undetectableToggle.checked = settings.undetectableMode?.enabled === true;
  ytToggle.checked = settings.youtubeEnabled !== false;

  const learnedCount = Array.isArray(adaptive?.learnedRules) ? adaptive.learnedRules.length : 0;
  asSub.textContent = learnedCount > 0 ? `${learnedCount} learned rule${learnedCount === 1 ? '' : 's'}` : 'Learns new ads locally';

  if (currentHost && settings.undetectableMode?.siteModes && Object.prototype.hasOwnProperty.call(settings.undetectableMode.siteModes, currentHost)) {
    const siteVal = settings.undetectableMode.siteModes[currentHost];
    umSub.textContent = siteVal ? 'On for this site' : 'Off for this site';
  } else {
    umSub.textContent = 'Reduces ad-block detection';
  }

  const ytSub = document.getElementById('yt-sub');
  if (ytSub) {
    const ytBlocked = Number(stats?.youtubeAdsBlocked) || 0;
    const ytSkipped = Number(stats?.youtubeAdsSkipped) || 0;
    if (ytBlocked > 0 || ytSkipped > 0) {
      ytSub.textContent = `${ytBlocked.toLocaleString()} blocked · ${ytSkipped.toLocaleString()} skipped`;
    } else {
      ytSub.textContent = 'Block-first · Live Sync ready';
    }
  }

  if (currentHost) {
    const allowed = isHostAllowlisted(currentHost, settings.allowlist);
    siteHostEl.textContent = currentHost;
    siteProtectToggle.disabled = !globalEnabled;
    siteProtectToggle.checked = active && !allowed;
    btnPick.disabled = false;
    customRulesForHost = (settings.customCosmeticRules || []).filter((r) => r.host === currentHost);
    btnRestore.disabled = customRulesForHost.length === 0;
    btnRestore.textContent = customRulesForHost.length > 0 ? `Restore (${customRulesForHost.length})` : 'Restore Elements';
    // Highlight YouTube card cleanly when watching YouTube, stay compact elsewhere
    ytCard.hidden = false;
  } else {
    siteHostEl.textContent = 'Browser page';
    siteProtectToggle.disabled = true;
    siteProtectToggle.checked = false;
    btnPick.disabled = true;
    btnRestore.disabled = true;
    btnRestore.textContent = 'Restore Elements';
    ytCard.hidden = false;
  }

  // Verified stats only — never fabricate blocked counts or time saved
  if (stats?.devModeSupported && Number.isFinite(stats.totalMatched)) {
    statTotal.textContent = stats.totalMatched.toLocaleString();
  } else {
    statTotal.textContent = '—';
  }
  statPage.textContent = '—';
  if (currentTabId !== null && chrome.action?.getBadgeText) {
    chrome.action.getBadgeText({ tabId: currentTabId }).then((txt) => {
      if (txt && /^\d+\+?$/.test(txt)) statPage.textContent = txt;
    }).catch(() => {});
  }
}

async function refresh() {
  showError('');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId = tab?.id ?? null;
  currentHost = extractHostnameFromUrl(tab?.url || '');
  const [res, adaptRes] = await Promise.all([
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_STATE }),
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ADAPTIVE_GET_STATE }).catch(() => null),
  ]);
  if (!res?.ok) return showError(res?.error || 'Could not reach background service.');
  render(res, adaptRes?.adaptive);
}

globalPill.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_ENABLED, enabled: !globalEnabled });
  refresh();
});

siteProtectToggle.addEventListener('change', async () => {
  if (!currentHost) return;
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.TOGGLE_SITE_ALLOWLIST,
    hostname: currentHost,
    allow: !siteProtectToggle.checked,
  });
  refresh();
});

cookieToggle.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SET_RULESET_ENABLED,
    rulesetId: 'cookie_banners',
    enabled: cookieToggle.checked,
  });
  refresh();
});

adaptiveToggle.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SET_SETTINGS_PATCH,
    patch: { adaptiveShield: { enabled: adaptiveToggle.checked } },
  });
  refresh();
});

undetectableToggle.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SET_SETTINGS_PATCH,
    patch: { undetectableMode: { enabled: undetectableToggle.checked } },
  });
  refresh();
});

ytToggle.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SET_SETTINGS_PATCH,
    patch: { youtubeEnabled: ytToggle.checked },
  });
  refresh();
});

btnPick.addEventListener('click', async () => {
  if (currentTabId === null || !currentHost) return;
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.START_ELEMENT_PICKER, tabId: currentTabId });
  if (res?.ok) window.close();
  else showError(res?.error || 'Could not start element picker.');
});

btnRestore.addEventListener('click', async () => {
  if (!currentHost || customRulesForHost.length === 0) return;
  for (const r of customRulesForHost) {
    await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.REMOVE_CUSTOM_COSMETIC,
      hostname: currentHost,
      selector: r.selector,
    });
  }
  if (currentTabId !== null && chrome.tabs?.reload) chrome.tabs.reload(currentTabId);
  refresh();
});

document.getElementById('btn-restore-emergency').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.RESTORE_EMERGENCY_MODE });
  refresh();
});

document.getElementById('btn-settings-icon').addEventListener('click', () => openDashboard('settings'));
document.getElementById('btn-open-yt').addEventListener('click', () => openDashboard('youtube'));
document.getElementById('btn-open-dashboard').addEventListener('click', () => openDashboard('home'));

refresh().catch((e) => showError(e?.message || String(e)));

// src/options/options.js — Obsidian Aurora Consumer Dashboard v1.3
// 5 primary views, Simple/Advanced modes, Dark/Light/System theme, Searchable settings,
// real Protection Health, YouTube Studio v1.3, honest SponsorBlock opt-in. Zero innerHTML.

import { MESSAGE_TYPES, PROFILE_CONFIG } from '../shared/constants.js';
import { MODULE_REGISTRY } from '../shared/module-interfaces.js';
import { DEFAULT_YOUTUBE_STUDIO, EQ_PRESETS, ULTRA_LIVE_PRESET } from '../shared/youtube-studio-defaults.js';
import { normalizeHostname } from '../shared/validators.js';

const VIEW_ALIASES = {
  home: 'home',
  overview: 'home',
  protection: 'protection',
  websites: 'protection',
  youtube: 'youtube',
  privacy: 'privacy',
  downloads: 'privacy',
  settings: 'settings',
  filters: 'settings',
  about: 'settings',
};

const navButtons = [...document.querySelectorAll('.nav-item[data-view]')];
const views = [...document.querySelectorAll('.view')];
const toastEl = document.getElementById('toast');
const $ = (id) => document.getElementById(id);

let latestState = null;
let latestDiag = null;
let toastTimer;

function showToast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('error', isError);
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3500);
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'textContent') node.textContent = v;
    else if (k === 'className') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    if (c !== null && c !== undefined) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function applyThemeAndMode(settings) {
  const theme = ['dark', 'light', 'system'].includes(settings?.theme) ? settings.theme : 'dark';
  const mode = settings?.uiMode === 'advanced' ? 'advanced' : 'simple';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.uiMode = mode;
  $('opt-adv-mode').checked = mode === 'advanced';
  $('opt-adv-mode-sb').checked = mode === 'advanced';
  $('opt-theme').value = theme;
}

function switchView(rawId) {
  const target = VIEW_ALIASES[rawId] || 'home';
  for (const btn of navButtons) {
    const active = btn.dataset.view === target;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const v of views) v.classList.toggle('active', v.id === `view-${target}`);
  if (location.hash !== `#${target}`) history.replaceState(null, '', `#${target}`);
}

for (const btn of navButtons) btn.addEventListener('click', () => switchView(btn.dataset.view));
for (const jump of document.querySelectorAll('[data-jump]')) jump.addEventListener('click', () => switchView(jump.dataset.jump));
window.addEventListener('hashchange', () => switchView(location.hash.replace(/^#/, '')));

function syncRulesetCheckboxes(rulesets) {
  for (const input of document.querySelectorAll('input[data-ruleset]')) {
    input.checked = Boolean(rulesets?.[input.dataset.ruleset]);
  }
}

function renderHealth(health, settings) {
  const box = $('ov-health-list');
  clear(box);
  const pill = $('ov-health-pill');

  const labels = {
    dnr: 'Blocking engine',
    scripts: 'YouTube Studio scripts',
    downloads: 'Download safety',
    filters: 'Filter lists',
    storage: 'Local storage',
  };

  let overall = 'ok';
  for (const [key, label] of Object.entries(labels)) {
    const item = health?.[key];
    const st = item?.status || (settings?.enabled ? 'unknown' : 'disabled');
    if (st === 'error') overall = 'error';
    else if (st === 'warning' && overall === 'ok') overall = 'warning';
    const text = st === 'ok' ? 'Ready' : st === 'warning' ? 'Check' : st === 'error' ? 'Needs attention' : st === 'disabled' ? 'Off' : 'Waiting';
    const cls = st === 'ok' ? 'oa-pill success' : st === 'warning' ? 'oa-pill warning' : st === 'error' ? 'oa-pill danger' : 'oa-pill neutral';
    box.appendChild(el('div', { className: 'kv-row' }, [
      el('span', { textContent: label }),
      el('span', { className: cls, textContent: text, title: item?.detail || '' }),
    ]));
  }

  if (!settings?.enabled) {
    pill.className = 'oa-pill neutral';
    pill.textContent = 'Off';
  } else if (overall === 'error') {
    pill.className = 'oa-pill danger';
    pill.textContent = 'Needs attention';
  } else if (overall === 'warning') {
    pill.className = 'oa-pill warning';
    pill.textContent = 'Warning';
  } else {
    pill.className = 'oa-pill success';
    pill.textContent = 'Healthy';
  }
}

function renderAllowlist(list) {
  const ul = $('allowlist-ul');
  clear(ul);
  if (!list.length) {
    ul.appendChild(el('li', { className: 'empty-state', textContent: 'No trusted websites yet.' }));
    return;
  }
  for (const host of list) {
    const rm = el('button', { type: 'button', textContent: '×', 'aria-label': `Remove ${host}` });
    rm.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.TOGGLE_SITE_ALLOWLIST, hostname: host, allow: false });
      if (!res?.ok) return showToast(res?.error || 'Could not remove website.', true);
      showToast(`Removed ${host}`);
      renderState({ ...latestState, settings: res.settings });
    });
    ul.appendChild(el('li', { className: 'chip' }, [host, rm]));
  }
}

function renderCustomCosmeticRules(rules) {
  const ul = $('custom-cosmetic-ul');
  clear(ul);
  if (!rules || !rules.length) {
    ul.appendChild(el('li', { className: 'empty-state', textContent: 'No hidden elements saved yet. Use the crosshair icon in the popup to hide elements.' }));
    return;
  }
  for (const r of rules) {
    const rm = el('button', { type: 'button', textContent: '×', 'aria-label': `Remove ${r.host} ${r.selector}` });
    rm.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.REMOVE_CUSTOM_COSMETIC, hostname: r.host, selector: r.selector });
      if (!res?.ok) return showToast(res?.error || 'Failed to remove rule.', true);
      showToast('Hidden element rule removed');
      renderState({ ...latestState, settings: res.settings });
    });
    ul.appendChild(el('li', { className: 'chip' }, [`${r.host}##${r.selector}`, rm]));
  }
}

function renderDownloadTable(target, entries, limit = 100) {
  clear(target);
  const items = Array.isArray(entries) ? entries.slice(0, limit) : [];
  if (!items.length) {
    target.appendChild(el('div', { className: 'empty-state', textContent: 'No download checks recorded yet.' }));
    return;
  }
  const tbody = el('tbody');
  for (const item of items) {
    const cls = item.severity === 'critical' ? 'oa-pill danger' : item.severity === 'high' || item.severity === 'medium' ? 'oa-pill warning' : 'oa-pill success';
    const label = item.cancelled ? 'Blocked' : item.severity === 'low' ? 'Clean' : item.severity;
    tbody.appendChild(el('tr', {}, [
      el('td', { textContent: item.filename || '(unnamed)' }),
      el('td', {}, [el('span', { className: cls, textContent: label })]),
      el('td', { textContent: item.reasons?.length ? item.reasons.join(' ') : 'No suspicious signals detected.' }),
      el('td', { textContent: item.timestamp ? new Date(item.timestamp).toLocaleString() : '' }),
    ]));
  }
  target.appendChild(el('div', { className: 'table-wrap' }, [
    el('table', {}, [
      el('thead', {}, [el('tr', {}, [el('th', { textContent: 'File' }), el('th', { textContent: 'Status' }), el('th', { textContent: 'Details' }), el('th', { textContent: 'Time' })])]),
      tbody,
    ]),
  ]));
}

function renderFilterLists(settings, manifest) {
  const box = $('filters-list-box');
  clear(box);
  const meta = [
    { id: 'easylist', name: 'EasyList', desc: 'Advertising networks & page cleanup (GPL-3.0).', count: manifest?.sources?.easylist?.stats?.packedDomains },
    { id: 'easyprivacy', name: 'EasyPrivacy', desc: 'Analytics, beacons & tracking protection (GPL-3.0).', count: manifest?.sources?.easyprivacy?.stats?.packedDomains },
    { id: 'hagezi_light', name: 'HaGeZi Multi LIGHT', desc: 'Low-breakage ad, tracker & telemetry list (GPL-3.0).', count: manifest?.sources?.hageziLight?.stats?.prunedDomains },
    { id: 'hagezi_pro', name: 'HaGeZi Multi PRO', desc: 'Expanded tracking, affiliate & telemetry protection (GPL-3.0).', count: manifest?.sources?.hageziPro?.stats?.prunedDomains },
    { id: 'annoyances_popups', name: 'HaGeZi Pop-up Ads', desc: 'Pop-up and pop-under domain blocking (GPL-3.0).', count: manifest?.sources?.annoyancesPopups?.stats?.prunedDomains },
    { id: 'cookie_banners', name: 'Cookie & Consent Banners', desc: 'Fanboy Cookiemonster & AdGuard Annoyances.', count: manifest?.sources?.cookieBanners?.stats?.emittedRules, unit: 'rules' },
    { id: 'tracking_params', name: 'Clean Tracking Links', desc: 'Strips tracking query parameters automatically.', count: manifest?.sources?.trackingParams?.stats?.totalParams, unit: 'params' },
    { id: 'threats', name: 'HaGeZi Threat Shield', desc: 'Known fake, phishing & malware domains (GPL-3.0).', count: manifest?.sources?.threats?.stats?.totalCoveredDomains },
  ];

  for (const f of meta) {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = Boolean(settings.rulesets?.[f.id]);
    cb.addEventListener('change', async () => {
      const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_RULESET_ENABLED, rulesetId: f.id, enabled: cb.checked });
      if (!res?.ok) return showToast(res?.error || 'Update failed.', true);
      showToast(`${f.name} ${cb.checked ? 'enabled' : 'disabled'}`);
      renderState({ ...latestState, settings: res.settings });
      refreshDiagnostics();
    });
    const sub = f.count ? `${f.desc} · ${f.count.toLocaleString()} ${f.unit || 'domains'}` : f.desc;
    box.appendChild(el('div', { className: 'filter-item' }, [
      el('div', {}, [el('strong', { textContent: f.name }), el('span', { textContent: sub })]),
      el('label', { className: 'oa-switch' }, [cb, el('span', { className: 'oa-switch-track' })]),
    ]));
  }
}

function renderModules() {
  const box = $('modules-box');
  clear(box);
  const tbody = el('tbody');
  for (const m of MODULE_REGISTRY) {
    tbody.appendChild(el('tr', {}, [
      el('td', { textContent: m.name }),
      el('td', { textContent: `Phase ${m.phase}` }),
      el('td', {}, [el('span', { className: m.implemented ? 'oa-pill success' : 'oa-pill neutral', textContent: m.implemented ? 'Active' : 'Planned' })]),
      el('td', { textContent: m.summary }),
    ]));
  }
  box.appendChild(el('table', {}, [el('thead', {}, [el('tr', {}, [el('th', { textContent: 'Module' }), el('th', { textContent: 'Phase' }), el('th', { textContent: 'Status' }), el('th', { textContent: 'Notes' })])]), tbody]));
}

function renderState(res) {
  latestState = res;
  const { settings, stats, downloadLog, health, version } = res;
  if (version) {
    $('sb-version').textContent = `Version ${version}`;
    $('about-version').textContent = `v${version}`;
  }
  applyThemeAndMode(settings);

  const isPaused = Boolean(settings.pausedUntil && settings.pausedUntil > Date.now());
  const profile = settings.profile || 'balanced';

  $('opt-enabled').checked = Boolean(settings.enabled);
  $('opt-badge').checked = settings.showBadgeCount !== false;
  $('opt-cosmetic').checked = settings.cosmeticEnabled !== false;
  $('opt-generic-cosmetic').checked = settings.genericCosmeticEnabled !== false;
  $('opt-yt-enabled').checked = settings.youtubeEnabled !== false;
  $('opt-popup-guard').checked = Boolean(settings.popupGuardEnabled);
  $('opt-adaptive-enabled').checked = settings.adaptiveShield?.enabled !== false;
  $('opt-undetectable-enabled').checked = settings.undetectableMode?.enabled === true;
  renderUndetectableSites(settings.undetectableMode?.siteModes || {});
  $('opt-auto-update').checked = settings.filterUpdates?.autoUpdate !== false;
  $('filter-update-status').textContent = settings.filterUpdates?.lastStatus || 'Using bundled offline protection lists';

  $('opt-dg-enabled').checked = settings.downloadGuardian?.enabled !== false;
  $('opt-dg-notify').checked = settings.downloadGuardian?.notifyOnSuspicious !== false;
  $('opt-dg-burst').checked = settings.downloadGuardian?.burstDetection !== false;
  $('opt-dg-trusted').checked = settings.downloadGuardian?.respectTrustedSites !== false;
  $('opt-dg-cancel-double').checked = Boolean(settings.downloadGuardian?.autoCancelDoubleExtension);
  $('opt-dg-cancel-danger').checked = Boolean(settings.downloadGuardian?.autoCancelBrowserDangerous);

  const cd = settings.cyberDefence || {};
  $('opt-scam-shield').checked = cd.scamShieldEnabled !== false;
  $('opt-redirect-shield').checked = cd.redirectShieldEnabled !== false;
  $('opt-fake-dl').checked = cd.fakeDownloadDetectorEnabled !== false;
  $('opt-webrtc').value = cd.webrtcPolicy === 'disable_non_proxied_udp' ? 'disable_non_proxied_udp' : 'default';

  const emActive = Boolean(cd.emergencyMode?.active);
  $('emergency-card').classList.toggle('active', emActive);
  $('emergency-pill').className = `oa-pill ${emActive ? 'danger' : 'neutral'}`;
  $('emergency-pill').textContent = emActive ? 'Active' : 'Standard';
  $('btn-emergency-on').hidden = emActive;
  $('btn-emergency-off').hidden = !emActive;
  syncRulesetCheckboxes(settings.rulesets);

  // Profile pills
  $('prot-profile-badge').textContent = PROFILE_CONFIG[profile]?.label || 'Recommended';
  $('prot-profile-note').textContent = PROFILE_CONFIG[profile]?.shortDesc || '';
  for (const b of document.querySelectorAll('#dash-profile-group .seg-btn')) {
    const active = b.dataset.profile === profile;
    b.classList.toggle('active', active);
    b.setAttribute('aria-checked', String(active));
  }

  // YouTube Studio & Live Stream Latency fields
  const ys = settings.youtubeStudio || {};
  const lat = ys.latency || {};
  $('ys-panel-visible').checked = ys.panelVisible !== false;
  $('ys-lat-enabled').checked = lat.enabled !== false;
  $('ys-lat-rate').value = String(lat.catchUpRate ?? 1.2);
  $('ys-lat-aggr').checked = Boolean(lat.aggressiveMode);
  $('ys-lat-buf').value = String(lat.bufferHealthThresholdSec ?? 2.0);
  $('ys-lat-autobuf').checked = lat.autoAdjustBufferThreshold !== false;
  $('ys-lat-maxdelay').value = String(lat.maxDelaySec ?? 4.0);
  $('ys-lat-seek').checked = Boolean(lat.seekToLiveHead ?? lat.allowHardSeek);
  $('ys-lat-overlay').checked = lat.overlayVisible !== false;
  $('ys-disp-rate').checked = Boolean(lat.displayPlaybackRate);
  $('ys-disp-delay').checked = lat.displayLiveLatency !== false;
  $('ys-disp-buf').checked = Boolean(lat.displayBufferHealth);
  $('ys-disp-eta').checked = lat.displayEta !== false;
  $('ys-disp-elapsed').checked = Boolean(lat.displayElapsedTime);
  $('ys-pref-speed').value = String(ys.playback?.preferredSpeed || 1);
  $('ys-speed-label').textContent = `${Number(ys.playback?.preferredSpeed || 1).toFixed(2)}×`;
  $('ys-pref-quality').value = ys.playback?.preferredQuality || 'auto';
  $('ys-auto-resume').checked = ys.playback?.autoResume !== false;
  $('ys-auto-pause').checked = Boolean(ys.playback?.autoPauseOnTabSwitch);
  $('ys-auto-cinema').checked = Boolean(ys.playback?.autoCinema);
  $('ys-shortcuts').checked = ys.playback?.shortcutsEnabled !== false;
  const presetKey = EQ_PRESETS[ys.audio?.eqPreset] ? ys.audio.eqPreset : 'normal';
  $('ys-eq-preset').value = presetKey;
  $('ys-vol-boost').value = String(ys.audio?.volumeBoostPct || 100);
  $('ys-boost-label').textContent = `${ys.audio?.volumeBoostPct || 100}% (safe limiter)`;
  $('ys-vol-norm').checked = Boolean(ys.audio?.volumeNormalize);
  $('ys-brightness').value = String(ys.video?.brightness || 100);
  $('ys-br-label').textContent = `${ys.video?.brightness || 100}%`;
  $('ys-contrast').value = String(ys.video?.contrast || 100);
  $('ys-ct-label').textContent = `${ys.video?.contrast || 100}%`;
  $('ys-saturation').value = String(ys.video?.saturation ?? 100);
  $('ys-sat-label').textContent = `${ys.video?.saturation ?? 100}%`;
  $('ys-hide-shorts').checked = Boolean(ys.layout?.hideShorts);
  $('ys-hide-rec').checked = Boolean(ys.layout?.hideRecommended);
  $('ys-hide-comments').checked = Boolean(ys.layout?.hideComments);
  $('ys-hide-end').checked = Boolean(ys.layout?.hideEndScreens);
  $('ys-distraction-free').checked = Boolean(ys.layout?.distractionFree);
  const sbMode = settings.sponsorBlock?.mode || 'disabled';
  $('ys-sb-mode').value = sbMode;
  $('ys-sb-status').textContent = sbMode === 'disabled'
    ? 'No requests are sent while disabled.'
    : 'Opted in: queries SponsorBlock with a 4-char hash prefix only.';

  // Home Hero
  const ovHero = $('ov-hero');
  ovHero.classList.remove('state-paused', 'state-off');
  $('ov-pause-btn').hidden = !settings.enabled || isPaused;
  $('ov-resume-btn').hidden = !isPaused;
  if (!settings.enabled) {
    ovHero.classList.add('state-off');
    $('ov-status-pill').className = 'oa-pill neutral';
    $('ov-status-pill').textContent = 'Off';
    $('ov-hero-title').textContent = 'Protection is off';
    $('ov-hero-desc').textContent = 'Turn the switch on whenever you want protection active again.';
    $('ov-switch-label').textContent = 'Off';
  } else if (isPaused) {
    const mins = Math.max(1, Math.ceil((settings.pausedUntil - Date.now()) / 60000));
    ovHero.classList.add('state-paused');
    $('ov-status-pill').className = 'oa-pill warning';
    $('ov-status-pill').textContent = 'Paused';
    $('ov-hero-title').textContent = `Paused for about ${mins} min`;
    $('ov-hero-desc').textContent = 'Turns back on automatically when the timer ends.';
    $('ov-switch-label').textContent = 'Paused';
  } else {
    $('ov-status-pill').className = 'oa-pill success';
    $('ov-status-pill').textContent = PROFILE_CONFIG[profile]?.label || 'Recommended';
    $('ov-hero-title').textContent = 'You’re protected';
    $('ov-hero-desc').textContent = PROFILE_CONFIG[profile]?.shortDesc || '';
    $('ov-switch-label').textContent = 'On';
  }

  if (stats?.devModeSupported) {
    $('ov-stat-ads').textContent = (stats.byRuleset?.easylist || 0).toLocaleString();
    $('ov-stat-trackers').textContent = ((stats.byRuleset?.easyprivacy || 0) + (stats.byRuleset?.hagezi_light || 0) + (stats.byRuleset?.hagezi_pro || 0)).toLocaleString();
    $('ov-stat-threats').textContent = (stats.byRuleset?.threats || 0).toLocaleString();
    $('ov-stats-note').textContent = 'Live local totals (Developer Mode). No browsing URLs saved.';
  } else {
    $('ov-stat-ads').textContent = '—';
    $('ov-stat-trackers').textContent = '—';
    $('ov-stat-threats').textContent = '—';
    $('ov-stats-note').textContent = 'Live per-tab block counts appear on your toolbar badge.';
  }
  $('ov-stat-downloads').textContent = String(stats?.downloadsChecked || 0);
  $('ov-stat-flagged').textContent = `${stats?.downloadsFlagged || 0} warning${(stats?.downloadsFlagged || 0) === 1 ? '' : 's'}`;
  if ($('ys-stat-blocked')) $('ys-stat-blocked').textContent = Number(stats?.youtubeAdsBlocked || 0).toLocaleString();
  if ($('ys-stat-skipped')) $('ys-stat-skipped').textContent = Number(stats?.youtubeAdsSkipped || 0).toLocaleString();

  renderHealth(health, settings);
  renderAllowlist(settings.allowlist || []);
  renderCustomCosmeticRules(settings.customCosmeticRules || []);
  if (document.activeElement !== $('textarea-custom-rules')) $('textarea-custom-rules').value = settings.customRulesText || '';
  renderDownloadTable($('download-log-box'), downloadLog, 100);
  renderDownloadTable($('ov-recent-activity'), downloadLog, 5);
  renderFilterLists(settings, latestDiag?.buildManifest);
}

async function refreshDiagnostics() {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_DIAGNOSTICS });
  if (!res?.ok) return;
  latestDiag = res;
  if (latestState) renderFilterLists(latestState.settings, res.buildManifest);

  const dg = $('diag-grid');
  clear(dg);
  const cards = [
    ['Available static slots', String(res.dnr.availableStaticRuleCount)],
    ['Guaranteed minimum pool', String(res.dnr.guaranteedStaticBudget)],
    ['Enabled rulesets', String(res.dnr.enabledRulesets.length)],
    ['Dynamic rules (safe)', `${res.dnr.dynamicSafe} / ${res.dnr.dynamicSafeMax}`],
    ['Dynamic rules (unsafe)', `${res.dnr.dynamicUnsafe} / ${res.dnr.dynamicUnsafeMax}`],
    ['Dynamic regex rules', `${res.dnr.dynamicRegex} / ${res.dnr.dynamicRegexMax}`],
    ['Local storage used', `${res.storageBytesInUse} bytes`],
    ['Compiled static rules', res.buildManifest ? String(res.buildManifest.totalStaticRulesAll) : '—'],
  ];
  for (const [k, v] of cards) dg.appendChild(el('div', { className: 'diag-card' }, [el('span', { textContent: k }), el('strong', { textContent: v })]));

  const sb = $('sources-box');
  clear(sb);
  if (res.buildManifest?.sources) {
    const s = res.buildManifest.sources;
    const rows = [
      ['EasyList', `${s.easylist.stats.emittedRules} rules`, `${s.easylist.stats.packedDomains.toLocaleString()} domains`, s.easylist.sha256.slice(0, 14) + '…'],
      ['EasyPrivacy', `${s.easyprivacy.stats.emittedRules} rules`, `${s.easyprivacy.stats.packedDomains.toLocaleString()} domains`, s.easyprivacy.sha256.slice(0, 14) + '…'],
      ['HaGeZi LIGHT', `${s.hageziLight.stats.emittedRules} rules`, `${s.hageziLight.stats.prunedDomains.toLocaleString()} domains`, s.hageziLight.sha256.slice(0, 14) + '…'],
      ['HaGeZi PRO', `${s.hageziPro.stats.emittedRules} rules`, `${s.hageziPro.stats.prunedDomains.toLocaleString()} domains`, s.hageziPro.sha256.slice(0, 14) + '…'],
      ['HaGeZi PopupAds', `${s.annoyancesPopups.stats.emittedRules} rules`, `${s.annoyancesPopups.stats.prunedDomains.toLocaleString()} domains`, s.annoyancesPopups.sha256.slice(0, 14) + '…'],
      ['Cookie / Annoyances', `${s.cookieBanners.stats.emittedRules} rules`, `${s.cookieBanners.stats.packedDomains.toLocaleString()} domains`, s.cookieBanners.adguardAnnoyancesSha256.slice(0, 14) + '…'],
      ['Tracking Params', `${s.trackingParams.stats.emittedRules} rule`, `${s.trackingParams.stats.totalParams} keys`, s.trackingParams.adguardSha256.slice(0, 14) + '…'],
      ['Threats (HaGeZi)', `${s.threats.stats.emittedRules} rules`, `${s.threats.stats.totalCoveredDomains.toLocaleString()} domains`, s.threats.hageziFakeSha256.slice(0, 14) + '…'],
    ];
    const tbody = el('tbody');
    for (const [name, rules, cov, hash] of rows) {
      tbody.appendChild(el('tr', {}, [el('td', { textContent: name }), el('td', { textContent: rules }), el('td', { textContent: cov }), el('td', {}, [el('code', { textContent: hash })])]));
    }
    sb.appendChild(el('table', {}, [el('thead', {}, [el('tr', {}, [el('th', { textContent: 'Source' }), el('th', { textContent: 'Rules' }), el('th', { textContent: 'Coverage' }), el('th', { textContent: 'SHA-256' })])]), tbody]));
  }
}

async function patch(p) {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_SETTINGS_PATCH, patch: p });
  if (!res?.ok) return showToast(res?.error || 'Could not save setting.', true);
  renderState({ ...latestState, settings: res.settings });
  showToast('Saved');
}

// Searchable settings
$('settings-search').addEventListener('input', () => {
  const q = $('settings-search').value.trim().toLowerCase();
  for (const item of document.querySelectorAll('#view-settings .searchable-item')) {
    const hay = `${item.dataset.search || ''} ${item.textContent || ''}`.toLowerCase();
    item.hidden = Boolean(q && !hay.includes(q));
  }
});

// Mode & theme
const setAdvMode = (on) => patch({ uiMode: on ? 'advanced' : 'simple' });
$('opt-adv-mode').addEventListener('change', () => setAdvMode($('opt-adv-mode').checked));
$('opt-adv-mode-sb').addEventListener('change', () => setAdvMode($('opt-adv-mode-sb').checked));
$('opt-theme').addEventListener('change', () => patch({ theme: $('opt-theme').value }));

// Global & pause
$('opt-enabled').addEventListener('change', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_ENABLED, enabled: $('opt-enabled').checked });
  if (res?.ok) { renderState({ ...latestState, settings: res.settings }); showToast($('opt-enabled').checked ? 'Protection on' : 'Protection off'); }
});
$('ov-pause-btn').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.PAUSE_PROTECTION, minutes: 15 });
  if (res?.ok) { renderState({ ...latestState, settings: res.settings }); showToast('Paused for 15 minutes'); }
});
$('ov-resume-btn').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.RESUME_PROTECTION });
  if (res?.ok) { renderState({ ...latestState, settings: res.settings }); showToast('Protection resumed'); }
});

// Profiles & rulesets
for (const b of document.querySelectorAll('#dash-profile-group .seg-btn')) {
  b.addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_PROFILE, profile: b.dataset.profile });
    if (res?.ok) { renderState({ ...latestState, settings: res.settings }); refreshDiagnostics(); showToast(`Switched to ${PROFILE_CONFIG[b.dataset.profile].label}`); }
  });
}
for (const input of document.querySelectorAll('input[data-ruleset]')) {
  input.addEventListener('change', async () => {
    const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_RULESET_ENABLED, rulesetId: input.dataset.ruleset, enabled: input.checked });
    if (res?.ok) { renderState({ ...latestState, settings: res.settings }); refreshDiagnostics(); showToast('Updated'); }
  });
}

// Per-module resets
const resetMod = async (mod, label) => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.RESET_MODULE, module: mod });
  if (!res?.ok) return showToast(res?.error || 'Could not reset module.', true);
  renderState({ ...latestState, settings: res.settings });
  refreshDiagnostics();
  showToast(`${label} reset to defaults`);
};
$('btn-reset-protection').addEventListener('click', () => resetMod('protection', 'Protection'));
$('btn-reset-youtube').addEventListener('click', () => resetMod('youtube', 'YouTube Studio'));
$('btn-reset-downloads').addEventListener('click', () => resetMod('downloads', 'Download Safety'));

$('opt-badge').addEventListener('change', () => patch({ showBadgeCount: $('opt-badge').checked }));
$('opt-cosmetic').addEventListener('change', () => patch({ cosmeticEnabled: $('opt-cosmetic').checked }));
$('opt-generic-cosmetic').addEventListener('change', () => patch({ genericCosmeticEnabled: $('opt-generic-cosmetic').checked }));
$('opt-yt-enabled').addEventListener('change', () => patch({ youtubeEnabled: $('opt-yt-enabled').checked }));
$('opt-popup-guard').addEventListener('change', () => patch({ popupGuardEnabled: $('opt-popup-guard').checked }));
$('opt-adaptive-enabled').addEventListener('change', () => patch({ adaptiveShield: { enabled: $('opt-adaptive-enabled').checked } }));
$('opt-undetectable-enabled').addEventListener('change', () => patch({ undetectableMode: { enabled: $('opt-undetectable-enabled').checked } }));

function renderUndetectableSites(siteModes) {
  const ul = $('um-sites-ul');
  if (!ul) return;
  ul.textContent = '';
  const entries = Object.entries(siteModes || {}).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'No per-site overrides configured.';
    ul.appendChild(li);
    return;
  }
  for (const [host, mode] of entries) {
    const li = document.createElement('li');
    li.className = 'chip';
    const label = document.createElement('span');
    label.textContent = `${host} · ${mode ? 'ON' : 'OFF'}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Remove override for ${host}`);
    btn.textContent = '×';
    btn.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_UNDETECTABLE_SITE, hostname: host, mode: 'default' });
      if (res?.ok) { renderState({ ...latestState, settings: res.settings }); showToast(`Removed override for ${host}`); }
      else showToast(res?.error || 'Could not remove override.', true);
    });
    li.append(label, btn);
    ul.appendChild(li);
  }
}

$('form-um-site').addEventListener('submit', async (e) => {
  e.preventDefault();
  const hostInput = $('input-um-host');
  const host = hostInput.value.trim();
  if (!host) return;
  const mode = $('select-um-mode').value === 'true';
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_UNDETECTABLE_SITE, hostname: host, mode });
  if (res?.ok) {
    hostInput.value = '';
    renderState({ ...latestState, settings: res.settings });
    showToast(`Saved ${host} (${mode ? 'ON' : 'OFF'})`);
  } else {
    showToast(res?.error || 'Invalid website hostname.', true);
  }
});

$('opt-auto-update').addEventListener('change', () => patch({ filterUpdates: { autoUpdate: $('opt-auto-update').checked } }));

$('btn-update-filters').addEventListener('click', async () => {
  const btn = $('btn-update-filters');
  btn.disabled = true;
  btn.textContent = 'Updating…';
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.RUN_FILTER_UPDATE });
  btn.disabled = false;
  btn.textContent = 'Update now';
  if (res?.settings) renderState({ ...latestState, settings: res.settings });
  showToast(res?.ok ? res.status : (res?.error || 'Update failed — offline fallback active.'), !res?.ok);
  refreshDiagnostics();
});

// YouTube Studio & Live Stream Latency wiring
const saveYs = (partial) => patch({ youtubeStudio: partial });
$('ys-panel-visible').addEventListener('change', () => saveYs({ panelVisible: $('ys-panel-visible').checked }));
$('ys-lat-enabled').addEventListener('change', () => saveYs({ latency: { enabled: $('ys-lat-enabled').checked } }));
$('ys-lat-rate').addEventListener('change', () => saveYs({ latency: { catchUpRate: Number($('ys-lat-rate').value) } }));
$('ys-lat-aggr').addEventListener('change', () => saveYs({ latency: { aggressiveMode: $('ys-lat-aggr').checked } }));
$('ys-lat-buf').addEventListener('change', () => saveYs({ latency: { bufferHealthThresholdSec: Number($('ys-lat-buf').value) } }));
$('ys-lat-autobuf').addEventListener('change', () => saveYs({ latency: { autoAdjustBufferThreshold: $('ys-lat-autobuf').checked } }));
$('ys-lat-maxdelay').addEventListener('change', () => saveYs({ latency: { maxDelaySec: Number($('ys-lat-maxdelay').value) } }));
$('ys-lat-seek').addEventListener('change', () => saveYs({ latency: { seekToLiveHead: $('ys-lat-seek').checked, allowHardSeek: $('ys-lat-seek').checked } }));
$('ys-lat-overlay').addEventListener('change', () => saveYs({ latency: { overlayVisible: $('ys-lat-overlay').checked } }));
$('ys-disp-rate').addEventListener('change', () => saveYs({ latency: { displayPlaybackRate: $('ys-disp-rate').checked } }));
$('ys-disp-delay').addEventListener('change', () => saveYs({ latency: { displayLiveLatency: $('ys-disp-delay').checked } }));
$('ys-disp-buf').addEventListener('change', () => saveYs({ latency: { displayBufferHealth: $('ys-disp-buf').checked } }));
$('ys-disp-eta').addEventListener('change', () => saveYs({ latency: { displayEta: $('ys-disp-eta').checked } }));
$('ys-disp-elapsed').addEventListener('change', () => saveYs({ latency: { displayElapsedTime: $('ys-disp-elapsed').checked } }));
$('ys-preset-ultra').addEventListener('click', () => {
  saveYs({ latency: { ...ULTRA_LIVE_PRESET } });
  showToast('Applied Ultra Live preset');
});
$('ys-lat-reset').addEventListener('click', () => {
  saveYs({ latency: { ...DEFAULT_YOUTUBE_STUDIO.latency } });
  showToast('Live Stream Latency reset to defaults');
});
$('ys-pref-speed').addEventListener('change', () => saveYs({ playback: { preferredSpeed: Number($('ys-pref-speed').value) } }));
$('ys-pref-quality').addEventListener('change', () => saveYs({ playback: { preferredQuality: $('ys-pref-quality').value } }));
$('ys-auto-resume').addEventListener('change', () => saveYs({ playback: { autoResume: $('ys-auto-resume').checked } }));
$('ys-auto-pause').addEventListener('change', () => saveYs({ playback: { autoPauseOnTabSwitch: $('ys-auto-pause').checked } }));
$('ys-auto-cinema').addEventListener('change', () => saveYs({ playback: { autoCinema: $('ys-auto-cinema').checked } }));
$('ys-shortcuts').addEventListener('change', () => saveYs({ playback: { shortcutsEnabled: $('ys-shortcuts').checked } }));
$('ys-eq-preset').addEventListener('change', () => {
  const p = EQ_PRESETS[$('ys-eq-preset').value] || EQ_PRESETS.normal;
  saveYs({ audio: { eqPreset: $('ys-eq-preset').value, eqGains: [...p.gains], volumeNormalize: p.normalize } });
});
$('ys-vol-boost').addEventListener('change', () => saveYs({ audio: { volumeBoostPct: Number($('ys-vol-boost').value) } }));
$('ys-vol-norm').addEventListener('change', () => saveYs({ audio: { volumeNormalize: $('ys-vol-norm').checked } }));
$('ys-brightness').addEventListener('change', () => saveYs({ video: { brightness: Number($('ys-brightness').value) } }));
$('ys-contrast').addEventListener('change', () => saveYs({ video: { contrast: Number($('ys-contrast').value) } }));
$('ys-saturation').addEventListener('change', () => saveYs({ video: { saturation: Number($('ys-saturation').value) } }));
$('ys-hide-shorts').addEventListener('change', () => saveYs({ layout: { hideShorts: $('ys-hide-shorts').checked } }));
$('ys-hide-rec').addEventListener('change', () => saveYs({ layout: { hideRecommended: $('ys-hide-rec').checked } }));
$('ys-hide-comments').addEventListener('change', () => saveYs({ layout: { hideComments: $('ys-hide-comments').checked } }));
$('ys-hide-end').addEventListener('change', () => saveYs({ layout: { hideEndScreens: $('ys-hide-end').checked } }));
$('ys-distraction-free').addEventListener('change', () => saveYs({ layout: { distractionFree: $('ys-distraction-free').checked } }));

// Honest SponsorBlock opt-in (no redundant optional_host_permissions call!)
$('ys-sb-mode').addEventListener('change', async () => {
  const mode = $('ys-sb-mode').value;
  await patch({ sponsorBlock: { mode, consentAcknowledged: mode !== 'disabled' } });
});

// Download Guardian Pro
const syncDg = () => patch({
  downloadGuardian: {
    enabled: $('opt-dg-enabled').checked,
    notifyOnSuspicious: $('opt-dg-notify').checked,
    burstDetection: $('opt-dg-burst').checked,
    respectTrustedSites: $('opt-dg-trusted').checked,
    autoCancelDoubleExtension: $('opt-dg-cancel-double').checked,
    autoCancelBrowserDangerous: $('opt-dg-cancel-danger').checked,
  },
});
$('opt-dg-enabled').addEventListener('change', syncDg);
$('opt-dg-notify').addEventListener('change', syncDg);
$('opt-dg-burst').addEventListener('change', syncDg);
$('opt-dg-trusted').addEventListener('change', syncDg);
$('opt-dg-cancel-double').addEventListener('change', syncDg);
$('opt-dg-cancel-danger').addEventListener('change', syncDg);

// v1.4 Cyber Defence toggles & Emergency Protection Mode
$('opt-scam-shield').addEventListener('change', () => patch({ cyberDefence: { scamShieldEnabled: $('opt-scam-shield').checked } }));
$('opt-redirect-shield').addEventListener('change', () => patch({ cyberDefence: { redirectShieldEnabled: $('opt-redirect-shield').checked } }));
$('opt-fake-dl').addEventListener('change', () => patch({ cyberDefence: { fakeDownloadDetectorEnabled: $('opt-fake-dl').checked } }));
$('opt-webrtc').addEventListener('change', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SET_WEBRTC_POLICY, policy: $('opt-webrtc').value });
  if (!res?.ok) return showToast(res?.error || 'WebRTC policy change unavailable.', true);
  if (res.settings) renderState({ ...latestState, settings: res.settings });
  showToast('WebRTC privacy updated');
});

$('btn-emergency-on').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ACTIVATE_EMERGENCY_MODE });
  if (!res?.ok) return showToast(res?.error || 'Could not enable Emergency Mode.', true);
  renderState({ ...latestState, settings: res.settings });
  refreshCyberDefencePanels();
  showToast('Emergency Protection Mode active');
});
$('btn-emergency-off').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.RESTORE_EMERGENCY_MODE });
  if (!res?.ok) return showToast(res?.error || 'Could not restore settings.', true);
  renderState({ ...latestState, settings: res.settings });
  refreshCyberDefencePanels();
  showToast('Previous settings restored');
});

async function refreshAdaptivePanel() {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ADAPTIVE_GET_STATE });
  if (!res?.ok || !res.adaptive) return;
  const a = res.adaptive;
  const enabled = latestState?.settings?.adaptiveShield?.enabled !== false;
  const pill = $('as-status-pill');
  pill.className = `oa-pill ${enabled ? 'success' : 'neutral'}`;
  pill.textContent = enabled ? 'Active (Local)' : 'Off';
  $('as-rules-count').textContent = String((a.learnedRules || []).length);
  $('as-cands-count').textContent = String((a.candidates || []).length);
  $('as-obs-count').textContent = String(a.stats?.observationsRecorded || 0);

  const cBox = $('as-candidates-box');
  clear(cBox);
  if ((a.candidates || []).length > 0) {
    cBox.appendChild(el('strong', { textContent: 'Pending suggestions (needs confirmation)' }));
    const list = el('div', { className: 'kv-list mt-8' });
    for (const c of a.candidates.slice(0, 10)) {
      const yesBtn = el('button', { type: 'button', className: 'oa-btn primary sm', textContent: 'This is an ad' });
      yesBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ADAPTIVE_PROMOTE_CANDIDATE, candidateId: c.id });
        showToast('Learned rule applied');
        refreshAdaptivePanel();
      });
      const noBtn = el('button', { type: 'button', className: 'oa-btn secondary sm', textContent: 'Not an ad' });
      noBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({
          type: MESSAGE_TYPES.ADAPTIVE_FEEDBACK,
          payload: {
            siteHost: c.siteHost,
            selector: c.selector,
            features: Object.fromEntries((c.features || []).map((f) => [f, true])),
            label: 'not_ad',
          },
        });
        showToast('Suppressed — learning updated');
        refreshAdaptivePanel();
      });
      list.appendChild(el('div', { className: 'kv-row' }, [
        el('code', { textContent: `${c.siteHost}##${c.selector}` }),
        el('div', { className: 'head-actions' }, [yesBtn, noBtn]),
      ]));
    }
    cBox.appendChild(list);
  }

  const rBox = $('as-rules-box');
  clear(rBox);
  if ((a.learnedRules || []).length > 0) {
    rBox.appendChild(el('strong', { textContent: 'Confirmed learned rules' }));
    const list = el('div', { className: 'kv-list mt-8' });
    for (const r of a.learnedRules.slice(0, 12)) {
      const fpBtn = el('button', { type: 'button', className: 'oa-btn secondary sm', textContent: 'Not an ad' });
      fpBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({
          type: MESSAGE_TYPES.ADAPTIVE_FEEDBACK,
          payload: {
            siteHost: r.siteHost,
            selector: r.selector,
            features: Object.fromEntries((r.features || []).map((f) => [f, true])),
            label: 'not_ad',
          },
        });
        showToast('Restored — learning updated');
        refreshAdaptivePanel();
      });
      const delBtn = el('button', { type: 'button', className: 'oa-btn ghost sm', textContent: 'Delete' });
      delBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ADAPTIVE_DELETE_RULE, ruleId: r.id });
        showToast('Learned rule deleted');
        refreshAdaptivePanel();
      });
      list.appendChild(el('div', { className: 'kv-row' }, [
        el('code', { textContent: `${r.siteHost}##${r.selector}` }),
        el('div', { className: 'head-actions' }, [fpBtn, delBtn]),
      ]));
    }
    rBox.appendChild(list);
  }

  const wBox = $('as-weights-box');
  clear(wBox);
  const tbody = el('tbody');
  for (const [k, w] of Object.entries(a.featureWeights || {})) {
    tbody.appendChild(el('tr', {}, [el('td', {}, [el('code', { textContent: k })]), el('td', { textContent: Number(w).toFixed(3) })]));
  }
  wBox.appendChild(el('table', {}, [el('thead', {}, [el('tr', {}, [el('th', { textContent: 'Signal' }), el('th', { textContent: 'Weight' })])]), tbody]));
}

$('btn-as-undo').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ADAPTIVE_UNDO });
  showToast(res?.ok ? 'Undid last learned rule' : (res?.error || 'Nothing to undo'), !res?.ok);
  refreshAdaptivePanel();
});
$('btn-as-reset').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ADAPTIVE_RESET });
  if (res?.ok) showToast('Adaptive Shield learning data cleared');
  refreshAdaptivePanel();
});

async function refreshCyberDefencePanels() {
  const [chk, perms, secLog] = await Promise.all([
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.RUN_SECURITY_CHECKUP }),
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_PERMISSION_STATUS }),
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_SECURITY_EVENTS }),
  ]);

  const chkBox = $('checkup-list');
  clear(chkBox);
  if (chk?.ok && Array.isArray(chk.checks)) {
    for (const c of chk.checks) {
      chkBox.appendChild(el('div', { className: 'kv-row' }, [
        el('span', { textContent: c.label }),
        el('span', { className: c.ok ? 'oa-pill success' : 'oa-pill warning', textContent: c.ok ? 'On' : 'Check' }),
      ]));
    }
  }

  const pBox = $('perms-list');
  clear(pBox);
  if (perms?.ok && Array.isArray(perms.permissions)) {
    for (const p of perms.permissions) {
      pBox.appendChild(el('div', { className: 'kv-row' }, [
        el('span', { textContent: p.label }),
        el('span', { className: 'oa-pill neutral', textContent: p.supported ? String(p.setting) : 'Unavailable' }),
      ]));
    }
  }

  const sBox = $('security-log-box');
  clear(sBox);
  const events = secLog?.ok && Array.isArray(secLog.events) ? secLog.events : [];
  if (!events.length) {
    sBox.appendChild(el('div', { className: 'empty-state', textContent: 'No security warnings recorded yet.' }));
  } else {
    const tbody = el('tbody');
    for (const ev of events.slice(0, 50)) {
      const cls = ev.severity === 'danger' ? 'oa-pill danger' : ev.severity === 'warn' ? 'oa-pill warning' : 'oa-pill neutral';
      tbody.appendChild(el('tr', {}, [
        el('td', { textContent: ev.title }),
        el('td', {}, [el('span', { className: cls, textContent: ev.severity })]),
        el('td', { textContent: ev.detail }),
        el('td', { textContent: ev.timestamp ? new Date(ev.timestamp).toLocaleString() : '' }),
      ]));
    }
    sBox.appendChild(el('div', { className: 'table-wrap' }, [
      el('table', {}, [
        el('thead', {}, [el('tr', {}, [el('th', { textContent: 'Event' }), el('th', { textContent: 'Level' }), el('th', { textContent: 'Details' }), el('th', { textContent: 'Time' })])]),
        tbody,
      ]),
    ]));
  }
}

$('btn-run-checkup').addEventListener('click', refreshCyberDefencePanels);
$('btn-refresh-perms').addEventListener('click', refreshCyberDefencePanels);
$('btn-clear-sec').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.CLEAR_SECURITY_EVENTS });
  refreshCyberDefencePanels();
  showToast('Security log cleared');
});

$('btn-clean-data').addEventListener('click', async () => {
  if (!$('cl-confirm').checked) {
    return showToast('Please check the confirmation box first.', true);
  }
  const categories = {
    cache: $('cl-cache').checked,
    history: $('cl-history').checked,
    downloads: $('cl-downloads').checked,
    storage: $('cl-storage').checked,
    cookies: $('cl-cookies').checked,
  };
  const res = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.CLEAN_BROWSING_DATA,
    categories,
    range: $('cl-range').value,
    confirmed: true,
  });
  if (!res?.ok) return showToast(res?.error || 'Cleanup failed.', true);
  $('cl-confirm').checked = false;
  refreshCyberDefencePanels();
  showToast('Selected data cleaned (passwords & bookmarks kept)');
});

// Allowlist & Custom rules
$('form-allowlist').addEventListener('submit', async (e) => {
  e.preventDefault();
  const host = normalizeHostname($('input-allow-host').value);
  if (!host) return showToast('Enter a valid website domain (e.g. example.com).', true);
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.TOGGLE_SITE_ALLOWLIST, hostname: host, allow: true });
  if (!res?.ok) return showToast(res?.error, true);
  $('input-allow-host').value = '';
  renderState({ ...latestState, settings: res.settings });
  showToast(`Added ${host}`);
});

$('btn-save-custom').addEventListener('click', async () => {
  const msg = $('custom-rule-msg');
  msg.textContent = '';
  msg.classList.remove('error');
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.UPDATE_CUSTOM_RULES, customRulesText: $('textarea-custom-rules').value });
  if (!res?.ok) {
    msg.classList.add('error');
    msg.textContent = res?.error || 'Validation failed.';
    return showToast('Rejected — active rules unchanged', true);
  }
  msg.textContent = `Applied ${res.appliedCount} rule(s).`;
  showToast('Custom rules applied');
  refreshDiagnostics();
});

$('btn-rollback-custom').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ROLLBACK_CUSTOM_RULES });
  if (!res?.ok) return showToast(res?.error || 'Restore failed.', true);
  $('textarea-custom-rules').value = res.settings.customRulesText || '';
  $('custom-rule-msg').textContent = `Restored ${res.restoredCount} rule(s).`;
  showToast('Restored previous rules');
  refreshDiagnostics();
});

$('btn-clear-dl').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.CLEAR_DOWNLOAD_LOG });
  if (res?.ok) { renderDownloadTable($('download-log-box'), [], 100); renderDownloadTable($('ov-recent-activity'), [], 5); showToast('History cleared'); }
});

$('btn-refresh-diag').addEventListener('click', refreshDiagnostics);
$('btn-reset-stats').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.RESET_STATS });
  if (res?.ok) {
    showToast('Local stats reset');
    const st = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_STATE });
    if (st?.ok) renderState(st);
  }
});

$('btn-export').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.EXPORT_BACKUP });
  if (!res?.ok) return showToast(res?.error || 'Export failed.', true);
  const blob = new Blob([JSON.stringify(res.backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `udaan-shield-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Backup saved');
});

$('input-import').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 1024 * 1024) return showToast('Backup file exceeds 1 MB limit.', true);
  try {
    const parsed = JSON.parse(await file.text());
    const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.IMPORT_BACKUP, backup: parsed });
    if (!res?.ok) return showToast(res?.error || 'Backup rejected.', true);
    renderState({ ...latestState, settings: res.settings });
    refreshDiagnostics();
    showToast('Backup restored');
  } catch {
    showToast('Invalid JSON backup file.', true);
  }
});

async function init() {
  switchView(location.hash.replace(/^#/, '') || 'home');
  renderModules();
  const state = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_STATE });
  if (state?.ok) renderState(state);
  else showToast(state?.error || 'Could not load settings.', true);
  await Promise.all([refreshDiagnostics(), refreshCyberDefencePanels(), refreshAdaptivePanel()]);
}

init();

// src/pages/warning.js — Safe Obsidian Aurora Threat Interstitial (textContent only)
import { MESSAGE_TYPES } from '../shared/constants.js';
import { normalizeHostname } from '../shared/validators.js';

const params = new URLSearchParams(location.search);
const rawHost = params.get('host') || '';
const rawSrc = params.get('src') || 'hagezi-tif';
const safeHost = normalizeHostname(rawHost);

const hostRow = document.getElementById('host-row');
const hostEl = document.getElementById('blocked-host');
const srcEl = document.getElementById('blocked-source');
const statusEl = document.getElementById('status');
const backBtn = document.getElementById('btn-back');
const allowBtn = document.getElementById('btn-allow');

const SOURCE_LABELS = {
  'hagezi-fake': 'UDAAN Threat Shield (Scam & Fake Sites)',
  'hagezi-tif': 'UDAAN Threat Shield (Known Malicious Domain)',
  'hagezi-tif-mini': 'UDAAN Threat Shield (Known Malicious Domain)',
};

if (safeHost) {
  hostEl.textContent = safeHost;
} else {
  hostRow.hidden = true;
  allowBtn.hidden = true;
  statusEl.textContent = 'To trust a packed threat domain, add it under Websites in UDAAN Shield settings.';
}

srcEl.textContent = SOURCE_LABELS[rawSrc] || rawSrc.replace(/[^a-z0-9._ -]/gi, '');

backBtn.addEventListener('click', () => {
  if (history.length > 1) history.back();
  else location.href = 'about:blank';
});

allowBtn.addEventListener('click', async () => {
  if (!safeHost) return;
  allowBtn.disabled = true;
  statusEl.textContent = 'Adding website to your local trusted list…';
  const res = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.ALLOW_SITE_TEMPORARY,
    hostname: safeHost,
  });
  if (res?.ok) location.href = `https://${safeHost}/`;
  else {
    allowBtn.disabled = false;
    statusEl.textContent = res?.error || 'Could not update allowlist.';
  }
});

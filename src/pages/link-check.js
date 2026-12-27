// src/pages/link-check.js — Local-Only Link Inspector UI (zero innerHTML, never auto-visits)
import { assessWebsiteRisk, cleanTrackingUrl } from '../shared/cyber-defence.js';

const params = new URLSearchParams(location.search);
const rawUrl = params.get('url') || '';
const mode = params.get('mode') || 'check';
const preRemoved = (params.get('removed') || '').split(',').filter(Boolean);

const badgeEl = document.getElementById('lc-badge');
const titleEl = document.getElementById('lc-title');
const summaryEl = document.getElementById('lc-summary');
const hostEl = document.getElementById('lc-host');
const urlEl = document.getElementById('lc-url');
const paramsRow = document.getElementById('lc-params-row');
const paramsEl = document.getElementById('lc-params');
const signalsEl = document.getElementById('lc-signals');
const noteEl = document.getElementById('lc-note');
const btnClean = document.getElementById('btn-clean-copy');
const btnOpen = document.getElementById('btn-open-link');
const btnClose = document.getElementById('btn-close');
const statusEl = document.getElementById('lc-status');

let safeDestination = null;
let cleanedCopy = rawUrl;

if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
  badgeEl.className = 'oa-pill warning';
  badgeEl.textContent = 'Invalid link';
  titleEl.textContent = 'Cannot inspect this link';
  summaryEl.textContent = 'Only standard HTTP/HTTPS web links are supported.';
  btnOpen.disabled = true;
} else {
  const cleaned = cleanTrackingUrl(rawUrl);
  cleanedCopy = cleaned.cleanedUrl || rawUrl;
  safeDestination = rawUrl;
  const risk = assessWebsiteRisk({ url: rawUrl });

  hostEl.textContent = risk.hostname;
  urlEl.textContent = mode === 'clean' ? cleanedCopy : rawUrl;

  const removed = preRemoved.length ? preRemoved : cleaned.removedParams;
  if (removed.length > 0) {
    paramsRow.hidden = false;
    paramsEl.textContent = removed.join(', ');
    btnClean.hidden = false;
  }

  if (risk.classification === 'suspicious') {
    badgeEl.className = 'oa-pill warning';
    badgeEl.textContent = 'Suspicious';
    titleEl.textContent = risk.label;
    summaryEl.textContent = risk.summary;
    btnOpen.className = 'oa-btn danger';
    btnOpen.textContent = 'Continue anyway';
    signalsEl.hidden = false;
    for (const s of risk.signals) {
      const li = document.createElement('li');
      li.textContent = s.message;
      signalsEl.appendChild(li);
    }
  } else if (risk.classification === 'known_dangerous') {
    badgeEl.className = 'oa-pill danger';
    badgeEl.textContent = 'Known danger';
    titleEl.textContent = risk.label;
    summaryEl.textContent = risk.summary;
    btnOpen.className = 'oa-btn danger';
    btnOpen.textContent = 'Continue anyway';
  } else {
    badgeEl.className = 'oa-pill success';
    badgeEl.textContent = mode === 'clean' ? 'Link cleaned' : 'No known threats';
    titleEl.textContent = mode === 'clean' ? 'Tracking link cleaned' : risk.label;
    summaryEl.textContent = mode === 'clean'
      ? (removed.length ? `Removed ${removed.length} tracking tag(s) locally.` : 'No tracking tags were found in this link.')
      : risk.summary;
    if (mode === 'clean') btnClean.hidden = false;
  }
  noteEl.textContent = risk.disclaimer;
}

btnClean.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(cleanedCopy);
    statusEl.textContent = 'Clean link copied to clipboard.';
  } catch {
    statusEl.textContent = 'Copy manually from the address box above.';
  }
});

btnOpen.addEventListener('click', () => {
  if (safeDestination) location.href = cleanedCopy || safeDestination;
});

btnClose.addEventListener('click', () => window.close());

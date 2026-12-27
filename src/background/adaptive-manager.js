// src/background/adaptive-manager.js — UDAAN Shield 2.0 RC
// Bounded, versioned, mutex-serialized local storage manager for Adaptive Shield.
// Zero telemetry, zero external requests, zero cloud backend.

import {
  ADAPTIVE_VERSION,
  applyUserFeedback,
  createDefaultAdaptiveState,
  processObservation,
  pruneExpiredAdaptiveRules,
  undoLastLearnedRule,
} from '../shared/adaptive-shield.js';
import { normalizeHostname } from '../shared/validators.js';

const STORAGE_KEY = 'adaptiveState';
let writeChain = Promise.resolve();

function serialize(fn) {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(() => undefined, () => undefined);
  return next;
}

export async function getAdaptiveState() {
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const raw = data[STORAGE_KEY];
    if (!raw || typeof raw !== 'object' || raw.version !== ADAPTIVE_VERSION) {
      return createDefaultAdaptiveState();
    }
    const base = createDefaultAdaptiveState();
    const { state } = pruneExpiredAdaptiveRules({
      ...base,
      ...raw,
      featureWeights: { ...base.featureWeights, ...(raw.featureWeights || {}) },
      stats: { ...base.stats, ...(raw.stats || {}) },
      observations: Array.isArray(raw.observations) ? raw.observations : [],
      learnedRules: Array.isArray(raw.learnedRules) ? raw.learnedRules : [],
      candidates: Array.isArray(raw.candidates) ? raw.candidates : [],
      suppressedSignatures: Array.isArray(raw.suppressedSignatures) ? raw.suppressedSignatures : [],
      disabledSites: Array.isArray(raw.disabledSites) ? raw.disabledSites : [],
      undoStack: Array.isArray(raw.undoStack) ? raw.undoStack : [],
    });
    return state;
  } catch {
    return createDefaultAdaptiveState();
  }
}

async function saveAdaptiveState(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  return state;
}

export function recordAdaptiveObservation(payload, { autoApplyHigh = true } = {}) {
  return serialize(async () => {
    const cur = await getAdaptiveState();
    const res = processObservation(cur, payload, { autoApplyHigh });
    await saveAdaptiveState(res.state);
    return { ok: true, action: res.action, reason: res.reason, rule: res.rule, classification: res.classification, state: res.state };
  });
}

export function recordAdaptiveFeedback(payload) {
  return serialize(async () => {
    const cur = await getAdaptiveState();
    const res = applyUserFeedback(cur, payload);
    if (res.ok) await saveAdaptiveState(res.state);
    return res;
  });
}

export function undoAdaptiveRule() {
  return serialize(async () => {
    const cur = await getAdaptiveState();
    const res = undoLastLearnedRule(cur);
    if (res.ok) await saveAdaptiveState(res.state);
    return res;
  });
}

export function deleteAdaptiveRule(ruleId) {
  return serialize(async () => {
    const cur = await getAdaptiveState();
    cur.learnedRules = cur.learnedRules.filter((r) => r.id !== ruleId);
    cur.candidates = cur.candidates.filter((c) => c.id !== ruleId);
    cur.lastUpdated = new Date().toISOString();
    await saveAdaptiveState(cur);
    return { ok: true, state: cur };
  });
}

export function promoteAdaptiveCandidate(candidateId) {
  return serialize(async () => {
    const cur = await getAdaptiveState();
    const cand = cur.candidates.find((c) => c.id === candidateId);
    if (!cand) return { ok: false, error: 'Candidate rule not found.' };
    const res = applyUserFeedback(cur, {
      siteHost: cand.siteHost,
      selector: cand.selector,
      selectorShape: cand.selector,
      features: Object.fromEntries((cand.features || []).map((f) => [f, true])),
      label: 'ad',
    });
    if (res.ok) await saveAdaptiveState(res.state);
    return res;
  });
}

export function toggleAdaptiveSite(hostname, enabled) {
  return serialize(async () => {
    const host = normalizeHostname(hostname);
    if (!host) return { ok: false, error: 'Invalid website hostname.' };
    const cur = await getAdaptiveState();
    cur.disabledSites = cur.disabledSites.filter((h) => h !== host);
    if (!enabled) cur.disabledSites.push(host);
    cur.disabledSites.sort();
    cur.lastUpdated = new Date().toISOString();
    await saveAdaptiveState(cur);
    return { ok: true, state: cur };
  });
}

export function resetAdaptiveState() {
  return serialize(async () => {
    const fresh = createDefaultAdaptiveState();
    await saveAdaptiveState(fresh);
    return { ok: true, state: fresh };
  });
}

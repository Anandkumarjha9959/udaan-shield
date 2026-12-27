// src/shared/adaptive-shield.js — UDAAN Shield 2.0 Release Candidate
// Lightweight, explainable, privacy-preserving INCREMENTAL ONLINE LEARNING engine.
//
// WHAT IS ADAPTIVE (learned locally from validated observations & user feedback):
//   - Online L2-regularized perceptron feature weights (`featureWeights`)
//   - Confirmed/rejected per-signature evidence counters
//   - Dynamic confidence promotion & rollback of website-scoped cosmetic rules
//
// WHAT IS DETERMINISTIC (safety rails — never overridden by learning):
//   - Never classifies solely by dimensions, filename, position, or a single keyword
//   - Essential UI / auth / payment / video player / accessibility protection gates
//   - Selector sanitization, specificity bounds, TTL expiration, and anti-poisoning caps
//   - Zero page text, credentials, cookies, form values, or full URLs ever stored
//
// Note: Confidence bands (low / medium / high) are uncalibrated operational tiers,
// NOT scientifically calibrated probabilities.

import { isSafeCssSelector, normalizeHostname } from './validators.js';

export const ADAPTIVE_VERSION = 1;

export const ADAPTIVE_LIMITS = Object.freeze({
  MAX_OBSERVATIONS: 500,
  MAX_LEARNED_RULES: 200,
  MAX_CANDIDATE_RULES: 100,
  MAX_SUPPRESSED: 300,
  MAX_UNDO: 20,
  MAX_WEIGHT_KEYS: 250,
  DEFAULT_RULE_TTL_DAYS: 30,
  MIN_INDEPENDENT_SIGNALS: 2,
  MEDIUM_THRESHOLD: 1.15,
  HIGH_THRESHOLD: 2.15,
  LEARNING_RATE_USER: 0.45,
  LEARNING_RATE_OBS: 0.14,
  WEIGHT_DECAY: 0.02,
  MAX_ABS_WEIGHT: 4.0,
  MAX_SHADOW_MATCHES: 8,
});

// Compact, non-sensitive structural feature priors (adjustable by incremental learning)
export const INITIAL_FEATURE_WEIGHTS = Object.freeze({
  attr_ad_token: 0.72,
  container_ad_struct: 0.78,
  sponsored_label: 0.65,
  iframe_ad_shape: 0.70,
  third_party_ad_rel: 0.68,
  dynamic_insert: 0.35,
  placeholder_shape: 0.52,
  repeated_slot_shape: 0.40,
  promo_overlay: 0.58,
  yt_promo_slot: 0.80,
  // Negative safety priors (strongly deter false positives)
  is_auth_or_payment: -3.5,
  is_video_player: -3.5,
  is_nav_or_essential: -3.0,
  is_download_control: -2.2,
});

const ALLOWED_FEATURE_KEYS = new Set(Object.keys(INITIAL_FEATURE_WEIGHTS));

const PROTECTED_SELECTOR_RE = /^(?:html|body|head|main|nav|header|footer|form|input|textarea|select|button|a|video|audio|canvas|svg|iframe|div|span|section|article|aside|p|img|ul|ol|li|table|tr|td|h[1-6]|\[role=["']?(?:dialog|navigation|main|banner|search|form|textbox)["']?\]|#movie_player|\.html5-video-player|\.ytp-chrome-bottom|\.ytp-right-controls)$/i;
const PROTECTED_TAG_PREFIX_RE = /^(?:html|body|head|main|nav|header|footer|form|input|textarea|select|video|audio)\b(?!\.|#)/i;

export function createDefaultAdaptiveState() {
  return {
    version: ADAPTIVE_VERSION,
    featureWeights: { ...INITIAL_FEATURE_WEIGHTS },
    observations: [],
    learnedRules: [], // active high-confidence reversible rules
    candidates: [], // medium-confidence awaiting optional confirmation
    suppressedSignatures: [], // user-rejected / false-positive signatures
    disabledSites: [], // per-site learning opt-out
    undoStack: [], // reversible rollback stack
    stats: {
      observationsRecorded: 0,
      userConfirmations: 0,
      falsePositivesReported: 0,
      autoPromoted: 0,
      poisoningRejected: 0,
      expiredRemoved: 0,
    },
    lastUpdated: null,
  };
}

/**
 * Extracts ONLY non-sensitive boolean/structural features from an observable signal descriptor.
 * Drops any unexpected keys (never accepts page text, credentials, form values, or full URLs).
 */
export function sanitizeFeatures(rawFeatures) {
  if (!rawFeatures || typeof rawFeatures !== 'object' || Array.isArray(rawFeatures)) {
    return { features: [], independentAdSignals: 0, protectedSignal: false };
  }
  const active = [];
  let independentAdSignals = 0;
  let protectedSignal = false;

  for (const key of Object.keys(rawFeatures)) {
    if (!ALLOWED_FEATURE_KEYS.has(key)) continue;
    if (!rawFeatures[key]) continue;
    active.push(key);
    if (key.startsWith('is_')) protectedSignal = true;
    else independentAdSignals += 1;
  }

  return { features: active, independentAdSignals, protectedSignal };
}

/**
 * Builds a compact, stable signature string that does not leak page content or full URLs.
 */
export function buildPatternSignature({ siteHost, selectorShape, features }) {
  const host = normalizeHostname(siteHost) || 'unknown';
  const featKey = [...(features || [])].filter((f) => !f.startsWith('is_')).sort().join('|');
  const shape = String(selectorShape || '').trim().toLowerCase().slice(0, 64);
  return `${host}::${shape}::${featKey}`;
}

/**
 * Static/DOM shadow evaluation before promoting any rule.
 * Clearly labeled as SIMULATED screening — cannot guarantee zero breakage on every dynamic page.
 */
export function shadowEvaluateCandidate({
  selector,
  siteHost,
  matchCount = 1,
  touchesEssentialUi = false,
  touchesFormOrAuth = false,
  touchesVideoPlayer = false,
  touchesNavigation = false,
  suppressedSignatures = [],
  signature = '',
}) {
  const issues = [];
  const cleanHost = normalizeHostname(siteHost);
  const cleanSel = typeof selector === 'string' ? selector.trim() : '';

  if (!cleanHost) issues.push('Missing or invalid website hostname.');
  if (!cleanSel || !isSafeCssSelector(cleanSel)) issues.push('Selector failed CSS safety validation.');
  if (PROTECTED_SELECTOR_RE.test(cleanSel) || PROTECTED_TAG_PREFIX_RE.test(cleanSel)) {
    issues.push('Selector is too broad or targets a protected HTML landmark/control.');
  }
  if (cleanSel === '*' || cleanSel.length < 3) issues.push('Selector lacks sufficient specificity.');
  if (matchCount > ADAPTIVE_LIMITS.MAX_SHADOW_MATCHES) {
    issues.push(`Selector matches too many elements (${matchCount} > ${ADAPTIVE_LIMITS.MAX_SHADOW_MATCHES}).`);
  }
  if (touchesEssentialUi) issues.push('Element overlaps essential application UI.');
  if (touchesFormOrAuth) issues.push('Element overlaps login, authentication, or payment form controls.');
  if (touchesVideoPlayer) issues.push('Element overlaps primary video player or playback controls.');
  if (touchesNavigation) issues.push('Element overlaps site navigation or accessibility landmark.');
  if (signature && suppressedSignatures.includes(signature)) {
    issues.push('Pattern was previously suppressed by user feedback.');
  }

  return {
    safe: issues.length === 0,
    simulatedOnly: true,
    issues,
  };
}

/**
 * Evaluates an observation using the current incremental feature weights.
 * Returns raw score (NOT a calibrated probability) and operational tier: low | medium | high.
 */
export function classifyObservation(state, rawFeatures) {
  const { features, independentAdSignals, protectedSignal } = sanitizeFeatures(rawFeatures);
  const weights = state?.featureWeights || INITIAL_FEATURE_WEIGHTS;

  let score = 0;
  const contributions = [];
  for (const key of features) {
    const w = Number(weights[key] ?? INITIAL_FEATURE_WEIGHTS[key] ?? 0);
    score += w;
    contributions.push({ feature: key, weight: Number(w.toFixed(3)) });
  }
  score = Number(score.toFixed(3));

  // Hard deterministic rules: never block protected elements or single-signal elements
  let tier = 'low';
  if (protectedSignal || independentAdSignals < ADAPTIVE_LIMITS.MIN_INDEPENDENT_SIGNALS) {
    tier = 'low';
  } else if (score >= ADAPTIVE_LIMITS.HIGH_THRESHOLD) {
    tier = 'high';
  } else if (score >= ADAPTIVE_LIMITS.MEDIUM_THRESHOLD) {
    tier = 'medium';
  }

  return {
    tier,
    score,
    calibratedProbability: false,
    independentAdSignals,
    protectedSignal,
    features,
    contributions,
  };
}

function clampWeight(v) {
  return Number(Math.max(-ADAPTIVE_LIMITS.MAX_ABS_WEIGHT, Math.min(ADAPTIVE_LIMITS.MAX_ABS_WEIGHT, v)).toFixed(4));
}

/**
 * Incremental online weight update (L2-decayed perceptron step).
 * label: +1 (confirmed ad) | -1 (not an ad / false positive)
 */
export function updateWeightsIncremental(state, features, label, { isUserFeedback = false } = {}) {
  const lr = isUserFeedback ? ADAPTIVE_LIMITS.LEARNING_RATE_USER : ADAPTIVE_LIMITS.LEARNING_RATE_OBS;
  const weights = { ...(state.featureWeights || INITIAL_FEATURE_WEIGHTS) };
  const target = label >= 0 ? 1 : -1;

  for (const key of features) {
    if (!ALLOWED_FEATURE_KEYS.has(key) || key.startsWith('is_')) continue;
    const cur = Number(weights[key] ?? INITIAL_FEATURE_WEIGHTS[key] ?? 0);
    const decayed = cur * (1 - ADAPTIVE_LIMITS.WEIGHT_DECAY);
    weights[key] = clampWeight(decayed + lr * target);
  }

  return weights;
}

/**
 * Records a local observation safely, enforces anti-poisoning checks, updates incremental
 * weights only when corroborated, runs Shadow Evaluation, and proposes/promotes narrow rules.
 */
export function processObservation(stateInput, payload, { nowMs = Date.now(), autoApplyHigh = true } = {}) {
  const state = structuredClone(stateInput || createDefaultAdaptiveState());
  const siteHost = normalizeHostname(payload?.siteHost);
  if (!siteHost) {
    state.stats.poisoningRejected += 1;
    return { state, action: 'rejected', reason: 'Invalid hostname' };
  }
  if (state.disabledSites.includes(siteHost)) {
    return { state, action: 'skipped', reason: 'Learning disabled for this website' };
  }

  const selector = typeof payload?.selector === 'string' ? payload.selector.trim() : '';
  const evalRes = classifyObservation(state, payload?.features);
  const signature = buildPatternSignature({ siteHost, selectorShape: payload?.selectorShape || selector, features: evalRes.features });

  if (state.suppressedSignatures.includes(signature)) {
    return { state, action: 'suppressed', reason: 'Previously rejected by user', classification: evalRes };
  }

  // Anti-poisoning: require >= 2 independent signals and reject protected elements
  if (evalRes.protectedSignal || evalRes.independentAdSignals < ADAPTIVE_LIMITS.MIN_INDEPENDENT_SIGNALS) {
    state.stats.poisoningRejected += 1;
    return { state, action: 'observe_only', reason: 'Insufficient independent signals or protected UI', classification: evalRes };
  }

  // Record compact observation (bounded ring buffer)
  state.observations.unshift({
    siteHost,
    signature,
    features: evalRes.features,
    selectorShape: String(payload?.selectorShape || selector).slice(0, 64),
    score: evalRes.score,
    timestamp: nowMs,
  });
  if (state.observations.length > ADAPTIVE_LIMITS.MAX_OBSERVATIONS) {
    state.observations.length = ADAPTIVE_LIMITS.MAX_OBSERVATIONS;
  }
  state.stats.observationsRecorded += 1;

  // Count repeated observations of the same structural signature
  const seenCount = state.observations.filter((o) => o.signature === signature).length;

  // Only reinforce weights automatically after corroboration (seen >= 2)
  if (seenCount >= 2) {
    state.featureWeights = updateWeightsIncremental(state, evalRes.features, +1, { isUserFeedback: false });
  }

  // Re-score after incremental update
  const postEval = classifyObservation(state, payload?.features);

  const shadow = shadowEvaluateCandidate({
    selector,
    siteHost,
    matchCount: Number(payload?.matchCount) || 1,
    touchesEssentialUi: Boolean(payload?.touchesEssentialUi),
    touchesFormOrAuth: Boolean(payload?.touchesFormOrAuth),
    touchesVideoPlayer: Boolean(payload?.touchesVideoPlayer),
    touchesNavigation: Boolean(payload?.touchesNavigation),
    suppressedSignatures: state.suppressedSignatures,
    signature,
  });

  state.lastUpdated = new Date(nowMs).toISOString();

  if (!shadow.safe) {
    return { state, action: 'observe_only', reason: shadow.issues[0], classification: postEval, shadow };
  }

  // Check if rule already exists
  if (state.learnedRules.some((r) => r.siteHost === siteHost && r.selector === selector)) {
    const existing = state.learnedRules.find((r) => r.siteHost === siteHost && r.selector === selector);
    existing.hits = (existing.hits || 0) + 1;
    existing.lastSeenAt = nowMs;
    return { state, action: 'already_active', rule: existing, classification: postEval, shadow };
  }

  const expiresAt = nowMs + ADAPTIVE_LIMITS.DEFAULT_RULE_TTL_DAYS * 24 * 60 * 60 * 1000;

  if (autoApplyHigh && postEval.tier === 'high' && seenCount >= 2) {
    const rule = {
      id: `as_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      siteHost,
      selector,
      signature,
      features: postEval.features,
      source: 'adaptive_auto',
      confidenceTier: 'high',
      score: postEval.score,
      createdAt: nowMs,
      lastSeenAt: nowMs,
      expiresAt,
      hits: 1,
    };
    state.learnedRules.unshift(rule);
    if (state.learnedRules.length > ADAPTIVE_LIMITS.MAX_LEARNED_RULES) {
      state.learnedRules.length = ADAPTIVE_LIMITS.MAX_LEARNED_RULES;
    }
    state.candidates = state.candidates.filter((c) => !(c.siteHost === siteHost && c.selector === selector));
    state.undoStack.unshift({ type: 'add_rule', ruleId: rule.id, siteHost, selector, signature, timestamp: nowMs });
    if (state.undoStack.length > ADAPTIVE_LIMITS.MAX_UNDO) state.undoStack.length = ADAPTIVE_LIMITS.MAX_UNDO;
    state.stats.autoPromoted += 1;
    return { state, action: 'promoted', rule, classification: postEval, shadow };
  }

  if (postEval.tier === 'medium' || (postEval.tier === 'high' && seenCount < 2)) {
    if (!state.candidates.some((c) => c.siteHost === siteHost && c.selector === selector)) {
      state.candidates.unshift({
        id: `cand_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
        siteHost,
        selector,
        signature,
        features: postEval.features,
        confidenceTier: postEval.tier,
        score: postEval.score,
        seenCount,
        createdAt: nowMs,
        expiresAt,
      });
      if (state.candidates.length > ADAPTIVE_LIMITS.MAX_CANDIDATE_RULES) {
        state.candidates.length = ADAPTIVE_LIMITS.MAX_CANDIDATE_RULES;
      }
    }
    return { state, action: 'candidate', classification: postEval, shadow };
  }

  return { state, action: 'observe_only', classification: postEval, shadow };
}

/**
 * Applies explicit user feedback ("This is an ad" / "This is not an ad")
 * and genuinely shifts incremental feature weights for future unseen patterns.
 */
export function applyUserFeedback(stateInput, { siteHost, selector, selectorShape, features, label, nowMs = Date.now() }) {
  const state = structuredClone(stateInput || createDefaultAdaptiveState());
  const cleanHost = normalizeHostname(siteHost);
  if (!cleanHost) return { ok: false, error: 'Invalid website hostname.', state };

  const sanitized = sanitizeFeatures(features);
  const signature = buildPatternSignature({ siteHost: cleanHost, selectorShape: selectorShape || selector, features: sanitized.features });

  if (label === 'ad') {
    const shadow = shadowEvaluateCandidate({
      selector,
      siteHost: cleanHost,
      matchCount: 1,
      suppressedSignatures: [],
      signature,
    });
    if (!shadow.safe) return { ok: false, error: shadow.issues[0], state };

    // Remove suppression if user explicitly re-confirmed
    state.suppressedSignatures = state.suppressedSignatures.filter((s) => s !== signature);
    state.featureWeights = updateWeightsIncremental(state, sanitized.features, +1, { isUserFeedback: true });
    state.stats.userConfirmations += 1;

    const existing = state.learnedRules.find((r) => r.siteHost === cleanHost && r.selector === selector);
    if (!existing) {
      const rule = {
        id: `as_u_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
        siteHost: cleanHost,
        selector: String(selector).trim(),
        signature,
        features: sanitized.features,
        source: 'user_confirmed',
        confidenceTier: 'high',
        score: classifyObservation(state, features).score,
        createdAt: nowMs,
        lastSeenAt: nowMs,
        expiresAt: nowMs + ADAPTIVE_LIMITS.DEFAULT_RULE_TTL_DAYS * 24 * 60 * 60 * 1000,
        hits: 1,
      };
      state.learnedRules.unshift(rule);
      if (state.learnedRules.length > ADAPTIVE_LIMITS.MAX_LEARNED_RULES) {
        state.learnedRules.length = ADAPTIVE_LIMITS.MAX_LEARNED_RULES;
      }
      state.undoStack.unshift({ type: 'add_rule', ruleId: rule.id, siteHost: cleanHost, selector: rule.selector, signature, timestamp: nowMs });
      if (state.undoStack.length > ADAPTIVE_LIMITS.MAX_UNDO) state.undoStack.length = ADAPTIVE_LIMITS.MAX_UNDO;
    }
    state.candidates = state.candidates.filter((c) => !(c.siteHost === cleanHost && c.selector === selector));
    state.lastUpdated = new Date(nowMs).toISOString();
    return { ok: true, state, label: 'ad', signature };
  }

  if (label === 'not_ad') {
    state.featureWeights = updateWeightsIncremental(state, sanitized.features, -1, { isUserFeedback: true });
    state.stats.falsePositivesReported += 1;
    if (!state.suppressedSignatures.includes(signature)) {
      state.suppressedSignatures.unshift(signature);
      if (state.suppressedSignatures.length > ADAPTIVE_LIMITS.MAX_SUPPRESSED) {
        state.suppressedSignatures.length = ADAPTIVE_LIMITS.MAX_SUPPRESSED;
      }
    }
    state.learnedRules = state.learnedRules.filter((r) => !(r.siteHost === cleanHost && (r.selector === selector || r.signature === signature)));
    state.candidates = state.candidates.filter((c) => !(c.siteHost === cleanHost && (c.selector === selector || c.signature === signature)));
    state.lastUpdated = new Date(nowMs).toISOString();
    return { ok: true, state, label: 'not_ad', signature };
  }

  return { ok: false, error: 'label must be "ad" or "not_ad".', state };
}

export function undoLastLearnedRule(stateInput) {
  const state = structuredClone(stateInput || createDefaultAdaptiveState());
  const top = state.undoStack.shift();
  if (!top) return { ok: false, error: 'No recent learned rule to undo.', state };
  state.learnedRules = state.learnedRules.filter((r) => r.id !== top.ruleId);
  state.lastUpdated = new Date().toISOString();
  return { ok: true, state, undone: top };
}

export function pruneExpiredAdaptiveRules(stateInput, nowMs = Date.now()) {
  const state = structuredClone(stateInput || createDefaultAdaptiveState());
  const beforeRules = state.learnedRules.length;
  const beforeCands = state.candidates.length;
  state.learnedRules = state.learnedRules.filter((r) => r.source === 'user_confirmed' || !r.expiresAt || r.expiresAt > nowMs);
  state.candidates = state.candidates.filter((c) => !c.expiresAt || c.expiresAt > nowMs);
  const removed = (beforeRules - state.learnedRules.length) + (beforeCands - state.candidates.length);
  state.stats.expiredRemoved += removed;
  return { state, removed };
}

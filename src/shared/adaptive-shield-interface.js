// src/shared/adaptive-shield-interface.js — UDAAN Shield 1.4
// Architectural interfaces ONLY for the planned local Adaptive Shield engine (NOT active in 1.4.0).
// Enforces constrained, explainable, reversible, local-only rule proposals without sensitive data.

export const ADAPTIVE_LIMITS = Object.freeze({
  MAX_OBSERVATIONS: 500,
  MAX_CANDIDATE_RULES: 200,
  DEFAULT_RULE_TTL_DAYS: 30,
  MIN_CONFIDENCE_TO_PROPOSE: 0.75,
  MIN_OBSERVATIONS_TO_PROPOSE: 3,
});

/**
 * Validates a future non-sensitive local ad-pattern observation record.
 * Rejects full URLs, query values, credentials, form inputs, and page text.
 */
export function validateObservationRecord(obs) {
  if (!obs || typeof obs !== 'object') return { ok: false, error: 'Observation must be an object.' };
  const allowedKeys = new Set(['siteHost', 'targetHost', 'resourceType', 'selectorShape', 'timestamp', 'patternKind']);
  for (const k of Object.keys(obs)) {
    if (!allowedKeys.has(k)) return { ok: false, error: `Disallowed field in observation: ${k}` };
  }
  if (typeof obs.siteHost !== 'string' || !obs.siteHost) return { ok: false, error: 'Missing siteHost.' };
  if (obs.selectorShape && String(obs.selectorShape).length > 120) return { ok: false, error: 'selectorShape too long.' };
  return { ok: true };
}

/**
 * Contract stub for future Adaptive Shield implementation.
 * Always reports inactive in v1.4.0.
 */
export const ADAPTIVE_SHIELD_CONTRACT = Object.freeze({
  active: false,
  version: 'draft-1.4',
  capabilities: Object.freeze([
    'local_observations',
    'candidate_rules',
    'confidence_assessment',
    'user_feedback',
    'false_positive_reporting',
    'rule_expiration',
    'rule_rollback',
    'per_site_learning',
    'learning_data_management',
    'resource_usage_limits',
  ]),
});

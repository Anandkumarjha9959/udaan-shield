// src/background/dnr-manager.js — UDAAN Shield 1.2
// Atomic Chrome declarativeNetRequest orchestrator supporting profiles, per-site overrides,
// quick-fixes updater ID range, and safe rollback snapshots.

import {
  DYNAMIC_ID_RANGES,
  LIMITS,
  RULESET_IDS,
} from '../shared/constants.js';
import { normalizeHostname, parseAndValidateCustomRules } from '../shared/validators.js';

function isInRange(id, start, end) {
  return id >= start && id <= end;
}

export function buildAllowlistRules(allowlist) {
  const rules = [];
  let id = DYNAMIC_ID_RANGES.ALLOWLIST_START;
  for (const raw of allowlist || []) {
    const host = normalizeHostname(raw);
    if (!host) continue;
    if (id > DYNAMIC_ID_RANGES.ALLOWLIST_END) break;
    rules.push({
      id: id++,
      priority: 1000,
      action: { type: 'allowAllRequests' },
      condition: {
        requestDomains: [host],
        resourceTypes: ['main_frame'],
      },
    });
  }
  return rules;
}

export function buildPauseRules(pausedUntil) {
  if (!pausedUntil || pausedUntil <= Date.now()) return [];
  return [
    {
      id: DYNAMIC_ID_RANGES.PAUSE_START,
      priority: 10000,
      action: { type: 'allowAllRequests' },
      condition: { resourceTypes: ['main_frame'] },
    },
  ];
}

export async function syncStaticRulesets(settings) {
  const enableRulesetIds = [];
  const disableRulesetIds = [];
  const isPaused = settings.pausedUntil > Date.now();
  const active = settings.enabled && !isPaused;

  for (const id of Object.values(RULESET_IDS)) {
    if (id === RULESET_IDS.YOUTUBE_ADS) {
      if (active && settings.youtubeEnabled !== false) enableRulesetIds.push(id);
      else disableRulesetIds.push(id);
    } else if (active && settings.rulesets?.[id] === true) {
      enableRulesetIds.push(id);
    } else {
      disableRulesetIds.push(id);
    }
  }

  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds,
    disableRulesetIds,
  });

  if (typeof chrome.declarativeNetRequest.setExtensionActionOptions === 'function') {
    await chrome.declarativeNetRequest.setExtensionActionOptions({
      displayActionCountAsBadgeText: settings.showBadgeCount !== false && active,
    });
  }
}

/**
 * Atomically replace allowlist + custom + pause dynamic rules.
 * Preserves quick-fix rules (26000–28999) managed by filter-updater.js!
 */
export async function syncDynamicRulesAtomic(settings, explicitCustomRules = null) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing
    .filter(
      (r) =>
        isInRange(r.id, DYNAMIC_ID_RANGES.ALLOWLIST_START, DYNAMIC_ID_RANGES.ALLOWLIST_END) ||
        isInRange(r.id, DYNAMIC_ID_RANGES.CUSTOM_START, DYNAMIC_ID_RANGES.CUSTOM_END) ||
        isInRange(r.id, DYNAMIC_ID_RANGES.PAUSE_START, DYNAMIC_ID_RANGES.PAUSE_END)
    )
    .map((r) => r.id);

  let customRules = explicitCustomRules;
  if (customRules === null) {
    const parsed = parseAndValidateCustomRules(settings.customRulesText || '');
    if (!parsed.ok) {
      throw new Error(`Custom rule validation failed: ${parsed.errors[0]}`);
    }
    customRules = parsed.rules;
  }

  const allowlistRules = buildAllowlistRules(settings.allowlist);
  const pauseRules = settings.enabled ? buildPauseRules(settings.pausedUntil) : [];
  const addRules = [...allowlistRules, ...customRules, ...pauseRules];

  if (addRules.length > LIMITS.MAX_DYNAMIC_SAFE_RULES) {
    throw new Error(`Dynamic rule budget exceeded: ${addRules.length} > ${LIMITS.MAX_DYNAMIC_SAFE_RULES}`);
  }

  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  return {
    allowlistCount: allowlistRules.length,
    customCount: customRules.length,
    paused: pauseRules.length > 0,
  };
}

/**
 * Atomically replace ONLY the quick-fix ruleset range (26000–28999).
 */
export async function replaceQuickFixRulesAtomic(newRules) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing
    .filter((r) => isInRange(r.id, DYNAMIC_ID_RANGES.QUICKFIX_START, DYNAMIC_ID_RANGES.QUICKFIX_END))
    .map((r) => r.id);

  if (newRules.length > LIMITS.QUICKFIX_MAX_RULES) {
    throw new Error(`Quick-fix rule budget exceeded: ${newRules.length} > ${LIMITS.QUICKFIX_MAX_RULES}`);
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules: newRules,
  });
}

export async function getDnrDiagnostics() {
  const [availableStatic, enabledRulesets, dynamicRules] = await Promise.all([
    chrome.declarativeNetRequest.getAvailableStaticRuleCount(),
    chrome.declarativeNetRequest.getEnabledRulesets(),
    chrome.declarativeNetRequest.getDynamicRules(),
  ]);

  let safeDynamic = 0;
  let unsafeDynamic = 0;
  let regexDynamic = 0;
  for (const r of dynamicRules) {
    if (r.action?.type === 'redirect' || r.action?.type === 'modifyHeaders') unsafeDynamic += 1;
    else safeDynamic += 1;
    if (r.condition?.regexFilter) regexDynamic += 1;
  }

  return {
    availableStaticRuleCount: availableStatic,
    guaranteedStaticBudget: LIMITS.GUARANTEED_STATIC_RULES,
    enabledRulesets,
    dynamicRulesTotal: dynamicRules.length,
    dynamicSafe: safeDynamic,
    dynamicSafeMax: LIMITS.MAX_DYNAMIC_SAFE_RULES,
    dynamicUnsafe: unsafeDynamic,
    dynamicUnsafeMax: LIMITS.MAX_DYNAMIC_UNSAFE_RULES,
    dynamicRegex: regexDynamic,
    dynamicRegexMax: 1000,
    onRuleMatchedDebugAvailable: Boolean(chrome.declarativeNetRequest.onRuleMatchedDebug),
  };
}

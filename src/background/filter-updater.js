// src/background/filter-updater.js — UDAAN Shield 1.4
// MV3-compliant declarative-data-only filter & threat-intelligence updater.
// - Never fetches or executes remote JS.
// - Uses verified, keyless, GPL-3.0-compatible HTTPS sources ONLY:
//     1) uBlock Origin Privacy Filters (GPL-3.0)
//     2) PhishDestroy Destroylist (MIT License — GPL-3.0 compatible)
// - Excludes OpenPhish Community (non-commercial restriction) and URLhaus legacy keyless (HTTP 410).
// - Bounded retries (max 2), payload size cap, HTML rejection, deduplication, atomic DNR apply & rollback.

import { DYNAMIC_ID_RANGES, LIMITS } from '../shared/constants.js';
import { replaceQuickFixRulesAtomic } from './dnr-manager.js';

export const UPDATE_SOURCES = Object.freeze([
  {
    id: 'uassets-quick-fixes',
    label: 'uBlock Origin Privacy Filters (GPL-3.0)',
    kind: 'abp',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt',
  },
  {
    id: 'phishdestroy-list',
    label: 'PhishDestroy Destroylist (MIT)',
    kind: 'domains',
    url: 'https://raw.githubusercontent.com/phishdestroy/destroylist/main/list.txt',
  },
]);

const SIMPLE_DOMAIN_RE = /^\|\|([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]+)+)\^(?:\$(third-party|3p))?$/i;
const PLAIN_DOMAIN_RE = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]+)+)$/i;

export function parseQuickFixTextToRules(text, maxRules = LIMITS.QUICKFIX_MAX_RULES) {
  const globalDomains = new Set();
  const thirdPartyDomains = new Set();

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('!') || line.startsWith('#') || line.startsWith('[')) continue;
    const m = line.match(SIMPLE_DOMAIN_RE);
    if (m) {
      const domain = m[1].toLowerCase();
      if (m[2]) thirdPartyDomains.add(domain);
      else globalDomains.add(domain);
      continue;
    }
    const p = line.match(PLAIN_DOMAIN_RE);
    if (p) globalDomains.add(p[1].toLowerCase());
  }

  const rules = [];
  let nextId = DYNAMIC_ID_RANGES.QUICKFIX_START;

  const pack = (domainsSet, domainType) => {
    const sorted = [...domainsSet].sort();
    for (let i = 0; i < sorted.length && rules.length < maxRules; i += 500) {
      const cond = { requestDomains: sorted.slice(i, i + 500) };
      if (domainType) cond.domainType = domainType;
      rules.push({
        id: nextId++,
        priority: 2,
        action: { type: 'block' },
        condition: cond,
      });
    }
  };

  pack(thirdPartyDomains, 'thirdParty');
  pack(globalDomains, null);

  return {
    rules,
    domainCount: globalDomains.size + thirdPartyDomains.size,
  };
}

async function fetchValidatedText(src, maxAttempts = 2) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(src.url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const txt = await res.text();
      if (!txt || txt.length > 5 * 1024 * 1024) throw new Error('Invalid or oversized payload');
      if (/^\s*<!doctype|^\s*<html/i.test(txt)) throw new Error('Returned HTML instead of list text');
      return { ok: true, text: txt };
    } catch (err) {
      lastErr = err;
    }
  }
  return { ok: false, error: `${src.label}: ${lastErr?.message || 'network unavailable'}` };
}

export async function runDeclarativeFilterUpdate() {
  const prev = await chrome.storage.local.get('lastGoodQuickFixes');
  const previousRules = Array.isArray(prev.lastGoodQuickFixes) ? prev.lastGoodQuickFixes : [];

  try {
    const collected = [];
    const warnings = [];
    for (const src of UPDATE_SOURCES) {
      const out = await fetchValidatedText(src, 2);
      if (out.ok) collected.push(out.text);
      else warnings.push(out.error);
    }

    if (collected.length === 0) {
      throw new Error(warnings.join('; ') || 'All threat/filter update sources unreachable.');
    }

    const { rules, domainCount } = parseQuickFixTextToRules(collected.join('\n'));
    if (rules.length === 0) throw new Error('Parsed 0 valid declarative rules — keeping existing rules.');

    await replaceQuickFixRulesAtomic(rules);
    const now = new Date().toISOString();
    await chrome.storage.local.set({ lastGoodQuickFixes: rules });
    return {
      ok: true,
      updatedAt: now,
      ruleCount: rules.length,
      domainCount,
      warnings,
      status: warnings.length
        ? `Updated partially (${domainCount.toLocaleString()} domains; fallback on ${warnings.length} source)`
        : `Updated (${domainCount.toLocaleString()} domains in ${rules.length} rules)`,
    };
  } catch (err) {
    if (previousRules.length > 0) {
      try {
        await replaceQuickFixRulesAtomic(previousRules);
      } catch {
        // non-fatal rollback guard
      }
    }
    return {
      ok: false,
      error: err?.message || 'Offline or update failed — bundled lists remain active.',
      status: `Offline fallback active (${err?.message || 'network unavailable'})`,
    };
  }
}

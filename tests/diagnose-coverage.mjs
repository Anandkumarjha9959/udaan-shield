// tests/diagnose-coverage.mjs
// Fast objective coverage diagnostic against Turtlecute33/adblocktest dataset & raw EasyList/EasyPrivacy.
// Strictly a QA measurement tool — never hardcoded into extension rulesets.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const data = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'adblocktest-upstream', 'adblock_data.json'), 'utf8')
);

const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
const blockRules = [];
const allowRules = [];

function compileMatcher(rule) {
  const c = rule.condition;
  const f = (c.urlFilter || '').toLowerCase();
  let re = null;
  if (f) {
    if (f.startsWith('||')) {
      const body = f.slice(2);
      re = new RegExp(
        '^(?:[a-z0-9-]+\\.)*' +
          body.replace(/[.+?{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\^/g, '(?:[/:?#]|$)'),
        'i'
      );
    } else {
      re = new RegExp(
        f.replace(/[.+?{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\^/g, '(?:[/:?#]|$)'),
        'i'
      );
    }
  }
  return { rule, isDomainAnchor: f.startsWith('||'), re };
}

for (const res of manifest.declarative_net_request.rule_resources) {
  if (!res.enabled) continue;
  const rules = JSON.parse(fs.readFileSync(path.join(DIST, res.path), 'utf8'));
  for (const r of rules) {
    const m = compileMatcher(r);
    if (r.action.type === 'block') blockRules.push(m);
    else if (r.action.type === 'allow') allowRules.push(m);
  }
}

function matches(m, url, host, hostPath, isThirdParty, resourceType) {
  const c = m.rule.condition;
  if (c.domainType === 'thirdParty' && !isThirdParty) return false;
  if (c.domainType === 'firstParty' && isThirdParty) return false;
  if (c.resourceTypes && !c.resourceTypes.includes(resourceType)) return false;
  if (c.excludedResourceTypes && c.excludedResourceTypes.includes(resourceType)) return false;
  if (c.initiatorDomains && c.initiatorDomains.length > 0) return false;
  if (c.requestDomains && !c.requestDomains.some((d) => host === d || host.endsWith('.' + d))) return false;
  if (!m.re) return Boolean(c.requestDomains);
  return m.re.test(m.isDomainAnchor ? hostPath : url);
}

const elRaw = fs.readFileSync(path.join(ROOT, 'data', 'upstream', 'easylist.txt'), 'utf8');
const epRaw = fs.readFileSync(path.join(ROOT, 'data', 'upstream', 'easyprivacy.txt'), 'utf8');
const genCss = fs.readFileSync(path.join(DIST, 'rulesets', 'cosmetic', 'generic.css'), 'utf8');

let matched = 0;
let totalHosts = 0;
const missedList = [];

for (const [cat, groups] of Object.entries(data)) {
  for (const [grp, hosts] of Object.entries(groups)) {
    for (const h of hosts) {
      totalHosts += 1;
      const host = h.toLowerCase();
      const url = `https://${host}/fakepage.html`;
      const hostPath = `${host}/fakepage.html`;

      let maxBlock = 0;
      for (const m of blockRules) {
        if ((m.rule.priority || 1) > maxBlock && matches(m, url, host, hostPath, true, 'xmlhttprequest')) {
          maxBlock = m.rule.priority || 1;
        }
      }
      let maxAllow = 0;
      for (const m of allowRules) {
        if ((m.rule.priority || 1) > maxAllow && matches(m, url, host, hostPath, true, 'xmlhttprequest')) {
          maxAllow = m.rule.priority || 1;
        }
      }

      if (maxBlock > 0 && maxAllow < maxBlock) {
        matched += 1;
        continue;
      }

      const parts = host.split('.');
      const parents = [];
      for (let i = 0; i <= parts.length - 2; i++) parents.push(parts.slice(i).join('.'));
      const inElRaw = parents.some((p) => elRaw.includes(`||${p}^`));
      const inEpRaw = parents.some((p) => epRaw.includes(`||${p}^`));
      const reason =
        maxBlock > 0 && maxAllow >= maxBlock
          ? `ALLOW_OVERRIDE(b=${maxBlock},a=${maxAllow})`
          : inElRaw || inEpRaw
            ? 'DROPPED_BY_COMPILER_BUDGET'
            : 'NOT_IN_EL_EP_WHOLE_DOMAIN';
      missedList.push({ cat, grp, host, reason });
    }
  }
}

console.log(`=== NETWORK HOST COVERAGE: ${matched} / ${totalHosts} (${((matched / totalHosts) * 100).toFixed(1)}%) ===`);
const byReason = {};
for (const m of missedList) byReason[m.reason] = (byReason[m.reason] || 0) + 1;
console.log('By reason:', byReason);
for (const m of missedList) {
  console.log(`  [${m.reason}] ${m.cat} > ${m.grp}: ${m.host}`);
}

console.log('\n=== COSMETIC CHECK (generic.css) ===');
const cosmeticSelectors = ['.textads', '.banner-ads', '.banner_ads', '.ad-unit', '.afs_ads', '.ad-zone', '.ad-space', '.adsbox'];
let cosHit = false;
for (const sel of cosmeticSelectors) {
  const inDist = new RegExp(`(^|[,\\s])${sel.replace('.', '\\.')}([,\\s{]|$)`).test(genCss);
  const inRaw = elRaw.includes(`\n##${sel}\n`) || elRaw.includes(`\r\n##${sel}\r\n`);
  if (inDist) cosHit = true;
  console.log(`  ${sel}: inDist=${inDist} | inRawEasyList=${inRaw}`);
}
console.log(`Cosmetic pass (any selector hidden): ${cosHit}`);

console.log('\n=== SCRIPT PATH CHECK ===');
for (const testUrl of [
  'https://adblock.turtlecute.org/js/pagead.js',
  'https://adblock.turtlecute.org/js/widget/ads.js',
]) {
  const u = new URL(testUrl);
  const hits = blockRules.filter((m) => matches(m, testUrl, u.hostname, u.hostname + u.pathname, false, 'script'));
  console.log(`  ${testUrl}: distMatches=${hits.length} ${JSON.stringify(hits.slice(0, 3).map((h) => h.rule.condition.urlFilter))}`);
}

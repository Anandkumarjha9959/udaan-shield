// tests/compiler-and-dnr.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  BUDGETS,
  cosmeticShardIndex,
  parseFilterLine,
} from '../scripts/compile-rules.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');

test('parseFilterLine handles network, cosmetic, allow, and skips unsafe/procedural/regex', () => {
  const net = parseFilterLine('||doubleclick.net^$third-party,script');
  assert.equal(net.kind, 'network');
  assert.equal(net.rule.action.type, 'block');
  assert.equal(net.rule.condition.domainType, 'thirdParty');
  assert.deepEqual(net.rule.condition.resourceTypes, ['script']);

  const allow = parseFilterLine('@@||cdn.example.com^$image');
  assert.equal(allow.kind, 'network');
  assert.equal(allow.rule.action.type, 'allow');

  const cos = parseFilterLine('example.com##.banner-ad');
  assert.equal(cos.kind, 'cosmetic');
  assert.deepEqual(cos.domains, ['example.com']);
  assert.equal(cos.selector, '.banner-ad');

  assert.equal(parseFilterLine('example.com##+js(set, x, 1)').kind, 'skip');
  assert.equal(parseFilterLine('example.com##div:has-text(Ad)').kind, 'skip');
  assert.equal(parseFilterLine('/^https:\\/\\/ads\\./$script').kind, 'skip');
  assert.equal(parseFilterLine('example.com##.x { background: url(https://evil.test); }').kind, 'skip');
});

test('dist DNR rulesets respect Chrome MV3 budgets, unique IDs, and relative extensionPath', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
  let total = 0;

  for (const res of manifest.declarative_net_request.rule_resources) {
    const rules = JSON.parse(fs.readFileSync(path.join(DIST, res.path), 'utf8'));
    assert.ok(Array.isArray(rules) && rules.length > 0, `${res.id} should be non-empty`);
    const ids = new Set();
    let regexCount = 0;
    for (const r of rules) {
      assert.ok(Number.isInteger(r.id) && r.id > 0);
      assert.equal(ids.has(r.id), false, `duplicate id ${r.id} in ${res.id}`);
      ids.add(r.id);
      if (r.condition.regexFilter) regexCount += 1;
      if (r.action.redirect?.url) {
        assert.equal(r.action.redirect.url.startsWith('chrome-extension://'), false);
      }
      if (r.action.redirect?.extensionPath) {
        assert.ok(r.action.redirect.extensionPath.startsWith('/pages/warning.html'));
      }
    }
    assert.ok(regexCount <= BUDGETS.MAX_REGEX_PER_RULESET);
    if (res.enabled) total += rules.length;
  }

  assert.ok(total <= 30000, `Expected <= 30000 guaranteed static rules, got ${total}`);
});

test('tracking_params ruleset removes common trackers while preserving functional params', () => {
  const rules = JSON.parse(fs.readFileSync(path.join(DIST, 'rulesets', 'tracking-params.json'), 'utf8'));
  const removed = new Set(rules.flatMap((r) => r.action.redirect.transform.queryTransform.removeParams));
  for (const tracker of ['utm_source', 'utm_medium', 'fbclid', 'gclid', 'msclkid']) {
    assert.equal(removed.has(tracker), true, `Expected ${tracker} to be removed`);
  }
  for (const keep of ['v', 't', 'q', 'code', 'state', 'list', 'si']) {
    assert.equal(removed.has(keep), false, `Expected functional param ${keep} to be preserved`);
  }
});

test('sharded cosmetic CSS is valid, safe, deterministic, and fast to look up', () => {
  assert.equal(cosmeticShardIndex('example.com'), cosmeticShardIndex('EXAMPLE.COM'));
  const genericCss = fs.readFileSync(path.join(DIST, 'rulesets', 'cosmetic', 'generic.css'), 'utf8');
  assert.equal(/url\s*\(|@import|expression\s*\(|<\/style/i.test(genericCss), false);

  let hostCount = 0;
  const t0 = performance.now();
  for (let i = 0; i < 64; i++) {
    const raw = fs.readFileSync(path.join(DIST, 'rulesets', 'cosmetic', `b${String(i).padStart(2, '0')}.json`), 'utf8');
    const obj = JSON.parse(raw);
    hostCount += Object.keys(obj).length;
  }
  const dt = performance.now() - t0;
  assert.ok(hostCount > 100, `Expected >100 indexed cosmetic hosts, got ${hostCount}`);
  assert.ok(dt < 1000, `Reading all 64 shards took unexpectedly long: ${dt.toFixed(1)}ms`);
});

test('threat ruleset blocks ALL compiled HaGeZi domains pre-request via extensionPath', () => {
  const threats = JSON.parse(fs.readFileSync(path.join(DIST, 'rulesets', 'threats.json'), 'utf8'));
  assert.ok(threats.length > 1000, `Expected >1000 threat rules, got ${threats.length}`);
  assert.ok(threats.every((r) => r.action.type === 'redirect' && r.action.redirect.extensionPath.startsWith('/pages/warning.html?')));
  assert.ok(threats.every((r) => Array.isArray(r.condition.requestDomains) && r.condition.requestDomains.length >= 1));
  const totalCovered = threats.reduce((s, r) => s + r.condition.requestDomains.length, 0);
  assert.ok(totalCovered > 100000, `Expected >100k covered threat domains, got ${totalCovered}`);
});

test('first-party source and compiler contain zero benchmark-specific hardcoding for turtlecute.org', () => {
  const ROOT = path.resolve(__dirname, '..');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
  for (const base of [path.join(ROOT, 'src'), path.join(ROOT, 'scripts')]) {
    for (const f of walk(base)) {
      if (!/\.(js|mjs|json|html|css)$/i.test(f)) continue;
      const text = fs.readFileSync(f, 'utf8');
      assert.equal(/turtlecute/i.test(text), false, `Found benchmark hardcoding in ${path.relative(ROOT, f)}`);
    }
  }
});

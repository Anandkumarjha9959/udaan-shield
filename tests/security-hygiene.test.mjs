// tests/security-hygiene.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getImplementedModules, getPlannedModules } from '../src/shared/module-interfaces.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');

function walkFiles(dir, ext) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p, ext));
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

test('dist manifest follows least-privilege and strict CSP', () => {
  const m = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
  assert.equal(m.manifest_version, 3);
  assert.match(m.content_security_policy.extension_pages, /script-src 'self'/);
  for (const bad of ['cookies', 'history', 'bookmarks', 'management', 'proxy', 'webRequest', 'webRequestBlocking', 'clipboardRead', 'unlimitedStorage', 'nativeMessaging']) {
    assert.equal((m.permissions || []).includes(bad), false, `Forbidden permission found: ${bad}`);
  }
});

test('dist JS contains zero anti-patterns, telemetry, keep-alive hacks, or unsafe sinks', () => {
  const banned = [
    /\beval\s*\(/,
    /\bnew\s+Function\s*\(/,
    /\bsetInterval\s*\(/,
    /getPlatformInfo\s*\(/,
    /chrome-extension:\/\//,
    /\.innerHTML\s*=/,
    /standsapp\.org|adblock-for-youtube\.com|adblock360\.com/,
  ];
  for (const file of walkFiles(DIST, '.js')) {
    const code = fs.readFileSync(file, 'utf8');
    for (const re of banned) {
      assert.equal(re.test(code), false, `${path.relative(DIST, file)} matched banned pattern ${re}`);
    }
  }
});

test('module registry honestly marks planned Phase 3–4 features as not implemented', () => {
  const impl = getImplementedModules();
  const planned = getPlannedModules();
  assert.ok(impl.length >= 12);
  assert.ok(planned.length >= 5);
  assert.ok(planned.every((m) => m.implemented === false && m.phase >= 1.5));
});

test('warning page HTML/JS contain no inline scripts and render via textContent', () => {
  const html = fs.readFileSync(path.join(DIST, 'pages', 'warning.html'), 'utf8');
  assert.equal(/<script[^>]*>[^<]+<\/script>/i.test(html), false);
  const js = fs.readFileSync(path.join(DIST, 'pages', 'warning.js'), 'utf8');
  assert.ok(js.includes('textContent'));
});

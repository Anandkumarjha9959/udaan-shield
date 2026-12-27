// scripts/validate-dist.mjs
// Strict validation of dist/ MV3 package: permissions, CSP, DNR budgets, anti-patterns, integrity.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');

const FORBIDDEN_PERMS = [
  'cookies', 'history', 'bookmarks', 'management', 'proxy',
  'webRequest', 'webRequestBlocking', 'webRequestAuthProvider',
  'clipboardRead', 'geolocation', 'unlimitedStorage', 'nativeMessaging',
];

const errors = [];
const warnings = [];

const manifestPath = path.join(DIST, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('[validate] FAIL: dist/manifest.json missing');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest.manifest_version !== 3) errors.push('manifest_version must be 3');
if (!manifest.content_security_policy?.extension_pages?.includes("script-src 'self'")) {
  errors.push('CSP missing script-src \'self\'');
}

for (const p of manifest.permissions || []) {
  if (FORBIDDEN_PERMS.includes(p)) errors.push(`Forbidden permission present: ${p}`);
}

const ruleResources = manifest.declarative_net_request?.rule_resources || [];
let totalStaticRules = 0;
for (const res of ruleResources) {
  const full = path.join(DIST, res.path);
  if (!fs.existsSync(full)) {
    errors.push(`Missing ruleset file: ${res.path}`);
    continue;
  }
  const rules = JSON.parse(fs.readFileSync(full, 'utf8'));
  if (!Array.isArray(rules)) {
    errors.push(`Ruleset ${res.id} is not an array`);
    continue;
  }
  const seenIds = new Set();
  let regexCount = 0;
  for (const r of rules) {
    if (!Number.isInteger(r.id) || r.id < 1) errors.push(`${res.id}: invalid rule id ${r.id}`);
    if (seenIds.has(r.id)) errors.push(`${res.id}: duplicate rule id ${r.id}`);
    seenIds.add(r.id);
    if (r.condition?.regexFilter) regexCount += 1;
    if (r.action?.redirect?.url && r.action.redirect.url.startsWith('chrome-extension://')) {
      errors.push(`${res.id}: hardcoded chrome-extension:// redirect found in rule ${r.id}`);
    }
    if (r.action?.redirect?.extensionPath && !r.action.redirect.extensionPath.startsWith('/')) {
      errors.push(`${res.id}: extensionPath must start with '/' in rule ${r.id}`);
    }
  }
  if (regexCount > 1000) errors.push(`${res.id}: regex count ${regexCount} exceeds 1000`);
  if (res.enabled) totalStaticRules += rules.length;
  console.log(`[validate] Ruleset ${res.id}: ${rules.length} rules (regex: ${regexCount}, enabled: ${res.enabled})`);
}

if (totalStaticRules > 30000) {
  errors.push(`Enabled static rules ${totalStaticRules} exceed GUARANTEED_MINIMUM_STATIC_RULES (30000)`);
}

// Scan JS files in dist/ for forbidden anti-patterns
function walkJs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkJs(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

const forbiddenPatterns = [
  { re: /\beval\s*\(/, label: 'eval()' },
  { re: /\bnew\s+Function\s*\(/, label: 'new Function()' },
  { re: /\bsetInterval\s*\(/, label: 'setInterval() keep-alive risk' },
  { re: /chrome-extension:\/\//, label: 'hardcoded chrome-extension:// URL' },
  { re: /standsapp\.org|adblock-for-youtube\.com|adblock360\.com/, label: 'third-party telemetry domain' },
  { re: /getPlatformInfo\s*\(/, label: 'getPlatformInfo() keep-alive hack' },
  { re: /\.innerHTML\s*=/, label: 'unsafe innerHTML assignment' },
];

for (const file of walkJs(DIST)) {
  const code = fs.readFileSync(file, 'utf8');
  const rel = path.relative(DIST, file);
  for (const { re, label } of forbiddenPatterns) {
    if (re.test(code)) errors.push(`${rel}: forbidden pattern detected (${label})`);
  }
}

// Verify scoped YouTube scripts never mention <all_urls>
const scriptMgr = fs.readFileSync(path.join(DIST, 'background', 'script-manager.js'), 'utf8');
if (scriptMgr.includes('<all_urls>')) {
  errors.push('script-manager.js must never register scoped scripts on <all_urls>');
}
if (manifest.optional_host_permissions?.includes('https://sponsor.ajay.app/*')) {
  errors.push('SponsorBlock host permission must NOT be listed in optional_host_permissions when <all_urls> is required (redundant permission warning)');
}

// Verify cosmetic shards
const cosmeticDir = path.join(DIST, 'rulesets', 'cosmetic');
if (!fs.existsSync(path.join(cosmeticDir, 'generic.css'))) {
  errors.push('Missing rulesets/cosmetic/generic.css');
}
for (let i = 0; i < 64; i++) {
  const f = path.join(cosmeticDir, `b${String(i).padStart(2, '0')}.json`);
  if (!fs.existsSync(f)) errors.push(`Missing cosmetic shard b${String(i).padStart(2, '0')}.json`);
}

// Verify required docs & pages
for (const req of [
  'pages/warning.html', 'pages/warning.js',
  'pages/onboarding.html', 'pages/onboarding.js',
  'pages/link-check.html', 'pages/link-check.js',
  'content/fake-download-detector.js', 'content/risk-banner.js',
  'content/adaptive-detector.js',
  'popup/popup.html', 'popup/popup.js',
  'options/options.html', 'options/options.js',
  'LICENSE', 'THIRD_PARTY_NOTICES.md', 'SECURITY.md',
]) {
  if (!fs.existsSync(path.join(DIST, req))) errors.push(`Missing required file: ${req}`);
}

console.log(`[validate] Total enabled static rules: ${totalStaticRules} / 30000 guaranteed`);
if (warnings.length) {
  console.warn('[validate] Warnings:\n - ' + warnings.join('\n - '));
}
if (errors.length) {
  console.error('[validate] FAIL:\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log('[validate] PASS — dist/ is valid MV3 and clean.');

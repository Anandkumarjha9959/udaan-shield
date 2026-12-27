// scripts/build.mjs
// Builds load-unpacked-ready Chrome Manifest V3 bundle into dist/

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCompile } from './compile-rules.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const RULESETS = path.join(ROOT, 'build', 'rulesets');
const DIST = path.join(ROOT, 'dist');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

console.log('[build] Compiling upstream rulesets...');
const manifest = runCompile();

console.log('[build] Assembling dist/...');
fs.rmSync(DIST, { recursive: true, force: true });
copyDir(SRC, DIST);
copyDir(RULESETS, path.join(DIST, 'rulesets'));

for (const meta of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'SECURITY.md']) {
  const p = path.join(ROOT, meta);
  if (fs.existsSync(p)) fs.copyFileSync(p, path.join(DIST, meta));
}

console.log('[build] Complete -> dist/', {
  totalStaticRulesAll: manifest.totalStaticRulesAll,
  profiles: manifest.profiles,
  easylist: manifest.sources.easylist.stats.emittedRules,
  easyprivacy: manifest.sources.easyprivacy.stats.emittedRules,
  cookieBanners: manifest.sources.cookieBanners.stats.emittedRules,
  threats: manifest.sources.threats.stats.emittedRules,
  cosmeticHosts: manifest.cosmetic.hostsIndexed,
});

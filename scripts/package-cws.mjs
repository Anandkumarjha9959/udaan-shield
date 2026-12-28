// scripts/package-cws.mjs — Produces production Chrome Web Store package (removes dev-only permission)
// Outputs:
//   - build/cws-prod/  (clean production MV3 folder with declarativeNetRequestFeedback stripped)
//   - release/udaan-shield-2.0.0-rc-cws.zip (ready for future manual upload — NEVER submits!)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PROD = path.join(ROOT, 'build', 'cws-prod');
const RELEASE = path.join(ROOT, 'release');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === '_metadata') continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

fs.rmSync(PROD, { recursive: true, force: true });
fs.mkdirSync(RELEASE, { recursive: true });
copyDir(DIST, PROD);

// Strip development-only declarativeNetRequestFeedback for CWS production bundle
const prodManifestPath = path.join(PROD, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(prodManifestPath, 'utf8'));
manifest.permissions = (manifest.permissions || []).filter((p) => p !== 'declarativeNetRequestFeedback');
fs.writeFileSync(prodManifestPath, JSON.stringify(manifest, null, 2));

const zipName = `udaan-shield-${manifest.version}-rc-cws.zip`;
const zipPath = path.join(RELEASE, zipName);
if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });

// Cross-platform ZIP creation (zero extra npm dependency)
if (process.platform === 'win32') {
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path '${PROD}\\*' -DestinationPath '${zipPath}' -Force`,
  ]);
} else {
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: PROD });
}

const sizeMB = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
console.log(`[package-cws] Production bundle: build/cws-prod/ (declarativeNetRequestFeedback removed)`);
console.log(`[package-cws] Production ZIP: release/${zipName} (${sizeMB} MB)`);

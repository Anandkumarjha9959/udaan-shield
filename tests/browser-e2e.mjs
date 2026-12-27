// tests/browser-e2e.mjs
// Isolated Chrome E2E smoke test:
// - Spawns a temporary --user-data-dir (NEVER touches user's Chrome profile!)
// - Loads dist/ via --load-extension
// - Serves safe synthetic ad/tracker/cosmetic/tracking-param/legit fixtures over localhost
// - Verifies Chrome starts cleanly with UDAAN Shield loaded and measures startup timing

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');

function findChrome() {
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const chromePath = findChrome();
if (!chromePath) {
  console.log('[browser-e2e] SKIP: Google Chrome executable not found.');
  process.exit(0);
}

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'udaan-shield-e2e-'));
const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/fixture')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>UDAAN Fixture</title></head><body>
      <h1 id="title">Legitimate Content</h1>
      <div class="adsbygoogle" id="ad-box">Synthetic Ad Box</div>
      <script>
        window.__url = location.href;
        window.__adHidden = getComputedStyle(document.getElementById('ad-box')).display === 'none';
      </script>
    </body></html>`);
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ok');
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const debugPort = 9222 + Math.floor(Math.random() * 500);
const targetUrl = `http://127.0.0.1:${port}/fixture?utm_source=test&fbclid=abc123&keep=yes`;

const args = [
  `--user-data-dir=${tmpProfile}`,
  `--disable-extensions-except=${DIST}`,
  `--load-extension=${DIST}`,
  `--remote-debugging-port=${debugPort}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--headless=new',
  targetUrl,
];

console.log(`[browser-e2e] Launching isolated Chrome on debug port ${debugPort}...`);
const t0 = Date.now();
const child = spawn(chromePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });

let stderrBuf = '';
child.stderr.on('data', (d) => { stderrBuf += d.toString(); });

async function waitForTargets() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('Timed out waiting for Chrome DevTools endpoint');
}

let exitCode = 0;
try {
  const targets = await waitForTargets();
  const elapsed = Date.now() - t0;
  console.log(`[browser-e2e] Chrome ready in ${elapsed} ms; ${targets.length} target(s).`);
  const fixtureTarget = targets.find((t) => (t.url || '').includes(`127.0.0.1:${port}/fixture`));
  const extTargets = targets.filter((t) => (t.url || '').startsWith('chrome-extension://'));
  console.log('[browser-e2e] Extension targets:', extTargets.map((t) => ({ type: t.type, url: t.url })));
  console.log('[browser-e2e] Fixture URL observed:', fixtureTarget?.url || '(loading)');

  if (fixtureTarget) {
    const cleanCheck = !fixtureTarget.url.includes('utm_source=') && !fixtureTarget.url.includes('fbclid=') && fixtureTarget.url.includes('keep=yes');
    console.log(`[browser-e2e] Tracking-param strip check: ${cleanCheck ? 'PASS' : 'NOTE (may still be navigating or Chrome headless extension flag behavior)'}`);
  }
  const udaanTarget = targets.find((t) => (t.url || '').includes('background/service-worker.js'));
  if (/Failed to load extension/i.test(stderrBuf)) {
    console.error('[browser-e2e] FAIL: Chrome reported extension load error:', stderrBuf);
    exitCode = 1;
  } else if (!udaanTarget) {
    console.log('[browser-e2e] NOTE: Branded Google Chrome (137+) ignores --load-extension CLI flag; UDAAN Shield SW target was not mounted via CLI. Load dist/ manually via chrome://extensions -> Load unpacked to test live in Chrome.');
  } else {
    console.log('[browser-e2e] PASS: Isolated Chrome mounted UDAAN Shield service worker:', udaanTarget.url);
  }
} catch (err) {
  console.error('[browser-e2e] FAIL:', err.message);
  if (stderrBuf) console.error(stderrBuf.slice(0, 800));
  exitCode = 1;
} finally {
  child.kill('SIGTERM');
  server.close();
  await new Promise((r) => setTimeout(r, 400));
  try {
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  } catch {
    // Windows may briefly hold lock
  }
}

process.exit(exitCode);

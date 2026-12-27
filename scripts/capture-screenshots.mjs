// scripts/capture-screenshots.mjs
// Renders real screenshots of UDAAN Shield 1.4 interfaces using isolated headless Chrome (--headless=new).

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const OUT_DIR = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const buildManifest = JSON.parse(fs.readFileSync(path.join(DIST, 'rulesets', 'build-manifest.json'), 'utf8'));

function makeMockChrome(theme = 'dark', uiMode = 'simple') {
  return `<script>
window.chrome = {
  runtime: {
    getURL: (p) => '/' + p.replace(/^\\//, ''),
    sendMessage: async (msg) => {
      if (msg.type === 'GET_STATE') {
        return {
          ok: true,
          version: '1.4.0',
          settings: {
            schemaVersion: 4,
            uiMode: '${uiMode}',
            theme: '${theme}',
            onboardingCompleted: true,
            enabled: true,
            pausedUntil: 0,
            profile: 'balanced',
            siteProfiles: {},
            siteRelaxed: {},
            rulesets: { easylist: true, easyprivacy: true, hagezi_light: true, hagezi_pro: false, annoyances_popups: false, cookie_banners: false, tracking_params: true, threats: true },
            cosmeticEnabled: true,
            genericCosmeticEnabled: true,
            extendedCosmeticEnabled: false,
            popupGuardEnabled: false,
            youtubeEnabled: true,
            sponsorBlock: { mode: 'disabled', categories: ['sponsor', 'intro', 'outro', 'selfpromo', 'interaction'], consentAcknowledged: false },
            filterUpdates: { autoUpdate: true, lastStatus: 'Using bundled offline protection lists' },
            showBadgeCount: true,
            downloadGuardian: { enabled: true, notifyOnSuspicious: true, autoCancelDoubleExtension: false, autoCancelBrowserDangerous: false, burstDetection: true, respectTrustedSites: true, interruptHighConfidence: false },
            cyberDefence: { scamShieldEnabled: true, redirectShieldEnabled: true, fakeDownloadDetectorEnabled: true, linkInspectorEnabled: true, webrtcPolicy: 'default', emergencyMode: { active: false, activatedAt: null, previousSnapshot: null } },
            allowlist: ['docs.google.com', 'github.com'],
            customRulesText: '! Example custom rule\\n||analytics.example.test^$third-party',
            customCosmeticRules: [{ host: 'news.example.org', selector: '.sticky-newsletter' }],
            youtubeStudio: {
              panelVisible: true,
              latency: { enabled: true, mode: 'balanced', targetLatencySec: 2.5, maxCatchUpRate: 1.14, toleranceSec: 1.0, cooldownMs: 3000, allowHardSeek: false },
              playback: { preferredSpeed: 1.0, speedStep: 0.1, preferredQuality: 'auto', autoResume: true, autoPauseOnTabSwitch: false, autoCinema: false, shortcutsEnabled: true },
              video: { brightness: 100, contrast: 100, saturation: 100 },
              audio: { volumeBoostPct: 100, volumeNormalize: false, eqPreset: 'clear_voice', eqGains: [-2, 1, 4, 3, -1] },
              layout: { hideShorts: false, hideRecommended: false, hideComments: false, hideEndScreens: false, distractionFree: false }
            }
          },
          health: {
            dnr: { status: 'ok', detail: 'Active' },
            scripts: { status: 'ok', detail: 'Registered cleanly' },
            downloads: { status: 'ok', detail: 'Monitoring active' },
            filters: { status: 'ok', detail: 'Bundled lists loaded' },
            storage: { status: 'ok', detail: 'Schema v4' }
          },
          stats: {
            devModeSupported: true,
            totalMatched: 1582,
            byRuleset: { easylist: 842, easyprivacy: 394, hagezi_light: 312, hagezi_pro: 0, annoyances_popups: 24, cookie_banners: 0, tracking_params: 7, threats: 3, custom: 0 },
            downloadsChecked: 14,
            downloadsFlagged: 1,
            downloadsCancelled: 1,
          },
          downloadLog: [
            { filename: 'invoice.pdf.exe', severity: 'critical', cancelled: true, danger: 'safe', reasons: ['Disguised double extension detected (.pdf.exe).'], timestamp: '2026-12-27T00:10:00.000Z' },
            { filename: 'quarterly-report.pdf', severity: 'low', cancelled: false, danger: 'safe', reasons: [], timestamp: '2026-12-26T23:40:00.000Z' }
          ]
        };
      }
      if (msg.type === 'RUN_SECURITY_CHECKUP') {
        return {
          ok: true,
          emergencyActive: false,
          checks: [
            { label: 'Core protection active', ok: true },
            { label: 'Scam & phishing shield active', ok: true },
            { label: 'Download Guardian Pro active', ok: true },
            { label: 'Tracking link protection active', ok: true },
            { label: 'Content scripts registered cleanly', ok: true },
            { label: 'WebRTC privacy (Default — calls preserved)', ok: true }
          ]
        };
      }
      if (msg.type === 'GET_PERMISSION_STATUS') {
        return {
          ok: true,
          permissions: [
            { label: 'Notifications', supported: true, setting: 'ask' },
            { label: 'Camera', supported: true, setting: 'ask' },
            { label: 'Microphone', supported: true, setting: 'ask' },
            { label: 'Location', supported: true, setting: 'ask' },
            { label: 'Pop-ups & redirects', supported: true, setting: 'block' },
            { label: 'Automatic downloads', supported: true, setting: 'ask' }
          ]
        };
      }
      if (msg.type === 'GET_SECURITY_EVENTS') {
        return {
          ok: true,
          events: [
            { title: 'Blocked risky download: invoice.pdf.exe', severity: 'danger', detail: 'Disguised double extension detected (.pdf.exe).', timestamp: '2026-12-27T00:10:00.000Z' },
            { title: 'Link inspected locally', severity: 'info', detail: 'Opened safety check without visiting destination.', timestamp: '2026-12-27T00:05:00.000Z' }
          ]
        };
      }
      if (msg.type === 'GET_DIAGNOSTICS') {
        return {
          ok: true,
          version: '1.4.0',
          storageBytesInUse: 5240,
          dnr: {
            availableStaticRuleCount: 315433,
            guaranteedStaticBudget: 30000,
            enabledRulesets: ['easylist', 'easyprivacy', 'hagezi_light', 'tracking_params', 'threats'],
            dynamicSafe: 3,
            dynamicSafeMax: 30000,
            dynamicUnsafe: 0,
            dynamicUnsafeMax: 5000,
            dynamicRegex: 0,
            dynamicRegexMax: 1000
          },
          buildManifest: ${JSON.stringify(buildManifest)}
        };
      }
      return { ok: true };
    }
  },
  tabs: {
    query: async () => [{ id: 1, url: 'https://news.example.org/world/story' }],
    create: async () => {},
    reload: async () => {}
  }
};
</script>`;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url || '/', 'http://127.0.0.1');
  const urlPath = parsed.pathname;
  const filePath = path.join(DIST, urlPath === '/' ? 'options/options.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  if (ext === '.html') {
    const html = fs.readFileSync(filePath, 'utf8').replace('<head>', `<head>${makeMockChrome()}`);
    res.end(html);
  } else {
    res.end(fs.readFileSync(filePath));
  }
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'udaan-shot-'));

const shots = [
  { name: 'popup-v14.png', url: `http://127.0.0.1:${port}/popup/popup.html`, w: 396, h: 615 },
  { name: 'dashboard-privacy-v14.png', url: `http://127.0.0.1:${port}/options/options.html#privacy`, w: 1280, h: 1080 },
  { name: 'link-check-v14.png', url: `http://127.0.0.1:${port}/pages/link-check.html?url=${encodeURIComponent('https://paypal-verify.security-alert.xyz/signin?utm_source=email&fbclid=123')}`, w: 800, h: 620 },
  { name: 'warning-v14.png', url: `http://127.0.0.1:${port}/pages/warning.html?host=scam-demo.example.test&src=hagezi-fake`, w: 800, h: 580 },
];

for (const s of shots) {
  const out = path.join(OUT_DIR, s.name);
  const t0 = Date.now();
  await execFileAsync(chromePath, [
    `--user-data-dir=${tmpProfile}`,
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${s.w},${s.h}`,
    `--screenshot=${out}`,
    s.url,
  ], { timeout: 15000 });
  console.log(`[screenshots] Saved ${s.name} (${fs.statSync(out).size} bytes, ${Date.now() - t0} ms)`);
}

server.close();
try {
  fs.rmSync(tmpProfile, { recursive: true, force: true });
} catch {
  // ignore Windows temp cleanup lock
}

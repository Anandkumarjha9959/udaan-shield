// scripts/capture-v20.mjs — Captures final compact glass UI screenshots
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

const mockChrome = `<script>
window.chrome = {
  action: { getBadgeText: async () => '14' },
  runtime: {
    getURL: (p) => '/' + p.replace(/^\\//, ''),
    sendMessage: async (msg) => {
      if (msg.type === 'GET_STATE') {
        return {
          ok: true, version: '2.0.0',
          settings: {
            schemaVersion: 5, uiMode: 'simple', theme: 'dark', onboardingCompleted: true,
            enabled: true, pausedUntil: 0, profile: 'balanced', siteProfiles: {}, siteRelaxed: {},
            rulesets: { easylist: true, easyprivacy: true, hagezi_light: true, hagezi_pro: false, annoyances_popups: false, cookie_banners: false, tracking_params: true, threats: true },
            cosmeticEnabled: true, genericCosmeticEnabled: true, extendedCosmeticEnabled: false, popupGuardEnabled: false, youtubeEnabled: true,
            sponsorBlock: { mode: 'disabled', categories: ['sponsor', 'intro', 'outro', 'selfpromo', 'interaction'], consentAcknowledged: false },
            filterUpdates: { autoUpdate: true, lastStatus: 'Using bundled offline protection lists' },
            showBadgeCount: true,
            downloadGuardian: { enabled: true, notifyOnSuspicious: true, autoCancelDoubleExtension: false, autoCancelBrowserDangerous: false, burstDetection: true, respectTrustedSites: true, interruptHighConfidence: false },
            cyberDefence: { scamShieldEnabled: true, redirectShieldEnabled: true, fakeDownloadDetectorEnabled: true, linkInspectorEnabled: true, webrtcPolicy: 'default', emergencyMode: { active: false } },
            adaptiveShield: { enabled: true, autoApplyHighConfidence: true, pausedUntil: 0 },
            allowlist: [], customRulesText: '', customCosmeticRules: [{ host: 'news.example.org', selector: '.promo-banner' }],
            youtubeStudio: {
              panelVisible: true,
              latency: {
                enabled: true, catchUpRate: 1.4, aggressiveMode: true,
                bufferHealthThresholdSec: 1.0, autoAdjustBufferThreshold: true,
                seekToLiveHead: true, maxDelaySec: 1.0,
                displayPlaybackRate: false, displayLiveLatency: true,
                displayBufferHealth: false, displayEta: true, displayElapsedTime: false,
                overlayVisible: true
              },
              playback: { preferredSpeed: 1.0, speedStep: 0.25, preferredQuality: 'auto', autoResume: true, autoPauseOnTabSwitch: false, autoCinema: false, shortcutsEnabled: true },
              video: { brightness: 100, contrast: 100, saturation: 100 },
              audio: { volumeBoostPct: 100, volumeNormalize: false, eqPreset: 'normal', eqGains: [0,0,0,0,0] },
              layout: { hideShorts: false, hideRecommended: false, hideComments: false, hideEndScreens: false, distractionFree: false }
            }
          },
          health: { dnr: { status: 'ok' }, scripts: { status: 'ok' }, downloads: { status: 'ok' }, filters: { status: 'ok' }, storage: { status: 'ok' } },
          stats: { devModeSupported: true, totalMatched: 1582, downloadsChecked: 12, downloadsFlagged: 1, byRuleset: { easylist: 842, easyprivacy: 394, hagezi_light: 346 } },
          downloadLog: []
        };
      }
      if (msg.type === 'ADAPTIVE_GET_STATE') {
        return { ok: true, adaptive: { version: 1, stats: { observationsRecorded: 18 }, learnedRules: [{ id: 'r1' }, { id: 'r2' }], candidates: [], featureWeights: {} } };
      }
      if (msg.type === 'GET_DIAGNOSTICS') return { ok: true, version: '2.0.0', storageBytesInUse: 5910, dnr: { availableStaticRuleCount: 315433, guaranteedStaticBudget: 30000, enabledRulesets: ['easylist'], dynamicSafe: 2, dynamicSafeMax: 30000, dynamicUnsafe: 0, dynamicUnsafeMax: 5000, dynamicRegex: 0, dynamicRegexMax: 1000 }, buildManifest: ${JSON.stringify(buildManifest)} };
      return { ok: true, checks: [], permissions: [], events: [] };
    }
  },
  tabs: { query: async () => [{ id: 1, url: 'https://news.example.org/world' }], create: async () => {}, reload: async () => {} }
};
</script>`;

const liveDemoHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="/content/youtube-studio.css"><style>
body{margin:0;width:720px;height:405px;background:radial-gradient(500px 260px at 30% 45%, #1d2d4a, #0a101d 70%);position:relative;overflow:hidden;font-family:-apple-system,Segoe UI,sans-serif}
.fake-bar{position:absolute;bottom:0;left:0;right:0;height:44px;background:linear-gradient(transparent,rgba(0,0,0,.78));display:flex;align-items:center;justify-content:flex-end;padding:0 14px;color:#fff;font-size:12px}
</style></head><body>
<div class="udaan-live-overlay"><div class="ulo-lines"><div class="ulo-line">LIVE DELAY: 0.8s</div><div class="ulo-line">CATCHING UP: 1.4x</div><div class="ulo-line">ETA: 2s</div></div><button class="ulo-hide">×</button></div>
<div class="udaan-speed-osd visible">1.25×</div>
<div id="udaan-yt-popover" style="bottom:52px;right:14px;width:236px">
  <div class="uyt-head"><span class="uyt-brand">UDAAN — YouTube AdBlock</span><button class="uyt-close">Close</button></div>
  <button class="uyt-btn primary">Ad blocking: ON</button>
  <button class="uyt-btn">Live &amp; Player Settings ›</button>
</div>
<div class="fake-bar"><span>YouTube player bar</span></div>
</body></html>`;

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url || '/', 'http://127.0.0.1').pathname;
  if (p === '/__live.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(liveDemoHtml); return; }
  const fp = path.join(DIST, p === '/' ? 'options/options.html' : p);
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('404'); return; }
  const ext = path.extname(fp);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  res.end(ext === '.html' ? fs.readFileSync(fp, 'utf8').replace('<head>', `<head>${mockChrome}`) : fs.readFileSync(fp));
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'udaan-final-'));

const jobs = [
  { out: path.join(OUT_DIR, 'popup-final.png'), url: `http://127.0.0.1:${port}/popup/popup.html`, w: 336, h: 432 },
  { out: path.join(OUT_DIR, 'dashboard-youtube-live-final.png'), url: `http://127.0.0.1:${port}/options/options.html#youtube`, w: 1280, h: 900 },
  { out: path.join(OUT_DIR, 'live-overlay-final.png'), url: `http://127.0.0.1:${port}/__live.html`, w: 720, h: 405 },
];

for (const j of jobs) {
  await execFileAsync(chromePath, [`--user-data-dir=${tmp}`, '--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${j.w},${j.h}`, `--screenshot=${j.out}`, j.url], { timeout: 15000 });
  console.log(`[final-shot] ${path.basename(j.out)} (${fs.statSync(j.out).size} bytes)`);
}

server.close();
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }

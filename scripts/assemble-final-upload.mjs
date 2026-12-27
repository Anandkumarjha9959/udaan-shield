// scripts/assemble-final-upload.mjs
// Assembles and validates FINAL_CHROME_STORE_UPLOAD/ with ONLY final publication artifacts:
// - UDAAN-Shield-2.0.0.zip (single production ZIP, manifest.json at root, dev perms stripped)
// - STORE_LISTING.txt, PRIVACY_POLICY.html, PERMISSION_JUSTIFICATIONS.txt,
//   DATA_DISCLOSURE.txt, UPLOAD_GUIDE.txt
// - icon-128x128.png, 1280x800 screenshots, 440x280 small promo, 1400x560 marquee promo
// - licenses/ (GPL-3.0, THIRD_PARTY_NOTICES.md, SECURITY.md, upstream license texts, source offer)

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PROD = path.join(ROOT, 'build', 'cws-prod');
const FINAL = path.join(ROOT, 'FINAL_CHROME_STORE_UPLOAD');

fs.rmSync(FINAL, { recursive: true, force: true });
fs.rmSync(PROD, { recursive: true, force: true });
fs.mkdirSync(path.join(FINAL, 'screenshots'), { recursive: true });
fs.mkdirSync(path.join(FINAL, 'promo'), { recursive: true });
fs.mkdirSync(path.join(FINAL, 'licenses'), { recursive: true });

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// 1. Assemble clean production folder (no dev-only declarativeNetRequestFeedback, no tests/tmp)
copyDir(DIST, PROD);
const prodManifestPath = path.join(PROD, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(prodManifestPath, 'utf8'));
manifest.permissions = (manifest.permissions || []).filter((p) => p !== 'declarativeNetRequestFeedback');
manifest.author = 'Anand';
manifest.homepage_url = 'https://udaan.live';
fs.writeFileSync(prodManifestPath, JSON.stringify(manifest, null, 2));

// 2. Package single final ZIP with manifest.json at root
const zipPath = path.join(FINAL, 'UDAAN-Shield-2.0.0.zip');
execFileSync('powershell', [
  '-NoProfile',
  '-Command',
  `Compress-Archive -Path '${PROD}\\*' -DestinationPath '${zipPath}' -Force`,
]);

// Validate ZIP contents via .NET ZipFile (ensures manifest.json at root & zero dev artifacts)
const zipCheck = execFileSync('powershell', [
  '-NoProfile',
  '-Command',
  `Add-Type -AssemblyName System.IO.Compression.FileSystem; $z = [System.IO.Compression.ZipFile]::OpenRead('${zipPath}'); $names = $z.Entries | ForEach-Object { $_.FullName }; $m = $z.GetEntry('manifest.json'); if (-not $m) { throw 'manifest.json missing at ZIP root' }; $bad = $names | Where-Object { $_ -match '^(tests/|scripts/|data/|build/|release/|\\.git/)' }; if ($bad) { throw "Unexpected dev files in ZIP: $bad" }; $sr = New-Object System.IO.StreamReader($m.Open()); $json = $sr.ReadToEnd(); $sr.Close(); $z.Dispose(); Write-Output "ENTRIES=$($names.Count)"; Write-Output $json`,
]).toString('utf8');

if (!zipCheck.includes('"version": "2.0.0"')) throw new Error('ZIP manifest version mismatch');
if (zipCheck.includes('declarativeNetRequestFeedback')) throw new Error('Dev permission leaked into production ZIP');
console.log('[final-upload] ZIP validated: UDAAN-Shield-2.0.0.zip', zipCheck.split(/\r?\n/)[0]);

// 3. Copy original 128x128 icon & license materials
fs.copyFileSync(path.join(DIST, 'icons', 'icon128.png'), path.join(FINAL, 'icon-128x128.png'));
for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'SECURITY.md']) {
  if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(FINAL, 'licenses', f));
}
for (const f of ['hagezi-LICENSE.txt', 'phishdestroy-LICENSE.txt']) {
  const p = path.join(ROOT, 'data', 'upstream', f);
  if (fs.existsSync(p)) fs.copyFileSync(p, path.join(FINAL, 'licenses', f));
}
fs.writeFileSync(path.join(FINAL, 'licenses', 'SOURCE_CODE_OFFER.md'), `# Corresponding Source Code Offer (GNU GPL-3.0-only)

UDAAN Shield 2.0.0 is developed by **Anand** (**UDAAN**) and licensed under **GNU GPL-3.0-only**.
- Official website: https://udaan.live
- Official Instagram: https://www.instagram.com/anand.qk/

The complete corresponding source code (including build scripts, \`src/\`, \`scripts/compile-rules.mjs\`, and pinned upstream list manifests) is maintained alongside the release archive. No source code from proprietary extensions is included. Third-party filter lists remain copyrighted by their respective authors; see \`THIRD_PARTY_NOTICES.md\`.
`);

// 4. Publication text & HTML documents
fs.writeFileSync(path.join(FINAL, 'STORE_LISTING.txt'), `UDAAN SHIELD — CHROME WEB STORE LISTING
========================================

Title:
UDAAN Shield — Ad Blocker, Privacy & YouTube Studio

Developer / Brand:
Anand · UDAAN

Official Website:
https://udaan.live

Instagram:
https://www.instagram.com/anand.qk/

Short Description (118 / 132 chars):
Local-first ad & tracker blocker with Adaptive Shield, Scam Shield, Download Guardian, YouTube Studio & zero telemetry.

Category:
Productivity > Tools (or Privacy & Security)

Detailed Description:
UDAAN Shield is a free, lightweight, open-source (GPL-3.0-only) Chrome browser protection extension built by Anand (UDAAN). Everything runs locally inside your browser — zero telemetry, zero accounts, zero cloud backend, and zero paid APIs.

KEY FEATURES
- Compact Glass Popup: Quickly toggle ads on the current website, block cookie banners, hide or restore page elements, view verified counts, and toggle Adaptive Shield.
- Fast Ad & Tracker Blocking: Up to 405,736 covered domains compiled into native Chrome Manifest V3 declarativeNetRequest rules (Recommended, Stronger protection, and Maximum privacy profiles).
- Adaptive Shield: Lightweight local incremental learning that detects new ad patterns from corroborated structural signals and your feedback — with shadow evaluation, automatic expiration, one-click Undo, and full Reset. Zero cloud AI.
- Cyber Defence: Scam & phishing warnings, right-click Link Inspector (Check Link Safety & Clean Tracking Link), Redirect Shield (preserves OAuth and checkout), Fake Download Button detector, Download Guardian Pro (metadata heuristics — not antivirus scanning), and Emergency Protection Mode.
- YouTube AdBlock & Live Stream Latency Controls: Minimal player-bar popover ("UDAAN — YouTube AdBlock"), compact 2-column Live Stream Latency settings, optional Ultra Live preset, draggable translucent livestream overlay, and +, -, * speed shortcuts (0.25x-16x, standard & numpad) with centered speed indicator.
- Privacy Tools: Tracking parameter removal, call-friendly WebRTC IP exposure control, Permission Guardian policy audit, and confirmed Privacy Cleaner (never deletes passwords, bookmarks, or downloaded files).

IMPORTANT NOTES
- No browser extension can guarantee 100% ad blocking or complete malware immunity.
- Download Guardian Pro performs metadata heuristics only and preserves Chrome Safe Browsing.
- Live-edge delay is an estimate separate from broadcaster-to-viewer latency.
- Optional SponsorBlock is disabled by default and uses a 4-character SHA-256 hash prefix only if explicitly enabled.

LINKS
Website: https://udaan.live
Instagram: https://www.instagram.com/anand.qk/
License: GNU GPL-3.0-only (third-party filter lists remain credited to their respective authors in THIRD_PARTY_NOTICES.md).
`);

fs.writeFileSync(path.join(FINAL, 'PRIVACY_POLICY.html'), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Privacy Policy — UDAAN Shield</title>
  <style>
    body{margin:0;padding:40px 20px;background:#080d18;color:#f5f8ff;font:15px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    main{max-width:740px;margin:0 auto;padding:34px 36px;border-radius:18px;background:#111a2b;border:1px solid rgba(154,169,194,.18)}
    h1{margin:0 0 6px;font-size:28px;letter-spacing:-.02em}
    h2{margin:24px 0 8px;font-size:18px;color:#42e8d0}
    p,li{color:#cfd9ea}
    a{color:#42e8d0;text-decoration:none;font-weight:600}
    a:hover{text-decoration:underline}
    .meta{font-size:13px;color:#9aa9c2;margin-bottom:20px}
    footer{margin-top:28px;padding-top:16px;border-top:1px solid rgba(154,169,194,.16);font-size:13px;color:#9aa9c2}
  </style>
</head>
<body>
  <main>
    <h1>Privacy Policy — UDAAN Shield</h1>
    <p class="meta">Effective date: December 27, 2026 · Version: 2.0.0 · Developer: Anand (UDAAN)</p>
    <p>UDAAN Shield is a <strong>local-first, zero-telemetry</strong> Chrome extension. We do not operate a backend server, do not require accounts, do not sell user data, and do not collect or transmit browsing history.</p>

    <h2>Data Stored Strictly on Your Device</h2>
    <ul>
      <li>Your settings, protection profile, trusted websites (allowlist), and custom rules</li>
      <li>Aggregate local counts and recent download/security warning logs (capped at 100 entries)</li>
      <li>Optional video resume timestamps (capped at 50 videos)</li>
      <li>Compact, non-sensitive Adaptive Shield structural feature weights and confirmed cosmetic rules (never page text, form values, credentials, cookies, or full URLs)</li>
    </ul>

    <h2>Optional Network Requests (Explicit Opt-In Only)</h2>
    <ul>
      <li><strong>SponsorBlock (disabled by default):</strong> If explicitly enabled inside YouTube Studio, sends only a 4-character SHA-256 hash prefix of the YouTube video ID to <code>sponsor.ajay.app</code> (k-anonymity).</li>
      <li><strong>Filter List Updates (optional):</strong> Fetches plain-text open-source blocklists over HTTPS (uAssets Privacy, PhishDestroy Destroylist) with no cookies, URLs, or identifiers attached.</li>
    </ul>

    <h2>What We Never Collect</h2>
    <ul>
      <li>Browsing history or visited URLs</li>
      <li>Passwords, form inputs, cookies, or authentication tokens</li>
      <li>Page contents, screenshots, or device telemetry</li>
      <li>Analytics, crash reports, or advertising identifiers</li>
    </ul>

    <h2>Controls &amp; Deletion</h2>
    <p>You can inspect, export, or delete all local settings and Adaptive Shield learning data anytime inside UDAAN Shield Settings or by uninstalling the extension.</p>

    <footer>
      Developed by <strong>Anand</strong> · Brand: <strong>UDAAN</strong> ·
      <a href="https://udaan.live" target="_blank" rel="noopener noreferrer">udaan.live</a> ·
      <a href="https://www.instagram.com/anand.qk/" target="_blank" rel="noopener noreferrer">Instagram (@anand.qk)</a><br>
      Licensed under GNU GPL-3.0-only. Upstream open-source filter lists remain credited to their respective authors.
    </footer>
  </main>
</body>
</html>
`);

fs.writeFileSync(path.join(FINAL, 'PERMISSION_JUSTIFICATIONS.txt'), `UDAAN SHIELD 2.0.0 — CHROME WEB STORE PERMISSION JUSTIFICATIONS
=================================================================

Single Purpose:
Protect users from unwanted ads, trackers, scams, and risky downloads locally inside Chrome while enhancing YouTube playback.

Permissions (Production ZIP — declarativeNetRequestFeedback removed):
- declarativeNetRequest: Native pre-request ad, tracker, threat, and URL tracking-parameter filtering.
- scripting: Scoped YouTube AdBlock & Live Sync, cosmetic filtering, Adaptive Shield detector, Scam Shield warning banner, Fake Download Button detector, and on-demand Element Picker.
- storage: Local-only settings, allowlists, custom rules, logs, resume timestamps, and Adaptive Shield learning state.
- downloads: Download Guardian Pro metadata heuristics (never executes or silently deletes user files).
- notifications: Optional local warnings for suspicious downloads.
- alarms: Event-driven pause expiry and optional weekly declarative filter updates (no keep-alive polling).
- tabs: Reads active tab hostname in popup for per-site allowlist & restore controls.
- activeTab: On-demand Element Picker injection when explicitly clicked by the user.
- contextMenus: Right-click Check Link Safety and Clean Tracking Link local inspector.
- privacy: Optional WebRTC IP handling policy (default preserves video calls).
- contentSettings: Read-only Permission Guardian audit of default Chrome site permissions.
- browsingData: Confirmed user-triggered Privacy Cleaner (never removes passwords, bookmarks, or downloaded files).
- host_permissions ("<all_urls>"): Required for cosmetic filtering, threat interstitials, and adaptive protection across visited websites.
`);

fs.writeFileSync(path.join(FINAL, 'DATA_DISCLOSURE.txt'), `UDAAN SHIELD 2.0.0 — CHROME WEB STORE DATA USAGE DISCLOSURES
==============================================================

Developer: Anand (UDAAN)
Website: https://udaan.live
Instagram: https://www.instagram.com/anand.qk/

Does this extension collect or transmit user data?
- NO. All protection, security checks, and Adaptive Shield learning run strictly locally inside the browser.

Are browsing history, URLs, credentials, cookies, or page contents collected?
- NO.

Is any data sold to third parties, used for advertising, or used for creditworthiness?
- NO.

Does this extension execute remote code?
- NO. CSP enforces: script-src 'self'; object-src 'self'; base-uri 'self';

Optional User-Enabled Feature Disclosure:
- SponsorBlock is OFF by default. Only if the user explicitly turns it on, a 4-character SHA-256 hash prefix of the YouTube video ID is sent to sponsor.ajay.app (k-anonymity).
- Optional declarative filter updates fetch plain-text open-source blocklists over HTTPS with no cookies or user identifiers.
`);

fs.writeFileSync(path.join(FINAL, 'UPLOAD_GUIDE.txt'), `UDAAN SHIELD 2.0.0 — CHROME WEB STORE UPLOAD GUIDE
==================================================

Developer: Anand (UDAAN) | https://udaan.live | https://www.instagram.com/anand.qk/

1. Host PRIVACY_POLICY.html publicly over HTTPS (e.g., https://udaan.live/privacy or GitHub Pages).
2. Sign in to the Chrome Web Store Developer Dashboard (one-time $5 registration fee if not already registered).
3. Click "New Item" and upload:
     UDAAN-Shield-2.0.0.zip
4. Fill the Store Listing tab using STORE_LISTING.txt:
   - Upload icon-128x128.png (128x128 PNG)
   - Upload the 4 PNG files from screenshots/ (all 1280x800)
   - Upload promo/promo-small-440x280.png (440x280)
   - Optionally upload promo/promo-marquee-1400x560.png (1400x560)
   - Website: https://udaan.live
5. Fill the Privacy Practices tab using:
   - PERMISSION_JUSTIFICATIONS.txt
   - DATA_DISCLOSURE.txt
   - Your live HTTPS Privacy Policy URL
6. Confirm GPL-3.0 source availability (see licenses/SOURCE_CODE_OFFER.md & THIRD_PARTY_NOTICES.md).
7. Perform final live Chrome QA checklist (load unpacked dist/ -> reload 3x -> YouTube VOD/live -> + / - / * shortcuts -> Link Inspector).
8. Submit for Chrome Web Store review ONLY after explicit owner approval.
`);

// 5. Render exact CWS-sized 1280x800 screenshots + 440x280 small promo + 1400x560 marquee promo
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
            sponsorBlock: { mode: 'disabled', categories: ['sponsor','intro','outro','selfpromo','interaction'], consentAcknowledged: false },
            filterUpdates: { autoUpdate: true, lastStatus: 'Using bundled offline protection lists' },
            showBadgeCount: true,
            downloadGuardian: { enabled: true, notifyOnSuspicious: true, autoCancelDoubleExtension: false, autoCancelBrowserDangerous: false, burstDetection: true, respectTrustedSites: true, interruptHighConfidence: false },
            cyberDefence: { scamShieldEnabled: true, redirectShieldEnabled: true, fakeDownloadDetectorEnabled: true, linkInspectorEnabled: true, webrtcPolicy: 'default', emergencyMode: { active: false } },
            adaptiveShield: { enabled: true, autoApplyHighConfidence: true, pausedUntil: 0 },
            allowlist: ['github.com'], customRulesText: '', customCosmeticRules: [{ host: 'news.example.org', selector: '.promo-banner' }],
            youtubeStudio: { panelVisible: true, latency: { enabled: true, catchUpRate: 1.4, aggressiveMode: true, bufferHealthThresholdSec: 1.0, autoAdjustBufferThreshold: true, seekToLiveHead: true, maxDelaySec: 1.0, displayPlaybackRate: false, displayLiveLatency: true, displayBufferHealth: false, displayEta: true, displayElapsedTime: false, overlayVisible: true }, playback: { preferredSpeed: 1.0, speedStep: 0.25, preferredQuality: 'auto', autoResume: true, autoPauseOnTabSwitch: false, autoCinema: false, shortcutsEnabled: true }, video: { brightness: 100, contrast: 100, saturation: 100 }, audio: { volumeBoostPct: 100, volumeNormalize: false, eqPreset: 'normal', eqGains: [0,0,0,0,0] }, layout: { hideShorts: false, hideRecommended: false, hideComments: false, hideEndScreens: false, distractionFree: false } }
          },
          health: { dnr: { status: 'ok' }, scripts: { status: 'ok' }, downloads: { status: 'ok' }, filters: { status: 'ok' }, storage: { status: 'ok' } },
          stats: { devModeSupported: true, totalMatched: 1582, downloadsChecked: 14, downloadsFlagged: 1, byRuleset: { easylist: 842, easyprivacy: 394, hagezi_light: 346 } },
          downloadLog: [{ filename: 'invoice.pdf.exe', severity: 'critical', cancelled: true, danger: 'safe', reasons: ['Disguised double extension detected (.pdf.exe).'], timestamp: '2026-12-27T00:10:00.000Z' }]
        };
      }
      if (msg.type === 'ADAPTIVE_GET_STATE') return { ok: true, adaptive: { version: 1, stats: { observationsRecorded: 18 }, learnedRules: [{ id: 'r1', siteHost: 'news.example.org', selector: '.sponsored-card-x' }, { id: 'r2', siteHost: 'blog.example.org', selector: '#native-promo-rail' }], candidates: [], featureWeights: {} } };
      if (msg.type === 'RUN_SECURITY_CHECKUP') return { ok: true, checks: [{ label: 'Core protection active', ok: true }, { label: 'Scam & phishing shield active', ok: true }, { label: 'Download Guardian Pro active', ok: true }, { label: 'Tracking link protection active', ok: true }, { label: 'Content scripts registered cleanly', ok: true }, { label: 'WebRTC privacy (Default — calls preserved)', ok: true }] };
      if (msg.type === 'GET_PERMISSION_STATUS') return { ok: true, permissions: [{ label: 'Notifications', supported: true, setting: 'ask' }, { label: 'Camera', supported: true, setting: 'ask' }, { label: 'Microphone', supported: true, setting: 'ask' }] };
      if (msg.type === 'GET_SECURITY_EVENTS') return { ok: true, events: [] };
      if (msg.type === 'GET_DIAGNOSTICS') return { ok: true, version: '2.0.0', storageBytesInUse: 5910, dnr: { availableStaticRuleCount: 315433, guaranteedStaticBudget: 30000, enabledRulesets: ['easylist'], dynamicSafe: 2, dynamicSafeMax: 30000, dynamicUnsafe: 0, dynamicUnsafeMax: 5000, dynamicRegex: 0, dynamicRegexMax: 1000 }, buildManifest: ${JSON.stringify(buildManifest)} };
      return { ok: true };
    }
  },
  tabs: { query: async () => [{ id: 1, url: 'https://news.example.org/' }], create: async () => {}, reload: async () => {} }
};
</script>`;

const popupShowcase = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
body{margin:0;width:1280px;height:800px;display:flex;align-items:center;justify-content:center;gap:76px;background:radial-gradient(640px 420px at 82% 18%,rgba(139,124,255,.22),transparent 70%),radial-gradient(560px 380px at 18% 82%,rgba(66,232,208,.18),transparent 70%),#080d18;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f5f8ff}
.copy{max-width:460px}
.pill{display:inline-block;margin-bottom:14px;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:700;color:#42e8d0;border:1px solid rgba(66,232,208,.36);background:rgba(66,232,208,.1)}
h1{margin:0 0 12px;font-size:44px;letter-spacing:-.03em;line-height:1.1}
p{margin:0 0 14px;font-size:17px;color:#9aa9c2;line-height:1.5}
.meta{font-size:13px;color:#6f809d}
iframe{width:336px;height:448px;border:none;border-radius:16px;box-shadow:0 24px 64px rgba(0,0,0,.55)}
</style></head><body>
<div class="copy"><span class="pill">LOCAL-FIRST · ZERO TELEMETRY</span><h1>UDAAN Shield</h1><p>Compact ad blocking, Adaptive Shield, Cyber Defence, and YouTube Live Stream controls — built by Anand (UDAAN).</p><div class="meta">udaan.live · @anand.qk · GPL-3.0-only</div></div>
<iframe src="/popup/popup.html"></iframe>
</body></html>`;

const promoSmallHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
body{margin:0;width:440px;height:280px;display:flex;align-items:center;justify-content:center;background:radial-gradient(320px 200px at 85% 15%,rgba(139,124,255,.32),transparent 70%),radial-gradient(280px 180px at 15% 85%,rgba(66,232,208,.28),transparent 70%),#080d18;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f5f8ff;text-align:center}
.pill{display:inline-block;margin:8px 0 10px;padding:3px 11px;border-radius:999px;font-size:10.5px;font-weight:700;color:#42e8d0;border:1px solid rgba(66,232,208,.4);background:rgba(66,232,208,.1)}
h1{margin:0 0 5px;font-size:27px;letter-spacing:-.02em}
p{margin:0 0 6px;font-size:12.5px;color:#cfd9ea}
span.by{font-size:11px;color:#9aa9c2}
</style></head><body><div><img src="/assets/udaan-logo.svg" width="54" height="54"><br><span class="pill">ZERO TELEMETRY · FREE</span><h1>UDAAN Shield</h1><p>Adaptive Shield · Cyber Defence · YouTube</p><span class="by">by Anand · udaan.live</span></div></body></html>`;

const promoMarqueeHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
body{margin:0;width:1400px;height:560px;display:flex;align-items:center;justify-content:center;gap:64px;background:radial-gradient(760px 420px at 82% 20%,rgba(139,124,255,.28),transparent 70%),radial-gradient(640px 380px at 18% 82%,rgba(66,232,208,.24),transparent 70%),#080d18;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f5f8ff}
.pill{display:inline-block;margin-bottom:14px;padding:5px 14px;border-radius:999px;font-size:12px;font-weight:700;color:#42e8d0;border:1px solid rgba(66,232,208,.4);background:rgba(66,232,208,.1)}
h1{margin:0 0 12px;font-size:62px;letter-spacing:-.03em}
p{margin:0 0 16px;font-size:22px;color:#cfd9ea}
.by{font-size:15px;color:#9aa9c2}
</style></head><body><img src="/assets/udaan-logo.svg" width="176" height="176"><div><span class="pill">LOCAL-FIRST · OPEN SOURCE · ZERO TELEMETRY</span><h1>UDAAN Shield 2.0</h1><p>Adaptive Ad Blocking · Cyber Defence · YouTube Live Stream Latency Control</p><div class="by">Built by Anand · UDAAN · udaan.live</div></div></body></html>`;

const liveShowcase = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="/content/youtube-studio.css"><style>
body{margin:0;width:1280px;height:800px;background:radial-gradient(800px 440px at 32% 45%,#1d2d4a,#080d18 72%);position:relative;overflow:hidden;font-family:-apple-system,Segoe UI,sans-serif;color:#f5f8ff}
.tag{position:absolute;top:24px;left:28px;font-size:20px;font-weight:700;letter-spacing:-.02em}
.sub{position:absolute;top:54px;left:28px;font-size:13px;color:#9aa9c2}
.fake-bar{position:absolute;bottom:0;left:0;right:0;height:52px;background:linear-gradient(transparent,rgba(0,0,0,.8));display:flex;align-items:center;justify-content:flex-end;padding:0 24px;font-size:13px;color:#cfd9ea}
</style></head><body>
<div class="tag">YouTube AdBlock &amp; Live Stream Overlay</div>
<div class="sub">Minimal player popover · Draggable live overlay · + / − / * speed shortcuts</div>
<div class="udaan-live-overlay" style="top:24px;right:28px"><div class="ulo-lines"><div class="ulo-line">LIVE DELAY: 0.8s</div><div class="ulo-line">CATCHING UP: 1.4x</div><div class="ulo-line">ETA: 2s</div></div><button class="ulo-hide">×</button></div>
<div class="udaan-speed-osd visible">1.25×</div>
<div id="udaan-yt-popover" style="bottom:64px;right:28px;width:248px">
  <div class="uyt-head"><span class="uyt-brand">UDAAN — YouTube AdBlock</span><button class="uyt-close">Close</button></div>
  <button class="uyt-btn primary">Ad blocking: ON</button>
  <button class="uyt-btn">Live &amp; Player Settings ›</button>
</div>
<div class="fake-bar">UDAAN Shield 2.0 · by Anand (udaan.live)</div>
</body></html>`;

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url || '/', 'http://127.0.0.1').pathname;
  const routes = {
    '/__popup.html': popupShowcase,
    '/__promo_small.html': promoSmallHtml,
    '/__promo_marquee.html': promoMarqueeHtml,
    '/__live.html': liveShowcase,
  };
  if (routes[p]) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(routes[p]); return; }
  const fp = path.join(DIST, p === '/' ? 'options/options.html' : p);
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('404'); return; }
  const ext = path.extname(fp);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  res.end(ext === '.html' ? fs.readFileSync(fp, 'utf8').replace('<head>', `<head>${mockChrome}`) : fs.readFileSync(fp));
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'udaan-cws-'));

const jobs = [
  { out: path.join(FINAL, 'screenshots', '1-compact-popup-1280x800.png'), url: `http://127.0.0.1:${port}/__popup.html`, w: 1280, h: 800 },
  { out: path.join(FINAL, 'screenshots', '2-dashboard-home-1280x800.png'), url: `http://127.0.0.1:${port}/options/options.html#home`, w: 1280, h: 800 },
  { out: path.join(FINAL, 'screenshots', '3-youtube-live-settings-1280x800.png'), url: `http://127.0.0.1:${port}/options/options.html#youtube`, w: 1280, h: 800 },
  { out: path.join(FINAL, 'screenshots', '4-youtube-live-overlay-1280x800.png'), url: `http://127.0.0.1:${port}/__live.html`, w: 1280, h: 800 },
  { out: path.join(FINAL, 'promo', 'promo-small-440x280.png'), url: `http://127.0.0.1:${port}/__promo_small.html`, w: 440, h: 280 },
  { out: path.join(FINAL, 'promo', 'promo-marquee-1400x560.png'), url: `http://127.0.0.1:${port}/__promo_marquee.html`, w: 1400, h: 560 },
];

for (const j of jobs) {
  await execFileAsync(chromePath, [`--user-data-dir=${tmp}`, '--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${j.w},${j.h}`, `--screenshot=${j.out}`, j.url], { timeout: 15000 });
  console.log(`[final-upload] Rendered ${path.relative(FINAL, j.out)} (${fs.statSync(j.out).size} bytes)`);
}

server.close();
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
console.log(`[final-upload] COMPLETE -> ${FINAL}`);

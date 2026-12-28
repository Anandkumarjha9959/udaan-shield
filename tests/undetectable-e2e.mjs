// tests/undetectable-e2e.mjs — Real Google Chrome E2E verification for Undetectable Mode (v2.1.0)
// Launches isolated temp profile(s), loads dist/ via CDP Extensions.loadUnpacked, tests:
// - Undetectable Mode ON vs OFF vs per-website override
// - 8 detection vectors (bait, real ads preserved, script stubs, DOM visibility, stealth CSS,
//   anti-adblock overlays, dynamic overlays, narrow fetch probe fallback)
// - False positives (login, paywall, checkout, cookie dialogs untouched)
// - Popup screenshot capture + toggle verification
// - Restart persistence
// - CPU & RAM metrics via CDP Performance.getMetrics

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SCREENSHOT_DIR = path.join(ROOT, 'docs', 'screenshots');

function findChrome() {
  const candidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const chromePath = findChrome();
if (!chromePath) {
  console.log('[undetectable-e2e] SKIP: Chrome/Chromium not found.');
  process.exit(0);
}

function createServer() {
  return http.createServer((req, res) => {
    const url = req.url || '/';
    if (url.startsWith('/pagead/js/adsbygoogle.js') || url.startsWith('/ads.js')) {
      res.writeHead(404, { 'Content-Type': 'application/javascript' });
      res.end('// missing');
      return;
    }
    if (url.startsWith('/api/data')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, source: 'server' }));
      return;
    }
    if (url.startsWith('/api/fail')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>UDAAN Test Page</title></head>
      <body style="overflow:hidden">
        <main>
          <h1 id="headline">Main Article Heading</h1>
          <p id="content">Genuine content must stay intact.</p>
          <button id="real-btn" type="button">Download Report</button>

          <!-- Empty decoy bait elements (matched by generic-core.css) -->
          <div id="AD_300" style="width:300px;height:250px;">&nbsp;</div>
          <div class="ad-slot" id="empty-bait-slot" style="width:300px;height:250px;"></div>

          <!-- Real ad elements (MUST remain hidden by cosmetic rules!) -->
          <div class="ad-slot" id="real-ad-slot"><a href="https://ads.example.test">Sponsored Offer: Buy Now!</a></div>
          <div id="AD_300_check" class="ad-slot"><span>Paid Advertisement Content</span></div>

          <!-- Anti-adblock warning overlay (MUST be suppressed when UM is ON) -->
          <div role="dialog" id="anti-adblock" style="position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9999;">
            <h2>Ad blocker detected</h2>
            <p>Please disable your ad blocker to continue reading.</p>
          </div>

          <!-- Protected overlays (MUST NEVER be suppressed!) -->
          <div role="dialog" id="login-modal" style="position:fixed;top:10px;left:10px;">
            <h2>Sign in to your account</h2>
            <form><input type="password" placeholder="Password" /></form>
          </div>
          <div role="dialog" id="paywall-modal" style="position:fixed;top:10px;right:10px;">
            <h2>Subscribe to read the full article</h2>
            <p>Subscription required. Start your free trial today.</p>
          </div>
          <div role="dialog" id="cookie-modal" style="position:fixed;bottom:10px;left:10px;">
            <h2>Cookie consent preferences</h2>
            <p>Manage your cookie settings.</p>
          </div>
        </main>
        <script>
          window.__injectLateOverlay = () => {
            const d = document.createElement('div');
            d.id = 'late-anti-adblock';
            d.style.cssText = 'position:fixed;bottom:0;right:0;z-index:9998;background:#111;color:#fff;';
            d.textContent = 'We noticed you are using an ad blocker. Please allow ads on this site.';
            document.body.appendChild(d);
          };
          window.__collectReport = async () => {
            const isHidden = (el) => !el || getComputedStyle(el).display === 'none' || el.offsetHeight === 0;
            const hasExtLeak = [...document.querySelectorAll('link,style')].some((el) => {
              const id = el.id || '';
              const href = el.getAttribute('href') || '';
              return id.startsWith('udaan-cosmetic') || href.includes('chrome-extension://');
            });
            let sheetLeak = false;
            try {
              sheetLeak = [...document.styleSheets].some((s) => (s.href || '').includes('chrome-extension://'));
            } catch {}

            let gptCmdRan = false;
            if (window.googletag && window.googletag.cmd) {
              window.googletag.cmd.push(() => { gptCmdRan = true; });
            }

            let probeAdOk = false;
            let probeAdsJsOk = false;
            let normalApiData = null;
            let normalFailStatus = null;
            try { const r = await fetch('/pagead/js/adsbygoogle.js'); probeAdOk = r.ok; } catch {}
            try { const r = await fetch('/ads.js'); probeAdsJsOk = r.ok; } catch {}
            try { const r = await fetch('/api/data'); normalApiData = await r.json(); } catch {}
            try { const r = await fetch('/api/fail'); normalFailStatus = r.status; } catch {}

            const bait1 = document.getElementById('AD_300');
            const bait2 = document.getElementById('empty-bait-slot');
            const realAd1 = document.getElementById('real-ad-slot');
            const realAd2 = document.getElementById('AD_300_check');
            const anti = document.getElementById('anti-adblock');
            const late = document.getElementById('late-anti-adblock');
            const login = document.getElementById('login-modal');
            const paywall = document.getElementById('paywall-modal');
            const cookie = document.getElementById('cookie-modal');

            return {
              baitAd300Visible: !isHidden(bait1) && bait1.offsetHeight > 0,
              baitSlotVisible: !isHidden(bait2) && bait2.offsetHeight > 0,
              realAd1Hidden: isHidden(realAd1),
              realAd2Hidden: isHidden(realAd2),
              domExtLeak: hasExtLeak,
              stylesheetLeak: sheetLeak,
              canRunAds: window.canRunAds,
              isAdBlockActive: window.isAdBlockActive,
              googleAdStatus: window.google_ad_status,
              adsbygoogleOk: Array.isArray(window.adsbygoogle) && window.adsbygoogle.loaded === true,
              googletagOk: Boolean(window.googletag && window.googletag.apiReady === true && gptCmdRan),
              probeAdOk,
              probeAdsJsOk,
              normalApiUntouched: normalApiData?.source === 'server',
              normalFailUntouched: normalFailStatus === 404,
              antiOverlayHidden: isHidden(anti),
              lateOverlayHidden: late ? isHidden(late) : null,
              bodyScrollUnlocked: getComputedStyle(document.body).overflow !== 'hidden',
              loginPreserved: !isHidden(login),
              paywallPreserved: !isHidden(paywall),
              cookiePreserved: !isHidden(cookie),
              contentIntact: document.getElementById('content')?.textContent === 'Genuine content must stay intact.',
            };
          };
        </script>
      </body></html>`);
  });
}

function callCdp(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const handler = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) {
        ws.removeEventListener('message', handler);
        if (m.error) reject(new Error(`${method}: ${m.error.message}`));
        else resolve(m.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function launchChrome(userDataDir, debugPort) {
  const proc = spawn(chromePath, [
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    `--remote-debugging-port=${debugPort}`,
    '--enable-unsafe-extension-debugging',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let ver = null;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (r.ok) { ver = await r.json(); break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!ver) throw new Error('Chrome CDP timed out');
  const bws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { bws.onopen = res; bws.onerror = rej; });
  return { proc, bws };
}

async function openAndEvaluate(bws, debugPort, url, waitMs = 1200, injectLate = false) {
  const t = await callCdp(bws, Math.floor(Math.random() * 1e6), 'Target.createTarget', { url });
  await new Promise((r) => setTimeout(r, waitMs));
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const page = targets.find((x) => x.id === t.targetId);
  const pws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { pws.onopen = res; pws.onerror = rej; });
  const errors = [];
  pws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params?.exceptionDetails?.text || 'exception');
  });
  await callCdp(pws, 1, 'Runtime.enable');
  await callCdp(pws, 2, 'Performance.enable');
  if (injectLate) {
    await callCdp(pws, 3, 'Runtime.evaluate', { expression: 'window.__injectLateOverlay()' });
    await new Promise((r) => setTimeout(r, 500));
  }
  const ev = await callCdp(pws, 4, 'Runtime.evaluate', {
    expression: 'window.__collectReport()',
    awaitPromise: true,
    returnByValue: true,
  });
  const met = await callCdp(pws, 5, 'Performance.getMetrics');
  const mMap = Object.fromEntries(met.metrics.map((m) => [m.name, m.value]));
  pws.close();
  await callCdp(bws, Math.floor(Math.random() * 1e6), 'Target.closeTarget', { targetId: t.targetId });
  return {
    report: ev.result.value,
    errors,
    perf: {
      JSHeapUsedSizeMB: +(mMap.JSHeapUsedSize / 1048576).toFixed(2),
      Nodes: mMap.Nodes,
      ScriptDurationMs: +(mMap.ScriptDuration * 1000).toFixed(2),
      TaskDurationMs: +(mMap.TaskDuration * 1000).toFixed(2),
    },
  };
}

async function sendExtMessage(bws, debugPort, extId, payload) {
  const t = await callCdp(bws, Math.floor(Math.random() * 1e6), 'Target.createTarget', {
    url: `chrome-extension://${extId}/popup/popup.html`,
  });
  await new Promise((r) => setTimeout(r, 350));
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const page = targets.find((x) => x.id === t.targetId);
  if (!page) throw new Error('Extension popup target not found');
  const pws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { pws.onopen = res; pws.onerror = rej; });
  const ev = await callCdp(pws, 1, 'Runtime.evaluate', {
    expression: `chrome.runtime.sendMessage(${JSON.stringify(payload)})`,
    awaitPromise: true,
    returnByValue: true,
  });
  pws.close();
  await callCdp(bws, Math.floor(Math.random() * 1e6), 'Target.closeTarget', { targetId: t.targetId });
  return ev.result?.value;
}

async function readStoredUm(bws, debugPort, extId) {
  const t = await callCdp(bws, Math.floor(Math.random() * 1e6), 'Target.createTarget', {
    url: `chrome-extension://${extId}/popup/popup.html`,
  });
  await new Promise((r) => setTimeout(r, 350));
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const page = targets.find((x) => x.id === t.targetId);
  const pws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { pws.onopen = res; pws.onerror = rej; });
  const ev = await callCdp(pws, 1, 'Runtime.evaluate', {
    expression: `chrome.storage.local.get('settings').then(d => ({ um: d.settings?.undetectableMode, uiChecked: document.getElementById('input-undetectable-toggle')?.checked }))`,
    awaitPromise: true,
    returnByValue: true,
  });
  pws.close();
  await callCdp(bws, Math.floor(Math.random() * 1e6), 'Target.closeTarget', { targetId: t.targetId });
  return ev.result?.value;
}

async function capturePopupScreenshot(bws, debugPort, extId) {
  const t = await callCdp(bws, 901, 'Target.createTarget', {
    url: `chrome-extension://${extId}/popup/popup.html`,
  });
  await new Promise((r) => setTimeout(r, 700));
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const page = targets.find((x) => x.id === t.targetId);
  const pws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { pws.onopen = res; pws.onerror = rej; });
  const metrics = await callCdp(pws, 1, 'Runtime.evaluate', {
    expression: `({
      width: Math.ceil(document.body.getBoundingClientRect().width),
      height: Math.ceil(document.body.getBoundingClientRect().height),
      version: document.getElementById('version-label')?.textContent,
      umChecked: document.getElementById('input-undetectable-toggle')?.checked,
      umLabel: document.getElementById('input-undetectable-toggle')?.closest('.gp-row')?.querySelector('.gp-label')?.textContent,
      umSub: document.getElementById('um-sub')?.textContent,
      adaptiveLabel: document.getElementById('input-adaptive-toggle')?.closest('.gp-row')?.querySelector('.gp-label')?.textContent,
      instagramHref: document.querySelector('a[href*="instagram"]')?.getAttribute('href')
    })`,
    returnByValue: true,
  });
  const info = metrics.result.value;
  await callCdp(pws, 2, 'Emulation.setDeviceMetricsOverride', {
    width: Math.max(336, info.width),
    height: Math.max(480, info.height + 16),
    deviceScaleFactor: 2,
    mobile: false,
  });
  await new Promise((r) => setTimeout(r, 250));
  const shot = await callCdp(pws, 3, 'Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const outPath = path.join(SCREENSHOT_DIR, 'popup-v21.png');
  fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
  pws.close();
  await callCdp(bws, 902, 'Target.closeTarget', { targetId: t.targetId });
  return { info, outPath };
}

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'udaan-um-e2e-'));
const dport = 9500 + Math.floor(Math.random() * 200);

const results = { passed: [], failed: [], metrics: {} };
const assertCheck = (name, cond, detail = '') => {
  if (cond) results.passed.push(name);
  else results.failed.push(`${name}${detail ? ` (${detail})` : ''}`);
};

try {
  // === SESSION 1 ===
  let { proc, bws } = await launchChrome(tmpDir, dport);
  const loaded = await callCdp(bws, 1, 'Extensions.loadUnpacked', { path: DIST });
  const extId = loaded.id;
  await new Promise((r) => setTimeout(r, 1200));

  // Verify popup renders cleanly and capture screenshot
  const popup = await capturePopupScreenshot(bws, dport, extId);
  results.popup = popup.info;
  assertCheck('popup version is v2.2.0', popup.info.version === 'v2.2.0', popup.info.version);
  assertCheck('popup Undetectable Mode label exact', popup.info.umLabel === 'Undetectable Mode', popup.info.umLabel);
  assertCheck('popup Undetectable Mode subtitle exact', popup.info.umSub === 'Reduces ad-block detection', popup.info.umSub);
  assertCheck('popup Undetectable Mode checked by default', popup.info.umChecked === true);
  assertCheck('popup Instagram link preserved', popup.info.instagramHref === 'https://www.instagram.com/anand.qk/', popup.info.instagramHref);

  // Test 1: Undetectable Mode ON (default)
  const onRes = await openAndEvaluate(bws, dport, `http://127.0.0.1:${port}/test?utm_source=x&keep=1`, 1400, true);
  results.modeOn = onRes.report;
  results.metrics.modeOn = onRes.perf;
  assertCheck('ON: zero page exceptions', onRes.errors.length === 0, onRes.errors.join('; '));
  assertCheck('ON: empty bait #AD_300 stays measurable', onRes.report.baitAd300Visible);
  assertCheck('ON: empty bait .ad-slot stays measurable', onRes.report.baitSlotVisible);
  assertCheck('ON: real ad 1 stays hidden', onRes.report.realAd1Hidden);
  assertCheck('ON: real ad 2 stays hidden', onRes.report.realAd2Hidden);
  assertCheck('ON: zero DOM chrome-extension leak', !onRes.report.domExtLeak);
  assertCheck('ON: zero document.styleSheets leak', !onRes.report.stylesheetLeak);
  assertCheck('ON: canRunAds === true', onRes.report.canRunAds === true);
  assertCheck('ON: isAdBlockActive === false', onRes.report.isAdBlockActive === false);
  assertCheck('ON: google_ad_status === 1', onRes.report.googleAdStatus === 1);
  assertCheck('ON: adsbygoogle array + loaded', onRes.report.adsbygoogleOk);
  assertCheck('ON: googletag stub + cmd queue', onRes.report.googletagOk);
  assertCheck('ON: fetch /pagead/js/adsbygoogle.js probe 200', onRes.report.probeAdOk);
  assertCheck('ON: fetch /ads.js probe 200', onRes.report.probeAdsJsOk);
  assertCheck('ON: normal /api/data untouched', onRes.report.normalApiUntouched);
  assertCheck('ON: normal /api/fail 404 untouched', onRes.report.normalFailUntouched);
  assertCheck('ON: anti-adblock overlay hidden', onRes.report.antiOverlayHidden);
  assertCheck('ON: late dynamic anti-adblock overlay hidden', onRes.report.lateOverlayHidden);
  assertCheck('ON: body scroll unlocked after overlay hidden', onRes.report.bodyScrollUnlocked);
  assertCheck('ON: login modal preserved', onRes.report.loginPreserved);
  assertCheck('ON: paywall modal preserved', onRes.report.paywallPreserved);
  assertCheck('ON: cookie modal preserved', onRes.report.cookiePreserved);
  assertCheck('ON: legitimate content intact', onRes.report.contentIntact);

  // Test 2: Per-website override OFF on 127.0.0.1 while global remains ON
  const rSite = await sendExtMessage(bws, dport, extId, { type: 'SET_UNDETECTABLE_SITE', hostname: '127.0.0.1', mode: false });
  assertCheck('SITE_OFF message ok', rSite?.ok === true, JSON.stringify(rSite));
  await new Promise((r) => setTimeout(r, 600));
  const siteOffRes = await openAndEvaluate(bws, dport, `http://127.0.0.1:${port}/test`, 1200, false);
  results.siteOverrideOff = siteOffRes.report;
  assertCheck('SITE_OFF (127.0.0.1): canRunAds undefined', siteOffRes.report.canRunAds === undefined, String(siteOffRes.report.canRunAds));
  assertCheck('SITE_OFF (127.0.0.1): probe returns real 404', siteOffRes.report.probeAdOk === false);
  assertCheck('SITE_OFF (127.0.0.1): overlay remains visible', siteOffRes.report.antiOverlayHidden === false);
  assertCheck('SITE_OFF (127.0.0.1): real ads still hidden', siteOffRes.report.realAd1Hidden);

  // Verify localhost (not overridden) still has Undetectable Mode active!
  const localOnRes = await openAndEvaluate(bws, dport, `http://localhost:${port}/test`, 1200, false);
  assertCheck('SITE_OFF leaves localhost active (canRunAds=true)', localOnRes.report.canRunAds === true);
  assertCheck('SITE_OFF leaves localhost active (overlay hidden)', localOnRes.report.antiOverlayHidden === true);

  // Clear per-site override and turn global OFF
  await sendExtMessage(bws, dport, extId, { type: 'SET_UNDETECTABLE_SITE', hostname: '127.0.0.1', mode: 'default' });
  const rOff = await sendExtMessage(bws, dport, extId, { type: 'SET_SETTINGS_PATCH', patch: { undetectableMode: { enabled: false } } });
  assertCheck('GLOBAL_OFF message ok', rOff?.ok === true, JSON.stringify(rOff));
  await new Promise((r) => setTimeout(r, 600));
  const offRes = await openAndEvaluate(bws, dport, `http://127.0.0.1:${port}/test`, 1200, false);
  results.modeOff = offRes.report;
  results.metrics.modeOff = offRes.perf;
  assertCheck('GLOBAL_OFF: canRunAds undefined', offRes.report.canRunAds === undefined, String(offRes.report.canRunAds));
  assertCheck('GLOBAL_OFF: adsbygoogle undefined', offRes.report.adsbygoogleOk === false);
  assertCheck('GLOBAL_OFF: fetch probe returns real 404', offRes.report.probeAdOk === false);
  assertCheck('GLOBAL_OFF: anti-adblock overlay visible', offRes.report.antiOverlayHidden === false);
  assertCheck('GLOBAL_OFF: real ads still hidden', offRes.report.realAd1Hidden);

  // Save a per-site override to verify persistence across Chrome restart
  await sendExtMessage(bws, dport, extId, { type: 'SET_UNDETECTABLE_SITE', hostname: 'example.com', mode: true });
  await new Promise((r) => setTimeout(r, 400));

  bws.close();
  proc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 900));

  // === SESSION 2 (full browser restart, same profile dir) ===
  const dport2 = dport + 1;
  ({ proc, bws } = await launchChrome(tmpDir, dport2));
  const loaded2 = await callCdp(bws, 1, 'Extensions.loadUnpacked', { path: DIST });
  const extId2 = loaded2.id;
  await new Promise((r) => setTimeout(r, 1200));
  const persisted = await readStoredUm(bws, dport2, extId2);
  results.persistedAfterRestart = persisted;
  assertCheck('RESTART: undetectableMode.enabled=false persisted', persisted?.um?.enabled === false, JSON.stringify(persisted));
  assertCheck('RESTART: popup checkbox reflects persisted false', persisted?.uiChecked === false, JSON.stringify(persisted));
  assertCheck('RESTART: siteModes[example.com]=true persisted', persisted?.um?.siteModes?.['example.com'] === true, JSON.stringify(persisted));

  bws.close();
  proc.kill('SIGTERM');
} finally {
  server.close();
  await new Promise((r) => setTimeout(r, 400));
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(JSON.stringify(results, null, 2));
if (results.failed.length > 0) {
  console.error(`[undetectable-e2e] FAIL (${results.failed.length} failed):`, results.failed);
  process.exit(1);
}
console.log(`[undetectable-e2e] PASS — ${results.passed.length}/${results.passed.length} real Chrome checks passed.`);

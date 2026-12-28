// tests/youtube-block-first-e2e.mjs — Real Google Chrome 158 verification for Block-First YouTube AdBlock (v2.2.0)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SCREENSHOT_DIR = path.join(ROOT, 'docs', 'screenshots');

const chromePath = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
if (!chromePath) {
  console.log('[yt-e2e] SKIP: Chrome/Chromium not found.');
  process.exit(0);
}

function callCdp(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const h = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) {
        ws.removeEventListener('message', h);
        m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result);
      }
    };
    ws.addEventListener('message', h);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function openExtPage(bws, dport, extId, relPath) {
  const t = await callCdp(bws, Math.floor(Math.random() * 1e6), 'Target.createTarget', {
    url: `chrome-extension://${extId}/${relPath}`,
  });
  await new Promise((r) => setTimeout(r, 600));
  const list = await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json();
  const page = list.find((x) => x.id === t.targetId);
  const pws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { pws.onopen = res; pws.onerror = rej; });
  return { pws, targetId: t.targetId };
}

async function evalOn(pws, expression) {
  const ev = await callCdp(pws, Math.floor(Math.random() * 1e6), 'Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (ev.exceptionDetails) throw new Error(ev.exceptionDetails.text || 'eval exception');
  return ev.result?.value;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'udaan-yt-e2e-'));
const dport = 9700 + Math.floor(Math.random() * 150);
const proc = spawn(chromePath, [
  `--user-data-dir=${tmpDir}`,
  '--headless=new',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  `--remote-debugging-port=${dport}`,
  '--enable-unsafe-extension-debugging',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

const passed = [];
const failed = [];
const check = (name, cond, detail = '') => {
  if (cond) passed.push(name);
  else failed.push(`${name}${detail ? ` (${detail})` : ''}`);
};

try {
  let ver = null;
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`http://127.0.0.1:${dport}/json/version`); if (r.ok) { ver = await r.json(); break; } } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  const bws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r) => { bws.onopen = r; });

  const loaded = await callCdp(bws, 1, 'Extensions.loadUnpacked', { path: DIST });
  const extId = loaded.id;
  await new Promise((r) => setTimeout(r, 1200));

  const { pws, targetId } = await openExtPage(bws, dport, extId, 'popup/popup.html');

  // 1. Verify youtube_ads ruleset is actually enabled in live Chrome DNR engine
  const enabledRulesets = await evalOn(pws, `chrome.declarativeNetRequest.getEnabledRulesets()`);
  check('Chrome DNR enabled youtube_ads ruleset', enabledRulesets.includes('youtube_ads'), JSON.stringify(enabledRulesets));

  // 2. Test real Chrome DNR rule matching against YouTube ad vs legitimate playback URLs
  const dnrTest = await evalOn(pws, `(async () => {
    const cases = [
      { url: 'https://www.youtube.com/pagead/adview?ai=123', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://www.youtube.com/youtubei/v1/player/ad_break?key=x', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://www.youtube.com/get_midroll_info?v=abc', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://www.youtube.com/api/stats/ads?ns=yt', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://www.youtube.com/ptracking?html5=1', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://ads.youtube.com/ad.js', type: 'script', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://rr1---sn.googlevideo.com/videoplayback?oad=1&itag=18', type: 'media', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://rr1---sn.googlevideo.com/videoplayback?itag=18&adformat=15_2', type: 'media', init: 'https://www.youtube.com', expectBlock: true },
      { url: 'https://googleads.g.doubleclick.net/pagead/ads', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: true },
      // Legitimate playback, seeking, subtitles, playlists, Shorts, live MUST NOT be blocked!
      { url: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: false },
      { url: 'https://www.youtube.com/api/timedtext?v=abc&lang=en', type: 'xmlhttprequest', init: 'https://www.youtube.com', expectBlock: false },
      { url: 'https://rr1---sn.googlevideo.com/videoplayback?expire=999&itag=137&download=1&preload=1', type: 'media', init: 'https://www.youtube.com', expectBlock: false },
      { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', type: 'main_frame', init: 'https://www.youtube.com', expectBlock: false },
      { url: 'https://www.youtube.com/playlist?list=PL12345', type: 'main_frame', init: 'https://www.youtube.com', expectBlock: false },
      { url: 'https://www.youtube.com/shorts/abc123', type: 'main_frame', init: 'https://www.youtube.com', expectBlock: false },
    ];
    const out = [];
    for (const c of cases) {
      const r = await chrome.declarativeNetRequest.testMatchOutcome({ url: c.url, type: c.type, initiator: c.init });
      const blocked = r.matchedRules.some((m) => m.rulesetId === 'youtube_ads' || m.rulesetId === 'easylist' || m.rulesetId === 'easyprivacy');
      out.push({ url: c.url, expectBlock: c.expectBlock, blocked, rules: r.matchedRules });
    }
    return out;
  })()`);

  for (const row of dnrTest) {
    check(
      `DNR ${row.expectBlock ? 'BLOCKS' : 'ALLOWS'} ${row.url.replace('https://', '')}`,
      row.blocked === row.expectBlock,
      `blocked=${row.blocked} rules=${JSON.stringify(row.rules)}`
    );
  }

  // 3. Verify blocked vs skipped stats separation via real SW messages
  const rBlock = await evalOn(pws, `chrome.runtime.sendMessage({ type: 'REPORT_YT_BLOCKED', count: 5 })`);
  const rSkip = await evalOn(pws, `chrome.runtime.sendMessage({ type: 'REPORT_YT_SKIP' })`);
  check('REPORT_YT_BLOCKED increments youtubeAdsBlocked to 5', rBlock?.ok && rBlock.youtubeAdsBlocked === 5, JSON.stringify(rBlock));
  check('REPORT_YT_SKIP increments youtubeAdsSkipped to 1 independently', rSkip?.ok && rSkip.youtubeAdsSkipped === 1, JSON.stringify(rSkip));

  // Verify popup displays "5 blocked · 1 skipped" cleanly after reload + capture screenshot
  await callCdp(pws, 90, 'Page.reload');
  await new Promise((r) => setTimeout(r, 700));
  const popupInfo = await evalOn(pws, `({
    version: document.getElementById('version-label')?.textContent,
    ytSub: document.getElementById('yt-sub')?.textContent,
    umLabel: document.getElementById('input-undetectable-toggle')?.closest('.gp-row')?.querySelector('.gp-label')?.textContent,
    width: Math.ceil(document.body.getBoundingClientRect().width),
    height: Math.ceil(document.body.getBoundingClientRect().height),
  })`);
  check('popup shows v2.2.0', popupInfo.version === 'v2.2.0', popupInfo.version);
  check('popup shows separate blocked/skipped stats', popupInfo.ytSub === '5 blocked · 1 skipped', popupInfo.ytSub);
  check('popup keeps Undetectable Mode toggle', popupInfo.umLabel === 'Undetectable Mode', popupInfo.umLabel);

  await callCdp(pws, 91, 'Emulation.setDeviceMetricsOverride', {
    width: Math.max(336, popupInfo.width),
    height: Math.max(460, popupInfo.height + 16),
    deviceScaleFactor: 2,
    mobile: false,
  });
  await new Promise((r) => setTimeout(r, 200));
  const shot = await callCdp(pws, 92, 'Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  fs.writeFileSync(path.join(SCREENSHOT_DIR, 'popup-v22.png'), Buffer.from(shot.data, 'base64'));
  pws.close();
  await callCdp(bws, 93, 'Target.closeTarget', { targetId });

  // 4. Verify Dashboard YouTube Studio shows separate stats cleanly
  const dash = await openExtPage(bws, dport, extId, 'options/options.html#youtube');
  const dashStats = await evalOn(dash.pws, `({
    blocked: document.getElementById('ys-stat-blocked')?.textContent,
    skipped: document.getElementById('ys-stat-skipped')?.textContent,
  })`);
  check('Dashboard YouTube Studio shows blocked=5', dashStats.blocked === '5', JSON.stringify(dashStats));
  check('Dashboard YouTube Studio shows skipped=1', dashStats.skipped === '1', JSON.stringify(dashStats));

  // 5. Verify toggling youtubeEnabled=false cleanly disables youtube_ads ruleset & scripts
  await evalOn(dash.pws, `chrome.runtime.sendMessage({ type: 'SET_SETTINGS_PATCH', patch: { youtubeEnabled: false } })`);
  await new Promise((r) => setTimeout(r, 400));
  const offRulesets = await evalOn(dash.pws, `chrome.declarativeNetRequest.getEnabledRulesets()`);
  const offScripts = await evalOn(dash.pws, `chrome.scripting.getRegisteredContentScripts().then(s => s.map(x => x.id))`);
  check('Disabling youtubeEnabled disables youtube_ads ruleset', !offRulesets.includes('youtube_ads'), JSON.stringify(offRulesets));
  check('Disabling youtubeEnabled unregisters udaan-yt-main & udaan-yt-isolated', !offScripts.includes('udaan-yt-main') && !offScripts.includes('udaan-yt-isolated'), JSON.stringify(offScripts));

  // Re-enable cleanly and verify restored
  await evalOn(dash.pws, `chrome.runtime.sendMessage({ type: 'SET_SETTINGS_PATCH', patch: { youtubeEnabled: true } })`);
  await new Promise((r) => setTimeout(r, 400));
  const onRulesets = await evalOn(dash.pws, `chrome.declarativeNetRequest.getEnabledRulesets()`);
  const onScripts = await evalOn(dash.pws, `chrome.scripting.getRegisteredContentScripts().then(s => ({ ids: s.map(x => x.id), isoRunAt: s.find(x => x.id === 'udaan-yt-isolated')?.runAt }))`);
  check('Re-enabling youtubeEnabled re-enables youtube_ads ruleset', onRulesets.includes('youtube_ads'));
  check('Re-enabling youtubeEnabled registers udaan-yt-isolated at document_start', onScripts.isoRunAt === 'document_start', JSON.stringify(onScripts));

  dash.pws.close();
  bws.close();
} finally {
  proc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 400));
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(JSON.stringify({ passed: passed.length, failed, checks: passed }, null, 2));
if (failed.length > 0) process.exit(1);
console.log(`[yt-e2e] PASS — ${passed.length}/${passed.length} real Chrome checks passed.`);

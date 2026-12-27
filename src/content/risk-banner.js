// src/content/risk-banner.js — UDAAN Shield 1.4
// Lightweight one-shot local website risk warning banner (Scam Shield).
// - NEVER reads password or form input values.
// - NEVER sends page content to any external server.
// - Renders purely via textContent inside Shadow DOM to isolate styles safely.

(() => {
  'use strict';
  if (window.__udaanRiskChecked) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  window.__udaanRiskChecked = true;

  const SCAM_TEXT_PATTERNS = [
    { re: /(?:your computer (?:is|has been) infected|windows defender alert|call (?:microsoft|apple|support) immediately)/i, msg: 'Fake antivirus or tech-support warning detected.' },
    { re: /(?:chrome update required|urgent browser security update)/i, msg: 'Possible fake browser update prompt detected.' },
    { re: /(?:enter your (?:seed phrase|recovery phrase|12-word|24-word))/i, msg: 'Potential wallet recovery-phrase harvesting prompt detected.' },
    { re: /(?:account (?:will be )?suspended within 24 hours|confirm your password immediately)/i, msg: 'Urgent credential-harvesting language detected.' },
  ];

  const RISKY_TLDS = new Set(['zip', 'mov', 'xyz', 'top', 'click', 'gq', 'ml', 'cf', 'tk', 'ga', 'buzz', 'support', 'cam', 'monster']);
  const LURE_RE = /(?:login|signin|verify|security-alert|account-locked|update-chrome|antivirus|tech-support|recover-account)/i;

  function evaluateLocal() {
    const reasons = [];
    const host = location.hostname.toLowerCase();
    const hasPw = Boolean(document.querySelector('input[type="password"]'));
    const tld = host.split('.').pop() || '';

    if (host.includes('xn--')) {
      reasons.push('Internationalized Punycode domain (xn--) — verify spelling carefully.');
    }
    if (location.protocol === 'http:' && hasPw) {
      reasons.push('Password field appears on an unencrypted HTTP website.');
    }
    if (RISKY_TLDS.has(tld) && (hasPw || LURE_RE.test(location.href))) {
      reasons.push(`Uses a high-abuse domain ending (.${tld}) with login or security keywords.`);
    }

    // Check cross-origin insecure password form action (NEVER inspects field values!)
    if (hasPw) {
      const forms = document.querySelectorAll('form[action]');
      for (const f of forms) {
        if (!f.querySelector('input[type="password"]')) continue;
        try {
          const dest = new URL(f.getAttribute('action'), location.href);
          if (dest.origin !== location.origin && dest.protocol === 'http:') {
            reasons.push(`Password form submits unencrypted to external site (${dest.hostname}).`);
            break;
          }
        } catch {
          // ignore
        }
      }
    }

    // Sample only title + small visible text slice for classic scam phrases
    const textSample = `${document.title || ''} ${(document.body?.innerText || '').slice(0, 2500)}`;
    for (const pat of SCAM_TEXT_PATTERNS) {
      if (pat.re.test(textSample)) {
        reasons.push(pat.msg);
        break;
      }
    }

    return reasons;
  }

  function showBanner(reasons) {
    if (document.getElementById('udaan-risk-host')) return;
    const hostEl = document.createElement('div');
    hostEl.id = 'udaan-risk-host';
    const shadow = hostEl.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      .bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 2147483646;
             max-width: min(680px, 94vw); width: max-content; display: flex; align-items: center; gap: 14px;
             background: rgba(17, 26, 43, 0.97); color: #f5f8ff; border: 1px solid rgba(255, 204, 102, 0.55);
             border-radius: 14px; padding: 12px 16px; box-shadow: 0 14px 38px rgba(0,0,0,0.45);
             font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      .msg { display: grid; gap: 2px; }
      .msg strong { color: #ffcc66; font-size: 13.5px; }
      .msg span { color: #cfd9ea; font-size: 12px; }
      button { border: 1px solid rgba(255,255,255,0.2); background: #172238; color: #f5f8ff;
               border-radius: 8px; padding: 6px 10px; font-size: 12px; font-weight: 600; cursor: pointer; }
      button.primary { background: #ffcc66; color: #161b22; border-color: transparent; }
    `;

    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'alert');

    const msg = document.createElement('div');
    msg.className = 'msg';
    const title = document.createElement('strong');
    title.textContent = 'UDAAN Shield: Suspicious activity detected';
    const detail = document.createElement('span');
    detail.textContent = reasons[0];
    msg.append(title, detail);

    const back = document.createElement('button');
    back.className = 'primary';
    back.type = 'button';
    back.textContent = 'Go back';
    back.addEventListener('click', () => {
      if (history.length > 1) history.back();
      else location.href = 'about:blank';
    });

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'Dismiss';
    dismiss.addEventListener('click', () => hostEl.remove());

    bar.append(msg, back, dismiss);
    shadow.append(style, bar);
    (document.documentElement || document.body).appendChild(hostEl);

    try {
      chrome.runtime.sendMessage({
        type: 'RECORD_SECURITY_EVENT',
        event: {
          category: 'scam_shield',
          severity: 'warn',
          title: 'Suspicious website warning shown',
          detail: reasons[0],
          host: location.hostname,
        },
      });
    } catch {
      // non-fatal
    }
  }

  const run = () => {
    const reasons = evaluateLocal();
    if (reasons.length > 0) showBanner(reasons);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(run, 300), { once: true });
  } else {
    setTimeout(run, 200);
  }
})();

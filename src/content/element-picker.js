// src/content/element-picker.js — UDAAN Shield 2.0 RC (On-demand ONLY via activeTab + scripting)
// Integrates with Adaptive Shield: when the user manually hides an ad element,
// extracts minimal non-sensitive structural features and sends ADAPTIVE_FEEDBACK (label: 'ad').

(() => {
  'use strict';
  if (document.getElementById('udaan-picker-overlay')) return;

  const overlay = document.createElement('div');
  overlay.id = 'udaan-picker-overlay';
  overlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #42e8d0;background:rgba(66,232,208,0.16);border-radius:4px;transition:all 80ms ease;display:none;';
  document.documentElement.appendChild(overlay);

  const hint = document.createElement('div');
  hint.id = 'udaan-picker-hint';
  hint.textContent = 'UDAAN Shield — Click element to hide & teach Adaptive Shield · Esc to cancel';
  hint.style.cssText = 'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:9px 16px;border-radius:999px;background:#080d18;color:#f5f8ff;border:1px solid #42e8d0;font:600 13px -apple-system,Segoe UI,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,0.5);';
  document.documentElement.appendChild(hint);

  function buildSelector(el) {
    if (!(el instanceof Element)) return null;
    if (el.id && /^[a-zA-Z][\w-]{0,60}$/.test(el.id)) return `#${CSS.escape(el.id)}`;
    const classes = [...el.classList].filter((c) => /^[a-zA-Z][\w-]{1,40}$/.test(c)).slice(0, 2);
    if (classes.length) return `${el.tagName.toLowerCase()}.${classes.map((c) => CSS.escape(c)).join('.')}`;
    return el.tagName.toLowerCase();
  }

  function extractNonSensitiveFeatures(el) {
    const f = {};
    const names = el.getAttributeNames ? el.getAttributeNames() : [];
    const meta = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`;
    if (names.some((n) => /(?:data-ad|data-sponsored|data-promoted)/i.test(n))) f.attr_ad_token = true;
    if (/(?:ad|ads|advert|sponsored|promoted|promo|banner)/i.test(meta)) f.container_ad_struct = true;
    if (el.querySelector('iframe[src]')) f.iframe_ad_shape = true;
    const st = getComputedStyle(el);
    if (st.position === 'fixed' || st.position === 'sticky') f.promo_overlay = true;
    if (Object.keys(f).length === 0) f.container_ad_struct = true;
    return f;
  }

  function cleanup() {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    hint.remove();
  }

  function onMove(e) {
    const t = e.target;
    if (!t || t === overlay || t === hint || t === document.body || t === document.documentElement) {
      overlay.style.display = 'none';
      return;
    }
    const r = t.getBoundingClientRect();
    overlay.style.display = 'block';
    overlay.style.top = `${r.top}px`;
    overlay.style.left = `${r.left}px`;
    overlay.style.width = `${r.width}px`;
    overlay.style.height = `${r.height}px`;
  }

  async function onClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const target = e.target;
    const sel = buildSelector(target);
    const features = target instanceof Element ? extractNonSensitiveFeatures(target) : {};
    cleanup();
    if (!sel || sel === 'body' || sel === 'html') return;
    const host = location.hostname.toLowerCase();

    const res = await chrome.runtime.sendMessage({
      type: 'ADD_CUSTOM_COSMETIC',
      hostname: host,
      selector: sel,
    });
    // Also send non-sensitive user confirmation to Adaptive Shield
    chrome.runtime.sendMessage({
      type: 'ADAPTIVE_FEEDBACK',
      payload: {
        siteHost: host,
        selector: sel,
        selectorShape: sel.replace(/#[\w-]+/, '#id'),
        features,
        label: 'ad',
      },
    }).catch(() => {});

    if (res?.ok) {
      const style = document.getElementById('udaan-cosmetic-custom') || document.createElement('style');
      style.id = 'udaan-cosmetic-custom';
      style.textContent += `${sel}{display:none!important}`;
      (document.head || document.documentElement).appendChild(style);
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
    }
  }

  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
})();

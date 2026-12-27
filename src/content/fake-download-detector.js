// src/content/fake-download-detector.js — UDAAN Shield 1.4
// Lightweight one-shot detector for deceptive advertisement download buttons.
// - Never hides legitimate download buttons solely because they say "Download".
// - Never runs continuous expensive DOM MutationObservers.
// - Adds a clear warning tooltip/badge instead of breaking legitimate controls.

(() => {
  'use strict';
  if (window.__udaanFakeDlScanned) return;
  window.__udaanFakeDlScanned = true;

  const AD_CONTAINER_SEL = '[id*="google_ads"], [class*="adsbygoogle"], [data-ad-slot], [class*="ad-banner"], [class*="ad-unit"], [class*="sponsored-content"], iframe[id*="google_ads"]';
  const DOWNLOAD_CTA_RE = /\b(download|free download|get file|start download|install now|update now|fast download)\b/i;
  const RISKY_TLD_RE = /\.(?:zip|mov|xyz|top|click|gq|ml|cf|tk|ga|buzz|work|support|rest|cam|monster)$/i;

  function scanOnce() {
    const anchors = document.querySelectorAll('a[href], button[data-href]');
    const maxScan = Math.min(anchors.length, 300);
    const externalDownloads = [];

    for (let i = 0; i < maxScan; i++) {
      const el = anchors[i];
      const text = (el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
      const hasImgOnly = !text && Boolean(el.querySelector('img'));
      if (!DOWNLOAD_CTA_RE.test(text) && !hasImgOnly) continue;

      const href = el.getAttribute('href') || el.getAttribute('data-href') || '';
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;

      let external = false;
      let riskyDest = false;
      try {
        const dest = new URL(href, location.href);
        if (dest.protocol !== 'http:' && dest.protocol !== 'https:') continue;
        if (dest.origin !== location.origin) {
          external = true;
          riskyDest = RISKY_TLD_RE.test(dest.hostname) || dest.hostname.includes('xn--');
        }
      } catch {
        continue;
      }

      const insideAd = Boolean(el.closest(AD_CONTAINER_SEL));
      if (external && DOWNLOAD_CTA_RE.test(text)) externalDownloads.push({ el, insideAd, riskyDest, href });

      // Only flag high-confidence deceptive ad buttons (ad container + external OR risky external destination inside ad)
      if (insideAd && (external || riskyDest)) {
        markWarning(el, 'UDAAN Shield: This looks like an advertisement, not the main download link.');
      }
    }

    // Multiple competing external download buttons with risky TLDs
    const riskyComp = externalDownloads.filter((d) => d.riskyDest);
    if (externalDownloads.length >= 3 && riskyComp.length > 0) {
      for (const item of riskyComp) {
        markWarning(item.el, 'UDAAN Shield: Multiple competing download links found — verify this destination before clicking.');
      }
    }
  }

  function markWarning(el, tip) {
    if (el.dataset.udaanDlWarned === '1') return;
    el.dataset.udaanDlWarned = '1';
    el.style.outline = '2px dashed #ffcc66';
    el.style.outlineOffset = '2px';
    el.title = el.title ? `${el.title} — ${tip}` : tip;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(scanOnce, 400), { once: true });
  } else {
    setTimeout(scanOnce, 250);
  }
})();

// src/content/cosmetic.js — UDAAN Shield 1.2
// Host-sharded cosmetic injector with:
// - Split O(1) `generic-core.css` (#id/.class) + optional `generic-extended.css` (Strict/Maximum)
// - 64 FNV-1a host-specific shards (zero full-DB reads from storage.local)
// - User custom element rules (`customCosmeticRules`)
// - Per-site "Fix this website" relaxation support (`siteRelaxed[host]`)
// - Zero global MutationObservers on documentElement

(() => {
  'use strict';

  const SHARDS = 64;
  const STYLE_SPECIFIC = 'udaan-cosmetic-specific';
  const STYLE_CUSTOM = 'udaan-cosmetic-custom';
  const LINK_CORE = 'udaan-cosmetic-core';
  const LINK_EXT = 'udaan-cosmetic-ext';

  function fnv1a32(str) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  function candidateDomains(hostname) {
    const parts = hostname.toLowerCase().split('.').filter(Boolean);
    const out = [];
    for (let i = 0; i <= parts.length - 2; i++) out.push(parts.slice(i).join('.'));
    return out;
  }

  function isAllowlisted(host, list) {
    if (!Array.isArray(list) || !list.length) return false;
    const h = host.toLowerCase();
    return list.some((e) => typeof e === 'string' && (h === e.toLowerCase() || h.endsWith('.' + e.toLowerCase())));
  }

  function attach(el) {
    (document.head || document.documentElement)?.appendChild(el);
  }

  function ensureCssLink(id, relPath) {
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL(relPath);
    attach(link);
  }

  function removeAll() {
    for (const id of [STYLE_SPECIFIC, STYLE_CUSTOM, LINK_CORE, LINK_EXT]) {
      document.getElementById(id)?.remove();
    }
  }

  function isUndetectableActive(settings, host) {
    if (!settings || settings.enabled === false || (settings.pausedUntil && settings.pausedUntil > Date.now())) return false;
    if (isAllowlisted(host, settings.allowlist) || settings.siteRelaxed?.[host]?.undetectable === true) return false;
    const siteModes = settings.undetectableMode?.siteModes;
    if (siteModes && typeof siteModes === 'object') {
      const parts = host.split('.').filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const candidate = parts.slice(i).join('.');
        if (Object.prototype.hasOwnProperty.call(siteModes, candidate) && typeof siteModes[candidate] === 'boolean') {
          return siteModes[candidate];
        }
      }
    }
    return settings.undetectableMode?.enabled === true;
  }

  async function apply() {
    const host = location.hostname.toLowerCase();
    if (!host) return;

    const { settings } = await chrome.storage.local.get('settings');
    const relaxed = settings?.siteRelaxed?.[host] || {};
    if (settings) {
      if (settings.enabled === false || (settings.pausedUntil && settings.pausedUntil > Date.now())) {
        removeAll();
        return;
      }
      if (isAllowlisted(host, settings.allowlist) || settings.cosmeticEnabled === false || relaxed.cosmetic === true) {
        removeAll();
        return;
      }
    }

    const stealthCss = isUndetectableActive(settings, host);
    const stealthFiles = [];

    // 1. Generic Core CSS (O(1) #id/.class selectors)
    if (!settings || settings.genericCosmeticEnabled !== false) {
      if (stealthCss) stealthFiles.push('rulesets/cosmetic/generic-core.css');
      else ensureCssLink(LINK_CORE, 'rulesets/cosmetic/generic-core.css');
    }

    // 2. Generic Extended CSS (Strict/Maximum profiles only)
    const siteProfile = settings?.siteProfiles?.[host];
    const wantExt =
      !relaxed.extendedCosmetic &&
      (siteProfile === 'strict' || siteProfile === 'maximum' || (!siteProfile && settings?.extendedCosmeticEnabled));
    if (wantExt) {
      if (stealthCss) stealthFiles.push('rulesets/cosmetic/generic-extended.css');
      else ensureCssLink(LINK_EXT, 'rulesets/cosmetic/generic-extended.css');
    }

    // 3. Site-specific FNV-1a shards
    const domains = candidateDomains(host);
    const shardIds = [...new Set(domains.map((d) => fnv1a32(d) % SHARDS))];
    const selectors = new Set();

    await Promise.all(
      shardIds.map(async (idx) => {
        try {
          const res = await fetch(chrome.runtime.getURL(`rulesets/cosmetic/b${String(idx).padStart(2, '0')}.json`));
          if (!res.ok) return;
          const bucket = await res.json();
          for (const d of domains) {
            const list = bucket[d];
            if (Array.isArray(list)) for (const sel of list) selectors.add(sel);
          }
        } catch {
          // non-fatal
        }
      })
    );

    // 4. User custom cosmetic rules (from Element Picker or Websites settings)
    const customRules = Array.isArray(settings?.customCosmeticRules)
      ? settings.customCosmeticRules.filter((r) => r && (host === r.host || host.endsWith('.' + r.host)))
      : [];

    if (stealthCss) {
      // Remove any DOM-visible cosmetic tags if previously injected
      removeAll();
      const extraCss = [];
      if (selectors.size > 0) extraCss.push(`${[...selectors].join(',')}{display:none!important}`);
      if (customRules.length > 0) extraCss.push(`${customRules.map((r) => r.selector).join(',')}{display:none!important}`);
      try {
        await chrome.runtime.sendMessage({
          type: 'APPLY_STEALTH_COSMETIC_CSS',
          files: stealthFiles,
          css: extraCss.join('\n'),
        });
      } catch {
        // Fallback safely: if browser-level insertCSS is unavailable, inject normally
        if (stealthFiles.includes('rulesets/cosmetic/generic-core.css')) ensureCssLink(LINK_CORE, 'rulesets/cosmetic/generic-core.css');
        if (stealthFiles.includes('rulesets/cosmetic/generic-extended.css')) ensureCssLink(LINK_EXT, 'rulesets/cosmetic/generic-extended.css');
        if (selectors.size > 0) {
          const el = document.createElement('style');
          el.id = STYLE_SPECIFIC;
          el.textContent = `${[...selectors].join(',')}{display:none!important}`;
          attach(el);
        }
        if (customRules.length > 0) {
          const el = document.createElement('style');
          el.id = STYLE_CUSTOM;
          el.textContent = `${customRules.map((r) => r.selector).join(',')}{display:none!important}`;
          attach(el);
        }
      }
      return;
    }

    if (selectors.size > 0) {
      let el = document.getElementById(STYLE_SPECIFIC);
      if (!el) {
        el = document.createElement('style');
        el.id = STYLE_SPECIFIC;
        attach(el);
      }
      el.textContent = `${[...selectors].join(',')}{display:none!important}`;
    }

    if (customRules.length > 0) {
      let el = document.getElementById(STYLE_CUSTOM);
      if (!el) {
        el = document.createElement('style');
        el.id = STYLE_CUSTOM;
        attach(el);
      }
      el.textContent = `${customRules.map((r) => r.selector).join(',')}{display:none!important}`;
    }
  }

  apply();
})();

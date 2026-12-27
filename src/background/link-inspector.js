// src/background/link-inspector.js — UDAAN Shield 1.4
// Right-click context menu for local-only Link Inspector ("Check Link Safety" & "Clean Tracking Link").
// Never auto-visits suspicious URLs and never submits links to external services.

import { cleanTrackingUrl } from '../shared/cyber-defence.js';
import { recordSecurityEvent } from './security-log.js';

const MENU_CHECK_ID = 'udaan-check-link-safety';
const MENU_CLEAN_ID = 'udaan-clean-tracking-link';

export async function ensureLinkInspectorMenus() {
  if (!chrome.contextMenus?.create) return;
  try {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: MENU_CHECK_ID,
      title: 'Check Link Safety (UDAAN Shield)',
      contexts: ['link'],
    });
    chrome.contextMenus.create({
      id: MENU_CLEAN_ID,
      title: 'Clean Tracking Link (UDAAN Shield)',
      contexts: ['link'],
    });
  } catch {
    // non-fatal on restricted environments
  }
}

export function registerLinkInspectorListener() {
  if (!chrome.contextMenus?.onClicked) return;
  chrome.contextMenus.onClicked.addListener(async (info) => {
    const rawUrl = info.linkUrl;
    if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) return;

    if (info.menuItemId === MENU_CHECK_ID) {
      const target = chrome.runtime.getURL(`pages/link-check.html?url=${encodeURIComponent(rawUrl)}`);
      await recordSecurityEvent({
        category: 'link_inspector',
        severity: 'info',
        title: 'Link inspected locally',
        detail: `Opened safety check without visiting destination.`,
        host: (() => { try { return new URL(rawUrl).hostname; } catch { return ''; } })(),
      });
      await chrome.tabs.create({ url: target });
      return;
    }

    if (info.menuItemId === MENU_CLEAN_ID) {
      const cleaned = cleanTrackingUrl(rawUrl);
      const target = chrome.runtime.getURL(
        `pages/link-check.html?url=${encodeURIComponent(cleaned.cleanedUrl || rawUrl)}&mode=clean&removed=${encodeURIComponent(cleaned.removedParams.join(','))}`
      );
      await chrome.tabs.create({ url: target });
    }
  });
}

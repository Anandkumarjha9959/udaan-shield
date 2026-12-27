// src/background/security-log.js — UDAAN Shield 1.4
// Local-only ring buffer of security events (zero telemetry, zero external requests).

const MAX_SECURITY_EVENTS = 100;

export async function recordSecurityEvent(event) {
  try {
    const data = await chrome.storage.local.get('securityLog');
    const log = Array.isArray(data.securityLog) ? data.securityLog : [];
    log.unshift({
      category: String(event?.category || 'security'),
      severity: String(event?.severity || 'info'), // 'info' | 'warn' | 'danger'
      title: String(event?.title || 'Security event').slice(0, 120),
      detail: String(event?.detail || '').slice(0, 260),
      host: String(event?.host || '').slice(0, 120),
      timestamp: new Date().toISOString(),
    });
    if (log.length > MAX_SECURITY_EVENTS) log.length = MAX_SECURITY_EVENTS;
    await chrome.storage.local.set({ securityLog: log });
    return log;
  } catch {
    return [];
  }
}

export async function getSecurityEvents() {
  try {
    const data = await chrome.storage.local.get('securityLog');
    return Array.isArray(data.securityLog) ? data.securityLog : [];
  } catch {
    return [];
  }
}

export async function clearSecurityEvents() {
  try {
    await chrome.storage.local.set({ securityLog: [] });
    return true;
  } catch {
    return false;
  }
}

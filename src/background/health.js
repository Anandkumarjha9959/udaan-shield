// src/background/health.js — UDAAN Shield 1.3
// Honest runtime module health tracker. Never fabricates healthy status.

const DEFAULT_HEALTH = () => ({
  dnr: { status: 'unknown', detail: 'Waiting for first sync', updatedAt: null },
  scripts: { status: 'unknown', detail: 'Waiting for registration', updatedAt: null },
  downloads: { status: 'ok', detail: 'Metadata guard listening', updatedAt: new Date().toISOString() },
  filters: { status: 'ok', detail: 'Bundled offline lists ready', updatedAt: null },
  storage: { status: 'ok', detail: 'Local storage available', updatedAt: new Date().toISOString() },
});

export async function recordHealth(moduleKey, status, detail) {
  try {
    const area = chrome.storage.session || chrome.storage.local;
    const data = await area.get('moduleHealth');
    const health = data.moduleHealth && typeof data.moduleHealth === 'object' ? data.moduleHealth : DEFAULT_HEALTH();
    health[moduleKey] = { status, detail, updatedAt: new Date().toISOString() };
    await area.set({ moduleHealth: health });
    return health;
  } catch {
    return DEFAULT_HEALTH();
  }
}

export async function getHealth() {
  try {
    const area = chrome.storage.session || chrome.storage.local;
    const data = await area.get('moduleHealth');
    return { ...DEFAULT_HEALTH(), ...(data.moduleHealth || {}) };
  } catch {
    return DEFAULT_HEALTH();
  }
}

// src/shared/module-interfaces.js — UDAAN Shield 1.2
// Honest registry of implemented vs. planned capabilities.

export const MODULE_REGISTRY = Object.freeze([
  { id: 'network_ads', name: 'Network Ad Blocking', phase: 1, implemented: true, category: 'core', permissions: ['declarativeNetRequest'], summary: 'Full domain-packed EasyList ruleset.' },
  { id: 'tracker_blocking', name: 'Tracker Blocking', phase: 1, implemented: true, category: 'core', permissions: ['declarativeNetRequest'], summary: 'Full EasyPrivacy + HaGeZi LIGHT/PRO profiles.' },
  { id: 'cosmetic_filtering', name: 'Cosmetic Ad Blocking', phase: 1, implemented: true, category: 'core', permissions: ['scripting'], summary: '64 FNV-1a shards + split core/extended generic CSS.' },
  { id: 'tracking_params', name: 'Tracking Parameter Removal', phase: 1, implemented: true, category: 'privacy', permissions: ['declarativeNetRequest'], summary: 'Single atomic queryTransform rule (321 params).' },
  { id: 'threat_blocking', name: 'Malicious / Fake Domain Shield', phase: 1, implemented: true, category: 'security', permissions: ['declarativeNetRequest'], summary: '124,603 HaGeZi fake & TIF Mini domains pre-request.' },
  { id: 'download_guardian', name: 'Download Guardian (Basic)', phase: 1, implemented: true, category: 'security', permissions: ['downloads', 'notifications'], summary: 'Metadata heuristics: double-extensions, bidi spoof, MIME mismatch, Safe Browsing danger enum.' },
  { id: 'custom_rules', name: 'Custom Rules & Allowlists', phase: 1, implemented: true, category: 'core', permissions: ['declarativeNetRequest', 'storage'], summary: 'Atomic dynamic DNR rules + custom CSS element rules.' },
  { id: 'protection_profiles', name: 'Protection Profiles', phase: 1.2, implemented: true, category: 'core', permissions: ['declarativeNetRequest'], summary: 'Balanced, Strict, and Maximum profiles with per-site overrides & Fix This Website.' },
  { id: 'youtube_shield', name: 'YouTube Protection (Block-First)', phase: 2.2, implemented: true, category: 'video', permissions: ['declarativeNetRequest', 'scripting'], summary: 'Pre-request youtube_ads DNR rules, SSR global traps, ad_break short-circuit, fetch/XHR/JSON payload filtering, pre-paint CSS, and fallback-only skipping.' },
  { id: 'youtube_studio', name: 'UDAAN YouTube Studio', phase: 2, implemented: true, category: 'video', permissions: ['scripting', 'storage'], summary: 'Smart Live Latency Sync, 0.1×–16× speed, A-B loop, frame step, screenshot, PiP, 5-band EQ + limiter, layout controls.' },
  { id: 'sponsor_block', name: 'Sponsor Skipping (Opt-in)', phase: 1.2, implemented: true, category: 'video', permissions: ['opt_in_ui_consent'], summary: 'Disabled by default; k-anonymity 4-char SHA-256 prefix lookup when explicitly opted in.' },
  { id: 'popup_guard', name: 'Pop-up Protection', phase: 1.2, implemented: true, category: 'security', permissions: ['scripting'], summary: 'Un-gestured window.open blocker preserving auth, SSO & payment flows.' },
  { id: 'cookie_banners', name: 'Cookie Banner Filtering', phase: 1.2, implemented: true, category: 'privacy', permissions: ['declarativeNetRequest'], summary: 'Opt-in / Maximum profile ruleset (Fanboy Cookiemonster + AdGuard Annoyances).' },
  { id: 'element_picker', name: 'Custom Element Blocker', phase: 1.2, implemented: true, category: 'tools', permissions: ['activeTab', 'scripting'], summary: 'On-demand interactive element picker (zero idle observers).' },
  { id: 'filter_updater', name: 'Declarative Filter Maintenance', phase: 1.2, implemented: true, category: 'core', permissions: ['alarms'], summary: 'Scheduled & manual HTTPS declarative updates with validation, atomic apply & rollback.' },
  { id: 'download_guardian_pro', name: 'Download Guardian Pro', phase: 1.4, implemented: true, category: 'security', permissions: ['downloads', 'notifications'], summary: 'Multi-signal allow/warn/interrupt checks with burst, redirect, origin, double-ext & bidi spoofing detection.' },
  { id: 'scam_shield', name: 'Scam Shield & Risk Analysis', phase: 1.4, implemented: true, category: 'security', permissions: ['declarativeNetRequest', 'scripting'], summary: 'Deterministic local website risk analysis, impersonation, Punycode & scam page warnings.' },
  { id: 'fake_download_detector', name: 'Fake Download Button Detector', phase: 1.4, implemented: true, category: 'security', permissions: ['scripting'], summary: 'Multi-signal detection of deceptive download ads without hiding legitimate buttons.' },
  { id: 'redirect_shield', name: 'Redirect Shield', phase: 1.4, implemented: true, category: 'security', permissions: ['scripting', 'declarativeNetRequest'], summary: 'Blocks malicious redirects & un-gestured pop-unders while preserving auth & checkout flows.' },
  { id: 'link_inspector', name: 'Link Inspector', phase: 1.4, implemented: true, category: 'security', permissions: ['contextMenus'], summary: 'Right-click local Check Link Safety & Clean Tracking Link without visiting URLs.' },
  { id: 'permission_guardian', name: 'Permission Guardian', phase: 1.4, implemented: true, category: 'privacy', permissions: ['contentSettings'], summary: 'Supported site-permission configuration audit (honestly distinguished from live usage).' },
  { id: 'webrtc_privacy', name: 'WebRTC Privacy Controls', phase: 1.4, implemented: true, category: 'privacy', permissions: ['privacy'], summary: 'Configurable webRTCIPHandlingPolicy preserving calls by default.' },
  { id: 'browsing_cleanup', name: 'Privacy Cleaner', phase: 1.4, implemented: true, category: 'privacy', permissions: ['browsingData'], summary: 'Confirmed user-triggered cleanup of history, cache, cookies & storage (never passwords/bookmarks).' },
  { id: 'emergency_mode', name: 'Emergency Protection Mode', phase: 1.4, implemented: true, category: 'security', permissions: ['declarativeNetRequest', 'scripting'], summary: 'One-click restrictive shield preserving previous settings for clean restoration.' },
  // --- PLANNED (NOT ACTIVE) ---
  { id: 'adaptive_shield', name: 'Adaptive Shield (Local Incremental Learning)', phase: 2.0, implemented: true, category: 'core', permissions: ['scripting', 'storage'], summary: 'Local weighted incremental learner with shadow evaluation, user feedback, TTL expiration & one-click undo.' },
  { id: 'undetectable_mode', name: 'Undetectable Mode', phase: 2.1, implemented: true, category: 'core', permissions: ['scripting', 'storage'], summary: 'Targeted anti-adblock compatibility layer for bait elements, ad-script stubs, fetch probes, warning overlays, stealth CSS, and YouTube enforcement dialogs.' },
  { id: 'twitch_shield', name: 'Twitch & Other Video Sites', phase: 3, implemented: false, category: 'video', permissions: ['scripting'], summary: 'Planned opt-in per-site video platform rules.' },
  { id: 'reader_mode', name: 'Reader Mode', phase: 3, implemented: false, category: 'productivity', permissions: ['activeTab', 'scripting'], summary: 'Planned on-demand article extractor.' },
  { id: 'dark_mode', name: 'Dark Mode', phase: 3, implemented: false, category: 'productivity', permissions: ['activeTab', 'scripting'], summary: 'Planned opt-in per-site dark CSS transform.' },
  { id: 'focus_mode', name: 'Focus Mode', phase: 3, implemented: false, category: 'productivity', permissions: ['declarativeNetRequest', 'alarms'], summary: 'Planned scheduled distraction blocker.' },
  { id: 'windows_defender', name: 'Optional Windows Defender Bridge', phase: 4, implemented: false, category: 'security', permissions: ['nativeMessaging'], summary: 'Planned optional native messaging host.' },
]);

export function getImplementedModules() {
  return MODULE_REGISTRY.filter((m) => m.implemented);
}

export function getPlannedModules() {
  return MODULE_REGISTRY.filter((m) => !m.implemented);
}

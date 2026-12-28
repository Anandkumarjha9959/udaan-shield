// src/shared/constants.js — UDAAN Shield 2.2.0 (Block-First YouTube AdBlock)
import { DEFAULT_YOUTUBE_STUDIO } from './youtube-studio-defaults.js';

export const EXTENSION_VERSION = '2.2.0';
export const SCHEMA_VERSION = 5;

export const RULESET_IDS = Object.freeze({
  EASYLIST: 'easylist',
  EASYPRIVACY: 'easyprivacy',
  HAGEZI_LIGHT: 'hagezi_light',
  HAGEZI_PRO: 'hagezi_pro',
  ANNOYANCES_POPUPS: 'annoyances_popups',
  COOKIE_BANNERS: 'cookie_banners',
  TRACKING_PARAMS: 'tracking_params',
  THREATS: 'threats',
  YOUTUBE_ADS: 'youtube_ads',
});

export const PROFILE_IDS = Object.freeze({
  BALANCED: 'balanced',
  STRICT: 'strict',
  MAXIMUM: 'maximum',
});

// Consumer-friendly labels (internal IDs remain stable for migrations)
export const PROFILE_CONFIG = Object.freeze({
  balanced: {
    id: 'balanced',
    label: 'Recommended',
    shortDesc: 'Strong protection against ads, trackers, and risky sites with smooth browsing.',
    rulesets: {
      easylist: true,
      easyprivacy: true,
      hagezi_light: true,
      hagezi_pro: false,
      annoyances_popups: false,
      cookie_banners: false,
      tracking_params: true,
      threats: true,
    },
    extendedCosmetic: false,
    popupGuard: false,
    youtubeProtection: true,
  },
  strict: {
    id: 'strict',
    label: 'Stronger protection',
    shortDesc: 'Blocks more trackers, telemetry, and pop-ups across the web.',
    rulesets: {
      easylist: true,
      easyprivacy: true,
      hagezi_light: false,
      hagezi_pro: true,
      annoyances_popups: true,
      cookie_banners: false,
      tracking_params: true,
      threats: true,
    },
    extendedCosmetic: true,
    popupGuard: true,
    youtubeProtection: true,
  },
  maximum: {
    id: 'maximum',
    label: 'Maximum privacy',
    shortDesc: 'Adds cookie-banner blocking and aggressive rules; some websites may need adjusting.',
    rulesets: {
      easylist: true,
      easyprivacy: true,
      hagezi_light: false,
      hagezi_pro: true,
      annoyances_popups: true,
      cookie_banners: true,
      tracking_params: true,
      threats: true,
    },
    extendedCosmetic: true,
    popupGuard: true,
    youtubeProtection: true,
  },
});

export const SPONSORBLOCK_CATEGORIES = Object.freeze([
  'sponsor',
  'intro',
  'outro',
  'selfpromo',
  'interaction',
]);

export const DYNAMIC_ID_RANGES = Object.freeze({
  ALLOWLIST_START: 10000,
  ALLOWLIST_END: 19999,
  CUSTOM_START: 20000,
  CUSTOM_END: 24999,
  PAUSE_START: 25000,
  PAUSE_END: 25001,
  QUICKFIX_START: 26000,
  QUICKFIX_END: 28999,
});

export const LIMITS = Object.freeze({
  GUARANTEED_STATIC_RULES: 30000,
  MAX_DYNAMIC_SAFE_RULES: 30000,
  MAX_DYNAMIC_UNSAFE_RULES: 5000,
  USER_ALLOWLIST_MAX: 5000,
  USER_CUSTOM_SAFE_MAX: 4500,
  USER_CUSTOM_UNSAFE_MAX: 500,
  USER_CUSTOM_REGEX_MAX: 100,
  QUICKFIX_MAX_RULES: 2500,
  COSMETIC_SHARDS: 64,
  DOWNLOAD_LOG_MAX: 100,
  BACKUP_MAX_BYTES: 1024 * 1024,
});

export const DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  uiMode: 'simple', // 'simple' (default) | 'advanced'
  theme: 'dark', // 'dark' | 'light' | 'system'
  onboardingCompleted: false,
  enabled: true,
  pausedUntil: 0,
  profile: PROFILE_IDS.BALANCED,
  siteProfiles: {},
  siteRelaxed: {},
  rulesets: { ...PROFILE_CONFIG.balanced.rulesets },
  cosmeticEnabled: true,
  genericCosmeticEnabled: true,
  extendedCosmeticEnabled: false,
  popupGuardEnabled: false,
  youtubeEnabled: true,
  sponsorBlock: {
    mode: 'disabled', // 'disabled' | 'manual' | 'auto' (strict opt-in; zero requests when disabled)
    categories: ['sponsor', 'intro', 'outro', 'selfpromo', 'interaction'],
    consentAcknowledged: false,
  },
  filterUpdates: {
    autoUpdate: true,
    intervalDays: 7,
    lastUpdated: null,
    lastStatus: 'Using bundled offline protection lists',
  },
  downloadGuardian: {
    enabled: true,
    notifyOnSuspicious: true,
    autoCancelDoubleExtension: false,
    autoCancelBrowserDangerous: false,
    burstDetection: true,
    respectTrustedSites: true,
    interruptHighConfidence: false,
  },
  cyberDefence: {
    scamShieldEnabled: true,
    redirectShieldEnabled: true,
    fakeDownloadDetectorEnabled: true,
    linkInspectorEnabled: true,
    webrtcPolicy: 'default', // 'default' | 'disable_non_proxied_udp'
    emergencyMode: {
      active: false,
      activatedAt: null,
      previousSnapshot: null,
    },
  },
  adaptiveShield: {
    enabled: true,
    autoApplyHighConfidence: true,
    pausedUntil: 0,
  },
  undetectableMode: {
    enabled: true,
    siteModes: {},
  },
  showBadgeCount: true,
  allowlist: [],
  customRulesText: '',
  customCosmeticRules: [],
  youtubeStudio: structuredClone(DEFAULT_YOUTUBE_STUDIO),
});

export const DEFAULT_STATS = Object.freeze({
  devModeSupported: null,
  note: 'Per-category counts require Chrome Developer Mode. Toolbar badge uses native Chrome counts in all builds.',
  totalMatched: 0,
  byRuleset: {
    easylist: 0,
    easyprivacy: 0,
    hagezi_light: 0,
    hagezi_pro: 0,
    annoyances_popups: 0,
    cookie_banners: 0,
    tracking_params: 0,
    threats: 0,
    youtube_ads: 0,
    custom: 0,
  },
  downloadsChecked: 0,
  downloadsFlagged: 0,
  downloadsCancelled: 0,
  youtubeAdsBlocked: 0,
  youtubeAdsSkipped: 0,
  lastUpdated: null,
});

export const ALARM_NAMES = Object.freeze({
  PAUSE_EXPIRE: 'udaan_pause_expire',
  FILTER_UPDATE: 'udaan_filter_update',
});

export const MESSAGE_TYPES = Object.freeze({
  GET_STATE: 'GET_STATE',
  SET_ENABLED: 'SET_ENABLED',
  SET_PROFILE: 'SET_PROFILE',
  SET_SITE_PROFILE: 'SET_SITE_PROFILE',
  SET_SITE_RELAXED: 'SET_SITE_RELAXED',
  FIX_THIS_WEBSITE: 'FIX_THIS_WEBSITE',
  RESTORE_THIS_WEBSITE: 'RESTORE_THIS_WEBSITE',
  SET_RULESET_ENABLED: 'SET_RULESET_ENABLED',
  SET_SETTINGS_PATCH: 'SET_SETTINGS_PATCH',
  RESET_MODULE: 'RESET_MODULE',
  PAUSE_PROTECTION: 'PAUSE_PROTECTION',
  RESUME_PROTECTION: 'RESUME_PROTECTION',
  TOGGLE_SITE_ALLOWLIST: 'TOGGLE_SITE_ALLOWLIST',
  ALLOW_SITE_TEMPORARY: 'ALLOW_SITE_TEMPORARY',
  UPDATE_CUSTOM_RULES: 'UPDATE_CUSTOM_RULES',
  ROLLBACK_CUSTOM_RULES: 'ROLLBACK_CUSTOM_RULES',
  ADD_CUSTOM_COSMETIC: 'ADD_CUSTOM_COSMETIC',
  REMOVE_CUSTOM_COSMETIC: 'REMOVE_CUSTOM_COSMETIC',
  START_ELEMENT_PICKER: 'START_ELEMENT_PICKER',
  RUN_FILTER_UPDATE: 'RUN_FILTER_UPDATE',
  REPORT_YT_BLOCKED: 'REPORT_YT_BLOCKED',
  REPORT_YT_SKIP: 'REPORT_YT_SKIP',
  GET_DIAGNOSTICS: 'GET_DIAGNOSTICS',
  GET_HEALTH: 'GET_HEALTH',
  COMPLETE_ONBOARDING: 'COMPLETE_ONBOARDING',
  CHECK_LINK_SAFETY: 'CHECK_LINK_SAFETY',
  CLEAN_LINK: 'CLEAN_LINK',
  GET_PERMISSION_STATUS: 'GET_PERMISSION_STATUS',
  SET_WEBRTC_POLICY: 'SET_WEBRTC_POLICY',
  CLEAN_BROWSING_DATA: 'CLEAN_BROWSING_DATA',
  ACTIVATE_EMERGENCY_MODE: 'ACTIVATE_EMERGENCY_MODE',
  RESTORE_EMERGENCY_MODE: 'RESTORE_EMERGENCY_MODE',
  GET_SECURITY_EVENTS: 'GET_SECURITY_EVENTS',
  CLEAR_SECURITY_EVENTS: 'CLEAR_SECURITY_EVENTS',
  RUN_SECURITY_CHECKUP: 'RUN_SECURITY_CHECKUP',
  RECORD_SECURITY_EVENT: 'RECORD_SECURITY_EVENT',
  CHECK_URL_THREAT: 'CHECK_URL_THREAT',
  ADAPTIVE_GET_STATE: 'ADAPTIVE_GET_STATE',
  ADAPTIVE_OBSERVE: 'ADAPTIVE_OBSERVE',
  ADAPTIVE_FEEDBACK: 'ADAPTIVE_FEEDBACK',
  ADAPTIVE_UNDO: 'ADAPTIVE_UNDO',
  ADAPTIVE_DELETE_RULE: 'ADAPTIVE_DELETE_RULE',
  ADAPTIVE_TOGGLE_SITE: 'ADAPTIVE_TOGGLE_SITE',
  ADAPTIVE_PROMOTE_CANDIDATE: 'ADAPTIVE_PROMOTE_CANDIDATE',
  ADAPTIVE_RESET: 'ADAPTIVE_RESET',
  SET_UNDETECTABLE_SITE: 'SET_UNDETECTABLE_SITE',
  APPLY_STEALTH_COSMETIC_CSS: 'APPLY_STEALTH_COSMETIC_CSS',
  CLEAR_DOWNLOAD_LOG: 'CLEAR_DOWNLOAD_LOG',
  EXPORT_BACKUP: 'EXPORT_BACKUP',
  IMPORT_BACKUP: 'IMPORT_BACKUP',
  RESET_STATS: 'RESET_STATS',
});

export const SAFE_DYNAMIC_ACTIONS = new Set([
  'block', 'allow', 'allowAllRequests', 'upgradeScheme',
]);
export const UNSAFE_DYNAMIC_ACTIONS = new Set(['redirect', 'modifyHeaders']);

export const DANGEROUS_EXTENSIONS = new Set([
  'exe', 'scr', 'pif', 'com', 'bat', 'cmd', 'vbs', 'vbe', 'js', 'jse',
  'wsf', 'wsh', 'ps1', 'psm1', 'msi', 'msp', 'hta', 'cpl', 'msc', 'jar',
  'reg', 'lnk', 'iso', 'img', 'vhd', 'vhdx', 'dll', 'sys', 'chm', 'gadget',
]);

export const DECEPTIVE_LURE_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'rtf',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'mp4', 'mkv', 'mp3',
  'wav', 'zip', 'rar', '7z', 'csv', 'odt', 'svg',
]);

export const ARCHIVE_OR_DOC_MIMES = new Set([
  'application/pdf', 'text/plain', 'image/jpeg', 'image/png',
  'image/gif', 'image/webp', 'audio/mpeg', 'video/mp4',
]);

export const EXECUTABLE_MIMES = new Set([
  'application/x-msdownload', 'application/x-msdos-program',
  'application/vnd.microsoft.portable-executable', 'application/x-msi',
  'application/x-dosexec', 'application/x-sh', 'application/java-archive',
]);

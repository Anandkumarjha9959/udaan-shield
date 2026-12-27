# UDAAN Shield — Technical Architecture (`architecture.md`)

## 1. High-Level Design

UDAAN Shield Phase 1 follows a **zero-backend, event-driven, ahead-of-time (AOT) compiled Manifest V3** architecture inspired by uBlock Origin Lite's runtime efficiency and AdGuard's modular rule separation.

```
┌──────────────────────────────────────────────────────────────────────┐
│                     BUILD-TIME PIPELINE (Node.js)                    │
│                                                                      │
│  data/upstream/ (pinned local snapshots + SHA-256 manifest)          │
│   ├─ easylist.txt            (GPL-3.0 / CC BY-SA 3.0)                │
│   ├─ easyprivacy.txt         (GPL-3.0 / CC BY-SA 3.0)                │
│   ├─ adguard-trackparam.txt  (GPL-3.0)                               │
│   ├─ clearurls-data.min.json (LGPL-3.0)                              │
│   ├─ hagezi-fake.txt         (GPL-3.0)                               │
│   └─ hagezi-tif-mini.txt     (GPL-3.0)                               │
│                        │                                             │
│                        ▼ scripts/compile-rules.mjs                   │
│   • Parses, validates, deduplicates & checks RE2/DNR constraints     │
│   • Enforces safe/unsafe/regex/static rule budgets                   │
│   • Splits network rules from cosmetic CSS rules                     │
│   • Compiles tracking params → DNR queryTransform.removeParams       │
│   • Compiles high-confidence threats → relative extensionPath redir  │
│   • Emits manifest metadata + sha256 build digest                    │
└──────────────────────────────────────────────────────────────────────┘
                                 │
                                 ▼ scripts/build.mjs → dist/
┌──────────────────────────────────────────────────────────────────────┐
│                 CHROME MANIFEST V3 RUNTIME (dist/)                   │
│                                                                      │
│  1. Native Browser Network Stack (C++ DNR — zero SW wakeup)          │
│     ├─ rulesets/easylist.json       (enabled, ad network blocking)   │
│     ├─ rulesets/easyprivacy.json    (enabled, tracker blocking)      │
│     ├─ rulesets/tracking-params.json(enabled, queryTransform)        │
│     ├─ rulesets/threats.json        (enabled, pre-request redir)     │
│     └─ Dynamic Rules (atomic updateDynamicRules)                     │
│        ├─ IDs 10000–19999: Per-site allowlist (allowAllRequests)     │
│        ├─ IDs 20000–24999: User custom rules (safe/unsafe validated) │
│        └─ IDs 25000–25001: Global pause rule (when paused)           │
│                                                                      │
│  2. Cosmetic Filtering (Low-Overhead, Host-Indexed)                  │
│     ├─ rulesets/cosmetic/index.json (host → bucket map)              │
│     ├─ rulesets/cosmetic/b00..b63.json (sharded domain CSS rules)    │
│     ├─ rulesets/cosmetic/generic.css (opt-in/lean generic selectors) │
│     └─ src/content/cosmetic.js                                       │
│        • Computes single FNV-1a bucket hash from hostname            │
│        • Fetches ONLY its tiny shard (no 2 MB storage.local read!)   │
│        • Skips injection immediately if site allowlisted / paused    │
│        • Zero global MutationObserver on documentElement             │
│                                                                      │
│  3. Event-Driven Service Worker (src/background/service-worker.js)   │
│     • NO setInterval / NO keep-alive / NO polling alarms             │
│     • Wakes strictly on: onInstalled, onStartup, onMessage,          │
│       onAlarm (pause expiry), downloads.onDeterminingFilename,       │
│       downloads.onChanged, onRuleMatchedDebug (unpacked only)        │
│     • Ephemeral tab state in chrome.storage.session                  │
│     • Persistent settings/allowlist/custom rules/rollback in local   │
│     • Atomic DNR rule transactions with automatic rollback snapshot  │
│                                                                      │
│  4. Download Guardian (src/background/download-guardian.js)          │
│     • Pure metadata & danger-enum analysis (NO byte-level AV claim)  │
│     • Double-extension, RLO Unicode spoof, risky ext, MIME mismatch  │
│     • Optional auto-cancel on high-risk or Safe Browsing danger      │
│     • Always calls suggest() exactly once                            │
│                                                                      │
│  5. Local UI Surfaces (Strict CSP: script-src 'self')                │
│     ├─ src/popup/popup.html       (fast vanilla JS, zero framework)  │
│     ├─ src/options/options.html   (full settings, backup, diag)      │
│     └─ src/pages/warning.html     (pre-request threat interstitial)  │
└──────────────────────────────────────────────────────────────────────┘
```

## 2. Static Rule Budget Allocation (v1.1 Domain-Packed Architecture)

To keep UDAAN Shield fast and resilient even alongside another content blocker, homogenous whole-domain (`||domain^`) rules are packed into Chrome DNR `condition.requestDomains` arrays (**1,000 domains/rule**), eliminating truncation while using **less than half** of Chrome's `GUARANTEED_MINIMUM_STATIC_RULES` (30,000).

| Ruleset ID | Source | Action Type | Static Rules | Domains / Keys Covered |
| :--- | :--- | :--- | ---: | ---: |
| `easylist` | EasyList (full) | `block` / `allow` | 3,949 | 53,812 domains + 3,867 path/allow |
| `easyprivacy` | EasyPrivacy (full) | `block` / `allow` | 9,422 | 47,741 domains + 9,336 path/allow |
| `hagezi_light` | HaGeZi Multi LIGHT | `block` (3p) | 71 | 70,664 deduplicated domains |
| `tracking_params` | AdGuard `#17` + ClearURLs | `redirect` (`queryTransform`) | 1 | 321 tracking query keys |
| `threats` | HaGeZi `fake` + `tif.mini` | `redirect` (`extensionPath`) | 1,124 | 124,603 threat domains |
| **Total Default** | | | **14,567 / 30,000** | **296,820 domains + 321 params** |

*Note on regex rules:* Zero `regexFilter` rules emitted (well below Chrome's `MAX_NUMBER_OF_REGEX_RULES` = 1,000 per scope). Generic cosmetic CSS retains all **13,632** safe EasyList selectors (`216 KB` `generic.css`).

## 3. Dynamic Rule ID Ranges & Atomicity

| Range | Purpose | Rule Class | Cap |
| :--- | :--- | :--- | ---: |
| `10000–19999` | Website allowlist (`allowAllRequests` + `allow`) | Safe | 5,000 |
| `20000–24999` | User custom rules (validated ABP/DNR subset) | Safe (5,000) / Unsafe (500) | 5,000 |
| `25000–25001` | Temporary global pause (`allowAllRequests`) | Safe | 2 |

All dynamic updates execute in a **single atomic call**:
```js
await chrome.declarativeNetRequest.updateDynamicRules({
  removeRuleIds: existingOwnedIds,
  addRules: validatedNextRules,
});
```
Before committing user custom rules, the previous validated rule array is snapshotted in `chrome.storage.local` (`lastGoodCustomRules`). If validation fails or Chrome rejects the DNR batch, UDAAN Shield preserves the prior active state and exposes the exact error without leaving a blocking gap.

## 4. Cosmetic Filtering Sharding (Zero Full-DB Reads)

Instead of loading a multi-megabyte JSON file from `chrome.storage.local` on every frame:
1. Build-time compiler maps each site-specific domain `example.com` into one of **64 shards** via deterministic FNV-1a 32-bit hash (`hash(domain) % 64`).
2. At `document_start`, `content/cosmetic.js` checks lightweight `storage.local` flags (`enabled`, `pausedUntil`, `allowlist`). If disabled/allowlisted, it exits immediately in < 1 ms.
3. For active pages, it computes shard indices for `hostname` and its parent domains (e.g., `sub.example.com`, `example.com`), fetches only those tiny JSON files via `chrome.runtime.getURL('rulesets/cosmetic/bXX.json')` (browser-cached static extension files), and injects a single `<style id="udaan-cosmetic">` tag containing matching selectors + optional `generic.css`.
4. **No global `MutationObserver`** on `documentElement` is installed in Phase 1.

## 5. Honest Statistics Model

- **Always accurate (packed & unpacked):** Chrome's native `setExtensionActionOptions({ displayActionCountAsBadgeText: true })` renders per-tab DNR match counts natively in the toolbar badge without exposing URLs to JS.
- **Unpacked / Dev Mode only:** `chrome.declarativeNetRequest.onRuleMatchedDebug` updates local aggregate counters by ruleset category (`ads`, `trackers`, `params`, `threats`) in `chrome.storage.local` **without storing visited URLs**.
- On packed Chrome Web Store builds where `onRuleMatchedDebug` is unavailable, the UI explicitly displays *"Native badge active (per-rule breakdown requires Developer Mode in Chrome MV3)"* rather than fabricating estimates.

## 6. Future Module Extension Points (`src/shared/module-interfaces.js`)

Clean TypeScript-style JSDoc interface contracts define lifecycle hooks (`id`, `phase`, `status: 'implemented' | 'planned'`, `permissions`, `defaultEnabled`, `getHealth()`) for Phase 2+ modules (`youtubeShield`, `twitchShield`, `sponsorBlock`, `webrtcPrivacy`, `cookieBanners`, `elementPicker`, `popupGuard`, `readerMode`, `darkMode`, `focusMode`, `defenderBridge`, etc.). Planned modules report `implemented: false` and cannot be mistakenly toggled as active protection.

## 7. Permission Justification

| Permission | Why Required |
| :--- | :--- |
| `declarativeNetRequest` | Native pre-request blocking, tracking param stripping, and threat redirects |
| `declarativeNetRequestFeedback` | Unpacked dev-mode rule match diagnostics & per-category local counts |
| `scripting` | Reserved for scoped dynamic cosmetic/CSS refresh & P2 module injection |
| `storage` | Local settings, allowlist, custom rules, rollback snapshot, session tab state |
| `downloads` | Download Guardian metadata risk inspection & double-extension checks |
| `notifications` | Optional local warnings for suspicious downloads |
| `alarms` | Event-driven expiry for temporary protection pause (zero polling) |
| `tabs` | Reading active tab URL in popup for per-site toggle (no history read) |
| `host_permissions: ["<all_urls>"]` | Required by Chrome for DNR redirects/cosmetic injection across browsed sites |

**Intentionally omitted permissions:** `cookies`, `history`, `bookmarks`, `management`, `proxy`, `webRequest`, `webRequestBlocking`, `webRequestAuthProvider`, `clipboardRead`, `geolocation`, `nativeMessaging`, `unlimitedStorage`.

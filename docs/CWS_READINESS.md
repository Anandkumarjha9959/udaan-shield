# Chrome Web Store Publication Readiness Audit (`docs/CWS_READINESS.md`)

**Status:** Pre-publication audit only. **Do not publish or deploy yet.**

## 1. Permission Justification Matrix

| Permission | Classification | CWS Justification |
| :--- | :--- | :--- |
| `declarativeNetRequest` | Core | Native pre-request ad, tracker, threat, and tracking-parameter filtering. |
| `declarativeNetRequestFeedback` | Diagnostics (optional review note) | Used strictly for local aggregate counts in Developer Mode; never transmits data. Consider removing before final packed Store submission since `onRuleMatchedDebug` is disabled in packed builds anyway. |
| `scripting` | Core | Scoped registration of YouTube ad/studio scripts (`*://*.youtube.com/*`), popup guard, and on-demand Element Picker. |
| `storage` | Core | Local-only settings, allowlists, custom rules, rollback snapshots, resume timestamps (capped at 50 videos). |
| `downloads` | Core | Download Guardian metadata risk heuristics (`url`, `filename`, `mime`, `danger`). Never executes files. |
| `notifications` | Core | Optional local alerts for suspicious downloads. |
| `alarms` | Core | Event-driven pause expiry and weekly declarative filter update schedule (no polling). |
| `tabs` | Core | Active tab URL check in popup for per-site toggle and "Fix this website" reload. |
| `activeTab` | Core | On-demand Element Picker injection on explicit user click. |
| `contextMenus` | Core (v1.4) | Right-click **Check Link Safety** & **Clean Tracking Link** local inspector. |
| `privacy` | Core (v1.4) | Optional WebRTC IP handling policy (`default` preserves video calls). |
| `contentSettings` | Core (v1.4) | Read-only Permission Guardian configuration audit (distinguished from active hardware usage). |
| `browsingData` | Core (v1.4) | Confirmed user-triggered Privacy Cleaner (never passwords, bookmarks, or disk files). |
| `host_permissions: ["<all_urls>"]` | Core | Required for DNR redirects/cosmetic filtering across browsed sites. |
| **SponsorBlock (`sponsor.ajay.app`)** | **Opt-in (UI consent)** | Covered by `<all_urls>` host permission (removed redundant `optional_host_permissions` in v1.3 to eliminate Chrome MV3 warning). Zero requests are sent unless the user explicitly enables SponsorBlock (`mode !== 'disabled' && consentAcknowledged`). |

## 2. Privacy Disclosure (Single Purpose & Limited Use)

- **Zero data collected or transmitted** by default (no browsing history, no URLs, no download names, no install IDs, no crash/error telemetry, no advertising/analytics SDKs).
- If user opts into **SponsorBlock**, only a 4-character SHA-256 hash prefix of the YouTube `videoId` is sent to `https://sponsor.ajay.app/api/skipSegments/<prefix>` (k-anonymity).

## 3. Remote Code & MV3 Policy Check

- **Zero remote executable code**: No `eval`, no `new Function`, no dynamic `<script src="https://...">`, no inline scripts.
- **CSP:** `script-src 'self'; object-src 'self'; base-uri 'self';`.
- **Declarative updater (`filter-updater.js`):** Downloads plain-text ABP filter lists strictly over HTTPS, rejects HTML/oversized payloads, extracts only validated `||domain^` entries, applies atomically, and rolls back on failure.

## 4. License Compliance Audit

| Dependency / Upstream List | License | GPL-3.0 Compatible? | Attribution Preserved |
| :--- | :--- | :---: | :---: |
| EasyList & EasyPrivacy | Dual GPL-3.0-or-later / CC BY-SA 3.0 | Yes (GPL-3.0 elected) | Yes |
| HaGeZi (`light`, `pro`, `popupads`, `fake`, `tif.mini`) | GPL-3.0 | Yes | Yes |
| AdGuard `filter_17_TrackParam` & `filter_14_Annoyances` | GPL-3.0 | Yes | Yes |
| uBlock Origin `uAssets` (`privacy.txt`, `filters.txt`) | GPL-3.0 | Yes | Yes |
| ClearURLs `data.min.json` | LGPL-3.0 | Yes (per LGPL-3.0 §3) | Yes |
| Fanboy Cookiemonster | CC BY 3.0 | Yes (permissive attribution) | Yes |
| Runtime npm packages | **None (0)** | N/A | N/A |

## 5. Pre-Submission Checklist

- Remove `declarativeNetRequestFeedback` if submitting a packed CWS build (avoids unnecessary review scrutiny since it only fires unpacked).
- Review Chrome Web Store **YouTube / video-ad policies** and verify claims remain honest (no "100% universal ad blocking" or "antivirus" claims).
- Host a public privacy policy matching the zero-telemetry guarantee above.
- Record store icons (16/32/48/128px — already generated cleanly in `src/icons/`).

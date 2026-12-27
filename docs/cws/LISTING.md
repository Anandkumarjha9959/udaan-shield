# Chrome Web Store Listing & Submission Materials — UDAAN Shield 2.0.0 RC

**Status:** Ready for future manual review. **NOT submitted.**

## Store Listing Copy

- **Title:** `UDAAN Shield — Ad Blocker, Privacy & YouTube Studio`
- **Short description (<= 132 chars):**  
  `Local-first ad & tracker blocker with Adaptive Shield, Scam Shield, Download Guardian, YouTube Studio & zero telemetry.`
- **Category:** Productivity → Tools (or Privacy & Security)
- **Single Purpose Statement:**  
  `UDAAN Shield protects users from unwanted ads, trackers, scams, and risky downloads locally inside Chrome while enhancing YouTube playback.`

## Detailed Description

UDAAN Shield is a free, open-source (**GPL-3.0-only**), local-first browser protection suite with zero telemetry, zero accounts, and zero paid APIs.

**Key Features**
- **Fast Ad & Tracker Blocking:** Up to 405,736 covered domains compiled into Chrome Manifest V3 `declarativeNetRequest` rules (`Recommended`, `Stronger protection`, and `Maximum privacy` profiles).
- **Adaptive Shield (Local Incremental Learning):** Learns new advertisement patterns directly on your device from multi-signal structural observations and your feedback — with shadow evaluation, automatic expiration, one-click Undo, and full Reset. Zero cloud AI or browsing uploads.
- **Cyber Defence:** Scam & phishing domain warnings, local Link Inspector (right-click **Check Link Safety** / **Clean Tracking Link**), Redirect Shield (preserves OAuth/checkout), Fake Download Button detector, **Download Guardian Pro** (metadata heuristics — not antivirus scanning), and one-click **Emergency Protection Mode**.
- **YouTube Studio:** Compact player-bar button, Smart Live Sync (reduces playback drift; cannot eliminate broadcaster/CDN latency), `+`/`-`/`*` speed shortcuts (0.25×–16×), 5 audio presets with safe limiter, cinema/PiP/screenshot, distraction-free toggles, and strictly opt-in SponsorBlock.
- **Privacy Tools:** Tracking parameter stripping, WebRTC IP exposure control (call-friendly default), Permission Guardian policy audit, and confirmed Privacy Cleaner (never deletes passwords, bookmarks, or downloaded files).
- **Obsidian Aurora UI:** Simple Mode (default) + optional Advanced Mode, Dark/Light/System themes, and one-click **Fix this website**.

*Note: No browser extension can guarantee 100% ad blocking or complete malware immunity. Download Guardian performs metadata heuristics only and preserves Chrome Safe Browsing.*

## Permission Justifications (Production Package)

| Permission | Justification |
| :--- | :--- |
| `declarativeNetRequest` | Native pre-request ad, tracker, threat, and URL tracking-parameter filtering. |
| `scripting` | Scoped YouTube controls, cosmetic filtering, Adaptive Shield detector, Scam Shield banner, and on-demand Element Picker. |
| `storage` | Local-only settings, allowlists, custom rules, logs, resume timestamps, and Adaptive Shield learning state. |
| `downloads` | Download Guardian Pro metadata risk heuristics (never executes or deletes user files). |
| `notifications` | Optional local warnings for suspicious downloads. |
| `alarms` | Event-driven pause expiration and optional weekly filter list updates (no polling). |
| `tabs` | Active tab hostname check in popup for per-site toggle & **Fix this website**. |
| `activeTab` | On-demand Element Picker injection when explicitly clicked by the user. |
| `contextMenus` | Right-click **Check Link Safety** & **Clean Tracking Link** local inspector. |
| `privacy` | Optional WebRTC IP handling policy (`default` preserves video calls). |
| `contentSettings` | Read-only Permission Guardian audit of default Chrome site permissions. |
| `browsingData` | Confirmed user-triggered Privacy Cleaner (never removes passwords/bookmarks/files). |
| `host_permissions: ["<all_urls>"]` | Required for cosmetic filtering, threat interstitials, and adaptive protection across sites. |

*Note: `declarativeNetRequestFeedback` is automatically stripped in the production CWS ZIP (`scripts/package-cws.mjs`).*

## Data Usage Disclosures (CWS Privacy Tab)

- **Collects user data?** **No.** Zero analytics, zero browsing history transmission, zero telemetry.
- **Sold to third parties / used for ads / creditworthiness?** **No.**
- **Remote code?** **No.** CSP `script-src 'self'; object-src 'self'; base-uri 'self';`.

## Pre-Submission Checklist

- [x] Production ZIP built cleanly (`release/udaan-shield-2.0.0-rc-cws.zip`)
- [x] `declarativeNetRequestFeedback` stripped from production manifest
- [x] Privacy policy drafted (`docs/cws/PRIVACY_POLICY.md`)
- [x] Original icons verified (`16`, `32`, `48`, `128px`)
- [x] GPL-3.0-only `LICENSE` + `THIRD_PARTY_NOTICES.md` included
- [x] Promotional banner generated (`docs/cws/promo-small-440x280.png`)
- [ ] Manual live Chrome verification (reload 3×, YouTube VOD/live, shortcuts, Link Inspector)
- [ ] Host privacy policy URL publicly before submitting
- [ ] Obtain explicit owner approval before Chrome Web Store upload

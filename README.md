# UDAAN Shield 2.2.0

A free, lightweight, local-first Chrome Manifest V3 browser protection extension built by **Anand** (**UDAAN**).

- **Website:** [https://udaan.live](https://udaan.live)
- **Instagram:** [@anand.qk](https://www.instagram.com/anand.qk/)
- **License:** **GNU GPL-3.0-only** ([LICENSE](./LICENSE))
- **Privacy:** Zero telemetry · Zero cloud backend · Zero paid APIs · Zero mandatory accounts

## Highlights

- **Compact Frosted-Glass Popup (`336 px`):** Website toggle, cookie banner toggle, **Adaptive Shield** toggle, **Undetectable Mode** toggle, **Block Element** / **Restore**, verified page/total counts, and compact YouTube AdBlock controls showing separate `blocked · skipped` counts.
- **Block-First YouTube AdBlock (`v2.2.0`):**
  - Pre-request **`youtube_ads`** static DNR ruleset (`20` surgical rules, zero false positives on `player`, `timedtext`, `download=`/`preload=`, playlists, Shorts, or live streams) toggled cleanly with **YouTube AdBlock**.
  - SSR global property traps on `ytInitialPlayerResponse` & `ytInitialData` so pre-roll/mid-roll/feed ads are stripped **before** the player reads them.
  - Pre-request short-circuit for `/youtubei/v1/player/ad_break` & `/get_midroll_info` (`fetch` + `XMLHttpRequest`) returning an empty payload with zero network delay or black-screen retry loop.
  - Bounded payload filtering across `player`, `next`, `browse`, `search`, and Shorts `reel_watch_sequence`/`reel_item_watch` (`fetch`, `XHR`, and `JSON.parse`), strictly preserving `streamingData`, `captions`, `storyboards`, `videoDetails`, `playabilityStatus`, and paid/member gates.
  - Pre-paint `youtube-cosmetic.css` at `document_start`, with fast-forward/auto-skip retained **strictly as fallback** (saving & restoring both `muted` and `playbackRate`, never touching live streams).
  - Separates **Blocked before playback** (`youtubeAdsBlocked`) from **Skipped (fallback)** (`youtubeAdsSkipped`) in extension stats, popup, and Dashboard.
- **Undetectable Mode (`v2.1.0+`):** Original, lightweight anti-adblock compatibility layer with global & per-website controls:
  - Restores measurable geometry strictly on empty/decoy bait elements while keeping real ads hidden.
  - Injects cosmetic stylesheets via `chrome.scripting.insertCSS` when active so no `chrome-extension://` `<link>` or `document.styleSheets` entry leaks into page DOM.
  - Provides minimal, writable, configurable inert stubs (`canRunAds`, `isAdBlockActive`, `google_ad_status`, `adsbygoogle`, `googletag`) and a narrow `fetch()` fallback solely for known ad-probe script URLs (relative and absolute).
  - Dismisses high-confidence anti-adblock warning overlays and YouTube ad-blocker enforcement dialogs while **strictly preserving** authentication, login, payment, checkout, CAPTCHA, cookie consent, and paywall/subscription dialogs.
  - Restores exact original behavior when disabled globally or per-site. Note: no client-side system can guarantee 100% undetectability against every server-side or continuously evolving detector.
- **Fast Ad & Tracker Blocking:** Compiled static DNR rules well within Chrome's `30,000` guaranteed static budget (`0` regex rules), across `Recommended`, `Stronger protection`, and `Maximum privacy` profiles.
- **Adaptive Shield (Local Incremental Learning):** Online L2-decayed weighted classifier learning strictly on-device from corroborated structural signals and user feedback — with shadow evaluation, TTL expiry, Undo, and full Reset.
- **Cyber Defence:** Download Guardian Pro (`allow`/`warn`/`interrupt` metadata heuristics), Scam & Phishing Shield, Redirect Shield (preserves OAuth/checkout), Fake Download Button detector, Link Inspector (right-click local safety check & link cleaner), Permission Guardian, WebRTC IP exposure control, Privacy Cleaner, and Emergency Protection Mode.
- **YouTube Live Stream Latency Controls:** Minimal **`UDAAN — YouTube AdBlock`** player popover, exact 2-column Live Stream Latency settings, optional **Ultra Live** preset, draggable translucent livestream overlay, and `+`/`-`/`*` speed shortcuts (`0.25×–16×`, standard & numpad) with centered speed indicator.

## Scripts

| Command | Action |
| :--- | :--- |
| `npm run check` | Build `dist/`, validate MV3 rules/permissions, and run all `59` automated tests |
| `node tests/youtube-block-first-e2e.mjs` | Run real Chrome E2E verification (`27` checks: DNR blocking/allowing, stats split, UI, toggle) |
| `node tests/undetectable-e2e.mjs` | Run real Chrome E2E verification (`44` checks: ON/OFF/per-site/popup/restart/perf) |
| `node scripts/package-cws.mjs` | Build production CWS package (`build/cws-prod/`) and ZIP |
| `node scripts/assemble-final-upload.mjs` | Assemble and validate `FINAL_CHROME_STORE_UPLOAD/` |

## Third-Party Licenses & Attribution

All first-party extension code in `src/` is authored by **Anand** for **UDAAN**. Upstream open-source filter lists compiled at build time remain copyrighted by their respective authors under their own licenses (see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)):
EasyList & EasyPrivacy (GPL-3.0 elected), HaGeZi Blocklists (GPL-3.0), AdGuard TrackParam & Annoyances (GPL-3.0), uBlock Origin uAssets (GPL-3.0), ClearURLs Rules (LGPL-3.0), Fanboy Cookiemonster (CC BY 3.0), and PhishDestroy Destroylist (MIT).

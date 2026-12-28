# Changelog

## [2.1.0] — 2026-12-28

Clean upgrade from **v2.0.0** (preserving all existing user settings, Adaptive Shield, Cyber Defence, YouTube AdBlock, Live Sync, Dashboard, Instagram link, and original branding).

### Added
- **Undetectable Mode** (`src/shared/undetectable-core.js`, `src/content/undetectable-main.js`, `src/content/undetectable-isolated.js`):
  - Original, lightweight, local-first anti-adblock compatibility system.
  - **Bait element & DOM visibility compatibility:** Restores non-zero off-screen geometry strictly on empty/whitespace decoy bait elements while keeping real ads (iframes, images, links, promotional text) hidden.
  - **Stealth cosmetic CSS injection:** Uses `chrome.scripting.insertCSS` (`origin: 'AUTHOR'`) via `APPLY_STEALTH_COSMETIC_CSS` when Undetectable Mode is active on a host, preventing `<link id="udaan-cosmetic-core">` and `chrome-extension://` entries from appearing in the DOM or `document.styleSheets`.
  - **Minimal ad-script stubs:** Writable, configurable inert stubs (`canRunAds`, `isAdBlockActive`, `google_ad_status`, `adsbygoogle`, `googletag`) defined only if absent. Uses a non-enumerable `Symbol.for` install guard instead of leaking window keys.
  - **Narrow `fetch()` probe fallback:** Returns a benign `200 OK` empty JS response strictly when a known ad-probe script URL (relative or absolute) fails with a network error or 4xx status. Normal APIs, auth flows, checkout, and media requests remain untouched.
  - **Anti-adblock & YouTube enforcement overlay suppression:** Conservative multi-signal classifier with bounded `MutationObserver` (max 16 passes, auto-disconnects after 15 s). Strictly protects sign-in, login, OAuth/SSO, payment/checkout, CAPTCHA, cookie consent, paywall/subscription, and YouTube Premium/membership/age-gate dialogs.
  - **Per-website configuration & clean restoration:** `script-manager.js` uses `matches`/`excludeMatches` so disabled sites and allowlisted domains receive zero `MAIN`-world injection; disabling globally or per-site restores exact original inline styles and disconnects observers.
- **Minimal Popup UI Update:** Added exactly one toggle (`Undetectable Mode` / *Reduces ad-block detection*) immediately below `Adaptive Shield`, preserving the existing 336 px frosted-glass layout, blue/turquoise palette, typography, and spacing.
- **Dashboard Per-Website Controls:** Added an Undetectable Mode card below Adaptive Shield in the Protection tab for per-site `ON`/`OFF` overrides (using `textContent`/`createElement`, zero `innerHTML`).
- **Tests:** Added `tests/undetectable-mode.test.mjs` (7 new unit/integration tests, 51 total) and `tests/undetectable-e2e.mjs` (44 real Google Chrome 158 E2E checks).

### Fixed
- Fixed relative URL matching in `fetch()` ad-probe detection (`/pagead/js/adsbygoogle.js`, `/ads.js`) by resolving against `location.href` before matching.
- Updated `scripts/package-cws.mjs` to work cross-platform (`zip` on Linux/macOS, PowerShell `Compress-Archive` on Windows).

### Preserved / Unchanged
- Zero new Manifest V3 permissions.
- Zero telemetry, analytics, tracking, paid APIs, remote executable code, or new npm dependencies.
- All v2.0.0 features, settings healing/migration, and original UDAAN Shield branding preserved.

## [2.0.0] — 2026-12-27
- Initial public release of UDAAN Shield 2.0 with Adaptive Shield, Cyber Defence, Download Guardian Pro, YouTube AdBlock & Live Stream Latency Studio, and Obsidian Aurora UI.

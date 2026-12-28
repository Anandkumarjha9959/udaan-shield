# UDAAN Shield v2.1.0 — Functional Testing & Security Audit Report

**Date:** 2026-12-28
**Branch / Base:** Upgraded cleanly from `v2.0.0` (commit `eeb04d0`, local tag `baseline-v2.0.0`)
**Browser Tested:** Google Chrome `158.0.8127.36` (headless, isolated temp profile, loaded via CDP `Extensions.loadUnpacked`)
**Node.js:** `v22.23.5`

> **Note on Claims:** No client-side anti-adblock compatibility system can guarantee 100% undetectability against all server-side or continuously evolving detection scripts. All results below are exact, unfabricated measurements from automated tests and controlled real-Chrome fixtures.

---

## 1. Automated Unit, Validation & Regression Tests (`npm run check`)

- **Build:** `dist/` compiled cleanly from upstream filter lists (`0` regex static rules, well within Chrome's `30,000` guaranteed static rule budget).
- **Manifest & Static Security Validation (`scripts/validate-dist.mjs`):** **PASS**
- **Test Suite (`node --test tests/*.test.mjs`):** **51 / 51 PASS** (`0` failures, `0` skipped, `~275 ms`)
  - Includes all 44 pre-existing regression tests (Adaptive Shield, Cyber Defence, Download Guardian Pro, Redirect Shield, YouTube Studio Live Sync & shortcuts, SW lifecycle, UI/a11y, validators, security hygiene).
  - Includes 7 new unit/integration tests in `tests/undetectable-mode.test.mjs`:
    - Version consistency (`2.1.0` in `manifest.json`, `package.json`, `constants.js`, `popup.html`)
    - `isUndetectableActiveForHost` (global ON/OFF, pause timer, allowlist, `siteRelaxed`, parent & exact per-site overrides)
    - `isAdProbeUrl` (absolute & relative known probes match; auth, API, Stripe checkout, YouTube player, app JS never match)
    - `isEmptyBaitDescriptor` (empty/whitespace probes allowed; real ads with iframes/images/links/text/forms rejected)
    - `classifyOverlayDescriptor` (anti-adblock & YouTube enforcement dialogs match; login, paywall, subscription, checkout, CAPTCHA, cookie consent, YouTube Premium/membership/age-gate, and `<main>`/`video` containers rejected)
    - `validateBackupSettings` (sanitizes & preserves `undetectableMode`)
    - `syncScopedScripts` (`matches`/`excludeMatches` per-site gating & full unregistration when disabled with no overrides)

---

## 2. Real Google Chrome 158 E2E Results (`tests/undetectable-e2e.mjs`)

**Result: 44 / 44 PASS**

| Category | Check | Baseline (`v2.0.0`) | Updated (`v2.1.0`, UM ON) | Updated (`v2.1.0`, Site OFF) | Updated (`v2.1.0`, Global OFF) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Bait elements | Empty `#AD_300` & `.ad-slot` measurable | Hidden/false* | **Measurable (`true`)** | `false` | `false` |
| Ad blocking | Real ads (link/text payload) hidden | Hidden (`true`) | **Hidden (`true`)** | **Hidden (`true`)** | **Hidden (`true`)** |
| Cosmetic leak | `<link id="udaan-cosmetic-core">` / `chrome-extension://` in DOM & `styleSheets` | Leaked (`true`) | **None (`false`)** | Restored (`true`) | Restored (`true`) |
| Script stubs | `canRunAds`, `isAdBlockActive`, `google_ad_status`, `adsbygoogle`, `googletag` | Absent (`false`) | **Present (`true`)** | Absent (`undefined`) | Absent (`undefined`) |
| Fetch probes | `/pagead/js/adsbygoogle.js`, `/ads.js` | `404` (`false`) | **`200 OK` (`true`)** | Real `404` (`false`) | Real `404` (`false`) |
| Normal network | `/api/data` (`200`) & `/api/fail` (`404`) | Untouched | **Untouched (`true`)** | Untouched (`true`) | Untouched (`true`) |
| Overlays | Anti-adblock modal & late dynamic modal | Visible | **Hidden (`true`)** | Visible | Visible |
| Scroll lock | `body` overflow unlocked after overlay hidden | Locked | **Unlocked (`true`)** | Locked | Locked |
| False positives | Login, Paywall, Cookie consent modals | Preserved | **Preserved (`true`)** | Preserved (`true`) | Preserved (`true`) |
| Content safety | Main article text & button intact | Intact | **Intact (`true`)** | Intact (`true`) | Intact (`true`) |
| Isolation | `localhost` while `127.0.0.1` overridden OFF | N/A | N/A | **`localhost` still ON** | N/A |
| Persistence | State & popup checkbox after full Chrome kill + restart | N/A | **Persisted (`enabled: false`, `siteModes: {"example.com": true}`)** | — | — |
| Errors | Runtime page exceptions | `0` | **`0`** | `0` | `0` |

*\*Baseline probe measured `.adsbygoogle`/`.adsbox`/`.ad-banner`/`.pub_300x250`; `#AD_300` and `.ad-slot` are exact standalone rules present in `generic-core.css`.*

### Popup Visual Check (`docs/screenshots/popup-v21.png`)
- Width: **`336 px`**, Height: **`455 px`**
- Version label: **`v2.1.0`**
- Toggle order: `Block ads on this site` → `Block cookie banners` → `Adaptive Shield` → **`Undetectable Mode` (*Reduces ad-block detection*)**
- Instagram link: `https://www.instagram.com/anand.qk/` (preserved)
- Blue & turquoise Obsidian Aurora toggle styling, glass card borders, typography, and spacing match `v2.0.0`.

---

## 3. Performance Metrics (Chrome CDP `Performance.getMetrics`)

| Mode | JS Heap Used | DOM Nodes | Script Duration | Task Duration |
| :--- | :---: | :---: | :---: | :---: |
| Baseline `v2.0.0` (minimal fixture) | `1.05 MB` | `43` | `0.00 ms` | `2.47 ms` |
| `v2.1.0` — Undetectable Mode OFF (full fixture) | `1.21 MB` | `104` | `0.00 ms` | `2.85 ms` |
| `v2.1.0` — Undetectable Mode ON (full fixture) | `1.34 MB` | `105` | `0.78 ms` | `6.59 ms` |

- Overhead of Undetectable Mode ON vs OFF: **`+0.13 MB` JS heap**, **`+0.78 ms` script duration**, **`+3.74 ms` task duration**.
- Zero `setInterval`, zero polling loops, bounded `MutationObserver` (auto-disconnects after 15 s or 16 passes).

---

## 4. Security & Privacy Audit

- **Manifest V3 Compliance:** Verified (`manifest_version: 3`, strict CSP `script-src 'self'; object-src 'self'; base-uri 'self'`).
- **Permissions:** **Zero new permissions added.** Forbidden permissions absent (`cookies`, `history`, `bookmarks`, `management`, `proxy`, `webRequest`, `webRequestBlocking`, `clipboardRead`, `unlimitedStorage`, `nativeMessaging`, `geolocation`).
- **Production ZIP (`release/UDAAN-Shield-v2.1.0.zip`):** Development-only `declarativeNetRequestFeedback` stripped via `scripts/package-cws.mjs`.
- **Unsafe Sinks & Anti-Patterns Scan:** Verified across every `.js` file in `dist/`:
  - `eval(`: **0**
  - `new Function(`: **0**
  - `setInterval(`: **0**
  - `innerHTML =`: **0**
  - `getPlatformInfo(`: **0**
  - hardcoded `chrome-extension://` redirects: **0**
  - third-party telemetry/analytics domains: **0**
- **Boundary Controls:**
  - `APPLY_STEALTH_COSMETIC_CSS` strictly allowlists `rulesets/cosmetic/generic-core.css` and `rulesets/cosmetic/generic-extended.css` and caps inline CSS to `200,000` bytes.
  - `SET_UNDETECTABLE_SITE` validates hostnames via `normalizeHostname()` and rejects non-boolean/non-default modes.
  - `undetectable-main.js` avoids modifying `navigator`, `Reflect`, `Object.prototype`, `Function.prototype`, `XMLHttpRequest`, or `document.cookie`.
  - No paywall, subscription, login, OAuth, checkout, or CAPTCHA bypass logic.
- **Dependencies:** Zero runtime or dev npm dependencies (`dependencies: {}`, `devDependencies: {}`).

---

## 5. Known Limitations (Honest Disclosure)

- **YouTube Live Playback Verification:** The YouTube enforcement dialog classifier (`ytd-enforcement-message-view-model`, `tp-yt-paper-dialog`, protected dialog exclusion) was verified by unit tests against realistic markup. Live authenticated YouTube session testing was not executed inside this isolated headless Linux VM.
- **XMLHttpRequest & `<script>` Element Probes:** Intentionally left unhooked to avoid aggressive global browser API modification and side effects on upload progress/streaming/CSP. Sites probing ad availability solely via `XMLHttpRequest` or `<script onerror>` may still detect blocked network requests.
- **Server-Side / Dynamic Obfuscated Detectors:** Continuously evolving server-side ad-insertion or obfuscated anti-adblock scripts cannot be guaranteed 100% bypassed. Users can toggle Undetectable Mode per-site or use `Fix this website` anytime.

# UDAAN Shield — Master Plan & Roadmap (`plan.md`)

**Status:** Phase 1 in implementation  
**License:** GPL-3.0-only  
**Target:** Google Chrome / Chromium (Manifest V3, minimum Chrome 121 for safe/unsafe DNR limits)  
**Principles:** Local-first · Zero telemetry · No paid APIs · No mandatory accounts · No cloud backend · No VPN · No AI bloat · Zero keep-alive hacks · No remote executable JS · Least-privilege permissions.

---

## 0. Phase 0 Research Corrections & Verified Assumptions

Before Phase 1 implementation, every critical assumption from Phase 0 was re-verified against current Chrome documentation, live upstream endpoints, and license texts (December 2026):

| Assumption in Phase 0 | Verified Ground Truth (Dec 2026) | Impact on Design |
| :--- | :--- | :--- |
| `MAX_NUMBER_OF_DYNAMIC_RULES` is 30,000 flat | **Partially inaccurate.** Since Chrome 121+, **`MAX_NUMBER_OF_DYNAMIC_RULES` = 30,000** applies to *safe* actions (`block`, `allow`, `allowAllRequests`, `upgradeScheme`), while **`MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES` = 5,000** caps `redirect`, `modifyHeaders`, etc. Unsafe rules *also* consume slots from the 30,000 total pool. | Phase 1 compiler & custom-rule validator strictly track safe vs. unsafe dynamic rule counts separately and enforce conservative caps (default max 5,000 safe / 500 unsafe user rules). |
| Static DNR budget | `GUARANTEED_MINIMUM_STATIC_RULES` = **30,000** per extension. Global shared pool = **330,000** across enabled extensions. `MAX_NUMBER_OF_STATIC_RULESETS` = **100**; `MAX_NUMBER_OF_ENABLED_STATIC_RULESETS` = **50**; `MAX_NUMBER_OF_REGEX_RULES` = **1,000** per scope (static vs. dynamic/session). Disabled extensions release their static rules (Chrome 128+). | Default enabled Phase 1 static rulesets stay comfortably within **≤ 30,000 guaranteed rules** (or budgeted per ruleset with clear caps) so UDAAN Shield coexists reliably with other extensions. Regex rules stay minimal (< 100). |
| Blocked-request counters via `declarativeNetRequestFeedback` | **Critical caveat.** `onRuleMatchedDebug` and `getMatchedRules()` only function for **unpacked** extensions in Developer Mode — they do **not** fire for packed Chrome Web Store builds due to privacy design. `setExtensionActionOptions({ displayActionCountAsBadgeText: true })` works in both packed & unpacked builds (per-tab action badge only, no event stream). | UDAAN Shield uses Chrome's native `displayActionCountAsBadgeText` for guaranteed packed/unpacked badge counts, and clearly labels `onRuleMatchedDebug` session counters as *"Unpacked / Dev-mode live telemetry (local only)"* — never fabricating fake counts. |
| URLhaus public text feed accessible keyless | **FALSE as of Oct 22, 2026.** `https://urlhaus.abuse.ch/downloads/text_online/`, `/text/`, `/csv_recent/`, `/hostfile/` all return **HTTP 410 Gone**. abuse.ch now requires a registered Auth-Key (`auth.abuse.ch`). | **Excluded** from Phase 1 default keyless builds to honor the *no mandatory accounts / no API keys* policy. Documented as an optional user-provided feed import in later phases. |
| HaGeZi TIF Mini raw path (`domains/tif.mini.txt`) | Returns **404 Not Found**. Verified live URLs: `adblock/tif.mini.txt` (2.66 MB, GPL-3.0), `wildcard/tif.mini-onlydomains.txt` (2.29 MB, GPL-3.0), `adblock/fake.txt` (199 KB, GPL-3.0). | Compiler pins verified live URLs and records headers + SHA-256 checksums. |
| SHA-256 alone proves authenticity | **FALSE.** SHA-256 only verifies integrity against a known trusted digest (detects accidental corruption or drift against a pinned manifest). Without a trusted signature (e.g., PGP/Ed25519/Sigstore) or authenticated HTTPS pinning from the canonical origin, a compromised mirror could serve a new malicious file and matching hash. | Build metadata records HTTPS source URL, fetch date, HTTP headers, and SHA-256 for *reproducibility & tamper-evidence vs. pinned manifests* — never claims cryptographic origin authentication. |
| Bloom filter match = malware verdict | **FALSE.** Bloom filters have a non-zero false-positive rate (FPR). | Any future Bloom-filter tier must only flag candidates for exact local verification or display an explicit uncertainty notice — never assert definitive malware from a probabilistic bitset alone. |
| `webNavigation` checks = pre-request blocking | **FALSE.** Only `declarativeNetRequest` blocks/redirects *before* Chrome dispatches the network request. `webNavigation.onBeforeNavigate` / `onCommitted` fire asynchronously in MV3 and **cannot** guarantee blocking the initial request before bytes leave the browser. | Phase 1 uses **DNR static rules** (`redirect` via relative `extensionPath` to `pages/warning.html`) for guaranteed pre-request interception of compiled high-confidence malicious/fake domains. Any future `webNavigation` warning is explicitly labeled *post-navigation warning*, never *pre-request block*. |
| `chrome.downloads` capabilities | `onDeterminingFilename` can inspect `url`, `filename`, `mime`, and `danger`, and suggest safe naming (must always call `suggest()` once). `onCreated` / `onChanged` expose `danger` transitions (`safe`, `file`, `url`, `content`, `uncommon`, `host`, `unwanted`, `deepScannedSafe`, `deepScannedFailed`, `accountCompromise`, etc.). Extensions **cannot** override Chrome Safe Browsing's severe blocks or scan file bytes directly inside Chrome before disk write. | Download Guardian focuses strictly on metadata risk heuristics (dangerous extensions, double-extensions, risky URL schemes/hosts, MIME mismatches, `item.danger` monitoring), optional pause/cancel + user notification, and **never** claims antivirus/byte-level malware scanning. |
| Remote hosted code | Chrome MV3 **strictly prohibits** downloading and executing remote JS (`eval`, `new Function`, `<script src="https://...">`, dynamic code from JSON). Only declarative data (DNR rules, CSS strings, JSON configs) may be fetched externally, validated strictly, and never executed. | All Phase 1 JS and cosmetic injectors are bundled locally. |
| License compatibility | EasyList/EasyPrivacy (dual GPL-3.0-or-later / CC BY-SA 3.0) → compatible under GPL-3.0 option. HaGeZi (GPL-3.0) → compatible. AdGuard `filter_17_TrackParam` (GPL-3.0) → compatible. ClearURLs `data.min.json` (LGPL-3.0) → compatible with GPL-3.0. PhishDestroy (MIT) → compatible. | Project license set to **GPL-3.0-only**, with complete attribution in `THIRD_PARTY_NOTICES.md`. |

---

## 1. Dependency & Engine Strategy

- **Zero runtime npm dependencies** in Phase 1 (eliminates supply-chain risk and keeps unpacked bundle fast, tiny, and auditable).
- **Build-time compiler** (`scripts/compile-rules.mjs`) uses pure deterministic Node.js (≥ 20) to parse, deduplicate, prioritize, validate, and emit Chrome MV3 static DNR rulesets + precompiled per-host cosmetic CSS buckets + tracking-param rules + high-confidence threat redirects.
- **No copied code** from Stands AdBlocker or Adblock for Youtube. Clean-room implementation informed by uBO Lite's AOT MV3 model and AdGuard's AST/declarative separation.
- **Phase 2+ evaluation candidates**: `@ghostery/adblocker` (MPL-2.0) or `AdguardTeam/AGTree` (GPL-3.0) for richer extended syntax if build-time parser complexity warrants it; `AdguardTeam/Scriptlets` (GPL-3.0) for YouTube/video scriptlets; SponsorBlock API (optional, opt-in k-anonymity 4-char SHA-256 prefix).

---

## 2. Complete Product Roadmap & Feature Classification

| # | Feature | Phase | Feasibility (MV3) | Permissions | External Deps / Feeds | Perf Cost | Key Limitations / Notes |
| ---: | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Network ad blocking** | **P1 (Done)** | High (native C++ DNR) | `declarativeNetRequest` | EasyList (GPL-3.0) | Minimal | Static AOT rules; guaranteed 30k budget if coexisting |
| 2 | **Tracker blocking** | **P1 (Done)** | High (native C++ DNR) | `declarativeNetRequest` | EasyPrivacy (GPL-3.0) | Minimal | Subset prioritized to fit guaranteed budget; full list opt-in ruleset |
| 3 | **Cosmetic ad blocking** | **P1 (Done)** | High (`scripting` / CSS) | `scripting`, host perms | EasyList cosmetic selectors | Low | Precompiled host-indexed buckets; no global `attributes+characterData` observers; procedural `:has-text()` deferred to P2 |
| 4 | **Tracking parameter removal** | **P1 (Done)** | High (DNR `queryTransform`) | `declarativeNetRequest` | ClearURLs `data.min.json` + AdGuard `#17` | Minimal | Uses `removeParams` (no regex cap bloat); regex-only ClearURLs entries deferred/pruned |
| 5 | **Malware / phishing / fake domain blocking (high-confidence)** | **P1 (Done)** | High (pre-request DNR) | `declarativeNetRequest` | HaGeZi `fake.txt` + top `tif.mini.txt` | Minimal | Pre-request `redirect.extensionPath` to `pages/warning.html`; budget-capped subset (full 124k TIF requires optional P2 local exact-lookup tier) |
| 6 | **Download Guardian (basic)** | **P1 (Done)** | High (metadata-only) | `downloads`, `notifications` | None (local rules) | Negligible | Detects risky extensions, double-extensions, MIME mismatch, `item.danger`; NOT a byte-level AV scanner |
| 7 | **Suspicious file warnings** | **P1 (Done)** | High | `downloads`, `notifications` | None | Negligible | Local desktop notification + Download Guardian log |
| 8 | **Double-extension detection** | **P1 (Done)** | High | `downloads` | None | Negligible | Handles `.pdf.exe`, `.docx.scr`, Unicode RLO (`\u202E`) spoofing, trailing spaces |
| 9 | **Website allowlists** | **P1 (Done)** | High (DNR `allowAllRequests` / `allow`) | `declarativeNetRequest`, `storage` | None | Negligible | Atomic dynamic rules + cosmetic skip check |
| 10 | **Global protection toggle** | **P1 (Done)** | High | `declarativeNetRequest`, `storage` | None | Negligible | Toggles static rulesets + cosmetic injection |
| 11 | **Per-site protection toggle** | **P1 (Done)** | High | `declarativeNetRequest`, `storage` | None | Negligible | Adds/removes host allowlist rule atomically |
| 12 | **Temporary protection pause** | **P1 (Done)** | High | `alarms`, `declarativeNetRequest` | None | Negligible | Event-driven alarm (`chrome.alarms`), no `setInterval` |
| 13 | **Custom filtering rules** | **P1 (Done)** | High | `declarativeNetRequest`, `storage` | None | Low | Supports safe/unsafe DNR validation, budget enforcement, rollback snapshot |
| 14 | **Local statistics** | **P1 (Done)** | Medium (MV3 API limit) | `declarativeNetRequestFeedback` (optional/unpacked) | None | Low | Honest: native badge count always works; detailed rule-match log only in unpacked Dev Mode; zero fake counters |
| 15 | **Local settings & backup/restore** | **P1 (Done)** | High | `storage` | None | Negligible | JSON schema validation on import, atomic write, rollback |
| 16 | **Local diagnostic tools** | **P1 (Done)** | High | `declarativeNetRequest` | None | Negligible | Displays real `getAvailableStaticRuleCount()`, dynamic rule counts (safe/unsafe/regex), ruleset status, SW/storage sizes |
| 17 | **Filter list management** | **P1 (Basic) / P2 (Full)** | High (declarative data only) | `storage` | Upstream feeds (HTTPS) | Low | P1 displays pinned metadata/checksums + toggle rulesets; P2 adds optional user-initiated HTTPS diff refresh |
| 18 | **Scam website warnings (extended)** | P2 | Medium | `declarativeNetRequest`, `webNavigation` | HaGeZi full `tif.mini` / PhishDestroy (MIT) | Low–Med | Large feeds exceed 30k DNR; requires exact local hash-table/Bloom + exact check labeled as *post-navigation warning* where not in DNR |
| 19 | **Malicious redirect protection** | P2 | Medium | `declarativeNetRequest` | Redirect unwrapping lists | Low | Unwrap known open-redirectors declaratively; heuristic bounce detection post-navigation |
| 20 | **Pop-up protection** | P2 | Medium | `scripting`, `tabs` | Popup filter rules | Low | Scoped user-gesture window.open guard without breaking SSO/payment popups |
| 21 | **YouTube ad protection** | P2 | Medium (cat-and-mouse) | `scripting` (`world: "MAIN"`) | AdGuard Scriptlets (GPL-3.0) | Low | Strictly scoped to `*://*.youtube.com/*`; **no** `<all_urls>` injection; bypasses YouTube Premium; no infinite `getStatsForNerds()` loops |
| 22 | **Twitch & other video site protection** | P2 | Low–Medium | `scripting` (`world: "MAIN"`) | AdGuard Scriptlets / community lists | Low–Med | High breakage/churn; opt-in per-site module |
| 23 | **Sponsor skipping** | P3 | High (opt-in API) | `scripting`, `host_permissions` (SponsorBlock API) | SponsorBlock API (optional) | Low | Strict opt-in only (calls external API using k-anonymity 4-char SHA-256 `videoId` prefix); zero default network traffic |
| 24 | **WebRTC privacy controls** | P2 | High | `privacy` | None | Negligible | Uses `chrome.privacy.network.webRTCIPHandlingPolicy`; inspects `levelOfControl` to avoid fighting VPN extensions |
| 25 | **Cookie banner filtering** | P2 | High | `declarativeNetRequest`, `scripting` | `I-Still-Dont-Care-About-Cookies` (GPL-3.0) | Low | Opt-in ruleset to avoid breaking consent-gated sites |
| 26 | **Custom element blocker** | P2 | High | `activeTab`, `scripting`, `storage` | None | Low | On-demand picker only (injected via `activeTab`, zero idle observer) |
| 27 | **Website permission monitoring** | P3 | Medium | `contentSettings` (optional) | None | Low | Read/audit camera, mic, notifications, geolocation permissions |
| 28 | **Optional Windows Defender integration** | P4 | Low (requires Native Messaging host) | `nativeMessaging` (optional) | External local native binary (`MpCmdRun.exe`) | Medium | Must be explicit user-installed companion; zero automatic binary execution; Chrome already invokes Defender AMSI/SmartScreen indirectly on OS write |
| 29 | **Reader mode** | P3 | High | `activeTab`, `scripting` | Readability-style local parser | Low | On-demand only |
| 30 | **Dark mode** | P3 | High | `activeTab`, `scripting`, `storage` | None | Low–Med | Opt-in per-site CSS transform |
| 31 | **Focus mode** | P3 | High | `declarativeNetRequest` / `scripting` | None | Negligible | Site/distraction timer using `chrome.alarms` |
| 32 | **Browsing data cleanup** | P3 | High | `browsingData` (optional) | None | Low | Explicit user-triggered only; never wipes silently |
| 33 | **Privacy dashboard** | P2 | Medium | `storage`, `declarativeNetRequest` | None | Low | Honest metrics only; no fake "98/100 security score" |
| 34 | **Advanced protection settings** | P2 | High | `declarativeNetRequest`, `scripting` | None | Low | Independent toggles for every advanced module |

---

## 3. Phase 1 Deliverables & Exit Criteria

1. Working MV3 extension in `dist/` (load-unpacked ready).
2. Deterministic filter compiler in `scripts/compile-rules.mjs` pulling from verified local snapshots in `data/upstream/`.
3. Static DNR rulesets respecting Chrome's 30k guaranteed budget + tracking-param ruleset + high-confidence threat redirect ruleset (`redirect.extensionPath`).
4. Precompiled host-indexed cosmetic CSS buckets (zero full-list reads per frame).
5. Minimal functional popup & full options/settings dashboard with allowlist, custom rules (with rollback), Download Guardian log, diagnostics, backup/restore, and explicit roadmap status.
6. Automated unit, compiler, validation, security-hygiene, and fixture tests (`npm run check`) passing.
7. Documentation: `plan.md`, `architecture.md`, `SECURITY.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `README.md`.
8. Stop at Phase 1 completion — **do not** start Phase 2 or publish.

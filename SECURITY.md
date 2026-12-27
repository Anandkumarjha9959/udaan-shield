# Security Policy & Threat Model (`SECURITY.md`)

## 1. Security Commitments

- **Local-First & Zero Telemetry:** UDAAN Shield does not transmit browsing URLs, hostnames, download filenames, extension lists, install IDs, heartbeats, or error logs to any remote server.
- **No Remote Executable Code:** All JavaScript executes solely from the packaged extension bundle. Content Security Policy enforces `script-src 'self'; object-src 'self'; base-uri 'self';`.
- **No Hardcoded Extension IDs:** Internal warning redirects use DNR `redirect.extensionPath` (`/pages/warning.html`), which Chrome resolves dynamically to the active extension origin.
- **Preserve Browser Security:** UDAAN Shield never disables, downgrades, or overrides Chrome Safe Browsing, HTTPS-First Mode, site isolation, or Enterprise policies.
- **Never Auto-Execute Downloads:** Download Guardian only inspects metadata (`url`, `filename`, `mime`, `danger`), optionally warns/pauses/cancels, and never opens or executes files.

## 2. Supply-Chain & Filter-Update Integrity

- Upstream filter lists are downloaded strictly over **HTTPS** at build time (`scripts/compile-rules.mjs` / `data/upstream/sources.json`).
- **Important limitation:** SHA-256 checksums recorded in `sources.json` verify *reproducibility and detect drift against a pinned manifest*; SHA-256 alone does **not** prove cryptographic origin authenticity unless paired with a trusted detached signature or verified upstream channel.
- Every compiled rule and user-supplied custom rule passes strict structural validation (`src/shared/validators.js`) before calling `chrome.declarativeNetRequest.updateDynamicRules`. Invalid rules are rejected with no state corruption.

## 3. Threat Intelligence & Probabilistic Limitations

- Phase 1 threat blocking (`rulesets/threats.json`) compiles **exact verified domain entries** from HaGeZi `fake.txt` and `tif.mini.txt` directly into Chrome DNR static rules (`redirect.extensionPath`). These are **pre-request blocks**.
- Bloom filters are **not** used in Phase 1; if added in Phase 2 for larger feeds, a Bloom filter match will never be treated as a definitive malware verdict.
- Post-navigation listeners (`webNavigation`) are **not** represented as pre-request blocks.
- Download Guardian performs **metadata heuristics only** (dangerous extensions, double-extensions, Unicode bidi spoofing `\u202E`, MIME mismatch, Chrome's `item.danger` enum). It is **not** a signature-based or behavioral antivirus engine.

## 4. Input Validation & Hardening

- **Message passing:** `service-worker.js` checks `sender.id === chrome.runtime.id`, validates message `type` against an explicit allowlist, validates payload field types/bounds, and rejects malformed messages.
- **Interstitial warning page (`pages/warning.html`):** Renders blocked hostnames strictly via `textContent` (never `innerHTML`) and validates "Proceed anyway" temporary allowlist requests to strict `http:` / `https:` hostnames only.
- **Settings import (`options.js`):** Strictly validates JSON schema, types, array sizes, domain patterns, and rule budgets before applying. Rejects oversized or malformed backups.
- **CSP & XSS:** No inline scripts, no `eval`, no `new Function`, no `innerHTML` with untrusted data anywhere in `src/`.
- **Test safety:** Automated test fixtures use strictly benign synthetic files/URLs (never live malware samples).

## 5. Known Out-of-Scope Threats

- Kernel/OS-level malware, compromised Chrome binaries, or malicious sibling extensions with broader privileges.
- Zero-day phishing domains not yet present in bundled static feeds (rely on Chrome Safe Browsing + optional P2 updates).
- Byte-level inspection of encrypted/archived downloads inside Chrome MV3.

## 6. Reporting Vulnerabilities

Because this project is in local development (not publicly deployed), record security findings directly in the repository issue tracker once published, or audit locally against `tests/security-hygiene.test.mjs`.

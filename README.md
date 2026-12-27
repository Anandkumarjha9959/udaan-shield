# UDAAN Shield 2.0.0

A free, lightweight, local-first Chrome Manifest V3 browser protection extension built by **Anand** (**UDAAN**).

- **Website:** [https://udaan.live](https://udaan.live)
- **Instagram:** [@anand.qk](https://www.instagram.com/anand.qk/)
- **License:** **GNU GPL-3.0-only** ([LICENSE](./LICENSE))
- **Privacy:** Zero telemetry · Zero cloud backend · Zero paid APIs · Zero mandatory accounts

## Highlights

- **Compact Frosted-Glass Popup (`336 px`):** Website toggle, cookie banner toggle, **Block Element** / **Restore**, verified page/total counts, **Adaptive Shield** toggle, and compact YouTube AdBlock controls.
- **Fast Ad & Tracker Blocking:** `18,260` compiled static DNR rules (`14,567 / 30,000` guaranteed enabled in Recommended, `0` regex rules), covering up to `405,736` domains across `Recommended`, `Stronger protection`, and `Maximum privacy` profiles.
- **Adaptive Shield (Local Incremental Learning):** Online L2-decayed weighted classifier learning strictly on-device from corroborated structural signals and user feedback — with shadow evaluation, TTL expiry, Undo, and full Reset.
- **Cyber Defence:** Download Guardian Pro (`allow`/`warn`/`interrupt` metadata heuristics), Scam & Phishing Shield, Redirect Shield (preserves OAuth/checkout), Fake Download Button detector, Link Inspector (right-click local safety check & link cleaner), Permission Guardian, WebRTC IP exposure control, Privacy Cleaner, and Emergency Protection Mode.
- **YouTube AdBlock & Live Stream Latency Controls:** Minimal **`UDAAN — YouTube AdBlock`** player popover, exact 2-column Live Stream Latency settings, optional **Ultra Live** preset, draggable translucent livestream overlay, and `+`/`-`/`*` speed shortcuts (`0.25×–16×`, standard & numpad) with centered speed indicator.

## Scripts

| Command | Action |
| :--- | :--- |
| `npm run check` | Build `dist/`, validate MV3 rules/permissions, and run all `44` automated tests |
| `node scripts/package-cws.mjs` | Build production CWS package (`build/cws-prod/`) and ZIP |
| `node scripts/assemble-final-upload.mjs` | Assemble and validate `FINAL_CHROME_STORE_UPLOAD/` |

## Third-Party Licenses & Attribution

All first-party extension code in `src/` is authored by **Anand** for **UDAAN**. Upstream open-source filter lists compiled at build time remain copyrighted by their respective authors under their own licenses (see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)):
EasyList & EasyPrivacy (GPL-3.0 elected), HaGeZi Blocklists (GPL-3.0), AdGuard TrackParam & Annoyances (GPL-3.0), uBlock Origin uAssets (GPL-3.0), ClearURLs Rules (LGPL-3.0), Fanboy Cookiemonster (CC BY 3.0), and PhishDestroy Destroylist (MIT).

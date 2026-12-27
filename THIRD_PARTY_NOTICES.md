# Third-Party Notices & Attributions

UDAAN Shield is licensed under the **GNU General Public License v3.0 only (GPL-3.0-only)**.
All runtime JavaScript in `src/` is clean-room authored with **zero runtime npm dependencies**.
No source code was copied from Stands AdBlocker or Adblock for Youtube.

The following upstream open-source filter lists and data catalogs are compiled at build time into Chrome Manifest V3 declarative rulesets. Checksums below detect drift against pinned snapshots; they are not cryptographic origin signatures.

---

## 1. EasyList
- **Authors:** The EasyList authors
- **Homepage:** https://easylist.to/
- **Source URL:** `https://easylist.to/easylist/easylist.txt`
- **Version / Last Modified:** `202612261712` (`26 Dec 2026 17:12 UTC`)
- **Size / Lines:** 2,241,873 bytes / 85,915 lines
- **SHA-256:** `9fa32e06c38766ef8c17d67e896119b811e05586c4ac2d75d052c7989050f5c7`
- **License:** Dual-licensed under GPL-3.0-or-later and CC BY-SA 3.0. **UDAAN Shield elects GPL-3.0-or-later.**

## 2. EasyPrivacy
- **Authors:** The EasyList authors
- **Homepage:** https://easylist.to/
- **Source URL:** `https://easylist.to/easylist/easyprivacy.txt`
- **Version / Last Modified:** `202612261712` (`26 Dec 2026 17:12 UTC`)
- **Size / Lines:** 1,535,755 bytes / 58,018 lines
- **SHA-256:** `2978a3cc541b0fb1a70219fdcf185f184e44699438a98333c9cee2999c81a9ad`
- **License:** Dual-licensed under GPL-3.0-or-later and CC BY-SA 3.0. **UDAAN Shield elects GPL-3.0-or-later.**

## 3. HaGeZi's DNS Blocklists — Threat Intelligence Feeds (Mini), Fake & Multi LIGHT
- **Author:** Gerd Zimmermann (HaGeZi) & contributors
- **Repository:** https://github.com/hagezi/dns-blocklists
- **Source URLs:**
  - `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/fake.txt` (199,821 bytes / 9,677 lines / SHA-256 `48c1a431543a980b4b05d7106e08286f0f0df6b89225588059d80a3ab7e74c95`)
  - `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/tif.mini.txt` (2,660,175 bytes / 124,612 lines / Version `2026.1226.1457.08` / SHA-256 `6bc1131e52e5cac7c23c85ab2e8834c88dbc274bf3ca66a072d6a41b767056be`)
  - `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/light.txt` (2,434,012 bytes / 104,015 lines / Version `2026.1226.1504.18` / SHA-256 `419740e355415e00916e97447c42528ab030f3e069114a593711ae4e60995fae`)
- **License:** GNU General Public License v3.0 (GPL-3.0) — verbatim license retained in `data/upstream/hagezi-LICENSE.txt`.

## 4. AdGuard URL Tracking Protection Filter (#17)
- **Author:** Adguard Software Ltd & contributors
- **Repository:** https://github.com/AdguardTeam/FiltersRegistry
- **Source URL:** `https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters/filter_17_TrackParam/filter.txt`
- **Size / Lines:** 191,956 bytes / 4,185 lines
- **SHA-256:** `7c4295a25640970b93c161d08b35d798d393a71a755ca45e69d3636da7707521`
- **License:** GNU General Public License v3.0 (GPL-3.0).

## 5. ClearURLs Rules (`data.min.json`)
- **Author:** Kevin Roebert & ClearURLs contributors
- **Repository:** https://github.com/ClearURLs/Rules
- **Source URL:** `https://raw.githubusercontent.com/ClearURLs/Rules/master/data.min.json`
- **Size / Lines:** 106,504 bytes / 3,189 lines
- **SHA-256:** `a5caba925ac314621c6f007bed3c9192bb20e225cec30571ab4a557e90683da1`
- **License:** GNU Lesser General Public License v3.0 (LGPL-3.0) — compatible with GPL-3.0-only per LGPL-3.0 §3.

## 6. Additional v1.2 Upstream Sources (Profiles & Optional Layers)
- **HaGeZi Multi PRO (`hagezi-pro.txt`):** `5,577,301` B / `241,384` lines / SHA-256 `1ff374761158988817fdc0fbc325541c69db622fa02114ce4ac544864639666f` — **GPL-3.0**
- **HaGeZi Pop-up Ads (`hagezi-popupads.txt`):** `1,562,354` B / `73,160` lines / SHA-256 `e7b95aba94d4f6ddd3ee048b8600765f272e6aa76c1947bc3079006bdcfe6ff8` — **GPL-3.0**
- **uBlock Origin uAssets Privacy (`uassets-privacy.txt`):** `186,736` B / `3,463` lines / SHA-256 `2122ca8973ea8fc53008ff0a2055a7fe01d477dedd328ea3fa7e73d15d03066c` — **GPL-3.0**
- **uBlock Origin uAssets Filters (`uassets-filters.txt`):** `454,877` B / `10,489` lines / SHA-256 `88d37b8e8872dca4a20166321935cbd287dced5f27b9294ce3ada6f6437eb91f` — **GPL-3.0**
- **AdGuard Annoyances Filter #14 (`adguard-annoyances.txt`):** `4,778,625` B / `72,788` lines / SHA-256 `054f041c825e3fd1e3f67142aace1206d4bdbbd958cbc6ef9cbc006b8e8edc49` — **GPL-3.0**
- **Fanboy's Cookiemonster (`fanboy-cookiemonster.txt`):** `914,823` B / `26,289` lines / SHA-256 `e1caced2a3eb0833ce1c5393ddc62cf7a92a966b88e37497826a177f8e57c2c2` — **CC BY 3.0** (attribution: Ryan Brown / Fanboy & EasyList contributors)
- **SponsorBlock API (strict opt-in only):** Optional k-anonymity lookup to `https://sponsor.ajay.app/` (only when user explicitly enables SponsorBlock in YouTube Studio; no source code copied).

---

## Evaluated & Excluded in Phase 1

- **URLhaus (`abuse.ch`, CC0 1.0):** Excluded from default keyless builds because abuse.ch deprecated legacy unauthenticated `/downloads/*` endpoints around October 22, 2026 (`HTTP 410 Gone`), requiring a registered Auth-Key (`https://auth.abuse.ch/`).
- **PhishDestroy `destroylist` (MIT License):** Verified live (`https://raw.githubusercontent.com/phishdestroy/destroylist/main/rootlist/formats/primary/domains.txt`, 5.12 MB) and license text archived (`data/upstream/phishdestroy-LICENSE.txt`, SHA-256 `362a139d27061c725cdaad49d3ba2e61501cdfb33bcdf640c153aa259c8716f4`); supported via the optional HTTPS declarative updater (`src/background/filter-updater.js`).

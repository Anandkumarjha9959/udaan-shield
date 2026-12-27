# Privacy Policy — UDAAN Shield

**Effective date:** December 27, 2026  
**Version covered:** 2.0.0 Release Candidate

## Summary

UDAAN Shield is a **local-first, zero-telemetry** browser protection extension. We do not operate a backend server, do not require accounts, do not sell data, and do not collect or transmit your browsing history.

## Data Processed Strictly On Your Device

All filtering, security checks, YouTube controls, download metadata inspection, and Adaptive Shield local learning run entirely inside your browser using `chrome.storage.local`:

- Your settings, protection profile, trusted websites (allowlist), and custom rules
- Aggregate local statistics and recent download/security warning logs (capped at 100 entries)
- Video resume timestamps (capped at 50 videos)
- Compact, non-sensitive Adaptive Shield structural feature weights and confirmed cosmetic rules (never page text, form values, credentials, cookies, or full URLs)

You can inspect, export (JSON), or delete all stored data at any time from **Settings** or **Protection → Reset learning**.

## Optional Network Requests (Explicit User Opt-In Only)

1. **SponsorBlock (disabled by default):** Only if you explicitly turn on SponsorBlock inside YouTube Studio, the extension sends a **4-character SHA-256 hash prefix** of the YouTube video ID (k-anonymity) to `https://sponsor.ajay.app/api/skipSegments/<prefix>`.
2. **Declarative Filter Updates (optional):** Fetches plain-text open-source blocklists over HTTPS (`uAssets Privacy`, `PhishDestroy Destroylist`). No cookies, browsing URLs, or identifiers are attached.

## What We Never Collect

- Browsing history or visited URLs
- Passwords, form inputs, cookies, or authentication tokens
- Page contents or screenshots
- Personal identifiers, IP addresses, or device telemetry
- Crash logs or usage analytics

## Contact & Source Code

UDAAN Shield is licensed under **GNU GPL-3.0-only**. Review the full source code and security model in `SECURITY.md` and `LICENSE`.

# Adaptive Shield Architecture Plan (`ADAPTIVE_SHIELD_PLAN.md`)

**Status:** Architectural draft only — **NOT active in UDAAN Shield 1.4.0**.  
**Interface stub:** [adaptive-shield-interface.js](file:///c:/Users/sohan%20kumar%20jha/Downloads/doooomsdayyy/udaan-shield/src/shared/adaptive-shield-interface.js)

## 1. Objective

Prepare a strictly local, deterministic, reversible, privacy-preserving adaptation layer for a future release (1.5+) that proposes constrained filtering refinements from observable ad/annoyance patterns — **without** cloud AI, external telemetry, sensitive data collection, or blind blocking.

## 2. Hard Privacy & Safety Invariants

- **Never collect:** Full URLs, query parameter values, credentials, form values, cookies, page text, screenshots, or browsing history.
- **Allowed observation fields (enforced by `validateObservationRecord`):**
  - `siteHost` (normalized hostname only)
  - `targetHost` (third-party request hostname only)
  - `resourceType` (DNR resource type enum)
  - `selectorShape` (bounded structural pattern <= 120 chars, no text content)
  - `patternKind` (`third_party_slot`, `empty_container`, `overlay_repeat`, `redirect_bounce`)
  - `timestamp` (rounded epoch)
- **No persistent background training loops** — evaluation runs strictly on user action or bounded idle batches.

## 3. Core Components (Planned Interfaces)

| Component | Purpose | Safety Guard |
| :--- | :--- | :--- |
| **Observation Ring Buffer** | Stores recent anonymized ad-pattern signals locally | Capped at `MAX_OBSERVATIONS = 500` |
| **Candidate Rule Generator** | Converts repeated patterns into constrained DNR/CSS proposals | Never emits regex rules, broad wildcards, or scriptlets |
| **Confidence Assessor** | Scores repeatability across independent visits (`>= 3` observations) | Requires `>= 0.75` threshold before proposing |
| **User Feedback Loop** | Explicit "Keep rule" / "Undo" / "Report false positive" controls | False-positive immediately disables and suppresses pattern |
| **Rule Expiration (TTL)** | Automatically expires unused adaptive rules (`DEFAULT_RULE_TTL_DAYS = 30`) | Prevents stale rule bloat |
| **Atomic Rollback** | Snapshots previous adaptive rule set prior to any change | Single-call DNR replacement (`updateDynamicRules`) |
| **Per-Site Learning Toggle** | Allows disabling adaptation globally or per website | Always bypassed on allowlisted sites & auth/payment pages |
| **Local Data Management** | One-click view, export (JSON), and wipe of learned observations | Stored strictly in `chrome.storage.local` |
| **Resource Caps** | Bounded storage & rule budget (`MAX_CANDIDATE_RULES = 200`) | Never consumes static pool or starves user custom rules |

## 4. Candidate Lifecycle

1. **Observe** non-sensitive pattern on non-allowlisted site (bounded ring buffer).
2. **Aggregate** locally until `>= 3` matching observations exist.
3. **Validate** proposed rule through `parseAndValidateCustomRules` / `isSafeCssSelector`.
4. **Propose** (opt-in review in Advanced Mode) or **auto-expire** if never confirmed.
5. **Apply atomically** into a dedicated dynamic ID sub-range with previous snapshot saved.
6. **Rollback / Suppress** instantly on user false-positive report or "Fix this website".

## 5. Non-Goals

- No external LLM/ML APIs or large local neural models.
- No cross-user federated uploads or telemetry.
- No automated blocking of authentication, banking, checkout, or accessibility controls.

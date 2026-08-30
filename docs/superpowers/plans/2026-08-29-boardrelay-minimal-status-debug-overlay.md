# BoardRelay Minimal Status / Debug Overlay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a small in-page BoardRelay overlay that reflects lifecycle, chess tracking, reconstruction, mode, and Stockfish status without becoming a new source of truth.

**Architecture:** Keep the existing pipeline authoritative. Introduce a small overlay view model plus a DOM controller, then feed it from `ChessComOnlineLifecycle` updates and mode/engine events. HUMAN_LIVE remains fail-closed and never shows move recommendations.

**Tech Stack:** TypeScript, existing BoardRelay content script runtime, Firefox MV3 packaging, node:test

## Global Constraints

- Do not redo the validated 2A, 2B, or 3 architectures.
- The overlay must not maintain its own chess state.
- HUMAN_LIVE must never show bestmove, PV, or engine evaluation used as a recommendation.
- Reuse `data-boardrelay-mode` and fail closed on invalid mode.
- No UI framework unless necessary.
- No new Firefox permissions.
- No CDN or remote UI dependency.
- Keep `npm test`, `npm run typecheck`, and `npm run build` green.

---

### Task 1: Overlay tests first

**Files:**
- Create: `tests/overlayController.test.ts`
- Modify: `tests/all.test.ts`
- Test: `tests/overlayController.test.ts`

**Interfaces:**
- Consumes: lifecycle-facing overlay view model snapshots
- Produces: overlay controller API for create/update/dispose

- [ ] Write failing tests for creation, compact visible fields, HUMAN_LIVE masking, and dispose.
- [ ] Run `npm test` and confirm the new overlay tests fail because the overlay files do not exist yet.
- [ ] Implement the minimal overlay surface after the red test is verified.
- [ ] Re-run the targeted overlay tests until they pass.

### Task 2: Lifecycle integration tests first

**Files:**
- Modify: `tests/ChessComOnlineLifecycle.test.ts`
- Test: `tests/ChessComOnlineLifecycle.test.ts`

**Interfaces:**
- Consumes: lifecycle snapshot, move history, reconstruction, mode, and engine events
- Produces: overlay update calls from authoritative runtime state only

- [ ] Add failing lifecycle tests for tracking, reconstruction-required, mode change, HUMAN_LIVE blocking, and engine status/result propagation.
- [ ] Run `npm test` and confirm those tests fail for missing overlay integration behavior.
- [ ] Implement only the wiring needed to make the tests pass.
- [ ] Re-run the lifecycle suite until green.

### Task 3: Firefox packaging verification

**Files:**
- Modify: `extension/firefox/manifest.json`
- Modify: `tests/firefoxPackage.test.ts`
- Modify: `scripts/verify-firefox-dist.mjs`

**Interfaces:**
- Consumes: built overlay modules
- Produces: manifest/resource coverage and dist verification for overlay assets

- [ ] Add failing packaging assertions for the new overlay modules.
- [ ] Run `npm test` and confirm the manifest/resource assertions fail before production edits.
- [ ] Update manifest and verifier minimally.
- [ ] Re-run full verification.

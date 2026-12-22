# KarmaSetu — Increment Report 07: Evidence Discrepancy Flag and Review History

**Date:** 2026-12-11 UTC  
**Current phase:** Phase III implementation; pre-feature-freeze  
**Requirements:** M6.3, M5.5; test scenario T18  
**Verdict:** **PASS WITH KNOWN BLOCKED DATABASE INTEGRATION TEST**

## 1. Work completed

- Added a discrepancy flag state to Evidence, with reason, flag actor/time and resolution actor/time/note.
- Added append-only `reviewHistory` entries for `flagged`, `validated` and `rejected` events.
- Added Officer/Admin-only scoped `POST /api/issues/evidence/:evidenceId/flag`; it accepts a bounded reason, only flags submitted evidence, rejects duplicate active flags, appends history, writes audit and notifies the submitter.
- Evidence validate/reject decisions now append review history and resolve a flag when one is active. The decision response returns the updated evidence document.
- Issue review UI now offers “Flag discrepancy”, shows active flag state and reviewer history. Task EvidenceViewer also exposes active flags and review history.
- Added a MongoDB integration test for Worker denial, Admin flag, audit creation and duplicate-flag conflict.
- Updated API reference and RTM; recorded the repository audit and implementation priority plan in report 06.

## 2. Technical decisions

- A flag does not decide or change evidence status; the Officer/Admin must later validate or reject under existing workflow rules.
- Flagging is permitted only for `submitted` evidence within the actor's task scope. A review decision preserves the flag history but marks the active flag resolved.
- The new API reuses existing evidence task scope, route authentication and role gates. Original evidence capture fields are not changed.
- No new dependency or separate state machine was introduced.

## 3. Files changed

- `server/models/Evidence.js`
- `server/controllers/issue.controller.js`
- `server/controllers/evidence.controller.js`
- `server/routes/issue.routes.js`
- `server/test/integration/auth-scope-issue.test.js`
- `client/src/modules/issues/pages/IssueCenter.jsx`
- `client/src/modules/tasks/components/EvidenceViewer.jsx`
- `docs/api-reference.md`
- `docs/reports/requirements-traceability-matrix.md`
- `docs/reports/06-phase-iii-repository-audit-and-plan.md`

## 4. Targeted development checks

| ID | Expected | Actual | Result | Evidence |
|---|---|---|---|---|
| INC07-01 | Changed backend and integration files parse | `node --check` on changed JS files succeeded | PASS | command output |
| INC07-02 | Issue and Evidence UI compile | Vite production build transformed 139 modules | PASS | `npm --prefix client run build` |
| INC07-03 | Server/client dependency audits remain clean | Both audits returned 0 vulnerabilities | PASS | command output |
| INC07-04 | Patch contains no whitespace errors | `git diff --check` passes | PASS | command output |
| INC07-05 | Authorized flag, duplicate prevention, audit persistence and unauthorized role | Integration assertion added, but MongoDB is unavailable locally; current-branch CI has not run | BLOCKED / PENDING CI | T18 in RTM |

These are targeted development checks, not the comprehensive Phase III test campaign. No complete lifecycle test was started.

## 5. Defects and risks

- **Medium, unresolved:** flag endpoint and evidence history persistence have not yet run against MongoDB on this branch.
- **Medium, unresolved:** flag write, audit append and notification creation are separate operations; a transactional outbox is still an architectural release concern.
- The earlier audit found stale CI evidence in RTM; the latest successful prior run is recorded, while this new test awaits its own run.

## 6. Remaining work and next steps

1. Run the current branch CI MongoDB integration test and inspect the result. Fix any failures and rerun.
2. Add integration assertions that subsequent validate/reject resolves an active discrepancy flag while retaining history.
3. Continue Phase III gaps in priority order from `docs/reports/06-phase-iii-repository-audit-and-plan.md`: bounded permission-matrix design, complete configured task lifecycle, authority mapping/verification queue, notification/report/offline coverage.
4. Only after the implementation gate is met, perform comprehensive API lifecycle, browser/offline, security, performance and regression testing.

## 7. Engineering verdict

**PASS WITH KNOWN BLOCKED DATABASE INTEGRATION TEST.** The discrepancy flag/history workflow is implemented and connected to the review UI. Its database behavior is not yet independently tested on this branch, and the project is not at feature freeze or final acceptance.

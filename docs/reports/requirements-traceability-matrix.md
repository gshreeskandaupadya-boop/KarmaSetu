# KarmaSetu — Master Requirements Traceability Register

**Source of truth:** Master Software Engineering Prompt (user-provided) §§3–16; audited repository docs where available. The requested source DOCX/PDF/PPTX files were not present in the checkout.
**Last updated:** 2026-12-11 UTC · **Status vocabulary:** NOT STARTED / IN PROGRESS / IMPLEMENTED / TESTED / VERIFIED / BLOCKED.
**Important:** `VERIFIED` means independent end-to-end evidence. No requirements are marked VERIFIED. Pure unit tests/builds do not verify MongoDB-backed features.

## Module requirements

| ID | Requirement | Owner / deps | Implementation status | Test status / evidence |
|---|---|---|---|---|
| M1.1 | JWT login, bcrypt, token expiry, uniform auth errors | A; none | IMPLEMENTED | Unit only; DB auth blocked |
| M1.2 | Live profile/session revalidation, logout/revocation | A; M1.1 | IMPLEMENTED | `Session` model; DB integration BLOCKED |
| M1.3 | Admin user create/edit, activation/deactivation, role/scheme/jurisdiction assignment | A; M2 | INTEGRATED (Admin edits account name/email/role/schemes/jurisdiction through validated API/UI; access changes revoke sessions; no email-ownership verification provider) | Positive/negative user-edit DB assertions added for scope denial, last-Admin demotion and persisted update; current MongoDB CI pending |
| M1.4 | User password change, admin reset, session invalidation | A; M1.1 | IMPLEMENTED (self-service password-change form now integrated at `/account/security`; email self-reset remains unconfigured) | MongoDB integration assertion added for change/current-password validation, old-session revocation, and new-password login; local DB unavailable, current-branch CI pending |
| M1.5 | Failed login throttling | A; M1.1 | INTEGRATED (MongoDB fixed-window buckets, unique index/TTL, HMAC-keyed IP identity; fail closed on shared-store failure) | HMAC-window unit test passes; DB test for eight failures/429 and hashed key added, awaiting MongoDB CI; multi-instance behavior not yet load-tested |
| M2.1 | Controlled role set includes Admin/Officer/Supervisor/Worker | A; M1 | IMPLEMENTED | Unit checks Worker scope; end-to-end BLOCKED |
| M2.2 | Scheme/district/block/GP query scope | A; M1 | IMPLEMENTED | Pure scope tests pass; full endpoint matrix BLOCKED |
| M2.3 | Supervisor/Worker own-assignment restrictions and IDOR prevention | A+B; M2.2 | IMPLEMENTED | Pure unit tests pass; Mongo/API tests BLOCKED |
| M2.4 | Admin assignment controls and permission checks | A; M1/M2 | IN PROGRESS (user Admin UI/API done; no full permission-matrix UI) | DB tests BLOCKED |
| M3.1 | Independent workflow per scheme; create/version/activate/deactivate/history | A; M2 | IMPLEMENTED (API and JSON editor; complex UI is JSON configuration) | Workflow definition tests pass; persistence test BLOCKED |
| M3.2 | Stages, role permissions, evidence/SLA/escalation and issue transitions | A/C; M3.1 | IMPLEMENTED in model/seed data; configurability is exposed via JSON editor | Static validation tests pass; scheme-owner policy approval not obtained |
| M3.3 | Workflow execution engine and illegal transition prevention | A/B/C; M3.2 | IN PROGRESS (task start/evidence validation plus role/scope-checked validated-task stage advance; seeded schemes now include configured closure/final stages; full lifecycle remains incomplete) | Workflow unit tests PASS; final-transition MongoDB API persistence test added but locally skipped without `KARMASETU_TEST_MONGO_URI`; browser/full lifecycle tests outstanding |
| M3.4 | Existing task/issue version pin retained after config changes | A; M3.1 | IMPLEMENTED | DB version-change test BLOCKED |
| M4.1 | Create, edit, assign, reassign tasks with audit | B; M2/M3 | IMPLEMENTED (scoped edit and pre-start reassignment API/UI; assignment history, audit events and notifications) | Syntax/build only for new flow; MongoDB/API authorization and race tests BLOCKED |
| M4.2 | Deadline, priority, scheme, site/geolocation, simulated external references | B; M4.1 | IMPLEMENTED | No live DB verification |
| M4.3 | Task search/filter/sort/pagination | B; M4.1 | IMPLEMENTED (bounded server query, UI pagination) | Unit/browser integration not run |
| M4.4 | Task details/history/comments/clarifications and notifications | B; M4.1/M14 | IN PROGRESS (history/comments; notification on comment) | Build/syntax; API tests BLOCKED |
| M4.5 | Duplicate submission prevention | B; M5 | IMPLEMENTED (server 409 + queue reconcile) | DB concurrency test BLOCKED |
| M5.1 | JPG/PNG, ≤5 MiB, server signature validation | B; M4 | IMPLEMENTED (header bytes checked; not full image decode) | Signature unit test PASS; multipart/API test BLOCKED |
| M5.2 | Browser GPS and manual fallback disclosed | B; M5.1 | IMPLEMENTED; corrective evidence currently manual coordinate form | Browser permission/E2E BLOCKED |
| M5.3 | Device capture and server receipt timestamps | B; M5.1 | IMPLEMENTED | DB evidence persistence BLOCKED |
| M5.4 | Authenticated evidence preview/download by task scope | B; M2/M5.1 | IMPLEMENTED; public static file mount removed | Authenticated file endpoint tests BLOCKED |
| M5.5 | Original evidence preservation, validation metadata, corrective evidence/history | B/C; M5/M6/M8 | IN PROGRESS (original capture fields preserved; verification metadata mutable/audited; no append-only correction history for every field) | DB tests BLOCKED |
| M6.1 | Officer evidence validate/reject with reason | C; M3/M5 | IMPLEMENTED server endpoints and issue console | DB/API tests BLOCKED |
| M6.2 | Rejected evidence creates typed issue and reference | C; M6.1 | IMPLEMENTED | DB lifecycle test BLOCKED |
| M6.3 | Validation comments/discrepancy flag/complete decision history | C; M6.1 | IMPLEMENTED (Officer/Admin discrepancy flag; append-only review history for flag/validate/reject; issue console and task evidence viewer show flag/history) | Role-denial, flag, duplicate-conflict and audit assertions passed in MongoDB CI run 48741970551; flag resolution and wider task-scope tests outstanding |
| M7.1 | Issue/grievance intake, reference number and category/severity | C; M2 | IMPLEMENTED | DB/API test BLOCKED |
| M7.2 | Escalation routing and workflow matrix/history | C; M3/M7.1 | IN PROGRESS (configured transition/routing role and per-issue assignment to an active scoped Officer/Admin with audit/history/notifications; global configurable role-to-user authority mapping remains absent) | Issue assignment DB test added for candidate scope, persistence and audit; pending MongoDB CI |
| M7.3 | SLA due calculation, overdue processing, notifications | C; M7.2/M14 | IN PROGRESS (rule-derived SLA; periodic monitor guarded by a database lease in `SlaMonitorLease`, so only one instance scans at a time) | Lease and scheduler DB tests BLOCKED (no MongoDB in the workspace); multi-instance behaviour not load-tested |
| M8.1 | Corrective action assignment, deadline, progress | C; M7 | IMPLEMENTED API/UI | DB lifecycle tests BLOCKED |
| M8.2 | Corrective evidence, rework, action history | C; M5/M8.1/M9 | IMPLEMENTED basic workflow; actions retain history; corrective evidence is linked | DB/file tests BLOCKED |
| M9.1 | Verification queue, approve/reject/rework | C; M8 | IN PROGRESS (selected issue/action UI; no dedicated queue pagination) | API/UI tests BLOCKED |
| M9.2 | Closure only after successful authorized verification | C; M9.1 | IN PROGRESS (issue closes only after scoped Officer/Admin verification; linked task now records final closed status/stage/history and audit on successful verification) | Task-transition persistence test added but MongoDB execution unavailable locally; corrective-action DB workflow and unauthorized/negative tests remain outstanding |
| M10.1 | Store NMMS/e-Shram/MIS refs and search/display | B; M4 | IN PROGRESS (store/display; task-list text search now also matches an exact NMMS, e-Shram or MIS reference through the server API; mock mode has no reference data) | Unit tests for the search rules PASS (`server/test/unit/task-search.test.js`); DB query test BLOCKED |
| M10.2 | Clearly label references/simulated external services | B; M10.1 | IMPLEMENTED (no external API calls) | Static review |
| M11.1 | Sequential append SHA-256 audit chain | D; all writes | IMPLEMENTED (process-local FIFO) | Hash units PASS; concurrent Mongo writes BLOCKED |
| M11.2 | Sequence/link/payload integrity verification | D; M11.1 | IMPLEMENTED | Hash behavior tests PASS; tamper DB test BLOCKED |
| M11.3 | Filters/details/export/immutability controls | D; M11.1 | IN PROGRESS (Admin filter/detail and report export; DB hooks deny update/delete; no external head anchoring) | No DB export test |
| M12.1 | Role dashboard with actual scoped aggregates | D; M4–M9 | IN PROGRESS (real task/issue aggregates; per-role detail coverage incomplete) | DB aggregate test BLOCKED |
| M13.1 | Scheme/jurisdiction/task/issue/audit reports | D; M12 | IN PROGRESS (task/issue/audit exports; grievance and closure exports added via API and Reports page; SLA/escalation formats unchanged) | Rule and column unit tests PASS (`server/test/unit/report-types.test.js`); DB export authorization BLOCKED |
| M13.2 | Date filters + CSV/PDF correctness | D; M13.1 | IMPLEMENTED basic CSV/PDF and formula neutralization | CSV/PDF unit checks PASS; real client output/load tests BLOCKED |
| M14.1 | In-app notification inbox/unread/read/history | D; M4–M9 | IMPLEMENTED API + UI | DB persistence/dedup tests BLOCKED |
| M14.2 | Assignment/evidence/validation/escalation/SLA/action/verification/closure events | D/C; M14.1 | IN PROGRESS (some event categories wired; complete coverage/transactional outbox absent) | DB end-to-end BLOCKED |
| M14.3 | Optional email notifications | D; provider config | NOT STARTED (no provider configured; no email claims) | BLOCKED on provider |
| M15.1 | Worker-only assigned-task portal/history/deadline | B; M1/M2/M4 | IN PROGRESS (task portal/detail/start/capture; status/history available; UI polish remains) | Build only; browser/DB tests BLOCKED |
| M15.2 | Worker issue reporting and notifications | B/C/D; M7/M14 | IMPLEMENTED (assigned-task detail issue form uses scoped API and configured notification routing) | Syntax/build only; API/browser and notification persistence tests BLOCKED |
| M16.1 | Offline task cache and IndexedDB evidence queue | B; M15 | IMPLEMENTED basic client path | No browser IndexedDB/E2E test |
| M16.2 | Auto sync/retry/duplicate reconciliation/conflict/status | B; M16.1 | IN PROGRESS (reconnect sync/reconcile/retry; upload progress/conflict resolution UI incomplete) | Browser network-loss tests BLOCKED |
| M17.1 | Admin user/workflow configuration | A; M1/M3 | IMPLEMENTED basic User/Workflow admin views | DB test BLOCKED |
| M17.2 | Admin scheme/SLA/escalation/system settings UI | A/C; M3/M7 | PARTIAL (fixed supported scheme catalogue and workflow JSON editor cover scheme/SLA/escalation controls; standalone general system settings are OUT OF SCOPE for Stage 1 by explicit product-owner decision; arbitrary scheme creation remains absent) | Scheme API/UI and safeguard integration assertions passed in GitHub Actions run 48739902648; owner-approved Stage 1 scope exclusion recorded in report 21; no general settings are claimed implemented |

## Test scenario register (§13)

| Test ID | Scenario | Status | Evidence / blocker |
|---|---|---|---|
| T01 | Invalid login / account enumeration | IN PROGRESS | Generic unknown-email/wrong-password 401 passed in prior MongoDB CI; new shared Mongo login-throttle test for eight failures/429 added but current branch CI pending |
| T02 | Expired/tampered/wrong-audience/revoked JWT | IN PROGRESS | Code checks/session; no integration test |
| T03 | Unauthorized role | IN PROGRESS | Prior CI covers authentication/scheme role denial; new profile-field allowlist, Admin-only user edit, and last-active-Admin guard assertions added; current MongoDB CI pending, full endpoint matrix incomplete |
| T04 | Cross-jurisdiction and cross-scheme IDOR | IN PROGRESS | Worker task-list/foreign-task detail API assertions passed in CI run 48739403599; cross-scheme and broader endpoint matrix remain outstanding |
| T05 | Missing task fields / invalid coordinates | IN PROGRESS | Controller validation; integration tests blocked |
| T06 | Invalid image / spoofed MIME / >5 MiB | IN PROGRESS | Magic-byte test passes; multipart/size integration blocked |
| T07 | Duplicate evidence / before task start | IN PROGRESS | Guards exist; DB tests blocked |
| T08 | Invalid workflow transition / version change | IN PROGRESS | Integration assertion added: invalid edge rejected and configured final edge persists closed status/stage/history; MongoDB run blocked locally; stale-version DB case outstanding |
| T09 | Issue creation / unauthorized escalation | IN PROGRESS | Worker own/foreign task creation checks passed in prior CI; current branch adds issue reviewer assignment role/scheme/jurisdiction checks with audit assertions, pending MongoDB run; escalation matrix tests remain outstanding |
| T10 | SLA overdue detection and notification deduplication | BLOCKED | Monitor code exists; scheduler/DB tests unavailable |
| T11 | Corrective rejection / failed verification / unauthorized close | IN PROGRESS | Corrective-action verified path now closes linked task with final stage/status history and audit; corrective-action lifecycle, failure, wrong-role/scope DB assertions not yet run |
| T12 | Audit record tampering / concurrent writes | BLOCKED | Hash unit tests pass; Mongo concurrency/tamper run unavailable |
| T13 | Offline sync / duplicate retry / conflict | BLOCKED | Client implementation exists; browser E2E unavailable |
| T14 | Pagination/filtering and report authorization | IN PROGRESS | Issue search/pagination/scoped exclusion integration assertion added; MongoDB run pending; report authorization DB coverage remains outstanding |
| T15 | CSV/PDF correctness | IN PROGRESS | 4 pure report/upload tests pass; real viewer tests absent |
| T16 | DB failure and frontend API failure | BLOCKED | No API integration harness/browser test |
| T17 | Full Officer→Worker→evidence→issue→corrective action→verification→closure | BLOCKED | No complete lifecycle test executed |
| T18 | Evidence discrepancy flag, reviewer scope and duplicate flag handling | IN PROGRESS | Role denial, Admin flag, duplicate 409 and audit persistence assertions passed in MongoDB CI run 48741970551; same-scope Officer decision/flag-resolution behavior and broader jurisdiction negatives remain outstanding |

## Executed quality gates

| Gate | Result |
|---|---|
| `npm --prefix server run check` | PASS (all server JavaScript syntax) |
| `npm --prefix server test` | PR #7 GitHub Actions run 48741970551 passed with 12 unit + 8 MongoDB integration cases against MongoDB 7. This branch adds a password-change case and a final-task-transition case (10 total DB cases). Local run: all 12 unit tests pass; all 10 DB integration cases skip without `KARMASETU_TEST_MONGO_URI`; current-branch CI pending. |
| `npm --prefix client run build` | PASS (Vite production build) |
| `git diff --check` | PASS |
| `npm --prefix server audit` + `npm --prefix client audit` | PASS (0 advisories) |
| Clean `npm ci` root/server/client | PASS |
| Express app/routes load | PASS (auto-discovery; does not require MongoDB) |
| MongoDB-backed API/integration/E2E suite | BLOCKED (no MongoDB binary/service reachable in sandbox) |
| Automated browser E2E | NOT STARTED (no test harness configured) |
| Email/external government API/deployment | NOT IMPLEMENTED / BLOCKED by absent provider and no API authorization |

## Ownership and dependencies

| Owner | Responsibility in current repo | Dependencies |
|---|---|---|
| A | Architecture, schemas, auth/RBAC/scope, workflow versions, Admin user view, shared client shell | MongoDB; shared API/model contracts |
| B | Tasks, evidence, comments, Worker portal, offline queue | Auth/scope/workflow contract; evidence storage |
| C | Evidence review, issues/grievances, escalation/SLA, corrective action, verification | Workflow rules; task/evidence schemas; notifications |
| D | Audit chain, dashboard, reports, notifications, seed, docs/tests | Shared event/API contracts; MongoDB |

## Ambiguities / decisions needing owner confirmation

1. Operational stage/role/SLA policy values differ by seed scheme and are demo defaults only; no government policy source was present in checkout. Obtain owner/domain approval before treating them as policy.
2. Grievance reference format is an internal KarmaSetu identifier, not a government-issued registration number.
3. Browser location is device-reported; manually entered/worksite coordinates are not independently GPS verified.
4. Local storage, single-process audit serialization, and process-local SLA scheduler are development configurations, not production guarantees.
5. User-requested PDF and admin settings scope exceeds the current simple PDF renderer and configuration UI; report these as partial until reviewed.

## Current active Stage 1 continuation (2026-12-11 UTC)

Current branch `arena/da849dfd-y-is-this-project`, baseline `22609275ec46497f62e5539c773a466daacf67b8`; changes and required final report 24 are under active review. Exact-head CI has not run yet. New source hardening and DB-backed regression definitions cover Worker/Supervisor assignment+scheme+jurisdiction task scope, evidence-requirement scheme authorization, non-Admin scheme-grant redaction, cross-scope issue/action and notification recipient ownership; all DB-backed tests are locally skipped without MongoDB. Route inventory remains 56 protected HTTP method/path entries × four roles (224 cells), with explicit route gate/permission denial matrix defined but not current-SHA-executed. E2E script defines Admin role/jurisdiction lifecycle and malformed/expired cookie checks; only syntax was locally verified. See reports 22 and 23 for complete inventory/coverage limits, security audit and deployment checklist for controls.

| Traceability theme | Current continuation status |
|---|---|
| Authentication/session and four roles | Existing implementation retained; malformed/expired session browser cases defined; current SHA execution pending. |
| Backend authorization and scope | Code hardened and regressions added; route/object-level matrix remains PARTIAL until MongoDB CI executes and remaining object cases close. |
| Admin user lifecycle / role scope | Browser create/edit and API persistence journey added; not executed. |
| Deployment security | App review/checklist updated; production runtime **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. |
| S1-21 / ADMIN-09 general settings | **OUT OF SCOPE BY EXPLICIT OWNER DECISION**; historical ID retained; no generic feature implemented. |

Local results: 26 pass / 0 fail / 37 skipped in server suite; client build and dependency audits pass; browser execution blocked locally. Overall Stage 1 remains **NOT ACCEPTED**. No Stage 2.

### PR #18 CI correction status

Exact-head PR run [49298935974](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49298935974) on `4a2fa06e40316b18fbacd98ea0f4e3e0b1ee0775` failed one database test due to incorrect test expectation: non-Admin user list intentionally does not return email. Test now locates by name and asserts no email; client build/browser/audits were not reached in that run. Follow-up exact-head CI pending. Stage 1 remains NOT ACCEPTED.


Second CI attempt [49299306652](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49299306652), SHA `6bec0c4fef66f047e1a04603055fc858b3b7a98a`, found populated workflow scheme-reference shape mismatch in regression assertion; corrected. Server tests stopped the job before browser/build/audits; exact-head rerun remains mandatory.


### Exact-head CI evidence update

Run [49300087233](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49300087233) passed all configured steps on `40c20bf505951e97e4a0ee55c7465fdf434a6949`, including MongoDB tests, client build, Chromium E2E and dependency audits. Artifact downloads returned EOF, so exact test counts and browser logs are unavailable. This verifies only the defined tests/journeys; broad object-scope evidence remains partial and production runtime **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. Overall Stage 1 remains NOT ACCEPTED.


Latest PR #18 exact-head run [49300770574](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49300770574) passed all configured CI steps on `e2f6cadfb13f7c0c201eb009c373623283cd538f`; artifacts unavailable, exact counts unknown. Remaining status: controller/object-scope breadth PARTIAL; deployment runtime BLOCKED; S1-21 settings OUT OF SCOPE BY OWNER DECISION; Stage 1 NOT ACCEPTED.


Final exact-head run [49301231427](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49301231427) passed all configured CI steps on SHA `681fa81995b84fadb3e180eb0661362f13ca8664`. Exact artifacts unavailable; status remains partial object-scope coverage, blocked production deployment, NOT ACCEPTED.

## Active branch object-level closure update — 2026-12-11 UTC

Authoritative active branch: `arena/62214b2b-y-is-this-project`, base `49518309eda3120df17ab150b687ac960b00b3ca`. Closure source inventory, scenario ledger, limitations, and recommendation: `docs/reports/25-stage-1-object-authorization-closure.md`.

| Requirement | Closure disposition |
|---|---|
| Current route/controller authorization review | Re-read all 12 route modules, 13 controllers, relevant middleware/services and 14 models. Current inventory is 57 method/path entries (26 GET, 18 POST, 12 PATCH, 1 PUT, no DELETE); 56 protected entries × four roles = 224 cells. |
| Four-role route + resource permission enforcement | Existing integration route inventory tests every protected endpoint anonymously, role gates, and persisted permission denial; current dynamic counts 74 route-gate-denied cells and 150 route-eligible permission checks. |
| Direct object scope | Existing and added DB API tests cover task assignment/scheme/jurisdiction, issue/evidence parents, users/schemes, recipient-owned notifications, reports and Admin-global controls. Gaps remain for valid task edit/reassignment, positive file streaming/multipart corrective evidence, evidence decision, full corrective-action verify/rework, and workflow version mutation. |
| Current-source defect fix status | No additional controller-level defect confirmed during this source pass; no change to authorization policy was claimed. New tests are regression/coverage additions. |
| Verification on test commit | CI run [49332051509](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49332051509) passed all configured MongoDB server tests, syntax, build, Chromium E2E, and audits on test commit `b9cc748e17daae1cac68f8e17cd53cd6f94f8131`. Artifacts/logs returned EOF; exact CI test counts unavailable. Local suite: 26 pass / 0 fail / 41 skipped; local skips include DB-gated cases. |
| Standalone settings | S1-21 / ADMIN-09 general settings remain excluded by explicit owner decision; no generic settings feature added. |
| Production runtime | TLS/HSTS/CSP/cookie-ingress/origin/proxy/secrets/database controls are **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. |
| Stage 1 recommendation | **NOT ACCEPTED** until listed applicable object-level direct API scenarios are closed and required application-level verification passes. No Stage 2. |

Documentation-only closure commit `518fc08af6f42e88e9aae78ae4e2a6460ffec252` passed all configured exact-head CI steps in run [49332911425](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49332911425); the run confirms the report-only follow-up SHA, while detailed TAP/browser counts remain unavailable.

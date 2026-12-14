# Stage 1 object-level authorization closure review

**Review status: NOT ACCEPTED — application-level object-scope coverage is still incomplete.** This review is against the active branch `arena/62214b2b-y-is-this-project`, branched from `49518309eda3120df17ab150b687ac960b00b3ca`. The authorization regression-test commit is `b9cc748e17daae1cac68f8e17cd53cd6f94f8131`. No Stage 2 work was started. No generic settings feature was added; standalone S1-21 / ADMIN-09 general settings remain out of Stage 1 by explicit product-owner decision.

## Executive finding

I re-inspected the current checked-out route modules, controllers, authorization middleware, query/update paths, models, and existing tests rather than treating the prior reports as proof. The current source has central authentication and persisted role/resource gates, plus task/scheme/jurisdiction/parent/assignee/recipient checks on the reviewed object-level paths. Body allowlists or server-derived ownership/scope prevent request payloads from choosing protected ownership fields in the reviewed create/update operations. No additional object-authorization defect was confirmed in this review, so no controller behavior was changed. This is not a claim that source inspection proves every authorization path safe.

Added MongoDB integration regressions exercise four-role task detail/list scope, task creation with forged scope/lifecycle fields and foreign scheme/assignee attempts, assigned-task evidence submission and forged ownership fields, foreign-recipient `read-all`, worker-scoped PDF export, and Admin-only audit reads/exports. The configured exact-head CI run on the test commit passed. However, some applicable direct API success/negative scenarios remain unexecuted (listed below); the acceptance condition therefore is not met.

## Source inventory and endpoint totals

Inspected all 12 route modules and all 13 controller modules, along with authentication, role, permission-matrix, scope, CSRF, and upload middleware; report/scope/notification services; the 14 models; and the related server tests.

Controllers reviewed: `audit`, `auth`, `correctiveEvidence`, `dashboard`, `evidence`, `issue`, `notification`, `permissionMatrix`, `report`, `scheme`, `task`, `user`, and `workflow`.

Resource models reviewed in this closure context: `User`, `Session`, `LoginAttemptBucket`, `PermissionMatrix`, `Scheme`, `WorkflowDefinition`, `Task`, `TaskComment`, `Evidence`, `Issue`, `CorrectiveAction`, `Notification`, `AuditLog`, and `SlaMonitorLease`.

Dynamic inventory of the current Express routers:

| Method | Route count | Authorization implications |
|---|---:|---|
| GET | 26 | Read routes; parent/object scope varies by controller. |
| POST | 18 | Create/actions; includes one intentionally public login route. |
| PATCH | 12 | Scoped updates/actions or Admin configuration. |
| PUT | 1 | Global permission-matrix update; Admin-only. |
| DELETE | 0 | No mounted API DELETE operation exists; direct DELETE authorization is not applicable in this source revision. |
| **Total** | **57** | **56 protected routes and public `POST /api/auth/login`.** |

The four-role route matrix has 56 × 4 = **224** protected endpoint/role cells. Current route metadata yields 74 explicit route-role denials and 150 cells that are route-eligible but remain subject to permission-matrix and controller-level authorization. The MongoDB integration test dynamically exercises anonymous denial for each protected route, explicit route-role denials, and persisted permission denials. The current inventory assertion fails if the protected-route count changes.

## Authorization model and role/object matrix

| Role | Effective object access reviewed |
|---|---|
| Admin | Global task/scheme/user/workflow/audit/permission access, subject to route and persisted permission controls; admin-only handlers remain gated. |
| Officer | Tasks, issues, evidence, reports, workflows, schemes, and users constrained by assigned scheme and configured jurisdiction; reviewer/assignment actions additionally require the appropriate role and eligible scoped recipients. |
| Supervisor | Assigned tasks only, intersected with granted scheme and jurisdiction; submission/actions also bind to the authenticated assignee where required. Other read access is limited by each route and resource contract. |
| Worker | Assigned tasks only, intersected with granted scheme and jurisdiction; evidence and issue creation/submission bind to own assignment and parent task; user/account self-service binds to self. |

Cross-cutting rules verified in source include: request filters are additive to server-built scope; parent IDs are resolved before returning or mutating child records; evidence/issue/corrective-action lookups resolve to their parent task; notification mutations include the authenticated recipient; self-profile/password operations bind to the live user; and server-owned scheme, jurisdiction, workflow, assignment, status, and audit identity are not accepted as arbitrary update authority. Admin-global endpoints are not treated as record-scoped for non-Admin users; route gates are the expected control for those operations.

## Resource/controller inventory and scenario status

| Resource/controller | Mounted operations | Scope and body controls inspected | Direct API coverage / remaining scenario note |
|---|---|---|---|
| Auth (`auth.controller`) | `GET /me`; `POST /login`, `/logout`, `/change-password` | Live user/session; logout revokes only presented session; password change requires current password and revokes sessions. | Login/profile/logout/password lifecycle and session scope are exercised in existing integration tests. Login has no object ID; `DELETE` is inapplicable. |
| Tasks (`task.controller`) | list/detail, create, edit, comment, status, advance, form options | `taskScopeFilter` for lists; `canAccessTask` for ID operations; create validates scheme and assignee scope; edit has field allowlist and scoped reassignment; status follows pinned workflow. | Existing tests plus new four-role detail/list and forged create-scope test; foreign task, status/comment, protected fields and final transition. Valid edit/reassignment and every workflow branch are not yet all directly exercised. |
| Evidence (`evidence.controller`, `correctiveEvidence.controller`) | submit; list by task; requirements by scheme; private file; corrective upload | Parent task + assignment checks; scheme grant for requirements; private file scope; action/issue/task linkage; client cannot choose submitter/status. | Existing foreign ID/file/list and requirements negatives; new assigned JSON submission positive and foreign-parent negative. Physical multipart success, authorized file streaming and corrective multipart success need focused direct tests. |
| Issues/actions (`issue.controller`) | list/detail/summary; create; evidence decision/flag; assignees/assign; escalation; corrective action create/submit/verify/upload | Issue parent task is checked; reviewer and assignee roles checked; candidate recipients must be active and match scope; corrective evidence must match action issue/task. | Existing cross-scope negatives, own issue creation, scoped search, reviewer/assignee checks, flag and assignment positives. A complete valid decision/escalation/corrective-action/upload/rework/close lifecycle is not yet a direct API test. |
| Users (`user.controller`) | list/detail/create/self profile/Admin edit/status/password | Non-Admin list/detail intersect scheme and jurisdiction; Admin-only writes; self-only profile; allowlisted fields; session revocation on access change. | Existing list/detail scope, self profile, Admin create/edit/status/password and role denial tests. |
| Schemes (`scheme.controller`) | list, Admin catalogue, Admin patch | Non-Admin scheme grants; Admin-only catalog/mutation; code immutable; deactivation blocked with open work. | Existing assigned-scheme list, Admin patch/role denial and deactivation guard tests. |
| Workflows (`workflow.controller`) | list/by-scheme, create/version/activate/deactivate | Non-Admin reads filter/check scheme grant; all writes Admin-only; workflow records have scheme but no jurisdiction dimension. | Existing scoped list/detail and route-role gates. Positive direct API version-create/activate/deactivate sequence is not included in this authorization test set. |
| Notifications (`notification.controller`) | list, read one, read all | Every query/update binds to authenticated recipient; request body does not select recipient. | Existing positive own read and foreign ID denial; new own/foreign `read-all` regression. |
| Reports (`report.controller`, `reportService`) | CSV/PDF task, issue, SLA, escalation, audit | Task scope is built server-side and query filters only narrow it; audit export checks Admin. | Existing CSV scope for tasks/SLA/escalations; new task-PDF scope and Admin audit read/export test. Not every report type × format × filter permutation is separately exercised. |
| Dashboard (`dashboard.controller`) | summary | Aggregations use scoped task filter/IDs; Admin-only user totals; scheme rows only reveal scoped counts. | Existing all-four-role summary count integration test. |
| Audit (`audit.controller`) | list, chain, detail | Router-level Admin-only gate; global audit is not exposed to scoped roles. | New direct Admin list/chain/detail and non-Admin denials; export restrictions covered in same test. |
| Permission matrix (`permissionMatrix.controller`) | GET, PUT | Global configuration, Admin-only router; Admin controls normalized to stay enabled. | Existing positive GET/PUT, persisted change, self-escalation and non-Admin denial tests. |

## Confirmed defects and fixes

| Finding | Disposition |
|---|---|
| New current-HEAD authorization defect confirmed during this closure audit | **None confirmed.** No controller behavior change is represented as a fix. Reviewed handlers already contain the corresponding scope/ownership checks. |
| Test coverage gaps identified | Added the new direct API regression cases listed above; remaining gaps are acceptance blockers, not relabeled as fixed defects. |

Historical source hardening documented in reports 22–24 is not newly claimed here; the current checked-out implementations were re-read. Historical fixes must not be confused with findings made on this branch.

## Regression tests added on this branch

Added to `server/test/integration/auth-scope-issue.test.js`:

1. `task detail and list scope distinguish Admin, Officer, Supervisor, and Worker ownership` — role × object positive/negative list/detail checks, including Supervisor denial for another assignee's task.
2. `task creation derives scheme, jurisdiction, workflow, and assignment metadata from authorized records` — forged request scope/lifecycle fields do not override server values; foreign scheme and out-of-jurisdiction assignee rejected.
3. `evidence submission is bound to the assigned in-scope task and ignores client ownership fields` — assigned-task success and foreign parent denial.
4. `notification list and ID-based read updates are bound to the recipient account` — extended with `read-all` body tampering and foreign-recipient unchanged assertion.
5. `task PDF exports retain the caller task scope and audit reads/exports are Admin-only` — scoped PDF output, Admin audit reads/chain/detail and CSV/PDF exports, non-Admin denials.

No production code authorization policy was weakened or changed.

## Verification evidence

### Exact test commit CI

GitHub Actions run [49332051509](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49332051509), triggered by PR #19, tested exact test commit `b9cc748e17daae1cac68f8e17cd53cd6f94f8131` and completed **successfully**. The run's configured steps passed: clean installs, MongoDB 7-backed server tests, server syntax check, production client build, Chromium permission-matrix browser tests, server production dependency audit, and client dependency audit. The CI log/artifact download returned EOF, so exact server TAP/browser case counts are **unavailable** and are not inferred here.

### Local checks on the same source/test commit

- `npm --prefix server run check`: **PASS**.
- `npm --prefix server test`: **26 passed, 0 failed, 41 skipped**. The skipped set includes MongoDB-gated integration tests because no local MongoDB URI/service was available. These are local results, not CI counts.
- `node --check client/tests/e2e/permission-matrix.browser.mjs`: **PASS**.
- `npm --prefix client run build`: **PASS**, 142 modules transformed.
- `npm --prefix server audit --omit=dev`: **0 vulnerabilities**.
- `npm --prefix client audit`: **0 vulnerabilities**.
- `git diff --check`: **PASS** before the test commit.
- Local browser E2E and Mongo-backed integration execution: unavailable locally (no Chromium or MongoDB executable/service); CI provided the MongoDB-backed and Chromium run above.

The test commit was followed by documentation-only updates for this report and the tracker/traceability/security audit. Documentation commit `518fc08af6f42e88e9aae78ae4e2a6460ffec252` also passed all configured exact-head CI steps in run [49332911425](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49332911425). This was a documentation-only follow-up; CI log/artifact retrieval does not expose TAP/browser counts. No application code changed after the tested source/test commit.

## Applicability, limitations, and deployment blockers

- No HTTP DELETE routes exist in the current 57-entry inventory. DELETE scenarios are **not applicable** unless a route is added.
- `PUT` exists only for the Admin-only global permission matrix; direct successful update and non-Admin denial already have integration tests.
- Some IDs refer to global Admin-managed records (audit, permission matrix, scheme catalogue, workflow definition); non-Admin access is route-gated rather than jurisdiction-scoped. Admin-global authorization is the intended policy.
- Object-scope behavior is not yet directly exercised for every valid write lifecycle. Specific gaps remain for successful file streaming/multipart corrective evidence, valid task edit/reassignment, valid evidence decision, and full issue corrective-action verification/rework closure; workflow version mutation sequence is also not directly tested. Existing route/permission tests do not substitute for these controller-level scenarios.
- CI green means the checked-in application tests and browser journey passed, not that untested combinations are proven safe. No penetration test, formal security-owner approval, distributed race test, or production runtime review was performed.
- Production TLS, HSTS, response-header CSP (including `frame-ancestors`), `Secure` cookie behavior behind the real proxy, ingress/CORS origin, trusted proxy topology, production secrets/database transport/backups remain **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. Do not claim production security closure.

## Acceptance recommendation

**NOT ACCEPTED.** The current source review found no new defect to fix and the newly added regressions passed the configured exact test-commit CI run, but the listed direct object-level write/read scenarios remain uncovered. Stage 1 acceptance requires closing those applicable gaps and passing the required application-level verification. Production controls remain a separate blocked deployment gate. No Stage 2 work is authorized or started.

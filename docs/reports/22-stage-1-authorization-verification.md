# Stage 1 authorization verification

**Status: IMPLEMENTED; configured CI tests passed; acceptance remains partial.** This is a current-source inventory and test record, not a claim that all 224 role/path cells or all resource-scope combinations have been behaviorally verified. No frontend route guard is counted as backend enforcement. No roles or permissions are inferred beyond the checked-in route declarations, permission matrix, controllers, and tests.

## Scope and source inventory

- Source inspected: all 12 `server/routes/*.routes.js` modules, `server/app.js`, `server/middleware/{auth,permissionMatrix,role,scope}.js`, `server/config/permissionMatrix.js`, and controllers/models reached from each mounted route.
- Current inventory: **57 HTTP method/path entries**; **56 authenticated** entries and the intentionally public `POST /api/auth/login`.
- For the 56 protected entries, the role matrix contains **224 endpoint × role cells** (Admin, Officer, Supervisor, Worker). Explicit route gates deny 74 cells; the other 150 are role-gate eligible and remain subject to resource/action permission and controller/object scope.
- The application mounts `enforcePermissionMatrix` before each router; it authenticates and checks the persisted `PermissionMatrix` or documented defaults. Routers separately declare `authenticate` and/or `requireRole`. Controllers still must enforce parent-object scope. Unknown route resources map to `admin` and are rejected by the static inventory test.
- Main data models: `User`, `Session`, `LoginAttemptBucket`, `PermissionMatrix`, `Scheme`, `WorkflowDefinition`, `Task`, `TaskComment`, `Evidence`, `Issue`, `CorrectiveAction`, `Notification`, `AuditLog`, and `SlaMonitorLease`.

### Endpoint × route-role × permission-resource inventory

The `Route role gate` column is metadata from the live Express router stack; `all four` means all four authenticated roles. The permission key is derived by `permissionTarget()` and remains an additional check, not proof of object scope. Scope notes name the controller invariant; the following “Coverage and exceptions” section limits what has actual behavioral evidence.

| Method | Mounted endpoint | Route role gate | Permission key | Backend data/scope contract |
|---|---|---|---|---|
| GET | `/api/audit` | Admin | `audit.read` | Global audit data; Admin-only router gate. |
| GET | `/api/audit/chain` | Admin | `audit.read` | Global chain; Admin-only router gate. |
| GET | `/api/audit/:sequence` | Admin | `audit.read` | Sequence lookup; Admin-only router gate. |
| POST | `/api/auth/login` | Public login | `auth.create` | No session required; validated login, generic failure and DB-backed throttle. |
| GET | `/api/auth/me` | all four | `auth.read` | Live authenticated user/session only. |
| POST | `/api/auth/logout` | all four | `auth.create` | Revokes only presented session; cookie requests require allowed Origin. |
| POST | `/api/auth/change-password` | all four | `auth.create` | Current user's password and sessions only; cookie requests require allowed Origin. |
| GET | `/api/dashboard/summary` | all four | `dashboard.read` | Task scope; issue counts derive only from visible task IDs; Admin-only global user count. |
| POST | `/api/evidence` | Supervisor, Worker | `evidence.create` | Parent task scope plus assigned user; workflow-pinned evidence rules. |
| GET | `/api/evidence/file/:id` | all four | `evidence.read` | Evidence resolves to parent task and applies task scope before private file streaming. |
| GET | `/api/evidence/task/:taskId` | all four | `evidence.read` | Parent task must pass `canAccessTask()`. |
| GET | `/api/evidence/requirements/:scheme` | Supervisor, Officer, Admin | `evidence.read` | Scheme grant required for non-Admin; fixed below after source review found missing guard. |
| GET | `/api/issues` | all four | `issues.read` | Issues filtered through scoped task IDs. |
| POST | `/api/issues` | all four | `issues.create` | Submitted task ID must resolve and pass `canAccessTask()`; optional evidence must belong to that task. |
| GET | `/api/issues/meta/summary` | all four | `issues.read` | Aggregates only issues attached to caller-visible task IDs. |
| POST | `/api/issues/evidence/:evidenceId/decision` | Officer, Admin | `issues.create` | Evidence → parent task scope plus Officer/Admin reviewer authorization. |
| POST | `/api/issues/evidence/:evidenceId/flag` | Officer, Admin | `issues.create` | Evidence → parent task scope plus Officer/Admin reviewer authorization. |
| POST | `/api/issues/corrective-actions/:actionId/evidence` | Supervisor, Worker, Admin | `issues.create` | Action assignee (or Admin), scoped parent issue/task, private upload checks. |
| POST | `/api/issues/corrective-actions/:actionId/submit` | Supervisor, Worker, Admin | `issues.create` | Assigned user (or Admin), scoped parent issue/task, attached corrective evidence must match issue/task. |
| POST | `/api/issues/corrective-actions/:actionId/verify` | Officer, Admin | `issues.create` | Scoped parent issue/task plus Officer/Admin reviewer authorization. |
| POST | `/api/issues/:id/escalate` | Officer, Admin | `issues.create` | Scoped parent issue/task; workflow-configured transition and eligible target. |
| POST | `/api/issues/:id/corrective-actions` | Officer, Admin | `issues.create` | Scoped parent issue/task; active assignee must cover parent scheme/jurisdiction. |
| GET | `/api/issues/:id/assignees` | Officer, Admin | `issues.read` | Scoped parent issue/task; candidate reviewer limited to issue scope. |
| POST | `/api/issues/:id/assign` | Officer, Admin | `issues.create` | Scoped parent issue/task; assignee eligibility checked against scheme/jurisdiction. |
| GET | `/api/issues/:id` | all four | `issues.read` | Parent task must pass `canAccessTask()`; includes linked action/evidence data. |
| GET | `/api/notifications` | all four | `notifications.read` | Query always binds `user` to authenticated account. |
| PATCH | `/api/notifications/read-all` | all four | `notifications.update` | Bulk mutation filters to authenticated recipient. |
| PATCH | `/api/notifications/:id/read` | all four | `notifications.update` | ID update filters by both notification ID and authenticated recipient. |
| GET | `/api/permissions` | Admin | `permissions.read` | Global matrix; Admin-only router; repair access retained. |
| PUT | `/api/permissions` | Admin | `permissions.update` | Global matrix; Admin-only router; Admin controls cannot be disabled by normalizing API. |
| GET | `/api/reports/:type.csv` | all four | `reports.read` | Report builder derives task scope server-side; query filters may narrow, not broaden. |
| GET | `/api/reports/:type.pdf` | all four | `reports.read` | Same task scope as CSV. |
| GET | `/api/schemes/admin` | Admin | `schemes.read` | Full scheme catalogue; Admin-only router. |
| PATCH | `/api/schemes/:id` | Admin | `schemes.update` | Admin-only catalogue mutation; fixed scheme code and open-work safeguards. |
| GET | `/api/schemes` | all four | `schemes.read` | Non-Admin results restricted to assigned active schemes. |
| GET | `/api/tasks/meta/options` | Officer, Admin | `tasks.read` | Non-Admin scheme/jurisdiction-limited schemes and assignable staff; results now redact unshared scheme grants. |
| GET | `/api/tasks` | all four | `tasks.read` | Admin global; Officer scheme/jurisdiction; Supervisor/Worker assigned task + scheme + jurisdiction. |
| POST | `/api/tasks` | Officer, Admin | `tasks.create` | Scheme grant and assignee scheme/jurisdiction validated; assignment history and audit recorded. |
| POST | `/api/tasks/:id/comments` | all four | `tasks.create` | Parent task must pass `canAccessTask()`; comment author set from session. |
| GET | `/api/tasks/:id` | all four | `tasks.read` | ID lookup followed by `canAccessTask()` before evidence/comments/workflow returned. |
| PATCH | `/api/tasks/:id` | Officer, Admin | `tasks.update` | Parent task scope; explicit field allowlist; reassignment validates active role/scheme/jurisdiction. |
| PATCH | `/api/tasks/:id/status` | Supervisor, Worker, Officer, Admin | `tasks.update` | Parent task scope, assignment boundary and configured workflow transition. |
| PATCH | `/api/tasks/:id/advance` | Supervisor, Officer, Admin | `tasks.update` | Parent task scope and pinned workflow transition/role checks. |
| GET | `/api/users/me/summary` | all four | `users.read` | Summary uses current user's task scope. |
| PATCH | `/api/users/me/profile` | all four | `users.update` | Self only; display-name allowlist, no role/email/scope/active edits. |
| GET | `/api/users` | Admin, Officer, Supervisor | `users.read` | Admin global; non-Admin filters by shared schemes and jurisdiction; visible scheme IDs intersect caller grants. |
| POST | `/api/users` | Admin | `users.create` | Admin provisioning; role, active scheme and jurisdiction validated; safe public shape. |
| PATCH | `/api/users/:id` | Admin | `users.update` | Admin user lifecycle; field allowlist; sessions revoked on access change. |
| PATCH | `/api/users/:id/status` | Admin | `users.update` | Admin-only; protects final active Admin and revokes deactivated sessions. |
| PATCH | `/api/users/:id/password` | Admin | `users.update` | Admin-only password reset; revokes sessions; audit. |
| GET | `/api/users/:id` | Admin, Officer | `users.read` | Admin global; Officer must share scheme and jurisdiction; returned scheme IDs are intersected with caller grants. |
| GET | `/api/workflows` | all four | `workflows.read` | Non-Admin query restricted to assigned schemes. |
| POST | `/api/workflows` | Admin | `workflows.create` | Admin-only configuration write; validates workflow definition. |
| POST | `/api/workflows/:id/versions` | Admin | `workflows.create` | Admin-only version write; task/issue pins remain unchanged. |
| PATCH | `/api/workflows/:id/activate` | Admin | `workflows.update` | Admin-only active version selection. |
| PATCH | `/api/workflows/:id/deactivate` | Admin | `workflows.update` | Admin-only active version change. |
| GET | `/api/workflows/:scheme` | all four | `workflows.read` | Non-Admin must hold scheme grant before lookup results are returned. |

## Behavioral matrix and evidence

### Endpoint × role and permission enforcement

`server/test/integration/auth-scope-issue.test.js` now has a DB-backed test that dynamically inventories the Express router stack, asserts 56 protected methods (count drift fails), and sends real Supertest requests for:

- **Anonymous:** all 56 protected method/path entries must return 401 before router execution.
- **Wrong route role:** matrix grants are set true; every route-role cell rejected by explicit `requireRole` metadata must return 403.
- **Insufficient permission:** a DB matrix fixture denies each role's resource/action grants; every route-role cell otherwise allowed by the route gate must return 403 before controller execution.
- **Cell total:** 74 route-gate denials + 150 permission denials = 224 protected endpoint × role cells. This tests denial behavior at both real backend layers; it does not pretend an allowed response on every data route is safe or prove controller success.

The existing unit route inventory independently asserts actual `authenticate` middleware on protected routes, known resource mapping, the four role metadata outcomes, and permission action mapping. MongoDB execution of the expanded route-matrix test passed in CI run 49300087233 on SHA 40c20bf; local absence of MongoDB means it is skipped locally. Detailed CI TAP counts are unavailable because artifact download returned EOF.

### Resource/scope matrix coverage and limitations

| Resource family | Role and scope dimensions exercised | Evidence / remaining boundary |
|---|---|---|
| Tasks | Admin/Officer/Supervisor/Worker dashboards; Worker assigned task allow and foreign assignment denial; foreign scheme; same-district cross-block and cross-district IDs; list filtering; comments/status/update denials; protected fields (scheme, jurisdiction, assignee/assigner, workflow, status/history) cannot be changed by task PATCH. | DB integration cases passed in the CI server-test step; bulk concurrency/race behavior remains untested. |
| Evidence | Allowed and foreign scheme/jurisdiction evidence list/file access; reviewer-role denial; decision/flag endpoints on foreign evidence; scheme rules are denied for unassigned scheme; upload parent task/assignment checks reviewed. | Object-ID scope tests are defined; actual multipart upload, malformed-image cleanup and every upload boundary remain outside this authorization run. |
| Issues and corrective actions | Own/foreign task issue create/detail; scoped list/search/summary; cross-scope reviewer, assignee, escalation, action-create, verification, submit and upload attempts; eligible assigned reviewer and foreign-scope denial. | New negative route cases passed in the CI server-test step. Full corrective lifecycle (valid action → evidence → rework/verify/close) and notification atomicity are not claimed here. |
| Users and assignments | Self profile field rejection; Admin user create/edit/status/reset and non-Admin denial; list/detail scheme+jurisdiction; cross-scope staff exclusion; task option query excludes users with no shared scheme and hides other scheme grants. | User lifecycle DB/browser tests passed in the configured CI run. Email ownership is not verified because no provider exists. |
| Schemes/workflows | Admin-only mutation gates; non-Admin scheme catalogue/list and workflow list/detail require scheme assignment; foreign scheme workflow lookup denied. | Integration test added. Fine-grained workflow version history confidentiality beyond scheme grant is not specified separately. |
| Reports/dashboard | Four-role dashboard counts; scoped task/issue counts; foreign scheme/jurisdiction excluded from CSV/SLA/escalation exports; route matrix covers CSV/PDF read permission denial. | DB route tests include CSV scope; PDF authorization/object output is not independently exercised for every role/filter combination. |
| Notifications | Recipient-bound list/read update; foreign notification ID returns 404 and leaves row unread; read-all query is source-bound to current user. | New DB-backed recipient test passed in the CI server-test step; notification event delivery/dedupe semantics are a separate workflow reliability concern. |
| Audit/permission matrix | Admin-only global operations; non-Admin attempts denied; Admin matrix mutation audit/persistence; session authentication on audit. | Cross-user actor masking is not applicable to Admin global audit; DB administrator threat is outside app authorization. |
| Authentication/session | Cookie, Bearer client support, missing/malformed/expired/revoked session and inactive-account paths; Origin/CSRF controls; four roles log in/out in E2E. | Configured current-head browser/DB tests passed in CI. Session lifetime is JWT-configured; no production ingress evidence. |

### Defects found and fixes made

1. **Worker/Supervisor assignment could bypass jurisdiction if a malformed or legacy task pointed to the user but carried another district/block.** `taskScopeFilter()` had assignment + scheme only, and `canAccessTask()` stopped at assignee identity. Fixed both to retain jurisdiction filters/checks. Added unit and DB regression cases for same-district wrong block and foreign district, including IDs and list filtering.
2. **Evidence requirement lookup disclosed workflow requirements for any supplied scheme code/ID to any route-allowed Supervisor/Officer.** Added non-Admin assigned-scheme check in `getRequirements()` and a regression case for authorized JJM vs unassigned scheme.
3. **Task form options and user projections could expose unshared scheme grants and staff in the same jurisdiction but unrelated scheme.** Restricted `/tasks/meta/options` to shared scheme assignments and intersected returned scheme IDs; similarly filtered non-Admin user list/detail projections. Added DB tests for foreign-only and multi-scheme accounts.
4. **Reverse-proxy hop-count parsing used an over-escaped digit regex, so numeric `TRUST_PROXY` values were interpreted as address lists.** Replaced inline parsing with `server/config/trustProxy.js`; explicit hop counts parse to numbers, IP/CIDR lists remain explicit, wildcard/empty entries fail. Added pure unit tests. This was configuration correctness; it does not verify a real proxy chain.

No roles were added, and no workflow/policy privileges were invented. Existing purpose-specific scheme/workflow screens remain; standalone S1-21 settings remain explicitly out of Stage 1 by product-owner decision.

## Scope matrix completeness and exceptions

- **Route/middleware matrix:** complete in source and generated test for 56 protected endpoints × four roles. Runtime result is pending current exact-head CI.
- **Controller/object-scope matrix:** materially expanded, but **not complete** for every read/write/delete/filter/binary behavior across all endpoints and all fixtures. The table explicitly marks limited cases; no DELETE routes currently exist. Missing full positive operation coverage and exhaustive export/file/workflow-action cases remain Stage 1 blockers.
- **Scope dimensions:** fixtures cover assigned vs unassigned scheme, shared vs foreign district/block, task assignment ownership, another user's notifications/profile, and cross-role escalation. Not every endpoint has every dimension because some resources are global Admin-only, recipient-owned, or scheme-wide. Those non-applicable dimensions are stated by route contract above; they are not counted as test passes.
- **No product-policy conflict found** in the reviewed route/controller contracts. If future requirements require a different Worker/Supervisor jurisdiction rule, that policy must be explicitly approved before changing the current narrow scope enforcement.

## Local and CI result recording

Local command results on the implementation worktree: server syntax **PASS**; server test suite currently reports **26 passed, 0 failed, 37 skipped** with MongoDB-gated integration/demo cases skipped because no local `KARMASETU_TEST_MONGO_URI`/MongoDB service is available; client production build **PASS** (142 modules); browser-script syntax **PASS**; server production and client dependency audits **PASS, 0 advisories**. Exact-head CI 49300087233 passed all configured steps on SHA 40c20bf; server/browser artifact downloads returned EOF, so detailed counts remain unknown. See the final CI addendum below. Skips are not passes.

## Next action

Retain remaining non-exhaustive controller-scope rows as explicit acceptance gaps until directly tested. The configured current-head CI tests have passed, but they do not prove every route × object-scope operation.

## Exact-head CI follow-up

PR #18 run [49298935974](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49298935974) on commit `4a2fa06e40316b18fbacd98ea0f4e3e0b1ee0775` failed the new scheme/user test: the test searched a non-Admin user-list response by email although the controller correctly omits email for non-Admins. The assertion is corrected to locate by name and assert email is absent. The rest of the CI workflow (build, browser, audits) did not run after that server-test failure. Correction is awaiting a follow-up commit and exact-head CI rerun. No MongoDB authorization test is currently claimed as CI-passed.


A second exact-head run, [49299306652](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49299306652) on `6bec0c4fef66f047e1a04603055fc858b3b7a98a`, reached the same test after the email assertion correction and found the workflow listing populates `scheme` as an object. The test compared `String(object)` with the scheme ID; corrected to compare populated `_id` or scalar ID. CI stopped before build/browser/audits. Retest on next exact SHA is pending; no pass claimed.


Current CI [49299597910](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49299597910) on `298d8ef80d9eb9bc33ef10cf3342bd5dcce8fff2` passed the MongoDB-backed authorization/server tests and client build. The E2E failed at the Admin scoped Worker list check, not the authorization matrix. The current test now captures created ID and independently verifies detail/list; the next exact-head run must confirm that Admin lifecycle step.


## Final exact-head verification on the current code commit

Run [49300087233](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49300087233) on `40c20bf505951e97e4a0ee55c7465fdf434a6949` passed all configured steps, including the MongoDB-backed server-test step containing the route × role and added scope assertions. Individual TAP logs could not be downloaded (artifact endpoint EOF), so exact CI test totals and per-test output are unavailable. The prior failures on 4a2fa06, 6bec0c4, and 298d8ef were respectively corrected test expectations for email redaction, populated workflow scheme shape, and Admin UI-created user lookup; the current run passed after those corrections. This is still not exhaustive positive object-scope proof for every endpoint; Stage 1 acceptance remains NOT ACCEPTED.


### Latest exact-head pass

PR #18 head `e2f6cadfb13f7c0c201eb009c373623283cd538f` passed run [49300770574](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49300770574), including the complete configured MongoDB server-test step. Logs/counts unavailable due artifact EOF. This confirms the route and scope tests in the suite pass, not every possible endpoint/object combination; object-level coverage remains explicitly partial.


Latest exact-head rerun: [49301231427](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49301231427) passed the configured MongoDB server tests on SHA `681fa81995b84fadb3e180eb0661362f13ca8664`. Artifacts unavailable; exact test counts unknown. Broader controller/object-scope completeness remains partial.

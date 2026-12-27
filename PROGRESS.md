# KarmaSetu build progress

Branch: `arena/5b63c0ea-y-is-this-project` (from `main` at `55a5e58`, after PR #35 merged).
Source of truth for routes: `API_CONTRACT.md`. Requirements: `reference-materials/Prompt for the project.txt`.

## How tests run

- **Server tests run in CI on a MongoDB 7 replica set** on every push to a branch: `.github/workflows/server-tests-branch.yml` (trigger `arena/**`). The workflow sets `KARMASETU_TEST_MONGO_URI` to `karmasetu_ci_test` (name must end in `_test`).
- Results are read from the check-run annotations (`Server test totals`, and `Server test failure N` on failure). Query the run for the exact HEAD sha; the latest run in the list is not always the one just pushed.
- Locally there is no MongoDB, so database tests are skipped (`npm --prefix server test` shows them as skipped). Only the CI run counts as proof for them.
- `npm --prefix server test` runs files one at a time (`--test-concurrency=1`), because integration tests share one database.
- After `git clone`/sandbox reset, run `npm --prefix server ci` first. Missing `node_modules` makes every test file fail with `Cannot find module`.

## Verified in CI (run on the branch head)

Latest green run for HEAD `563739b`: **136 tests, 136 pass, 0 fail, 0 skipped** (`Server tests (branch)`, run `51916357279`).

## Module status

Module numbers follow the order in this file's history. Status: **Done** = server routes, validation, role checks, DB tests and CI green. Nothing here is "Done" for the UI, the adapters or the browser tests.

| # | Module | Status |
|---|---|---|
| 1 | Task lifecycle: assign, start, review, reject, correction, verification, close, evidence, GET views | **Done (server)**. Frontend adapters and screens not yet moved to these routes. |
| 2 | Evidence and GridFS: `POST /evidence/validate`, `GET /photos/:photoId`, photos to GridFS | **Done (server).** Server tests 143/143 green on `e38e407` (run in `Server tests (branch)`). `KarmaSetu quality gates` still fails at the browser step, as on `main`. Frontend adapters for these routes are in module 10. |
| 3 | Issues and corrective actions (`POST /issues/:ref/...`, `GET /corrective-actions/:ref`, `POST /grievances`) | **Done (server).** Server tests 147/147 green on `ff37b6f` (PR #39, not merged). Frontend adapters and screens in module 10. |
| 4 | SLA and escalations (`GET /escalations`, `POST /escalations/:id/resolve`) | **Done (server).** Server tests 150/150 green on `abb043a` (PR #40, not merged). Frontend in module 10. |
| 5 | Verification and closure | Done as part of module 1. |
| 6 | Audit, reports, notifications (`GET /audit/verify`, `GET /tasks/:ref/audit`, `GET /reports/*`, notification `POST .../read`) | **Done (server).** `Server tests (branch)` green on `c144a2d` (PR #41, not merged), unit tests 59/59 locally. Frontend adapters and screens in module 10. |
| 7 | Workflow builder (`GET /workflows/builder`, drafts, validate, publish) | **Done (server).** `Server tests (branch)` green on `0e89594` (PR #42, not merged). Frontend builder screen and adapters in module 10. |
| 8 | Offline sync and drafts (`/sync/queue*`, `/drafts/:key*`) | **Done (server).** `Server tests (branch)` green on `7547dda` (PR #43, not merged). Frontend adapters in module 10. |
| 9 | Demo routes (`/demo/state|offline|advance-time|fail-next-upload|reset`) | **Done (server).** Merged in PR #44 (`ec64a5c`). `Server tests (branch)` green on `36829aa` (PR #44, not merged). Unit tests 78/78 locally. Frontend demo panel in module 10. Browser testing not run. |
| 10 | Frontend HTTP adapters matching the contract | Missing for module 1 routes. |
| 11 | README (run, test, seed, CI replica set) | Missing. |

## Module 3 (issues and corrective actions): what was built

- References: new work issues get `ISS-<n>` (counter `issue-code`, base 1000, shared with the review flow), grievances `GR-<n>` (counter `grievance-code`, base 100), corrective actions `CA-<n>` (counter `corrective-action-code`, base 1000). Code: `server/services/referenceCodes.js`. The old `KS-YYYY-…` format is no longer produced. Existing records keep their old `referenceNumber`, and they still resolve.
- `:ref` lookup: issue routes accept the reference or the record id (`findIssueByRef`). Corrective-action routes accept the `CA-` code or the record id. Records created before this change have no `code` and resolve by id only.
- `POST /api/issues/:ref/reassign` `{ assigneeId, deadlineAt, note? }`: the deadline must be a future ISO time (422 otherwise). It sets the issue `slaDueAt`. It shares the assignment rules of `POST /:id/assign`.
- `POST /api/issues/:ref/resolve`: work issues with unverified corrective actions return 422 with `code: 'CA_NOT_VERIFIED'`. Grievances skip that check.
- `GET /api/issues/:ref` adds `correctiveAction`, `beforeEvidence`, `afterEvidence`, `comments` (from timeline entries written by `POST …/comments`) and `canManage`.
- `GET /api/corrective-actions` and `GET /api/corrective-actions/:ref` are mounted at the contract path. The legacy `/api/issues/corrective-actions*` routes are kept.
- `POST /api/grievances` `{ taskId, category?, reason }`: `category` is stored as a prefix of the description, because the grievance categories are not defined elsewhere. Reason must be at least 3 characters.
- Permissions: `correctiveActions` read granted to Officer, Supervisor and Worker. `grievances` follows the `issues` grant. `corrective-actions` maps to `correctiveActions`.
- Tests: `test/integration/issues-module3.test.js` (DB, CI). The protected-route inventory is now 92.

## Module 4 (SLA and escalations): what was built

- There was no escalation model. An escalation is an issue with `escalatedAt` set (by `POST /issues/:ref/escalate` or by the SLA monitor) and no `escalationResolution`. Closed issues are not open escalations.
- `Issue.escalationResolution` `{ resolvedAt, resolvedBy, note }` is new. Resolving does not change the issue status.
- `GET /api/escalations?status=open|resolved|all&page&limit`: scoped by task scope. Returns `{ items, total, page, limit }`. Invalid status gives 422. Default is `open`.
- `POST /api/escalations/:id/resolve` `{ note? }` (max 1000 characters): Officer or Admin only. Refused with 404 (unknown id), 403 (out of scope), 409 (not escalated, or already resolved). Writes a timeline entry and an audit record.
- Permissions: `escalations` follows the `issues` grant.
- Tests: `test/integration/escalations-module4.test.js` (DB, CI). Protected-route inventory is now 94.
- Not done: the `escalations` array in `GET /tasks/:ref` (contract §4) is still not built. Add it when the task bundle is reworked.

## Module 2 (evidence and GridFS): what was built

CI: `Server tests (branch)` green on `e38e407`, 143/143. Browser step of `KarmaSetu quality gates` red, pre-existing on `main` (see Step 1 notes).

- Photos are stored in GridFS (bucket `photos`) by `server/services/photoStore.js`. Nothing is written to `server/uploads/` any more. Multer uses memory storage (`server/middleware/upload.js`).
- `POST /api/evidence` and `POST /api/tasks/:id/evidence` accept `photos` (up to 5) or the single `photo` field. The first photo is `storageKey`, the rest are `extraPhotoKeys`. The corrective-evidence upload and the correction service also write to GridFS.
- `POST /api/evidence/validate` runs the same rule checks as submit (`checkEvidenceRules`) and writes nothing. It returns 200 with `{ valid, errors[], photoCount }` for a well-formed request. Unknown tasks give 404 and out-of-scope tasks give 403, the same as submit.
- `GET /api/photos/:photoId` returns `{ photoId, evidenceId, taskId, mimeType, sizeBytes, dataUrl }`. It needs a session, checks the task scope, and returns 404 for malformed or unknown ids. `/photos` follows the `evidence` grant in the permission matrix.
- `GET /api/evidence/file/:id` streams the GridFS bytes. Evidence rows written before this change (disk filenames in `storageKey`) are still served from `server/uploads/` as a legacy fallback. Those rows are not migrated.
- Tests: `test/integration/evidence-photos.test.js` (DB, CI) covers validate refusals with no writes, the photos array with byte-for-byte round trip, a forged photo leaving no bytes behind, and photo auth, scope and id checks. `test/unit/report-and-upload.test.js` now tests the signature check on buffers.

## Step 1 review (branch arena/239d72f4-y-is-this-project, base d39774e)

Method: listed every mounted route from `server/routes/*.routes.js` (88 routes) and diffed against the `METHOD path` lines in `API_CONTRACT.md` (77 unique). Read the scope code for users, reports, evidence files and notifications.

**Critical (fixed, commit be36cae, CI run 51917211757 green, 138/138 server tests)**
- The legacy `PATCH /tasks/:id/advance` could move a validated task to `complete` (`closed`), skipping the close checklist (open issues, verified corrections, remark). It now refuses with 409 and points to `POST /tasks/:id/close`. Task Detail's Close button calls `POST /close` with a remark prompt, so it is not dead. Tests: `task-review.test.js` (advance refusal) and `auth-scope-issue.test.js` (updated: refusal leaves the task open).

**Important, fixed (same commit)**
- The issue steps in the review and correction flow (`reject` to corrective action, `submit` to verification, `verify` to closed, `reject verification`) did not check that the edge exists in the task's pinned workflow version. They now do, before any write, and return 409 naming the missing edge. Test: `contract issue steps refuse when the pinned workflow does not configure the issue transition`. The same helper is ready for the module 3 `:ref` routes.

**Important, open**
- 35 contract routes are not mounted: `GET /audit/verify`, `GET /corrective-actions`, `GET /corrective-actions/:ref`, `GET /demo/state`, `GET /drafts/:key`, `GET /escalations`, `GET /photos/:photoId`, `GET /reports/admin-overview|summary|export.csv|export.pdf`, `GET /schemes/:idOrCode`, `GET /sync/queue`, `GET /tasks/:ref/audit`, `GET /workflows/builder`, `POST /demo/advance-time|fail-next-upload|offline|reset`, `POST /drafts/:key/discard`, `POST /escalations/:id/resolve`, `POST /evidence/validate`, `POST /grievances`, `POST /issues/:ref/reassign`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `POST /sync/queue/:id/retry`, `POST /sync/queue/sync`, `POST /workflows/drafts|publish|validate`, `PUT /drafts/:key`, `PUT /workflows/draft`.
- Upload field: the contract wants `photos` (array). The server accepts only `photo`. Open in module 2.
- The frontend still calls the legacy `/status` and `/advance` routes for every other lifecycle step and the old evidence decision route. Open in module 10.

**Verified, no change needed**
- Officer and Supervisor user list and user detail are limited to their scheme and jurisdiction. Admin-only user writes are enforced.
- Report exports are limited by task scope. Audit exports are Admin only. Jurisdiction and scheme query filters can only narrow the scope.
- Evidence file download checks the task scope and only serves JPEG and PNG.

**Minor, open**
- Notifications: the contract uses `POST` for read and read-all, the server uses `PATCH`. Add the contract routes, keep `PATCH` as an alias until the UI moves.
- `docs/reports/*` record older route counts. They are historical and were not rewritten.

**Session status**
- Module 1 remains Done on the server. Module 2 (evidence and GridFS) is the next step. Nothing beyond the Critical and Important fixes above has been started in this session.
- A `develop` branch was requested. This session is pinned to `arena/239d72f4-y-is-this-project`, so `develop` was not created.

## Module 1 (task lifecycle): what was built, by commit

Each route has a DB test in `server/test/integration/task-review.test.js` or `task-lifecycle.test.js`.

- **Vocabulary:** corrective action statuses are `assigned | submitted | verified | rejected` (contract name `assigned`, previously `pending`). `Task.verificationPassed` and `Task.closure` added.
- `POST /tasks/:ref/assign`, `POST /tasks/:ref/start` (earlier PR #35).
- `POST /tasks/:ref/review/start` (Officer, Supervisor).
- `POST /tasks/:ref/review/approve` (Supervisor, not the submitter). Sets evidence `validated`, task `validated` with `verificationPassed`.
- `POST /tasks/:ref/review/reject` (Supervisor, not the submitter). Creates an issue `ISS-####` (status `corrective_action`) and a corrective action (`assigned`, deadline now + `hours`, default 72). Original evidence `rejected`. Task returns to `in_progress` at the evidence stage. Correction assignee becomes the task assignee.
- `POST /tasks/:ref/evidence` (Supervisor, Worker, assigned user only):
  - `phase=initial` delegates to the existing evidence submission (same rules and checks).
  - `phase=correction` attaches the photo to the open corrective action, which becomes `submitted`. The issue moves to `verification`, and the task returns to `validation` with `evidence_submitted`.
- `GET /tasks/:ref/evidence` (each item has `phase`), `GET /tasks/:ref/evidence-rules` (from the pinned workflow).
- `GET /tasks/:ref/verification`: before and after evidence, blocking reason, `canVerify`, `isSelf`, `otherOpenIssues`.
- `POST /tasks/:ref/verification/verify` (Supervisor, not the submitter): all three checks true and no other open issue. Action `verified`, issue `closed`, task `validated` with `verificationPassed`.
- `POST /tasks/:ref/verification/reject` (Supervisor, not the submitter): action back to `assigned`, issue back to `corrective_action`, task back to correction. The assignee can submit again.
- `GET /tasks/:ref/close-checklist` (Officer, Admin): five conditions with reasons.
- `POST /tasks/:ref/close` (Officer): needs a remark (≥3 non-space characters). Refused with 422 and `errors[0].code = 'CLOSE_BLOCKED'` plus the unmet conditions until every condition is met.
- `GET /tasks/:ref/closure-record` (JSON), `.csv` and `.pdf` (Supervisor, Officer, Admin). Includes `readOnly`, `verifiedCorrection`, `recordHash` (SHA-256 of the record without the hash).
- `GET /tasks/:ref` now also returns `issues`, `grievances`, `correctiveActions`, `escalations`, `closing` (contract §4 bundle, added to the existing response).
- Protected endpoint inventory guard (`auth-scope-issue.test.js`): 86.

Bugs found and fixed during this module:
- A regex written as `/\\s/g` (matched a literal backslash) was accepted by CI. Fixed in commit `Count only non-space characters…` and covered by a test (`a b` is refused).
- Earlier: the lifecycle test used scheme code `TLC`, which is not in the enum. Now `VBGRAMG`.

## Decisions (so the next session does not reverse them)

1. **Contract stages map onto the seeded workflow stage keys.** Review and verification use `validation`, correction uses `evidence`, closed uses `complete`. All three seeded schemes (`VBGRAMG`, `JJM`, `SBMG`) have these keys. The new routes do not use the workflow's allowed-transition table; they check the stage exists in the pinned version and enforce the contract's state machine in `server/services/taskReview.js` and `server/services/taskClosure.js`.
2. **Reviewer scope.** Supervisor review, verification and close actions need the same scheme and jurisdiction, not assignment to the task. Reason: only the assigned user can submit evidence, so an assignment-only rule would make approval by anyone else impossible. Read scope for `GET /tasks/:ref` and the other existing routes is unchanged (the auth-scope test still asserts it).
3. **Non-self rule:** the reviewer can't be the submitter of the evidence or correction under review (403).
4. **Issue ids for review rejections:** `ISS-####` from the `issue-code` counter (base 1000). Issues created by the older `POST /issues` keep `KS-YYYY-XXXXXXXX`.
5. **Issue status edges:** contract routes set issue status directly and write the timeline. They do not go through the configured `issueTransitions`, because those are role-restricted to Officer/Admin and the Supervisor must act. The legacy `/issues/:id/*` routes still enforce the configured edges. Revisit if the workflow builder adds per-role issue edges.
6. **Evidence upload shape:** the contract says `photos` (array) and `location: {lat,lng,accuracyM}`. The branch accepts one file `photo` plus top-level `lat`, `lng`, `remarks`, `capturedAt`, `perceptualHash`. This is a **deviation** until module 2 (GridFS, multi-photo). Record in the adapter when module 10 is done.
7. **Status and advance routes are kept.** Callers still on them: root `src/services/http/adapters.js` (~line 711, ~921), `client/src/modules/tasks/pages/SupervisorDashboard.jsx:119`, `client/src/modules/tasks/pages/TaskDetail.jsx:58,68`, `server/test/integration/auth-scope-issue.test.js`. Also `POST /issues/evidence/:id/decision` (legacy evidence decision) still exists beside the contract review routes, so there are two review paths. Remove the legacy ones when the UI moves.
8. **Corrective-action status `pending` renamed to `assigned`** in the server, seed, and `IssueCenter.jsx`.

## Module 6 (audit, reports, notifications): what was built

- `GET /api/audit`: Admin and Officer. Officers see only entries whose task is inside their scope (`officerScopeFilter`). Supervisor and Worker get 403. This is a deliberate choice: the contract allows Officers to read the audit list, and scope is enforced in the controller.
- `GET /api/audit/verify` and `GET /api/audit/chain`: Admin only. The message says "Tamper-evident", never "tamper-proof". Uses `verifyAuditChain` and the anchor check from `services/auditChain.js`.
- `GET /api/tasks/:id/audit` (by ObjectId or task code): Supervisor, Officer and Admin, scope-checked with `canAccessTask`. Outside users get 403.
- `GET /api/reports/summary`: scoped to the caller; `status` and `scheme` are validated (422 on unknown values).
- `GET /api/reports/admin-overview`: Admin only, includes `auditCheck`.
- `GET /api/reports/export.csv|export.pdf?type=`: `type` defaults to `tasks`; unknown types are refused. Export wrappers call the same `reportService` code as `/:type.csv`.
- Notifications: `POST /api/notifications/:id/read` and `POST /api/notifications/read-all` (contract). The PATCH routes are kept as aliases. Officers have `create` on notifications.
- Decision: tasks have no village field. The report "village" is `jurisdiction.gramPanchayat`.
- Permission matrix: Officer has `audit: ['read']`. Supervisor and Worker do not.
- Tests: `test/integration/audit-reports-module6.test.js` (DB, CI). `auth-scope-issue.test.js` inventory is now 102 protected method-route pairs, and the audit-policy assertions are updated to the contract.
- Not done: the frontend Account, audit, and reports screens and adapters (module 10).

## Module 7 (workflow builder): what was built

- `GET /api/workflows/builder?schemeId=` (Admin): `{ scheme, schemeId, schemeName, workflow, stages, evidenceRules, reviewChecklist, draft, liveWorkflow, liveVersion, nextVersion }`. `workflow.source` is `draft`, `live` or `default`. Missing `schemeId` gives 422, unknown scheme 404.
- `POST /api/workflows/drafts` (Admin): creates the scheme's draft. 409 if one exists.
- `PUT /api/workflows/draft` (Admin): upserts the draft. Only `WorkflowDraft` is written. The live version does not change.
- `POST /api/workflows/validate` (Admin): always 200 with `{ valid, errors: [{field,message}], fieldErrors, summary }`.
- `POST /api/workflows/publish` (Admin): body `{ id }` (a draft id) or full fields with `schemeId`. An invalid configuration gives 422 with `fieldErrors` and `details.errors`. A valid one creates an immutable version (201), activates it, deactivates the previous live version and deletes the draft. 409 if the scheme has no live version to base on.
- Models: `WorkflowDraft` (new, one per scheme). `WorkflowDefinition.builder` `{ stages, reviewChecklist }` is new, and `evidenceRequirements` gains `minPhotos` and `allowedFormats`.
- Decision: the builder's seven stages (`assigned` … `closed`) are configuration (label and SLA hours). They do not rewire the task state machine. Task lifecycle code depends on the seeded stage keys (`assignment`, `evidence`, `validation`, …), so a published version inherits `stages`, `transitions`, `issueTransitions` and `escalationRules` from the live version.
- Decision: builder endpoints are Admin only. The contract does not name a role, and the admin screen is Admin only.
- Evidence rules: `minPhotos` is enforced in `checkEvidenceRules` and reported by `GET /tasks/:ref/evidence-rules`. Versions without `minPhotos` keep the old one-photo rule.
- Tests: `test/unit/workflow-builder.test.js` (10 unit tests, run locally). `test/integration/workflow-builder-module7.test.js` (DB, CI). Protected-route inventory is now 107.
- Not done: the frontend builder screen and its adapters (module 10).

## Module 8 (offline sync and drafts): what was built

- `PUT /api/drafts/:key` `{ key?, data }`: upsert a private draft for the signed-in user (any role). Key must match `[A-Za-z0-9_.:-]{1,120}`; `key` in the body must match the URL; `data` must be a plain object of at most 64 KB. Returns `{ key, data, updatedAt }`.
- `GET /api/drafts/:key`: 200 with the draft, or 404 when none exists. The client treats 404 as "no draft" (contract §5). Drafts are never visible to other users.
- `POST /api/drafts/:key/discard`: always 200 with `{ key, discarded }`. Idempotent.
- `POST /api/sync/queue` (Supervisor, Worker; multipart, same photo fields as evidence): queues one offline evidence submission. Required `clientId` is idempotent per user (a repeat returns the same item with 200). Photos are stored in GridFS when queued. The task must be the caller's own assignment, and photo bytes must match JPG or PNG signatures.
- `GET /api/sync/queue`: `{ items, counts }`. Items carry `status` (`queued` | `uploading` | `failed` | `synced`), `attempts`, `lastError`, `evidenceId`. `counts` always has all four statuses.
- `POST /api/sync/queue/sync` `{ options?: { retryFailed? } }`: claims queued items atomically (failed items too when `retryFailed` is true, max 50 per call). Each item runs through the same `submitEvidence` path as the online form, so the evidence rules, state checks and audit trail are identical. Success sets `synced` and deletes the queue copies of the photos. Any other result sets `failed` with the server message and keeps the photos for retry. Returns `{ processed, synced, failed, items, counts }`.
- `POST /api/sync/queue/:id/retry`: failed items only (409 otherwise). 404 for unknown ids and for items that belong to another user.
- Decision: the contract lists no route that creates queue items, but the sync routes need a source of items. `POST /sync/queue` is the addition. The mock-mode IndexedDB queue is unchanged.
- Decision: `GET /sync/queue` returns `data: { items, counts }`, not a bare array.
- Permissions: `drafts` maps to the `me` grant and `sync` maps to the `evidence` grant, so every role keeps its existing access.
- Models: `LocalDraft` (unique per owner and key), `SyncQueueItem` (unique per owner and client id). Service `services/offlineSync.js` holds the pure rules.
- Tests: `test/unit/offline-sync.test.js` (6, run locally). `test/integration/sync-drafts-module8.test.js` (DB, CI), which covers draft isolation, queue idempotency, assignment, sync into real evidence exactly once, failure reasons, retry and the 409/404 cases. Protected-route inventory is now 114.
- Not done: the Worker's offline-queue screens and the adapters (module 10). The demo `fail-next-upload` switch (module 9) is not wired into sync yet.

## Module 9 (demo routes): what was built

- Routes (Admin only, all under `/api/demo`, 403 for other roles, 401 anonymous): `GET /state`, `POST /offline` `{ offline }` (422 unless boolean), `POST /advance-time` `{ hours }` (422 unless a whole number from 1 to 720), `POST /fail-next-upload` `{ fail }` (422 unless boolean), `POST /reset` (409 unless the database name ends in `_demo` or `_test`).
- Every demo route returns 404 when `NODE_ENV=production` or `DEMO_TOOLS=false`.
- `GET /state` returns `offline`, `browserOnline` (`!offline`, because the server cannot read browser connectivity), `failNextUpload`, `offsetHours`, `nowIso`, `updatedBy` and `updatedAt`.
- Offline: `POST /api/evidence` and `POST /api/sync/queue/sync` return 503 `Network lost`. Queueing (`POST /api/sync/queue`) still works, so offline retry can be shown.
- One-shot failure: the next evidence upload, or the next item synced from the queue, fails once with `Network lost`. Queue items become `failed` and can be retried with `POST /api/sync/queue/:id/retry`.
- Advance time: adds hours to a stored offset and runs one SLA pass at the simulated time (`processOverdue(now)`). The SLA timer also uses the simulated clock (`clockNow()`), so an escalation happens during the demo without waiting.
- Reset: clears queued uploads (and their GridFS photos), local drafts and workflow drafts, plus the switches and the clock. Tasks and seeded accounts are kept. A full reseed means a fresh `_demo` database. Reset writes an audit entry.
- Permissions: demo routes map to the existing Admin-only `permissions` resource. No new resource and no backfill of stored matrices. Stored matrices stay strict: a missing entry is denied (`auth-scope-issue` test).
- Tests: `test/unit/demo-module9.test.js` (4, local). `test/integration/demo-module9.test.js` (DB, CI): role denial, validation 422, offline 503 on evidence and sync, queueing while offline, one-shot failure and retry, advance-time escalating an overdue issue, reset. Protected-route inventory is now 119.
- Not run: browser testing of the demo panel (module 10). The demo routes are not in the frontend yet.

## Officer dashboard (spec screen 6): what was built

- Page: `client/src/modules/tasks/pages/OfficerDashboard.jsx` at `/officer`. Counters come from `GET /api/dashboard/summary` (`data.taskCounts`, scope-wide, not the loaded page). Each counter is a toggle (`aria-pressed`) that sets the `status` filter. Table uses `GET /api/tasks` with `sortBy=deadline&sortOrder=asc` (urgent first, undated last). "Showing X of Y", loading skeleton, error with Retry for counters and table.
- `TaskTable` shows a `Stage: <label>` line. `TaskFilters` reset and updates keep `sortBy`/`sortOrder`.
- Server: `listTasks` with `sortBy=deadline` uses an aggregation with a far-future sentinel so undated tasks sort last. Scope filters (`scheme: {$in}`) and single-ID filters are cast to ObjectId. Malformed `scheme` or `assignedTo` returns 422.
- Tests: `server/test/integration/task-deadline-sort.test.js` (DB-gated: asc order, paging, 422 on bad IDs, cast of valid filters). Browser block "Officer dashboard (spec screen 6)" in `client/tests/e2e/permission-matrix.browser.mjs` (counter equals summary, toggle filters and clears, ordering, 390 px no overflow). Fixtures: `Urgent task`, `Undated task` added to `browser-fixtures.mjs`.
- CI: PR #52 merged to `main` after `verify` and `server-tests` went green. Two earlier failures were real: a 500 from casting an `$in` scope filter (fixed), and a browser race in reading rows before the refetch (fixed by waiting on the response).
- Not done on this screen: 1280 px check is in the browser block only at 1440 px (the 390 px check is covered). Retry for a failed list load is not browser-tested.

## Officer create-task (spec screen 7): what was built (PR #54)

- Page: `client/src/modules/tasks/pages/CreateTask.jsx` at `/officer/tasks/new`. Options from `GET /api/tasks/meta/options`. Options failure shows an error with Retry (was a toast and an empty form). Empty scheme list shows a message. Server field errors map to inputs (`worksite.name` to `worksiteName`, `worksite.lat` to `lat`, and so on). Non-field errors (403, 409) show inline as well as in a toast.
- Server `POST /api/tasks`: malformed `scheme` or `assignedTo` ID returns 422 with a field error (was a 500 from `findById`). Invalid `deadline` returns 422.
- Contract shape in use: body `{ title, description?, scheme, worksite: { name, lat, lng }, assignedTo, priority?, deadline?, externalRefs? }`. The §4 table row for `POST /tasks` still lists `village`/`workerId` and is stale. The code follows the row in use by the rest of the app. Error envelope: top-level `errors: [{ field, message }]` next to `message` (not `details.errors`).
- Tests: `server/test/integration/task-create.test.js` (DB-gated: valid create at first stage, malformed IDs 422, invalid deadline 422, per-field missing-input errors, Worker 403). Browser block in `permission-matrix.browser.mjs`: client validation, create lands on the task, server field error mapped, 403 inline, options failure with Retry, no overflow at 390 px and 1280 px.
- Test lesson recorded: cookie-authenticated POSTs need an allowed `Origin` (CSRF guard). API tests send POSTs with Bearer. A global `PermissionMatrix` record left by `auth-scope-issue.test.js` can deny Officer access, so DB tests that depend on it save, clear and restore it.
- CI: PR #54 merged after `verify` and `server-tests` went green.

## Task detail actions (PR #56)

- Start work on task detail (`TaskDetail.jsx`) and the Supervisor list (`SupervisorDashboard.jsx`) now call contract `POST /tasks/:ref/start`. They used the legacy `PATCH /tasks/:id/status`. No client caller of `PATCH /status` is left. The server route stays, and `auth-scope-issue.test.js` still covers it.
- Still on legacy routes with no contract row: `PATCH /tasks/:id/advance` (closure-stage advance), `POST /tasks/:id/comments`, and `PATCH /tasks/:id` (edit). Edit is used by the Officer and is covered by the browser test. Keep until a contract row exists.
- Browser coverage: Worker starts "Undated task" through the UI and the status becomes in progress. Officer edits priority and adds a comment on "Urgent task". Both widths checked for overflow.

## Issue centre on contract routes (PR #58)

- `POST /issues` takes the contract body `{ taskId, reason, category?, severity? }`. The server also still accepts `{ description, type }`. Missing reason returns 422 `Reason is required`.
- Reviewer assignment calls `POST /issues/:ref/reassign` with `deadlineAt` (date input, default 3 days, must be in the future). It used legacy `/assign`.
- New controls: `POST /issues/:ref/comments` (text box, Add comment) and `POST /issues/:ref/resolve` (Resolve issue, Officer or Admin). `CA_NOT_VERIFIED` shows as the toast message.
- Still legacy, no contract row: `POST /issues/:id/escalate` (Escalate button), `POST /issues/evidence/:id/decision|flag`, `POST /issues/corrective-actions/:id/evidence|submit|verify` (contract only lists the corrective-action create and reads). Keep until the contract has rows.
- Tests: `server/test/integration/issue-contract-shape.test.js` (DB-gated: contract create, 422 without reason, comment 201, resolve 200 closed). Browser block: Officer registers, comments, resolves, 390 and 1280 px. Reassign is NOT browser-tested and NOT server-tested in this PR (no fixture for an eligible reviewer); gap to close.

## Reassign tests and Worker audit (PR #60)

- `server/test/integration/issue-reassign.test.js` (DB-gated): assignee list includes the eligible Officer and excludes the Worker; past `deadlineAt` 422; ineligible assignee 422; valid reassign sets `routedTo` and `slaDueAt`; repeat 409. This closes the reassign gap noted for PR #58.
- Worker evidence upload audit (no code change yet):
  - The client posts to legacy `POST /evidence` (`taskId`, flat `lat`/`lng`, `remarks`, `geoSource`, one `photo`). That route has `offlineGate` and `failNextUploadGate`, which the demo's offline and failed-upload retry steps depend on.
  - Contract `POST /tasks/:ref/evidence` takes `{ photos, remark, location: { lat, lng, accuracyM }, phase, draftKey?, idempotencyKey? }`. The server route uses `singlePhoto('photo')` (one file, not `photos`) and has NO demo gates. Its handler `submitTaskEvidence` reads the body differently.
  - Decision needed before moving the client: add `demoGate`-style failure and offline gates to the contract route, and accept `photos` (array) and `location`. Then move the client, and keep `/evidence` only if the demo still needs it.

## Worker evidence on the contract route (PR #63): what was built

- `POST /tasks/:ref/evidence` (`server/routes/task.routes.js`) runs `offlineGate` (503 `Network lost`) and `failNextUploadGate` (one-shot 503) before the photo parser. It accepts `photo` or `photos[]`.
- `normaliseContractEvidenceBody` (`taskReview.controller.js`) maps `remark` to `remarks` and `location` (object or JSON string) to `lat`/`lng`. A malformed location returns 422 with `field: location`.
- Worker `EvidenceUpload.jsx` and `offlineEvidenceSync.js` post to the contract route with `remark`, `location` (JSON) and `phase=initial`. Legacy `POST /evidence` stays because it is still in the demo path.
- Tests: `server/test/integration/task-evidence-contract.test.js` (DB-gated; passed in CI on PR #63). Covers photos[] plus remark and location JSON, malformed location 422, offline 503 then success, fail-next 503 once then success, Officer denied 403.
- Merged to `main` after `verify` and `server-tests` both passed.

## Session status (branch arena/b13aa620-y-is-this-project): NOT COMPLETE

Done and merged: Admin screens, Officer dashboard, Officer create-task, task detail, issue centre, and PR #63 (Worker evidence on the contract route).

Next step: Worker screen audit at 390 px and 1280 px (task list, task detail, evidence upload, offline banner, sync queue with Retry). Check each control against its contract route, and add browser blocks for loading, empty and error states. Then Supervisor, account page and demo panel, end-to-end HTTP and mock test, whole-app review, README and `.env.example`.

Not verified here: browser tests and DB-gated tests run only in GitHub Actions (no Chrome or MongoDB in the sandbox). Atlas and Vercel/Render deployment are the user's; nothing is marked deployed. Creating a `develop` branch was not possible in an earlier pinned session, so none is claimed.

## Worker offline queue (PR #65): what was built

- Fixed: the IndexedDB `taskId` index was unique, so only one queued capture per task was possible. Now non-unique (DB version 2).
- Fixed: sync dropped a queued photo when any other evidence already existed on the task. Now it reconciles by `capturedAt`.
- Sync uses contract `GET/POST /tasks/:id/evidence`. Legacy `/evidence/task` is no longer called by the Worker app.
- Failed uploads (network loss or 503) are queued and shown as Failed with Retry upload. 409 is kept as a conflict.
- Tests: `client/tests/unit/offline-sync-core.test.mjs` (9, run in CI as `test:unit`).

Still NOT DONE (client has no code for these): Supervisor review and reject dialog, account page, demo panel, browser checks at 390 px and 1280 px for Worker and Supervisor screens, end-to-end workflow test, whole-app review, README and `.env.example`.

## Supervisor review and demo panel (PRs #67, #68): what was built

- PR #67: `/supervisor/:id/review` (spec screen 11). Start review → checklist (workflow items, default 3) → Approve enabled only when every item is ticked, or Return for correction (dialog: reason ≥3 chars, category, severity, 1–168 h, default 72 h, assignee is the current task assignee). Own evidence is blocked. Unit tests: `client/tests/unit/review-rules.test.mjs`.
- PR #68: Admin demo panel on the Admin dashboard. Uses `/demo/state`, `/demo/offline`, `/demo/advance-time` (24 h), `/demo/fail-next-upload`, `/demo/reset`. Renders nothing when the server returns 404 (demo tools off). The account page already exists (`ProfileSettings`, `PasswordSettings`) and is not re-checked in a browser.
- Not verified: browser layout at 390 px and 1280 px for these screens (no Chrome in sandbox); end-to-end test; whole-app review; README and `.env.example`.

## Earlier session status (branch arena/4da60e2d-y-is-this-project): NOT COMPLETE

Done: Admin screens (earlier PRs), Officer dashboard (PR #52), Officer create-task (PR #54).
Not done, in the order of the user's plan:
1. Remaining Officer screens (issue and evidence views reached from the dashboard) to check against the contract. Task detail controls are done (PR #56). Issue centre is done (PR #58), except reassign test gap. Next exact step: Worker evidence upload. Add the offline and failed-upload gates to `POST /tasks/:ref/evidence`, accept `photos` (array) and `location`, add DB tests for both, then move `EvidenceUpload.jsx` from `POST /evidence` to it and keep the browser offline and retry steps passing. Then check the Worker task list and offline sync at both widths. Old note: open the Officer issue centre (`/issues`, `IssueCenter.jsx`) at 390 px and 1280 px, list each control and its contract route (`POST /issues/:ref/...`, `POST /issues/:ref/resolve`, escalations), and add a browser block for any dead button or missing empty/error state.
2. Worker screens (online and offline, retry), Supervisor screens, Account page and demo panel.
4. Full end-to-end workflow test in HTTP and mock mode, then the whole-app review (every bug with a test), then README and `.env.example`.
Not verified in this session: DB-gated tests run only in CI (no MongoDB in the sandbox). Atlas and Vercel/Render deployment are the user's; nothing here is marked deployed. Creating a `develop` branch was not possible in an earlier pinned session, so none is claimed.

## Outstanding (in order)

1. ~~Module 2, evidence and GridFS~~ (done, see the module 2 section). Previous notes kept for reference: `POST /evidence/validate` (pre-check of rules, no write). `GET /photos/:photoId` returns `{ dataUrl, ... }`. Move photo storage from `server/middleware/upload.js` (multer on disk, files in `server/uploads/`) to GridFS. Affected code: `evidence.controller.js` (`submitEvidence`, `getEvidenceFile`), `correctiveEvidence.controller.js`, `taskReview.controller.js` (`submitTaskEvidence`), the tests in `report-and-upload.test.js` and `auth-scope-issue.test.js`. Then accept `photos` (array) per contract, keeping the single `photo` field working. Add DB tests for each.
2. ~~Module 3~~ (done, see the module 3 section). Previous notes kept: `POST /issues/:ref/comments|corrective-actions|reassign|resolve`, `GET /corrective-actions`, `GET /corrective-actions/:ref`, `POST /grievances`. Keep the legacy `/issues/:id/*` routes until the UI moves.
3. ~~Module 4~~ (done, see the module 4 section).
4. ~~Module 6~~ (done, see the module 6 section).
5. ~~Module 7~~ (done, see the module 7 section).
6. ~~Module 8~~ (done, see the module 8 section).
7. ~~Module 9~~ (done, see the module 9 section).
8. Module 10: adapters in `src/services/http/adapters.js` for every contract path, and the client screens for module 1 (they still call the legacy `/status`, `/advance` routes and the old evidence decision route).
9. Module 11: README (run, test, seed, CI replica set).

## Not verified / not in scope now

- **Browser step: repaired (PR #45, merged at `6af1b3f`).** Root cause: `permission-matrix.browser.mjs` read fixtures created by `auth-scope-issue.test.js`. Five later integration suites clean up every task on the shared `JJM` scheme, so `Own task` was gone and the Worker list was empty. The only 500 in the CI log was the test's own simulated dashboard failure. Fix: `client/tests/e2e/browser-fixtures.mjs` wipes the isolated `_test` database and seeds exactly what the journey asserts on. The browser test now uses Mongoose's default connection, because `Counter` (used by `Task`) is bound to it. CI: `KarmaSetu quality gates` and `Server tests (branch)` green on `31bea6d`.
- Browser step is run only in GitHub Actions. This sandbox has no MongoDB, Chrome or apt, so the browser test cannot run locally. Fixture documents were validated offline against the real Mongoose schemas.

## Screens session (branch arena/f269c901-y-is-this-project): NOT COMPLETE

Done and merged:
- PR #46 (merged): Admin users screen (spec screen 4). Locked chip, Unlock row action (`POST /users/:id/unlock`), confirmation before Deactivate, load error with Retry. `GET /users` now returns `locked` and `lockedUntil` (the list query did not select `lockedUntil`, so `locked` would always read false; fixed and tested). Tests: `account-lockout.test.js` (list lock flag, unlock, sign-in after unlock) and the browser suite (lock by five wrong passwords, Locked chip, Unlock, cancelled and accepted deactivate, reactivate).
- The browser suite's Admin account flow now accepts the new deactivate confirmation (it had been dismissed silently).

Not done (spec order):
1. Admin screens, remaining:
   - Screen 3 (Admin dashboard): four counters (users, schemes, open tasks, escalations), tasks by scheme, recent activity, audit chain check, and the Add user and New workflow actions. Current page is `client/src/modules/audit/pages/Dashboard.jsx` with nine metrics and no actions.
   - Screen 5 (workflow builder): ordered stage list, settings panel (role, time limit, evidence, approve and reject paths, escalation target), Validate before Publish. Current page `client/src/modules/admin/pages/WorkflowAdmin.jsx` is a raw JSON editor on the legacy `/workflows/:id/versions` route. The builder API (module 7: `GET /workflows/builder`, `POST /workflows/drafts`, `PUT /workflows/draft`, `POST /workflows/validate`, `POST /workflows/publish`) is the target.
2. Officer screens (spec screens 6 and 7: dashboard with clickable counters, create-task form with worker load and evidence-rule panel).
3. Worker screens (8 and 9: tasks, detail, evidence, offline banner, sync queue with Retry, correction request).
4. Supervisor screens (10 and 11: review with checklist, reject dialog).
5. Account page and demo panel.
6. End-to-end workflow in http and mock mode.
7. Review of the whole app, each bug with a test.
8. README and `.env.example`.

Each screen: loading, empty and error states; checked at 390 px and 1280 px; browser tests run in GitHub Actions (sandbox has no Chrome or MongoDB).

Next step: Admin dashboard (screen 3), then the workflow builder (screen 5), each in its own PR with a browser test.

## Admin screens (branch arena/a56dfd0f-y-is-this-project): status

Merged:
- Screen 4, users: PR #46 (Locked chip, Unlock, deactivate confirmation, load Retry).
- Screen 3, Admin overview: PR #48. Four counters (active users, schemes, open tasks, escalated issues), tasks by scheme, recent activity from `GET /audit`, audit chain check from `GET /audit/verify` (tamper-evident wording), Add user and New workflow actions. Loading, empty and error states, each panel with Retry. Browser test checks counters against `/api/dashboard/summary` and the chain badge against `/api/audit/verify`.
- Screen 5, workflow builder: PR #49. Scheme selector, ordered 7-stage list, stage name and time limit, evidence rules, review checklist, Save draft, Validate, Publish (disabled until the current form validates; any edit clears validation). Browser test covers the publish gate, a 201 publish that makes the next version live, and phone width. A browser run found a React crash (server `fieldErrors` are `{ field, message }` objects); fixed and covered.
- Known gap (contract): the builder stores per-stage label and time limit only. Per-stage roles, approve/reject paths and escalation targets from spec screen 5 are not in the module 7 builder contract and are not editable.

Verified on `main` `f470fdd` (after PR #50): `KarmaSetu quality gates` success, including the browser step with the Admin users, overview and workflow builder checks. No repair was needed in the merged code. Officer, Worker, Supervisor, Account and demo work is not started.

## Next steps (NOT COMPLETE)

Still open, in order:
1. Officer screens (spec screens 6 and 7): dashboard with clickable counters that filter the table, task table sorted by urgency, create-task form (worker with current load, supervisor, priority, due date, coordinates, read-only evidence-rules panel, save draft, assign, inline missing-field marks).
2. Worker screens (8 and 9): task list with filter chips, task detail with fixed Add evidence, submit evidence (device-reported location, disabled until rules met), offline banner and Save to queue, sync queue with Queued, Uploading, Failed (Retry), Synced, correction request.
3. Supervisor screens (10 and 11): review with stage stepper, checklist gating approval, reject dialog (reason, category, severity, correction assignee, time limit).
4. Account page and demo panel.
5. End-to-end workflow in http and mock mode.
6. Review of the whole app, each bug with a test.
7. README and `.env.example`.

Each screen: loading, empty and error states; checked at 390 px and 1280 px; browser tests run in GitHub Actions (sandbox has no Chrome or MongoDB).

Next step: Officer dashboard (screen 6), then create task (screen 7), each in its own PR with a browser test.

- Browser testing, Vercel and Render deployment, real Atlas: code and config only, pending the user. Not marked Done.
- `docs/reports/*` still record the older route counts. They are historical reports and were not rewritten.
- Not run in this session: `npm run build` for the client, the browser tests. Run them before the final PR for the whole build.

# KarmaSetu build progress

Branch: `arena/2d6a3f4c-y-is-this-project` (from `main` at `3bbb342`, after PR #34 merged).
Source of truth for routes: `API_CONTRACT.md`. Requirements: `reference-materials/Prompt for the project.txt`.

## How tests run

- **Server tests run in CI on a MongoDB 7 replica set** on every push to this branch: `.github/workflows/server-tests-branch.yml`. The workflow sets `KARMASETU_TEST_MONGO_URI` to `karmasetu_ci_test` (name must end in `_test`) and generates `JWT_SECRET` per run.
- Results are read from the check-run annotations (`Server test totals`, and `Server test failure N` on failure). The raw log is not downloadable from the sandbox.
- Locally there is no MongoDB, so database tests are skipped. Only the CI run counts as proof for them.
- `npm --prefix server test` runs files one at a time (`--test-concurrency=1`), because integration tests share one database.

## Verified in CI (run on the branch head)

Latest green run: **117 tests, 117 pass, 0 fail, 0 skipped** (`Server tests (branch)`, run `51914072436` failed on the fixture, the fixed run is the latest green one).

## Completed

| Module | Change | Evidence |
|---|---|---|
| Villages | `GET /api/villages` from `server/config/villages.js` (Rampur, Sitapur, Devpur). Maps to the `schemes` read grant. | `test/unit/villages.test.js`, CI green |
| Permissions | Matrix stays fail-closed for missing entries (an earlier fallback was reverted after a CI test caught it). | `test/integration/auth-scope-issue.test.js` "missing permission override" |
| SLA lease | Waits for the lease's unique index before claiming it, so a fresh database cannot grant two leases. | CI green (was failing) |
| Lockout | 5 failed sign-ins lock the account for 15 minutes (`server/config/lockout.js`). Locked accounts get 423 and no session. Expired locks reset the count. Success resets the count. Each lock is audited as `auth.lockout`. `publicShape` status shows `locked`. | `test/unit/lockout.test.js`, `test/integration/account-lockout.test.js`, CI green |
| Unlock | `POST /api/users/:id/unlock`, Admin only, clears lock and count, audited as `user.unlock`. | `test/integration/account-lockout.test.js`, CI green |
| Test hygiene | Protected-endpoint inventory count is now 72 (73 mounted method-routes minus login), after adding task assign and start routes. The public QR route is excluded from it, as in the matrix test. Fixture for task reassignment records the initial assignment, as `createTask` does. | CI green |
| CI | Replica-set workflow, annotations for failures and totals. Trigger already covers `arena/**`. | `.github/workflows/server-tests-branch.yml` |
| Task codes | `Task.code` is `KS-####`, unique and sparse, assigned on create from `Counter` (`server/models/Counter.js`, atomic named sequence, base 1000). `findTaskByRef` accepts an ObjectId or a `KS-` code (case-insensitive). | `test/integration/task-lifecycle.test.js`, CI green |
| Assign | `POST /api/tasks/:ref/assign` (Officer, Admin). Target must be an active Supervisor or Worker, scheme enabled, same jurisdiction. Only allowed while status is `assigned`. Appends `assignmentHistory`, audits `task.assign`, notifies new and previous assignee. | `test/integration/task-lifecycle.test.js`, CI green |
| Start | `POST /api/tasks/:ref/start` (Supervisor, Worker, Officer, Admin). Only the assigned user can start a Supervisor or Worker task. Uses the pinned workflow, sets `in_progress`, audits `task.status.update`. Old `PATCH` status route now delegates here and accepts only `in_progress`. | `test/integration/task-lifecycle.test.js`, CI green |

## Outstanding (in order)

1. **Task lifecycle on contract semantics.** One shared engine in `server/services/taskLifecycle.js`. Done: `assign`, `start` (above). Still to do: `POST /tasks/:ref/review/start|review/approve|review/reject|verification/verify|verification/reject|close|evidence` and `GET /tasks/:ref/verification|close-checklist|closure-record|closure-record.csv|closure-record.pdf|evidence|evidence-rules|audit`. Old `advanceTask` and `/status` and `/advance` routes are kept because these still call them: root `src/services/http/adapters.js` (lines ~711, ~921), `client/src/modules/tasks/pages/SupervisorDashboard.jsx:119`, `client/src/modules/tasks/pages/TaskDetail.jsx:58,68`, `server/test/integration/auth-scope-issue.test.js`. Remove them only after those callers move.
2. **Evidence and GridFS.** `POST /evidence/validate`, `GET /photos/:photoId`. Photos currently use multer on disk (`server/middleware/upload.js`). Move to GridFS.
3. **Review, issues, corrective actions.** `POST /issues/:ref/{comments,corrective-actions,reassign,resolve}`, `GET /corrective-actions`, `GET /corrective-actions/:ref`, `POST /grievances`. Current paths: `/issues/corrective-actions/...`.
4. **SLA and escalations.** `GET /escalations`, `POST /escalations/:id/resolve`.
5. **Verification and closure** (contract `close-checklist`, `closure-record*`; part of item 1 above).
6. **Audit, reports, notifications.** `GET /audit/verify`, `GET /tasks/:ref/audit`, `GET /reports/summary|admin-overview|export.csv|export.pdf`. Notifications: contract uses `POST /notifications/:id/read` and `POST /notifications/read-all`; server uses `PATCH`.
7. **Workflow builder.** `GET /workflows/builder`, `POST /workflows/drafts`, `PUT /workflows/draft`, `POST /workflows/validate`, `POST /workflows/publish`.
8. **Offline sync and drafts.** `GET /sync/queue`, `POST /sync/queue/:id/retry`, `POST /sync/queue/sync`, `GET|PUT /drafts/:key`, `POST /drafts/:key/discard`.
9. **Demo routes.** `GET /demo/state`, `POST /demo/offline`, `POST /demo/advance-time`, `POST /demo/fail-next-upload`, `POST /demo/reset`.
10. **Adapters.** `src/services/http/adapters.js` must call the contract paths once the server routes exist.
11. **README** for run, test and seed, including the CI replica-set setup.

## Latest changes (branch `arena/2d6a3f4c-y-is-this-project`)

- **Task codes and assign/start routes** are in CI (see Completed).
- **CI failure fixed:** the lifecycle test used scheme code `TLC`, which is not in the enum (`VBGRAMG`, `JJM`, `SBMG`). It now uses `VBGRAMG`.
- **Inventory guard** `auth-scope-issue.test.js` count moved 70 to 72 for the two new routes.
- **Not yet done in this module:** review, verification, closure, evidence routes and the contract `GET` views. Module 1 is Partial.

## Earlier changes (branch `arena/16c0fb89-y-is-this-project`, PR #34 merged)

- **Browser failure (PR #33) root cause:** not a login 500. The CI log's "500" is the browser test's own simulated dashboard failure (`client/tests/e2e/permission-matrix.browser.mjs`). The real failure was the Admin permission matrix page, which hard-coded a resource list without `me`, so the test waiting for the "Me" heading timed out. The page now takes its resource rows from the server response.
- **Reproduction test:** `server/test/unit/permission-matrix-shape.test.js` asserts every role exposes every server resource, including `me`.
- **Checks:** PR #34 `KarmaSetu quality gates` (including browser tests): success. Server suite on this branch: 111 pass, 0 fail, 0 skipped.
- **PR #33** was already merged (merge commit `3f31718`) before this turn, so it could not be kept open.
- **CI trigger:** the server-tests workflow now runs on every `arena/**` branch.

## Not started in this turn

- Review, verification, closure, evidence routes (item 1, remaining part). Modules 2 to 11 are not started.

## Not verified / not in scope now

- Deployment (Vercel, Render) and Atlas integration: pending, for you.
- `docs/reports/*` still record the older route counts (56/57). They are historical reports and were not rewritten.

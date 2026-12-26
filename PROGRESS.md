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
| 2 | Evidence and GridFS: `POST /evidence/validate`, `GET /photos/:photoId`, photos to GridFS | **Not started.** Next. |
| 3 | Issues and corrective actions (`POST /issues/:ref/...`, `GET /corrective-actions/:ref`, `POST /grievances`) | Partial. Legacy `/issues/:id/*` routes exist, contract `:ref` routes do not. |
| 4 | SLA and escalations (`GET /escalations`, `POST /escalations/:id/resolve`) | Missing. |
| 5 | Verification and closure | Done as part of module 1. |
| 6 | Audit, reports, notifications (`GET /audit/verify`, `GET /tasks/:ref/audit`, `GET /reports/*`, notification `POST .../read`) | Partial. |
| 7 | Workflow builder (`GET /workflows/builder`, drafts, validate, publish) | Partial (legacy workflow routes exist). |
| 8 | Offline sync and drafts (`/sync/queue*`, `/drafts/:key*`) | Missing. |
| 9 | Demo routes (`/demo/state|offline|advance-time|fail-next-upload|reset`) | Missing. |
| 10 | Frontend HTTP adapters matching the contract | Missing for module 1 routes. |
| 11 | README (run, test, seed, CI replica set) | Missing. |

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

## Outstanding (in order)

1. **Module 2, evidence and GridFS (next).** `POST /evidence/validate` (pre-check of rules, no write). `GET /photos/:photoId` returns `{ dataUrl, ... }`. Move photo storage from `server/middleware/upload.js` (multer on disk, files in `server/uploads/`) to GridFS. Affected code: `evidence.controller.js` (`submitEvidence`, `getEvidenceFile`), `correctiveEvidence.controller.js`, `taskReview.controller.js` (`submitTaskEvidence`), the tests in `report-and-upload.test.js` and `auth-scope-issue.test.js`. Then accept `photos` (array) per contract, keeping the single `photo` field working. Add DB tests for each.
2. Module 3: `POST /issues/:ref/comments|corrective-actions|reassign|resolve`, `GET /corrective-actions`, `GET /corrective-actions/:ref`, `POST /grievances`. Keep the legacy `/issues/:id/*` routes until the UI moves.
3. Module 4: escalations (`GET /escalations`, `POST /escalations/:id/resolve`). The SLA monitor exists in `server/services/slaMonitor.js`.
4. Module 6: `GET /audit/verify`, `GET /tasks/:ref/audit`, `GET /reports/summary|admin-overview|export.csv|export.pdf`, notifications `POST /notifications/:id/read` and `POST /notifications/read-all` (contract uses POST; server uses PATCH today).
5. Module 7: workflow builder endpoints.
6. Module 8: offline sync and drafts.
7. Module 9: demo routes.
8. Module 10: adapters in `src/services/http/adapters.js` for every contract path, and the client screens for module 1 (they still call the legacy `/status`, `/advance` routes and the old evidence decision route).
9. Module 11: README (run, test, seed, CI replica set).

## Not verified / not in scope now

- Browser testing, Vercel and Render deployment, real Atlas: code and config only, pending the user. Not marked Done.
- `docs/reports/*` still record the older route counts. They are historical reports and were not rewritten.
- Not run in this session: `npm run build` for the client, the browser tests. Run them before the final PR for the whole build.

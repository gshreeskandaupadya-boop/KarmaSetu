# KarmaSetu — Existing Test and Verification Report

**Audited checkout:** `4e8006a97fe1d6094e6be41edf4347434e4bfd73` on `arena/aebb8278-y-is-this-project` (PR #14 merge SHA). **Audit-only:** no application/test/config changes; only audit reports are added.

## Executive verification result

Two different evidence sources must not be conflated:

1. **Exact-commit CI:** GitHub Actions run [48965395681](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48965395681) ran on exact merge commit `4e8006a97fe1d6094e6be41edf4347434e4bfd73` and concluded **SUCCESS**. Job metadata shows successful `npm ci` root/server/client, server syntax check, server test step, client build, Chromium E2E step, server production audit, and client audit. The workflow defines MongoDB 7 with `KARMASETU_TEST_MONGO_URI=mongodb://127.0.0.1:27017/karmasetu_test`; browser fixtures assert their URI ends in `_test`.
2. **Local audit attempt:** no `node_modules` existed and no packages were installed (per audit-only constraint). Local syntax checks pass, but `npm test` failed to load missing dependencies and skipped DB-gated tests; `npm run build` failed because `vite` is absent. These local failures are **environment-blocked, not passing tests and not evidence of a source defect**.

GitHub’s log endpoint returned EOF when `gh run view 48965395681 --log` was attempted. Therefore exact CI TAP count and test-level CI stdout cannot be substantiated from this checkout; we report only the CI step's successful conclusion. Green CI does not imply every feature is tested.

## Test inventory in repository

Scripts and tooling:

- Root `package.json`: `npm run dev`, `dev:server`, `dev:client`, `seed`; no root test/lint/build script.
- `server/package.json`: `npm test` → `node --test test/**/*.test.js`; `npm run check` → Node syntax check over server `.js`; Supertest is dev dependency.
- `client/package.json`: `npm run build`; `npm run test:e2e` → `node tests/e2e/permission-matrix.browser.mjs`; Playwright **core** uses system-installed Chromium in CI.
- `.github/workflows/ci.yml`: Node 22, MongoDB 7 service, clean root/server/client installs, server syntax, server tests, production build, Chromium E2E, server `npm audit --omit=dev`, client `npm audit`. No coverage threshold, deploy workflow, load/security scanner, React Testing Library/Vitest/Jest, or separate API contract test job.

Files:

- `server/test/integration/auth-scope-issue.test.js` — 25 MongoDB-gated API/integration scenarios.
- `server/test/integration/demo-seed.test.js` — 3 seeder safety/integration scenarios (one DB-gated).
- `server/test/unit/foundation.test.js` — 16 named tests; despite filename it imports Mongoose-backed modules, so without installed dependencies its file cannot execute.
- `server/test/unit/report-and-upload.test.js` — 4 tests, also imports Mongoose-backed services.
- `client/tests/e2e/permission-matrix.browser.mjs` — one sequential browser journey; not a set of isolated frontend component tests.

**Defined test cases:** 48 (25 + 3 + 16 + 4). This is source inventory, not CI executed count. Current CI test step succeeded; exact CI passed/skipped totals are unavailable because logs could not be downloaded.

## Exact local execution results in this audit

Commands were run on the audited code; no package installation was performed.

| Command | Result | Exact interpretation |
|---|---|---|
| `npm --prefix server run check` | **PASS** | Node parsed all server `.js` files using the checked-in script. This is syntax only. |
| `node --check client/tests/e2e/permission-matrix.browser.mjs` | **PASS** | Script parses; no browser ran. |
| `npm --prefix server test` | **FAIL / BLOCKED BY ENVIRONMENT** | Exit 1; TAP discovered 30 top-level entries in this dependency-less partial run: **0 passed, 4 failed, 26 skipped**. The two seeder subprocess assertions failed because `dotenv` was missing; the `foundation.test.js` and `report-and-upload.test.js` test files failed to load because `mongoose` was missing. The 26 explicitly DB-gated cases skipped. This does not establish product test failures; it also does not verify the tests that could not load. |
| `npm --prefix client run build` | **FAIL / BLOCKED BY ENVIRONMENT** | Exit 127: `vite: not found`; no client build occurred locally. |
| `npm audit` local | **NOT RUN** | No local package install; rely on the successful CI audit steps for this commit. |
| Browser E2E local | **NOT RUN** | No Playwright package installation/browser setup in local workspace; exact CI browser step passed. |
| Manual checklist | **NOT EXECUTED** | `docs/manual-test-checklist.md` is a plan/checklist, not completion evidence. |
| Performance/load, penetration, backup/restore, deployment | **NOT RUN** | No harness/production environment exists in this repo/checkout. |

The worktree was clean before report creation. Audit-report edits do not change the application code tested by the exact-merge CI run.

## CI evidence and limits

### Exact current application commit

Run 48965395681 applies to merge SHA `4e8006a97fe1d6094e6be41edf4347434e4bfd73` and succeeded. Retrieved job metadata listed all configured workflow steps as success, including:

1. Root/server/client `npm ci`.
2. `npm --prefix server run check`.
3. `npm --prefix server test` with CI MongoDB service and `_test` URI.
4. `npm --prefix client run build`.
5. `npm --prefix client run test:e2e` with Chrome/Chromium.
6. `npm --prefix server audit --omit=dev`.
7. `npm --prefix client audit`.

The same application code had previously passed PR run 48945309258 on the preceding feature-branch commit `0482fb6c14f2b5d344f42551e282997ca52ecf49`; exact audited merge commit is better evidence. Logs/artifacts returned EOF, preventing TAP counts, exact vulnerability totals from that CI run, browser stdout and CI skipped counts. Do not infer they were zero skips just from green status; the job configured the `_test` URI, and the DB suite's `canRun` guards are intended to execute under that env, but individual CI skip metadata was unavailable.

### Browser coverage actually encoded in the E2E file

The script starts API/production preview, connects fixtures only to URI ending `_test`, and asserts:

- Invalid Admin login gives generic error, remains on login, stores no token; valid roles can log in and land on role-specific screens.
- Admin sees a matrix of four roles × 14 resources × four actions, saves/reloads changes, confirms audit row, and checks effect on Worker APIs.
- Worker assigned-task list omits foreign task; API denies foreign task/evidence/issue access; Officer scope negatives; scoped reports omit foreign fixture content.
- Non-Admin roles cannot see/use Permission Matrix or self-promote via user API.
- Admin global account creation (no artificial scheme), safe returned user shape, edit, activate/deactivate, list pagination.
- Own profile update persists through `/api/auth/me`.
- Password rotation invalidates current session, supports new-password login, rotates synthetic fixture password back, and explicitly logs out; local token is cleared and API rejects anonymous `/auth/me`.

Not exercised by this E2E: general task creation/assignment/start; photo upload/binary view/approval; full issue/escalation/corrective-action lifecycle; offline IndexedDB operation/sync/conflict; every endpoint × role × scope; responsive/accessibility; report downloads; browser server-error and DB-outage behavior.

## Test names and coverage map

The list below is the source-level test inventory. Except where marked otherwise, CI run 48965395681's server-test step passed, but the exact per-test TAP output could not be recovered. The local run skipped/failed due to missing dependencies, so local execution did **not** pass these cases.

### MongoDB/API integration cases (`auth-scope-issue.test.js`)

All 25 cases use `skip: !canRun` and require the isolated integration DB. CI server-test step passed; local run skipped them.

1. `API requires authentication and rejects invalid bearer tokens` — auth middleware.
2. `unknown email and wrong password use the same authentication error` — login enumeration behavior.
3. `login preserves provider-significant dots and plus-addressing in account email` — normalization regression.
4. `login and profile return a safe live-user projection and persist JWT session claims` — session/user response.
5. `logout revokes only the presented session and expired JWTs are rejected` — logout/expiry.
6. `Worker task listing is assignment-scoped and IDOR detail access is denied` — Worker task scope.
7. `assigned Worker cannot cross scheme boundaries through tasks, evidence, issues, or reports` — cross-scheme reads.
8. `Worker can report an issue for own assignment but cannot use another task ID` — issue ownership.
9. `issue search and pagination stay within the caller task scope` — issue filters/page boundaries.
10. `SLA and escalation exports include only records in the worker task scope` — export scope.
11. `issue assignment is limited to active staff in the task scheme and jurisdiction` — assignee eligibility.
12. `evidence discrepancy flag is role-gated, auditable, and cannot be duplicated` — review flag permissions/audit/dedupe.
13. `scheme catalogue edits are Admin-only, audited, and retain fixed scheme codes` — scheme update.
14. `scheme deactivation is blocked while an active workflow or open assignment exists` — deactivation safeguard.
15. `final task transition follows the pinned workflow and persists closed status` — final workflow/task state.
16. `shared login failure throttle blocks repeated failures across requests` — throttle persistence.
17. `login throttle atomically limits concurrent failures to the configured window maximum` — concurrency reservation.
18. `successful login releases its throttle reservation without erasing prior failures` — throttle release semantics.
19. `password change validates the current secret and revokes active sessions` — password/session lifecycle.
20. `user can update only their own display name` — self-profile allowlist.
21. `SLA monitor lease serializes replicas and permits safe expiry takeover` — scheduler lease, not overdue processing.
22. `permission matrix persists Admin changes and denies all non-admin roles without bypassing route gates` — DB-backed matrix.
23. `Admin can create a system-wide Admin without a scheme assignment; scoped roles require one` — provisioning/scope constraints.
24. `Admin activation and deactivation update persisted state and revoke old sessions` — account lifecycle.
25. `Admin can edit scoped user details; non-admin edits and last-admin demotion are rejected` — Admin edit authorization/safety.

### Seeder tests (`demo-seed.test.js`)

1. `demo seed refuses remote MongoDB hosts before making a network connection` — **local attempted but failed** because child process could not load `dotenv`; CI test step passed.
2. `demo seed refuses production mode before connecting to MongoDB` — **local attempted but failed** for same missing `dotenv`; CI passed step.
3. `safe demo seed creates linked synthetic fixtures and refuses unsafe/repeated runs` — DB-gated; **local skipped**, CI server-test step passed.

### Unit/pure-function tests (`foundation.test.js`)

The file failed to load locally due missing `mongoose`; none of these local cases ran. Current CI test step passed.

1. `audit hash is stable for semantically identical payload key order`
2. `audit hash binds sequence, actor, payload, timestamp, and previous link`
3. `canonical payload sorts object keys recursively and preserves array order`
4. `login throttle derives a privacy-preserving fixed-window identity`
5. `workflow validation rejects missing, duplicate, and unknown stages/transitions`
6. `each seeded scheme has a valid independent task and issue workflow`
7. `issue transition authorization comes from workflow config`
8. `non-admin scope denies missing scheme grants and cross-jurisdiction task IDs`
9. `permission matrix validates role/resource/action entries and never locks Admin out of its controls`
10. `User schema constrains account identity, role, password hash, and jurisdiction fields`
11. `server security configuration rejects missing/placeholder secrets and ambiguous JWT lifetimes`
12. `CORS permits exact production origins and denies development wildcard origins in production`
13. `login email normalization matches account creation without provider-specific rewriting`
14. `demo seeder requires a dedicated _demo database and a strong local password`
15. `demo seeder refuses production mode, remote MongoDB hosts, invalid URIs, and database-name mismatch`
16. `worker and supervisor task access is limited to the assigned account`

### Unit tests (`report-and-upload.test.js`)

The file failed to load locally due missing `mongoose`; none of these local cases ran. Current CI test step passed.

1. `CSV export quotes fields and neutralizes spreadsheet formulas`
2. `PDF output starts with a valid PDF header and includes report content`
3. `report columns are defined for tasks, issues, SLA, escalations, and audit`
4. `server file signature validation distinguishes genuine JPEG/PNG headers`

### Frontend/browser tests

One E2E entry point only: `client/tests/e2e/permission-matrix.browser.mjs` (script `npm run test:e2e`). CI Chromium step passed on exact merge commit. Local `node --check` passed, but local execution did not run. No RTL/Vitest/Jest component tests were found.

## Coverage gaps and blocked verification

- Local dependency absence blocked local module loading and browser build; no package install was attempted. Recovery: in a controlled environment run clean `npm ci`, `npm --prefix server ci`, `npm --prefix client ci`, then use a disposable MongoDB 7 URI ending `_test`; do not point at production or reuse `_demo`.
- Local tests cannot be described as 26/26 pass: 26 skipped; 4 failures due missing dependencies; 0 passed in that incomplete run.
- Exact CI counts are blocked by GitHub log host EOF. CI's green step establishes successful process exit, not an exact number of passed assertions or zero skips.
- No test suite exercises every frontend page, full task lifecycle, every HTTP route/role/scope combination, uploads end-to-end, offline sync/conflict, all notification triggers, DB failure/transaction rollback, production headers, or external service behavior.
- There is no performance, penetration, accessibility, backup/restore, production deployment, or disaster recovery evidence.

## Existing documentation contradictions to correct after owner review

These files are preserved unchanged by this audit. They describe historical states and should not be mistaken for exact-merge verification:

- `README.md` still says database-backed integration and browser E2E tests have not run, says no browser E2E harness exists, and describes the permission matrix integration test as unverified. Exact merge commit run 48965395681 has green server-test and browser-E2E job steps, and `client/tests/e2e/permission-matrix.browser.mjs` exists. The E2E scope is still narrow, so update the statements precisely rather than claiming all features passed.
- `docs/deployment.md` similarly says full DB integration/browser E2E have not been run, which is stale relative to the successful exact-commit CI job. It is correct that production setup, security headers, backups and deployment testing remain outstanding.
- `docs/reports/08-complete-feature-inventory-and-gap-audit.md`, reports 09–15, and the requirements traceability matrix contain snapshots from earlier branches/runs. Retain their history, but treat the exact-SHA CI metadata in this report as newer run evidence. Several earlier reports intentionally preserve old status vocabulary and incomplete status; do not rewrite historical claims as if they referred to current commit.
- `docs/architecture/architecture-and-phase-plan.md` is a proposed target architecture/old phase plan, not an accurate inventory of every current file. Its prescribed Jest/RTL/mongodb-memory-server suite is not the implemented test stack.

## Required next test actions after audit approval

1. Resolve missing local dependencies only after owner authorizes normal project setup; do not treat that as an audit change. In clean environment, record complete TAP and E2E logs/artifacts.
2. Keep CI database isolation to `_test`; publish test summary and artifacts in durable GitHub workflow results so counts are reviewable.
3. Add the broad role × route × scope matrix and full lifecycle E2E before accepting authorization/workflow features.
4. Add upload, offline/conflict, notification, SLA, export, outage, and responsive/accessibility suites according to report 18.
5. Run security/load/deployment/backup tests only against approved isolated/staging infrastructure, never production data.

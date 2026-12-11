# KarmaSetu — Increment Report 04: MongoDB Integration-Test Foundation

**Date:** 2026-12-11 UTC
**Scope:** Add a guarded disposable-DB HTTP integration suite and run it in CI
**Verdict:** **PASS WITH KNOWN NON-BLOCKING COVERAGE GAPS**

## A. Work completed

- Added five Supertest integration scenarios: unauthenticated/invalid bearer rejection; generic 401 for unknown email vs wrong password; safe profile projection; Worker assignment-scoped listing plus foreign-task IDOR denial; Worker issue creation for own task plus denial for another user's task.
- Added MongoDB 7 service to GitHub Actions and a test-only JWT secret/URI. The normal unit and build gates remain in the same CI job.
- Integration setup is explicitly opt-in through `KARMASETU_TEST_MONGO_URI`. It refuses a database name not ending `_test`, then clears only that database's collections.
- Updated manual test guidance and the RTM with the scenarios covered and the distinction between local skip and CI execution.

## B. Technical decisions

- Used `supertest` as a server-only dev dependency; no runtime dependency or frontend stack change.
- The tests use the real Express app, MongoDB models, bcrypt login path, JWT/session middleware, scope checks, and issue controller instead of mocked controllers.
- CI supplies MongoDB in a service container. Local environments without a dedicated test database report integration cases as skipped rather than silently passing them.
- The test URI guard requires a `_test` database suffix to reduce the risk of clearing a development or production database.

## C/D. Testing performed and results

| Test ID | Expected | Actual | Result | Evidence |
|---|---|---|---|---|
| INC04-01 | Server syntax checks pass | `npm --prefix server run check` passes | PASS | command output |
| INC04-02 | Unit tests remain green | 12 passed, 0 failed | PASS | `npm --prefix server test` |
| INC04-03 | Integration tests exercise live MongoDB | Local run skipped 5 cases without a test URI; GitHub Actions run 48739403599 executed the suite with MongoDB 7 and the test step passed | PASS in CI / BLOCKED locally | workflow run and test step |
| INC04-08 | Full CI quality-gate workflow passes with MongoDB service | GitHub Actions run 48739403599 completed successfully, including clean installs, syntax, server tests, client build and audits | PASS | https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48739403599 |
| INC04-04 | Client production build succeeds | Vite 6.4.6 built 138 modules | PASS | `npm --prefix client run build` |
| INC04-05 | Package audits clean | Server and client audits report 0 vulnerabilities | PASS | command output |
| INC04-06 | Patch whitespace clean | `git diff --check` passes | PASS | command output |
| INC04-07 | GitHub Actions Mongo service integration run | Main-branch workflow completed successfully after PR #5 merge | PASS | [run 48739403599](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48739403599) |

An initial client build attempt reported `vite: not found` because client `node_modules` was absent in this fresh branch workspace. `npm --prefix client ci` restored locked dependencies, after which the production build passed.

## E. Defects and risks

- **Medium, unresolved:** the CI MongoDB-backed tests passed, but cover representative auth/scope/issue paths rather than the complete role matrix or lifecycle, file upload, transaction, audit concurrency or notification persistence.
- GitHub Actions emitted a non-blocking warning that checkout/setup-node v4 actions are being forced to Node.js 24 because Node.js 20 is deprecated; consider upgrading action major versions in a follow-up.
- No dependency advisories were reported after adding Supertest.

## F. Remaining work

- Expand integration coverage to task create/edit/reassign, evidence validation/upload, workflow version pinning, issue escalation/corrective action/verification, notification persistence, reports, audit tamper/concurrency, and DB failure handling.
- Review CI logs when available; GitHub Actions reports the workflow and test step successful, but log download returned an EOF in this session.
- Add browser E2E and offline IndexedDB tests; test production-like transaction/outbox behavior separately.

## G. Engineering verdict

**PASS WITH KNOWN NON-BLOCKING COVERAGE GAPS.** The integration suite and CI database service are implemented, and the complete CI quality-gate workflow—including the MongoDB-backed test command—passed on `main` (run 48739403599). These representative assertions are not full lifecycle verification; requirements remain IN PROGRESS where broader scenarios are outstanding.

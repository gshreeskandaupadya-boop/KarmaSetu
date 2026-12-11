# KarmaSetu — Increment Report 04: MongoDB Integration-Test Foundation

**Date:** 2026-12-11 UTC
**Scope:** Add a guarded disposable-DB HTTP integration suite and run it in CI
**Verdict:** **PASS WITH KNOWN BLOCKED INTEGRATION EXECUTION**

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
| INC04-03 | Integration tests exercise live MongoDB | 5 tests discovered but skipped because `KARMASETU_TEST_MONGO_URI` is not available in this sandbox | BLOCKED locally | test output; no local MongoDB |
| INC04-04 | Client production build succeeds | Vite 6.4.6 built 138 modules | PASS | `npm --prefix client run build` |
| INC04-05 | Package audits clean | Server and client audits report 0 vulnerabilities | PASS | command output |
| INC04-06 | Patch whitespace clean | `git diff --check` passes | PASS | command output |
| INC04-07 | GitHub Actions Mongo service integration run | Workflow configured but no run triggered from this unpushed working state | NOT RUN | `.github/workflows/ci.yml` |

An initial client build attempt reported `vite: not found` because client `node_modules` was absent in this fresh branch workspace. `npm --prefix client ci` restored locked dependencies, after which the production build passed.

## E. Defects and risks

- **High, unresolved:** MongoDB-backed tests have not actually executed in this sandbox. Their assertions and DB lifecycle still require a real CI run and review of its logs.
- **Medium, unresolved:** test suite covers representative auth/scope/issue paths, not the complete role matrix or lifecycle, file upload, transaction, audit concurrency or notification persistence.
- No dependency advisories were reported after adding Supertest.

## F. Remaining work

- Trigger CI by pushing this branch/PR and confirm Mongo service health and all five integration assertions pass; fix any test/application defects found.
- Expand integration coverage to task create/edit/reassign, evidence validation/upload, workflow version pinning, issue escalation/corrective action/verification, notification persistence, reports, audit tamper/concurrency, and DB failure handling.
- Add browser E2E and offline IndexedDB tests; test production-like transaction/outbox behavior separately.

## G. Engineering verdict

**PASS WITH KNOWN BLOCKED INTEGRATION EXECUTION.** The integration suite and CI database service are implemented. Because the MongoDB tests were skipped locally and CI has not yet run on this increment, no database-backed scenario is marked tested or verified.

# Phase III Test Execution Report

**Status:** Partial local verification; full test campaign not complete.  
**Date:** 2026-12-11 (UTC)  
**Branch/commit:** `arena/0ff56e71-y-is-this-project` / `81449dc`.

## Local results

| Check | Result | Evidence / limits |
|---|---|---|
| Server syntax (`npm --prefix server run check`) | PASS | All server JavaScript files passed `node --check`. |
| Server tests (`npm --prefix server test`) | 13 PASS, 0 FAIL, 17 SKIP | 30 discovered tests; 17 MongoDB integration cases were skipped because `KARMASETU_TEST_MONGO_URI` was not set. Skips are not passes. |
| Client production build | PASS | Vite transformed 141 modules and emitted production bundles. |
| Server app load | PASS | Express application required successfully. |
| Server dependency audit (`--omit=dev`) | PASS | 0 vulnerabilities reported. |
| Client dependency audit | PASS | 0 vulnerabilities reported. |
| `git diff --check` | PASS | No whitespace errors in the checked workspace state. |
| Browser/E2E/accessibility/load tests | NOT RUN | Playwright/browser harness and representative performance dataset were unavailable/not run. |

The latest local test run includes unit tests for scoped report columns and formatting. Database-backed assertions for report scope, account editing, issue routing, rate limiting, and distributed SLA lease behavior have not run locally.

## GitHub Actions evidence and unresolved failure

- Historical run [48769599805](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48769599805) succeeded on merged commit `1f2c274` before this continuation. It does not validate the current branch changes.
- PR run [48779419591](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48779419591) failed at `npm --prefix server test` on commit `0b18f5b`.
- PR run [48779718281](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48779718281) failed at `npm --prefix server test` on commit `998ac4f`.
- PR run [48779909859](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48779909859) failed at `npm --prefix server test` on commit `81449dc`, which included the email-regex correction and SLA/report additions.
- Actions metadata confirmed the failing step, but not the individual assertion. Retrieval of failed logs returned EOF from the Actions log receiver. These failures are unresolved; no root cause is asserted. The email-regex correction and regression assertion were added in `998ac4f`; subsequent runs still failed, so that correction is not established as the cause or resolution.
- Current documentation commit `0357827` has no successful current-head CI evidence. A workflow-dispatch attempt was denied with HTTP 403 `Resource not accessible by integration`. The CI workflow now prints the complete server test log to the step summary and uploads it as an artifact, to make the next failure diagnosable; this workflow change itself awaits CI validation.

## Test defects, product defects, and external constraints

- **Product issue identified and fixed locally:** Admin email validation used an over-escaped regular expression. A database integration assertion now exercises an email change. The fix is unverified in MongoDB CI.
- **Product behavior not yet verified:** the integration assertions for profile changes, Admin edits, role/session effects, scoped exports, and distributed lease handling.
- **Environment constraint:** no local MongoDB service or Docker daemon was available, and `KARMASETU_TEST_MONGO_URI` was unset; integration tests therefore skipped.
- **External/authorization constraint:** workflow dispatch returned HTTP 403. The CI integration must be run on an authorized PR event or by restoring the required repository integration capability.
- **No tests were removed or weakened.**

## Required next test campaign

1. Obtain successful CI execution on the latest branch commit using isolated MongoDB 7 and inspect complete logs.
2. Fix any failing assertions or product defects without changing expected behavior merely to make tests pass.
3. Run scope-negative and positive tests for role/scheme/jurisdiction access, issue lifecycle, profile/Admin editing, reports, and SLA lease takeover.
4. Run browser journeys for Officer → Worker → evidence → review → issue/SLA/escalation → corrective action/rework → authorized closure → audit/notification/dashboard/report.
5. Add accessibility and performance evidence, then rerun all gates and record exact run IDs/commit SHA.


## Historical execution addendum — 2026-12-11 UTC (superseded by the latest results below)

**Current branch/HEAD:** `arena/680777ce-y-is-this-project` / `e02ab0212eaf63d50e3ddb969543c83b0c7c1fe5`. The prior historical CI narrative above is superseded for current status by run [48784954697](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48784954697), which failed during `Run server tests`; client build and audits were skipped. `gh run view --log-failed` and artifact download both returned EOF, so the exact failing assertion/setup issue is still UNKNOWN.

| Check | Result | Evidence / limits |
|---|---|---|
| Server syntax | PASS | `npm run check` completed on current workspace. |
| Server tests | 15 PASS / 0 FAIL / 18 SKIP | `npm test`; every skip is MongoDB-backed. No local MongoDB, Docker, or `KARMASETU_TEST_MONGO_URI` is available. |
| Client build | PASS | `npm run build`; Vite transformed 141 modules. |
| Permission policy and seed-safety unit tests | PASS | `server/test/unit/foundation.test.js` validates role/resource/action values, Admin recovery access, `_demo` database requirement, and password length. |
| Express smoke check | PASS | `/api/health` returned 200; unauthenticated `/api/tasks` returned 401; 12 routers mounted. This is not DB or role-matrix behavior evidence. |
| Permission persistence/authorization test | SKIPPED | Added to `server/test/integration/auth-scope-issue.test.js`; requires isolated MongoDB DB ending `_test`. |
| Browser E2E, offline, accessibility, responsive, performance | NOT RUN | No browser test harness/service was executed. |
| Current CI gate | FAILED | Run 48784954697 failed in server tests; cause unknown due log retrieval EOF. |

The test gate is NOT GREEN. No test was removed or changed to skip in this increment; current local skips are environment-gated DB integration cases.


## Historical continuation update — 2026-12-11 UTC (superseded by the latest results below)

**Current branch/HEAD:** `arena/4fa67783-y-is-this-project` / `26c1991` (application code `b1d4038471b314c762e26905adcc1ffd5b8a59e0`).

| Check | Result | Evidence / limits |
|---|---|---|
| Server syntax | PASS | `npm run check` on current workspace. |
| Local server suite | 15 PASS / 0 FAIL / 18 SKIP | 18 database cases skip only because no local `KARMASETU_TEST_MONGO_URI`; not passes. |
| Client build | PASS | `npm run build`, Vite 141 modules on current HEAD. |
| Full MongoDB CI | PASS | Run [48815558635](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48815558635), application commit `b1d4038` plus report-only `26c1991`; job metadata shows MongoDB 7 initialization and successful server test, client build and audits (all 33 cases eligible: 15 unit + 18 integration). Logs and test artifact are still inaccessible (EOF). |
| Current application-code CI | PASS | Run `48815284943` tested commit `b1d4038`; report-only commit `26c1991` followed. |
| Browser/demo/offline/full lifecycle | NOT RUN | No browser interaction, seed execution, or integrated lifecycle evidence. |

**CI failure diagnosis and fixes:** run `48814472398` annotations showed four failed assertions. The SLA lease helpers existed but were missing from module exports; they are now exported. The login-throttle integration case intentionally fills a shared bucket but did not clean it; a `finally` cleanup now keeps later auth cases isolated. The controller also now uses Mongoose `returnDocument: 'after'` for the permission-matrix upsert, but the available annotations did not establish that option as a cause of the 401 failure. After these changes, MongoDB CI run `48815284943` passed. The raw log/artifact receiver still returns EOF, so individual per-test output and precise causal chain behind the two 401 assertions cannot be confirmed; they are not attributed to a guessed root cause. No tests/security checks were weakened.


## Current execution results — 2026-12-11 UTC

**Code head:** branch `arena/6a9ce037-y-is-this-project`, application commit `8fc798e`, report head `9d74b63`, tested by CI run [48820876220](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48820876220) (PR #12).

| Check | Result | Evidence / limits |
|---|---|---|
| Server syntax | PASS | `npm --prefix server run check` passed in CI and locally. |
| Local server suite | PASS with skips | 15 PASS / 20 SKIPPED / 0 FAIL; no local MongoDB. The 20 integration tests were explicitly skipped, not passed. |
| CI server suite | PASS | Full MongoDB 7-backed server suite passed, including permission/scope integration coverage and isolated safe demo-seed test. 35 tests total (15 unit + 20 DB-backed); no DB skips in CI. |
| Client production build | PASS | Local and CI build passed. |
| Live Chromium browser permission test | PASS in CI; BLOCKED locally | Built Vite preview + Express API + MongoDB fixture journey; matrix UI/save/reload/audit; four roles; non-Admin denials/self-escalation; cross-scope task/evidence/issue/report checks. Local lacks Chrome; packaged Chromium failed for missing `libnspr4.so`. |
| Seed integration | PASS in CI; SKIPPED locally | Test safely seeds disposable `karmasetu_e2e_test_demo`; validates counts/relationships/secret handling and unsafe/rerun refusal. Not a separately observed operator demo. |
| Dependency audits | PASS | Server production and client audits passed in CI. |
| Full lifecycle acceptance | NOT RUN | No single complete Officer→Worker→evidence→validation→issue/SLA/escalation→corrective action/rework/verification/closure journey yet. |

**Debug history:** CI `48817848262` caught the corrective-action seed creation bug; fixed in `2fb9fc0`. CI `48818084577` exposed the Vite dev React preamble violating CSP. Diagnostic capture was added; run `48818973407` confirmed CSP blocked inline preamble. E2E now serves the production build, and run `48820876220` passed all gates. Earlier failures remain historical facts, superseded by the later passing run; no failure is hidden or counted as a pass. Overall acceptance remains NOT ACCEPTED.


## Current execution update — 2026-12-11 UTC

**Active branch/base:** `arena/78bf6a91-y-is-this-project` / `45c1b00b47a5ae060abfecaa110aa62f3313beda`.

| Check | Current result | Evidence / limits |
|---|---|---|
| Server syntax | PASS | `npm --prefix server run check`; `node --check` on server JS. |
| Server tests | 18 PASS / 20 SKIP / 0 FAIL | `npm --prefix server test`; all 20 skips require MongoDB, and `KARMASETU_TEST_MONGO_URI` is unset. |
| New seed guard tests | PASS | Unit tests reject production, remote host, invalid URI and database mismatch; process tests reject remote host and production before DB connection. |
| Client production build | PASS | `npm --prefix client run build`; Vite transformed 142 modules. |
| Dependency audits | PASS | Server production-only and full client npm audits each report zero vulnerabilities. |
| Browser E2E | BLOCKED | Attempted `npm --prefix client run test:e2e`; requires `CHROME_BIN`, currently unset; it also requires isolated `_test` MongoDB. |
| Live `_demo` seed / lifecycle | NOT RUN | No local MongoDB or container runtime, no `MONGO_URI`/`DEMO_PASSWORD`; no seed or application server launched. |

No current-branch CI run was listed by `gh run list --branch arena/78bf6a91-y-is-this-project`. Historical CI successes recorded earlier are not a live demo or evidence for the new safety-test diff. The 20 skips are explicitly not passes.

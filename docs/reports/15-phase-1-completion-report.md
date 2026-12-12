# Phase 1 Completion Report — Authentication, User Administration and RBAC

**Report date:** 2026-12-11 UTC
**Branch:** `arena/8b7d92eb-y-is-this-project`
**Base commit:** `94554dda138fdfbc6be27791e99dd4bef8e77604`
**Decision:** **NOT ACCEPTED — implementation and local static/unit checks are not a substitute for required database and browser verification.**
**Scope:** Phase 1 authentication, user administration, RBAC/permissions, scheme and jurisdiction access, and supporting foundation. No Phase 2 feature is included.

## 1. Executive result

This increment addressed identified source defects and expanded regression coverage, documentation, and the Admin account-list experience. The client production build, server syntax check, available unit tests, and dependency audits pass. However, no isolated MongoDB service or browser executable is available in the workspace. The current-head MongoDB integration and Chromium journeys therefore remain unexecuted. They are **blocked**, not passed. Phase 1 acceptance is conjunctive and remains **NOT ACCEPTED**.

The initial analysis in report 14 contains **72 applicable, unique requirement rows**: AUTH 25, RBAC 22, ADMIN 7 and BACK 18. IDs and original priorities are preserved. Public registration remains N/A under the documented Admin-provisioned account model. No Phase 2 implementation was authorized or performed.

## 2. Evidence-based disposition

| Area | Implemented in source | Integrated | Verified on this working tree | Disposition |
|---|---|---|---|---|
| Login identity normalization | Yes: trim/lowercase only, no provider-specific address rewriting | Auth route/controller; DB regression test added | Unit function test passes; DB login test skipped | Implemented; DB verification blocked |
| Login throttling | Yes: atomic shared fixed-window reservation, success release, fail-closed store error | Middleware and auth controller; DB concurrency/success tests added | Pure identity unit test passes; DB tests skipped | Implemented; integration verification blocked |
| Admin provisioning | Yes: global Admin may omit schemes; scoped roles still require active scheme and district; strict create validation | Admin API and UI; UI test added | Client build passes; DB/API and browser flows not run | Implemented/integrated; not verified |
| Admin user listing | Yes: page-based list and navigation | UI calls paginated API | Production build passes; browser/API pagination not run | Implemented/integrated; not verified |
| Account edits, status, reset, session invalidation | Source validation and prior feature paths are present; new lifecycle/negative tests added | Existing Admin UI/API routes | Relevant DB tests skipped; browser flow incomplete/unrun | Implemented; current-head acceptance blocked |
| Role/permission administration | Existing persisted matrix, Admin-only API/UI, route and policy controls remain in source; existing base CI evidence is recorded in report 09 | Previously integrated | Prior successful CI [48834235142](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48834235142) predates this increment; current expanded browser run not executed | Existing narrow evidence only; no current-head regression claim |
| Four roles, server-side authorization and jurisdiction/scheme boundaries | Existing middleware/routes/scope logic and prior narrow checks are present; additional test cases are defined | UI navigation and backend API paths exist | New/modified current-head integration checks skipped; expanded browser journey not run | Not accepted until DB/browser evidence is current |
| Security configuration and User schema | Yes: JWT/throttle secret and token-duration validation; account identity/password/jurisdiction constraints | Startup and persistence model | Unit/schema and security config tests pass | Narrow implementation verification only; not production security approval |
| Frontend/backend auth integration | Existing forms/routes and new Admin pagination/profile/password paths are source-integrated | Build validates compilation only | No real-browser current-head click-through | Integrated by source; runtime browser verification blocked |

“Implemented” means the code path is present. “Integrated” means the intended API/UI connection is present in source. “Verified” requires the relevant successful test evidence. These labels are not interchangeable.

## 3. Changes made

### Authentication and session foundation

- Added shared login normalization that trims and lower-cases identifiers without provider-specific Gmail dot or plus-address transformations. Email validation now runs after normalization.
- Reworked the shared login throttle to atomically reserve attempts before password verification, release the successful reservation while retaining prior failures, and fail closed if the shared counter store is unavailable.
- Added startup validation for JWT secret strength/placeholders, configured throttle-key strength/placeholders, and explicit positive JWT lifetime units.
- Expanded tests for normalization, throttle policy, schema constraints, JWT configuration, session persistence/revocation/expiry, and concurrent throttle attempts. MongoDB cases are defined but not run locally.

### User administration and scope

- Allowed a system-wide Admin account to be provisioned without an artificial scheme grant; retained scheme and district requirements for non-Admin scoped roles.
- Added strict account-create input validation (type, name length, email shape, password length, scheme IDs, and allowed jurisdiction fields/lengths); status and Admin password-reset endpoints reject unexpected fields.
- Tightened User model limits for names, email, bcrypt hash format and jurisdiction fields.
- Added server-backed pagination to the Admin Users page and support for creating Admin users without schemes.
- Expanded integration/browser test definitions for create/edit, status changes, last-Admin protections, session invalidation, profile update, password rotation, and list pagination.

### Documentation

Updated `docs/api-reference.md`, `docs/user-manual.md`, and `.env.example` to describe global Admin scope, scoped-role requirements, pagination, session effects, and optional independent throttle secret behavior.

## 4. Test and check results

| Command/check | Result | Notes |
|---|---|---|
| `npm --prefix server run check` | PASS | JavaScript syntax check across server source |
| `npm --prefix server test` | PASS with skipped tests | 47 total; 21 passed; 0 failed; **26 skipped** because MongoDB is unavailable. Skipped cases do not count as passing. |
| `npm --prefix client run build` | PASS | Vite production build; 142 modules transformed |
| `npm --prefix server audit --omit=dev` | PASS | 0 vulnerabilities |
| `npm --prefix client audit` | PASS | 0 vulnerabilities |
| `node --check client/tests/e2e/permission-matrix.browser.mjs` | PASS | Syntax only; does not execute browser behaviors |
| `git diff --check` | PASS | Whitespace/patch validation |
| MongoDB integration tests | BLOCKED / NOT RUN | No local `mongod`, container runtime, or isolated test URI available |
| Browser E2E | BLOCKED / NOT RUN | No Chrome/Chromium executable and no live isolated MongoDB available |
| Current-head CI as of initial checkpoint | FAILED | PR #14 run 48943720880 reached MongoDB server tests and failed three tests; later build/browser/audit steps did not run. Failure details and fixes are recorded in the continuation section below. |

No production database or real user data was used. Destructive test setup is guarded to require a database name ending in `_test`; the browser test similarly requires an isolated `_test` URI and uses synthetic fixtures.

## 5. Remaining acceptance work and exceptions

1. Run `npm --prefix server test` with `KARMASETU_TEST_MONGO_URI` pointed only at an isolated disposable `_test` database. Confirm all current MongoDB integration cases execute (no unexpected skips), including login normalization, atomic/concurrent throttle behavior, session lifecycle, Admin creation/edit/activation/deactivation, permission-matrix persistence/audit, and scheme/jurisdiction denial paths. Record exact output and fix failures.
2. Run the production-preview Playwright test against that isolated database and real Chromium. Validate four role experiences, permission-matrix save/reload/audit, Admin account creation and pagination, profile update, password rotation/re-login, and the defined cross-scheme/cross-jurisdiction denials. Capture actual run output.
3. Perform source-level review of the complete diff and reconcile tracker rows to actual evidence. Keep inherited baseline CI evidence distinct from current-head proof.
4. Maintain the documented localStorage bearer-token/XSS exposure as an explicit production-security exception. A cookie/CSRF architecture review and production threat/security review have not been performed here. Do not claim production readiness.
5. Do not treat broader Phase III administration/task/report requirements as Phase 1 work unless directly necessary for auth/RBAC; public registration remains out of scope. Do not start Phase 2.

**Acceptance criteria not met:** current-head MongoDB integration evidence; current-head browser/frontend-backend verification; complete evidence for all four role authorization and jurisdiction/scheme controls after the modifications; production security review and disposition of the XSS/token-storage exception. This report does not state that Phase 1 is complete or production-ready.

## 6. Files changed in this increment

- `.env.example`
- `client/src/modules/admin/pages/UserAdmin.jsx`
- `client/tests/e2e/permission-matrix.browser.mjs`
- `client/vite.config.js`
- `docs/api-reference.md`
- `docs/user-manual.md`
- `docs/reports/14-phase-1-initial-gap-analysis.md`
- `docs/reports/09-phase-iii-implementation-tracker.md`
- `docs/reports/15-phase-1-completion-report.md`
- `docs/security-audit.md`
- `server/config/corsPolicy.js`
- `server/config/security.js`
- `server/controllers/auth.controller.js`
- `server/controllers/user.controller.js`
- `server/middleware/loginRateLimit.js`
- `server/models/LoginAttemptBucket.js`
- `server/models/User.js`
- `server/routes/auth.routes.js`
- `server/server.js`
- `server/test/integration/auth-scope-issue.test.js`
- `server/test/unit/foundation.test.js`

## 7. Completion estimate and next action

Implementation and static verification have made substantial progress, but completion cannot be responsibly expressed as a single percentage because required MongoDB and browser acceptance gates have not run. Remaining effort is primarily the two blocked verification tracks, remediation of any failures, and final evidence reconciliation. The next exact action is to run the server integration suite and Playwright browser journey on CI or provisioned isolated MongoDB `_test` + Chromium services, then update this report and tracker only from the resulting logs. Until then, the decision remains **NOT ACCEPTED**.

## Continuation checkpoint — CI failure analysis and security review (2026-12-11 UTC)

The prior commit was pushed to the same branch and draft PR #14 was opened to use the repository’s isolated MongoDB 7 and Chromium services. CI run [48943720880](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48943720880) ran server syntax successfully, then failed the MongoDB server-test step; browser/build/audit steps did not run. GitHub log and uploaded test-artifact downloads returned EOF, but check annotations exposed all three failed test names and diagnostic stacks. Findings and fixes:

- **Failure:** `Admin can create a system-wide Admin without a scheme assignment; scoped roles require one` returned 500, with a stack overflow in `auditChain.canonicalPayload`. **Root cause:** `user.create` audit payload included a Mongoose nested jurisdiction subdocument with circular enumerable document references. **Fix:** pass the normalized plain-data jurisdiction to the audit record. The test already asserts successful account creation and persisted audit event; it must be re-run in DB CI.
- **Failure:** `Admin activation and deactivation update persisted state and revoke old sessions` returned 500 on setup account creation for the same audit payload issue. The shared fix covers this path; re-run required.
- **Failure:** `Admin can edit scoped user details; non-admin edits and last-admin demotion are rejected` expected 409 but got 422. **Root cause:** its proposed demotion fixture had empty jurisdiction and correctly failed scoped-role validation before reaching the last-Admin guard. **Fix:** provide valid test scheme and district so the test reaches the intended 409 guard. Validation/security behavior was not weakened.

A fresh local server run after the first round of fixes passed syntax and available tests: **48 total / 22 passed / 0 failed / 26 skipped**; all 26 skips require MongoDB. Client build (142 modules), server production dependency audit, client audit, and E2E syntax check passed. CI run [48944014928](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48944014928) then confirmed Admin account creation/audit succeeds and the original 500s are fixed, but exposed two test issues: (a) the nested jurisdiction schema serializes as three empty-string properties rather than `{}`, so the test now asserts semantic emptiness; (b) that failed assertion skipped cleanup and left an extra Admin, causing the next last-Admin test to receive 200. The fixture test now cleans up in `finally`, and the last-Admin test supplies a valid scope. This fixes test determinism without weakening authorization. These latest test edits have not yet been run with MongoDB; current-head CI must confirm them.

### Exact skipped MongoDB-backed cases from the local server test run

1. API requires authentication and rejects invalid bearer tokens.
2. Unknown email and wrong password use the same authentication error.
3. Login preserves provider-significant dots and plus-addressing in account email.
4. Login and profile return a safe live-user projection and persist JWT session claims.
5. Logout revokes only the presented session and expired JWTs are rejected.
6. Worker task listing is assignment-scoped and IDOR detail access is denied.
7. Assigned Worker cannot cross scheme boundaries through tasks, evidence, issues, or reports.
8. Worker can report an issue for own assignment but cannot use another task ID.
9. Issue search and pagination stay within the caller task scope.
10. SLA and escalation exports include only records in the worker task scope.
11. Issue assignment is limited to active staff in the task scheme and jurisdiction.
12. Evidence discrepancy flag is role-gated, auditable, and cannot be duplicated.
13. Scheme catalogue edits are Admin-only, audited, and retain fixed scheme codes.
14. Scheme deactivation is blocked while an active workflow or open assignment exists.
15. Final task transition follows the pinned workflow and persists closed status.
16. Shared login failure throttle blocks repeated failures across requests.
17. Login throttle atomically limits concurrent failures to the configured window maximum.
18. Successful login releases its throttle reservation without erasing prior failures.
19. Password change validates the current secret and revokes active sessions.
20. User can update only their own display name.
21. SLA monitor lease serializes replicas and permits safe expiry takeover.
22. Permission matrix persists Admin changes and denies all non-admin roles without bypassing route gates.
23. Admin can create a system-wide Admin without a scheme assignment; scoped roles require one.
24. Admin activation and deactivation update persisted state and revoke old sessions.
25. Admin can edit scoped user details; non-admin edits and last-admin demotion are rejected.
26. Safe demo seed creates linked synthetic fixtures and refuses unsafe/repeated runs.

### Exact current-branch browser journeys not yet executed

No current-branch Playwright journey has run. The E2E file asserts these combined flows, each still unverified:

- Invalid Admin credentials remain on `/login`, show the generic auth error, and do not store a token; valid Admin sign-in and landing.
- Admin permission matrix renders 4 roles × 14 resources × 4 actions, saves/reloads changes, queries audit evidence, and verifies the policy’s backend effect.
- Worker/Officer/Supervisor/Admin role landing and UI/API denial of permission administration and self-escalation attempts.
- Worker/Officer cross-scheme and cross-jurisdiction task/evidence/issue/report denials using synthetic MongoDB fixtures, with scoped report content.
- Admin provisions a global Admin without schemes; UI list shows safe data; next/previous pagination displays synthetic page-two fixtures.
- Admin edits a provisioned user, deactivates and reactivates the account, then verifies visible status.
- Admin profile display-name update persists through `/api/auth/me`.
- Self-service password rotation invalidates the session, permits re-login with the new password, rotates back to the known synthetic fixture password, and then explicit logout clears local token and is rejected by the API.

### Security review disposition

A targeted source review is recorded in `docs/security-audit.md`. The current token is a Bearer JWT stored in `localStorage`, so a successful same-origin script injection can read and exfiltrate it until expiry/revocation. A source scan found no `dangerouslySetInnerHTML`, `innerHTML`, `document.write`, `eval`, or `new Function` in client source, but that is not proof of XSS absence. Existing production CSP constrains scripts to `'self'`; a meta CSP cannot enforce `frame-ancestors`, so response headers are still required. No cookie migration was made: Bearer headers are not ambient browser credentials, reducing conventional CSRF exposure; a future cookie design must add `Secure`, `HttpOnly`, reviewed `SameSite`, CSRF token/Origin validation, exact credentialed CORS, and session regression coverage.

The review found and fixed broad localhost/preview CORS allowances in production: production now permits exact `CLIENT_ORIGIN` entries only and fails closed without configured origins; development-only preview/localhost allowances have a unit policy test. Express emits `nosniff`, frame/referrer/permissions/CORP headers but does not enforce TLS or HSTS; those remain ingress deployment requirements. Secrets are environment-supplied with minimum length/placeholder/duration checks but no secret-manager, entropy, uniqueness, or rotation proof exists. Password hash, session and throttle source controls were reviewed but current DB behavior remains unverified. This finding set is **reviewed and dispositioned, not closed**; no production readiness claim is made.

**Current status remains NOT ACCEPTED.** Exact next action: rerun PR #14’s CI after committing/pushing the source/test/CORS changes; inspect server test output, then let build, Chromium E2E and audits execute. Fix any new failures, rerun the full suite, and only then update per-ID verification statuses.

### Latest CI checkpoint — run 48944181882

The subsequent run passed server syntax, the MongoDB-backed server test step, and client production build. The browser step launched and failed on the invalid-login assertion because Playwright strict mode found two exact message matches (inline form error and toast). The page displayed the expected text, but the rest of the browser journey did not execute. The test now selects the accessible status toast specifically. Server/client dependency audits were skipped after browser failure. The run’s raw logs/artifact downloads are still unavailable via GitHub’s log host (EOF); check-run metadata confirms step outcomes. The CI job’s successful server-test step is current evidence that the DB-backed server suite passed for that run; the exact TAP summary could not be retrieved. No Phase 1 status is advanced until the next full CI run passes.

The exact browser journey list above is now qualified: the invalid-login page was exercised through click and message rendering but the assertion failed; URL/token assertions and every later flow remain unexecuted. Next exact action: commit/push the locator correction and rerun PR #14 CI through all steps.

### Latest CI checkpoint — run 48944352856

The MongoDB-backed server-test step and client production build both passed. The browser run passed the invalid-login assertion and advanced through the existing permission-matrix, role-gate and sampled scope checks into the Admin user form. It failed because the non-exact label selector `Email` also matched the reset-password input whose accessible name begins “New password for Email…”. The create form now uses exact label matching. Account creation, edit/status, pagination, profile update, password rotation/re-login, logout, and audits were not reached; this remains a failed partial E2E, not a pass.

Chromium also reported that the `frame-ancestors` CSP directive in a meta tag is ignored. The production build now omits that directive from meta while keeping it in the preview response header; local build output was checked. Production ingress response headers remain unverified. Exact next action: commit/push the selector and CSP-meta fixes and rerun CI through server tests, full browser journey and both audits.

### Latest CI checkpoint — run 48944547469

Server tests and production build passed again. The browser journey progressed further: invalid-login handling, role/permission and sampled scope checks, Admin create/edit/activation/deactivation, pagination, and profile-update assertions all completed before it stopped in password rotation. Playwright treated `New password` as a substring and matched both new-password fields. Both `New password` locators now use exact matching. Password change, re-login, explicit logout, and the final audits were not reached. This is partial browser progress, not overall E2E acceptance. Next action is to rerun PR #14 CI and continue fixing only evidenced test or product failures.

### Latest CI checkpoint — run 48944750205

The server suite/build passed and the browser completed Admin account lifecycle, pagination, profile update, password rotation, re-login, and navigation after explicit logout. The final assertion raced asynchronous logout cleanup: the app navigates immediately, while token removal runs after offline-store cleanup. The test now waits for the token key to disappear before asserting the anonymous `/auth/me` response. Neither browser completion nor dependency audits have yet passed on the current head; Phase 1 remains not accepted pending a full rerun.

The follow-up run [48944918414](https://github.com/gshreeskandaupadya-boop/Y_is-this-project/actions/runs/48944918414) rejected Playwright's `waitForFunction` under the app's strict CSP because it uses string evaluation. The app's CSP remains intact; the test now uses bounded Node-side polling through normal browser evaluations. A new full CI run is needed to verify logout and reach dependency audits.

# Stage 1 end-to-end verification

**Status: CONFIGURED JOURNEY PASSED IN EXACT-HEAD CI; broader Stage 1 coverage remains incomplete.** Existing Playwright-core script runs the production Vite preview, Express API and isolated MongoDB fixture database in one browser journey. The test is not a mocked component test. It is configured to fail if Chromium or an `_test` database URI is missing; it does not silently skip browser coverage.

## Browser journey inventory

File: `client/tests/e2e/permission-matrix.browser.mjs` (`npm --prefix client run test:e2e`). The following assertions are encoded in the current worktree; the configured journey passed in exact-head CI 49300087233 on SHA `40c20bf505951e97e4a0ee55c7465fdf434a6949`. This does not imply coverage beyond these defined assertions.

### Authentication and security

- Invalid email/password: generic error, remains on login; browser does not write a bearer token to localStorage.
- Malformed HttpOnly cookie: direct protected Admin URL redirects to login; cached identity is absent and `/api/auth/me` returns 401.
- Validly signed but expired HttpOnly cookie: direct protected URL redirects to login and protected API rejects it with 401.
- Cookie login assertions: HttpOnly, SameSite=Lax, `/api` path, no JWT in login JSON.
- Four roles: valid login, role-specific landing, `/api/auth/me` session revalidation, scoped task API, authorized user listing where role allows, refresh with valid cookie, and logout; after logout local identity is cleared and `/api/auth/me` returns 401.
- Anonymous API rejection and restricted Admin permission route direct navigation.
- Server error/network failure: Admin dashboard loading indication, recoverable 500/network UI, no stack/secret/token disclosure.

### Admin

- Sign in and view Admin dashboard; open tasks/audit links are present.
- Permission matrix renders every role × resource × action cell; Admin changes Worker grants, saves, reloads, checks audit record, verifies Worker API denial, then restores default grants.
- Admin creates a system-wide Admin with no artificial scheme assignment, edits profile, activates/deactivates, resets password, verifies new login and logout.
- Admin creates a scoped Worker through the UI with JJM + district/block/GP; persisted record is checked. Edits that account to Supervisor and changes block; API confirms role/scope persistence and access-change session revocation.
- Admin user list pagination and phone-width layout; profile update; password change invalidates session, allows re-login, then restores the synthetic fixture credential.

### Supervisor

- Sign in to `/supervisor`, refresh with valid session, view dashboard, reach scoped work API and permitted user list, attempt direct Admin permission navigation/API and receive restricted/403 response, then logout and verify session cleanup.
- API fixture tests exercise assignment, scheme and jurisdiction restrictions on Supervisor task access; the E2E does not fabricate later-stage work features.

### Officer

- Sign in to `/officer`, refresh with valid session, access task and issue-scoped resources, review cross-jurisdiction task/evidence/issue IDs and scoped report output, verify Admin controls inaccessible, then logout and verify session cleanup.
- Direct API IDOR cases are also defined in MongoDB integration tests; browser assertions include cross-scope task/evidence/issue detail and export examples.

### Worker

- Sign in to `/worker`, view assigned task, verify foreign task absent, verify own assigned resources available, and foreign scheme/jurisdiction IDs denied; verify administrative user/permission APIs unavailable, then logout and verify session cleanup.
- The Worker path does not create or perform a later-stage workflow beyond existing task/issue functions.

### Responsive behavior

- Login, Admin dashboard/shell and Admin user administration at 390×844, 768×1024, and 1440×900 as defined; horizontal overflow and key controls are asserted.
- This is a targeted responsive smoke test, not WCAG certification or exhaustive assistive-technology testing.

## Encoded journeys not yet present or not complete

- No automated browser multipart upload → evidence preview → Officer decision → issue/corrective-action verification/closure journey is included. Its applicability must be reconciled against the approved Stage 1 requirements; if mandatory, this remains an acceptance gap. No later-stage workflow is invented or claimed as covered.
- No browser IndexedDB/offline/reconnect/conflict/quota journey.
- No live browser verification of production TLS, ingress HSTS/CSP, browser SameSite across separately hosted origins, backup/restore, or mobile device/geolocation accuracy.
- No generic system settings journey is applicable: standalone S1-21/ADMIN-09 general settings are excluded by explicit product-owner decision. Existing purpose-specific administration screens remain.

## Results and blockers

- **Current worktree source:** browser script syntax check passed locally (`node --check client/tests/e2e/permission-matrix.browser.mjs`).
- **Local browser run:** BLOCKED — this sandbox has no system Chromium executable and no local MongoDB service. The script itself refuses missing Chromium or non-`_test` DB; no skip is counted as pass.
- **Current exact-head CI:** PASS — workflow run 49300087233 on SHA 40c20bf passed the Chromium browser step. Browser log artifact returned EOF; assertion counts and browser stdout are unavailable.
- **Earlier CI evidence:** historical runs documented in report 21 apply only to their listed SHAs. They do not verify the current worktree changes.

## Next action

Broaden and execute any remaining Stage 1 browser acceptance journeys without deleting or weakening assertions. The current defined Admin/four-role/session/security journey is verified; offline synchronization, full evidence/corrective closure and production ingress are not.

## CI attempt note

The first PR #18 exact-head run, [49298935974](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49298935974) on `4a2fa06e40316b18fbacd98ea0f4e3e0b1ee0775`, stopped at server tests because of an incorrect non-Admin user-list test assumption; browser E2E was not reached. The assertion now matches the actual safe projection (locate by name; email absent). Re-run browser coverage on the follow-up exact SHA before reporting any browser result.


The second PR #18 CI attempt [49299306652](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49299306652) on `6bec0c4fef66f047e1a04603055fc858b3b7a98a` stopped in server tests at a workflow assertion about populated scheme object shape; browser E2E was not reached. That assertion was corrected; a further CI run is required before any browser outcome can be reported.


### Current CI browser failure

Run [49299597910](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49299597910) on `298d8ef80d9eb9bc33ef10cf3342bd5dcce8fff2` passed the MongoDB-backed server test step and client build but failed the browser step at Admin-created scoped Worker lookup in the Admin user list. The browser assertion reported the new account could not be found; artifact download returned EOF so no further details are available. Browser journey is therefore **FAILED**, not passed. E2E now captures the Admin create response and verifies the returned ID directly, while still asserting list visibility. Exact-head rerun pending; do not infer that the user create or list is correct until rerun.


## Final exact-head browser result

The exact-head CI run [49300087233](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49300087233) on `40c20bf505951e97e4a0ee55c7465fdf434a6949` completed the configured Chromium browser E2E step successfully. All CI workflow steps passed. The browser log artifact could not be downloaded (EOF), so assertion counts and console summary are unavailable. The run resolves the earlier documented Admin user lookup failure through create-response ID/detail/list checks. This pass is limited to journeys actually encoded in the browser script; it does not cover full evidence/corrective-action closure, offline sync, or production ingress.


### Latest exact-head pass

PR #18 head `e2f6cadfb13f7c0c201eb009c373623283cd538f` passed run [49300770574](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49300770574), including the configured Chromium browser journey. Exact browser assertion count/log unavailable because artifact download returned EOF. The journey is verified only to its encoded coverage; absent upload/corrective-closure, offline synchronization, and production-ingress paths are not inferred as passing.


Latest exact-head rerun: [49301231427](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49301231427) passed the configured Chromium browser test on SHA `681fa81995b84fadb3e180eb0661362f13ca8664`; artifact log unavailable, assertion counts unknown.

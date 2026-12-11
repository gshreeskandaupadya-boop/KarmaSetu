# KarmaSetu — Integrated manual test checklist

This is a **test procedure**, not proof that tests have been run. Record date, tester, DB version, environment, actual result and evidence for each check. Use a disposable development DB; seed refuses a non-empty database. Never put real PII or evidence into test fixtures.

## A. Environment and quality gates

- [ ] MongoDB is up and reachable; record MongoDB version and test database name.
- [ ] Copy `.env.example` to `.env`, configure local DB URI, 32+ character random JWT secret, and exact `CLIENT_ORIGIN`.
- [ ] Run `npm run install:all`, `npm --prefix server run check`, `npm --prefix server test`, `npm --prefix client run build`.
- [ ] For DB-backed integration tests, use only a disposable MongoDB database whose name ends in `_test`, e.g. `KARMASETU_TEST_MONGO_URI=mongodb://127.0.0.1:27017/karmasetu_test JWT_SECRET=integration-test-secret-with-more-than-thirty-two-characters npm --prefix server test`. The integration setup refuses database names without the `_test` suffix and clears collections in that test database.
- [ ] Run `npm run seed` only on a new empty DB; verify second invocation exits refusing to delete/overwrite the non-empty DB.
- [ ] Start app; verify API health and browser UI; inspect browser console and server log.

## B. Authentication, account, role, and scope

- [ ] Wrong email and wrong password both return generic authentication failure.
- [ ] Repeated failures hit 429 throttle; verify Retry-After.
- [ ] Valid login returns safe user object (no passwordHash/token secret); expired, tampered, wrong issuer/audience and revoked sessions fail.
- [ ] Logout revokes token; password change/reset revokes all sessions; inactive user cannot log in or reuse prior token.
- [ ] Admin creates one user per role with explicit scheme/jurisdiction; rejects invalid role, no schemes, invalid jurisdiction, duplicate email, weak password.
- [ ] Admin cannot deactivate own account or the final active Admin; deactivation revokes sessions.
- [ ] Test Admin, Officer, Supervisor and Worker. Attempt cross-scheme and cross-jurisdiction reads by changing IDs/filters; must deny/no data.
- [ ] Supervisor/Worker can view only own assignments. Notification IDs/files/issues are also tested for IDOR.

## C. Workflow configuration and versioning

- [ ] Admin lists all active and historical versions; non-Admin sees only assigned schemes.
- [ ] Create invalid workflow (duplicate stage key/order, unknown transition, oversized image config, missing paths) → server returns validation error.
- [ ] Create/activate a valid new version; verify only one active version per scheme.
- [ ] Create task and issue against version N; activate version N+1. Verify existing records remain pinned to N, new records to N+1.
- [ ] Attempt an unconfigured or disallowed-role transition; must fail and must not partially mutate record.
- [ ] Deactivate workflow; new assignment fails clearly; existing tasks retain their pinned workflow.
- [ ] Obtain owner/domain sign-off for seed rules before representing them as operational scheme policy.

## D. Task and evidence flow

- [ ] Create task with missing fields, wrong jurisdiction, wrong scheme, inactive/mismatched assignee, invalid priority/deadline/coordinates. All invalid requests fail server-side.
- [ ] Test task filters, sort, page boundaries, empty result, search regex metacharacters, and unauthorized assignedTo parameter.
- [ ] Worker/Supervisor starts assigned task. Attempt start by another user or illegal state/status.
- [ ] Task comments are appended, scoped, length-validated, and notify the other authorized participant.
- [ ] Submit evidence before starting; duplicate submit; missing photo/remarks/required geo; invalid lat/lng.
- [ ] Upload real JPG and PNG; MIME/extension mismatch; fake signature; truncated file; 5 MiB boundary; >5 MiB.
- [ ] Verify capturedAt vs server receipt timestamp, browser/manual/worksite geo source labels, immutable original capture fields.
- [ ] Fetch evidence file as authorized user, wrong jurisdiction, wrong role and unauthenticated user; only authorized request succeeds.
- [ ] Verify seeded photo-less synthetic evidence is clearly indicated and not represented as a real uploaded photograph.

## E. Validation → issue/grievance → escalation → action → verification

- [ ] Officer validates evidence using configured transition; confirm task stage/status/history and audit entry.
- [ ] Reject evidence without reason → fail. Reject with reason → issue reference and typed issue are created; notification is delivered in-app.
- [ ] Register grievance and verify internal reference number is not represented as an official government reference.
- [ ] Escalate with missing note/forbidden role/closed issue; fail. Allowed escalation routes by the pinned workflow, appends history and notification.
- [ ] Calculate issue SLA from configured rule; overdue monitor emits one notification/audit event despite repeated scans.
- [ ] Assign action to in-scope user; reject invalid/inactive/cross-scope assignee.
- [ ] Upload corrective photo and valid coordinate values; verify manual coordinates are not described as GPS-verified.
- [ ] Submit action without evidence; fail. Submit with evidence; state becomes verification.
- [ ] Officer requests rework with reason; history preserved and action can resubmit with new evidence.
- [ ] Unauthorized/failed decision cannot close issue. Successful authorized verification records closing authority/time and closes once.

## F. Audit, dashboards, notifications, reports

- [ ] Generate multiple concurrent audit writes; sequences unique/ordered and full chain verifies. Attempt model updates/deletes and direct app DB update/delete.
- [ ] Alter payload/hash/link/sequence in disposable DB; verifier reports first invalid sequence and reason.
- [ ] Verify threat model: do not call chain tamper-proof; demonstrate trusted head hash retention/anchoring procedure for production plan.
- [ ] Dashboard counts match database aggregation for each role and scope; no dummy figures.
- [ ] Notification owner isolation, unread count, mark-one/all, duplicate event key and history.
- [ ] Task/issue/audit CSV values, quoting, formula injection, UTF-8 and date filters; audit export Admin-only.
- [ ] Open PDF in at least two viewers, inspect page overflow, non-ASCII substitution and maximum row handling.

## G. Worker, offline, and browser

- [ ] Cache task detail online; disconnect, refresh, and open evidence capture from cached data.
- [ ] Queue one evidence locally while offline. Confirm UI explicitly says not server accepted.
- [ ] Reconnect: queue syncs once; server evidence appears; duplicate response lost then reconciled without second evidence.
- [ ] Simulate expired token, network retry, permanent validation error, conflict, refresh mid-upload, storage quota and browser without IndexedDB.
- [ ] Logout clears queued evidence/task cache. Verify a second user cannot access previous user's offline data.
- [ ] Test narrow viewport, keyboard navigation, focus/labels, contrast, screen-reader accessible errors, loading/empty/network error states.

## H. Full lifecycle and operational failures

- [ ] Officer creates task → Supervisor/Worker starts → submits evidence → Officer validates or creates issue → escalation → corrective action/evidence → verification/rework → authorized closure → audit chain.
- [ ] Stop MongoDB during API use; verify startup/request errors are safe and no partial success is falsely reported.
- [ ] Test DB write failure between entity update, audit append and notification; confirm transaction/outbox policy or document observed recovery.
- [ ] Exercise report maximum, concurrent uploads, API timeouts, large scope dataset, backup/restore and production-like TLS/CORS.

## Session environment baseline

As of the 2026-12-11 implementation report, server syntax check, 12 pure Node unit tests, Vite production build, dependency audits and diff check pass. Seven MongoDB-backed Supertest integration cases now cover authentication, safe profile projection, Worker assignment scoping/IDOR denial, scoped issue reporting, and scheme administration safeguards. They are skipped locally when `KARMASETU_TEST_MONGO_URI` is absent and run in CI against an isolated MongoDB service. The initial five passed in CI run 48739403599; the two scheme-administration cases were added afterward and await the next CI run. Browser E2E, email delivery, external API, production security and performance gates remain **BLOCKED or NOT RUN**; update only with actual logs and results.

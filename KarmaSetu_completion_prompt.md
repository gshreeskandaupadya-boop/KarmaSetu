# KarmaSetu: finish the project (deploy-ready and ready for real data)

Start from latest main. Read PROGRESS.md, API_CONTRACT.md, the problem statement, "Prompt for the project.txt" and KarmaSetu_build_prompt.md. Where they conflict, this file wins.

"Complete" means: a real organisation's users can log in to the deployed app, enter their own data, run the whole workflow and get correct records, with no code changes and no demo data.

## 1. Reported as built (VERIFY each against code and tests; do not assume)
- Login, JWT, password change, lockout (5 attempts, 15 min), Admin unlock
- Roles and permissions; villages list; server tests in GitHub Actions with MongoDB
- Task assign and start; review approve/reject; correction; verification; close checklist; closure record (JSON, CSV, PDF)
- Backend modules up to 9 (evidence, issues, escalations, audit, reports, workflow builder, sync, demo routes)
- Issue reassignment; Admin and Officer screens (confirm how complete)

## 2. Reported as left
- Worker evidence upload still uses legacy POST /evidence. First add offline gate, fail-next-upload gate, `photos` array and `location` to POST /tasks/:ref/evidence with tests, then move the client.
- Worker task list, offline sync, both screen widths
- Supervisor screens; Account page (all four roles); demo panel
- Legacy routes with no contract row: comments, closure advance, task edit, issue escalate, evidence decision/flag, corrective-action evidence/submit/verify. Keep what is needed, add it to the contract, remove the rest.
- End-to-end test (http and mock), whole-app review, README, .env.example

## 3. Full feature list (every item must work)
Auth: login; forced password change for temporary passwords; strong password rules; lockout/unlock; session expiry; logout; EN/HI.
Admin: overview; create, edit, deactivate, activate, unlock users and reset passwords (no hard delete); roles and scope; schemes; workflow builder (stages, roles, SLA, evidence rules, validate, draft, publish new version, running tasks keep theirs); permissions; audit log and chain verification.
Officer: dashboard; task list, search, filters, pagination; create, assign, reassign, edit; task detail with timeline and comments; issues; close with checklist; closure record; reports with CSV/PDF export.
Worker: my tasks; start; photo evidence with location and remark; JPG/PNG and size limits checked on client and server; offline queue, retry, no duplicates; correction; report a problem / grievance.
Supervisor: queue; review with checklist; approve; reject with reason, category, severity, assignee, deadline; verify correction; nobody verifies their own work.
System: issues (ISS-), corrective actions (CA-), grievances (GR-), SLA breach and escalation without duplicates, notifications with unread count, audit entry for every change.
Every screen: 390 px and 1280 px; loading, empty, error, 403 and 404 states; no dead buttons.

## 4. Ready for real data
- No hardcoded users, villages, schemes or IDs in production logic. Admin can manage villages and schemes from the app.
- A fresh empty database works: `npm run create-admin`, then everything is set up from the UI.
- Seed and demo data only by explicit command; refused in production.
- Server-side validation on every input; unique constraints and indexes; safe concurrent updates.
- Pagination on every list; reports correct with hundreds of records.
- Photos in GridFS with size limits, access checks and no public URLs; show a clear error when storage is full.
- Dates stored in UTC, shown in IST.
- Real users' personal data: collect only what is needed, never log passwords, tokens or personal details, restrict access by role and scope.
- Database indexes and schema changes have a migration step; write backup and restore instructions.

## 5. Ready to deploy (Vercel frontend, Render backend, MongoDB Atlas)
- Production build passes; vercel.json rewrite; start command and PORT; /api/health checks the database.
- All settings from env (VITE_API_MODE, VITE_API_URL, MONGO_URI, JWT_SECRET, RATE_LIMIT_HMAC_SECRET, CLIENT_ORIGIN, TRUST_PROXY); startup fails clearly if one is missing.
- CORS only for the real origin; security headers; rate limiting; no stack traces to users.
- Demo routes, demo buttons, sample passwords and demo panel are off in production.
- The "sample data" label is controlled by env; keep "not a government portal" and use no government emblems.
- SLA checks catch up after the server has been asleep.
- DEPLOY.md: exact steps for Atlas, Render and Vercel, first admin, rollback.

## 6. Definition of Completion (all must be true)
1. Every item in sections 3 to 5 is implemented. Zero Partial or Missing.
2. Every contract route exists, with success and failure tests; frontend adapters match it.
3. Automated end-to-end test passes on an empty database in http mode: create admin → users → workflow → task → evidence offline and online → reject → escalate → correct → verify → close → report → audit verify.
4. Role-permission tests pass: each role is refused what it must not do.
5. Zero failing or skipped tests, build errors, unexpected console errors or 500 responses; all CI checks green.
6. No secrets in the repo; `npm audit` has no high or critical issues.
7. README, DEPLOY.md, API_CONTRACT.md and .env.example match the code.

## 7. How to work
- First print a table of every item above: Done / Partial / Missing, with proof. Then start immediately.
- Small commits; one PR per area; merge only after all checks pass, as a separate step. Never merge a red PR.
- Never skip, delete or weaken a test. Never claim untested work.
- Don't ask for decisions; follow the contract and note the choice.
- Out of session: update PROGRESS.md with the exact next step and say NOT COMPLETE.

## 8. Mine to do (don't block on these; give me exact steps)
Atlas account and connection string; Render and Vercel deployment and env values; first admin credentials; manual testing on real phones; team folder split.

## 9. Final report
Item | Pass / Fail | Test that proves it. Then: what is pending from me, and known limits. If anything fails or is untested, say NOT COMPLETE.

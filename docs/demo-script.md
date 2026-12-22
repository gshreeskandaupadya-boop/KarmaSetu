# KarmaSetu demonstration procedure (10–15 minutes)

**Evidence status:** This is a repeatable procedure, not proof of a completed live demonstration. The current workspace has no configured MongoDB service and no browser journey has been executed. Do not claim demo readiness until the DB-backed flows and browser interactions below have been run and recorded.

## Safe environment preflight

1. Use synthetic data only. Copy `.env.demo.example` to `.env`; set unique local-only `JWT_SECRET`, `RATE_LIMIT_HMAC_SECRET`, and `DEMO_PASSWORD` (12–128 characters). Do not reuse production credentials.
2. Start MongoDB locally. The URI must use the dedicated `karmasetu_demo` database (database name ending `_demo`). Never point the seed command at production or a database containing user data.
3. Install dependencies and seed only an empty demo database: `npm run install:all && npm run seed`. The seed refuses database names not ending `_demo` and refuses any non-empty database; it does not clear data.
4. Start client/API with `npm run dev`. Confirm API `http://localhost:5000/api/health`, open `http://localhost:5173`, and record the DB name, commit, browser, and test results. Use separate demo accounts listed by the seeder; all use the local `DEMO_PASSWORD`.
5. The seed creates all four roles and synthetic schemes, tasks, metadata-only evidence entries, issues and a pending corrective action. Seeded evidence metadata does not represent an uploaded photo; upload a real synthetic test image during the demo if testing retrieval.

## Demonstration flow

1. **Admin access:** Sign in as `admin@karmasetu.dev`. Open Users & Access, Scheme Catalogue, Workflow Config, and Permission Matrix. Demonstrate a matrix restriction using a non-critical test permission, then restore it. Confirm the API denies the restricted role; do not rely on hidden UI controls alone.
2. **Officer assignment:** Sign in as `officer.ramanagar@karmasetu.dev`. View in-scope tasks, create/assign a task in an approved seeded scheme/jurisdiction, and show the external reference field is a stored string, not a government integration.
3. **Worker task and evidence:** Sign in as `worker.demo@karmasetu.dev`. Open only the assigned task, start work, upload a synthetic JPG/PNG, and verify the authenticated evidence preview and persisted record after refresh/re-login. Label entered coordinates accurately; they are not independently verified GPS.
4. **Review and issue:** Sign in as the Officer. Approve evidence through a permitted workflow transition, or reject with a reason and verify the issue appears in the scoped issue list. Exercise an unauthorized role/foreign ID request as a negative check.
5. **Corrective action:** Use the seeded pending corrective action or create one. Submit corrective evidence as the assigned Worker; request rework and resubmit if the configured workflow allows; verify only with the authorized Officer and confirm the task/issue state and history after re-login.
6. **SLA, notifications, audit and reports:** Verify the actual SLA/notification records, role-scoped dashboards and CSV/PDF results against seeded records. Use Admin audit verification and call the chain tamper-evident, not tamper-proof.
7. **Offline (only if tested):** In a browser with IndexedDB, cache a task, disconnect network, queue one synthetic evidence capture, reconnect and verify retry/duplicate/conflict behavior, user isolation and logout clearing. If these browser checks have not been executed, omit this segment rather than claiming it works.

If MongoDB, any role account, or any primary flow fails, stop the walkthrough and record the feature as NOT READY TO DISPLAY. Never use screenshots or fixture contents as proof of live server persistence.

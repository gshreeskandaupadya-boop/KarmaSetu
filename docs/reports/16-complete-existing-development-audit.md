# KarmaSetu — Complete Existing Development Audit

**Audit-only report.** No application source, configuration, lockfile, test, or existing documentation was modified for this assessment; only reports 16–19 are being added.

- **Audited branch:** `arena/aebb8278-y-is-this-project`
- **Audited checkout / merge base:** `4e8006a97fe1d6094e6be41edf4347434e4bfd73` (PR #14 merge commit on `main`)
- **Working tree at audit start:** clean
- **Local date:** 2026-12-11 UTC (GitHub run timestamps are 2026-12-12 UTC)
- **Evidence rule:** file existence proves presence, not behavior. Feature status is assigned against the test and execution evidence below, and test evidence is bounded to the behavior exercised.

## Executive summary

KarmaSetu is a React SPA and Express JSON API backed by MongoDB/Mongoose. It has functioning code for login/session handling, Admin-provisioned accounts, four role names, role/scope checks, a persisted permission matrix, a scheme catalogue with fixed codes, versioned workflows, assigned tasks, image evidence, issue/corrective-action flows, audit-chain writing, SLA scanning, in-app notifications, scoped dashboards, and CSV/PDF exports. An offline evidence cache/queue is implemented but not accepted through browser tests. Government APIs, email, object storage, TLS termination, deployment automation, backup/recovery, and production monitoring are not present.

The closest direct integrated evidence is GitHub Actions run [48965395681](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/48965395681), **SUCCESS on the exact audited merge SHA `4e8006a97fe1d6094e6be41edf4347434e4bfd73`**. The workflow’s MongoDB 7 service and `_test` database were used. Its server check, server test step, client build, permission-matrix Chromium E2E, and both audits passed. The exact TAP summary and browser stdout could not be downloaded from GitHub’s result artifact endpoint; the green job-step conclusions are available, but exact CI test counts are not claimed.

The local workspace has no installed project dependencies. As required, none were installed. Local `npm test` therefore produced **0 passed, 4 failed, 26 skipped** in its partial discovery: failures were dependency-load failures (`dotenv`/`mongoose` missing), not demonstrated product regressions; 26 DB-gated test cases skipped. Local client build failed with `vite: not found`. Independently, the repository-wide server JS syntax check and E2E script syntax check passed locally.

The feature table below audits **91 requested feature rows** (21 + 17 + 15 + 16 + 22). Classification is unweighted and is not a completion score. Existing report-08 feature IDs are retained wherever a direct match exists; stage-local IDs `S1-…` through `S5-…` are audit row labels, not replacements for the established IDs.

## Technology and actual architecture

| Layer | Actual implementation | Evidence / limitation |
|---|---|---|
| Browser client | React 18, React Router 7, Vite 6, Tailwind 3, Axios | `client/package.json`, `client/src/App.jsx`, `client/src/api/axios.js`; actual CI production build passed. No Redux/central state store; state is mostly component hooks plus `AuthContext`. |
| API | Node.js CommonJS, Express 4, express-validator, Mongoose 9 | `server/server.js`, `server/app.js`, `server/routes/*.routes.js`; route files are auto-mounted under `/api`. |
| Persistence | MongoDB with Mongoose models/ObjectId references, embedded histories, indexes and unique constraints | 14 model files under `server/models/`; there are no SQL tables or relational DB migrations. CI runs MongoDB 7. |
| Identity | bcrypt hash, signed JWT bearer token, explicit issuer/audience/expiry and `jti`, persisted `Session` with revocation/expiry checks | `server/middleware/auth.js`, `server/models/{User,Session}.js`, `client/src/context/AuthContext.jsx`. Browser token is kept in localStorage (XSS exposure). |
| Authorization | Global resource/action permission matrix plus route-level `requireRole`, live-user/session auth, and controller/query record scoping | `server/middleware/{permissionMatrix,role,scope,auth}.js`, `server/config/permissionMatrix.js`. Matrix is an additional layer, not a substitute for scope or route gates. |
| Browser/API transport | Axios uses relative `/api`; Vite dev server proxies `/api` to `127.0.0.1:5000`; CORS is independently configured in Express | `client/src/api/axios.js`, `client/vite.config.js`, `server/config/corsPolicy.js`. No browser-facing hard-coded API host in the normal client path. |
| Upload storage | Multer disk storage in `server/uploads`; JPG/PNG MIME/extension checks, 5 MiB limit, generated name, signature-header check; downloads through authenticated scoped API | `server/middleware/upload.js`, `server/controllers/evidence.controller.js`, `server/controllers/correctiveEvidence.controller.js`. No object store, malware scanner, full image decode, encryption-at-rest, retention, or shared multi-instance storage. |
| Offline storage | IndexedDB database `karmasetu-offline`, stores cached task bundles and evidence queue entries; reconnection sync/reconciliation/retry | `client/src/modules/tasks/offlineEvidenceStore.js`, `offlineEvidenceSync.js`, `OfflineSyncManager.jsx`. No dedicated browser/offline acceptance test. |
| Scheduled processing | SLA monitor loop in API process with a Mongo lease | `server/services/slaMonitor.js`, `server/models/SlaMonitorLease.js`; lease test exists, but overdue end-to-end behavior and load are not proved. |
| Integrations | MongoDB only as a runtime service. NMMS/e-Shram/MIS fields are stored references; no live government, email, SMS, map, object-storage, analytics, or identity-provider integration | `server/models/Task.js`, `docs/deployment.md`, client footer. |
| Delivery/deployment | Local dev scripts, GitHub Actions CI, production Vite build and deployment checklist | `.github/workflows/ci.yml`, `docs/deployment.md`. No Dockerfile/Compose, IaC, host configuration, deploy/release workflow, production URL, TLS certificate/proxy config, backup automation, or restore drill found. |

### Repository structure inspected

```text
.
├── .env.example / .env.demo.example / .gitignore / README.md / package.json / package-lock.json
├── .github/workflows/ci.yml
├── client/
│   ├── index.html / package.json / vite.config.js / tailwind.config.js
│   ├── src/{App.jsx,main.jsx,index.css,api,components,context}
│   ├── src/modules/{admin,audit,auth,issues,notifications,reports,tasks}
│   └── tests/e2e/permission-matrix.browser.mjs
├── server/
│   ├── server.js / app.js
│   ├── config/{corsPolicy,db,permissionMatrix,security}.js
│   ├── controllers/ (audit, auth, correctiveEvidence, dashboard, evidence, issue,
│   │                notification, permissionMatrix, report, scheme, task, user, workflow)
│   ├── middleware/{auth,loginRateLimit,permissionMatrix,role,scope,upload}.js
│   ├── models/ (14 Mongoose models; enumerated below)
│   ├── routes/ (12 auto-mounted routers)
│   ├── seed/{seed.js,seedPolicy.js,workflows.data.js}
│   ├── services/{auditChain,notificationService,reportService,slaMonitor,workflowEngine}.js
│   ├── utils/{audit,response}.js
│   ├── test/{integration,unit}/
│   └── uploads/.gitkeep
└── docs/ (API, architecture, deployment, manual checklist, security/performance audits,
          user manual, demo, phases, reports 00–15, requirements matrix)
```

Ignored/excluded artifacts: `.env`, `node_modules/`, build outputs and uploaded evidence are ignored. No frontend component/unit test tree exists; the only client test is one Playwright-core browser script.

### Database collections and relationships

The code defines these 14 model/collection concepts (MongoDB collection names are Mongoose-derived):

- `User`: role enum `Admin|Officer|Supervisor|Worker`, normalized unique email, bcrypt hash (`select:false`), `schemes[]` refs, jurisdiction, active flag, password-reset hash/expiry fields, last login.
- `Session`: `user` ref, unique token ID, expiry TTL, revocation timestamp.
- `LoginAttemptBucket`: HMAC-derived client identity/window, atomic failure count, unique key/window and expiry TTL.
- `PermissionMatrix`: permissions object, updater User ref; singleton semantics enforced in controller/service behavior, not a dedicated singleton database type.
- `Scheme`: fixed supported code enum, name/metadata, active state.
- `WorkflowDefinition`: Scheme and creator User refs; versioned stages/transitions/evidence/SLA/escalation configuration; unique `{scheme,version}`.
- `Task`: Scheme, assigned User, assigner User, pinned WorkflowDefinition/version, embedded worksite/jurisdiction, external-reference strings, embedded assignment/status histories.
- `TaskComment`: Task and author User refs.
- `Evidence`: Task, submitter/verifier User refs, local storage key/path metadata, capture coordinates/time, review/discrepancy histories, optional Issue ref; unique original evidence per task via partial index.
- `Issue`: Task, WorkflowDefinition, raiser/routed/closed User refs, status/timeline/SLA data.
- `CorrectiveAction`: Issue, assigned/assigning/verifying User refs, optional Evidence ref, status/history.
- `Notification`: recipient User ref, entity string reference, read/unread and dedupe key.
- `AuditLog`: actor User ref, sequence/hash/prevHash, payload, action/entity/time; unique sequence and model-level update/delete hooks.
- `SlaMonitorLease`: unique lease name, owner, expiry.

Conceptual links: Scheme → workflow versions/tasks; User → schemes, tasks, sessions, comments, evidence, issues, notifications, audit events; Task → evidence/comments/issues; Issue → corrective actions/evidence; Task/Issue → pinned workflow versions. References are application-level ObjectIds; MongoDB does not provide relational foreign keys/cascades. Multi-document workflows are not generally wrapped in transactions.

### API surface and authorization architecture

Express loads every `server/routes/*.routes.js`, prefixes `/api`, then applies `enforcePermissionMatrix` to each mounted router. `authenticate`, `requireRole`, and controller scope checks are then attached by each router. `/api/health` returns mounted routers but is not a DB readiness probe.

| Base path | Implemented endpoint shapes (HTTP method + path) | Router/controller |
|---|---|---|
| `/api/auth` | POST `/login`; GET `/me`; POST `/logout`; POST `/change-password` | `auth.routes.js` / `auth.controller.js` |
| `/api/users` | GET `/me/summary`; PATCH `/me/profile`; GET/POST `/`; PATCH `/:id`; PATCH `/:id/status`; PATCH `/:id/password`; GET `/:id` | `user.routes.js` / `user.controller.js` |
| `/api/schemes` | GET `/`; GET `/admin`; PATCH `/:id` | `scheme.routes.js` / `scheme.controller.js` (no create/delete endpoint) |
| `/api/workflows` | GET `/`; POST `/`; POST `/:id/versions`; PATCH `/:id/activate`; PATCH `/:id/deactivate`; GET `/:scheme` | workflow router/controller |
| `/api/permissions` | GET `/`; PUT `/` | Admin-only matrix router/controller |
| `/api/tasks` | GET `/`; POST `/`; GET `/meta/options`; GET `/:id`; PATCH `/:id`; PATCH `/:id/status`; PATCH `/:id/advance`; POST `/:id/comments` | task router/controller |
| `/api/evidence` | POST `/`; GET `/task/:taskId`; GET `/file/:id`; GET `/requirements/:scheme` | evidence router/controller |
| `/api/issues` | GET `/`; POST `/`; GET `/meta/summary`; GET `/:id`; POST `/evidence/:evidenceId/decision`; POST `/evidence/:evidenceId/flag`; GET `/:id/assignees`; POST `/:id/assign`; POST `/:id/escalate`; POST `/:id/corrective-actions`; POST `/corrective-actions/:actionId/evidence`; POST `/:actionId/submit`; POST `/:actionId/verify` | issue router + issue/corrective-evidence controllers |
| `/api/notifications` | GET `/`; PATCH `/read-all`; PATCH `/:id/read` | notification router/controller |
| `/api/dashboard` | GET `/summary` | dashboard router/controller |
| `/api/reports` | GET `/:type.csv`; GET `/:type.pdf` | report router/controller; types: tasks, issues, sla, escalations, audit |
| `/api/audit` | GET `/`; GET `/chain`; GET `/:sequence` | Admin-only audit router/controller |

### Authentication, security and operational findings

- Login trims/lowercases only; bcrypt compares; generic invalid-login error; database-backed fixed-window IP throttle is 8 reservations per 15 minutes, HMAC identity, fail-closed on store errors.
- JWT is attached as explicit Bearer header from localStorage; it is not an HttpOnly cookie. Same-origin script execution/XSS can steal it. This is a high residual risk; no cookie migration was made. Since browser credentials are explicit bearer headers, traditional ambient-cookie CSRF is less direct; reconsider CSRF if cookies are introduced.
- Express headers include `nosniff`, `X-Frame-Options`, referrer/permissions/CORP; no `helmet` dependency, HSTS or HTTPS redirect. Production host/ingress must provide TLS/HSTS and response CSP. The Vite production build has CSP meta (without `frame-ancestors`, which meta cannot enforce); Vite preview response header retains the directive. `allowedHosts: true` is present in Vite dev-server config; restrict it to required hosts if dev server is exposed beyond a trusted sandbox.
- Production CORS permits exact configured origins; non-production has localhost and preview allowances. CORS policy unit test is in `foundation.test.js`; deployed ingress has not been verified.
- Environment secrets are required/validated for JWT minimum length and placeholder rejection; optional distinct throttle HMAC key supported. No managed secret store, rotation process, uniqueness proof, encrypted DB connection policy in code, or production credential evidence.
- Error handling centralizes 404/validation/cast/duplicate handling; 500s are `console.error`. No structured logger, request IDs, metrics, alerting, tracing or production monitoring.
- Audit chain hash is SHA-256 with canonicalized payload and process-local FIFO. Per-document update/delete hooks reject mutations, but DB superusers can rewrite the whole chain; sequence append is not distributed/transactional and external hash-head anchoring is absent.
- External integration error handling is not applicable to live integrations because none exist. Do not describe stored NMMS/e-Shram/MIS references as connected services.

## Five-stage readiness matrix

The exact row-by-row inventory follows. The labels are the requested vocabulary. `Developed and Verified` applies only to the narrow behavior that the successful CI/unit/browser evidence directly exercises; it does not certify the entire product requirement.

| Stage | Total Features | Verified | Unverified | Partial | UI Only | Backend Only | Missing | Blocked |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Stage 1 — Basic structure | 21 | 15 | 4 | 1 | 0 | 0 | 1 | 0 |
| Stage 2 — Core functionality | 17 | 2 | 8 | 7 | 0 | 0 | 0 | 0 |
| Stage 3 — Advanced functionality | 15 | 1 | 9 | 4 | 0 | 0 | 1 | 0 |
| Stage 4 — Intelligence/reporting | 16 | 0 | 7 | 5 | 0 | 0 | 4 | 0 |
| Stage 5 — Quality/deployment | 22 | 7 | 6 | 6 | 0 | 0 | 3 | 0 |
| **Total** | **91** | **25** | **34** | **23** | **0** | **0** | **9** | **0** |

Counts reconcile. This audit did not use a weighted percentage: 25/91 feature rows have narrow verification, 34 have implementation but inadequate direct proof, 23 are partial, and 9 lack meaningful implementation. Counting all implemented rows equally would imply 82/91 (90.1%) have at least some code, but that is **not** a completion measure and must not be presented as product readiness.

## Feature-by-feature implementation inventory

Evidence legend: `UI` = frontend files; `API` = route/controller/service; `DB` = model; `T` = closest named test. `CI pass` means the exact merge commit passed the complete workflow, not that every route/behavior was individually exercised. “No direct test” is explicitly stated where applicable. Legacy IDs (AUTH/RBAC/SCH/WF/TASK/EVID/ISS/SLA/CA/AUD/DASH/REP/NOT/WORK/OFF/EXT/SEC/TEST/BACK/DOC) match report 08 / RTM when applicable.

### Stage 1 — Basic application structure (21 features)

| ID / legacy ID | Feature | Status | Implementation / DB / API / test evidence | Limitation and next proof | Reuse disposition |
|---|---|---|---|---|---|
| S1-01 | Frontend application setup | Developed and Verified | `client/src/main.jsx`, `App.jsx`, module route registries, `vite.config.js`; React/Vite/Tailwind. `npm --prefix client run build` passed CI 48965395681. | Build validates bundling, not all screens. Local build blocked by absent Vite package. | Reuse; retain regression coverage for this verified slice. |
| S1-02 | Backend application setup | Developed and Verified | `server/server.js`, `server/app.js`, controllers/services/middleware; CI `npm --prefix server run check` and server tests passed. | No production process manager/container deployment config. | Reuse; retain regression coverage for this verified slice. |
| S1-03 | Frontend–backend integration | Developed and Verified | `client/src/api/axios.js` relative `/api`; Vite proxy; Express auto-mount; E2E `permission-matrix.browser.mjs` uses browser against API for auth, permissions, account workflows. | Pass applies to defined test paths only; no broad route contract suite. | Reuse; retain regression coverage for this verified slice. |
| S1-04 | Database connection | Developed and Verified | `server/config/db.js` Mongoose connect from `MONGO_URI`; CI uses MongoDB 7, `karmasetu_test`; integration suite passed in run 48965395681. | No production URI, TLS/auth, backup or failover verification. | Reuse; retain regression coverage for this verified slice. |
| S1-05 | Database models and relationships | Developed but Unverified | `server/models/*.js` (14 models listed above); refs and histories; demo seed integration. | CI suite passed but exact test totals/log unavailable; no full relation/index/cascade audit test. Test dangling refs, indexes and multi-document failure behavior. | Reuse after targeted verification; do not duplicate existing implementation. |
| S1-06 / AUTH-02 | Login | Developed and Verified | `Login.jsx`, `AuthContext.jsx`; POST `/api/auth/login`; `User`, `Session`; tests `unknown email and wrong password use the same authentication error`, `login preserves provider-significant dots and plus-addressing in account email`; browser invalid/valid login. | Verified only defined behavior; add inactive/deleted/DB-outage/validation edges. | Reuse; retain regression coverage for this verified slice. |
| S1-07 / AUTH-03 | Logout | Developed and Verified | Navbar/AuthContext call POST `/api/auth/logout`, clear local storage and IndexedDB; test `logout revokes only the presented session and expired JWTs are rejected`; E2E logout + anonymous `/auth/me` 401. | Exact CI TAP unavailable; multi-tab and IndexedDB failure paths remain. | Reuse; retain regression coverage for this verified slice. |
| S1-08 / AUTH-07..09 | Authentication and session management | Developed and Verified | `middleware/auth.js`, `Session.js`, `AuthContext.jsx`; JWT/session creation/live revalidation/revocation; tests `login and profile return a safe live-user projection and persist JWT session claims`, logout/expiry, password/session integration. | No formal penetration test; localStorage XSS risk; broader JWT tampering/issuer/audience/inactive account cases are not all demonstrated. | Reuse; retain regression coverage for this verified slice. |
| S1-09 / AUTH-17 | User registration or account provisioning | Developed and Verified | No public registration route by design; Admin create UI `UserAdmin.jsx`, POST `/api/users`; `user.controller.createUser`; `User`; test `Admin can create a system-wide Admin without a scheme assignment; scoped roles require one`; browser creates Admin. | “Registration” means controlled Admin provisioning; no public signup or email verification. | Reuse; retain regression coverage for this verified slice. |
| S1-10 / AUTH-17..20, BACK-08 | User management | Developed and Verified | `UserAdmin.jsx`; GET/POST `/api/users`, PATCH `/:id`, `/status`, `/password`; `User`, `Session`; DB create/edit/status tests; browser create/edit/status/pagination. | Browser does not exercise every field/reset-password validation or failure. No email reset workflow. | Reuse; retain regression coverage for this verified slice. |
| S1-11 / RBAC-01 | Admin role | Developed and Verified | `User.APP_ROLES`, role/scope middleware, `ProtectedRoute`, Admin routes; browser signs in as Admin, uses matrix and user admin; CI role denial tests. | Role behavior verified only on route samples; no exhaustive role × method matrix. | Reuse; retain regression coverage for this verified slice. |
| S1-12 / RBAC-03 | Supervisor role | Developed and Verified | `User.APP_ROLES`, SupervisorDashboard, role/scope guards; E2E Supervisor login/landing and sampled denials; assignment-scope test. | Full Supervisor action matrix not tested. | Reuse; retain regression coverage for this verified slice. |
| S1-13 / RBAC-02 | Officer role | Developed and Verified | OfficerDashboard, role/scope/route guards; E2E Officer login/landing; reviewer/assignment scope integration tests. | Full Officer action matrix not tested. | Reuse; retain regression coverage for this verified slice. |
| S1-14 / RBAC-04, WORK-01 | Worker role | Developed and Verified | WorkerPortal and Worker scope guards; E2E own/foreign task visibility; test `Worker task listing is assignment-scoped and IDOR detail access is denied`. | This is not full worker lifecycle/offline proof. | Reuse; retain regression coverage for this verified slice. |
| S1-15 / RBAC-07,17 | Role-based access control | Developed but Unverified | `permissionMatrix.js`, `permissionMatrix` middleware, `role.js`, `scope.js`; routes layer role/scope gates; tests include non-admin denials and scope examples. | No exhaustive all-routes × 4 roles × two schemes/jurisdictions matrix; broad feature remains unverified. | Reuse after targeted verification; do not duplicate existing implementation. |
| S1-16 / RBAC-08,09 | Permission management | Developed and Verified | `PermissionMatrixAdmin.jsx`; GET/PUT `/api/permissions`; `PermissionMatrix`; tests `permission matrix persists Admin changes and denies all non-admin roles without bypassing route gates`; E2E 4×14×4 matrix save/reload/audit and policy denial. | Concurrency/persistence-failure and route-resource mapping edge cases not covered. | Reuse; retain regression coverage for this verified slice. |
| S1-17 / DASH-01..04 | Role-specific dashboards | Partially Developed | Admin task list, `OfficerDashboard`, `SupervisorDashboard`, `WorkerPortal`, shared `/dashboard/summary` and `Dashboard.jsx`. | Admin lands on `/admin/tasks`, not a dedicated admin metrics page; shared aggregate does not create complete role-specific dashboards. No dedicated dashboard E2E/API test. | Reuse existing parts after the gaps in this row are fixed. |
| S1-18 / UX navigation | Basic navigation | Developed and Verified | `App.jsx` discovers module `routes.jsx`, role-filters Navbar; `ProtectedRoute`; browser logs in across roles and checks restricted section and hidden matrix link. | Only tested routes; direct URL edge and all navigation links not exhaustively checked. | Reuse; retain regression coverage for this verified slice. |
| S1-19 / UX responsive layout | Responsive UI | Developed but Unverified | Tailwind responsive utility classes across `client/src/modules/**` and shared components. | No viewport/browser/device or accessibility test; responsive behavior is not verified by desktop CI flow. | Reuse after targeted verification; do not duplicate existing implementation. |
| S1-20 / UX error/loading | Error handling and loading states | Developed but Unverified | `Loader.jsx`, `Toast.jsx`, Axios error interceptor, page-local loading/error/busy states, Express central handler. | No systematic API outage/timeout/validation error UI suite; no structured server error monitoring. | Reuse after targeted verification; do not duplicate existing implementation. |
| S1-21 / ADMIN settings | Basic application settings | Not Developed | No general settings model/controller/page or settings endpoint. Supported scheme/workflow admin is separate. | Product-owner scope needed before design. | No implementation to reuse; confirm scope before building. |

### Stage 2 — Core functionality (17 features)

| ID / legacy ID | Feature | Status | Implementation / DB / API / test evidence | Limitation and next proof | Reuse disposition |
|---|---|---|---|---|---|
| S2-01 / SCH-16 | Scheme creation and management | Partially Developed | Fixed-code `Scheme.js`; GET `/api/schemes`, GET `/admin`, PATCH `/:id`; `SchemeAdmin.jsx`; test `scheme catalogue edits are Admin-only, audited, and retain fixed scheme codes`. | No create/delete endpoint; only fixed catalog metadata/active-state edits. Arbitrary scheme addition is policy-dependent. | Reuse existing parts after the gaps in this row are fixed. |
| S2-02 / SCH-10,15; WF-05..11 | Scheme configuration | Partially Developed | Scheme metadata plus per-scheme `WorkflowDefinition` stages, transitions, evidence requirements, SLA/escalation rules; WorkflowAdmin JSON editor. | No dedicated configuration usability test; policy defaults are demo seed values; schemas/tests do not prove valid real operational configuration. | Reuse existing parts after the gaps in this row are fixed. |
| S2-03 / SCH-13; AUTH-17/18 | Scheme assignment | Developed and Verified | User `schemes[]`; create/edit user controllers and task assignment scope; test scoped roles require a scheme, assignment tests and browser Admin account administration. | Tested constraints only; no exhaustive scheme reassignment/session behavior. | Reuse; retain regression coverage for this verified slice. |
| S2-04 / WF-01 | Workflow creation | Developed but Unverified | `WorkflowAdmin.jsx`; POST `/api/workflows`, POST `/:id/versions`; WorkflowDefinition. | No feature-specific create/edit UI/API E2E or persistence assertion found; build alone insufficient. | Reuse after targeted verification; do not duplicate existing implementation. |
| S2-05 / WF-06,15 | Workflow configuration | Developed and Verified | `WorkflowDefinition` validators, `workflowEngine.validateWorkflow`; unit tests `workflow validation rejects missing, duplicate, and unknown stages/transitions`, `each seeded scheme has a valid independent task and issue workflow`. | Unit validation does not prove Admin JSON editor persistence/history/activation. | Reuse; retain regression coverage for this verified slice. |
| S2-06 / WF-19,22 | Workflow execution | Partially Developed | `workflowEngine.resolveTransition/resolveNextTransition`; task `/advance`, issue transition helper; WorkflowDefinition pinned to Task/Issue. | A final transition test exists; no full lifecycle browser/E2E execution from assignment through closure. | Reuse existing parts after the gaps in this row are fixed. |
| S2-07 / TASK-01 | Task creation | Developed but Unverified | `CreateTask.jsx`; POST `/api/tasks`; `task.controller.createTask`; `Task`, refs/worksite/jurisdiction. | No direct create task integration/browser test name; CI pass not proof of this workflow. | Reuse after targeted verification; do not duplicate existing implementation. |
| S2-08 / TASK-05,06 | Task assignment | Developed but Unverified | `CreateTask.jsx`, `TaskDetail.jsx`; create/update task endpoints, assignment history; `Task.assignedTo/assignedBy`. | Issue-assignee tests are not equivalent to task assignment/reassignment; race/authorization paths need dedicated tests. | Reuse after targeted verification; do not duplicate existing implementation. |
| S2-09 / TASK-07,08 | Task status management | Partially Developed | PATCH `/:id/status`, `/:id/advance`; `Task.statusHistory`; SupervisorDashboard/TaskDetail; final transition integration test. | Coarse status and workflow stage coexist; no complete state transition matrix or browser state workflow. | Reuse existing parts after the gaps in this row are fixed. |
| S2-10 / TASK-10 | Task prioritization | Developed but Unverified | `Task.PRIORITIES` low/medium/high/urgent; create/edit/filter UIs and query handling. | No direct priority persistence/filter test identified. | Reuse after targeted verification; do not duplicate existing implementation. |
| S2-11 / WORK-02..04 | Worker task dashboard | Developed but Unverified | `WorkerPortal.jsx` uses GET `/api/tasks`; `Task`; E2E confirms assigned task visible and foreign task omitted. | Listing is tested; worker status, deadline, offline detail and completion journey are not. | Reuse after targeted verification; do not duplicate existing implementation. |
| S2-12 / TASK-09; WORK-05 | Worker task completion | Partially Developed | Worker TaskDetail and EvidenceUpload, task statuses, issue corrective closure can set linked Task closed. | No direct worker completion flow and full acceptance; completion/validation state relationship needs explicit end-to-end coverage. | Reuse existing parts after the gaps in this row are fixed. |
| S2-13 / EVID-19..22; ISS-01..04 | Task submission and approval | Partially Developed | Evidence POST, issue `/evidence/:id/decision`, review history, IssueCenter, EvidenceViewer; `Evidence`, `Issue`. | Review path exists but full submit→decision→task transition browser/API journey not evidenced. | Reuse existing parts after the gaps in this row are fixed. |
| S2-14 / EVID-01..06 | Evidence upload | Developed but Unverified | `EvidenceUpload.jsx`; POST `/api/evidence`; Multer `singlePhoto`; signature check; test `server file signature validation distinguishes genuine JPEG/PNG headers`. | No multipart API E2E, spoofed MIME/size/path traversal/abort matrix. Header signature check is not full decode. | Reuse after targeted verification; do not duplicate existing implementation. |
| S2-15 / EVID-23,24 | Evidence storage | Partially Developed | Files saved under `server/uploads` using random filename; metadata in Evidence; authenticated `/api/evidence/file/:id`. | Local disk only; not durable/shared/at-rest encrypted/retention-managed; unsuitable for horizontal production without shared storage. | Reuse existing parts after the gaps in this row are fixed. |
| S2-16 / EVID-16..25 | Evidence viewing and verification | Developed but Unverified | EvidenceViewer; GET `/api/evidence/task/:taskId`, `/file/:id`; decision endpoint under issues; scope enforced in controllers. | No complete browser viewing/verification flow; file access checks only sampled in scope tests. | Reuse after targeted verification; do not duplicate existing implementation. |
| S2-17 / EVID-26..29 | Evidence validation | Developed but Unverified | IssueCenter validation/rejection/flag UI; issue controller `decideEvidence`, `flagEvidenceDiscrepancy`; DB audit/flag test. | Flag behavior has DB coverage; broad validate/reject/error/history workflow not verified end to end. | Reuse after targeted verification; do not duplicate existing implementation. |

### Stage 3 — Advanced functionality (15 features)

| ID / legacy ID | Feature | Status | Implementation / DB / API / test evidence | Limitation and next proof | Reuse disposition |
|---|---|---|---|---|---|
| S3-01 / OFF-01,04 | Offline application support | Partially Developed | EvidenceUpload listens to online state; IndexedDB stores task bundles and evidence queue; OfflineSyncManager starts on reconnect. | No offline browser test; it is offline-tolerant evidence capture, not a complete offline application. | Reuse existing parts after the gaps in this row are fixed. |
| S3-02 / OFF-01..05 | Offline data storage | Developed but Unverified | `offlineEvidenceStore.js`: IndexedDB `tasks` and `evidenceQueue`; cache/get/queue/update/remove/clear methods. | No storage migration/quota/encryption/isolation tests. Same-origin scripts can read data; cache clear failure is swallowed. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-03 / OFF-06..11,16,19 | Data synchronization | Developed but Unverified | `offlineEvidenceSync.js`, `OfflineSyncManager.jsx`: online trigger, list queued entries, check existing task evidence, upload, remove on success, retries. | No offline/online/reload browser execution; retry count/backoff/idempotency assurance limited; concurrency is only process/page-local. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-04 / OFF-12..15 | Conflict handling during synchronization | Partially Developed | A 409 marks queue row `status:'conflict'`; error text/attempt count stored. | No conflict resolution UI or user choice, no tested recovery/interrupted sync or progress workflow. | Reuse existing parts after the gaps in this row are fixed. |
| S3-05 / ISS-10 | Grievance management | Developed but Unverified | `IssueCenter.jsx`; issue model type includes `grievance`; POST/list/detail and internal reference number. | Internal registration only; no public intake, case SLA policy approval, complete browser test or external complaint channel. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-06 / ISS-18, WORK-10 | Issue reporting | Developed and Verified | Worker task detail issue form, POST `/api/issues`; test `Worker can report an issue for own assignment but cannot use another task ID`; CI suite passed. | Verified own-vs-foreign task behavior; not full grievance/notification workflow. | Reuse; retain regression coverage for this verified slice. |
| S3-07 / ISS-12..17, CA-01..15 | Issue assignment and resolution | Partially Developed | Issue assignees/assign/transition/escalate/corrective-action/submit/verify endpoints and IssueCenter; `Issue`, `CorrectiveAction`; assignment/flag/final task tests. | No full issue→corrective action→rework→verification→closure E2E; status history and notifications across multi-write boundaries need failure testing. | Reuse existing parts after the gaps in this row are fixed. |
| S3-08 / SLA-01 | SLA configuration | Developed but Unverified | Workflow stage `slaHours`, escalation rules; JSON config editor; WorkflowDefinition. | No product-level validated policy or Admin config/browser test; no dedicated SLA management page. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-09 / SLA-02..04 | SLA tracking | Developed but Unverified | `slaMonitor.js` scans overdue Task/Issue records; due timestamps, lease model; test `SLA monitor lease serializes replicas and permits safe expiry takeover`. | Lease is only tested; overdue detection, dedupe, event timing, missed windows and load are not demonstrated. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-10 / SLA-05..14 | Escalation management | Developed but Unverified | Issue escalation route; rules/role and SLA job; timeline, notification/audit calls; IssueCenter. | No route-to-user authority mapping config; no full role routing, duplicate prevention, or scheduled escalation E2E. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-11 / CA-01..18 | Corrective action management | Developed but Unverified | `CorrectiveAction.js`, issue controller endpoints, `correctiveEvidence.controller.js`, IssueCenter. | No complete DB/browser lifecycle proof, pagination/queue UI, upload security matrix or failure atomicity. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-12 / AUD-01..15 | Audit logs | Developed but Unverified | `auditChain.js`, AuditLog model/hooks, audit UI and Admin APIs; hash/canonicalization unit tests; permission matrix E2E queries audit evidence. | No current full write/tamper/concurrency/transaction proof; process-local queue is not a distributed sequencer; DB root can rewrite chain. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-13 / NOT-01..18,20 | Notification system | Developed but Unverified | Notification model/service/controller/UI; in-app inbox and issue/task lifecycle calls; dedupe key index. | CI suite passes but no named test proves all triggers, recipient scope, persistence, delivery ordering or failure recovery. No email channel. | Reuse after targeted verification; do not duplicate existing implementation. |
| S3-14 / NOT preferences | Notification preferences | Not Developed | No preference fields/model/routes/UI identified. | Add only after preference semantics/consent are specified. | No implementation to reuse; confirm scope before building. |
| S3-15 / NOT delivery | Notification delivery and status tracking | Partially Developed | In-app notifications have unread/read/readAt and list/mark endpoints; trigger paths and dedupe. | No email/push/SMS delivery, delivery attempt/status model, retry/outbox, or delivery receipt; “status” is inbox read state only. | Reuse existing parts after the gaps in this row are fixed. |

### Stage 4 — Intelligence and reporting (16 features)

| ID / legacy ID | Feature | Status | Implementation / DB / API / test evidence | Limitation and next proof | Reuse disposition |
|---|---|---|---|---|---|
| S4-01 / DASH-01 | Admin dashboard | Developed but Unverified | Shared `/dashboard/summary`, Admin task page; Admin summary includes active user total. | No dedicated metrics dashboard visualized for Admin and no DB aggregate/E2E dashboard test. | Reuse after targeted verification; do not duplicate existing implementation. |
| S4-02 / DASH-03 | Supervisor dashboard | Developed but Unverified | `SupervisorDashboard.jsx`, task APIs and shared scoped summary. | Task list UI exists; role-specific dashboard aggregate behavior not separately tested. | Reuse after targeted verification; do not duplicate existing implementation. |
| S4-03 / DASH-02 | Officer dashboard | Developed but Unverified | `OfficerDashboard.jsx`, task APIs and shared scoped summary. | Same: build is not dashboard functional proof; no aggregate E2E. | Reuse after targeted verification; do not duplicate existing implementation. |
| S4-04 / DASH-04 | Worker dashboard | Developed but Unverified | `WorkerPortal.jsx` GET `/api/tasks`, shared scoped summary. | Assignment list is tested; role-specific metrics are not. | Reuse after targeted verification; do not duplicate existing implementation. |
| S4-05 / DASH-05..17 | Role-specific metrics | Partially Developed | `dashboard.controller.summary`: task status counts; issue status/severity; overdue tasks/issues; by-scheme counts; total active users only for Admin. | No per-worker performance metric, evidence verification metric, detailed jurisdiction aggregate or full metric correctness test. | Reuse existing parts after the gaps in this row are fixed. |
| S4-06 / DASH-18,19 | Analytics | Partially Developed | Mongo aggregate task counts by scheme/status and issues by status/severity, basic filters in dashboards/reports. | No analytical model/time-series/trends, interactive dashboard filters or DB aggregation regression/performance suite. | Reuse existing parts after the gaps in this row are fixed. |
| S4-07 / REP-01..09 | Report generation | Developed but Unverified | `reportService.reportRows`, `columnsFor`, `pdfBuffer`, report controller; types tasks/issues/sla/escalations/audit. | Unit validates output format/columns, not DB-backed report rows, API authorization or semantic accuracy. Evidence/grievance/corrective/closure-specific datasets absent. | Reuse after targeted verification; do not duplicate existing implementation. |
| S4-08 / REP-14 | Report filtering | Developed but Unverified | Report UI filters dates/scheme/jurisdiction; `dateFilter`, `reportRows` validates dates and scopes. | No DB/API integration matrix for filters, boundary dates and unauthorized filters. | Reuse after targeted verification; do not duplicate existing implementation. |
| S4-09 / REP-12,13 | Report export | Developed but Unverified | GET `/api/reports/:type.csv|pdf`; CSV quoting/formula mitigation, small handwritten PDF builder; tests CSV/PDF unit cases. | No browser download validation or large-data/client-compat test; max 10,000 rows and simple PDF. | Reuse after targeted verification; do not duplicate existing implementation. |
| S4-10 / perf monitoring | Performance monitoring | Not Developed | No APM, telemetry, request timing, metrics endpoint, dashboards/alerts; health is router/process only. | Add observability choice and SLOs during deployment planning, not as an assumed existing feature. | No implementation to reuse; confirm scope before building. |
| S4-11 / DASH-15, REP-10 | Scheme performance analysis | Partially Developed | Dashboard `byScheme` task totals/status and scheme-filtered exports. | No trend, comparison, outcome or normalized performance analysis; no aggregation tests. | Reuse existing parts after the gaps in this row are fixed. |
| S4-12 / DASH-06..08 | Task completion analysis | Partially Developed | Dashboard task status/overdue counts and report task rows. | Basic counts only; no historical completion trends, denominator definitions or independent DB metric tests. | Reuse existing parts after the gaps in this row are fixed. |
| S4-13 / worker performance | Worker performance analysis | Not Developed | No worker scorecard, productivity/quality analytics or dedicated endpoint found. | Define fair, policy-approved indicators before implementation. | No implementation to reuse; confirm scope before building. |
| S4-14 / DASH-14, REP-05..06 | SLA performance analysis | Partially Developed | Dashboard overdue task/issue counts; SLA/escalations report rows; SLA monitor. | No SLA compliance percentages/trend by role/scheme, no end-to-end test or load results. | Reuse existing parts after the gaps in this row are fixed. |
| S4-15 / EXT-01..07 | External integrations | Not Developed | External reference fields only; README explicitly says no live NMMS/e-Shram/MIS connection; no integration clients/config. | Integration owners/API contracts/security/consent are dependencies. Do not treat reference fields as integration. | No implementation to reuse; confirm scope before building. |
| S4-16 / EXT error handling | Integration error handling | Not Developed | No live external service client or integration-specific error state/retry/logging. | Becomes applicable when a real integration is authorized. | No implementation to reuse; confirm scope before building. |

### Stage 5 — Quality and deployment (22 features)

| ID / legacy ID | Feature | Status | Implementation / DB / API / test evidence | Limitation and next proof | Reuse disposition |
|---|---|---|---|---|---|
| S5-01 / SEC-01..04,08 | Authentication security | Partially Developed | bcrypt cost 12, JWT issuer/audience/expiry, DB sessions, generic errors, HMAC throttle, CSP. | LocalStorage bearer is exposed to XSS; no cookie architecture/CSRF review closure, penetration test or secret rotation evidence. High risk remains. | Reuse existing parts after the gaps in this row are fixed. |
| S5-02 / SEC-05..06 | Authorization security | Developed but Unverified | Global matrix, role middleware, query/task scope; integration/browser cases for denials. | Sampled route coverage, not every role/action/resource/object and two-jurisdiction matrix. | Reuse after targeted verification; do not duplicate existing implementation. |
| S5-03 / RBAC-10..22 | Role and scope enforcement | Developed but Unverified | `scope.js`, controller scopes, route role gates; Worker and Officer cross-scope tests. | Full endpoint × role × scheme × jurisdiction and write-path matrix absent. | Reuse after targeted verification; do not duplicate existing implementation. |
| S5-04 / BACK-09 | Input validation | Developed but Unverified | express-validator, Mongoose enums/limits, controller allowlists, bounded paging/date checks. | Many validations exist but no comprehensive boundary/fuzz/schema/API validation campaign. | Reuse after targeted verification; do not duplicate existing implementation. |
| S5-05 / SEC-07, BACK-01..02 | API security | Developed but Unverified | JWT auth, RBAC/scope, 1 MiB JSON cap, CORS, generic 500 response, duplicate/cast/validation handler. | No dedicated NoSQL injection/API fuzz/headers/CSRF pentest; error logging is console-only. | Reuse after targeted verification; do not duplicate existing implementation. |
| S5-06 / SEC-14..16 | File upload security | Developed but Unverified | Multer JPG/PNG, extension/MIME allowlist, 5 MiB, random filename, signature check, authenticated scope-checked file route; signature unit test. | No multipart exploit matrix, image decoder, antivirus, path traversal/orphan cleanup tests, at-rest protection or durable storage. | Reuse after targeted verification; do not duplicate existing implementation. |
| S5-07 / SEC-18 | Secret management | Partially Developed | `.env.example`, `security.js` startup length/placeholder/JWT lifetime checks; `.env` ignored. | No secret manager, rotation, uniqueness/entropy verification, deployment injection or audited production config. | Reuse existing parts after the gaps in this row are fixed. |
| S5-08 / SEC-10 | CORS configuration | Developed and Verified | `corsPolicy.js`; production exact configured origins/fail closed; `CORS permits exact production origins and denies development wildcard origins in production` passed CI. | No deployed host/origin test; Vite dev `allowedHosts:true` is broader than production guidance. | Reuse; retain regression coverage for this verified slice. |
| S5-09 / SEC-12 | HTTPS/TLS configuration | Not Developed | No TLS terminator/cert/HTTPS redirect/HSTS configuration in repo; docs prescribe trusted ingress. | Must be implemented/tested at deployment environment; production platform is absent. | No implementation to reuse; confirm scope before building. |
| S5-10 / SEC-11 | Security headers and CSP | Partially Developed | Express security header middleware; Vite dev/preview CSP response headers; production CSP meta; local earlier build verified meta omits `frame-ancestors`. | No production host response policy/HSTS verification; CSP meta cannot enforce `frame-ancestors`; no helmet/report-only/report-uri. | Reuse existing parts after the gaps in this row are fixed. |
| S5-11 / TEST-01.. | Backend unit tests | Developed and Verified | Node built-in test runner; `foundation.test.js`, `report-and-upload.test.js`; CI test step passed on merge SHA. | Exact counts unavailable from CI log; local tests couldn't load missing dependencies; scope is small relative to service code. | Reuse; retain regression coverage for this verified slice. |
| S5-12 / TEST frontend | Frontend tests | Developed but Unverified | One Playwright-core E2E script, `permission-matrix.browser.mjs`, passed in CI. | No React Testing Library/Vitest/component/unit/accessibility tests; only one long E2E journey. | Reuse after targeted verification; do not duplicate existing implementation. |
| S5-13 / TEST DB | Database integration tests | Developed and Verified | Supertest/Mongoose fixtures in integration tests; CI uses MongoDB 7 `_test` DB and server test step passed. | Exact TAP output unavailable; local cases skipped due missing MongoDB/dependencies. Test coverage remains selective. | Reuse; retain regression coverage for this verified slice. |
| S5-14 / TEST API | API integration tests | Developed and Verified | Supertest against Express for auth, task scope, issue, scheme, permission matrix, admin and throttle flows; CI passed. | Not a complete API route inventory/role/method matrix; exact test totals unavailable. | Reuse; retain regression coverage for this verified slice. |
| S5-15 / TEST-18 | End-to-end tests | Developed and Verified | Playwright-core launches Chromium and production preview; tests login/role/scope/matrix/Admin/profile/password/logout; CI step passed. | One browser journey only; no offline/full lifecycle, upload, responsive/accessibility, broader issue/SLA flows. | Reuse; retain regression coverage for this verified slice. |
| S5-16 / TEST-23 | Regression tests | Developed and Verified | Node unit/integration suite and one browser regression; all CI steps passed on exact merge SHA. | Regression breadth is limited; manual checklist is not execution evidence. | Reuse; retain regression coverage for this verified slice. |
| S5-17 / TEST-22 | Performance testing | Not Developed | `docs/performance-audit.md` is a plan; no load/explain/latency benchmark executed. | Require representative dataset, SLOs and benchmark harness before claiming performance. | No implementation to reuse; confirm scope before building. |
| S5-18 / SEC-24 | Error logging and monitoring | Partially Developed | Express logs 500s, health endpoint, local page errors/toasts. | No structured logger, alerting, metrics, traces, error aggregation or retention policy. | Reuse existing parts after the gaps in this row are fixed. |
| S5-19 / production build | Production build | Developed and Verified | Vite `build` step passed CI 48965395681. | Build is not deployment/readiness proof; local command fails without installed Vite. | Reuse; retain regression coverage for this verified slice. |
| S5-20 / DOC-21 | Deployment configuration | Partially Developed | Setup/deployment guide and env templates; dev scripts; CI build/test. | No Docker/Compose/IaC/host/proxy/release workflow. Production configuration is external and unverified. | Reuse existing parts after the gaps in this row are fixed. |
| S5-21 / SEC-23 | Backup and recovery | Not Developed | Docs call for backup policy; no backup job, retention policy or restore test/config. | Need RPO/RTO, encrypted backup, restore drill and evidence. | No implementation to reuse; confirm scope before building. |
| S5-22 / SEC readiness | Production readiness | Partially Developed | Security audit, deployment checklist, env checks, CI and several hardening controls exist. | Not production-ready: high XSS/token risk, no real ingress/TLS/HSTS, durable storage, backup/restore, monitoring, full role/scope matrix, load/pentest or operational approval. | Reuse existing parts after the gaps in this row are fixed. |

## Reuse/coverage interpretation and critical defects

No code is recommended for wholesale rebuild based on the observed architecture. High-priority unresolved risks/limitations: localStorage bearer-token XSS; incomplete exhaustive authorization matrix; no deployed TLS/HSTS/response CSP proof; single-host filesystem evidence storage; no backup/restore/observability; process-local audit sequencing and no independent head anchor; incomplete full lifecycle/offline/browser tests; missing email/external integrations; stale README/deployment/report claims.

Existing documents disagree on whether browser E2E/DB integration was ever run. For this audit, the direct current-commit evidence is the green exact-SHA GitHub run 48965395681. Older reports describing pending tests are historical; they are not silently erased. Conversely, a CI run does not imply every feature in the stage tables was exercised.

## Files created by this audit

- `docs/reports/16-complete-existing-development-audit.md` — this inventory.
- `docs/reports/17-module-reusability-assessment.md`
- `docs/reports/18-five-stage-development-roadmap.md`
- `docs/reports/19-existing-test-and-verification-report.md`

## Stage 1 implementation follow-up — 2026-12-11 UTC

This dated reassessment applies to the current Stage 1 branch, not the audit branch/SHA recorded above. The original table is retained as the baseline; its classifications and evidence are not silently rewritten. The pre-code plan is `docs/reports/20-stage-1-implementation-plan.md`.

### Changes and current feature dispositions

| Stage 1 feature | Updated implementation/evidence | Current disposition |
|---|---|---|
| S1-05 Models/relationships | Added MongoDB integration assertions for current Mongoose refs, User/Session unique indexes, session expiry TTL, and populated User→Scheme relationship. The full server test step passed in CI run `49288561203` on commit `d6a303b`; local execution skipped DB cases. | Implemented; narrowly verified on that SHA. Broader cascade/partial-write semantics remain documented as MongoDB references, not relational guarantees. |
| S1-15 RBAC | Added an executable route inventory that visits every mounted route/method × each of four roles, checks resource/action mapping and actual `requireRole` metadata; local test passes. Added DB API role checks for shared endpoints, Admin-only controls, task-create route gates, absent defaults, malformed partial override, and existing two-scheme/jurisdiction/assignment negative tests. The server integration step passed on `d6a303b`; no full real-HTTP endpoint × role × every data-scope Cartesian suite is claimed. | Implementation retained; verification materially expanded, but still **PARTIAL / NOT FULLY VERIFIED** against exhaustive endpoint/object-scope acceptance. |
| S1-17 role-specific dashboards | Admin now lands on a dedicated Admin dashboard reusing the existing live, scoped aggregate; Admin task list remains at `/admin/tasks`. Dashboard summary integration tests assert known counts for all four roles and omit Admin-only totals from non-Admin results; server test step passed on `d6a303b`. Browser E2E reached the Admin dashboard and checked its heading/links, then failed at the desktop overflow assertion before remaining journeys. | Admin metrics screen implemented; integration/UI proof incomplete pending a successful current-head browser run. |
| S1-19 responsive UI | E2E asserts login, dashboard at phone/tablet/desktop, Admin navigation, and user administration at mobile widths. Run `49288561203` exposed horizontal page overflow at 1440px; Navbar was revised in `57d0895`. Follow-up run `49288946056` on `57d0895` also failed in the browser step, but its GitHub annotation was truncated by expected 401/403 console noise before the final assertion. The responsive fix is therefore **not verified**. | **Failed on `d6a303b`; fix implemented, subsequent browser outcome unknown, verification pending.** |
| S1-20 errors/loading | E2E definitions include dashboard loading, simulated 500, network failure, recoverability, and no stack/secret disclosure. Run `49288561203` stopped at responsive overflow. Follow-up `49288946056` failed later/unknown; logs do not establish whether all new error-state assertions ran. | Implemented in source/test definition; verification pending. |
| S1-21 basic settings | No general settings model/page/API exists; scheme and workflow editors are separate. Requirements for settings fields, scope, editor roles, defaults/reset, audit, and security semantics are not specified. | **BLOCKED / NOT IMPLEMENTED.** No generic setting store or assumed security policy added. Mandatory Stage 1 acceptance cannot pass while this requirement is unresolved. |
| Browser authentication/security (cross-cutting) | Replaced browser localStorage JWT and Authorization injection with an HttpOnly `karmasetu_session` cookie, `SameSite=Lax`, `Path=/api`, expiry and production `Secure`; login JSON no longer returns a token. Added exact allowed-Origin checks for cookie-authenticated unsafe methods and cookie clearing/revocation on logout/password change/invalid session. Server DB test step passed on `d6a303b`; browser login successfully reached the Admin dashboard before the later responsive assertion failed. | High bearer-token theft exposure from localStorage is mitigated for browser credentials. Same-origin XSS can still perform authenticated requests; production TLS/CSP/origin deployment validation and successful whole E2E remain required. Explicit Bearer support is retained for API clients. |
| Admin account lifecycle | Added Admin password-reset DB coverage (hash, credential switch, audit, session revocation) and E2E reset/login flow; server integration step passed on `d6a303b`, but browser failed before user lifecycle section. Existing create/edit/activate/deactivate safeguards remain. | API/DB coverage passed on `d6a303b`; browser lifecycle after reset remains unverified on current branch. |

### Verification record on the Stage 1 branch

- Local `npm ci`, `npm --prefix server ci`, and `npm --prefix client ci`: **PASS**, lockfiles unchanged.
- `npm --prefix server run check`: **PASS**.
- `node --check client/tests/e2e/permission-matrix.browser.mjs`: **PASS**.
- `npm --prefix server test`: **25 passed, 0 failed, 32 skipped** (57 total) in the latest local run; all 31 auth/scope/demo DB integration cases plus the DB demo seed case were skipped because no local MongoDB URI/service was available. The pure route inventory, cookie attributes/expiry, and CSRF unit tests passed locally.
- `npm --prefix client run build`: **PASS** (142 modules).
- Server production audit, client audit, and root `npm audit`: **PASS**, 0 reported vulnerabilities for each on the installed lockfiles.
- CI run [49288220893](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49288220893), SHA `76ea5b59316d759b7d77a0283921ec461de9f882`: server test step failed because the empty Mixed permissions fixture was minimized by Mongoose and correctly behaved as no override (defaults applied). Fixture corrected; do not count this run as passing.
- CI run [49288561203](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49288561203), server test and client build steps passed after fixture correction; Playwright failed on the Admin dashboard's 1440px page-level horizontal overflow. Navbar fix committed as `57d0895`.
- CI run [49288946056](https://github.com/gshreeskandaupadya-boop/Y_is-this-project/actions/runs/49288946056), SHA `57d08956a11c06babc79c2588fdcdfe87ba07b48`: server test and client build steps passed; browser step still failed after the navigation change. The annotation contained expected 401/403 console messages and was truncated before the final assertion; result-log/artifact downloads returned EOF. The final assertion is **unknown**, not presumed to be a product failure or a pass. CI browser-log artifact upload and expected authorization console-noise suppression are added to the current working changes so the next run is diagnosable. Exact CI TAP counts remain unavailable.

The current Stage 1 acceptance decision is **NOT ACCEPTED**: responsive fix awaits CI verification, S1-20 and the Admin browser lifecycle remain unverified, broad route × role × object-scope verification remains incomplete, and S1-21 requirements are blocked. This addendum does not change any Stage 2–5 assessment or authorize later-stage work.

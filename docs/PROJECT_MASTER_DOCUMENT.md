# KarmaSetu — Project Master Document

**Purpose:** Single maintained reference for the application, its architecture, user workflows, setup, API surface, security controls, verification evidence, current gaps, and staged delivery plan.

**Documentation rule:** This document replaces the previous collection of incremental reports and overlapping guides. Keep new project decisions, corrections, and test evidence here. Do not copy historical claims forward as current verification.

---

## 1. Project overview

KarmaSetu is a configurable cross-scheme digital workflow and accountability application for rural-development programmes. It supports role-based work allocation, field execution, evidence submission and review, issue/grievance handling, corrective actions, auditability, scoped reporting, notifications, and offline-tolerant evidence capture.

The application is a workflow and accountability layer. It does **not** claim live integration with government systems such as NMMS, e-Shram, or scheme MIS. External reference values are stored as references only unless a separately approved integration is implemented.

### Core outcomes

- One controlled application for Admin, Officer, Supervisor, and Worker users.
- Scheme-specific workflow definitions with versioning and task/issue version pins.
- Server-enforced role, scheme, jurisdiction, assignment, ownership, and parent-resource boundaries.
- Evidence and decision history connected to the relevant task.
- Issue and corrective-action lifecycle with verification-gated closure.
- Audit history, notifications, scoped dashboards, and CSV/PDF exports.
- Offline-tolerant evidence queue for supported Worker workflows.

## 2. Current delivery status

### Current stage decision

**Stage 1: NOT ACCEPTED. Stage 2: NOT STARTED.**

The supplied Stage 1 closure checkpoint reports:
- 12 route modules, 13 controllers, 14 models, and relevant middleware/services reviewed.
- 57 method/path entries: 56 protected endpoints and public `POST /api/auth/login`.
- A 224-cell protected route × four-role inventory.
- No new controller-level authorization defect confirmed in that review.
- Remaining direct API verification gaps for valid task edit/reassignment, authorized file streaming and multipart corrective upload, evidence decision, corrective-action verification/rework, and workflow-version mutation.
- Production TLS, HSTS, response-header CSP, real ingress cookie behavior, origin/proxy configuration, and production secret/database controls remain blocked until a deployment environment exists.

The owner-provided latest checkpoint states:
- Branch `arena/62214b2b-y-is-this-project`.
- Reported exact HEAD `ba98d95cf978cc796f8deaa54323baba54ae972e`.
- Reported exact-head CI run `49333448787` passed MongoDB-backed server tests, syntax checks, production build, Chromium E2E, and dependency audits.
- Local tests: 26 passed, 0 failed, 41 skipped because MongoDB was unavailable locally.
- CI artifact/log downloads returned EOF, so exact TAP/browser assertion counts are unavailable.
- PR #19 remains open and unmerged.
- General S1-21 / ADMIN-09 settings remain excluded from Stage 1 by the product-owner decision.

**Important source-provenance limitation:** The ZIP's embedded Git metadata is not the Git metadata for the nested application source. The archive's `.git` directory reports branch `main` and HEAD `94554dda138fdfbc6be27791e99dd4bef8e77604`, while the application files are nested under `Y_is_this_project/` and are not the files tracked at that Git root. The reported `ba98d95...` commit therefore cannot be independently established from this ZIP. The stale `.git` directory was excluded from the cleaned package rather than shipped as misleading metadata. Treat the branch, SHA, PR, and CI details above as owner-provided checkpoint information until the matching repository snapshot is supplied.

### Corrections made during this ZIP review

1. **Corrective evidence state guard:** The corrective evidence upload controller now allows attachment only while a corrective action is `pending` or has been returned for rework (`rejected`). It rejects replacement after `submitted` or `verified`, preserving the submitted/verified evidence snapshot. The assigned-user/Admin authorization check occurs before the state response to avoid exposing lifecycle state to an unauthorized caller.
2. **Four focused MongoDB integration tests added** to `server/test/integration/auth-scope-issue.test.js`:
   - Valid task edit/reassignment, including out-of-jurisdiction reassignment denial and assignment-history persistence.
   - Officer evidence rejection, persisted review history, and linked issue creation.
   - Multipart corrective evidence upload, authorized/foreign file streaming, rework, resubmission, verification-gated closure, and rejection of post-submission/post-verification replacement.
   - Admin workflow-version creation/activation/deactivation and preservation of existing task version pins.

These are **new code and test changes in this cleaned snapshot**, not yet verified by the reported GitHub CI run. The available environment had no MongoDB service and dependency installation could not complete because `registry.npmjs.org` DNS resolution failed (`EAI_AGAIN`). Server JavaScript and browser-test MJS syntax checks passed after the changes. `npm --prefix server test` was attempted but could not load the suites because dependencies such as `express`, `mongoose`, `dotenv`, and `jsonwebtoken` were absent; no test assertions ran in that attempt. The client build, dependency audits, MongoDB integration tests, and browser E2E could not be run against this corrected snapshot. Do not classify these environment-blocked commands as application test failures or as passes, and do not mark Stage 1 accepted on the strength of unexecuted tests.

## 3. Technology and architecture

### Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS, React Router |
| Backend | Node.js, Express 4 |
| Database | MongoDB with Mongoose |
| Authentication | bcrypt password hashes, JWT claims, persisted/revocable sessions |
| Browser session | HttpOnly `SameSite=Lax` cookie; `Secure` in production; exact-Origin checks for cookie-authenticated unsafe methods |
| Uploads | Multer, local private upload directory, JPG/PNG allowlist, 5 MiB limit, signature-byte check |
| Offline support | IndexedDB evidence queue |
| Tests | Node built-in test runner, Supertest integration tests, Playwright Chromium browser journey |
| CI | GitHub Actions with MongoDB service |

### Request path

1. React client sends requests to the Express API.
2. Authentication middleware validates the bearer token or browser session cookie and reloads the live user/session state.
3. Route role gates and persisted permission-matrix checks enforce action eligibility.
4. Controller/service logic enforces object-level scope and parent-resource ownership.
5. Mongoose reads/writes MongoDB.
6. Significant actions append audit records and may create notifications.
7. Responses expose safe projections; private evidence is streamed through authenticated API routes.

### Main repository structure

```text
KarmaSetu/
├── .github/workflows/ci.yml
├── .env.example
├── .env.demo.example
├── .gitignore
├── package.json
├── package-lock.json
├── client/
│   ├── src/
│   │   ├── api/
│   │   ├── components/
│   │   ├── context/
│   │   └── modules/
│   ├── tests/e2e/
│   └── package.json
├── server/
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── seed/
│   ├── services/
│   ├── test/
│   ├── uploads/
│   └── package.json
├── docs/PROJECT_MASTER_DOCUMENT.md
└── reference-materials/
```

`reference-materials/` retains the supplied mini-project instructions, detailed problem statement, original PDF, presentation template, and project prompt. These are source/reference materials, not runtime dependencies.

## 4. Roles and authorization model

| Role | Intended access |
|---|---|
| Admin | System-wide user, scheme, workflow, permission, audit, and task administration. |
| Officer | Work and review functions limited by assigned schemes and jurisdiction; can create/assign tasks, review evidence, and manage scoped issues/corrective actions. |
| Supervisor | Assigned tasks within granted schemes and matching jurisdiction; can perform permitted execution and corrective-action steps. |
| Worker | Own assigned tasks within granted schemes and matching jurisdiction; can start work, submit evidence, raise issues, and complete assigned corrective actions. |

### Required authorization layers

- Authentication: anonymous requests must be rejected on protected routes.
- Route role: role-specific endpoints must reject ineligible roles.
- Persisted permission: resource/action grants must be checked server-side.
- Object scope: scheme and jurisdiction must be derived/checked against stored records, not trusted from query/body values.
- Assignment: Worker/Supervisor task operations must bind to the authenticated assignee where required.
- Parent scope: evidence, issue, corrective-action, and nested-resource access must resolve and authorize the parent task.
- Ownership: notification reads/updates must bind to the authenticated recipient; profile operations must bind to the live user.
- Mutation allowlists: request bodies must not change server-owned identity, role, scheme, jurisdiction, assignment, workflow, status, or audit fields unless a specific authorized operation permits it.

### Stage 1 route inventory baseline

The supplied closure review reports 57 method/path entries: 56 protected and public `POST /api/auth/login`. The protected route × role inventory contains 224 cells. The reported method totals are 26 GET, 18 POST, 12 PATCH, 1 PUT, and no DELETE routes. If routes change, regenerate the executable inventory and update this baseline; do not assume the counts remain current.

## 5. Functional modules

### Authentication and account management
- Login/logout, live profile, password change, Admin password reset.
- Persisted sessions and revocation on logout/password/access changes.
- Admin-created accounts for all four roles.
- Active/inactive account handling and safe user projections.
- Login failure throttling backed by MongoDB TTL buckets.

### Scheme and permission administration
- Fixed scheme catalogue with Admin-managed updates.
- Role/resource/action permission matrix with Admin-only mutation.
- Non-Admin scheme visibility limited to granted schemes.

### Workflow configuration
- Admin creates workflow definitions, creates versions, activates/deactivates versions.
- Definitions contain ordered stages, task transitions, issue transitions, evidence requirements, and escalation rules.
- Tasks and issues pin the workflow ID/version used at creation; activating a later version must not silently rewrite existing records.
- Workflow JSON is configuration input and must pass server-side validation.

### Tasks
- Create, list, filter, paginate, detail, edit, pre-start reassignment, comments, start, and workflow-controlled progression.
- Task lists and object reads are scoped server-side.
- Assignment history, status history, audit events, and notifications are recorded.
- Existing task edits are restricted after evidence submission/validation/closure.

### Evidence
- Original evidence submission is tied to an in-scope assigned task.
- Scheme-configured requirements determine photo, geotag, timestamp, and remarks requirements.
- Upload allowlist: JPG/PNG; maximum 5 MiB; server-generated filename; signature-byte check.
- Private file preview/download is authenticated and parent-task scoped.
- Original evidence review supports validation/rejection; rejection requires a reason and creates a linked issue.
- Corrective evidence is linked to its issue/task and assigned action. Upload is allowed while pending or after rework; replacement after submission/verification is rejected by the new guard.

### Issues, grievances, SLA, and corrective actions
- Create and list scoped issues; search and paginate.
- Assign/reroute to eligible active staff in the same scope.
- Escalation follows configured workflow/rules.
- Corrective actions are assigned to eligible users.
- Assigned user uploads corrective evidence and submits progress.
- Officer/Admin requests rework or verifies completion.
- Successful verification is the only corrective-action path that closes the issue/task.

### Notifications, audit, dashboards, and reports
- In-app notifications are recipient-scoped.
- Dashboard aggregates are based on server-side task scope.
- CSV/PDF exports are bounded to caller scope; audit access/export is Admin-only.
- Audit entries use a SHA-256 hash chain with sequence/link verification.
- Audit chain is tamper-evident, not tamper-proof against privileged database operators.

### Offline evidence
- IndexedDB stores queued evidence locally and reconciles before retry.
- The UI must distinguish locally queued evidence from server-accepted evidence.
- Queue data is cleared on logout.
- Local browser storage is not encrypted and is accessible to same-origin scripts; shared-device and retention risks remain.

## 6. API route map

All paths below are mounted under `/api`. Route-level authentication and role restrictions are enforced in the route modules; object-level restrictions are enforced in controllers/services.

| Module | Methods and paths |
|---|---|
| Auth | `POST /auth/login` (public); `GET /auth/me`; `POST /auth/logout`; `POST /auth/change-password` |
| Users | `GET /users/me/summary`; `PATCH /users/me/profile`; `GET /users`; `POST /users`; `GET /users/:id`; `PATCH /users/:id`; `PATCH /users/:id/status`; `PATCH /users/:id/password` |
| Schemes | `GET /schemes`; `GET /schemes/admin`; `PATCH /schemes/:id` |
| Permissions | `GET /permissions`; `PUT /permissions` |
| Workflows | `GET /workflows`; `POST /workflows`; `POST /workflows/:id/versions`; `PATCH /workflows/:id/activate`; `PATCH /workflows/:id/deactivate`; `GET /workflows/:scheme` |
| Tasks | `GET /tasks`; `GET /tasks/meta/options`; `POST /tasks`; `GET /tasks/:id`; `PATCH /tasks/:id`; `PATCH /tasks/:id/status`; `PATCH /tasks/:id/advance`; `POST /tasks/:id/comments` |
| Evidence | `POST /evidence`; `GET /evidence/file/:id`; `GET /evidence/task/:taskId`; `GET /evidence/requirements/:scheme` |
| Issues | `GET /issues`; `POST /issues`; `GET /issues/meta/summary`; `GET /issues/:id`; `GET /issues/:id/assignees`; `POST /issues/:id/assign`; `POST /issues/:id/escalate`; `POST /issues/:id/corrective-actions`; `POST /issues/evidence/:evidenceId/decision`; `POST /issues/evidence/:evidenceId/flag`; `POST /issues/corrective-actions/:actionId/evidence`; `POST /issues/corrective-actions/:actionId/submit`; `POST /issues/corrective-actions/:actionId/verify` |
| Notifications | `GET /notifications`; `PATCH /notifications/read-all`; `PATCH /notifications/:id/read` |
| Reports | `GET /reports/:type.csv`; `GET /reports/:type.pdf` |
| Audit | `GET /audit`; `GET /audit/chain`; `GET /audit/:sequence` |
| Dashboard | `GET /dashboard/summary` |

No DELETE route is mounted in the reviewed route inventory. Do not claim DELETE authorization tests are applicable unless a DELETE route is introduced.

## 7. Local setup

### Requirements

- Node.js 20.19+ (the checked-in CI uses Node 22).
- npm.
- MongoDB 7-compatible local service.
- A modern browser for UI/E2E checks.

### Install

From the project root:

```bash
npm run install:all
```

### Configure

Copy `.env.example` to `.env` in the project root and set:
- `MONGO_URI` — local development database URI.
- `JWT_SECRET` — unique cryptographically random secret, at least 32 characters.
- `RATE_LIMIT_HMAC_SECRET` — optional independent random secret of at least 32 characters.
- `JWT_EXPIRES_IN` — positive integer plus unit (`s`, `m`, `h`, or `d`).
- `PORT` — API port (default 5000).
- `TRUST_PROXY` — `false`, a known numeric hop count, or explicit trusted proxy IP/CIDR entries. Never use wildcard trust.
- `CLIENT_ORIGIN` — exact browser origin, normally `http://localhost:5173`.

Do not commit `.env`, credentials, production secrets, real PII, or uploaded evidence.

### Run

```bash
npm run dev
```

- Client: `http://localhost:5173`
- API health: `http://localhost:5000/api/health`

### Demo seed

Use `.env.demo.example` only for a synthetic local demo. The database name must end in `_demo`, `DEMO_PASSWORD` must be set, and the seeder refuses a non-empty database. Never point the seeder at production or user data.

## 8. Test and verification commands

```bash
npm --prefix server run check
npm --prefix server test
npm --prefix client run build
npm --prefix client run test:e2e
npm --prefix server audit --omit=dev
npm --prefix client audit
```

MongoDB-backed integration tests require a **disposable** database whose name ends in `_test`. Example:

```bash
KARMASETU_TEST_MONGO_URI=mongodb://127.0.0.1:27017/karmasetu_test \
JWT_SECRET=integration-test-secret-with-more-than-thirty-two-characters \
npm --prefix server test
```

The integration setup checks the `_test` suffix and clears collections in that test database. Never point it at production or a database containing real user data.

### Evidence interpretation

- Syntax check proves files parse; it does not prove runtime behavior.
- Client build proves the bundler can compile the client; it does not prove browser journeys.
- Unit tests do not prove MongoDB persistence or API authorization.
- MongoDB integration tests prove only the exercised cases.
- Browser E2E proves only the configured journeys.
- A green CI workflow is not a penetration test or production deployment verification.
- Preserve exact commit SHA, CI run URL, test counts, skipped counts, browser version, MongoDB version, and artifact availability for each acceptance decision.

## 9. Current Stage 1 closure checklist

The following are the remaining application-level direct API scenarios identified in the supplied closure review. The new tests added in this ZIP are intended to cover them, but remain unexecuted until a working dependency install and MongoDB test service are available.

- [x] Valid task edit and in-scope reassignment test added; out-of-jurisdiction reassignment denial included.
- [x] Officer evidence rejection and linked issue-creation test added.
- [x] Corrective multipart evidence upload, authorized file stream, foreign file denial, rework, resubmission, verification, and post-submit/post-verify upload rejection test added.
- [x] Workflow version creation, activation/deactivation, and task version pin test added.
- [ ] Execute the new tests against a disposable MongoDB `_test` database.
- [ ] Run the complete server test suite and record exact counts.
- [ ] Run the browser E2E journey against the corrected exact source snapshot.
- [ ] Run clean dependency installs, client production build, and dependency audits against the corrected exact source snapshot.
- [ ] Obtain exact-HEAD CI pass for the corrected snapshot.
- [ ] Reconcile the archive with the actual branch/commit and update this provenance section with verifiable SHA/CI evidence.
- [ ] Keep production ingress/TLS/HSTS/CSP/cookie/proxy/secrets/database checks blocked until a deployment environment is available.

**Stage 1 remains NOT ACCEPTED until the unchecked application-level verification items pass.** Production deployment checks are a separate deployment gate and must not be reported as passed without runtime evidence.

## 10. Security and operational limitations

### Controls present in source

- bcrypt password hashing; JWT expiry/issuer/audience validation; persisted session revocation and live-user checks.
- HttpOnly `SameSite=Lax` browser cookie, production `Secure`, exact-Origin checks for cookie-authenticated unsafe methods; no JWT in localStorage or login JSON.
- Route roles, persisted permission matrix, server-side scheme/jurisdiction/assignment checks, parent-resource checks, and safe projections.
- MongoDB-backed login throttling with TTL buckets.
- Upload size/type restrictions, signature-byte checks, private authenticated streaming, and `nosniff`.
- CSV formula-leading cell protection.
- Audit hash chain and mutation guards.
- Bounded pagination, output row caps, and indexed query fields.

### Known residual risks

- Production TLS, HSTS, response-header CSP (especially `frame-ancestors`), trusted ingress/proxy behavior, cookie behavior, exact production origin, secrets, database transport/access, backups, and recovery are not verified.
- CSP meta policy in the client build is not a substitute for host response headers.
- HttpOnly cookies reduce token extraction but do not prevent same-origin injected scripts from issuing authenticated requests.
- Local evidence storage needs durable shared storage, encryption at rest, backup, malware scanning, retention, and access controls before production scale.
- Image signature checking is not full image decoding or malware scanning.
- Audit hash chains can be rewritten by a privileged database operator who can recompute the chain; use least-privilege append-only DB access, transaction-safe sequencing, and independent head-hash anchoring for production.
- App-level audit sequencing is process-local; distributed write races and transaction/outbox consistency need further review.
- IndexedDB data is not encrypted and is accessible to same-origin scripts.
- Email delivery, password reset by verified email, and live government-system integrations are not configured.
- Performance/load tests, accessibility audit, penetration test, backup/recovery drill, and formal production approval are not evidenced.

## 11. Production deployment checklist

Do not deploy with demo credentials or placeholder secrets.

Before production:
1. Provision managed MongoDB with TLS, least-privilege application credentials, backups, retention, monitoring, and tested recovery.
2. Configure TLS at a trusted ingress and enforce HSTS.
3. Set response-header CSP, including `frame-ancestors`; validate the exact production `CLIENT_ORIGIN`.
4. Configure `TRUST_PROXY` only for the actual trusted proxy topology.
5. Verify production `Secure` cookie behavior and CSRF/Origin controls through the real ingress.
6. Store secrets in a secrets manager; rotate keys; prevent secrets from appearing in logs or CI artifacts.
7. Use durable private object storage for evidence, with encryption, retention, backup, and access policy.
8. Test rate limiting, session revocation, upload boundaries, and all four role scopes in staging.
9. Verify audit chain sequencing under concurrent writes and anchor chain heads independently.
10. Run browser E2E, load/performance checks, accessibility review, penetration test, backup restore, and incident-response exercise.
11. Record deployment URL/environment, commit SHA, test results, reviewer, and acceptance approval.

## 12. User workflow quick guide

### Admin
- Sign in with an Admin-provisioned account.
- Use Users & Access to create/edit accounts, set role/scheme/jurisdiction, activate/deactivate, and reset passwords.
- Use Scheme Catalogue, Workflow Config, and Permission Matrix for their dedicated administrative purposes.
- Use Audit Trail and audit exports; verify chain continuity but describe it as tamper-evident, not tamper-proof.
- Do not expect a generic standalone settings feature in Stage 1; that requirement was explicitly excluded.

### Officer
- Review scoped dashboard and tasks.
- Create tasks within an authorized scheme/jurisdiction and assign to eligible Supervisor/Worker users.
- Review evidence; validate according to the pinned workflow or reject with a reason.
- Manage scoped issues, assignment, escalation, corrective actions, and verification.
- Export only records within server-enforced scope.

### Supervisor
- View only assigned tasks within granted scheme/jurisdiction.
- Start work and perform permitted workflow actions.
- Submit evidence only for an assigned task.
- Complete corrective actions assigned to the account.

### Worker
- View only own assigned work.
- Start an assigned task before submitting evidence.
- Submit required JPG/PNG evidence and coordinates/remarks according to the task's pinned scheme workflow.
- If offline capture is used, distinguish queued local evidence from server-accepted evidence; reconnect to sync and use logout on shared devices.
- Complete assigned corrective action and submit it for Officer verification.

## 13. Staged delivery roadmap

Work sequentially. Do not start a later stage until the current stage has passed its acceptance criteria.

### Stage 1 — Basic application structure
Frontend/backend integration, MongoDB, authentication, logout/session handling, four roles, user management, dashboards/navigation/responsive UI, role and object-level authorization, and application-level security tests.

**Current decision: NOT ACCEPTED.**

### Stage 2 — Core functionality
Scheme management, workflow configuration, task creation/assignment, task execution/completion, and evidence submission/upload.

Do not start until Stage 1 is accepted. Some of these capabilities already exist in source; Stage 2 means verifying and closing the approved core-functionality requirements, not rewriting them.

### Stage 3 — Advanced functionality
Offline support, grievances/issues, SLA monitoring/escalation, corrective actions, audit logs, and notifications.

Some functionality already exists. Reuse and verify existing modules before extending them.

### Stage 4 — Intelligence and reporting
Role-specific dashboards, analytics/reports, performance monitoring, and approved integrations.

### Stage 5 — Quality and deployment
Security hardening, authorization testing, end-to-end testing, performance, accessibility, operational controls, and deployment readiness.

## 14. Change-control rules

- Preserve working functionality; inspect before rewriting.
- Make the smallest safe change that closes a confirmed defect or requirement.
- Add a regression test for every confirmed defect.
- Do not weaken tests, delete meaningful coverage, or fabricate test counts.
- Separate implemented, tested, verified, blocked, and not-applicable states.
- Do not start Stage 2 while Stage 1 is not accepted.
- Do not add generic settings; preserve the explicit Stage 1 scope decision.
- Keep secrets, PII, real evidence, and production credentials out of Git and ZIP deliveries.
- Every release candidate must identify its exact source snapshot and exact-head CI evidence.

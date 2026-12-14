# KarmaSetu — Five-Stage Development Roadmap from Repository Audit

**Planning only:** this is not implementation authorization. Audit baseline is merge commit `4e8006a97fe1d6094e6be41edf4347434e4bfd73`. The repo is already substantially beyond a blank Stage 1: reuse existing auth, RBAC, schemes/workflows, task/evidence/issue, audit, notifications, reports and offline code. The sequence below prioritizes verifying and completing those modules instead of duplicating them.

## Order and global gates

1. **Review this audit first.** No source/config changes are proposed or started until the owner reviews and approves the findings and order.
2. Use only synthetic fixtures and isolated database suffixes (`_test` for automated tests; `_demo` for seeding). Keep production credentials and data out of testing.
3. Stage exit requires: source review; clean dependency install in a controlled environment; syntax/build; directly relevant unit + MongoDB/API tests; browser E2E for user-visible lifecycle; negative authorization cases; updated evidence and known-risk disposition. A green generic CI job does not close unrelated features.
4. Do not expand scheme policies or arbitrary scheme creation from demo seed values without policy-owner approval.
5. Keep current React/Express/Mongoose architecture. Introduce storage adapter, job/outbox or deployment tooling only when the chosen production requirements justify them.

## Stage 1 — Basic application structure and identity (stabilize before net-new Stage 2 work)

Dependencies: current SPA/API/MongoDB foundations; tests use CI's MongoDB 7 `_test` service. Order S1-01 through S1-05 first as shared contracts; then authentication/roles; then UX/settings. Existing IDs appear in parentheses.

| Audit ID / feature | Reuse | Recommended work, dependency and acceptance criteria / tests |
|---|---|---|
| S1-01 Frontend application setup | `client/src/{App.jsx,main.jsx}`, Vite/Tailwind, module registries | Maintain current build. Add CI build artifact and smoke test; acceptance: production assets load and all declared route modules resolve. Depends on Stage 1 test harness. |
| S1-02 Backend application setup | `server/{server.js,app.js}`, Express routers | Add startup/readiness behavior and deploy process contract only after target host chosen. Acceptance: app boots with validated config, health distinguishes DB availability, graceful shutdown tested. |
| S1-03 Frontend–backend integration | `api/axios.js`, Vite `/api` proxy, auto-mounted routes | Inventory all UI API calls against mounted routes; test auth, error envelope, timeout and CORS through real browser/API. Acceptance: no broken requests in role smoke journeys. |
| S1-04 Database connection | `config/db.js`, Mongoose | Preserve `MONGO_URI`; test missing/invalid URI, outage, reconnect/shutdown in disposable Mongo. Acceptance: readiness reports actual DB state; no production DB used in tests. |
| S1-05 Models/relationships | 14 models, refs and embedded histories | Produce schema/relationship and index inventory; test required refs, indexes, TTL, unique constraints, dangling refs and multi-write failure. Depends on 01–04. Acceptance: each critical relation verified in MongoDB tests and write-failure behavior documented. |
| S1-06 Login (AUTH-02) | `Login.jsx`, auth controller, bcrypt/session flow | Retain normalization and generic error. Add inactive user, malformed body, DB throttle outage, password errors and account enumeration tests. Acceptance: equal generic failure semantics, valid login creates only safe projection/session, no token on invalid login. |
| S1-07 Logout (AUTH-03) | AuthContext logout and `/auth/logout` | Test one presented session revoked, other session behavior, offline logout, multi-tab sync and IndexedDB clear. Acceptance: token removed, server rejects revoked session, app returns to login. |
| S1-08 Authentication/session (AUTH-04..10,22) | JWT middleware and Session model | Add tampered/signature/issuer/audience/expiry/revoked/inactive/deleted-user/DB-failure cases. Acceptance: all invalid sessions rejected and valid live account revalidated. Decide token-storage risk with security owner before release; cookie move requires separate CSRF design. |
| S1-09 Registration/account provisioning (AUTH-01/17) | Admin-only user create, no public signup | Confirm account creation policy. Test duplicate email, valid scoped roles, global Admin, safe projections and audit; no public registration unless product requirements approve it. |
| S1-10 User management (AUTH-17..20, BACK-08) | UserAdmin and user APIs | Test all allowed edit fields, forbidden fields, reset password, status, last Admin safeguards, session revocation, pagination/filter boundaries, audit and error cases in DB+browser. Acceptance: role/scope changes cannot retain stale privilege. |
| S1-11 Admin role (RBAC-01) | User enum, role gates, Admin pages | Exercise all Admin-only routes plus negative last-admin/self escalation cases. Acceptance: Admin controls work without bypassing object-scope checks. |
| S1-12 Supervisor role (RBAC-03) | SupervisorDashboard, task/issue routes | Build endpoint/action matrix; test assigned/unassigned and foreign scope read/write. Acceptance: only authorized assigned/jurisdiction work succeeds. |
| S1-13 Officer role (RBAC-02) | OfficerDashboard and reviewer routes | Test issue assignment, evidence decision and jurisdiction boundaries across every Officer route. Acceptance: least privilege and valid reviewer flow. |
| S1-14 Worker role (RBAC-04, WORK-01) | WorkerPortal and task scope | Expand existing list/detail test into status/evidence/issue plus direct URL/API tests. Acceptance: only assigned work and allowed actions are available. |
| S1-15 RBAC (RBAC-07,17) | Permission matrix + route `requireRole` + scope | Generate complete route × HTTP action × role × scope contract tests; verify dynamic permission mapping and precedence. Acceptance: denied API operations stay denied regardless of UI visibility/matrix changes. |
| S1-16 Permission management (RBAC-08/09) | PermissionMatrixAdmin and persistence | Keep existing save/reload/audit journey; add invalid matrix, simultaneous update, persistence error, lockout prevention and every route effect. Acceptance: Admin retains repair access, audit captures changes, direct route gates still apply. |
| S1-17 Role-specific dashboards (DASH-01..04) | existing task landing pages + summary endpoint | Define each role dashboard's required data and scope; separate Admin metrics from task list. DB/API/browser test empty, populated, foreign-scope and loading/error states. Acceptance: displayed counts match scoped query fixtures. |
| S1-18 Basic navigation (UX) | auto-route registry and Navbar | Add direct URL, unmatched route, role switch, back/forward and hidden route tests for every role. Acceptance: navigation exposes only allowed screens while backend remains authoritative. |
| S1-19 Responsive UI (UX) | Tailwind breakpoints and components | Add defined mobile/tablet viewport E2E plus keyboard and screen-reader checks. Acceptance: core auth/task/account flows usable at target widths without clipped controls. |
| S1-20 Error/loading states (UX/BACK-10) | Loader, Toast, Axios normalization, Express handler | Add component/API tests for 401/403/422/429/500/offline/timeout and no duplicate submissions. Acceptance: no secrets or raw stack traces in UI; actions show terminal/retry state. |
| S1-21 Basic application settings | No existing general settings module | Obtain product requirements first; decide whether needed for five-stage scope. If approved, specify ownership/defaults/audit/validation before schema/UI/API. Acceptance: no generic setting can weaken auth/scope. |

**Stage 1 exit:** agreed auth/token risk disposition, tested complete role/scope matrix, correct DB contracts, responsive/error UX baseline, no unresolved critical/high functional defect.

## Stage 2 — Core schemes, workflow, task and evidence lifecycle

Dependencies: Stage 1 route/scope contracts; approved scheme/workflow policy. Keep fixed scheme catalogue unless product owner authorizes extensible schemes. Begin with workflow model contract, then task lifecycle, then evidence/approval.

| Audit ID / feature | Reuse | Recommended work, dependency and acceptance criteria / tests |
|---|---|---|
| S2-01 Scheme creation/management (SCH-01..16) | fixed-code Scheme model, list/edit Admin UI | Confirm supported scheme list. Do not implement arbitrary creation without policy approval. Test list/edit/activate/deactivate and safeguards. Acceptance: fixed identifiers immutable, active assignment constraints enforced. |
| S2-02 Scheme configuration (SCH-10,15/WF config) | Scheme + WorkflowDefinition | Define approved configuration fields/defaults; test invalid/unknown fields, versioning and role-scoped visibility. Acceptance: config cannot create invalid workflow or bypass task scope. |
| S2-03 Scheme assignment (SCH-13/AUTH-17..18) | user `schemes[]`, create/edit user | Add create/edit/removal and stale-session tests across roles. Acceptance: non-Admin must have valid scheme/jurisdiction; no privilege persists after scope loss. |
| S2-04 Workflow creation (WF-01) | POST workflows, WorkflowAdmin JSON editor | DB/browser test create, duplicate version, invalid definition, and audit. Acceptance: a persisted version can be listed and consumed by a new task. |
| S2-05 Workflow configuration (WF-05..11,15) | workflow schema validator and seed definitions | Validate every field and operational constraint; secure approval of stage/SLA/escalation values. Acceptance: invalid roles/stages/transitions/evidence requirements rejected. |
| S2-06 Workflow execution (WF-19,22) | `workflowEngine` | Test all transition graph edges, roles, notes, evidence requirements, version pinning and failure rollback. Acceptance: prohibited transition cannot mutate status/history/audit. |
| S2-07 Task creation (TASK-01) | CreateTask, POST `/tasks`, Task model | Supertest success/invalid/scope/duplicate tests plus browser form. Acceptance: valid task persists scheme, jurisdiction, site, workflow pin and actor history exactly once. |
| S2-08 Task assignment (TASK-05/06) | Task assignedTo/By and assignmentHistory | Test role/scope, eligible assignee, reassignment timing, concurrent edits and audit/notifications. Acceptance: only eligible staff assigned; history immutable and session/access effects correct. |
| S2-09 Task status (TASK-07/08) | `/status`, `/advance`, statusHistory | Table-test all status/stage transitions by role and evidence. Acceptance: status and workflow stage remain consistent across retries and rejected updates. |
| S2-10 Prioritization (TASK-10) | priority enum, task filters | Test each supported priority, invalid priority, sort/filter and persistence in API/UI. Acceptance: only defined values accepted and displayed consistently. |
| S2-11 Worker task dashboard (WORK-02..05) | WorkerPortal and `/tasks` | Verify assigned-only list, task detail, deadline/status, empty state and pagination; browser route and API agree. |
| S2-12 Worker completion (TASK-09/WORK-05) | evidence submission and status transition | Define operational completion semantics; test work start→submit→review→closed status, rejected/rework path, duplicates and permission negatives. Acceptance: no client-only completion state. |
| S2-13 Submission/approval (EVID/ISS-01..04) | evidence submit and issue decision endpoints | Full API/browser submit→approve/reject with reason, history, task status, audit, notifications and retry. Acceptance: approval/rejection immutable original data and correctly updates dependent lifecycle. |
| S2-14 Evidence upload (EVID-01..13) | Multer, signature validation, EvidenceUpload | Test multipart payload, spoofed MIME/ext, malformed bytes, 5 MiB boundary, missing fields, geotag provenance and unauthorized roles. Acceptance: invalid uploads cleaned up; no fabricated GPS claim. |
| S2-15 Evidence storage (EVID-23/24) | current authenticated local-file path | Before deployment, choose a durable shared storage adapter, access controls, encryption/retention/backup; test upload/read/delete policy and recovery. Acceptance: no public URL or cross-scope file read. |
| S2-16 Evidence view/verification (EVID-16..25) | EvidenceViewer, scoped API | Add multi-role/foreign-task browser/API tests for metadata and binary retrieval and review state. Acceptance: evidence always tied to authorized parent task and safe content disposition. |
| S2-17 Evidence validation (EVID-19..29) | IssueCenter decision/flag/history | Test approve/reject/reason/discrepancy flag resolution/duplicate conflict and audit. Acceptance: reviewer authority verified server-side; history is visible and append-only. |

**Stage 2 exit:** full task/evidence lifecycle works in real browser and isolated MongoDB; duplicate/retry and authorization cases pass; file handling approved for target environment.

## Stage 3 — Offline, issues, SLA, corrective actions, audit and notifications

Dependencies: stable Stage 2 task/evidence state machine and event contracts. No email/external delivery until provider and security/consent requirements are approved.

| Audit ID / feature | Reuse | Recommended work, dependency and acceptance criteria / tests |
|---|---|---|
| S3-01 Offline app support (OFF-01..20) | OfflineSyncManager and IndexedDB | Decide supported offline use cases and device policy. Add Playwright network cut/reload tests. Acceptance: only explicitly cached pages/actions are advertised offline and users see pending-vs-accepted state. |
| S3-02 Offline data storage (OFF-01..05,17..18) | `offlineEvidenceStore.js` | Test schema versioning/quota/clear/tenant isolation; define retention/encryption and logout/account-switch behavior. Acceptance: synthetic account data cannot leak between sessions. |
| S3-03 Sync (OFF-06..11,16,19) | `offlineEvidenceSync.js` | Test online reconnect, interrupted browser restart, exponential backoff, auth expiry, duplicate accepted response and idempotency key behavior. Acceptance: exactly-once business effect or explicit dedupe proof. |
| S3-04 Conflict handling (OFF-12..15) | 409 status marker and retry metadata | Add conflict UI/resolution policy (server-wins/manual review), progress, permanent error and retry. Acceptance: no silent overwrite/drop and user can recover stuck entries. |
| S3-05 Grievance management (ISS-10/11) | Issue model/type/reference and IssueCenter | Confirm grievance policy/reference format; add create/list/detail/status access and end-to-end authorization tests. Acceptance: internal identifier clearly distinguished from official filing ID. |
| S3-06 Issue reporting (ISS-05/18) | TaskDetail issue form + POST `/issues` | Expand own-vs-foreign test to all role/scope and malformed fields. Acceptance: caller can report only within permitted assigned task scope and receives persisted reference. |
| S3-07 Issue assignment/resolution (ISS-12..24/CA links) | issue transitions, assignee and timeline | Add complete assignment/escalate/action/rework/verify/close API/browser suite and failure injection. Acceptance: route permission + candidate scope enforced; final closure only after authorized verification. |
| S3-08 SLA configuration (SLA-01/05) | workflow stage SLA and escalation JSON | Approve policy; validate hours/timezones/role mapping and editing. Acceptance: generated due times deterministic and versioned. |
| S3-09 SLA tracking (SLA-02..04) | `slaMonitor.js`, due fields, lease | Test fake-clock overdue scan, boundaries, missed run, dedupe, lease loss and DB outage. Acceptance: each overdue item produces one correct state/event without duplicate side effect. |
| S3-10 Escalation management (SLA-05..14) | issue escalation endpoint and monitor | Define routing authority, role-to-user map, escalation timeline and retry. Acceptance: only scoped eligible assignees receive escalation; audit/notification idempotent. |
| S3-11 Corrective actions (CA-01..18) | CorrectiveAction model and IssueCenter routes | Execute full lifecycle including multiple actions, evidence, rework, rejection, verification, task closure, audit and notifications. Acceptance: previous action history retained and unauthorized close rejected. |
| S3-12 Audit logs (AUD-01..20) | `auditChain.js`, AuditLog, audit UI | Test concurrent writes on replica-set Mongo, business mutation + audit failure, tamper, gaps, read/export scope; design distributed sequencing and external anchor. Acceptance: production threat model defines trusted head and atomicity. |
| S3-13 Notifications (NOT-01..20) | Notification model/service/inbox | Build event-to-recipient matrix; test scope, dedupe, read status and every relevant lifecycle trigger; choose transactional outbox/retry. Acceptance: no unauthorized recipient and failure does not silently lose critical notice. |
| S3-14 Notification preferences | no implementation | Define per-event/channel opt-in and mandatory transactional notices first; then model/API/UI/tests. Acceptance: preferences cannot suppress required security/system notices. |
| S3-15 Delivery/status tracking | in-app read/unread state | Define what delivery means. Add delivery-attempt/status only when external channel approved. Acceptance: accepted/queued/sent/failed/read states are not conflated; retries and provider failure tested. |

**Stage 3 exit:** offline failure/conflict resolved in browser; issue/corrective/SLA lifecycle regression passes; audit consistency and notification reliability approach accepted.

## Stage 4 — Intelligence, dashboards, analytics and reporting

Dependencies: stable, approved data semantics from Stages 2–3. Do not invent worker productivity scoring or government outcome claims.

| Audit ID / feature | Reuse | Recommended work, dependency and acceptance criteria / tests |
|---|---|---|
| S4-01 Admin dashboard (DASH-01) | `/dashboard/summary`, Admin task screen | Define Admin KPIs and dedicated UI; test each aggregate against seeded known counts and Admin scope. |
| S4-02 Supervisor dashboard (DASH-03) | SupervisorDashboard | Define assigned-team metrics; verify jurisdiction/assignment constraints and error/empty UI. |
| S4-03 Officer dashboard (DASH-02) | OfficerDashboard | Define officer jurisdiction metrics; DB fixture expected values and direct API/role tests. |
| S4-04 Worker dashboard (DASH-04) | WorkerPortal | Keep personal assigned-task view; test counters match own tasks only, including offline pending states. |
| S4-05 Role metrics (DASH-05..17) | Dashboard summary aggregates | Publish definitions for pending/overdue/closed/evidence/SLA metrics; test timezone, denominator and scope boundaries for all roles. |
| S4-06 Analytics (DASH-18/19) | Mongo aggregations and filters | Add time-series/trends only after validated event timestamps and index/explain baseline. Acceptance: query scope and performance bounded at representative data scale. |
| S4-07 Report generation (REP-01..11) | `reportRows` and columnsFor | Add DB-backed datasets for missing evidence/grievance/corrective/closure reports if approved; compare output to known fixtures. Acceptance: data reconciles to underlying scoped records. |
| S4-08 Report filtering (REP-14) | date/scheme/jurisdiction controls | Test each filter alone/combined, invalid/reversed dates, non-Admin scope escalation and boundary inclusivity. Acceptance: filters narrow only, never broaden RBAC scope. |
| S4-09 Report export (REP-12/13/15..18) | CSV and PDF writers/download UI | Validate downloads in browser, max-row behavior, large-data memory, PDF rendering, formula injection and errors. Add streaming/async only if measurements require it. |
| S4-10 Performance monitoring | no APM | Select target monitoring and SLOs after deployment context; instrument latency/error/DB pool and alert. Acceptance: monitored health, not just `/api/health`. |
| S4-11 Scheme analysis (DASH-15/REP-10) | existing `byScheme` and scheme filters | Define meaningful comparative indicators; test aggregates by known scheme/time window and no cross-scope leakage. |
| S4-12 Task completion analysis (DASH-06..08) | task status and overdue counts | Define completion cohort/denominator; add trends, time-to-complete and test known fixtures/timezone boundary. |
| S4-13 Worker performance analysis | no implementation | Obtain fair/policy-approved metric requirements and avoid unsupported performance scoring; implement only after privacy/appeal review and access rules. |
| S4-14 SLA performance analysis (DASH-14/REP-05..06) | due/escalated fields and reports | Define compliance numerator/denominator, pauses/reopenings; test overdue/deadline edge fixtures against monitor and report outputs. |
| S4-15 External integrations (EXT-01..07) | reference fields only | Obtain API/auth/data-sharing agreements, schemas, owner and sandbox. Build an adapter only after approval; never infer live status from a stored identifier. |
| S4-16 Integration error handling | none until integration exists | For any approved external API, define timeout/retry/idempotency/circuit-breaker/audit/alert behavior and contract tests. |

**Stage 4 exit:** metrics are defined and reproduce against fixtures; export authorization/accuracy and performance validated; integrations only claimed after successful sandbox-to-production contract evidence.

## Stage 5 — Quality and deployment

Dependencies: accepted Stage 1–4 contracts and selected production environment. High-risk security and operations gates must be resolved before release.

| Audit ID / feature | Reuse | Recommended work, dependency and acceptance criteria / tests |
|---|---|---|
| S5-01 Authentication security (SEC-01..04,08) | bcrypt/JWT/session/throttle controls | Obtain security-owner decision on localStorage XSS risk; threat-model XSS/token theft/session lifetime and cookie alternative. Acceptance: documented disposition and regression/pentest evidence. |
| S5-02 Authorization security (SEC-05..06) | matrix/route/scope layers | Complete threat-based route matrix; test every resource/action with four roles and cross-scope fixtures. Acceptance: deny-by-default review for unknown/unmapped routes. |
| S5-03 Role/scope enforcement (RBAC-10..22) | scope functions and task/issue controllers | Automate all list/detail/create/update/export/file paths across roles, two schemes/jurisdictions. Acceptance: no IDOR or request-supplied broadening. |
| S5-04 Input validation (BACK-09) | express-validator and model validators | Add schema/API boundary and fuzz tests for every write/query, date and ID field. Acceptance: deterministic 4xx errors without stack or data leak. |
| S5-05 API security (SEC-07/BACK-01..02) | existing body cap/auth/CORS/error handler | Perform API security review and injection/abuse test; consider security middleware only based on assessed requirements. Acceptance: auth, CSRF model, CORS, rate limits and errors independently checked. |
| S5-06 Upload security (SEC-14..16) | Multer, signature check, scoped stream | Run MIME/extension/malformed/oversize/traversal/unauthorized/orphan tests, image decode and malware/storage review. Acceptance: malicious file never public or unscoped. |
| S5-07 Secret management (SEC-18) | env validation and ignored `.env` | Select secret manager/injection, unique generation, rotation, access and audit policy. Acceptance: no secret in repo/logs/image and rotation drill passes. |
| S5-08 CORS (SEC-10) | exact production origin policy | Test actual production origins and preflight/credentials against ingress; remove preview allowances from prod. Acceptance: only approved exact origins. |
| S5-09 TLS (SEC-12) | no repo TLS terminator | Configure TLS at selected host/proxy, HSTS and trusted proxy topology. Acceptance: external scanner/handshake and redirect/header checks pass. |
| S5-10 Headers/CSP (SEC-11) | Express/Vite policies | Set response CSP at static host/API, report-only rollout, frame-ancestors, HSTS; test browser enforcement and production headers. Acceptance: no meta-only assumption. |
| S5-11 Backend unit tests (TEST-01..) | Node test runner | Restore clean install in controlled CI; add unit coverage for services/error boundaries. Acceptance: deterministic suite with precise counts and coverage report. |
| S5-12 Frontend tests | Playwright script | Add component tests for forms/guards and browser accessibility/responsive/offline. Acceptance: tests run in CI and failure traces retained. |
| S5-13 DB integration tests | MongoDB integration harness | Expand models/index/atomicity/TTL and test DB isolation checks. Acceptance: only `_test` URI can be used by destructive suite, no unexpected skips. |
| S5-14 API integration tests | Supertest suite | Build route-to-test trace and missing endpoint list; test authz/validation/error contracts. Acceptance: all in-scope endpoints have positive and negative cases. |
| S5-15 E2E | current Chromium script | Extend role flows to task/evidence/issue/offline/report and responsive acceptance. Acceptance: seeded isolated synthetic app lifecycle produces expected audit/events. |
| S5-16 Regression tests | existing CI gates | Make each fixed defect a named regression; run on clean install and merge commit. Acceptance: full gates green with exact artifacts and no false skips. |
| S5-17 Performance testing | no benchmark | Agree workload/data sizes and SLOs, then run explain/load/memory/export tests. Acceptance: recorded baselines and regression thresholds. |
| S5-18 Logging/monitoring (SEC-24) | console and health route | Add structured redacted logs, correlation IDs, metrics/traces/alerts and retention. Acceptance: exercise an incident and verify alert without secrets. |
| S5-19 Production build | Vite build | Continue CI build and static host smoke; verify CSP/security headers on served asset. Acceptance: generated artifact hash and route fallback work. |
| S5-20 Deployment configuration (DOC-21) | deployment checklist/env files | Select platform, commit only non-secret manifests/config and document rollback. Acceptance: reproducible staging deploy, smoke checks, no dev origins. |
| S5-21 Backup/recovery (SEC-23) | no implementation | Select backup encryption/retention/RPO/RTO; automate and rehearse restore using synthetic staging dataset. Acceptance: restore verification report and runbook. |
| S5-22 Production readiness | current audit/checklists only | Close all critical/high defects; sign off security/privacy/policy/ops; pass production-like E2E, load, backup, monitoring and rollback. Acceptance: documented owner approval, not a code-existence count. |

## Recommended immediate sequence after review approval

1. First finish **Stage 1 stabilization**, especially token/XSS risk disposition and complete authorization coverage; do not start net-new scope before those acceptance decisions.
2. Then execute **Stage 2**: workflow/task transition contract, task assignment/reassignment, evidence upload/validation and a full lifecycle E2E, reusing current models/controllers/UI.
3. Stage 3 follows with offline conflict handling and fully tested issue/SLA/corrective/notification flows.
4. Stage 4 follows only once operational data and metric definitions are approved.
5. Stage 5 closes deployment and operational security gates before any production claim.

**No implementation is begun by this report.** The exact next action is owner review of reports 16–19 and approval/rejection of this sequence and the auth/storage/policy decisions.

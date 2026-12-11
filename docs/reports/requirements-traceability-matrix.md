# KarmaSetu — Requirements Traceability Matrix (RTM)

> **Source of truth:** Master Software Engineering Prompt (KarmaSetu) §3, §6 (Modules 1–17), §13 (30 test scenarios).
> **Status vocabulary:** `NOT STARTED` · `IN PROGRESS` · `IMPLEMENTED` · `TESTED` · `VERIFIED` · `BLOCKED`
> **Rule:** `IMPLEMENTED` = code exists. `TESTED` = executed tests pass. `VERIFIED` = independently confirmed end-to-end.
> Nothing below is `VERIFIED` — MongoDB is unavailable in this sandbox, so no live-database test could run.
> Last audited: 2026-12-11 · Auditor: Chief Software Architect (Agent Mode)

## A. Module-level traceability

| Req ID | Requirement (summary) | Source | Module / Owner | Deps | Impl. status | Test status | Evidence |
|---|---|---|---|---|---|---|---|
| M1.1 | Secure login/logout, bcrypt, JWT + expiry | §6 M1 | A | — | IMPLEMENTED (login only) | NOT STARTED | `member-a/server/controllers/auth.controller.js`, `middleware/auth.js` |
| M1.2 | User profile, account status, session handling | §6 M1 | A | M1.1 | IMPLEMENTED (`GET /me`, `isActive`) | NOT STARTED | `auth.controller.js#me` |
| M1.3 | Admin user creation, activation/deactivation | §6 M1 | A | M1.1 | NOT STARTED (no POST/PATCH /users) | NOT STARTED | route inventory §B |
| M1.4 | Password change + reset workflow | §6 M1 | A | M1.1 | NOT STARTED | NOT STARTED | grep: no change/reset endpoint |
| M1.5 | Logout endpoint (server-side) | §6 M1 | A | M1.1 | NOT STARTED (client-only logout) | NOT STARTED | `AuthContext.jsx#logout` |
| M1.6 | Roles: Admin/Officer/Supervisor/**Worker** | §6 M1 | A | — | IN PROGRESS (3 of 4; Worker missing) | NOT STARTED | `User.js APP_ROLES` |
| M1.7 | Login failure handling, no account enumeration | §6 M1 | A | M1.1 | IMPLEMENTED | NOT STARTED | `auth.controller.js` (uniform 401) |
| M2.1 | Role-specific dashboards + navigation | §6 M2 | A+B+D | M1.6 | IN PROGRESS (3 roles; Worker absent) | NOT STARTED | `App.jsx LANDING_BY_ROLE`, module routes |
| M2.2 | District/block/GP jurisdiction scoping at query level | §6 M2 | A | M1.1 | IMPLEMENTED | NOT STARTED | `middleware/scope.js` |
| M2.3 | Assigned-task restriction (Supervisor) | §6 M2 | A+B | M2.2 | IMPLEMENTED | NOT STARTED | `scope.js#taskScopeFilter`, `canAccessTask` |
| M2.4 | Permission check on every protected API | §6 M2 | A | M2.2 | IMPLEMENTED | NOT STARTED | `role.js`, per-route `requireRole` |
| M2.5 | Admin user-role assignment UI/API | §6 M2 | A | M1.3 | NOT STARTED | NOT STARTED | — |
| M3.1 | Workflow create/edit/version/activate per scheme | §6 M3 | A | — | NOT STARTED (read-only) | NOT STARTED | `workflow.routes.js` (GET only) |
| M3.2 | Stage config: order, roles, evidence, SLA, escalation | §6 M3 | A | M3.1 | IMPLEMENTED (data model + seed) | NOT STARTED | `WorkflowDefinition.js`, `workflows.data.js` |
| M3.3 | Workflow execution engine (config-driven transitions) | §6 M3 | A | M3.2 | NOT STARTED (hardcoded 3-status flow) | NOT STARTED | `task.controller.js#updateStatus` |
| M3.4 | Illegal-transition prevention + version pinning | §6 M3 | A | M3.3 | NOT STARTED | NOT STARTED | — |
| M4.1 | Task create/edit/assign/reassign + audit | §6 M4 | B | M2.2, M3.3 | IN PROGRESS (create only; no edit/reassign) | NOT STARTED | `task.controller.js#createTask` |
| M4.2 | Deadlines, priorities, scheme, worksite, geo | §6 M4 | B | M4.1 | IMPLEMENTED | NOT STARTED | `Task.js`, `CreateTask.jsx` |
| M4.3 | Lifecycle display, filter/search/sort/paginate | §6 M4 | B | M4.1 | IN PROGRESS (filter+search; no pagination) | NOT STARTED | `listTasks` (`.limit(200)`) |
| M4.4 | Task detail, history, comments/clarifications | §6 M4 | B | M4.1 | IN PROGRESS (detail+history; no comments) | NOT STARTED | `TaskDetail.jsx` |
| M4.5 | Duplicate-submission prevention | §6 M4 | B | M4.1 | IMPLEMENTED (evidence 409) | NOT STARTED | `evidence.controller.js` |
| M5.1 | Photo upload JPG/PNG ≤5 MB, signature validation | §6 M5 | B | — | IN PROGRESS (MIME+ext only; no sniffing) | NOT STARTED | `middleware/upload.js` |
| M5.2 | GPS capture + manual fallback with disclosure | §6 M5 | B | M5.1 | IMPLEMENTED | NOT STARTED | `EvidenceUpload.jsx`, `geoSource` |
| M5.3 | Device vs server timestamps, immutable evidence | §6 M5 | B | M5.1 | IMPLEMENTED | NOT STARTED | `Evidence.js`, `evidence.controller.js` |
| M5.4 | Evidence preview/download (authorized) | §6 M5 | B | M5.1 | IN PROGRESS (preview via /uploads; no authz on static) | NOT STARTED | `app.js` static mount |
| M5.5 | Evidence verification + corrective evidence + history | §6 M5 | B+C | M6 | NOT STARTED | NOT STARTED | — |
| M6.1 | Evidence review: validate/reject/flag + reason | §6 M6 | C | M3.3 | NOT STARTED (static preview) | NOT STARTED | `IssueValidation.jsx` (inert) |
| M6.2 | Issue creation from rejected evidence + categorization | §6 M6 | C | M6.1 | NOT STARTED | NOT STARTED | — |
| M6.3 | Issue history + validation comments + audit | §6 M6 | C | M6.2 | NOT STARTED | NOT STARTED | `Issue.timeline` unused |
| M7.1 | Grievance registration + reference number | §6 M7 | C | — | NOT STARTED | NOT STARTED | — |
| M7.2 | Escalation routing, history, matrix | §6 M7 | C | M6.2, M3.2 | NOT STARTED (static) | NOT STARTED | `Escalation.jsx` (inert) |
| M7.3 | SLA calculation, overdue detection, scheduler | §6 M7 | C | M7.2 | NOT STARTED (static placeholder) | NOT STARTED | `Escalation.jsx#SlaCountdown` |
| M8.1 | Corrective action assign/record/deadline/progress | §6 M8 | C | M7.2 | NOT STARTED (static) | NOT STARTED | `CorrectiveAction.jsx` (inert) |
| M8.2 | Rework on failed verification + action history | §6 M8 | C | M9 | NOT STARTED | NOT STARTED | — |
| M9.1 | Verification queue + approve/reject/request rework | §6 M9 | C | M8.1 | NOT STARTED (local-only preview) | NOT STARTED | `Verification.jsx` (inert) |
| M9.2 | Close only after authorized verification + closure record | §6 M9 | C | M9.1 | NOT STARTED | NOT STARTED | — |
| M10.1 | Cross-scheme refs (NMMS/e-Shram/MIS) store + search | §6 M10 | B | M4.1 | IN PROGRESS (store only; no search UI) | NOT STARTED | `Task.externalRefs`, `TaskDetail.jsx` |
| M10.2 | Label simulated integrations honestly | §6 M10 | B | M10.1 | IMPLEMENTED | NOT STARTED | "Simulated" badges, footer |
| M11.1 | Append-only SHA-256 hash chain (real writer) | §6 M11 | D | — | NOT STARTED (stub + seeded chain) | NOT STARTED | `utils/audit.js` (console stub) |
| M11.2 | Hash verification, integrity check, tamper detection | §6 M11 | D | M11.1 | IN PROGRESS (preview link check only) | NOT STARTED | `audit.controller.js#getChain` |
| M11.3 | Audit filters, details, export, immutability guards | §6 M11 | D | M11.1 | IN PROGRESS (filter only) | NOT STARTED | `AuditChain.jsx` |
| M12.1 | Role-specific dashboards with real aggregates | §6 M12 | D | M4–M9 | NOT STARTED (dummy values, labelled) | NOT STARTED | `Dashboard.jsx` (dummy) |
| M13.1 | Reports (scheme/jurisdiction/SLA/closure/audit) | §6 M13 | D | M12.1 | NOT STARTED | NOT STARTED | — |
| M13.2 | CSV/PDF export with date-range filters | §6 M13 | D | M13.1 | NOT STARTED | NOT STARTED | — |
| M14.1 | In-app notifications (all event types) | §6 M14 | D | M4–M9 | NOT STARTED | NOT STARTED | — |
| M15.1 | Worker portal (own records only) | §6 M15 | B | M1.6, M3.3 | NOT STARTED | NOT STARTED | — |
| M16.1 | Offline queue (IndexedDB), sync, retry, conflict | §6 M16 | B | M15.1 | NOT STARTED | NOT STARTED | — |
| M17.1 | Admin: users/roles/jurisdiction/schemes/SLA/settings | §6 M17 | A | M1.3, M3.1 | NOT STARTED (workflows read-only) | NOT STARTED | `WorkflowView.jsx` |

## B. API surface inventory (21 routes, all read or Phase-I write)

| Method | Endpoint | Roles | Status |
|---|---|---|---|
| POST | `/api/auth/login` | public | IMPLEMENTED |
| GET | `/api/auth/me` | any auth | IMPLEMENTED |
| GET | `/api/schemes` | any auth (scoped) | IMPLEMENTED |
| GET | `/api/users`, `/api/users/:id`, `/api/users/me/summary` | Admin/Officer(+Sup list) | IMPLEMENTED (read-only) |
| GET | `/api/workflows`, `/api/workflows/:scheme` | any auth (scoped) | IMPLEMENTED (read-only) |
| GET/POST | `/api/tasks`, `/api/tasks/:id`, `PATCH /:id/status`, `GET /meta/options` | scoped | IMPLEMENTED |
| POST | `/api/evidence` (multipart) | Supervisor (assignee) | IMPLEMENTED |
| GET | `/api/evidence/task/:taskId`, `/requirements/:scheme` | scoped | IMPLEMENTED |
| GET | `/api/issues`, `/api/issues/:id`, `/api/issues/meta/summary` | scoped (summary: Admin) | IMPLEMENTED (read-only) |
| GET | `/api/audit`, `/api/audit/chain` | Admin/Officer/Supervisor | IMPLEMENTED (read-only) |
| GET | `/api/health` | public | IMPLEMENTED |

**Missing routes (Phase II+):** user CRUD, workflow CRUD, issue lifecycle (POST/PATCH), corrective-action, verification/closure, notifications, reports/exports, references search, Worker endpoints, password change/reset, logout.

## C. Test-scenario traceability (§13, 30 scenarios)

| # | Scenario | Current state |
|---|---|---|
| 1–5 | Invalid login, expired/tampered JWT, unauthorized role/jurisdiction | Code present; **NOT TESTED** (no harness, no MongoDB) |
| 6–11 | Missing fields, bad coords, bad file type/size, duplicate, pre-start evidence | Code present; **NOT TESTED** |
| 12–14 | Invalid transition, version change, issue creation | **NOT STARTED** (no engine) |
| 15–19 | Unauthorized escalation, SLA overdue, rejection, failed verification, unauthorized closure | **NOT STARTED** |
| 20–21 | Audit tampering, concurrent writes | **NOT STARTED** (stub writer) |
| 22–25 | Duplicate notifications, offline sync, cross-scheme leakage | **NOT STARTED** (leakage code present, untested) |
| 26–30 | Pagination, report authz, export correctness, DB failure, frontend API failure | Partial code; **NOT TESTED** |

**Automated test coverage today: 0%.** No Jest/Vitest/Supertest/RTL config, no test files, no CI workflow.
The `MERGE_GUIDE.md` §6 claim of "27 end-to-end assertions" was produced in a different sandbox with
stubbed models and is **not reproducible from this repository** — it must be re-executed after merge
(see Audit Report §C). Per §11: *never claim PASS when a critical test is not executed.*

## D. Source-document coverage

| Document | In repo? | Coverage |
|---|---|---|
| Detailed Problem Statement (.docx) | ❌ absent | BLOCKED — requirements taken from Master Prompt §3/§6 instead |
| Mini Project Instructions (.docx) | ❌ absent | BLOCKED — same |
| KarmaSetuu.pdf | ❌ absent | BLOCKED — same |
| Phase 1 Presentation Template (.pptx) + Guidelines | ❌ absent | BLOCKED — same |
| MERGE_GUIDE.md | ✅ | Fully audited; merge **not yet performed** |
| Phase II task list (`member-d/docs/phase-2-task-list.md`) | ✅ | P2-01…P2-14 + F-01…F-10 adopted as Phase 2/3 backlog |
| Manual test checklist (`member-d/docs/manual-test-checklist.md`) | ✅ | Adopted as manual regression baseline |

**Ambiguity A-1 (recorded, not silently resolved):** the four academic source documents are not in the
repository. If they contain requirements beyond the Master Prompt (e.g. exact demo script, marking
rubric, PMAY-G inclusion), the RTM must be extended once they are supplied. No government policy has
been invented in this audit.

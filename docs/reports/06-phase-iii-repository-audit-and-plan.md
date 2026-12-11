# KarmaSetu — Phase III Repository Audit and Prioritized Plan

**Audit date:** 2026-12-11 UTC  
**Branch / base:** `arena/15d34d47-y-is-this-project` / `ef81942041266d45f9ffe16fbff980de6bc9780d`  
**Audit scope:** current root application, requirements register, delivery/security/performance/deployment docs, CI and recent Git state  
**Audit verdict:** **INTEGRATED BASELINE; FEATURE-COMPLETE AND RELEASE ACCEPTANCE NOT YET MET**

## 1. Repository state

- The working tree was clean at audit start; the branch points at the merge commit for PR #6.
- Canonical application is at `client/` and `server/`; the former `member-*` source folders are no longer the active layout.
- Frontend: React 18, Vite, Tailwind, React Router, Axios. Backend: Node/Express, Mongoose/MongoDB, JWT/bcrypt, Multer. Offline capture uses IndexedDB.
- CI provisions MongoDB 7, runs clean installs, server syntax/unit/integration command, client production build and dependency audits.
- Existing root docs include API, architecture/ER/use-case/operational/offline diagrams, deployment, manual tests, user guide, security/performance audit and staged implementation reports. The source DOCX/PDF/PPTX items named in the original prompt were not present in this checkout.

## 2. Recorded baseline and verification

The requirements register contains 50 module requirements and currently records 33 IMPLEMENTED, 16 IN PROGRESS, 1 NOT STARTED, and none VERIFIED. These are implementation labels, not acceptance status. Several entries in the RTM still say CI is pending even though the PR #6 workflow passed; RTM/report synchronization is therefore a documentation task.

PR #6 CI passed its configured quality gate on MongoDB 7, including the initial 5 integration cases and the 2 scheme-administration cases. The suite covers selected auth, safe profile, Worker scope/IDOR, issue reporting and scheme-admin behavior; it is not the full lifecycle acceptance suite. Browser E2E/offline, performance/load, and production deployment tests have not been run.

## 3. Current implementation inventory

| Domain | Current implementation | Main remaining gaps |
|---|---|---|
| Auth/users/RBAC | JWT/bcrypt, sessions, logout/revocation, admin user CRUD/status/reset, roles, scope helpers, process-local login throttle | Full permission-matrix interface and endpoint matrix acceptance coverage; email self-service reset/provider absent; distributed throttling not configured |
| Schemes/workflows | Fixed three-scheme catalogue administration, guarded activation, versioned workflow APIs/editor, stage/evidence/SLA/escalation config, pinned workflow references | Admin role-to-permission policy surface incomplete; execution does not yet cover every configured task stage; domain policy approval absent |
| Tasks/evidence | Create/list/filter/page/detail/comment/start/edit/reassign; upload/signature checks; private evidence API; timestamps/coordinates; original and corrective evidence | Evidence discrepancy-flag state and append-only review history; full DB/API race coverage; complete task discussion/history coverage |
| Issue/corrective/closure | Issue/grievance intake/reference, configured transitions/routing, action assignment/submission/rework, verification-gated close | Configurable recipient authority matrix; paginated dedicated verification queue; broader escalation/SLA/idempotency integration tests |
| Audit/notifications | SHA-256 chain and verifier, Mongoose mutation guards, in-app notification API/UI and selected event wiring | Process-local append serialization, no external head anchor, no transactional outbox, incomplete event coverage, concurrency and tamper tests |
| Dashboards/reports | Real scoped aggregates, task/issue/audit reports, CSV/PDF generation | More role detail and grievance/SLA/action/closure reports; browser/viewer/output QA and report authorization tests |
| Worker/offline | Worker task screens, issue reporting, IndexedDB task/evidence cache and sync/reconcile/retry path | Browser/offline conflict/upload progress/resume tests and fuller user-facing conflict resolution |
| Admin/docs/ops | User/workflow/scheme pages, API/deployment/security/performance/manual docs, CI | General settings surface, broader permission policy management, latest RTM/report reconciliation and final manuals/acceptance report |

## 4. Architecture and risk findings

1. **Authorization is role-gated and scope-aware, but policy is distributed.** Route-level `requireRole` declarations and controller checks coexist. A permission-matrix feature must not become a cosmetic table; it needs an agreed bounded permission registry, backend enforcement and audit history. It must not allow a UI change to elevate users beyond approved capability ceilings.
2. **Workflow versioning is a sound foundation, but lifecycle coverage is incomplete.** All important transitions should pass through the pinned workflow and have tested rejection paths.
3. **Audit, entity and notification writes are not transactionally coupled.** Local FIFO/process-local timers do not provide multi-instance ordering or exactly-once behavior. Production requires a deliberate transaction/outbox/lease design or a clearly documented single-writer deployment boundary.
4. **Local evidence storage is not a production multi-instance storage abstraction.** Backups, retention, malware scanning and durable private storage need a deployment design.
5. **Browser storage holds private offline data.** Logout clears the current user's cache, but browser-level multi-user, quota, interrupted sync and XSS behavior still need testing.
6. **Policy configuration values are demonstration defaults.** Obtain domain-owner approval; do not represent seed values as official programme policy.
7. **Traceability evidence is stale in places.** Align it to latest CI; keep broad lifecycle items IN PROGRESS/BLOCKED until tested.

## 5. Prioritized Phase III implementation plan

### P0 — Establish accurate status
- Reconcile the RTM and delivery/increment reports with PR #6 CI result; preserve `VERIFIED` only for tests with acceptance evidence.
- Record the branch/commit and current CI evidence.

### P1 — Close evidence review gap
- Add an explicit discrepancy flag state, append-only evidence review history, scoped Officer/Admin endpoint, audit event, and a connected review UI action.
- Add a targeted integration assertion for authorized flag, duplicate flag, and unauthorized role/scope.

### P2 — Complete role/permission administration
- Define a bounded permission catalogue and role-capability ceilings from the existing route/controller contracts.
- Build a backend-enforced Admin matrix UI with immutable safety constraints and audit history; do not permit client-only policy changes or privilege escalation.

### P3 — Complete configured workflow execution and resolution matrix
- Route remaining task-stage actions through pinned definitions; complete configurable role-to-user escalation authority and verification queue pagination.
- Add negative/positive integration tests before changing the requirement status.

### P4 — Complete reporting, notifications and offline experience
- Finish report formats/search, event coverage and durable notification consistency design.
- Add browser E2E for role navigation, task/evidence/issue journey and offline sync/conflict.

### P5 — Feature freeze and comprehensive verification
- Freeze feature scope only after required gaps are implemented/integrated.
- Run full MongoDB API lifecycle, browser E2E, security/permission, upload, concurrency, performance and regression suites; fix and rerun failures.

### P6 — Release readiness
- Resolve or document production architecture gaps; update all manuals/traceability; produce final acceptance report. No release-ready claim until evidence exists.

## 6. Quality/test strategy and sequencing

This audit did not launch a comprehensive test campaign. Targeted validation during implementation is permitted. Existing CI evidence is recorded above. After the feature-completion gate, run the full unit/API/lifecycle/browser/offline/security/performance/regression plan in `docs/manual-test-checklist.md`, saving actual results and blockers. MongoDB CI tests are repeatable with the dedicated `_test` database guard; do not point them at a real or non-test database.

## 7. Immediate next implementation step

Proceed with P1: discrepancy flag and append-only evidence review history. Then add its authorization/integration assertions, update M6.3 and the RTM, and report what remains before moving to the more cross-cutting permission-matrix design.

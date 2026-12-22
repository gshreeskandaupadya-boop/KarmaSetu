# KarmaSetu — Target Architecture, Dependency Graph, Responsibility Matrix & Phase Plan

> Companion to `docs/reports/00-initial-audit-report.md`. Nothing here changes code yet —
> this is the plan awaiting owner approval (§17).

## 1. Target architecture (canonical, post-merge)

```
karmasetu/
├── package.json                 # root scripts: dev / seed / test / lint / build
├── .env.example  .gitignore  README.md
├── docs/                        # reports, RTM, API docs, diagrams, user manual
├── server/
│   ├── server.js  app.js  config/db.js
│   ├── middleware/  auth.js  role.js  scope.js  upload.js  error.js  rateLimit.js
│   ├── models/      User Scheme WorkflowDefinition Task Evidence Issue
│   │                CorrectiveAction Notification AuditLog (new in Phase 2)
│   ├── services/    workflowEngine.js  auditChain.js  slaEngine.js
│   │                notificationService.js  reportService.js   (NEW — business rules live here)
│   ├── controllers/ (thin: validate → service → envelope)
│   ├── routes/      *.routes.js  (auto-mounted by app.js — convention preserved)
│   ├── utils/       response.js  audit.js (contract preserved, internals replaced)
│   ├── seed/        seed.js  workflows.data.js
│   └── uploads/     (.gitkeep; storage abstraction for production)
└── client/
    ├── vite.config.js  tailwind.config.js
    └── src/
        ├── api/axios.js  context/AuthContext.jsx
        ├── components/   Navbar ProtectedRoute StatusBadge Toast Loader
        └── modules/      auth  admin  tasks  issues  audit  worker  notifications  reports
```

**Layering rule (§7):** Routes → auth/role/scope middleware → validation → controller →
service → model. Controllers stay thin; workflow/SLA/audit rules live in `services/` so B, C
and D never duplicate them. Response envelope `{ success, data?, message?, errors? }` and the
`logAudit(action, entityType, entityId, payload)` signature are **frozen contracts**.

## 2. Dependency graph (build order)

```
Phase 0  Merge + baseline tests (no new features)
   │
Phase 1  Foundation hardening: Worker role, user CRUD, password change, logout,
   │       rate limiting, pagination helper, test harness (Jest+Supertest+RTL), CI
   │
Phase 2  Workflow engine (A) ──► Task transitions (B) ──► Validation/Issues (C)
   │       │                          │                         │
   │       └────────► Audit chain writer (D) ◄─────────────────┘
   │                          │
Phase 3  Escalation+SLA scheduler (C) ──► Corrective action (C) ──► Verification/Closure (C)
   │       │                                                        │
   │       └────────► Notifications (D) ◄───────────────────────────┘
   │
Phase 4  Dashboards/reports/exports (D) + Worker portal (B) + Offline queue (B)
   │
Phase 5  Security hardening, performance, deployment, docs, final audit
```

**Critical path:** workflow engine → issue lifecycle → audit writer → verification/closure.
No member starts downstream work until the upstream contract (model shape + route + envelope)
is merged and covered by a contract test.

## 3. Four-member responsibility matrix (strict ownership, §8)

| Member | Owns (only they edit) | Must not edit | Key deliverables |
|---|---|---|---|
| **A** | `models/`, `middleware/auth|role|scope`, `services/workflowEngine`, user/workflow/scheme APIs, root `package.json`, `App.jsx`, shared shell | B/C/D controllers & pages | RBAC+scope, workflow CRUD+engine, admin user mgmt, API contracts, CI |
| **B** | `task|evidence` controllers/routes, `modules/tasks`, `modules/worker`, offline queue | models, scope, workflow engine | Tasks, evidence, refs, supervisor/officer/worker UI, offline sync |
| **C** | `issue|corrective|verification` controllers/routes, `modules/issues`, SLA scheduler | task/evidence controllers, audit writer | Validation, issues, grievances, escalation, corrective, closure |
| **D** | `services/auditChain`, `audit|report|notification` APIs, `modules/audit|reports`, seed, tests, docs, deploy | workflow engine, task/issue logic | Hash chain, dashboards, exports, notifications, seed, QA, CI/CD, docs |

**Shared-contract rule:** model or route changes require a PR comment + contract test update;
no member redefines another's model or envelope.

## 4. Phase-wise plan (maps §10 Phases 0–12)

| Phase | Work | Owner | Exit gate |
|---|---|---|---|
| 0 | Merge member folders → canonical root; baseline manual checklist; install test harness | A (all review) | App boots, seed works, checklist §0–4 green |
| 1 | Worker role, user CRUD, password change, logout, rate limit, pagination, CI | A | Auth + scope test suite green |
| 2 | Workflow engine + version pinning; task transitions via engine | A+B | Transition unit tests green |
| 3 | Real audit chain writer + immutability + verify UI | D | Tamper test green |
| 4 | Validation → issue creation; issue lifecycle API; live issue screens | C | Lifecycle integration test green |
| 5 | Escalation + SLA scheduler; corrective action; verification + closure | C | Full lifecycle E2E green |
| 6 | Notifications; dashboards/reports/exports (real aggregates) | D | Report authz + export tests green |
| 7 | Worker portal; offline evidence queue + sync | B | Offline sync test green |
| 8 | Security hardening, perf, deployment, docs, final audit | All | §14 final-delivery gates green |

## 5. Testing & audit plans (§12, §13, §14)

* **Unit:** workflow transitions, SLA math, hash chain, scope filters (Jest, no DB).
* **API/integration:** Supertest against real Express + in-memory MongoDB (mongodb-memory-server)
  — all 30 §13 scenarios as automated cases, incl. negative/authz/boundary.
* **Frontend:** RTL for forms/guards; Playwright for the 10-step lifecycle E2E.
* **Manual:** existing checklist extended per phase; two-browser sign-off.
* **Audits:** requirements / architecture / database / backend / frontend / security /
  testing / git / docs at each phase gate; report saved to `docs/reports/`.
* **Quality gates:** install → boot → build → unit → integration → lint → no secrets →
  no broken imports → no unauthorized access. Final: full regression + all RTM rows VERIFIED.

## 6. Decisions requiring owner approval (before Phase 0 merge)

1. **D-1 Merge strategy:** copy member folders to canonical root per `MERGE_GUIDE.md` §3
   (recommended) vs. keep folders and run from `member-a/`. *Recommendation: canonical merge.*
2. **D-2 Evidence coordinate fallback:** `evidence.controller.js` silently substitutes worksite
   coordinates when geo is absent. *Recommendation: reject when `geoTag` required; never fabricate.*
3. **D-3 Upload authorization:** `/uploads` is served statically without authz. *Recommendation:
   authenticated download route in Phase 1; static mount dev-only.*
4. **D-4 Test stack:** Jest + Supertest + RTL + Playwright (no new runtime deps). *Approve?*
5. **D-5 Missing academic docs:** supply the .docx/.pdf/.pptx or confirm Master Prompt is complete.

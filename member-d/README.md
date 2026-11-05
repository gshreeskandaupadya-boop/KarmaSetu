# KarmaSetu

A configurable **cross-scheme digital workflow and accountability layer** for rural development
programmes. KarmaSetu sits *above* existing government systems (NMMS, e-Shram, scheme MIS) and never
replaces them.

> College minor project · **Phase I** (≈30% of final scope) · demo-ready.

Lifecycle targeted by the project:
`assignment → evidence → validation → issue detection → escalation → corrective action → verification → closure → audit`

Phase I delivers the foundation, the assignment → evidence flow, read-only configuration, and clearly
labelled static previews of the Phase II lifecycle.

---

## 1. Tech stack

| Layer     | Choice |
|-----------|--------|
| Database  | MongoDB + Mongoose |
| Server    | Node.js + Express, JWT + bcrypt, Multer (local uploads), express-validator, cors, dotenv |
| Client    | React 18 (Vite), Tailwind CSS, React Router, Axios |
| Tooling   | concurrently (root dev script) |

No other runtime dependencies are used.

---

## 2. Setup

```bash
# 1. install everything
npm install
npm --prefix server install
npm --prefix client install
#    (or: npm run install:all)

# 2. configure the environment
cp .env.example .env          # then edit if needed

# 3. start MongoDB locally, then seed the demo data
npm run seed

# 4. run API + client together
npm run dev
```

* API: <http://localhost:5000/api> (health probe at `/api/health`)
* Client: <http://localhost:5173>
* Uploaded evidence: served read-only from `/uploads/<file>`

`.env` keys: `MONGO_URI`, `JWT_SECRET`, `PORT`, `CLIENT_ORIGIN` (comma-separated list allowed).

---

## 3. Demo credentials

Password for every demo account: **`Test@1234`**

| Role | Email | Schemes | Jurisdiction |
|------|-------|---------|--------------|
| Admin | `admin@karmasetu.dev` | all | all |
| Officer | `officer.ramanagar@karmasetu.dev` | VBGRAMG, SBMG | Ramanagara |
| Officer | `officer.mysuru@karmasetu.dev` | JJM, SBMG | Mysuru |
| Supervisor | `supervisor.ramanagar@karmasetu.dev` | VBGRAMG, SBMG | Chikkaballi, Ramanagara |
| Supervisor | `supervisor.mysuru@karmasetu.dev` | JJM, SBMG | Hosahalli, Mysuru |
| Supervisor | `supervisor.belagavi@karmasetu.dev` | VBGRAMG | Idnal, Belagavi |

Post-login landing: supervisor → `/supervisor`, officer → `/officer`, admin → `/admin/tasks`.

---

## 4. Folder structure

```
karmasetu/
├── package.json            root scripts (dev, seed, install:all)
├── .env.example
├── docs/                   Gantt-ready task list, manual test checklist
├── server/
│   ├── server.js           connect Mongo, listen
│   ├── app.js              CORS, JSON, /uploads static, auto-mounted routes, error handler
│   ├── config/db.js
│   ├── middleware/         auth.js, role.js, scope.js, upload.js
│   ├── models/             User, Scheme, WorkflowDefinition, Task, Evidence, Issue, AuditLog
│   ├── routes/             *.routes.js  (auto-mounted under /api)
│   ├── controllers/
│   ├── utils/              audit.js (stub hook), response.js
│   ├── seed/               seed.js, workflows.data.js
│   └── uploads/            evidence photos (git-ignored, folder kept)
└── client/
    ├── vite.config.js      proxy /api and /uploads to the API
    └── src/
        ├── main.jsx, App.jsx, index.css
        ├── api/axios.js    token handling + 401 redirect
        ├── context/AuthContext.jsx
        ├── components/     Navbar, StatusBadge, Toast, Loader, ProtectedRoute
        └── modules/        auth, admin, tasks, issues, audit
```

### Auto-wiring conventions

* **Server** — `app.js` discovers every `server/routes/*.routes.js`, requires it, and mounts the
  exported `router` at `/api` + the exported `basePath`. Adding a route file needs no edit to `app.js`.
* **Client** — `App.jsx` globs `./modules/*/routes.jsx` (eager). Each module default-exports
  `[{ path, element, roles, public?, nav? }]`. `App.jsx` wraps each entry in `ProtectedRoute`;
  `Navbar` builds the menu from `nav` entries filtered by role.
* **Response envelope** — every endpoint returns `{ success, data?, message?, errors? }`.
* **Audit hook** — `server/utils/audit.js` exports `logAudit(action, entityType, entityId, payload)`.
  Phase I logs to the console; Phase II replaces the internals only.

### API surface (Phase I)

| Method | Endpoint | Roles |
|--------|----------|-------|
| POST | `/api/auth/login` | public |
| GET | `/api/auth/me` | any authenticated |
| GET | `/api/schemes` | any authenticated (scoped) |
| GET | `/api/users?role=supervisor` | Admin / Officer (scoped) |
| GET | `/api/users/:id` | Admin / Officer |
| GET | `/api/users/me/summary` | any authenticated |
| GET | `/api/workflows` · `/api/workflows/:scheme` | any authenticated (scoped) |
| GET | `/api/tasks` | scoped by role |
| POST | `/api/tasks` | Officer / Admin |
| GET | `/api/tasks/:id` | scoped by role |
| PATCH | `/api/tasks/:id/status` | Supervisor / Officer / Admin |
| GET | `/api/tasks/meta/options` | Officer / Admin |
| POST | `/api/evidence` (multipart) | Supervisor |
| GET | `/api/evidence/task/:taskId` | scoped by role |
| GET | `/api/evidence/requirements/:scheme` | any authenticated |
| GET | `/api/issues` · `/api/issues/:id` | read-only, scoped |
| GET | `/api/audit` · `/api/audit/chain` | read-only |

---

## 5. Phase I scope

**Included**

* Authentication, role-based access, jurisdiction + scheme scoping.
* 7 Mongoose models with the shapes Phase II needs (no refactor required).
* Read-only workflow configuration; three deliberately different scheme workflows
  (different stages, evidence rules, SLA and escalation rules).
* Officer task creation (first workflow stage becomes `currentStage`, simulated NMMS/e-Shram refs),
  supervisor task start, evidence upload with geo-tag and per-scheme rule validation, immutable
  evidence, officer evidence review.
* Static, clearly labelled "Coming in Phase II" screens for validation/issue raising, escalation,
  corrective action, verification/closure, dashboard and audit verification.
* Seeded demo data and a real, valid SHA256 audit hash chain for display.
* Read-only `/api/issues` and `/api/audit` so the Phase II screens can switch to live data without a
  redesign.

**Deliberately out of scope (Phase II / Final)**

Workflow engine execution, working validation → escalation → corrective action → closure logic, live SLA
timers, audit-chain writing/verification, real charts, worker portal, mobile app, offline mode,
notifications, real NMMS / e-Shram / MIS integration, PMAY-G.

---

## 6. Phase II next steps

1. **Workflow engine** — drive `Task.currentStage` from `WorkflowDefinition.stages` with allowed
   transitions per role instead of the current single-step moves.
2. **Validation & issue flow** — officer validate/reject actions that create `Issue` rows; wire the
   existing static screens to `/api/issues`.
3. **Escalation + SLA** — a scheduler that reads `escalationRules`/`slaHours` and appends escalation
   entries; the `<SlaCountdown>` placeholder becomes a live timer.
4. **Corrective action & verification** — new states on `Issue`, evidence reuse, closure rules.
5. **Audit chain** — replace the `logAudit` stub internals with the SHA256 writer, add an interactive
   `Verify chain`, and make `AuditLog` immutable at the model level.
6. **Reporting** — real per-scheme aggregates and charts on the dashboard.
7. **Hardening** — rate limiting, refresh tokens, file-type sniffing on uploads, pagination everywhere.

---

## 7. Documentation

* `docs/phase-2-task-list.md` — Gantt-ready Phase II and Final task breakdown.
* `docs/manual-test-checklist.md` — the Phase I demo flow as a tick-list.

---

## 8. Team split (Phase I)

| Member | Scope |
|--------|-------|
| A | Repo scaffold, DB schemas, authentication & roles, workflow configuration, shared UI shell |
| B | Assignment & tasks, evidence capture, cross-scheme references, supervisor/officer screens |
| C | Validation & issue detection, escalation, corrective action, verification (static Phase I UI + read-only API) |
| D | Seed data, audit trail and dashboard screens, documentation |

Built to be merged member-folder by member-folder; see `MERGE_GUIDE.md` for the exact order.

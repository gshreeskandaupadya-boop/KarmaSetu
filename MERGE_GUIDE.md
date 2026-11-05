# KarmaSetu — Phase I merge guide

Prepared for the 4-member team. Everything below is copy-paste ready.

> **Delivery:** this branch contains **only** the four member folders plus this guide:
>
> ```
> member-a/  member-b/  member-c/  member-d/  MERGE_GUIDE.md
> ```
>
> There is **no** merged `server/`, `client/`, `docs/`, root `package.json` or `README.md` — merging is
> the team's step (section 3), on the branches `member-a-foundation`, `member-b-tasks`,
> `member-c-issues-ui`, `member-d-audit-seed`.

---

## 1. What I built

I built **all four Phase I scopes in full** (MY ROLE = ALL), each in its own `member-x/` folder at its
final main-repo path, with no file written twice and no cross-member edits:

* **Member A — foundation.** Root/server/client `package.json` with `concurrently` dev and `seed`
  scripts, `.env.example`, `.gitignore`; all 7 Mongoose models (`User`, `Scheme`,
  `WorkflowDefinition`, `Task`, `Evidence`, `Issue`, `AuditLog`); Express scaffold with CORS, `/uploads`
  static serving, `fs.readdirSync` route auto-mounting and a central error handler emitting the shared
  `{ success, data, message, errors }` envelope; JWT + bcrypt login, `auth`/`role`/`scope` middleware,
  read-only users/schemes/workflows APIs, three genuinely different workflow definitions (5/4/3 stages,
  different evidence rules and SLA), the console-logging `logAudit` stub, and the shared React shell
  (Navbar built from `nav` metadata, StatusBadge, Toast, Loader, ProtectedRoute, Axios with 401
  handling, login page with demo-account shortcuts and role-based redirect, read-only workflow page).
* **Member B — assignment, evidence, cross-scheme references.** Officer task creation that stamps
  `currentStage` from the scheme's workflow stage 1, scoped task lists, supervisor start-work, task
  detail with evidence viewer and status history, Multer upload (JPG/PNG, 5 MB, disk storage) with
  per-scheme `evidenceRequirements` validation, browser geolocation with manual lat/lng fallback,
  server-authoritative timestamp, immutable evidence, duplicate / not-started guards, simulated
  `nmmsRef`/`eShramRef` fields on form and detail, plus supervisor/officer/admin screens and
  `logAudit` calls on create → start → submit.
* **Member C — lifecycle preview (static Phase I).** Four clearly labelled "Coming in Phase II" screens
  (validation & issue raising, escalation with routing matrix and static SLA placeholder, corrective
  action, verification & closure) sharing an 8-step lifecycle stepper and dummy data, plus a
  read-only, role-scoped `GET /api/issues` so the screens can switch to real data without redesign.
* **Member D — seed, audit, dashboard, docs.** An idempotent `seed.js` (3 schemes, the 3 workflow
  definitions imported from A's `workflows.data.js`, 6 demo users, 9 tasks, 2 evidence records, 4
  issues, 7 audit entries forming a real valid SHA256 chain), the audit-trail page with a linked-block
  chain view and inert "Verify chain" button, a static dashboard with dummy per-scheme counts, and
  `README.md` + Gantt-ready Phase II/Final task list + manual test checklist.

Verification: client production build passes, all 173 relative imports resolve, 27 end-to-end API
assertions pass against the real Express app (auth, JWT tampering, role and jurisdiction/scheme
scoping, multipart upload, per-scheme rules, duplicate and not-started guards), and the seeder's 34
documents validate against the real schemas including the hash chain. MongoDB itself could not be
installed in the sandbox, so `npm run seed` / live DB calls were exercised via stubs — see section 6.

---

## 2. File map

Destination = the same path with the `member-x/` prefix removed. A: 48 · B: 19 ·
C: 11 · D: 9 = **87 files**.

| Owner | File in member folder | Destination in main repo |
|---|---|---|
| A | member-a/.env.example | .env.example |
| A | member-a/.gitignore | .gitignore |
| A | member-a/client/index.html | client/index.html |
| A | member-a/client/package.json | client/package.json |
| A | member-a/client/postcss.config.js | client/postcss.config.js |
| A | member-a/client/src/App.jsx | client/src/App.jsx |
| A | member-a/client/src/api/axios.js | client/src/api/axios.js |
| A | member-a/client/src/components/Loader.jsx | client/src/components/Loader.jsx |
| A | member-a/client/src/components/Navbar.jsx | client/src/components/Navbar.jsx |
| A | member-a/client/src/components/ProtectedRoute.jsx | client/src/components/ProtectedRoute.jsx |
| A | member-a/client/src/components/StatusBadge.jsx | client/src/components/StatusBadge.jsx |
| A | member-a/client/src/components/Toast.jsx | client/src/components/Toast.jsx |
| A | member-a/client/src/context/AuthContext.jsx | client/src/context/AuthContext.jsx |
| A | member-a/client/src/index.css | client/src/index.css |
| A | member-a/client/src/main.jsx | client/src/main.jsx |
| A | member-a/client/src/modules/admin/pages/WorkflowView.jsx | client/src/modules/admin/pages/WorkflowView.jsx |
| A | member-a/client/src/modules/admin/routes.jsx | client/src/modules/admin/routes.jsx |
| A | member-a/client/src/modules/auth/pages/Login.jsx | client/src/modules/auth/pages/Login.jsx |
| A | member-a/client/src/modules/auth/routes.jsx | client/src/modules/auth/routes.jsx |
| A | member-a/client/tailwind.config.js | client/tailwind.config.js |
| A | member-a/client/vite.config.js | client/vite.config.js |
| A | member-a/package.json | package.json |
| A | member-a/server/app.js | server/app.js |
| A | member-a/server/config/db.js | server/config/db.js |
| A | member-a/server/controllers/auth.controller.js | server/controllers/auth.controller.js |
| A | member-a/server/controllers/scheme.controller.js | server/controllers/scheme.controller.js |
| A | member-a/server/controllers/user.controller.js | server/controllers/user.controller.js |
| A | member-a/server/controllers/workflow.controller.js | server/controllers/workflow.controller.js |
| A | member-a/server/middleware/auth.js | server/middleware/auth.js |
| A | member-a/server/middleware/role.js | server/middleware/role.js |
| A | member-a/server/middleware/scope.js | server/middleware/scope.js |
| A | member-a/server/models/AuditLog.js | server/models/AuditLog.js |
| A | member-a/server/models/Evidence.js | server/models/Evidence.js |
| A | member-a/server/models/Issue.js | server/models/Issue.js |
| A | member-a/server/models/Scheme.js | server/models/Scheme.js |
| A | member-a/server/models/Task.js | server/models/Task.js |
| A | member-a/server/models/User.js | server/models/User.js |
| A | member-a/server/models/WorkflowDefinition.js | server/models/WorkflowDefinition.js |
| A | member-a/server/package.json | server/package.json |
| A | member-a/server/routes/auth.routes.js | server/routes/auth.routes.js |
| A | member-a/server/routes/scheme.routes.js | server/routes/scheme.routes.js |
| A | member-a/server/routes/user.routes.js | server/routes/user.routes.js |
| A | member-a/server/routes/workflow.routes.js | server/routes/workflow.routes.js |
| A | member-a/server/seed/workflows.data.js | server/seed/workflows.data.js |
| A | member-a/server/server.js | server/server.js |
| A | member-a/server/uploads/.gitkeep | server/uploads/.gitkeep |
| A | member-a/server/utils/audit.js | server/utils/audit.js |
| A | member-a/server/utils/response.js | server/utils/response.js |
| B | member-b/client/src/modules/tasks/components/EvidenceViewer.jsx | client/src/modules/tasks/components/EvidenceViewer.jsx |
| B | member-b/client/src/modules/tasks/components/LifecycleStepper.jsx | client/src/modules/tasks/components/LifecycleStepper.jsx |
| B | member-b/client/src/modules/tasks/components/TaskFilters.jsx | client/src/modules/tasks/components/TaskFilters.jsx |
| B | member-b/client/src/modules/tasks/components/TaskTable.jsx | client/src/modules/tasks/components/TaskTable.jsx |
| B | member-b/client/src/modules/tasks/components/useSchemes.js | client/src/modules/tasks/components/useSchemes.js |
| B | member-b/client/src/modules/tasks/components/useTasks.js | client/src/modules/tasks/components/useTasks.js |
| B | member-b/client/src/modules/tasks/pages/AdminAllTasks.jsx | client/src/modules/tasks/pages/AdminAllTasks.jsx |
| B | member-b/client/src/modules/tasks/pages/CreateTask.jsx | client/src/modules/tasks/pages/CreateTask.jsx |
| B | member-b/client/src/modules/tasks/pages/EvidenceUpload.jsx | client/src/modules/tasks/pages/EvidenceUpload.jsx |
| B | member-b/client/src/modules/tasks/pages/OfficerDashboard.jsx | client/src/modules/tasks/pages/OfficerDashboard.jsx |
| B | member-b/client/src/modules/tasks/pages/SupervisorDashboard.jsx | client/src/modules/tasks/pages/SupervisorDashboard.jsx |
| B | member-b/client/src/modules/tasks/pages/TaskDetail.jsx | client/src/modules/tasks/pages/TaskDetail.jsx |
| B | member-b/client/src/modules/tasks/routes.jsx | client/src/modules/tasks/routes.jsx |
| B | member-b/client/src/modules/tasks/utils/format.js | client/src/modules/tasks/utils/format.js |
| B | member-b/server/controllers/evidence.controller.js | server/controllers/evidence.controller.js |
| B | member-b/server/controllers/task.controller.js | server/controllers/task.controller.js |
| B | member-b/server/middleware/upload.js | server/middleware/upload.js |
| B | member-b/server/routes/evidence.routes.js | server/routes/evidence.routes.js |
| B | member-b/server/routes/task.routes.js | server/routes/task.routes.js |
| C | member-c/client/src/modules/issues/components/LifecycleStepper.jsx | client/src/modules/issues/components/LifecycleStepper.jsx |
| C | member-c/client/src/modules/issues/components/PhaseTwoNotice.jsx | client/src/modules/issues/components/PhaseTwoNotice.jsx |
| C | member-c/client/src/modules/issues/dummyData.js | client/src/modules/issues/dummyData.js |
| C | member-c/client/src/modules/issues/pages/CorrectiveAction.jsx | client/src/modules/issues/pages/CorrectiveAction.jsx |
| C | member-c/client/src/modules/issues/pages/Escalation.jsx | client/src/modules/issues/pages/Escalation.jsx |
| C | member-c/client/src/modules/issues/pages/IssueValidation.jsx | client/src/modules/issues/pages/IssueValidation.jsx |
| C | member-c/client/src/modules/issues/pages/Verification.jsx | client/src/modules/issues/pages/Verification.jsx |
| C | member-c/client/src/modules/issues/routes.jsx | client/src/modules/issues/routes.jsx |
| C | member-c/client/src/modules/issues/useIssues.js | client/src/modules/issues/useIssues.js |
| C | member-c/server/controllers/issue.controller.js | server/controllers/issue.controller.js |
| C | member-c/server/routes/issue.routes.js | server/routes/issue.routes.js |
| D | member-d/README.md | README.md |
| D | member-d/client/src/modules/audit/pages/AuditChain.jsx | client/src/modules/audit/pages/AuditChain.jsx |
| D | member-d/client/src/modules/audit/pages/Dashboard.jsx | client/src/modules/audit/pages/Dashboard.jsx |
| D | member-d/client/src/modules/audit/routes.jsx | client/src/modules/audit/routes.jsx |
| D | member-d/docs/manual-test-checklist.md | docs/manual-test-checklist.md |
| D | member-d/docs/phase-2-task-list.md | docs/phase-2-task-list.md |
| D | member-d/server/controllers/audit.controller.js | server/controllers/audit.controller.js |
| D | member-d/server/routes/audit.routes.js | server/routes/audit.routes.js |
| D | member-d/server/seed/seed.js | server/seed/seed.js |

---

## 3. Where to push (step by step)

### Step 1 — Member A first (foundation)

```bash
mkdir karmasetu && cd karmasetu && git init
cp -r ../member-a/. .
git status --short          # must not list any member-a/ path
git add . && git commit -m "feat: foundation (auth, models, workflow config)"
git remote add origin <team-repo-url>
git push -u origin main
```

B, C and D must **not** start their PRs until this is on `main`.

### Step 2 — Members B, C and D (any order, no overlapping files)

```bash
git clone <team-repo-url> karmasetu && cd karmasetu
git checkout -b member-b-tasks          # member-c-issues-ui / member-d-audit-seed
cp -r ../member-b/. .                   # your own folder only
rm -rf member-b                         # never commit the member folder
git add . && git commit -m "feat: tasks, evidence capture and supervisor/officer UI"
git push -u origin member-b-tasks
gh pr create --base main --head member-b-tasks --title "Member B — assignment, evidence, refs"
```

Member A reviews and merges each PR.

### Step 3 — after all merges

```bash
cp .env.example .env       # MONGO_URI, JWT_SECRET
npm install && npm --prefix server install && npm --prefix client install   # or npm run install:all
npm run seed
npm run dev                # API :5000 · client :5173
```

Demo accounts (password `Test@1234`): `admin@karmasetu.dev`, `officer.ramanagar@karmasetu.dev`,
`officer.mysuru@karmasetu.dev`, `supervisor.ramanagar@karmasetu.dev`, `supervisor.mysuru@karmasetu.dev`,
`supervisor.belagavi@karmasetu.dev`.

---

## 4. Rules

1. **Delete the `member-x/` folders after copying** — they are coordination artefacts, never code.
2. **Never commit a member folder.** The main repo keeps only the clean structure:
   `package.json .gitignore .env.example README.md docs/ server/ client/`.
3. No path in the main repo may contain `member-a` … `member-d`.
4. Do not edit another member's files after merge; raise a PR comment instead.
5. `.env` is never committed; `.env.example` is. `server/uploads/` keeps `.gitkeep`, ignores binaries.
6. Lockfiles are not shipped in the folders — run `npm install` after merging and commit your own.

---

## 5. Conflict check

* **No file in any member folder is owned by another member**; every destination path appears once.
* Two files share a *basename* but live at different paths and belong to their own owner:
  `LifecycleStepper.jsx` in `modules/issues/` (C) and in `modules/tasks/` (B).
* D imports nothing from B or C: the dashboard keeps its own lifecycle label list and the audit page
  has its own date formatter, so D can merge before C.
* A's `App.jsx` auto-wires every `modules/*/routes.jsx`, so B, C and D merge in any order.

Requests to other members (nothing blocking):

| To | Request | Why |
|---|---|---|
| A | Keep `"bcrypt": "^6.0.0"` (not `^5.1.1`) — already applied | bcrypt 5 has no prebuilt binary for Node 22 and fails `node-gyp` |
| A | Keep the `logAudit(action, entityType, entityId, payload)` signature | B and C already call it |
| A | Phase II: replace the stub internals **and** add the `AuditLog` append-only guard | D's chain writer needs it |
| B | Phase II: expose `GET /api/evidence/:id` if issue screens reuse a photo | C's corrective-action screen shows a placeholder |
| C | Phase II: swap `useIssues` from dummy data to `/api/issues` | Endpoint is ready and role-scoped |
| — | No new dependencies: stack stays MongoDB/Mongoose, Express, React+Vite, Tailwind, React Router, Axios, JWT, bcrypt, Multer, express-validator, cors, dotenv, concurrently (+ `nodemon` as the only extra dev tool) | A owns both `package.json` files |

---

## 6. What I could not run alone

MongoDB was not installable in the sandbox (`fastdl.mongodb.org` blocked), so:

| Could not run | Verified instead by |
|---|---|
| `npm run seed` on a real database | Seeder run against in-memory model stubs with the real schemas: 34 documents validated; hash chain recomputed and matched |
| Live `/api` on real documents | The real Express app booted; 27 end-to-end assertions passed (login, tampered JWT, scoping, role gates, task create with stage 1, multipart upload, per-scheme rules, duplicate/not-started 409s) |
| Real browser click-through | The real React client served by Vite with `/api` + `/uploads` proxied; every Phase I route returned 200 |

**Test after merging:** login as each demo account; `GET /api/schemes`, `/api/users?role=supervisor`,
`/api/workflows`, `/api/workflows/VBGRAMG`; create a task as the Ramanagara officer (SBMG) → stage 1;
supervisor starts it; `POST /api/evidence` (multipart) → 201 + photo served from `/uploads`; second
submit → 409; officer sees evidence, other-jurisdiction officer → 403; `/api/issues`, `/api/audit`,
`/api/audit/chain`.

---

## 7. Verify checklist after merging

- [ ] `npm install` (root, server, client) without a `node-gyp` error.
- [ ] `npm run seed` prints 3 / 3 / 6 / 9 / 2 / 4 / 7 and the demo credentials.
- [ ] `npm run dev` starts both; `GET /api/health` lists 8 mounted routers.
- [ ] Admin → `/admin/tasks`, sees all 9 tasks; menu: All Tasks, Workflow Config, Dashboard, Audit Trail.
- [ ] Officer (Ramanagara) sees only their jurisdiction's VBGRAMG/SBMG tasks; no JJM rows.
- [ ] Supervisor (Ramanagara) sees only their 3 tasks; another supervisor's task URL → 403 panel.
- [ ] `/admin/workflows` as Supervisor → "Restricted section", no redirect loop.
- [ ] Officer creates an SBMG task → detail shows Assignment as the current stage.
- [ ] Supervisor starts it, uploads a JPG with coordinates + remarks → `Evidence submitted`; photo renders
      from `/uploads`; re-upload blocked.
- [ ] Officer sees evidence read-only (photo, coordinates, captured + server time, remarks).
- [ ] Admin `/admin/workflows` shows 3 definitions with 5 / 4 / 3 stages, different evidence rules and SLA.
- [ ] All four `/issues/*` screens reachable, each labelled "Coming in Phase II", every button inert.
- [ ] `/audit` shows 7 entries + 7 linked blocks; "Verify chain" only shows the Phase II note.
- [ ] `/dashboard` shows the dummy-data notice, 5 tiles and the per-scheme table.
- [ ] 375 px width: nav collapses to ☰, tables scroll, forms stack.
- [ ] `git ls-files | grep -E 'member-[a-d]/'` returns nothing; no `MERGE_GUIDE.md` in the repo.

---

## 8. Incomplete items

* **No live MongoDB run in the sandbox** — do `npm run seed` + `npm run dev` on your machine first.
* **Seeded evidence has no binary photos** (`photoPath: ''`) so no binaries enter git; the UI shows a
  placeholder — upload a photo live to demo the thumbnail.
* **`AuditLog` is not append-only at model level yet** (no write route exists); chained writes and
  immutability guards are Phase II (D).
* **Phase II surfaces are static by design:** validation/escalation/corrective-action/verification
  actions, SLA timer, chain verification and dashboard charts only change local preview state.
* **`logAudit` only console-logs**, so `/audit` shows seeded entries only.
* **`bcrypt` pinned to `^6.0.0`** — request to A, already applied (`^5.1.1` fails on Node 22).
* **No lockfiles in the folders** — run `npm install` after merging.

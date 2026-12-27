# KarmaSetu team prompts

Order: A first. After A's pull request is merged, B, then C, then D (pull main before starting each).
Each member runs their own prompt on their own laptop, signed in to their own GitHub account.

## What each member pushes

**Member A (High): core and workflow**
- Login, password change, lockout, JWT: `auth.controller.js`, `middleware/auth.js`
- Roles and scope: `middleware/role.js`, `middleware/scope.js`, `config/permissionMatrix.js`
- Database models, workflow engine and routes: `services/workflowEngine.js`, `workflow.routes.js`, workflow builder screen
- Audit chain: `services/auditChain.js`
- Server setup, `config/`, `API_CONTRACT.md`, `vercel.json`, GitHub Actions, deployment files

**Member B (Medium): tasks and field work**
- `task.controller.js`, task routes and lifecycle
- Evidence upload and GridFS photo storage
- Officer task list, create task, task detail screens
- All worker screens, offline queue and sync, drafts
- Task comments

**Member C (Normal): review and closure**
- Supervisor queue and review screens
- Issues, grievances, corrective actions (routes, controllers, screens)
- SLA and escalation: `services/slaMonitor.js`
- Verification, close task and closure record

**Member D (Low): screens, reports and docs**
- `dashboard.controller.js`, `reportService.js`, dashboard and report screens, CSV/PDF export
- Notifications, account page, admin user screens
- Shared UI components (buttons, chips, tables, dialogs)
- Seed data, `config/villages.js`, README, project documents

Each member also pushes the tests for their own files. `MEMBERS.md` (made by Member A) has the exact file list; folders may move during restructuring.

## Member A: Core and workflow (difficulty: HIGH)

```
I am Member A of the KarmaSetu team. My area: authentication and lockout, roles and permissions, database schemas, workflow configuration and engine, audit chain and verification, API contract, integration, CI and deployment.

STEP 1 (only Member A, before anything else):
- Create MEMBERS.md listing every source file and its owner (A, B, C or D), using the areas in these four prompts (they replace the older role lists). Shared files belong to A.
- Create the folders src/member-a ... src/member-d and server/src/member-a ... member-d (adapt to the real server layout). Keep package.json, config and entry files where the tools and Vercel/Render expect them.

STEP 2: Check git config user.name and user.email are MINE. Stop if not. Create branch feature/member-a from latest main.

STEP 3: Move only my files into the member-a folders with `git mv`. Update imports so the app still works. Do not change behaviour in this commit.

STEP 4: Audit my area against the build prompt and problem statement. Table: Feature | Done / Partial / Missing / Not tested | Proof | Needed for demo? Run the app; do not rely on reading code.

STEP 5: Show me the table. After I approve, fix the demo-critical gaps one at a time, with a test each. Explain every change in simple words so I can answer viva questions.

STEP 6: Run the build and all tests. Commit in small commits that say what really changed, push my branch and open a pull request to main.

Rules: never commit as another person, never change commit dates or rewrite history, never force-push, never commit .env or secrets. Do not say something works unless you tested it.

FINAL: write docs/member-a.md: my files, how they work, the flow to demo, 10 likely viva questions with answers, and what is still missing.
```

## Member B: Tasks and field work (difficulty: MEDIUM)

```
I am Member B of the KarmaSetu team. My area: task assignment and lifecycle, officer task views, worker portal, evidence capture and upload (GridFS), offline queue, comments, cross-scheme references.

STEP 1: Read MEMBERS.md on the latest main. Work only on files marked B. If an ownership entry looks wrong, ask me.

STEP 2: Check git config user.name and user.email are MINE. Stop if not. Create branch feature/member-b from latest main.

STEP 3: Move only my files into the member-b folders with `git mv`. Update imports so the app still works. Do not change behaviour in this commit.

STEP 4: Audit my area against the build prompt and problem statement. Table: Feature | Done / Partial / Missing / Not tested | Proof | Needed for demo? Run the app; do not rely on reading code.

STEP 5: Show me the table. After I approve, fix the demo-critical gaps one at a time, with a test each. Explain every change in simple words so I can answer viva questions.

STEP 6: Run the build and all tests. Commit in small commits that say what really changed, push my branch and open a pull request to main.

Rules: never commit as another person, never change commit dates or rewrite history, never force-push, never commit .env or secrets. Do not say something works unless you tested it.

FINAL: write docs/member-b.md: my files, how they work, the flow to demo, 10 likely viva questions with answers, and what is still missing.
```

## Member C: Review and closure (difficulty: NORMAL)

```
I am Member C of the KarmaSetu team. My area: supervisor queue and evidence review, issues, grievances, SLA and escalation, corrective action, verification, closure.

STEP 1: Read MEMBERS.md on the latest main. Work only on files marked C. If an ownership entry looks wrong, ask me.

STEP 2: Check git config user.name and user.email are MINE. Stop if not. Create branch feature/member-c from latest main.

STEP 3: Move only my files into the member-c folders with `git mv`. Update imports so the app still works. Do not change behaviour in this commit.

STEP 4: Audit my area against the build prompt and problem statement. Table: Feature | Done / Partial / Missing / Not tested | Proof | Needed for demo? Run the app; do not rely on reading code.

STEP 5: Show me the table. After I approve, fix the demo-critical gaps one at a time, with a test each. Explain every change in simple words so I can answer viva questions.

STEP 6: Run the build and all tests. Commit in small commits that say what really changed, push my branch and open a pull request to main.

Rules: never commit as another person, never change commit dates or rewrite history, never force-push, never commit .env or secrets. Do not say something works unless you tested it.

FINAL: write docs/member-c.md: my files, how they work, the flow to demo, 10 likely viva questions with answers, and what is still missing.
```

## Member D: Screens, reports and docs (difficulty: LOW)

```
I am Member D of the KarmaSetu team. My area: dashboards, reports, CSV/PDF export, notification center, account page, admin user screens, shared UI components, seed data, README and project documentation.

STEP 1: Read MEMBERS.md on the latest main. Work only on files marked D. If an ownership entry looks wrong, ask me.

STEP 2: Check git config user.name and user.email are MINE. Stop if not. Create branch feature/member-d from latest main.

STEP 3: Move only my files into the member-d folders with `git mv`. Update imports so the app still works. Do not change behaviour in this commit.

STEP 4: Audit my area against the build prompt and problem statement. Table: Feature | Done / Partial / Missing / Not tested | Proof | Needed for demo? Run the app; do not rely on reading code.

STEP 5: Show me the table. After I approve, fix the demo-critical gaps one at a time, with a test each. Explain every change in simple words so I can answer viva questions.

STEP 6: Run the build and all tests. Commit in small commits that say what really changed, push my branch and open a pull request to main.

Rules: never commit as another person, never change commit dates or rewrite history, never force-push, never commit .env or secrets. Do not say something works unless you tested it.

FINAL: write docs/member-d.md: my files, how they work, the flow to demo, 10 likely viva questions with answers, and what is still missing.
```

## After all four are merged (any one member)

```
Do not change code yet. Pull main. Has everything needed for the demo been developed?
Run the app, the build and all tests, then walk the whole flow: login, create task, upload evidence (also offline), reject, escalate, correct, verify, close, reports. Check all four roles, phone and desktop, and the live Vercel + Render + Atlas deployment.
Report: Item | Done / Partial / Missing / Not tested | Proof. Then list blockers in priority order.
```

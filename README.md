# KarmaSetu

KarmaSetu is a role-based digital workflow and accountability app for village development works: work order → field evidence → supervisor review → correction loop → verified closure → read-only closure record with tamper-evident SHA-256 audit history.

> College project demo · sample data · not a government portal

## Quick start (mock mode — no MongoDB or backend server needed)

**Requirements:** Node.js 20.19+ and npm.

```bash
npm install
npm run dev
```

Open **http://localhost:5173**. By default `VITE_API_MODE=mock` (in `.env`), so all APIs run locally in the browser using IndexedDB, seeded with realistic tasks (`KS-1042` in progress, `KS-1043`/`KS-1040` awaiting review, `KS-1031` in correction, `KS-1054` in verification with `CA-75`, `KS-1028`/`KS-1029` closed, `GR-101` grievance, etc.).

### One-click demo accounts

Click **Admin**, **Officer**, **Supervisor** or **Worker** on the login page (mock mode only), or type credentials with password `Demo@12345`:

| Quick-login | Username | Role & landing page | Demo identity |
| --- | --- | --- | --- |
| Admin | `admin.demo` | Admin → `/admin/overview` | Arjun Deshmukh |
| Officer | `officer1.demo` | Officer → `/officer` | Priya Sharma |
| Supervisor | `supervisor1.demo` | Supervisor → `/supervisor` | Ravi Kumar (3 villages) |
| Worker | `worker1.demo` | Worker → `/worker` | Meena Devi (Rampur) |

Also seeded: `worker2.demo` (locked), `worker3.demo` (deactivated), `worker4.demo`, `worker5.demo` and `supervisor2.demo` (`Demo@12345`).

### Adding a worker (demo flow)

1. **Supervisor** opens *My team* and requests "worker number x" with the worker's name → creates `worker<x>.demo`.
2. **Officer** above that Supervisor opens *My team* and accepts or rejects the request.
3. **Admin** opens *Users & roles*, creates the account for an accepted request, and hands the generated temporary password to the Officer. The Officer sees the credentials on the same screen; the Supervisor does not. The worker must change the password at first sign-in.

This flow runs in mock/demo mode. Account creation remains Admin-only.

## Role overview

- **Admin:** Overview KPIs and audit status, **Users & roles** (create user → one-time temporary password banner shown once, Edit, Unlock for locked accounts, Activate/Deactivate), **Schemes** (VB-G RAM G primary; JJM and SBM-G clearly labelled simulated), **Workflow builder** (Validate → Save draft → Publish new immutable version while running tasks keep their pinned workflow version), **Reports**, **Audit** (SHA-256 chain verify). Admin cannot perform Supervisor/Officer task-stage actions.
- **Officer:** Dashboard, task list with debounced URL search (`/tasks?q=...`), create & assign tasks with open-task counts per worker and read-only workflow SLA/evidence rules, issues vs. grievances tabs, close tasks only when checklist conditions are green, read-only **Closure record** (`✓ Task closed after verified correction`) with CSV/PDF export, reports and audit.
- **Supervisor:** Review queue and task detail (`not submittable until review`), review workflow (3 review checks, approve to verification; reject requires reason ≥3 chars, category/severity, assignee, hours deadline → creates `ISS-...` issue and `CA-...` corrective action and starts `correction` countdown), verify corrections with before/after rejected vs new photo comparison and 3 checks (`Defect fixed`, `Required evidence present`, `No other open issue`) — self-verification blocked, field team overview.
- **Worker:** Mobile-first shell (`WorkerShell`) with `To do / Correction / Done` tabs, Start work, photo evidence rules (JPG/PNG only, ≤5 MB checked before resize, minimum photo count, required remark/device-reported location — never labelled GPS-verified, sample photos watermarked `Sample photo`), offline queue, correction screen (Rejected reason banner, Time left, Do this instruction, Add new evidence, `I cannot do this` grievance path) and Issues/Grievances in personal scope.
- **Offline & DemoPanel:** The mock-backed pill `Demo tools` provides `Go offline` / `Go online`, `Advance 24h` (clock advance + SLA escalation), `Force next upload to fail` (one `Network lost` failure, `Retry` → `Synced` with no duplicate evidence on retry — idempotency keys) and `Reset demo data`. In **production** builds (`npm run build` + `npm run preview`), `public/sw.js` is registered (never in dev) and caches the built shell and assets so reloads and deep links work offline.

## HTTP mode vs. mock mode

- `VITE_API_MODE=mock` (default): `src/services/*Service.js` delegate to `src/services/mock/*` (IndexedDB, SHA-256 audit chain, mock sessions, offline queue, SLA monitor).
- `VITE_API_MODE=http`: `*Service.js` delegate to `src/services/http/adapters.js` via `httpClient.js` (Axios with JWT Bearer token, `VITE_API_URL` base, e.g. `http://localhost:5000/api`). See **[API_CONTRACT.md](API_CONTRACT.md)** for every endpoint, method, body and error status.

The legacy Express + MongoDB backend (`server/`) and earlier React client (`client/`) and reference material (`docs/`) are kept untouched in the repository. They have their own setup in `docs/PROJECT_MASTER_DOCUMENT.md`; the root `package.json` scripts below belong to the root Vite application.

## Build, preview and tests

```bash
npm run build          # vite build -> dist/
npm run preview        # serves dist/ on http://localhost:4173 (binds 0.0.0.0; service worker active)
```

Automated browser tests use `playwright-core` (no test runner needed). Each test script starts its own temporary Vite dev or preview server on a free fixed port unless `BASE_URL` is already set:

```bash
npm run test:e2e          # scripts/test-e2e.mjs — full lifecycle on a NEW task code (never closing seed KS-1042)
npm run test:responsive   # scripts/test-responsive.mjs — 1280x800, 390x844, 768x1024 overflow/disclaimer/sheet checks
npm run test:offline      # scripts/test-offline-prod.mjs — builds prod, tests SW offline shell, photo queue & reconnect
npm run smoke:services    # scripts/smoke-services.mjs — service-level mock smoke suite (expects dev server on :5173)
```

Browser executable resolution for `test:e2e`, `test:responsive` and `test:offline`:
- Set `CHROMIUM_PATH=/path/to/chromium` to point at an installed Chromium/Chrome binary, or install Playwright Chromium (`npx playwright-core install chromium`). If `/tmp/ks-browser/chromium` (sandbox bundle) is present, it is used automatically.

## Repository layout (root Vite app)

- `src/App.jsx`, `src/main.jsx` — providers, router guards and role redirects; production-only SW registration.
- `src/layouts/` — `AppShell.jsx` (Admin/Officer/Supervisor sidebar + mobile bottom nav), `WorkerShell.jsx` (mobile-first Worker shell).
- `src/pages/`, `src/components/`, `src/contexts/` — screens, shared UI (`Modal` bottom-sheet below 768px, `ConfirmDialog`, `EvidenceGallery`, `StageStepper`, `Timeline`, `ForbiddenView` 403), and Toast/Lang/Data/Auth contexts.
- `src/services/` — `*Service.js` facades switching on `IS_MOCK`, `mock/` IndexedDB engine, `http/adapters.js` REST adapter, `shared/` formatters, rules and PDF/CSV builders.
- `src/i18n.js` — English and Hindi (`HI`) strings; `public/sw.js` — offline app-shell caching.

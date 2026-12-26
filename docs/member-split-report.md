# KarmaSetu — Member folder split report

Branch: `arena/738ccb29-y-is-this-project` (base `83cbb81`, main).
Ownership source: `reference-materials/Prompt for the project.txt` §8. Full per-file table: `MEMBERS.md`.

## 1. What was split

Every source file now lives in one of four member folders. Files were moved with `git mv`, so history follows each file.

| Member | Area | Frontend `src/` | Client `client/src/` | Server `server/` | Total |
|---|---|---|---|---|---|
| A | Core: auth, RBAC, schemas, workflow, admin, shared UI, API contract | 35 | 16 | 32 | 83 |
| B | Tasks, worker portal, evidence upload, offline queue, supervisor queue | 10 | 19 | 8 | 37 |
| C | Issues, grievances, SLA, corrective action, verification, closure | 7 | 2 | 8 | 17 |
| D | Audit, reports, notifications, seed, tests, docs, deployment | 12 | 7 | 25 | 44 |

Shared and entry files stay with A (`App.jsx`, `main.jsx`, `vite.config.js`, `package.json`, `server/app.js`, `server/server.js`). Ops scripts are D. Admin user creation (`server/scripts/create-admin.js`) is A. Offline service worker `public/sw.js` is B.

### Page-level splits (same file, two owners)

Some old page files mixed two areas, so they were split into one file per owner:

- `SupervisorPages.jsx` → `member-b/pages/SupervisorQueuePage.jsx` (SupervisorQueuePage, FieldTeamPage) and `member-c/pages/ReviewPage.jsx` (ReviewPage, RejectIssueDialog).
- `MiscPages.jsx` → `member-d/pages/ReportsPage.jsx`, `NotificationsPage.jsx`, `AuditPage.jsx` (AuditPage keeps its private helpers); `member-c/pages/ClosureRecordPage.jsx`; `member-a/pages/NotFoundPage.jsx`.

## 2. Changes needed to keep the app working

No behaviour was changed. The only edits were paths and loaders:

- **Import rewrites:** 100 files had relative imports updated to the new locations.
- **Client auto-wiring:** `client/src/App.jsx` now globs `./member-*/modules/*/routes.jsx`, so every member's module is still picked up automatically.
- **Server auto-mount:** `server/app.js` now scans `server/member-*/routes/*.routes.js` (still excluding `public.routes.js`, which stays the one public exemption). Mounted routes are unchanged: `/api/public, /api/auth, /api/me, /api/permissions, /api/schemes, /api/users, /api/workflows, /api/evidence, /api/tasks, /api/issues, /api/audit, /api/dashboard, /api/notifications, /api/reports`.
- **Upload folder:** `member-b` middleware and controller now resolve `server/uploads` one level up (`..`, `..`), so evidence files still land in the same folder.
- **Tests:** route-scan and path tests now read the member folders; three broken relative paths and one root path were corrected.
- **Scripts:** `scripts/*.mjs` service loaders now point to `src/member-*/services/...`.
- **`.gitignore`:** removed the `member-a/ … member-d/` ignore rules, which would have hidden the new folders. Only `MERGE_GUIDE.md` remains ignored.
- **`server/package.json`:** test glob changed to `member-d/test/*/*.test.js`.
- **Cleanup:** the old empty folders (`src/pages`, `src/services`, `src/contexts`, `src/layouts`, `src/components`, `client/src/modules`, `client/src/api`, `server/controllers`, `server/routes`, etc.) were removed, and the temporary migration script was deleted.

## 3. Verification (run after the split)

| Check | Result | Notes |
|---|---|---|
| Root build (`npm run build`) | PASS | Vite bundle built, no unresolved imports |
| Client build (`npm --prefix client run build`) | PASS | 142 modules |
| Server syntax check (`npm --prefix server run check`) | PASS | every `.js` file |
| Server tests (`npm --prefix server test`) | PASS 37 / skipped 45 / fail 0 | same as the pre-split baseline |
| Server app load + `/api/health` | PASS | 200 OK, all 14 route groups mounted; `/api/tasks` without login → 401 |
| `npm run test:account-rules` | 4 pass / 1 fail | same as baseline (pre-existing message mismatch, see §4) |
| `npm run smoke:services` | NOT RUN | needs a Chromium binary that is not installed in this sandbox |

Not tested in this sandbox: browser flows (login, create task, offline upload, reject, escalate, close, reports), the 45 Mongo integration tests (need `KARMASETU_TEST_MONGO_URI`), and the live Vercel/Render/Atlas deployment.

## 4. Known issues (pre-existing, not caused by the split)

- `test:account-rules` test 3 expects `Language must be en or hi`, but the code allows `en, kn, hi`. Belongs to A's shared account rules; fix in A's PR.
- 45 server integration tests skip without MongoDB.

## 5. Workflow still to do

This report covers the folder split only, committed on the current branch. The per-member steps in the original prompts (separate `feature/member-*` branches, per-member audits, PRs to main, and `docs/member-*.md` files) have not been run yet.

## 6. Layout update: top-level A/ B/ C/ D/ folders

Each member's code is now at the repository root:

- `A/`, `B/`, `C/`, `D/` each hold that member's **frontend** (`frontend/`, the root React app), **client** (`client/`, the client modules) and **server** (`server/`, the Express API code). Each folder has a `README.md` listing its files.
- `server/` keeps only the API entry and build setup: `app.js`, `server.js`, `package.json`, `Dockerfile`, `register-paths.js` and `uploads/`.
- Entry and config files stay where tools expect them (`src/main.jsx`, `client/src/App.jsx`, `vite.config.js`, `client/vite.config.js`, `tailwind.config.js`, `server/app.js`, `server/server.js`).

Server-side changes:

- Server member code moved from `server/member-*` to `A/server`, `B/server`, `C/server`, `D/server`. The seed data (`server/seed`) moved to `D/server/seed`. `create-admin.js` moved to `A/server/scripts`, and `backfill-public-tokens.js` to `D/server/scripts`.
- Node cannot find `express`, `mongoose` and the other dependencies from the member folders on its own. `server/register-paths.js` adds `server/node_modules` to the module search path. Every entry point loads it first, and the test script loads it with `--require`.
- Each member's `server/` folder has a `package.json` with `"type": "commonjs"`. The root `package.json` is an ES module, so without this the member files would be read as ESM.
- `server/app.js` mounts routes from `A/server/routes`, `B/server/routes`, `C/server/routes` and `D/server/routes`. The same 14 route groups are mounted.
- Uploads still go to `server/uploads` (the B upload middleware resolves that path).
- Docker: the API image is built from the repository root with `server/Dockerfile` (`docker-compose.yml` sets `context: .`). `server/Dockerfile.dockerignore` controls what enters the build. This needs BuildKit, which is the default in current Docker. The root `.dockerignore` excludes `A/server` … `D/server` so the SPA image stays small.
- `server/package.json` scripts point at the new seed, create-admin and backfill paths. The `check` script covers all member server folders.

Verification after the server move: root build PASS; client build PASS (142 modules); server check PASS; server tests 37 pass / 45 skipped / 0 fail (same as before); `/api/health` returns the same 14 route groups; the server image layout (copied as the Dockerfile copies it) starts and mounts all 14 groups; `create-admin` and `seed` load and stop at their expected config checks. Not tested: a real Docker build (no Docker in the sandbox), a live Mongo database, browser flows, and the Render/Vercel deployments.

Deployment settings outside this repository need a check before the next deploy:

- Render: if the service's root directory is `server`, the build will no longer find `A/server`, `B/server`, and so on. Set the root directory to the repository root, with build command `npm --prefix server ci` and start command `node server/server.js` (or use the Docker build with `server/Dockerfile`).
- Vercel: if the client is deployed with root directory `client`, it will no longer find the member folders. Use the repository root, or check the build.

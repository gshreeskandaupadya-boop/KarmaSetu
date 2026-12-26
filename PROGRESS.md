# KarmaSetu build progress

Branch: `arena/161435eb-y-is-this-project` (from `main` at `9952358`).
Source of truth for routes: `API_CONTRACT.md`. Requirements: `reference-materials/Prompt for the project.txt`.

## Done in this session (committed)

| Commit | Change | Verification |
|---|---|---|
| `70e1ce1` | `GET /api/villages` from `server/config/villages.js` (Rampur, Sitapur, Devpur). New `villages` permission resource (read for all four roles). Permission check falls back to the default grant when a stored matrix has no entry for a resource. | `server` tests: 53 pass, 0 fail, 45 skipped (DB). New tests in `server/test/unit/villages.test.js`: 6 pass. `npm --prefix server run check` passes. Root `npm run build` passes. |

## Blocked

1. **MongoDB is unavailable in this sandbox.** `mongodb-memory-server` cannot download its binary (`fastdl.mongodb.org` connection reset). FerretDB release assets on GitHub are also blocked (SSL error on the asset host). No `mongod`, Docker or apt package. `KARMASETU_TEST_MONGO_URI` is not set and there is no `server/.env`.
   - Effect: all 45 database-backed tests are skipped. No route that needs the database has been verified.
   - To unblock: run the suite on a machine with Docker or `mongod`, or set `KARMASETU_TEST_MONGO_URI` to a `*_test` database.
2. **Build prompt file.** The request says `KarmaSetu_build_prompt.md` is in the repo. It is not (searched the whole workspace). The requirements used are `reference-materials/Prompt for the project.txt` and `API_CONTRACT.md`.

## Known gaps (not started)

Contract routes missing from `server/` (verified by path comparison on the earlier branch; contract paths are the target):

- **Auth and roles:** `POST /users/:id/unlock` needs per-user lockout. There is no per-user lock state, only a per-IP login counter (`server/middleware/loginRateLimit.js`). Design needed first: `failedLoginCount`, `lockedUntil` on `User`, and `status: locked` in `publicUser`.
- **Task lifecycle:** `POST /tasks/:ref/{assign,start,review/start,review/approve,review/reject,verification/verify,verification/reject,close,evidence}` and `GET /tasks/:ref/{verification,close-checklist,closure-record,closure-record.csv,closure-record.pdf,evidence,evidence-rules,audit}`. Existing engine: `server/controllers/task.controller.js` (`advanceTask`, `updateStatus`) plus `server/services/workflowEngine.js`. Plan: replace these with contract semantics on one engine, do not keep two.
- **Evidence and GridFS:** `POST /evidence/validate`, `GET /photos/:photoId`. Photos are still on disk (`server/middleware/upload.js`). Need GridFS storage (`GridFSBucket`).
- **Review, issues, corrective actions:** `POST /issues/:ref/{comments,corrective-actions,reassign,resolve}`, `GET /corrective-actions`, `GET /corrective-actions/:ref`, `POST /grievances`. Current paths are `/issues/corrective-actions/...` and differ from the contract.
- **SLA, escalations:** `GET /escalations`, `POST /escalations/:id/resolve`.
- **Audit and reports:** `GET /audit/verify`, `GET /tasks/:ref/audit`, `GET /reports/summary`, `GET /reports/admin-overview`, `GET /reports/export.csv`, `GET /reports/export.pdf`.
- **Notifications:** contract uses `POST /notifications/:id/read` and `POST /notifications/read-all`. Server has `PATCH`.
- **Workflow builder:** `GET /workflows/builder`, `POST /workflows/drafts`, `PUT /workflows/draft`, `POST /workflows/validate`, `POST /workflows/publish`.
- **Offline sync and drafts:** `GET /sync/queue`, `POST /sync/queue/:id/retry`, `POST /sync/queue/sync`, `GET|PUT /drafts/:key`, `POST /drafts/:key/discard`.
- **Demo routes:** `GET /demo/state`, `POST /demo/offline`, `POST /demo/advance-time`, `POST /demo/fail-next-upload`, `POST /demo/reset`.
- **Adapters:** `src/services/http/adapters.js` still calls server paths for the routes above. They must be switched to the contract paths after the server routes exist.
- **README:** needs the new test commands and the blockers above.

Also not done: `.env.example` files were not reviewed. The health route and CORS env handling were present but not executed in a running server this session.

## Next steps (in order)

1. Get a MongoDB for tests (see Blocked 1). Run `npm --prefix server test` with `KARMASETU_TEST_MONGO_URI` and fix any database-test failures.
2. Auth and roles: design per-user lockout, then `POST /users/:id/unlock`.
3. Task lifecycle on the contract semantics, replacing the old status/advance engine.
4. Evidence and GridFS, then review, issues and corrective actions.
5. SLA, escalations and grievances.
6. Verification and closure, then audit and reports.
7. Notifications, workflow builder, sync, drafts, demo routes.
8. Adapters switched to contract paths, `.env.example` review, README.

Browser tests, deployment and Atlas integration stay Pending for the user. The code for them is not yet written.

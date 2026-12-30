# KarmaSetu — HTTP API Contract

This is the REST contract implemented by the HTTP adapters in `src/services/http/adapters.js` (used when `VITE_API_MODE=http`). By default the app runs with `VITE_API_MODE=mock`, which serves the exact same service method signatures and return shapes from local IndexedDB without any backend.

## Base URL & Auth

- **Base URL:** `VITE_API_URL` (default `http://localhost:5000/api`). All paths below are relative to this base.
- **Auth:** Bearer JWT in `Authorization: Bearer <token>` on every endpoint **except** `POST /auth/login`.
- **Content type:** `application/json` except CSV/PDF download endpoints, which return file blobs (`text/csv` and `application/pdf`).
- **Response envelope:** Adapters accept either a bare JSON payload or an envelope `{ "data": ... }` (`unwrapResponse`).
- **Identifiers (`:ref`):** Tasks accept task `id` or task code (e.g. `KS-1061`). Issue endpoints accept issue reference (`ISS-207` or `GR-101`); corrective-action endpoints accept `CA-...` code or record `id`. Routes with `:ref` URL-encode values.

## Roles, villages and schemes

- **Roles:** `Admin`, `Officer`, `Supervisor`, `Worker`.
- **Villages:** `Rampur`, `Sitapur`, `Devpur` (`GET /villages` returns the allowed list).
- **Scheme codes:** VB-G RAM G (`sch-vbgramg`, primary scheme), JJM (`sch-jjm`, simulated) and SBM-G (`sch-sbmg`, simulated).
- **Seed accounts (mock):** `admin.demo`, `officer.demo`, `supervisor.demo`, `worker.demo` — password `Demo@12345`. Extra seed users include `worker.suresh` (locked), `worker.anil` (deactivated), `worker.kavita`, `worker.ram`, `supervisor.vikram`.

## Endpoints

### 1. Authentication (`authHttp`)

| Method & path | Body | Returns / notes |
| --- | --- | --- |
| `POST /auth/login` | `{ username, password }` (when passed an object, sent verbatim as body) | Sets an HttpOnly session cookie and returns `{ user }` for browser requests with an `Origin` header; requests without `Origin` also receive a `token` for API clients. `user.mustChangePassword === true` forces set-password flow. |
| `POST /auth/logout` | — | Clears server session. |
| `GET /auth/me` | — | Current `publicUser` object. |
| `POST /auth/change-password` | `{ currentPassword, newPassword }` (service `temporaryPassword` is sent as `currentPassword`) | `{ ok, user }`. Password must be ≥10 chars with letter, number and symbol and different from old password. |

### 1A. My account (`meHttp`, mock `accountMock`) — `/account` page

Self-service endpoints for the signed-in user only (all four roles). There is
no `:id` variant: every call acts on the authenticated caller. `GET /auth/me`
(§1) remains the raw session lookup; `GET /me` is the Account-page profile.

| Method & path | Body | Returns / notes |
| --- | --- | --- |
| `GET /me` | — | Account profile (shape below). `401` when not signed in. |
| `PATCH /me` | `{ phone?, language? }` only | Updated profile. `phone` is normalised to `+91XXXXXXXXXX` (10-digit Indian mobile starting 6–9; blank clears it); `language` is `en` or `hi`. `422` with `fieldErrors` on invalid values. **Any other field — `role`, `villages`, `scope`/`scopeLabel`, `name`, `username`, `employeeId`, `isActive`/`status` — is rejected with `403` (`ADMIN_ONLY_FIELD`), never silently ignored.** Role / scope changes go through Admin-only `PATCH /users/:id` (§2). |
| `POST /me/password` | `{ currentPassword, newPassword, confirmPassword? }` | `{ ok, user }`. Same rules as `POST /auth/change-password`: new password ≥ 10 characters with at least one number and one symbol, different from the current password; `confirmPassword` (when sent) must match. Wrong current password, weak password, same-as-current or mismatched confirm → `422` with `fieldErrors` keyed by `currentPassword`/`newPassword`/`confirmPassword`. The caller's own session stays valid; other active sessions are revoked (HTTP backend). |

Account profile shape (`GET /me` / `PATCH /me` response):

```json
{
  "id": "usr_…", "name": "Meena Devi", "username": "worker.demo", "employeeId": "worker.demo",
  "role": "Worker", "villages": ["Rampur"], "scopeLabel": "Rampur",
  "phone": "+919876543210", "language": "en",
  "isActive": true, "status": "active", "statusLabel": "Active",
  "mustChangePassword": false, "openTaskCount": 3, "lastLoginAt": "…", "createdAt": "…", "initials": "MD"
}
```

`status` is `active` \| `locked` \| `inactive` (derived from `isActive` and lock
state). Name, employee ID, role, village/block scope (`villages`/`scopeLabel`)
and account status are read-only on the Account page. Workers additionally see
their online status and pending uploads, which come from the **client-side**
offline queue (`GET /sync/queue`, §5) — signing out never deletes queued
uploads or saved drafts, and the page warns Workers with unsynced uploads
before logging out.

### 2. Users & villages (`userHttp`, Admin only for management)

| Method & path | Body / params | Notes |
| --- | --- | --- |
| `GET /users` | Query: role/status/search filters | Returns array of `publicUser` (`status`: `active` \| `locked` \| `inactive`, `statusLabel`, `isActive`, `villages`, `openTaskCount`). |
| `GET /users/:id` | — | Single `publicUser`. |
| `POST /users` | `{ name, username, role, villages, scope?, scopeLabel?, temporaryPassword? }` | Worker accounts require a non-empty `villages` list. Returns `{ user, temporaryPassword }`; new user has `mustChangePassword: true`. |
| `PATCH /users/:id` | Partial user fields (`name`, `role`, `villages`, `scopeLabel`, …) | Returns updated `publicUser`. |
| `POST /users/:id/unlock` | — | Clears lock and failed attempts. |
| `PATCH /users/:id/status` | `{ isActive: boolean }` | Deactivate (`isActive: false`) or reactivate (`isActive: true`). |
| `GET /villages` | — | Village list. |

### 3. Schemes & workflows (`workflowHttp`)

| Method & path | Body / params | Notes |
| --- | --- | --- |
| `GET /schemes` | — | List of schemes. |
| `GET /schemes/:idOrCode` | — | Single scheme. |
| `PATCH /schemes/:idOrCode` | Scheme patch (Admin) | Updates scheme metadata. |
| `GET /workflows` | `?live=true` for active published workflows, or filter params | Live workflow list is used on task creation; each task pins its published workflow snapshot (`workflowVersion`). |
| `GET /workflows/builder` | `?schemeId=...` | `{ scheme, schemeId, schemeName, workflow, liveWorkflow, liveVersion, nextVersion, stages, ... }` |
| `POST /workflows/drafts` | Draft workflow fields | Create workflow draft. |
| `PUT /workflows/draft` | `{ schemeId, name, stages, evidenceRules, reviewChecklist }` | Save draft (does **not** change live published version). |
| `POST /workflows/validate` | `{ schemeId, name?, stages, evidenceRules, reviewChecklist }` | Returns `{ valid, errors, fieldErrors, summary }`. Requires all 7 builder stages (`assigned`, `in_progress`, `submitted`, `review`, `correction`, `verification`, `closed`) and a non-empty `reviewChecklist`. |
| `POST /workflows/publish` | `{ id }` or full draft fields | Publishes an **immutable** new version and deactivates older live versions (old published versions remain unchanged records). |

### 4. Tasks, review, verification & closure (`taskHttp`, `reportHttp`)

| Method & path | Body | Notes |
| --- | --- | --- |
| `GET /tasks` | Query filters (`q`, `stage`/status, `village`, `workerId`, etc.) | Returns array of task summaries (Worker never sees `draft` tasks). |
| `GET /tasks/:ref` | — | Task bundle `{ task, evidence, issues, grievances, correctiveActions, escalations, closing, ... }`. |
| `POST /tasks` | `{ title, village, schemeId?, workflowId?, description?, workerId, supervisorId?, priority?, dueDate?, latitude?, longitude?, action?: 'draft', saveAsDraft?: boolean }` | Officer only, `village` in `Rampur`/`Sitapur`/`Devpur`. Non-draft uses a published workflow. Returns task object (or `{ task }` unwrapped by callers). |
| `POST /tasks/:ref/assign` | `{ workerId }` (adapter accepts `data` payload) | Moves task to `assigned` for that worker. |
| `POST /tasks/:ref/start` | `{}` | Assigned worker starts `assigned` task → `in_progress`. |
| `POST /tasks/:ref/review/start` | `{}` | Mark review started (`review` stage). |
| `POST /tasks/:ref/review/approve` | `{ checks, note? }` (e.g. `checks: [true, true, true]` or boolean map) | Supervisor (non-self) approves review → task advances to verification/close-ready path (`verificationPassed`). |
| `POST /tasks/:ref/review/reject` | `{ reason, category?, severity?, assigneeId?, hours? }` | `reason` required (≥3 non-space chars); `assigneeId` role must be `Worker` or `Supervisor`. Creates `ISS-...` issue + `CA-...` corrective action (`status: 'assigned'`) and moves task to `correction` with deadline `now + hours` (default 72h). |
| `GET /tasks/:ref/verification` | — | `{ task, correctiveAction, issue, beforeEvidence, afterEvidence, otherOpenIssues, isSelf, canVerify, blockedReason, evidenceRules }`. |
| `POST /tasks/:ref/verification/verify` | `{ checks: { defectFixed, evidencePresent, noOtherOpenIssue }, note? }` | Supervisor only, **not** submitter (`isSelf` blocked), `stage === 'verification'`. Marks CA `verified`, resolves linked issue, keeps task in `verification` (`verificationPassed: true`) for Officer closure. Fails 422 if another open issue exists on the task. |
| `POST /tasks/:ref/verification/reject` | `{ reason }` | Rejects verification → task returns to `correction`. |
| `GET /tasks/:ref/close-checklist` | — | `{ canClose, conditions: [{ key, label, met, reason }] }`. UI disables `Close task` until `canClose === true`. |
| `POST /tasks/:ref/close` | `{ remark }` | Officer closes task → `closed`. Only allowed when close checklist conditions are met (`CLOSE_BLOCKED` / 422 otherwise). |
| `GET /tasks/:ref/closure-record` | — | `{ task, closure, evidence, issues, correctiveActions, timeline, recordHash }`. Closed tasks carry the green verified-correction banner; `readOnly` once closed. |
| `GET /tasks/:ref/closure-record.csv` | blob | CSV download containing task code. |
| `GET /tasks/:ref/closure-record.pdf` | blob | PDF download (`%PDF-...` header). |
| `GET /tasks/:ref/evidence-rules` | — | `{ minPhotos, requireLocation, requireRemark, maxSizeMb, allowedFormats }` from pinned workflow. |
| `GET /tasks/:ref/evidence` | — | Evidence items for task. |
| `POST /tasks/:ref/evidence` | `{ photos, remark, location: { lat, lng, accuracyM }, phase: 'initial' \| 'correction', draftKey?, idempotencyKey? }` | Uploads evidence (online path) — see offline queue section for client behaviour. |
| `POST /evidence/validate` | Evidence payload to validate | Pre-check evidence rules. |
| `GET /photos/:photoId` | — | Stored photo `{ dataUrl, ... }` for lazy rendering. |
| `GET /escalations` | Query filters | Escalations list. |
| `POST /escalations/:id/resolve` | `{ note? }` (payload object) | Resolves escalation record. |

### 5. Offline evidence queue & local drafts (client-side in mock; HTTP counterparts below)

In mock mode the upload queue is stored in **IndexedDB** (never lost on reload, holds local photo blobs) and syncs automatically when online:

- `saveDraft(key, data)` → `PUT /drafts/:key` with body `{ key, data }`.
- `getDraft(key)` → `GET /drafts/:key` — **HTTP 404 is treated as "no draft" (`null`)**, not an error.
- `deleteDraft(key)` → `POST /drafts/:key/discard` (body omitted / empty).
- `getQueue()` → `GET /sync/queue` — items with `status`: `queued` | `uploading` | `failed` | `synced`.
- `retryQueueItem(id)` → `POST /sync/queue/:id/retry`.
- `syncNow(options)` → `POST /sync/queue/sync` with `options`.

Offline photo files (`JPG`/`PNG` only, ≤5 MB, minimum photo count from workflow evidence rules, required remark/location) are rejected **before resize/upload** when wrong format or oversized.

### 6. Issues, grievances & corrective actions (`issueHttp`)

| Method & path | Body / params | Notes |
| --- | --- | --- |
| `GET /issues` | Query (`type: 'issue'` vs `'grievance'`, status, etc.) | Keep issues (`ISS-...`) and grievances (`GR-...`) in their respective tabs. |
| `GET /issues/:ref` | — | `{ issue, task, correctiveActions, correctiveAction, beforeEvidence, afterEvidence, comments, canManage }` (throws 403 when outside actor scope). |
| `POST /issues` | `{ taskId, reason, category?, severity? }` | Report a work problem on a task. |
| `POST /grievances` | `{ taskId, category?, reason }` | Raises `GR-...` grievance (resolved directly by Officer, does not require `CA` verification like work defects). |
| `POST /issues/:ref/corrective-actions` | `{ ... }` (`data` payload) | Create corrective action for an issue. |
| `GET /corrective-actions` | Query (e.g. `status: 'submitted'`) | Lists corrective actions. |
| `GET /corrective-actions/:ref` | — | Single corrective action detail. |
| `POST /issues/:ref/reassign` | `{ assigneeId, deadlineAt, note? }` | `deadlineAt` ISO timestamp. |
| `POST /issues/:ref/comments` | `{ text }` | Adds comment to timeline. |
| `POST /issues/:ref/resolve` | `{ note? }` | `resolveIssue`. For non-grievance issues whose CA is not verified, returns **422 `CA_NOT_VERIFIED`**; normal verification flow resolves via `/tasks/:ref/verification/verify`. |

### 7. Reports (`reportHttp`)

| Method & path | Params | Notes |
| --- | --- | --- |
| `GET /reports/summary` | `schemeId`, `village`, `status`, `dateFrom`, `dateTo` | `{ cards: { closed, openIssues, escalated, closureRate }, villageRows / villagesSummary, tasks, schemes, ... }`. Only `true` boolean params and truthy strings are sent (`buildParams` drops `false`). |
| `GET /reports/admin-overview` | — | Admin overview summary (`cards` / KPIs + `auditCheck`). |
| `GET /reports/export.csv` | Filters | CSV blob (`karmasetu-tasks-report.csv`). |
| `GET /reports/export.pdf` | Filters | PDF blob (`karmasetu-tasks-report.pdf`). |

### 8. Notifications & Audit

| Method & path | Notes |
| --- | --- |
| `GET /notifications` | Query params (e.g. `unreadOnly: true` → `unreadOnly=true`). |
| `POST /notifications/:id/read` | Mark one notification read. |
| `POST /notifications/read-all` | Mark all notifications read. |
| `GET /audit` | Audit entries (Admin and Officer). |
| `GET /audit/verify` | `verifyChain()` → `{ valid, checked, message }` (UI displays `Tamper-evident`, never `tamper-proof`). |
| `GET /tasks/:ref/audit` | Audit entries for a specific task. |

### 9. Demo tools (mock/demo mode)

| Method & path | Body | Notes |
| --- | --- | --- |
| `GET /demo/state` | — | `{ offline, demoOffline, browserOnline, failNextUpload, offsetHours, nowIso, ... }` |
| `POST /demo/offline` | `{ offline: boolean }` | Toggles simulated network offline. |
| `POST /demo/advance-time` | `{ hours }` (`24` in DemoPanel) | Advances mock clock and runs SLA monitor; overdue open issues get escalated with deduplicated `breachKey` (`Correction time limit missed` / `Escalated to ...`). |
| `POST /demo/fail-next-upload` | `{ fail: boolean }` | Arms the next evidence upload to fail once with `Network lost` (item stays in queue as `Failed` with `Retry`). |
| `POST /demo/reset` | `{}` | Resets seed data. In mock it also resets the clock/flags and preserves the signed-in demo account if it exists in seed. |

## Error & status conventions

Errors are normalized into `ApiError` (`src/services/errors.js`) with `status`, `code`, `message`, `fieldErrors` and `details`:

- **401 Unauthorized:**
  - Not signed in or invalid/expired token (`code: 'UNAUTHORIZED'`).
  - Too many failed login attempts: `code: 'LOGIN_LOCKED'`, message `Too many failed attempts. Try again in N seconds.`, and `details: { locked: true, retryAfterSeconds: N }` (HTTP status **401**).
- **403 Forbidden:** Authenticated user lacks role permission (e.g. Worker opening Admin routes, Supervisor acting outside assigned villages) or village/task/issue scope. UI shows `Access restricted` (403) inside the user's own shell (`WorkerShell` for Workers).
- **404 Not Found:** Unknown task code, user, issue or workflow ID. Also returned by `GET /drafts/:key` when no draft exists (client handles as `null`).
- **409 Conflict:** State transition not allowed for current `stage` (`INVALID_TRANSITION`), duplicate username (`DUPLICATE_USERNAME`), or duplicate evidence submission (`ALREADY_SUBMITTED`).
- **422 Validation / rule errors:**
  - Form validation (`code: 'VALIDATION_ERROR'` or validation failed code, with `fieldErrors` and/or `details.fieldErrors`, e.g. missing rejection reason).
  - Workflow validation/publish errors (`valid: false` or 422 with `details.errors` array).
  - Business rules: `CA_NOT_VERIFIED` (resolving a non-grievance issue before its corrective action is verified), close checklist not satisfied (`CLOSE_BLOCKED` / `canClose: false`), insufficient correction photos.
- **500 Internal server error:** Unexpected server fault; UI surfaces toast or inline `ErrorState` with Retry and never crashes the router shell.

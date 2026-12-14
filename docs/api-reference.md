# KarmaSetu API reference

Base path: `/api`. The browser client authenticates with the server-issued `karmasetu_session` HttpOnly cookie; it is not readable by JavaScript. Protected API clients may alternatively use `Authorization: Bearer <JWT>` when they obtain a token through an approved non-browser integration. The server resolves the current account and permissions from the database on every request; JWT role claims are not used for authorization. Cookie-authenticated unsafe methods require an exact allowed `Origin`; configure `CLIENT_ORIGIN` for the deployed browser origin. The cookie is `SameSite=Lax`, `Path=/api`, HttpOnly, and Secure in production, and expires with the server-side JWT/session. JSON APIs use `{ success, message, data?, errors? }`; exports return file bytes. Dates are ISO-8601 UTC unless noted.

## Authentication

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/auth/login` | Public (rate-limited) | `{email,password}`; sets HttpOnly session cookie and returns a safe user projection (no JWT in JSON). |
| GET | `/auth/me` | Authenticated | Live user projection. |
| POST | `/auth/logout` | Authenticated | Revokes current DB session and clears the browser session cookie. |
| POST | `/auth/change-password` | Authenticated | `{currentPassword,newPassword}`; minimum 12 characters, revokes all sessions and clears the browser cookie. |

## Users and schemes

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/users` | Admin/Officer/Supervisor | `role`, `scheme`, `active`, `q`, `page`, `limit`. Returns safe public projections. |
| POST | `/users` | Admin | Creates account. Requires name/email/password/role. Non-Admin accounts require one or more active scheme IDs and a district jurisdiction; Admin accounts have system-wide scope and may use an empty/omitted scheme list. Password length is 12–128 characters. |
| GET | `/users/:id` | Admin/Officer | Scope checked; passwords/secrets never selected. |
| PATCH | `/users/:id/status` | Admin | `{isActive:boolean}`; disables active sessions; protects last active Admin. |
| PATCH | `/users/:id/password` | Admin | `{newPassword}`; 12–128 chars; revokes sessions. |
| PATCH | `/users/:id` | Admin | Allowlisted name/email/role/scheme/jurisdiction edits; access changes revoke sessions and write audit. |
| PATCH | `/users/me/profile` | Authenticated | `{name}` only; callers cannot change role, email, scheme or jurisdiction. |
| GET | `/users/me/summary` | Authenticated | Scoped task counts by status. |
| GET | `/schemes` | Authenticated | Admin catalogue or only assigned active schemes. |
| GET | `/schemes/admin` | Admin | Full catalogue including inactive records. |
| PATCH | `/schemes/:id` | Admin | Update display name/description or active state; code is immutable. Deactivation is rejected while an active workflow, open task, or unresolved issue exists. Updates are audited. |

## Permissions administration

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/permissions` | Admin | Returns the saved role/resource/action matrix, or the default matrix if no override has been saved. |
| PUT | `/permissions` | Admin | `{permissions}` updates booleans for the fixed role/resource/action vocabulary. Validation rejects unknown keys/types; Admin access to this control is retained. Update is audited. |

The matrix is checked server-side on authenticated API requests. Explicit route-role gates and record-level scheme, jurisdiction, and assignment checks remain in effect; the matrix cannot bypass those checks. On endpoints without an explicit route-role list, this matrix is the role-level policy. The current implementation stores a single shared matrix document; verify DB behavior before relying on it.

## Workflows and tasks

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/workflows` | Authenticated, scheme-scoped | Add `history=true` for versions. |
| GET | `/workflows/:schemeCode` | Authenticated, scheme-scoped | Add `history=true` for all versions. |
| POST | `/workflows` | Admin | Create validated workflow definition. `{scheme,name,stages,transitions,issueTransitions,evidenceRequirements,escalationRules,activate?,changeSummary?}`. |
| POST | `/workflows/:id/versions` | Admin | Creates next immutable version from definition fields; `activate` defaults true. |
| PATCH | `/workflows/:id/activate` | Admin | Activates historical version for new records; old tasks/issues remain pinned. |
| PATCH | `/workflows/:id/deactivate` | Admin | Disables definition for new assignments. |
| GET | `/tasks` | Authenticated, scoped | Filters `scheme,status,priority,q,assignedTo`; `page,limit,sortBy,sortOrder`. |
| POST | `/tasks` | Officer/Admin | Creates and assigns; server checks jurisdiction, scheme assignment and active workflow. |
| GET | `/tasks/:id` | Authenticated, scoped | Detail includes task/evidence/workflow/comments. |
| PATCH | `/tasks/:id/status` | Assigned Supervisor/Worker or permitted Officer/Admin | Compatibility endpoint only supports `assigned → in_progress` through configured workflow transition. |
| POST | `/tasks/:id/comments` | Authenticated, scoped | Append-only comment body, max 2,000 chars. |
| GET | `/tasks/meta/options` | Officer/Admin | Active schemes and eligible assigned supervisors/workers. |

## Evidence, issues, corrective action

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/evidence` | Assigned Supervisor/Worker | multipart fields `taskId,photo,lat,lng,capturedAt,remarks,geoSource`; JPG/PNG, max 5 MiB; scheme rules apply. |
| GET | `/evidence/task/:taskId` | Task scope | Lists original/corrective evidence metadata. |
| GET | `/evidence/requirements/:scheme` | Authenticated + scheme scope | Current active workflow requirements. |
| GET | `/evidence/file/:id` | Task scope | Authenticated binary retrieval; private/no-store. |
| GET | `/issues` | Authenticated, scoped | `status,severity,type,page,limit`. |
| POST | `/issues` | Authenticated, own task scope | Registers issue/grievance and a reference number; workflow must permit initial transition. |
| GET | `/issues/:id` | Task scope | Issue plus corrective-action records. |
| GET | `/issues/meta/summary` | Authenticated, scoped | Counts only within task scope. |
| POST | `/issues/evidence/:evidenceId/flag` | Officer/Admin within task scope | `{reason}`; flags submitted evidence as discrepant, appends review history, audits and notifies the submitter. Duplicate active flags are rejected. |
| POST | `/issues/evidence/:evidenceId/decision` | Officer/Admin within task scope | `{decision:validated|rejected,reason?,severity?}`. Rejection requires reason and creates an issue; validation requires an allowed workflow transition. Decision is appended to review history and resolves an active discrepancy flag. |
| POST | `/issues/:id/escalate` | Officer/Admin within task scope | `{note}`; transition and route derived from pinned workflow configuration. |
| POST | `/issues/:id/corrective-actions` | Officer/Admin within task scope | `{assignedTo?,description,deadline?}`. |
| POST | `/issues/corrective-actions/:actionId/evidence` | Assigned user/Admin | multipart `photo,lat,lng,capturedAt,geoSource`; manual coordinates are expressly not GPS verified. |
| POST | `/issues/corrective-actions/:actionId/submit` | Assigned user/Admin | Requires attached evidence; `{progressNote}`. |
| POST | `/issues/corrective-actions/:actionId/verify` | Officer/Admin in scope | `{decision:verified|rework,note?}`; closure only on `verified`; rework requires note. |

## Notifications, dashboards and reports

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/notifications` | Authenticated, own | `unread=true,page,limit`; includes unread count. |
| PATCH | `/notifications/:id/read` | Owner only | Marks one read. |
| PATCH | `/notifications/read-all` | Owner only | Marks own unread notifications read. |
| GET | `/dashboard/summary` | Authenticated, scoped | Database aggregates for current role/scope. |
| GET | `/reports/:type.csv` | Authenticated, scoped (audit Admin only) | `type=tasks|issues|audit`, optional `from,to,scheme,district,block,gramPanchayat,status`. |
| GET | `/reports/:type.pdf` | Authenticated, scoped (audit Admin only) | Same filters. PDF is a simple text/table report, not an official government form. |

## Audit and health

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/audit` | Admin | Filters `entityType,entityId,action,from,to,page,limit`. |
| GET | `/audit/chain` | Admin | Verifies sequence, link, and payload hash; `fromSequence,limit`. |
| GET | `/audit/:sequence` | Admin | Entry detail plus integrity result. |
| GET | `/health` | Public | API process/routed path list; does not guarantee DB health. |

**Operational note:** endpoints with persistent side effects must be tested against an isolated MongoDB `_test` database and a replica set before production. Login throttling uses MongoDB-backed buckets; audit append serialization is process-local and is not a distributed sequencing mechanism. Do not treat the audit hash chain as tamper-proof.

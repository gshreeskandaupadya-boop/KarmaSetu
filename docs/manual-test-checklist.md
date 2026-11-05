# KarmaSetu — Manual test checklist (Phase I demo)

Run after `npm install`, `npm run seed`, `npm run dev`. Use a fresh browser profile (or clear the two
`karmasetu_*` localStorage keys) between role switches.

## 0. Start-up

- [ ] `npm run seed` prints a summary (3 schemes, 3 workflows, 6 users, 9 tasks, 2 evidence, 4 issues, 7 audit entries) and the demo credentials.
- [ ] `npm run dev` starts both processes; client on <http://localhost:5173>.
- [ ] `GET http://localhost:5000/api/health` returns `{ success: true }` and lists the auto-mounted routes.
- [ ] Visiting the client while logged out redirects to `/login`.

## 1. Authentication & role routing

- [ ] Wrong password shows "Invalid email or password" and does not reveal whether the email exists.
- [ ] Login as **Admin** → lands on `/admin/tasks`; menu shows *All Tasks, Workflow Config, Dashboard, Audit Trail* only.
- [ ] Login as **Officer (Ramanagara)** → lands on `/officer`; menu shows *My Jurisdiction, Dashboard, Audit Trail, Issue Lifecycle (Phase II)*.
- [ ] Login as **Supervisor (Ramanagara)** → lands on `/supervisor`; menu shows *My Tasks, Dashboard, Audit Trail, Issue Lifecycle (Phase II)*.
- [ ] Directly open `/admin/workflows` as a Supervisor → "Restricted section" panel (no redirect loop).
- [ ] Refresh the page while logged in → session survives (token revalidated via `/api/auth/me`).
- [ ] Log out → `/login`, and a protected URL now redirects to `/login`.

## 2. Scoping (each role sees only permitted data)

- [ ] Admin `/admin/tasks` shows all 9 seeded tasks across three schemes.
- [ ] Officer Ramanagara sees only SBMG + VBGRAMG tasks in Ramanagara/Mandya scope; no JJM rows.
- [ ] Officer Mysuru sees no Ramanagara or Belagavi tasks.
- [ ] Supervisor Ramanagara sees exactly the 4 tasks assigned to them, nothing else.
- [ ] Supervisor Belagavi sees only Belagavi tasks.
- [ ] Officer tries `/officer/tasks/<task-id-of-another-jurisdiction>` directly → 403 message, no data leak.
- [ ] `GET /api/users?role=supervisor` as Officer returns only supervisors in their jurisdiction; response has no `passwordHash` or `email`.

## 3. Workflow configuration (Admin)

- [ ] `/admin/workflows` lists three definitions: VBGRAMG (5 stages), JJM (4 stages), SBMG (3 stages).
- [ ] Each card shows permitted roles per stage, SLA hours, evidence rules (photo/geo-tag/timestamp/remarks) and escalation rules.
- [ ] VBGRAMG shows geo-tag required; JJM and SBMG show geo-tag optional — proving configuration is data-driven.
- [ ] Scheme filter chips (`All / VBGRAMG / JJM / SBMG`) narrow the list.
- [ ] No edit controls are present (read-only in Phase I), and the page is labelled accordingly.

## 4. Assignment → evidence → review (the core demo)

- [ ] As Officer Ramanagara: **Create task**.
  - [ ] Submitting an empty form highlights title, scheme, worksite name, lat/lng and assignee errors.
  - [ ] Latitude `200` is rejected client-side with a clear message.
  - [ ] Choose **SBMG**, add worksite + coordinates, pick a supervisor, add optional NMMS/e-Shram refs, create.
  - [ ] On success the toast confirms the stage and the detail page shows `currentStage = Assignment` (SBMG stage 1).
- [ ] Task detail shows scheme, worksite, coordinates, assignee, deadline, the scheme's stage stepper, and the simulated reference card.
- [ ] Log in as the assigned **Supervisor**:
  - [ ] The new task appears at the top of *My Tasks* with an **Assigned** badge.
  - [ ] **Start work** moves it to **In progress** and a second click is not possible.
  - [ ] **Submit evidence** opens the upload form.
  - [ ] Upload a non-image (e.g. `.pdf`) → rejected with "Only JPG or PNG".
  - [ ] Upload an image over 5 MB → rejected with the size message.
  - [ ] Select a JPG under 5 MB → preview appears.
  - [ ] Clear the coordinates and submit → validation error (SBMG requires photo + remarks; geo is optional — verify the error matches the scheme rules).
  - [ ] Clear remarks and submit → remarks-required error (SBMG config).
  - [ ] Fill remarks, capture (or type) coordinates, submit → success toast; task becomes **Evidence submitted**; the form is now closed.
  - [ ] Try `PATCH /api/tasks/<id>/status` again → 409/422 (immutable evidence / already submitted).
- [ ] Log back in as the **Officer**:
  - [ ] The task shows **Evidence submitted**; the evidence card displays the photo from `/uploads`, coordinates, captured time, server recorded time and remarks.
  - [ ] Open the photo in a new tab → served by the API static handler.
  - [ ] Officer cannot see the "Submit evidence" button (read-only view).
- [ ] Admin sees the same task in `/admin/tasks` and can open its detail read-only.

## 5. Phase II static screens (Officer or Supervisor)

- [ ] Menu entry **Issue Lifecycle (Phase II)** opens `/issues/validation`.
- [ ] Every screen shows the "Coming in Phase II" banner.
- [ ] The lifecycle stepper renders all 8 steps with the current step highlighted.
- [ ] Validation: selecting a queue item updates the evidence snapshot; **Validate** / **Flag issue** only display a "not wired yet" note and change no data.
- [ ] Escalation: severity badges, routed-to role, static SLA placeholder and routing matrix render; **Escalate** only shows "Phase II".
- [ ] Corrective action: action text, supporting evidence label, status and **Submit for verification** (inert) render.
- [ ] Verification: **Verify correction** then **Close issue** flips local preview badges only; a "no audit entry written" note appears.
- [ ] Reloading any screen resets the local preview state (proving nothing was persisted).
- [ ] If the DB is seeded, the screen notes `seeded /api/issues`; stop the API and reload → falls back to bundled sample data without breaking the layout.

## 6. Audit trail

- [ ] `/audit` shows 7 entries with actor, action, entity, timestamp, prev hash and hash.
- [ ] The chain strip shows blocks linked left to right; entry 1 has an empty `prevHash`.
- [ ] The preview link check reads **Linked**.
- [ ] **Verify chain** only shows a Phase II note (no verification runs).
- [ ] Filtering by `task` or `evidence` narrows the table.
- [ ] `AuditLog` cannot be edited through the API (no write route exists).

## 7. Dashboard

- [ ] `/dashboard` shows the "Coming in Phase II" badge and the dummy-data notice.
- [ ] Five metric tiles, per-scheme counts table with totals, and the funnel render responsively.
- [ ] Quick links navigate to tasks, workflows, audit and the issue lifecycle preview.

## 8. Cross-cutting / hygiene

- [ ] Mobile width (375 px): navbar collapses to the ☰ menu, tables scroll horizontally, forms stack.
- [ ] Every failed API call surfaces a readable toast, never a raw stack trace.
- [ ] 401 responses clear localStorage and redirect to `/login`.
- [ ] Repository contains **no** `member-a/ … member-d/` folder and no `MERGE_GUIDE.md`.
- [ ] `.env` is not committed; `.env.example` is.
- [ ] `server/uploads/` keeps `.gitkeep` but ignores uploaded binaries.

## 9. Sign-off

| Check | Tester | Date | Result |
|-------|--------|------|--------|
| Sections 0–4 | | | |
| Sections 5–7 | | | |
| Section 8 | | | |

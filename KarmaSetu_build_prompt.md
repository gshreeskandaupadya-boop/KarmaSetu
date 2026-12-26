# Task: build the complete KarmaSetu app (frontend, fully working on localhost without a backend)

## Goal
Build KarmaSetu, a workflow and accountability web app for rural development works, as ONE integrated app from login to task closure and reports. The real backend and API will be written by me later. Until then every screen and action must work on localhost using a built-in mock API, with no errors and no dead buttons.

## Before coding
- If this repository already has code, inspect it first and report what you will reuse. Do not delete or rewrite existing backend code.
- Look at every image in `design-reference/` and match layout, spacing, colors and wording. `01`–`16` are screens (`08`, `09` are the worker phone screens); `phone-*` are the phone layouts of the others.
- The images are references built with sample data. Where an image and this text differ, this text wins.
- Then give me a short plan and start. Do not stop for approval between phases.

## Stack
React 18, Vite, Tailwind CSS, JavaScript, React Router, Axios, IndexedDB (`idb`). No paid services, no external API keys, no CDN at runtime (bundle fonts and icons). `npm install && npm run dev` must be enough.

## Mock-first architecture (most important)
- UI components never call Axios, IndexedDB or mock data directly. They call `src/services/` (authService, userService, workflowService, taskService, evidenceService, issueService, reportService, notificationService, auditService).
- Each service has two adapters with identical inputs, outputs and errors: `mock` (default) and `http`.
- `.env`: `VITE_API_MODE=mock`, `VITE_API_URL=http://localhost:5000/api`. Switching to `http` must need no UI changes.
- The mock persists in IndexedDB (including photos), survives refresh, adds 200–400 ms delay, and enforces role permissions and workflow transitions like a server would.
- Write `API_CONTRACT.md`: every endpoint with method, path, role, request, response, error codes and the data models. The `http` adapter follows it exactly.
- In the `http` adapter use JWT bearer auth and handle 401, 403, 409, 422 and 500.

## Design system
- Primary #0F5E59, sidebar #0B3F3C, text #16212B, muted #5F6B76, canvas #F5F7F8, border #E1E6EA
- Success #1F7A4D, warning #9A5B00, danger #B3261E, info #1F5FA8
- Font Inter (Noto Sans Devanagari for Hindi). Card radius 12 px, control radius 8 px.
- Status is always text plus color.
- Desktop: 232 px sidebar, 64 px top bar. Under 768 px: role-based bottom tabs, tables become cards, dialogs become bottom sheets, touch targets at least 48 px.
- Shared components: StatusChip, SlaChip, StageStepper, EvidenceCard, Timeline, ConfirmDialog, Toast, Skeleton, EmptyState, ErrorState.

## Roles and demo accounts (password `Demo@12345`)
`admin.demo`, `officer.demo`, `supervisor.demo`, `worker.demo`. In mock mode only, show one-click "Sign in as" buttons under the login form. Each role sees only its own menu; a forbidden URL shows a 403 page.

## Screens (all required)
1. Login: ID, password, show toggle, EN/HI switch, online chip, generic error, attempts left, timed lock. No self sign-up.
2. Set new password: forced on first sign-in, strength bar and rules.
3. Admin overview: counters, tasks by scheme, recent activity, audit chain check.
4. Users and roles: list, search, add, edit, unlock, deactivate (with confirm). No hard delete.
5. Workflow builder: stages, role, SLA, required evidence, approve/reject paths, escalation target, validate, publish as new version. Running tasks keep their version.
6. Officer dashboard: counters that filter a task table sorted by urgency.
7. Create task: title, scheme/workflow, description, worker (with load), supervisor, priority, due date, coordinates, read-only evidence rules; save draft or assign.
8. Worker: my tasks with filters; task detail; report a problem; add evidence (camera or gallery, JPG/PNG, size limit, location labelled "Device-reported", remark).
9. Worker offline: save to queue, sync queue with Queued/Uploading/Failed/Synced and Retry, auto-sync on reconnect, no duplicates; correction request view.
10. Supervisor review: queue, photos with zoom, remark, checklist; Approve enabled only when all ticked.
11. Reject and raise issue: reason (required), category, severity, assignee, time limit.
12. Issue detail: SLA state, corrective action, reassign, comment, history. Also register and view grievances with reference numbers.
13. Verify correction: before/after, checklist, verify or reject again. The submitter can never verify their own work.
14. Close task: officer confirms; dialog lists every closing condition; blocked with reasons if any is unmet.
15. Closure record: read-only summary and audit timeline with actor, time and hash; CSV and PDF export.
16. Reports and notifications: filters, summary cards, village table, CSV/PDF export, notification bell with unread count.

## Workflow rules
`Draft → Assigned → In progress → Submitted → Review → Verification → Closed`
- Review approve → Verification.
- Review reject → issue created → Correction → worker resubmits → Verification. Reject again → Correction.
- Verification passed → officer closes (screen 14).
- Missed SLA → automatic escalation record and notification.
- Every transition writes a notification and an audit entry. Audit entries form a SHA-256 hash chain; call it "tamper-evident", never "tamper-proof".

## Demo controls (mock mode only, floating panel)
- Go offline / online
- Advance time by 24 h (to show SLA breach and escalation)
- Force next upload to fail (to show Retry)
- Reset demo data

## Seed data
3 schemes (VB-G RAM G primary; JJM and SBM-G marked "simulated"), 3 villages, at least 12 tasks spread over every stage, task KS-1042 (road repair, 200 m) ready for the full demo, placeholder photos stored locally. Label the app "College project demo · sample data · not a government portal". No government emblems or logos.

## States and accessibility
Loading, empty, error with retry (keep typed input), success toast, 403, 404. Contrast at least 4.5:1, keyboard focus, labelled inputs.

## Build order (finish and check each before the next)
1. Setup, design system, layouts, routing
2. Services, mock adapter, seed data, auth and roles
3. Admin screens
4. Officer screens
5. Worker screens and offline queue
6. Supervisor, issues, SLA, corrective action
7. Closure, audit, reports, notifications
8. Full integration pass, phone pass, README, API_CONTRACT.md

## Definition of done (test it, do not assume)
- Fresh clone: `npm install`, `npm run dev` and `npm run build` succeed with no console errors.
- With no backend running and the network off after first load, mock mode works with no failed requests.
- A Playwright test passes this full path: admin creates a user and publishes a workflow → officer creates a task → worker submits evidence offline and syncs → supervisor rejects → time advances and escalates → worker corrects → supervisor verifies → officer closes → closure record and report show it.
- Every screen works at 390 px and 1280 px with no horizontal scroll.
- No button, link or menu item is a placeholder.

## Final report
List what works, how to run it, the demo script, what is mocked, what I must implement in the real backend, and anything not finished. Do not claim anything you did not test.

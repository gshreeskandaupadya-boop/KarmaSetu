# KarmaSetu user manual (development increment)

## Sign in and account security

1. Open the configured client URL and sign in with your assigned email/password.
2. Your permissions come from the active server account; changing browser state or URL does not grant access.
3. Use **Log out** on shared devices. The app revokes the server session and removes local cached evidence/task data.
4. Use **My profile** to update your display name and **Account security** to change your password. Login email, role, scheme and jurisdiction changes are restricted to administrators; access changes revoke active sessions.

## Officer

- Dashboard shows database aggregates constrained by your scheme and jurisdiction mapping.
- Use **My Jurisdiction** to filter tasks; create a task by selecting a scheme, worksite, deadline, priority and eligible assignee.
- Review evidence from task details. Validate valid evidence; reject with a reason to create an issue. The current issue console supports escalation, corrective action assignment, and verification.
- Reports only include records permitted by server scope. Audit trail is administrator-only.

## Supervisor / Worker

- Open **My Tasks** (Supervisor) or **My Work** (Worker). Only tasks assigned to your account are listed.
- Start a task before evidence submission. Capture device geolocation when available, or enter coordinates manually; manual coordinates are labeled and are not presented as GPS verified.
- Submit a JPG/PNG photo no larger than 5 MiB plus required fields displayed for the task's pinned scheme workflow.
- If offline, task detail must have been cached while online. Evidence stays on the device in an IndexedDB queue and the UI says it is not server-accepted. Reconnect to sync; the app checks for an already accepted submission before retrying.
- For corrective action assigned to you, add a photo and manually enter coordinates, then submit progress. The current UI's corrective capture requires manual coordinate disclosure.

## Administrator

- **Users & Access** creates and edits accounts, maps roles/schemes/jurisdiction, enables/disables accounts and resets passwords. Administrator accounts have system-wide scope and do not need scheme assignments; scoped roles require at least one scheme and a district. The account list is paginated. Access changes revoke active sessions. Do not send initial/reset passwords over insecure channels.
- **Workflow Config** versions and activates configured workflow JSON. Existing work stays on its pinned definition. Invalid definitions are rejected by the server.
- **Audit Trail** runs server-side sequence/link/hash checks. A valid hash chain is evidence of integrity only if the trusted chain head is protected independently.
- **Reports** exports scoped task/issue data, SLA performance, and escalation history in CSV or PDF. SLA exports use due-date filters; escalation exports use escalation timestamps. Audit export is Admin only. Every non-audit export remains bounded to the caller's server-authorized task scope.

## Issue and grievance lifecycle

1. Register an issue against an authorized task with category, severity and description.
2. Search the scoped issue register and navigate its pages; results remain restricted to tasks visible to your role.
3. Officers/Admins may route an issue to an active reviewer who shares the task scheme and jurisdiction; reassignment is written to issue history and audit and notifies the involved users.
4. Escalate with a reason when permitted by that task's pinned workflow.
5. Assign corrective action to an in-scope user.
6. Assigned person uploads corrective evidence and submits progress.
7. Officer/Admin verifies. Only successful verification closes the issue; request rework to return it to corrective action.
8. Use the issue's history and audit entry to review decisions.

Email notifications and live integration with NMMS/e-Shram/scheme MIS are not available. References are informational/simulated only.

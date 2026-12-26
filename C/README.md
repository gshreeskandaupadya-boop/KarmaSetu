# Member C — Issues and closure (evidence validation, issues, grievances, SLA, corrective action, closure)

This folder is Member C's part of the KarmaSetu code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/member-c/` — Express routes, controllers, models and services for this member (kept inside `server/` so the server's dependencies, Dockerfile and CI build keep working).

## Files in this folder

### frontend/
- `C/frontend/pages/ClosureRecordPage.jsx`
- `C/frontend/pages/IssuePages.jsx`
- `C/frontend/pages/ReviewPage.jsx`
- `C/frontend/services/issueService.js`
- `C/frontend/services/mock/issueMock.js`
- `C/frontend/services/shared/evidenceRules.js`
- `C/frontend/services/shared/perceptualHash.js`

### client/
- `C/client/modules/issues/pages/IssueCenter.jsx`
- `C/client/modules/issues/routes.jsx`

### server/member-c/
- `server/member-c/controllers/correctiveEvidence.controller.js`
- `server/member-c/controllers/issue.controller.js`
- `server/member-c/models/CorrectiveAction.js`
- `server/member-c/models/Issue.js`
- `server/member-c/models/SlaMonitorLease.js`
- `server/member-c/routes/issue.routes.js`
- `server/member-c/services/slaMonitor.js`
- `server/member-c/utils/perceptualHash.js`

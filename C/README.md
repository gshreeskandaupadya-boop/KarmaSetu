# Member C — Issues, grievances, escalation, correction, closure

This folder holds Member C's code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/` — Express routes, controllers, models and services for this member. The API entry is `server/server.js`; routes here are mounted automatically by `server/app.js`.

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

### server/
- `C/server/controllers/correctiveEvidence.controller.js`
- `C/server/controllers/issue.controller.js`
- `C/server/models/CorrectiveAction.js`
- `C/server/models/Issue.js`
- `C/server/models/SlaMonitorLease.js`
- `C/server/package.json`
- `C/server/routes/issue.routes.js`
- `C/server/services/slaMonitor.js`
- `C/server/utils/perceptualHash.js`

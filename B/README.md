# Member B — Tasks, worker screens, evidence, offline, supervisor dashboard

This folder holds Member B's code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/` — Express routes, controllers, models and services for this member. The API entry is `server/server.js`; routes here are mounted automatically by `server/app.js`.

## Files in this folder

### frontend/
- `B/frontend/components/WorkerModals.jsx`
- `B/frontend/layouts/WorkerShell.jsx`
- `B/frontend/pages/OfficerPages.jsx`
- `B/frontend/pages/SupervisorQueuePage.jsx`
- `B/frontend/pages/WorkerPages.jsx`
- `B/frontend/services/evidenceService.js`
- `B/frontend/services/mock/evidenceMock.js`
- `B/frontend/services/mock/submissionEngine.js`
- `B/frontend/services/mock/taskMock.js`
- `B/frontend/services/taskService.js`

### client/
- `B/client/modules/tasks/components/EvidenceViewer.jsx`
- `B/client/modules/tasks/components/LifecycleStepper.jsx`
- `B/client/modules/tasks/components/OfflineSyncManager.jsx`
- `B/client/modules/tasks/components/TaskFilters.jsx`
- `B/client/modules/tasks/components/TaskPagination.jsx`
- `B/client/modules/tasks/components/TaskTable.jsx`
- `B/client/modules/tasks/components/useSchemes.js`
- `B/client/modules/tasks/components/useTasks.js`
- `B/client/modules/tasks/offlineEvidenceStore.js`
- `B/client/modules/tasks/offlineEvidenceSync.js`
- `B/client/modules/tasks/pages/AdminAllTasks.jsx`
- `B/client/modules/tasks/pages/CreateTask.jsx`
- `B/client/modules/tasks/pages/EvidenceUpload.jsx`
- `B/client/modules/tasks/pages/OfficerDashboard.jsx`
- `B/client/modules/tasks/pages/SupervisorDashboard.jsx`
- `B/client/modules/tasks/pages/TaskDetail.jsx`
- `B/client/modules/tasks/pages/WorkerPortal.jsx`
- `B/client/modules/tasks/routes.jsx`
- `B/client/modules/tasks/utils/format.js`

### server/
- `B/server/controllers/evidence.controller.js`
- `B/server/controllers/task.controller.js`
- `B/server/middleware/upload.js`
- `B/server/models/Evidence.js`
- `B/server/models/Task.js`
- `B/server/models/TaskComment.js`
- `B/server/package.json`
- `B/server/routes/evidence.routes.js`
- `B/server/routes/task.routes.js`

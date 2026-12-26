# Member B — Tasks and field work (assignment, worker portal, evidence upload, offline queue, supervisor queue)

This folder is Member B's part of the KarmaSetu code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/member-b/` — Express routes, controllers, models and services for this member (kept inside `server/` so the server's dependencies, Dockerfile and CI build keep working).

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

### server/member-b/
- `server/member-b/controllers/evidence.controller.js`
- `server/member-b/controllers/task.controller.js`
- `server/member-b/middleware/upload.js`
- `server/member-b/models/Evidence.js`
- `server/member-b/models/Task.js`
- `server/member-b/models/TaskComment.js`
- `server/member-b/routes/evidence.routes.js`
- `server/member-b/routes/task.routes.js`

# Member D — Audit, reports and release (audit chain, dashboards, reports, notifications, seed, tests, docs, deployment)

This folder is Member D's part of the KarmaSetu code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/member-d/` — Express routes, controllers, models and services for this member (kept inside `server/` so the server's dependencies, Dockerfile and CI build keep working).

## Files in this folder

### frontend/
- `D/frontend/components/DemoPanel.jsx`
- `D/frontend/pages/AuditPage.jsx`
- `D/frontend/pages/NotificationsPage.jsx`
- `D/frontend/pages/ReportsPage.jsx`
- `D/frontend/services/auditService.js`
- `D/frontend/services/mock/analyticsMock.js`
- `D/frontend/services/mock/demoMock.js`
- `D/frontend/services/mock/seed.js`
- `D/frontend/services/notificationService.js`
- `D/frontend/services/reportService.js`
- `D/frontend/services/shared/exportBuilders.js`
- `D/frontend/services/shared/notificationLink.js`

### client/
- `D/client/modules/audit/pages/AuditChain.jsx`
- `D/client/modules/audit/pages/Dashboard.jsx`
- `D/client/modules/audit/routes.jsx`
- `D/client/modules/notifications/pages/NotificationCenter.jsx`
- `D/client/modules/notifications/routes.jsx`
- `D/client/modules/reports/pages/Reports.jsx`
- `D/client/modules/reports/routes.jsx`

### server/member-d/
- `server/member-d/controllers/audit.controller.js`
- `server/member-d/controllers/dashboard.controller.js`
- `server/member-d/controllers/notification.controller.js`
- `server/member-d/controllers/public.controller.js`
- `server/member-d/controllers/report.controller.js`
- `server/member-d/models/AuditAnchor.js`
- `server/member-d/models/AuditLog.js`
- `server/member-d/models/Notification.js`
- `server/member-d/routes/audit.routes.js`
- `server/member-d/routes/dashboard.routes.js`
- `server/member-d/routes/notification.routes.js`
- `server/member-d/routes/public.routes.js`
- `server/member-d/routes/report.routes.js`
- `server/member-d/services/auditChain.js`
- `server/member-d/services/notificationService.js`
- `server/member-d/services/reportService.js`
- `server/member-d/test/integration/auth-scope-issue.test.js`
- `server/member-d/test/integration/demo-seed.test.js`
- `server/member-d/test/unit/account.test.js`
- `server/member-d/test/unit/foundation.test.js`
- `server/member-d/test/unit/public-and-duplicates.test.js`
- `server/member-d/test/unit/report-and-upload.test.js`
- `server/member-d/test/unit/route-permission-matrix.test.js`
- `server/member-d/test/unit/session-cookie-csrf.test.js`
- `server/member-d/utils/audit.js`

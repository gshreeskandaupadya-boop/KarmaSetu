# Member D — Audit, reports, notifications, tests, documentation, deployment

This folder holds Member D's code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/` — Express routes, controllers, models and services for this member. The API entry is `server/server.js`; routes here are mounted automatically by `server/app.js`.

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

### server/
- `D/server/controllers/audit.controller.js`
- `D/server/controllers/dashboard.controller.js`
- `D/server/controllers/notification.controller.js`
- `D/server/controllers/public.controller.js`
- `D/server/controllers/report.controller.js`
- `D/server/models/AuditAnchor.js`
- `D/server/models/AuditLog.js`
- `D/server/models/Notification.js`
- `D/server/package.json`
- `D/server/routes/audit.routes.js`
- `D/server/routes/dashboard.routes.js`
- `D/server/routes/notification.routes.js`
- `D/server/routes/public.routes.js`
- `D/server/routes/report.routes.js`
- `D/server/scripts/backfill-public-tokens.js`
- `D/server/seed/seed.js`
- `D/server/seed/seedPolicy.js`
- `D/server/seed/workflows.data.js`
- `D/server/services/auditChain.js`
- `D/server/services/notificationService.js`
- `D/server/services/reportService.js`
- `D/server/test/integration/auth-scope-issue.test.js`
- `D/server/test/integration/demo-seed.test.js`
- `D/server/test/unit/account.test.js`
- `D/server/test/unit/foundation.test.js`
- `D/server/test/unit/public-and-duplicates.test.js`
- `D/server/test/unit/report-and-upload.test.js`
- `D/server/test/unit/route-permission-matrix.test.js`
- `D/server/test/unit/session-cookie-csrf.test.js`
- `D/server/utils/audit.js`

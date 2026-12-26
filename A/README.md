# Member A — Core (login, roles, database, workflow, admin, shared UI)

This folder holds Member A's code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/` — Express routes, controllers, models and services for this member. The API entry is `server/server.js`; routes here are mounted automatically by `server/app.js`.

## Files in this folder

### frontend/
- `A/frontend/App.jsx`
- `A/frontend/components/PublicQrCard.jsx`
- `A/frontend/components/ui.jsx`
- `A/frontend/config.js`
- `A/frontend/contexts/AuthContext.jsx`
- `A/frontend/contexts/DataContext.jsx`
- `A/frontend/contexts/LangContext.jsx`
- `A/frontend/contexts/ToastContext.jsx`
- `A/frontend/i18n.js`
- `A/frontend/layouts/AppShell.jsx`
- `A/frontend/pages/AccountPage.jsx`
- `A/frontend/pages/AdminPages.jsx`
- `A/frontend/pages/AuthPages.jsx`
- `A/frontend/pages/NotFoundPage.jsx`
- `A/frontend/pages/PublicPages.jsx`
- `A/frontend/services/accountService.js`
- `A/frontend/services/authService.js`
- `A/frontend/services/errors.js`
- `A/frontend/services/http/adapters.js`
- `A/frontend/services/httpClient.js`
- `A/frontend/services/mock/authUsersMock.js`
- `A/frontend/services/mock/boot.js`
- `A/frontend/services/mock/db.js`
- `A/frontend/services/mock/engine.js`
- `A/frontend/services/mock/photoCrypto.js`
- `A/frontend/services/mock/placeholders.js`
- `A/frontend/services/mock/session.js`
- `A/frontend/services/mock/sha256.js`
- `A/frontend/services/mock/workflowMock.js`
- `A/frontend/services/publicService.js`
- `A/frontend/services/shared/accountRules.js`
- `A/frontend/services/shared/constants.js`
- `A/frontend/services/shared/format.js`
- `A/frontend/services/userService.js`
- `A/frontend/services/workflowService.js`

### client/
- `A/client/api/axios.js`
- `A/client/components/Loader.jsx`
- `A/client/components/Navbar.jsx`
- `A/client/components/ProtectedRoute.jsx`
- `A/client/components/StatusBadge.jsx`
- `A/client/components/Toast.jsx`
- `A/client/context/AuthContext.jsx`
- `A/client/modules/admin/pages/PermissionMatrixAdmin.jsx`
- `A/client/modules/admin/pages/SchemeAdmin.jsx`
- `A/client/modules/admin/pages/UserAdmin.jsx`
- `A/client/modules/admin/pages/WorkflowAdmin.jsx`
- `A/client/modules/admin/routes.jsx`
- `A/client/modules/auth/pages/Login.jsx`
- `A/client/modules/auth/pages/PasswordSettings.jsx`
- `A/client/modules/auth/pages/ProfileSettings.jsx`
- `A/client/modules/auth/routes.jsx`

### server/
- `A/server/config/corsPolicy.js`
- `A/server/config/db.js`
- `A/server/config/permissionMatrix.js`
- `A/server/config/security.js`
- `A/server/config/trustProxy.js`
- `A/server/controllers/account.controller.js`
- `A/server/controllers/auth.controller.js`
- `A/server/controllers/permissionMatrix.controller.js`
- `A/server/controllers/scheme.controller.js`
- `A/server/controllers/user.controller.js`
- `A/server/controllers/workflow.controller.js`
- `A/server/middleware/auth.js`
- `A/server/middleware/csrf.js`
- `A/server/middleware/loginRateLimit.js`
- `A/server/middleware/permissionMatrix.js`
- `A/server/middleware/role.js`
- `A/server/middleware/scope.js`
- `A/server/models/LoginAttemptBucket.js`
- `A/server/models/PermissionMatrix.js`
- `A/server/models/Scheme.js`
- `A/server/models/Session.js`
- `A/server/models/User.js`
- `A/server/models/WorkflowDefinition.js`
- `A/server/package.json`
- `A/server/routes/auth.routes.js`
- `A/server/routes/me.routes.js`
- `A/server/routes/permissionMatrix.routes.js`
- `A/server/routes/scheme.routes.js`
- `A/server/routes/user.routes.js`
- `A/server/routes/workflow.routes.js`
- `A/server/scripts/create-admin.js`
- `A/server/services/workflowEngine.js`
- `A/server/utils/account.js`
- `A/server/utils/response.js`

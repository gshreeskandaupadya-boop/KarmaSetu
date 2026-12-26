# Member A — Core (auth, roles, schemas, workflow, admin, shared UI, API contract)

This folder is Member A's part of the KarmaSetu code. The full per-file owner table is in `MEMBERS.md` at the repo root.

- `frontend/` — pages, layouts, services and mock engine for the root React app (`src/main.jsx` mounts it).
- `client/` — modules auto-loaded by the client app (`client/src/App.jsx`).
- `server/member-a/` — Express routes, controllers, models and services for this member (kept inside `server/` so the server's dependencies, Dockerfile and CI build keep working).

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

### server/member-a/
- `server/member-a/config/corsPolicy.js`
- `server/member-a/config/db.js`
- `server/member-a/config/permissionMatrix.js`
- `server/member-a/config/security.js`
- `server/member-a/config/trustProxy.js`
- `server/member-a/controllers/account.controller.js`
- `server/member-a/controllers/auth.controller.js`
- `server/member-a/controllers/permissionMatrix.controller.js`
- `server/member-a/controllers/scheme.controller.js`
- `server/member-a/controllers/user.controller.js`
- `server/member-a/controllers/workflow.controller.js`
- `server/member-a/middleware/auth.js`
- `server/member-a/middleware/csrf.js`
- `server/member-a/middleware/loginRateLimit.js`
- `server/member-a/middleware/permissionMatrix.js`
- `server/member-a/middleware/role.js`
- `server/member-a/middleware/scope.js`
- `server/member-a/models/LoginAttemptBucket.js`
- `server/member-a/models/PermissionMatrix.js`
- `server/member-a/models/Scheme.js`
- `server/member-a/models/Session.js`
- `server/member-a/models/User.js`
- `server/member-a/models/WorkflowDefinition.js`
- `server/member-a/routes/auth.routes.js`
- `server/member-a/routes/me.routes.js`
- `server/member-a/routes/permissionMatrix.routes.js`
- `server/member-a/routes/scheme.routes.js`
- `server/member-a/routes/user.routes.js`
- `server/member-a/routes/workflow.routes.js`
- `server/member-a/services/workflowEngine.js`
- `server/member-a/utils/account.js`
- `server/member-a/utils/response.js`

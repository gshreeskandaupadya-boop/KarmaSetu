# Member D: Screens, reports, and documentation

## Scope and source files

Member D owns the dashboard, report export, notification center, account and
user-administration screens, shared interface components, demo seed data, and
project documentation.

The implementation files below are already present on the repository's
`main` branch. This handoff records their ownership and explains their behavior.

### Client screens and shared UI

- `client/src/modules/audit/pages/Dashboard.jsx` — renders role-scoped dashboard
  totals and scheme summaries; administrators also see active-user totals.
- `client/src/modules/reports/pages/Reports.jsx` and
  `client/src/modules/reports/routes.jsx` — report type, scheme, jurisdiction,
  date, and CSV/PDF format selection, then downloads the server-generated file.
- `client/src/modules/notifications/pages/NotificationCenter.jsx` and
  `client/src/modules/notifications/routes.jsx` — lists in-app notifications,
  opens their related task or issue, and marks one or all as read.
- `client/src/modules/auth/pages/ProfileSettings.jsx` and
  `client/src/modules/auth/pages/PasswordSettings.jsx` — account profile and
  password settings.
- `client/src/modules/admin/pages/UserAdmin.jsx` — administrator user creation,
  editing, activation/deactivation, password reset, and paginated account list.
- `client/src/components/Loader.jsx`, `Navbar.jsx`, `ProtectedRoute.jsx`,
  `StatusBadge.jsx`, and `Toast.jsx` — shared navigation, access guard,
  loading, status, and feedback UI.
- `client/src/index.css` — shared buttons, form controls, cards, and table
  styles used by the screens.

### Server, demo data, and documentation

- `server/controllers/dashboard.controller.js` and
  `server/routes/dashboard.routes.js` — dashboard API endpoint and response.
- `server/controllers/report.controller.js`,
  `server/services/reportService.js`, and
  `server/routes/report.routes.js` — scoped report queries and CSV/PDF output.
- `server/controllers/notification.controller.js`,
  `server/services/notificationService.js`, and
  `server/routes/notification.routes.js` — recipient-scoped notification
  listing and read actions; service helpers create notifications and can
  deduplicate them by business-event key.
- `server/seed/seed.js` and `server/seed/seedPolicy.js` — synthetic local demo
  records and safeguards around seeding.
- `server/config/villages.js` — configured allowed village names.
- `server/test/unit/report-and-upload.test.js` and
  `server/test/unit/report-types.test.js` — report formatting and report-type
  filter checks.
- `README.md` and `docs/user-manual.md` — setup, feature overview, and user
  workflows.

## How the features work

### Dashboard

The dashboard requests a summary from the server. The controller applies the
authenticated user's task scope before aggregating task and issue counts by
status and scheme. Administrator responses additionally include active-user
totals. The browser displays the returned values; it does not calculate access
scope itself.

### Reports and exports

The report screen collects filters and requests a CSV or PDF endpoint. The
server limits task queries to the user's authorized scope, applies optional
scheme and jurisdiction filters, and then formats the records. Supported
types include tasks, issues, SLA, escalations, grievances, closures, and an
administrator-only audit export. CSV fields are quoted and values that could
be interpreted as spreadsheet formulas are neutralized.

### Notifications and account administration

Notifications are stored in the database and can be listed, opened, and marked
read. They are in-app only; email delivery is not configured. User-administration
requests are validated and authorized by the server. Passwords are not shown
in the account list; password reset is a separate action, and credentials must
be shared through an approved secure channel.

### Demo data and villages

The seed script creates synthetic users, schemes, tasks, issues, and audit
records. It requires an explicitly configured local demo database and
`DEMO_PASSWORD`, and refuses a non-empty database rather than overwriting it.
`ALLOWED_VILLAGES` is centralized in configuration for use by village-related
API behavior.

## Suggested demo flow

1. Configure a disposable local MongoDB database ending in `_demo`, provide a
   local `DEMO_PASSWORD`, and follow the setup in [README.md](../README.md) and
   [docs/deployment.md](deployment.md). Never use production data for seeding.
2. Start the server and client, then sign in with a seeded account.
3. Open the dashboard and explain that the counts are server-generated and
   restricted to the signed-in role's scope.
4. As an administrator, open user administration and demonstrate the account
   list and an account action using disposable demo data.
5. Open notifications and mark an item read, if the seed/workflow has created
   one.
6. Open reports, choose a report type and CSV or PDF, apply an allowed filter,
   and download the output. Audit exports require an administrator.

## Likely viva questions

1. **Why calculate dashboard totals on the server?**
   The server can apply authorization scope before aggregation; browser-only
   filtering could expose totals for records the user should not see.
2. **How is report access scoped?**
   Report queries start with the authenticated user's task-scope filter.
   Requested scheme and jurisdiction filters narrow that query rather than
   granting broader access.
3. **Why are there separate SLA and escalation reports?**
   They answer different questions and filter on different event dates: SLA
   due date versus escalation time.
4. **Why neutralize values in CSV output?**
   A value beginning with a spreadsheet formula character could execute as a
   formula when opened. The exporter quotes values and prefixes risky values.
5. **Who can export the audit report?**
   Administrators only; the server enforces this restriction.
6. **Are notifications sent by email?**
   No. The current feature is in-app notification storage and read state;
   external email delivery is not configured.
7. **How can duplicate event notifications be avoided?**
   Callers can supply a deduplication key; the service upserts by recipient and
   key so retries do not create another notification for the same event.
8. **Why does the seed script reject a populated database?**
   It is intended for disposable demo data and avoids overwriting existing
   records or audit history.
9. **Can an administrator reset another user's password from the account list?**
   The administrator screen has an explicit reset action. The new password
   must be shared securely; it is not displayed as part of the user list.
10. **What does `ALLOWED_VILLAGES` do?**
    It keeps the configured village allowlist in one place so village-related
    validation does not need a separate hard-coded list in each caller.

## Remaining limitations and verification

- Email notifications and external government-system integrations are not
  configured.
- Dashboard and report results depend on the configured backend and database;
  this handoff does not claim a live deployment walkthrough.
- Report unit tests cover formatting and type filters, but passing unit tests
  alone does not verify a live database, role-by-role browser behavior, or
  deployed CSV/PDF downloads. Run the server tests and client build before a
  presentation.
- Seed only a fresh, disposable demo database. Do not commit `.env` files or
  real user data.

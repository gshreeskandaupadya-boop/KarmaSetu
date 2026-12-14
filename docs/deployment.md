# KarmaSetu local deployment and setup

## Requirements

- Node.js 20+ (tested here with Node 22.22.3) and npm.
- MongoDB Community 7+ reachable locally; for production audit/write guarantees use a replica set.
- Git; modern browser with IndexedDB, File API and optional Geolocation.

## Install and configure

```bash
git clone <repository-url>
cd Y_is_this_project
npm run install:all
cp .env.demo.example .env
# Edit .env: use unique local-only JWT_SECRET, RATE_LIMIT_HMAC_SECRET, and DEMO_PASSWORD values.
```

The demo template uses a separate `karmasetu_demo` database. Keep the database name suffix `_demo`; the seeder refuses all other database names. Set `JWT_SECRET` to a cryptographically random value of at least 32 characters, `RATE_LIMIT_HMAC_SECRET` to a different random value, and `DEMO_PASSWORD` to a unique 12–128 character local-only password. Login-failure buckets are shared through MongoDB; `/auth/login` fails closed with HTTP 503 if the throttle store is unavailable. Set `CLIENT_ORIGIN` to the exact allowed browser origin(s), comma-separated. Browser login uses a server-issued HttpOnly session cookie (`SameSite=Lax`, `Path=/api`, `Secure` in production); state-changing cookie-authenticated requests require an allowed `Origin`. Keep the browser and API same-site (preferably same-origin behind the reverse proxy); a truly cross-site SPA/API deployment is not supported by this cookie policy without an explicit SameSite/CSRF design change. Never commit `.env` or uploaded files. `.env.demo.example` is a template, not a credential store.

```bash
# Seeder requires *_demo DB, DEMO_PASSWORD, and an empty database. It refuses non-empty DBs.
npm run seed

# Run client and API
npm run dev
```

- Client: `http://localhost:5173`
- API: `http://localhost:5000/api`
- Health (process/router only): `http://localhost:5000/api/health`
- Uploads are private and returned through authenticated `/api/evidence/file/:id`.

The seed creates Admin, Officer, Supervisor, and Worker accounts using the local `DEMO_PASSWORD`; it prints the account emails but not the password value. Seeded evidence rows are metadata-only and contain no uploaded photo bytes. The synthetic issue/corrective-action fixtures are test/demo data, not authoritative government records.

## Quality gates

```bash
npm --prefix server run check
npm --prefix server test
npm --prefix client run build
```

The repository has Node built-in unit/integration tests and a GitHub Actions quality-gate workflow. Current Stage 1 MongoDB-backed integration changes require an isolated `KARMASETU_TEST_MONGO_URI` ending in `_test`; local runs without it skip those DB-dependent cases. The Playwright E2E requires an isolated MongoDB service and installed Chromium. Report 21 records actual current-branch results; do not treat skipped local tests as passed. Mongoose 9 requires Node.js 20.19+ (tested here with Node 22). The seed operation, API lifecycle, file retrieval and scheduled SLA monitor require live MongoDB.

## Production checklist (not automated yet)

1. Build client: `npm --prefix client run build`; serve static assets from TLS-enabled web server.
2. Run API behind a trusted HTTPS reverse proxy; set strict `CLIENT_ORIGIN`, `MONGO_URI`, independent random JWT and `RATE_LIMIT_HMAC_SECRET` values, timeouts, DB auth/TLS, least-privilege DB user and backup policy. Configure the ingress/static host to emit CSP, HSTS and other security headers; Vite preview/build CSP does not replace production ingress policy. Set Express `trust proxy` only to the exact trusted proxy topology before relying on forwarded client IPs for login throttling.
3. Configure persistent shared evidence storage before multi-instance deployment.
4. Deploy one designated SLA monitor or implement a distributed lease/queue; current timer is process-local.
5. Configure production DB role permissions and independent audit-head anchoring.
6. Do not seed production; seed refuses non-empty DB and contains synthetic demo fixture data. Create real accounts through Admin UI/API.
7. Validate health, backup restore, security, report authorization, evidence retrieval and lifecycle with the production-like test checklist.

No deployment credentials, government APIs, email provider, or hosted storage are bundled.

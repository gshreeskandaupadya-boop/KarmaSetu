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
cp .env.example .env
```

Set `MONGO_URI` to a development database dedicated to KarmaSetu. Set `JWT_SECRET` to a cryptographically random value of at least 32 characters. Set `CLIENT_ORIGIN` to the exact allowed browser origin(s), comma-separated. Never commit `.env` or uploaded files.

```bash
# Create demo data only on an empty database. The seeder refuses a non-empty DB.
npm run seed

# Run client and API
npm run dev
```

- Client: `http://localhost:5173`
- API: `http://localhost:5000/api`
- Health (process/router only): `http://localhost:5000/api/health`
- Uploads are private and returned through authenticated `/api/evidence/file/:id`.

Demo password is `Test@1234` for all accounts listed in README. Use only on isolated development data and change passwords immediately if reusing accounts.

## Quality gates

```bash
npm --prefix server run check
npm --prefix server test
npm --prefix client run build
```

The repository currently has Node built-in unit tests and a GitHub Actions quality-gate workflow; no full DB integration or browser E2E suite has been run. Mongoose 9 requires Node.js 20.19+ (tested here with Node 22). The seed operation, API lifecycle, file retrieval and scheduled SLA monitor require live MongoDB.

## Production checklist (not automated yet)

1. Build client: `npm --prefix client run build`; serve static assets from TLS-enabled web server.
2. Run API behind trusted HTTPS reverse proxy; set strict `CLIENT_ORIGIN`, `MONGO_URI`, long random JWT secret, timeouts, DB auth/TLS, least-privilege DB user and backup policy.
3. Configure persistent shared evidence storage before multi-instance deployment.
4. Deploy one designated SLA monitor or implement a distributed lease/queue; current timer is process-local.
5. Configure production DB role permissions and independent audit-head anchoring.
6. Do not seed production; seed refuses non-empty DB and contains synthetic demo fixture data. Create real accounts through Admin UI/API.
7. Validate health, backup restore, security, report authorization, evidence retrieval and lifecycle with the production-like test checklist.

No deployment credentials, government APIs, email provider, or hosted storage are bundled.

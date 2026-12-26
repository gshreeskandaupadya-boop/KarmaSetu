# KarmaSetu local deployment and setup

## Requirements

- Node.js 20+ (tested here with Node 22.22.3) and npm — or Docker with Compose for the container path below.
- MongoDB Community 7+ reachable locally (or the Compose `mongo` service); for production audit/write guarantees use a replica set.
- Git; modern browser with IndexedDB, File API and optional Geolocation.

## Docker (recommended for local run and deployment)

The repository ships a full-stack Compose setup: NGINX serves the SPA and
reverse-proxies `/api` to the Express API on the **same origin** (required by
the server's HttpOnly session-cookie auth), with MongoDB alongside.

```bash
git clone <repository-url>
cd Y_is_this_project

# Demo stack: also seeds synthetic accounts + tasks (profile `demo`).
docker compose --profile demo up --build
# Open http://localhost:8080 and log in with a seeded account, e.g.
#   admin@karmasetu.dev  /  password: karmasetu-demo-password-123
# (local-only demo password from docker-compose.yml; rotate before any
#  non-local use). Health: http://localhost:8080/api/health

# Empty stack (no demo data): then create the first real admin.
docker compose up --build
docker compose run --rm \
  -e ADMIN_EMAIL=admin@example.org \
  -e ADMIN_PASSWORD='a-strong-12-plus-char-password' \
  -e ADMIN_NAME='KarmaSetu Admin' \
  api npm run create-admin

# Stop / reset (including the database volume):
docker compose down
docker compose down -v
```

Notes:

- Only `web` publishes a host port (`8080`). The API and MongoDB are reachable
  only inside the Compose network; uploads persist in `./server/uploads` and
  MongoDB data in the `mongo-data` volume.
- The `seed` service runs only under the `demo` profile and only against the
  `karmasetu_demo` database. It refuses `NODE_ENV=production`, non-`_demo`
  databases, and non-empty databases — never seed production.
- For production, override the Compose environment: `NODE_ENV=production`,
  `CLIENT_ORIGIN=https://<your-domain>`, real secrets from a secrets manager,
  a managed MongoDB `MONGO_URI` (TLS + least-privilege user), and TLS
  termination at NGINX/your ingress. See the production checklist below.

## Install and configure (without Docker)

```bash
git clone <repository-url>
cd Y_is_this_project
npm ci
npm --prefix server ci
cp .env.demo.example .env
# Edit .env: use unique local-only JWT_SECRET, RATE_LIMIT_HMAC_SECRET, and DEMO_PASSWORD values.
```

The demo template uses a separate `karmasetu_demo` database. Keep the database name suffix `_demo`; the seeder refuses all other database names. Set `JWT_SECRET` to a cryptographically random value of at least 32 characters, `RATE_LIMIT_HMAC_SECRET` to a different random value, and `DEMO_PASSWORD` to a unique 12–128 character local-only password. Login-failure buckets are shared through MongoDB; `/auth/login` fails closed with HTTP 503 if the throttle store is unavailable. Set `CLIENT_ORIGIN` to the exact allowed browser origin(s), comma-separated. Browser login uses a server-issued HttpOnly session cookie (`SameSite=Lax`, `Path=/api`, `Secure` in production); state-changing cookie-authenticated requests require an allowed `Origin`. Keep the browser and API same-site (preferably same-origin behind the reverse proxy); a truly cross-site SPA/API deployment is not supported by this cookie policy without an explicit SameSite/CSRF design change. Never commit `.env` or uploaded files. `.env.demo.example` is a template, not a credential store.

```bash
# Seeder requires *_demo DB, DEMO_PASSWORD, and an empty database. It refuses non-empty DBs.
npm --prefix server run seed

# Run API and SPA (two terminals; the Vite dev server proxies /api to the API)
npm --prefix server run dev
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
npm run build
```

The repository has Node built-in unit/integration tests and a GitHub Actions quality-gate workflow. Current Stage 1 MongoDB-backed integration changes require an isolated `KARMASETU_TEST_MONGO_URI` ending in `_test`; local runs without it skip those DB-dependent cases. The Playwright E2E requires an isolated MongoDB service and installed Chromium. Report 21 records actual current-branch results; do not treat skipped local tests as passed. Mongoose 9 requires Node.js 20.19+ (tested here with Node 22). The seed operation, API lifecycle, file retrieval and scheduled SLA monitor require live MongoDB.

## Feature notes (QR tracker, privacy rights, anchoring, duplicates, encryption)

- **Public QR tracker:** every task gets a random `publicToken` at creation and the task page shows a QR card linking to `/track/<token>` — no login, general progress only (no names, remarks or photos). Tasks created before this field existed have no token; run `npm --prefix server run backfill-public-tokens` once after upgrading.
- **Privacy rights (DPDP groundwork):** users can download their own data from **Account → Download my data** (`GET /api/me/export`); an Admin can erase a departed user from **Admin → Users → Anonymize** (`POST /api/users/:id/anonymize` — profile PII is replaced and the account deactivated; audit actor IDs are retained for chain integrity). The public `/privacy` page is **draft legal text** and must be reviewed before production use.
- **Audit anchoring:** the audit chain head is anchored automatically at most once a day by the SLA-monitor lease holder, and on demand from **Admin/Officer → Audit → Anchor chain now** (`POST /api/audit/anchors`, Admin). `Verify anchor` recomputes the chain prefix and compares heads.
- **Duplicate photos:** uploads carry a client-computed perceptual hash; near-identical earlier photos on the same task are flagged on the evidence (`possibleDuplicateOf`) for reviewers. Advisory only — never auto-rejected.
- **Offline photo encryption (mock mode):** IndexedDB photo blobs are AES-GCM-encrypted at rest (`A/frontend/services/mock/photoCrypto.js`, key kept separately in localStorage). This protects against IndexedDB-only exfiltration, not a compromised device. In http mode the app does not encrypt files on disk — use an encrypted volume for `server/uploads`.
- **Languages:** English, Kannada (ಕನ್ನಡ) and Hindi are selectable in the header, login page and Account page; the choice persists per user account (`language: en | kn | hi`). New Kannada strings should still get a native-speaker review before wide rollout.

## Production checklist (not automated yet)

1. Build the SPA: `npm run build` (or use the Docker `web` image, which builds it in HTTP mode against same-origin `/api`); serve static assets from a TLS-enabled web server.
2. Run API behind a trusted HTTPS reverse proxy; set strict `CLIENT_ORIGIN`, `MONGO_URI`, independent random JWT and `RATE_LIMIT_HMAC_SECRET` values, timeouts, DB auth/TLS, least-privilege DB user and backup policy. Configure the ingress/static host to emit CSP, HSTS and other security headers; Vite preview/build CSP does not replace production ingress policy. Set Express `trust proxy` only to the exact trusted proxy topology before relying on forwarded client IPs for login throttling.
3. Configure persistent shared evidence storage before multi-instance deployment.
4. Deploy one designated SLA monitor or implement a distributed lease/queue; current timer is process-local.
5. Configure production DB role permissions and independent audit-head anchoring.
6. Do not seed production; the seeder refuses `NODE_ENV=production`, non-`_demo` databases and non-empty databases, and contains synthetic demo fixture data. Create the first real admin with `npm --prefix server run create-admin` (or `docker compose run --rm api npm run create-admin` with `ADMIN_EMAIL`/`ADMIN_PASSWORD`/`ADMIN_NAME` set); manage further accounts through the Admin UI/API.
7. Validate health, backup restore, security, report authorization, evidence retrieval and lifecycle with the production-like test checklist.

No deployment credentials, government APIs, email provider, or hosted storage are bundled.

---

# Production ingress configuration example and verification checklist

**Runtime status: BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED.** This repository has no selected production host, public hostname, TLS certificate, or production endpoint. The repository now ships container deployment config (`Dockerfile`, `server/Dockerfile`, `docker-compose.yml`, `nginx.conf`) for the same-origin SPA/API topology, but the following TLS NGINX example remains a review starting point for a bare-metal/ingress deployment — not evidence that KarmaSetu is deployed or production-secure. Have the platform/security owner adapt it to the actual topology before use.

### Illustrative NGINX edge

```nginx
upstream karmasetu_api {
    server 127.0.0.1:5000;
    keepalive 32;
}

server {
    listen 80;
    server_name karmasetu.example.gov;
    return 308 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name karmasetu.example.gov;

    ssl_certificate     /etc/ssl/certs/karmasetu-fullchain.pem;
    ssl_certificate_key /etc/ssl/private/karmasetu-key.pem;
    # Protocols/ciphers and certificate rotation must follow platform policy.

    root /srv/karmasetu/dist;   # Vite build output (`npm run build`); in the Docker image this is /usr/share/nginx/html
    index index.html;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;

    location /api/ {
        proxy_pass http://karmasetu_api;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

Do not add `includeSubDomains` or preload to HSTS until every affected subdomain is confirmed HTTPS-ready. Do not copy placeholder hostname/certificate paths. If the SPA and API use separate origins, update CSP `connect-src` and configure only the exact browser origin in production CORS; the current browser cookie design assumes same-site deployment, and a genuinely cross-site design needs a separate CSRF/cookie review.

### Release verification checklist (record external evidence per environment)

1. **TLS/HTTPS:** verify valid chain, hostname, protocol/cipher policy, renewal, port-80 redirect, and no HTTP content/API route. Record the external probe/date and target hostname.
2. **HSTS:** inspect the actual HTTPS response for `Strict-Transport-Security`; enable long max-age only after HTTPS is stable. Test subdomain policy separately before `includeSubDomains` or preload.
3. **Response-header CSP:** inspect both HTML and API responses for a response-header CSP. Confirm `frame-ancestors 'none'` is present in the header (the build meta policy is not a substitute), execute the browser journeys under enforcement, and review CSP violations.
4. **Allowed origins:** set `NODE_ENV=production` and exact `CLIENT_ORIGIN` values; verify allowed origin and preflight work, and unlisted preview/localhost/arbitrary origins receive no credentialed CORS permission. Prefer same-origin proxying and no wildcard.
5. **Secure cookie:** verify login `Set-Cookie` has `Secure; HttpOnly; SameSite=Lax; Path=/api`, aligned expiry, and no token in JSON/localStorage. Confirm reverse proxy HTTPS termination does not strip or rewrite `Set-Cookie`; test logout, password-change and expired-session clearing through the public HTTPS endpoint.
6. **Trusted proxy:** set `TRUST_PROXY` only to the actual Express-adjacent hop count or explicit trusted proxy IP/CIDR list. Never set `true` or `*`. Confirm `req.secure`/forwarded protocol and rate-limit client IP behavior from the application without accepting user-supplied forwarded headers from untrusted peers. `TRUST_PROXY=1` is valid only when exactly one trusted proxy hop reaches Express.
7. **Headers/secrets:** verify `X-Content-Type-Options`, frame/referrer/permissions policy, disabled `X-Powered-By`, log redaction, unique high-entropy secrets, secret-manager injection/rotation, DB TLS/auth and least privilege.
8. **Evidence:** attach command output, scanner report or dated browser/network capture to deployment change record. If the production environment is unavailable, record **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**, not PASS.

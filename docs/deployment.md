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

---

# Production ingress configuration example and verification checklist

**Runtime status: BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED.** This repository has no selected production host, public hostname, TLS certificate, reverse-proxy configuration, or production endpoint. The following NGINX example is a review starting point for a same-origin SPA/API deployment, not evidence that KarmaSetu is deployed or production-secure. Have the platform/security owner adapt it to the actual topology before use.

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

    root /srv/karmasetu/client/dist;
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

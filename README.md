# KarmaSetu

**A configurable cross-scheme digital workflow and accountability layer for rural development programmes.** KarmaSetu is designed to sit above existing authoritative government systems; it does not replace them or claim live connections to NMMS, e-Shram, or scheme MIS. External IDs are stored as references only.

> This repository contains an integrated implementation increment based on the approved audit/plan. It is **not yet final-acceptance verified**: MongoDB is unavailable in the current sandbox, so database-backed lifecycle, API authorization, offline browser, and full E2E tests remain blocked. Do not treat unexecuted features as verified.

## Stack

- Client: React 18, Vite, Tailwind CSS, React Router, Axios.
- API: Node.js, Express, Mongoose, MongoDB, JWT, bcrypt, Multer.
- File capture: local development storage behind authenticated API access; no public evidence directory serving.
- Offline capture: IndexedDB task cache/evidence queue; local queue is distinct from server acceptance.
- Testing: Node built-in test runner for unit and MongoDB-backed integration tests. Browser E2E/offline automation remains absent.

## Quick start

Prerequisites: Node.js 20+, npm, and MongoDB. For the repeatable demo, use the separate `karmasetu_demo` database and synthetic fixtures only. The seeder requires a database name ending in `_demo`, a 12–128 character `DEMO_PASSWORD`, and an entirely empty database; it refuses any non-empty database and never clears data/audit history.

```bash
npm run install:all
cp .env.demo.example .env
# Replace JWT_SECRET, RATE_LIMIT_HMAC_SECRET, and DEMO_PASSWORD with unique local-only values.
npm run seed
npm run dev
```

Client defaults to `http://localhost:5173`; API defaults to `http://localhost:5000/api`. `.env` is ignored by Git. Never commit secrets or uploaded evidence. The seed contains Admin, Officer, Supervisor, and Worker accounts, synthetic workflow records, issues, and a pending corrective action. All demo accounts use the local `DEMO_PASSWORD`.

Quality gates:

```bash
npm --prefix server run check
npm --prefix server test
npm --prefix client run build
```

The seeder creates synthetic demo records only on an empty database ending `_demo` and requires a local `DEMO_PASSWORD` (12–128 characters). It provisions Admin, Officer, Supervisor, and Worker accounts; never reuse the local demo password outside this isolated environment. See `docs/deployment.md`.

## Current integrated capabilities

- Live-user JWT/session authentication; logout, password change, Admin password reset and account activation controls.
- Role, scheme and jurisdiction scope enforcement at query/resource access level, with an Admin-managed server-enforced resource/action permission matrix as an additional configurable layer.
- Per-scheme versioned workflows with explicit task/issue transitions and pinned versions.
- Task create/assign/start, task comments, filtering/pagination, cross-scheme reference storage.
- Evidence JPG/PNG upload (5 MiB), signature header check, geolocation/manual disclosure, private authenticated preview/download.
- Evidence validation/rejection, issue/grievance registration, configured escalation, corrective actions/evidence, verification-gated closure.
- SHA-256 sequence/hash-link audit writer/verifier, in-app notifications, role-scoped database dashboards, CSV/PDF exports.
- Worker portal and IndexedDB offline-tolerant evidence queue.

This feature list describes implemented code, **not a claim that all features have passed integration or independent verification**. Specific gaps/status are tracked in `docs/reports/requirements-traceability-matrix.md` and `docs/reports/01-implementation-increment-report.md`.

## Documentation

- `docs/api-reference.md` — API endpoints, roles, payloads and limitations.
- `docs/architecture/architecture-and-phase-plan.md` and `docs/architecture/diagrams.md` — architecture and Mermaid ER/use-case/activity/sequence diagrams.
- `docs/deployment.md` — installation, environment and production readiness checklist.
- `docs/user-manual.md` — role workflows.
- `docs/manual-test-checklist.md` — manual test plan (not a claim of execution).
- `docs/reports/requirements-traceability-matrix.md` — requirement and test mapping.
- `docs/security-audit.md`, `docs/performance-audit.md` — honest findings and unrun gates.
- `docs/demo-script.md` — demonstration walkthrough.

## Current implementation and verification limits

- Browser authentication uses a server-issued HttpOnly session cookie with `SameSite=Lax`, `Path=/api`, production `Secure`, and exact-Origin checks for cookie-authenticated state-changing requests. The browser does not store a JWT in localStorage or receive one in login JSON. This reduces token theft but does not prevent same-origin injected scripts from making authenticated requests; production TLS, CSP, XSS review, exact `CLIENT_ORIGIN`, and cookie/CSRF behavior still require deployment verification. Explicit Bearer support remains for approved non-browser API clients.
- Current local verification: server syntax check and client production build passed; server tests produced 22 passed and 32 skipped because MongoDB/`KARMASETU_TEST_MONGO_URI` is unavailable; Chromium E2E was not run because no browser executable/MongoDB service is installed. These skips are not passes. See the current Stage 1 report for exact commands/results.
- Standalone general application settings are excluded from Stage 1 by product-owner decision. Existing scheme, workflow/SLA/escalation, permissions, and personal account controls remain purpose-specific; no generic settings store is included. The Admin metrics dashboard has a dedicated route reusing existing scoped aggregates.
- Audit append serialization is process-local; login-failure throttling uses MongoDB-backed buckets. Production multi-instance deployment still requires audit sequencing/transaction review and independent hash-head anchoring.
- Email delivery, external government integrations, production object storage, and an official policy engine are not configured or claimed.
- A complete accessibility/browser audit, penetration test, production ingress validation, backup/recovery test, and production-readiness approval remain outside the completed local checks.

## Contribution and branches

Work on the current Arena-managed feature branch. The session environment saves changes automatically; do not push or merge without owner direction. Keep credentials, PII, and evidence out of Git.

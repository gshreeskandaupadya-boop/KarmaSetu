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

## Important limitations

- MongoDB/API integration tests were not run in this sandbox; all 18 DB-backed tests are skipped without `KARMASETU_TEST_MONGO_URI`. Browser/E2E tests have not run. The permission matrix integration test is also unverified.
- Audit append serialization is process-local; login-failure throttling uses MongoDB-backed buckets. Production multi-instance deployment still requires audit sequencing/transaction review and independent hash-head anchoring.
- The browser holds a bearer token in localStorage; XSS risk and cookie/CSRF alternatives require security review.
- Email delivery, external government integrations, production object storage, and an official policy engine are not configured or claimed.
- Password reset by email, complete edit/reassignment flows, all worker issue-reporting UI, comprehensive admin settings, a complete accessibility/browser audit, and E2E regression suite remain outstanding.

## Contribution and branches

Work on the current Arena-managed feature branch. The session environment saves changes automatically; do not push or merge without owner direction. Keep credentials, PII, and evidence out of Git.

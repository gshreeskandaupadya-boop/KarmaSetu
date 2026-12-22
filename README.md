# KarmaSetu

KarmaSetu is a configurable cross-scheme digital workflow and accountability application for rural-development programmes.

## Quick start

**Requirements:** Node.js 20.19+, npm, and MongoDB.

1. Copy `.env.example` to `.env` in this directory.
2. Configure `MONGO_URI`, a unique random `JWT_SECRET` (at least 32 characters), `CLIENT_ORIGIN`, and the other environment values documented in `.env.example`.
3. Install dependencies:

   ```bash
   npm run install:all
   ```

4. Start the API and frontend:

   ```bash
   npm run dev
   ```

5. Open `http://localhost:5173`. The API health endpoint is `http://localhost:5000/api/health`.

For synthetic demo seeding, follow the strict `_demo` database and empty-database requirements in `docs/PROJECT_MASTER_DOCUMENT.md`. Never use the seeder with production or real user data.

## Project documentation

The single maintained project reference is **[docs/PROJECT_MASTER_DOCUMENT.md](docs/PROJECT_MASTER_DOCUMENT.md)**. It contains the architecture, roles, module descriptions, API map, local setup, test commands, security limitations, deployment checklist, current Stage 1 status, and staged roadmap.

Original assignment/problem-statement/presentation materials are retained in `reference-materials/`.

## Current status

**Stage 1 is NOT ACCEPTED. Stage 2 has not started.** The current known application-level verification gaps and the source-snapshot provenance limitation are documented in the master document. Do not treat syntax checks or a historical CI pass as acceptance of a later corrected snapshot.

## Quality commands

```bash
npm --prefix server run check
npm --prefix server test
npm --prefix client run build
npm --prefix client run test:e2e
npm --prefix server audit --omit=dev
npm --prefix client audit
```

MongoDB integration tests require `KARMASETU_TEST_MONGO_URI` to point to a disposable database whose name ends in `_test`. See the master document before running tests.

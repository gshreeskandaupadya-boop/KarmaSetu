# KarmaSetu — Increment Report 05: Scheme Catalogue Administration

**Date:** 2026-12-11 UTC
**Scope:** Initial-scheme catalogue administration and lifecycle guardrails (M17.2 partial)
**Verdict:** **PASS WITH KNOWN BLOCKED INTEGRATION TESTS**

## A. Work completed

- Added Admin-only catalogue endpoint `GET /api/schemes/admin` that includes active and inactive supported schemes.
- Added Admin-only `PATCH /api/schemes/:id` to update display name/description or activate/deactivate an existing supported scheme. Scheme code remains immutable; no arbitrary government scheme identifiers are introduced.
- Deactivation is rejected if the scheme has an active workflow, non-closed task, or unresolved issue. Task creation now also rejects an inactive scheme.
- Added Admin Scheme Catalogue page, linked from the admin navigation, with display-name/description edit, activation control and confirmation affordance.
- Added integration cases for non-Admin denial, unsupported field rejection, audited metadata update, and deactivation guard.
- Documented scheme routes and updated RTM/manual test status. SLA and escalation policies remain configured via workflow configuration; generic system settings are not implemented.

## B. Technical decisions

- Retained the supported fixed scheme-code set (`VBGRAMG`, `JJM`, `SBMG`). Adding arbitrary schemes would require domain approval and explicit policy support; it is not included.
- Scheme label/description are catalogue metadata, not operational rules. Workflow stages/evidence/SLA/escalation stay in versioned WorkflowDefinition records.
- Deactivation safeguards preserve active workflow/task/issue processing. The API independently validates authorization and input; hiding UI controls is not treated as access control.
- No new runtime dependency or schema migration was introduced.

## C/D. Testing performed and results

| Test ID | Expected | Actual | Result | Evidence |
|---|---|---|---|---|
| INC05-01 | All server JavaScript parses | `npm --prefix server run check` passes | PASS | command output |
| INC05-02 | Existing unit suite remains green | 12 passed, 0 failed | PASS | `npm --prefix server test` |
| INC05-03 | MongoDB API/admin tests execute | Seven integration tests discovered, skipped locally without `KARMASETU_TEST_MONGO_URI`; this increment adds two scheme cases | BLOCKED locally | test output |
| INC05-04 | Frontend compiles after new Admin page | Vite 6.4.6 built 139 modules | PASS | `npm --prefix client run build` |
| INC05-05 | Server/client dependency audits are clear | Both audits report zero vulnerabilities | PASS | command output |
| INC05-06 | Patch whitespace check passes | `git diff --check` passes | PASS | command output |
| INC05-07 | Scheme integration assertions pass on MongoDB | Two new cases have not run in CI yet | BLOCKED / PENDING CI | current branch not yet pushed to CI |

The integration suite's first five cases passed in GitHub Actions run 48739403599 against MongoDB 7. The two scheme-admin cases were added after that run, so they are not represented as passed.

The first local validation attempt found ignored `node_modules` absent in the fresh branch workspace; clean server/client installs restored dependencies and all code-level gates were rerun successfully. Seven MongoDB integration cases remain skipped locally due the unavailable MongoDB service.

## E. Defects and risks

- **Medium, unresolved:** scheme patch/deactivation behavior and audit append are not yet exercised by the new MongoDB integration cases.
- **Medium, unresolved:** scheme save and audit append are separate operations; distributed atomicity/transaction behavior remains a production concern.
- Scheme deactivation blocks unresolved work but does not provide scheme creation or hard deletion; supported code governance remains fixed by design.
- No regression observed in syntax, 12 unit tests, production client build, dependency audits or whitespace check.

## F. Remaining work

- Run the two new scheme integration cases in CI and address failures before treating them as tested.
- Continue M17.2 with domain-approved system-level settings only; keep SLA/escalation rules in workflow versioning.
- Add database-backed tests for task creation against inactive schemes and safe scheme reactivation/deactivation after resolution.
- Continue the rest of the master RTM gaps: full lifecycle API coverage, browser E2E/offline tests, transaction/outbox/audit concurrency hardening, and operational owner approval of seeded policies.

## G. Engineering verdict

**PASS WITH KNOWN BLOCKED INTEGRATION TESTS.** The initial scheme catalogue admin interface and guarded API are implemented; two new database integration tests await CI, and broader admin/system-setting requirements remain partial. No independent verification claim is made.

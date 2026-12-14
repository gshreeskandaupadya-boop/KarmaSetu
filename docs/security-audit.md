# KarmaSetu security audit — implementation increment 01

**Date:** 2026-12-11 · **Scope:** static code review + unit tests + package audit only · **Verdict:** PASS WITH HIGH-RISK PRODUCTION GAPS; not a penetration test. `npm --prefix server audit` and `npm --prefix client audit` returned zero known advisories after updating Mongoose/Vite/React Router dependencies.

## Findings and controls

| Area | Current control | Residual risk / status |
|---|---|---|
| Authentication | bcrypt password hashes; JWT expiry, issuer/audience, DB-backed revocable session; live user lookup; disabled account check; uniform login failure; MongoDB fixed-window shared IP throttling using an HMAC-derived key and TTL buckets. Browser uses HttpOnly `SameSite=Lax` cookie (Secure in production), exact-Origin validation for cookie-authenticated unsafe methods, and no token in localStorage or login JSON. Throttle fails closed on store outages. | HttpOnly reduces credential exfiltration but does not prevent same-origin injected script from issuing requests. Verify deployed TLS, exact `CLIENT_ORIGIN`, CSP/XSS defenses, cookie behavior and CSRF controls at the target ingress. Configure `TRUST_PROXY` only for verified proxy topology; do not use wildcard trust. API Bearer support remains for approved non-browser clients. No self-service email reset because no verified mail provider is configured. |
| Authorization / IDOR | Role middleware; query-level scheme/jurisdiction filters; worker/supervisor assigned-task guard; evidence file route resolves parent task and checks scope; user-owned notification reads. | MongoDB-backed permission matrix tests not run. Need integration tests for every endpoint and cross-scheme filter combination. |
| Input validation | Mongoose validation, explicit enum/range checks, fixed report types, bounded page/limit, escaped search regex, max JSON body. | Static review is not a full schema/API fuzz test. Some optional user fields and query dates need comprehensive boundary coverage. |
| Evidence uploads | Multer one file, JPG/PNG allowlist, 5 MiB limit, server checks signature bytes, generated server filename, no public static directory; private API streaming and `nosniff`. | Local storage lacks at-rest encryption, malware scanning, retention controls, object-store abstraction/backup. Signature sniffing only checks header bytes and is not full image decoding. |
| Audit integrity | SHA-256 chained entries bind actor/action/entity/time/sequence/payload; model hooks reject updates/deletes; verification endpoint; Admin-only viewing/export. | App-level FIFO is process local; unique sequence constraint catches collisions but no automatic distributed retry/transaction. DB administrators can rewrite whole chain. Production requires least-privileged DB roles, transactions, independent periodic head-hash anchoring and alerting. |
| Sensitive data | `passwordHash` and reset token fields select-false; safe user projections; no passwords in audit payloads; uploads/env ignored in Git. | Verify deployment logs/backups, configure secrets manager and MongoDB field access; do not use demo accounts/passwords outside local evaluation. |
| Web headers / CORS | x-powered-by disabled; content sniffing/frame/referrer/permissions headers; configured origins + local/preview allowlist; CSP for Vite development/preview and CSP meta emitted into production client build. | Static deployment still needs host-level CSP response headers (notably frame-ancestors), HSTS and a production-specific origin policy at trusted ingress. Preview host allowances must not become a broad production policy. |
| Notifications / exports | Owner-scoped notification routes; report endpoints derive scope server-side; CSV formula-leading cells are prefixed; audit export Admin-only. | PDF is a simple generated document; validate output against real clients and edge cases. No email integration is implemented. |
| Offline data | Explicit local-only state; IndexedDB; queue reconciliation before retry; clear cache on logout. | Device storage is not encrypted and can be read by same-origin scripts. Shared-device policies and local retention consent need owner review. |

## Threat model for audit chain

A valid chain detects edits to an individual entry or broken ordering only if the verifier has a trusted prior/head hash. The current verifier checks sequence continuity, previous-hash linkage, and recomputed content hashes. It does **not** prevent privileged database operators from rewriting all rows and recomputing hashes. Recommended production measures: append-only DB role, denied update/delete permissions for the application account, replica-set transactions or single audit writer, alerting on gaps, and periodic head-hash export to an independent controlled system.

## Required security gates before production

1. Run MongoDB-backed positive/negative authorization tests for Admin, Officer, Supervisor, Worker and two jurisdictions/schemes.
2. Run upload tests with spoofed MIME, extension mismatch, malformed image, oversized body, traversal names, unauthorized file IDs, and orphan cleanup.
3. Run password/JWT tests (expired, tampered, wrong audience/issuer, revoked, inactive account) and rate-limit tests across instances.
4. Review XSS/CSRF/CSP/token storage with a security engineer; configure TLS/HSTS at trusted ingress.
5. Test concurrent audit writes and transaction failure behavior against a replica-set MongoDB; prove DB role cannot update/delete audit rows.
6. Scan dependencies and source for secrets; validate backup, retention, access logs, and incident response.

## Continuation implementation update (2026-12-11)

The application now uses MongoDB-backed fixed 15-minute IP buckets for login failures (8 failures/window), keyed with HMAC and expired through a TTL index. This is shared across instances using the same MongoDB; it is not a substitute for upstream abuse protection and can be unavailable if MongoDB is unavailable. The API responds 503 rather than silently bypassing the throttle. The `TRUST_PROXY` setting defaults off and rejects wildcard trust; operators must specify a trusted hop count or explicit proxy IP/CIDR list if running behind a proxy. An independent `RATE_LIMIT_HMAC_SECRET` is configurable and recommended.

CSP is attached by the Vite development and preview servers; production builds embed a strict CSP meta policy. A deployment host must still configure CSP response headers (meta cannot enforce `frame-ancestors`), HSTS and exact production origins. No browser enforcement scan or deployment-host response-header test has been run on this continuation.

Unit coverage for the HMAC-window key and schema index passed locally. A MongoDB integration test for the eight-failure threshold is added but was not run locally; no `mongod` or Docker is installed. GitHub Actions run 48769599805 passed the prior integrated branch suite against MongoDB 7, but does not include this continuation's new rate-limit/search cases.

No external government integration is present; reference values are stored as supplied and are not authenticated against an official service.

## Phase 1 continuation security review — 2026-12-11

**Review type:** targeted source/configuration review; not penetration testing, deployment verification, or a formal security assessment.

### Findings and disposition

- **Bearer-token storage / XSS — HIGH residual risk; not architecturally changed.** `AuthContext` stores the bearer JWT and the public user projection in `localStorage`; the Axios interceptor reads the token for requests. Any script executing in the application origin can read/exfiltrate the token and act until session revocation/expiry. Source search found no `dangerouslySetInnerHTML`, `innerHTML`, `document.write`, `eval`, or `new Function` in the client source, but this is not proof of XSS absence and does not cover dependency compromise or future unsafe sinks. Production Vite policy constrains scripts to `'self'`; production builds also receive a CSP meta policy. Neither reduces the impact of same-origin script execution to zero, and meta CSP cannot enforce `frame-ancestors`. Keep `AUTH-21` and production security acceptance open. Do not migrate token storage to cookies without a separate cross-client/API review.
- **CSRF — current bearer design; moderate/low direct exposure, reassess on cookie migration.** Authenticated API calls explicitly attach `Authorization: Bearer` from JavaScript; the browser does not attach this value ambiently cross-site, unlike a session cookie. Current CORS alone does not grant another origin access to localStorage. If cookies are adopted, require `Secure`, `HttpOnly`, an explicitly chosen `SameSite` policy, CSRF token/Origin validation on state-changing routes, exact credentialed CORS, and session rotation/revocation tests.
- **CORS development-origin allowances — remediated in this continuation.** Prior server policy allowed any `*.e2b.app` and localhost origin regardless of environment. A production deployment should not inherit these broad development allowances. `server/config/corsPolicy.js` now allows only exact configured `CLIENT_ORIGIN` entries in production and fails closed when none are configured; localhost/preview allowances are limited to non-production. A pure unit policy test covers exact allow, wildcard denial, and development behavior. Integration of the callback into Express is compiled but still needs current-head runtime/CI verification.
- **Security headers / HTTPS — deployment control required.** Express sets `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and CORP, and disables `X-Powered-By`. It does not itself enforce HTTPS or HSTS. Production must terminate TLS at a trusted ingress, set HSTS and response-header CSP (including `frame-ancestors`), and use strict exact origins. No production ingress exists here to verify these controls.
- **Sessions — controls present, DB proof still required on this head.** JWTs have explicit issuer/audience, expiry and `jti`; middleware checks live user activity and persisted unrevoked/unexpired sessions. Logout, password changes, deactivation and access changes revoke sessions in source. MongoDB integration cases exercise these paths, but local MongoDB is absent and the current CI run failed before browser/build gates; do not mark these current-head cases verified.
- **Secrets and password/throttle controls — source review only.** Startup requires a non-placeholder JWT secret of at least 32 characters and validates configured throttle-secret length and JWT duration; secrets are environment-provided, not bundled as production credentials. This does not establish entropy, uniqueness, secure deployment injection, rotation, or secret-manager use. Account passwords are bounded to 12–128 characters and hashed with bcrypt cost 12 by account/reset/change flows; the database stores hashes with a bcrypt format constraint and `select: false`. Login throttling is shared by HMAC-derived client IP, 8 reservations per 15-minute window, fail-closed on store failure; it is not a substitute for upstream abuse controls and IP-based limits can affect shared NATs. DB concurrency behavior remains pending.

### Security review conclusion

The localStorage token/XSS finding remains an explicit high-risk production exception; no authentication architecture change was made. Production readiness is not established. Before deployment, complete a threat-model/security-owner review, confirm CSP/HSTS/HTTPS/exact CORS at the real ingress, validate secret management and rotation, and perform DB-backed authorization/session/throttle tests plus security testing. Current status: **reviewed and dispositioned, not closed**.

**CSP meta follow-up:** `frame-ancestors` has been removed from the production build's meta policy because browsers ignore it there; it remains configured on the Vite preview response header. A local production build verified that the meta tag no longer contains the ignored directive. A production hosting response header, HSTS, and TLS remain untested deployment requirements.

**Current-head verification update (2026-12-11 UTC):** PR #14 CI run [48945060478](https://github.com/gshreeskandaupadya-boop/Y_is-this-project/actions/runs/48945060478) passed server syntax, the complete MongoDB 7-backed server-test step on isolated `karmasetu_test`, production client build, the defined Playwright/Chromium acceptance journey, and both server/client dependency audits. This provides current integrated evidence for the implemented auth/session/throttle/Admin flows and sampled permission/scope tests. CI result artifact retrieval returned EOF, so exact TAP totals are unavailable. It does not constitute penetration testing, full role × every endpoint coverage, production ingress validation, or closure of the localStorage/XSS risk. The earlier continuation review's statement that current-head DB/browser behavior was still unverified is superseded for the defined CI suite only; all deployment and HIGH residual-risk dispositions remain open.

## Stage 1 security update — current branch — 2026-12-11 UTC

The browser no longer stores the JWT in localStorage and the login JSON no longer exposes it. Browser auth uses a JWT in the `karmasetu_session` HttpOnly cookie with `SameSite=Lax`, `/api` path, JWT-aligned `Max-Age`/`Expires`, and `Secure` in production. Logout, password change, and invalid/revoked sessions clear the cookie; the DB session remains the revocation source. An exact allowed `Origin` is required for cookie-authenticated unsafe methods, with SameSite and exact credentialed CORS as additional controls. Explicit Bearer support remains server-side for approved non-browser clients.

**Security reasoning:** localStorage bearer credentials are script-readable and can be exfiltrated for later reuse. HttpOnly materially reduces that theft path while preserving existing DB-backed session expiry/revocation. Origin validation addresses ambient-cookie CSRF; `SameSite=Lax` is not treated as the only control. This does not stop injected same-origin script from issuing authenticated requests, does not replace CSP/XSS prevention, and has not been verified behind a production HTTPS ingress. Same-site deployment is expected; a truly cross-site SPA/API deployment needs a separate cookie/CSRF design.

Pure cookie-attribute/expiry and CSRF middleware unit tests pass locally. Server tests passed in CI runs `49288561203` and `49288946056`; local DB-backed cases are skipped without MongoDB. Browser run `49288561203` failed on responsive overflow; follow-up `49288946056` also failed the browser step, but its annotation was truncated by expected 401/403 console noise before the final assertion. The fix in `57d0895` is therefore not yet verified. Current working changes suppress expected authorization console messages and retain browser logs as an artifact. A successful current-head E2E run is still required. Local install, syntax, build, and package audits passed; exact outcomes are in report 21 once finalized.

Residual risks/blockers: deployed `CLIENT_ORIGIN`, TLS/HSTS, cookie delivery through the actual ingress, XSS/CSP defenses, legacy external clients that expected a login JSON token, and broad authorization tests still require review. This is a design improvement, not a penetration test, production approval, or zero-risk claim.

## Active-branch verification update

On `arena/35f771a7-y-is-this-project`, CI run [49291608504](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49291608504) tested source commit `118e9697071fc3d6933b2f00ae6858783fb106c7` and passed the configured server syntax/test, client build, Chromium E2E, browser-log upload, and dependency-audit steps. The browser journey confirms logout completion, absence of a localStorage bearer token, anonymous API rejection, and rejection of a malformed HttpOnly session cookie. The invalid-cookie test first had a Playwright cookie-setup error (`url` and `path` supplied together); corrected to a domain/path cookie and passed in exact-head CI run `49294357619` on `9add8b2`. Earlier exact merge commit run `49290012420` exposed a logout ordering race: the Navbar navigated before async logout had completed cleanup. The handler now awaits cleanup; strict assertions remain. CI log artifacts still return EOF, so no detailed test totals are claimed.

Standalone S1-21 general settings are explicitly excluded from Stage 1 by the product owner; this is not a security control and no general settings are implemented. Authorization coverage remains sampled rather than exhaustive across every endpoint/object scope. Production origin/TLS/HSTS/CSP/cookie-ingress controls remain unverified outside this repository. No critical/high risk is declared closed solely by the green defined CI run.

## Current active-branch implementation and deployment review

**Evidence scope:** source review plus local static/unit/build/audit results and exact-head CI run 49300087233 on SHA 40c20bf. MongoDB server tests and defined browser journey passed configured CI steps; artifact logs/counts are unavailable. No production environment is configured in the repository.

### Application findings addressed in this increment

- **Task scope defense-in-depth:** assigned Worker/Supervisor task queries and ID-based `canAccessTask()` now require assigned user, granted scheme, and matching jurisdiction. Before this change, a malformed/legacy task assigned to a Worker but carrying another block/district could pass the assignment-only object check. New unit and MongoDB regression tests cover wrong block and wrong district. Unit and DB server-test steps passed in exact-head CI 49300087233.
- **Scheme metadata disclosure:** `/api/evidence/requirements/:scheme` now requires non-Admin scheme assignment before returning workflow requirements. A DB regression case compares authorized and foreign schemes.
- **Assignee/user scheme disclosure:** `/api/tasks/meta/options`, non-Admin user list, and non-Admin user detail now return only scheme assignments shared with the caller, and option candidates must share at least one authorized scheme. This prevents an otherwise in-jurisdiction account from disclosing unrelated scheme assignments. DB tests passed in exact-head CI 49300087233.
- **Notification object ownership:** list and read-by-ID queries are owner-bound in source; a DB test now asserts a foreign notification ID returns not-found and remains unread. Runtime test passed in exact-head CI 49300087233.
- **Proxy trust parsing:** numeric `TRUST_PROXY` hop values were not reliably recognized by the prior over-escaped digit regex. A dedicated parser now accepts explicit numeric hops or explicit IP/CIDR lists, and rejects wildcard/empty entries. Unit regression passes locally. This does not establish that the eventual ingress chain is correctly configured.

No access rights were added. The changes enforce existing scheme, assignment, role, and jurisdiction boundaries more narrowly. No settings implementation was added; standalone S1-21 general settings remain out of scope by product-owner decision.

### Application controls reviewed

- Authentication uses bcrypt, a JWT with issuer/audience/expiry/jti, persisted revocable `Session`, live active-user check, and browser `HttpOnly; SameSite=Lax; Path=/api` cookie with `Secure` in production. Cookie expiry is aligned to JWT expiry; logout/password change/revoked or invalid sessions clear it. Explicit Bearer remains for approved non-browser clients.
- Cookie-authenticated unsafe methods require an exact allowed `Origin`; credentialed CORS uses exact configured production origins. CORS and CSRF unit tests pass locally. Same-site deployment is assumed; truly cross-site hosting needs a new explicit cookie/CSRF design.
- Express emits `nosniff`, frame, referrer, permissions and CORP headers, disables `X-Powered-By`, bounds JSON body size, and returns generic 5xx bodies. Production Vite CSP meta policy is not a response-header substitute; `frame-ancestors` must be configured at the host/ingress.
- Upload middleware limits JPG/PNG to 5 MiB and checks MIME/signature prefix; uploads are privately stored and served through authenticated scope-checked API. Signature-prefix checks are not a full image decoder or malware scan. Local durable storage, encryption-at-rest, retention, orphan cleanup, and malware scanning are not proven.
- Passwords are bounded and bcrypt-hashed; sensitive hash fields are select-false and safe user projections are returned. Login failures use shared Mongo fixed-window HMAC buckets and fail closed. Dependency audits report zero known advisories in the current local install; this is not a source/pentest conclusion.
- Audit chain is append-oriented at application layer but remains process-serialized rather than distributed/transactional; DB-admin rewrite, atomic business-write/audit, replica-set concurrency and independent anchoring remain external risks.

### Deployment-specific control ownership and status

| Control | Owner | Required evidence/status |
|---|---|---|
| HTTPS/TLS, certificate, redirect, protocol policy | Reverse proxy/ingress/hosting platform | **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**; no production hostname/cert/edge exists here. |
| HSTS response header | Reverse proxy/ingress/static host | Example and checklist added to `docs/deployment.md`; runtime header/max-age/subdomain policy **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. |
| Response-header CSP, including `frame-ancestors` | Static host/ingress | Application build has CSP meta and Vite preview header; production response header not tested. **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. |
| Allowed origins | Application `CLIENT_ORIGIN` + edge routing | Production policy is exact/fail-closed in source; actual production origins/preflight **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. |
| Secure cookie behind TLS proxy | Application cookie settings + proxy transport | `Secure` is set in production mode; public HTTPS cookie receipt/clear behavior **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. |
| Trusted proxy chain | Application `TRUST_PROXY` + network topology | Parser and unit regression implemented; real hop/IP/CIDR values must be set only after topology verification. Runtime **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. |
| Secret injection/rotation, DB auth/TLS, backups | Hosting/platform/operations | Environment contract documented; secret manager, restore drill, least-privilege DB and rotation **not present/not verified**. |

The deployment guide now contains a clearly illustrative same-origin NGINX template and release evidence checklist. It is not a committed production configuration and does not certify security. Do not report production readiness or close deployment security findings from this source review.

### Current verification status

Local: `npm --prefix server run check` passed; server tests reported 26 passed, 0 failed, 37 skipped (MongoDB-gated tests skipped without local `_test` service); `npm --prefix client run build` passed (142 modules); E2E script syntax passed; server production and client audits each returned zero vulnerabilities. Browser execution is locally blocked by absent Chromium/MongoDB. Exact-head CI 49300087233 on SHA 40c20bf passed all configured steps; exact TAP/browser logs remain unavailable. No deployment runtime, penetration test, load test, or formal security sign-off has occurred.


### Current active branch exact-head CI evidence

Run [49300087233](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49300087233) on `40c20bf505951e97e4a0ee55c7465fdf434a6949` passed all configured steps (server syntax/tests on MongoDB 7, production build, Chromium browser journey, both dependency audits). Artifact download returned EOF; exact server/browser counts are unknown. Production ingress, TLS/HSTS/CSP, actual trusted proxy chain, production secrets/DB/backup and penetration review remain unverified. Stage 1 remains NOT ACCEPTED because object-level route coverage is partial and deployment runtime is BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED.


Latest active-branch exact-head CI [49300770574](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49300770574) passed all configured steps on SHA `e2f6cadfb13f7c0c201eb009c373623283cd538f`, including server tests, browser journey, build and dependency audits. Artifact logs unavailable. This does not verify production TLS/ingress/proxy/secret/database controls or constitute a penetration test.


Final exact-head CI [49301231427](https://github.com/gshreeskandaupadya-boop/Y_is_this_project/actions/runs/49301231427) passed all configured steps on `681fa81995b84fadb3e180eb0661362f13ca8664`. Detailed logs unavailable; production security controls and penetration review remain unverified.

## Active branch object-authorization closure review — 2026-12-11 UTC

Current branch: `arena/62214b2b-y-is-this-project`; starting base `49518309eda3120df17ab150b687ac960b00b3ca`. See `docs/reports/25-stage-1-object-authorization-closure.md` for the full route/controller inventory and scope ledger.

The current-source review re-read all 12 route modules, 13 controllers, relevant authentication/role/permission/scope/CSRF/upload middleware, report/notification services, 14 models, and related tests. The dynamically verified route inventory is 57 methods (56 protected + public login): 26 GET, 18 POST, 12 PATCH, 1 PUT, no DELETE; 224 protected endpoint × role cells. Existing controls include server-derived task scope, scheme and jurisdiction constraints, parent task resolution for issues/evidence/actions, recipient binding for notifications, self-account binding, Admin-only global control routes, and allowlisted/protected body fields.

No additional controller-level object authorization defect was confirmed in this pass. No code change or security-risk closure is claimed. New direct MongoDB integration cases cover the four-role task object matrix, forged task-create scope fields, evidence submission ownership and foreign parent denial, bulk notification recipient binding, task PDF scope, and Admin-only audit reads/exports. Exact test commit `b9cc748e17daae1cac68f8e17cd53cd6f94f8131` passed configured CI run [49332051509](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49332051509), including MongoDB-backed tests, syntax, production build, Chromium E2E, and dependency audits. CI log/artifact retrieval returned EOF; do not infer exact CI test counts. Local suite on that commit reported 26 pass / 0 fail / 41 skipped (MongoDB-gated tests skipped locally); local dependency audits each reported 0 vulnerabilities.

**Residual application-verification gaps:** valid task edit/reassignment; positive authorized file streaming and multipart corrective upload; positive evidence decision; full valid corrective-action verification/rework/closure lifecycle; and Admin workflow version mutation sequence are not directly exercised by the current closure tests. These are test-evidence gaps, not findings silently marked fixed. Consequently Stage 1 remains **NOT ACCEPTED** pending closure of applicable object-level scenarios and required verification.

No DELETE endpoint exists, so DELETE testing is inapplicable in this source revision. PUT applies only to the Admin-only permission matrix and has direct integration coverage. Standalone S1-21 / ADMIN-09 general settings remain excluded by explicit product-owner decision; no generic settings feature was built. No Stage 2 work was started.

Production TLS, HSTS, response-header CSP, cookie behavior through the real ingress, deployed origins/CORS, trusted proxy topology, production secrets/database transport/backups, penetration testing and formal security sign-off remain **BLOCKED — DEPLOYMENT ENVIRONMENT REQUIRED**. This source review does not establish production readiness.

The test commit was followed by documentation-only updates. Documentation commit `518fc08af6f42e88e9aae78ae4e2a6460ffec252` passed all configured exact-head CI steps in run [49332911425](https://github.com/gshreeskandaupadya-boop/Y_is-this_project/actions/runs/49332911425). The report-only change did not alter application code. CI log/artifact retrieval returned EOF, so detailed counts remain unavailable.

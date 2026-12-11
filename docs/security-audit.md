# KarmaSetu security audit — implementation increment 01

**Date:** 2026-12-11 · **Scope:** static code review + unit tests + package audit only · **Verdict:** PASS WITH HIGH-RISK PRODUCTION GAPS; not a penetration test. `npm --prefix server audit` and `npm --prefix client audit` returned zero known advisories after updating Mongoose/Vite/React Router dependencies.

## Findings and controls

| Area | Current control | Residual risk / status |
|---|---|---|
| Authentication | bcrypt password hashes; JWT expiry, issuer/audience, DB-backed revocable session; live user lookup; disabled account check; uniform login failure; process-local IP failure throttle. | Bearer JWT remains in browser localStorage, therefore XSS can steal it. Use CSP review and consider Secure/HttpOnly/SameSite cookie with CSRF defenses before production. Rate limiting is process-local, not multi-node. No self-service email reset because no verified mail provider is configured. |
| Authorization / IDOR | Role middleware; query-level scheme/jurisdiction filters; worker/supervisor assigned-task guard; evidence file route resolves parent task and checks scope; user-owned notification reads. | MongoDB-backed permission matrix tests not run. Need integration tests for every endpoint and cross-scheme filter combination. |
| Input validation | Mongoose validation, explicit enum/range checks, fixed report types, bounded page/limit, escaped search regex, max JSON body. | Static review is not a full schema/API fuzz test. Some optional user fields and query dates need comprehensive boundary coverage. |
| Evidence uploads | Multer one file, JPG/PNG allowlist, 5 MiB limit, server checks signature bytes, generated server filename, no public static directory; private API streaming and `nosniff`. | Local storage lacks at-rest encryption, malware scanning, retention controls, object-store abstraction/backup. Signature sniffing only checks header bytes and is not full image decoding. |
| Audit integrity | SHA-256 chained entries bind actor/action/entity/time/sequence/payload; model hooks reject updates/deletes; verification endpoint; Admin-only viewing/export. | App-level FIFO is process local; unique sequence constraint catches collisions but no automatic distributed retry/transaction. DB administrators can rewrite whole chain. Production requires least-privileged DB roles, transactions, independent periodic head-hash anchoring and alerting. |
| Sensitive data | `passwordHash` and reset token fields select-false; safe user projections; no passwords in audit payloads; uploads/env ignored in Git. | Verify deployment logs/backups, configure secrets manager and MongoDB field access; do not use demo accounts/passwords outside local evaluation. |
| Web headers / CORS | x-powered-by disabled; content sniffing/frame/referrer/permissions headers; configured origins + local/preview allowlist. | No CSP or HSTS emitted by API (TLS termination responsibility); preview wildcard should not be retained as a broad production policy. |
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

No external government integration is present; reference values are stored as supplied and are not authenticated against an official service.

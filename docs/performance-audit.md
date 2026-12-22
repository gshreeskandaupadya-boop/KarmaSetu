# KarmaSetu performance audit — increment 01

**Date:** 2026-12-11 · **Verdict:** BASELINE ONLY; production load/performance tests not run.

## Current performance controls

- Task, issue, audit, user, session, notification, scheme and workflow fields have targeted indexes (including scheme/status, assigned user/status, issue due date, notification unread/history, audit sequence/timestamp/entity).
- Task/user/issue/audit/notification reads use bounded pagination; page sizes are clamped server-side.
- Dashboard uses Mongo aggregation and scoped task IDs; notification/task form lookups use parallel requests where applicable.
- Evidence size is capped at 5 MiB and reports are capped at 10,000 output rows; query result limits are bounded.

## Not measured / risks

- No representative MongoDB dataset, explain plans, memory profile, load generator run, or API latency baseline is available in this sandbox.
- Dashboard issue scope currently materializes scoped task IDs before aggregation; large jurisdiction datasets may require denormalized immutable scope keys or `$lookup`/compound-index query redesign.
- Audit verifier currently reads up to 50,000 entries in one request; large chains should use streaming/incremental verification with independently anchored checkpoints.
- PDF generation is synchronous and basic; large export workloads should be streamed/queued.
- SLA scanning queries up to 500 overdue tasks and issues per pass. A MongoDB-backed, owner-checked 10-minute lease with one-minute renewal now serializes replicas; DB integration tests are present but require the isolated MongoDB CI service. This provides basic coordination, not a durable job queue/outbox or measured scale-out guarantee. A worker that exceeds the lease and cannot renew must stop before the next record; external side effects should remain idempotent.
- Local evidence storage has no CDN/object-store integration and is unsuitable for multi-instance production without shared durable storage.

## Reproducible performance plan

1. Start a MongoDB replica set with indexes built and seed representative data at 10k/100k/1M task scales.
2. Use `explain('executionStats')` on task list, scoped issue list, dashboard aggregate, overdue lookup, notification inbox and audit verification.
3. Use k6/Artillery or equivalent to measure p50/p95/p99, throughput, error rate, memory and DB pool saturation for read and lifecycle-write mixes.
4. Test CSV/PDF export under maximum row limits and upload concurrency at 5 MiB per file.
5. Set and document SLOs, timeouts, max pool, index review cadence, backup RPO/RTO, and regression thresholds before deployment.

No numerical benchmark is claimed because no benchmark was run.

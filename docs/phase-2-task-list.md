# KarmaSetu — Phase II & Final task list (Gantt-ready)

Each row is a schedulable task with a suggested duration, an owner, dependencies and a definition of
done. Durations assume a 4-member team working part-time alongside coursework.

## Phase II (≈40% of total scope)

| # | Task | Owner | Est. | Depends on | Definition of done |
|---|------|-------|------|------------|--------------------|
| P2-01 | **Workflow engine**: transition table from `WorkflowDefinition.stages`, role gate per transition, reject illegal moves | A | 5 d | Phase I merge | Task can advance stage-by-stage only by permitted roles; unit tests for transitions |
| P2-02 | Configuration editor: create/version workflow definitions from `/admin/workflows` | A | 4 d | P2-01 | Admin can add a stage, change SLA and evidence rules without code; version bump stored |
| P2-03 | `logAudit` real implementation: SHA256 chain writer + `AuditLog` immutability (pre-save/pre-update guards) | D | 3 d | Phase I merge | Every key event creates a chained row; attempt to edit a row is rejected |
| P2-04 | Interactive **Verify chain**: per-block prevHash + hash recomputation, break highlighting | D | 2 d | P2-03 | Corrupting one seeded block flags every later block |
| P2-05 | Validation actions: validate / reject evidence; reject creates `Issue` | C | 4 d | P2-01 | Officer can validate or raise issue; issue visible in `/issues` |
| P2-06 | Issue lifecycle API: create, assign, escalate, corrective action, verify, close | C | 5 d | P2-05 | Every transition audited; only allowed states reachable |
| P2-07 | SLA + escalation scheduler (node-cron or interval worker), reads `escalationRules` | C | 3 d | P2-01, P2-06 | Overdue tasks auto-escalate; countdown is live in UI |
| P2-08 | Replace Member C static screens with live data (stepper driven by status) | C | 3 d | P2-06 | No dummy data left; empty states handled |
| P2-09 | Real dashboard aggregates: `/api/reports/summary` + charts | D | 3 d | P2-06 | Counts match database per scheme and per status |
| P2-10 | Evidence hardening: MIME sniffing, image resize/thumbnail, EXIF timestamp extraction, optional device mock location flag | B | 3 d | Phase I merge | Non-image files rejected by signature, thumbnails generated, EXIF shown |
| P2-11 | Task comments / clarifications between officer and supervisor | B | 2 d | P2-01 | Threaded comments on task detail, audited |
| P2-12 | Pagination, sorting and saved filters on all list APIs | B | 2 d | Phase I merge | Lists work with 1,000+ rows |
| P2-13 | Notifications (in-app bell; email deferred) | D | 3 d | P2-06 | Unread badge; mark-as-read |
| P2-14 | Manual QA pass + regression checklist update | All | 2 d | P2-01…P2-13 | Checklist all green on two browsers |

Suggested Gantt order: `P2-01 → P2-03 → (P2-05, P2-09) → P2-06 → (P2-07, P2-08) → P2-02/P2-04 → P2-10/P2-11/P2-12 → P2-13 → P2-14`.

## Final phase (≈30% of total scope)

| # | Task | Owner | Est. | Depends on | Definition of done |
|---|------|-------|------|------------|--------------------|
| F-01 | **Worker role** + worker portal: see own assigned works, submit evidence | B | 5 d | P2-01 | Worker logs in and sees only own tasks |
| F-02 | Cross-scheme reference mapping screens (simulated NMMS / e-Shram lookup) | B | 3 d | P2-01 | Officers can attach refs and search by them |
| F-03 | Offline-tolerant evidence capture (IndexedDB queue + sync) | B | 5 d | F-01 | Photo taken offline syncs on reconnect |
| F-04 | Grievance intake from citizens (public form with reference number) | C | 4 d | P2-06 | Public can raise a grievance that lands in the escalation queue |
| F-05 | Advanced escalation matrix (per scheme, per severity, holiday calendar) | C | 3 d | P2-07 | Rules driven entirely by configuration |
| F-06 | Audit export (CSV/PDF) + chain anchor (daily root hash) | D | 3 d | P2-04 | Exportable audit pack for an inspection |
| F-07 | Role/permission administration UI (scheme and jurisdiction mapping) | A | 4 d | P2-02 | Admin can create users and scope them without touching the DB |
| F-08 | Performance and security hardening (rate limits, refresh tokens, CSP, audit of scoping) | A | 4 d | P2-14 | Security checklist signed off |
| F-09 | Deployment: env-specific configs, Mongo Atlas, uploads storage, CI pipeline | A/D | 4 d | F-08 | One-command deploy + seeded staging |
| F-10 | Final report, demo script, viva slides, user manual | All | 5 d | All above | Documentation pack submitted |

## Milestones

| Milestone | Target | Exit criteria |
|-----------|--------|---------------|
| M1 — Phase I demo | Week 6 | Assignment → evidence → review works; admin sees 3 workflows; static lifecycle screens navigable |
| M2 — Phase II alpha | Week 10 | Live issue lifecycle + escalation + real audit chain |
| M3 — Feature complete | Week 13 | Worker portal, offline capture, notification, reports |
| M4 — Handover | Week 15 | Deployed, documented, viva-ready |

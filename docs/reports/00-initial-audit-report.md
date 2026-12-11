# KARMASETU — INITIAL SOFTWARE ENGINEERING AUDIT REPORT

> **Project:** KarmaSetu — A Configurable Cross-Scheme Digital Workflow and Accountability Layer
> for Rural Development Programmes (VB-G RAM G · Jal Jeevan Mission · Swachh Bharat Mission–Gramin)
> **Audit date:** 2026-12-11 · **Auditor:** Chief Software Architect (Agent Mode)
> **Branch audited:** `arena/03e8720b-y-is-this-project` (from `f5d7019` on `main`)
> **Verdict: PASS WITH KNOWN NON-BLOCKING ISSUES** — Phase I is a sound, honest foundation;
> Phase II scope is large but well-bounded. No destructive work has been done. **Awaiting owner
> approval of §F decisions before merge/implementation (§17).**

---

## A. Work completed (this audit)

* Inspected the **complete repository**: 88 files across `member-a/` (48), `member-b/` (19),
  `member-c/` (11), `member-d/` (9) + `MERGE_GUIDE.md`. Read every server controller, route,
  model, middleware, client page/component, seed, and all four documentation files.
* Ran static verification: `node --check` on all server JS (**all pass**), route inventory
  (21 routes), import-graph check (no cross-member imports), duplicate-basename check,
  secrets scan, pagination/rate-limit/lint/CI/test presence checks.
* Produced: this report, `requirements-traceability-matrix.md` (RTM), and
  `docs/architecture/architecture-and-phase-plan.md` (architecture, dependency graph,
  responsibility matrix, phase plan, testing/audit plans).
* **No source code was modified.** No merge, no restructuring, no new dependencies.

## B. Technical decisions (audit findings)

**B1. Merge has NOT happened.** The repo is the pre-merge delivery layout. `MERGE_GUIDE.md` §3
describes the copy-to-root merge; until it runs there is no runnable root `server/`/`client/`.
This is the single largest integration risk — but the guide is precise and the file map is
disjoint (verified: no destination path claimed twice; only `LifecycleStepper.jsx` shares a
basename across different module paths, which is safe).

**B2. Architecture is genuinely modular.** Server auto-mounts `routes/*.routes.js`; client
auto-wires `modules/*/routes.jsx`. No member imports another member's folder. The shared
envelope `{ success, data, message, errors }` and `logAudit(action, entityType, entityId,
payload)` contract are consistently honoured. This design should be **preserved**.

**B3. Configurability is real where it exists.** Three workflow definitions differ in stages
(5/4/3), evidence rules (geo-tag required only for VB-G RAM G), SLA and escalation rules —
and evidence submission validates against the scheme's `evidenceRequirements`, not hardcoded
per-scheme branches. The workflow *engine*, however, does not exist: task status moves are
hardcoded (`assigned → in_progress → evidence_submitted`).

**B4. Honest labelling.** Static Phase II screens, dummy dashboard values, simulated NMMS/
e-Shram refs, and the audit stub are all explicitly labelled in UI and code. Nothing is
passed off as live functionality. This complies with §3/§4 and must continue.

## C. Testing performed

| Test ID | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| T-01 | `node --check` all server JS | no syntax errors | all pass | **PASS** | this session, bash |
| T-02 | Route inventory vs README API table | match | 21 routes match | **PASS** | grep `router.*` |
| T-03 | Cross-member import scan | none | none | **PASS** | grep `member-[a-d]` |
| T-04 | Destination-path overlap (merge safety) | disjoint | disjoint | **PASS** | basename analysis |
| T-05 | Secrets scan (`.env`, hashes, tokens) | none committed | none | **PASS** | grep scan |
| T-06 | Live API + seed against real MongoDB | seed 3/3/6/9/2/4/7, APIs respond | **not run** — no MongoDB in sandbox | **BLOCKED** | reproducible procedure: `npm run install:all && cp .env.example .env && npm run seed && npm run dev` |
| T-07 | `MERGE_GUIDE.md` "27 assertions" claim | reproducible | not reproducible here (stub-based, external) | **BLOCKED** | must re-run post-merge |
| T-08 | Automated unit/integration/E2E suites | exist & pass | none exist (0% coverage) | **FAIL** (absence) | no test files/config |

**Per §11, no PASS is claimed for unexecuted tests.** T-06/T-07 are BLOCKED by environment;
T-08 is a FAIL of absence, not of behaviour — it becomes Phase 0/1 work.

## D. Test results summary

Static audit: **5 PASS · 2 BLOCKED · 1 FAIL (absence of tests)**. Behavioural verification of
login, scoping, upload, and lifecycle flows is **deferred to post-merge** and tracked in the
RTM (all rows ≤ IMPLEMENTED, none TESTED/VERIFIED).

## E. Defects identified

| ID | Severity | Defect | Root cause | Resolution (proposed) | Retest |
|---|---|---|---|---|---|
| DEF-01 | **High** | No workflow execution engine; transitions hardcoded | Phase I scope cut | Phase 2: `services/workflowEngine.js` drives `currentStage` from `WorkflowDefinition` | transition unit tests |
| DEF-02 | **High** | `logAudit` is a console stub; audit chain never grows live | Phase I stub | Phase 3: real SHA-256 writer + immutability guards (D) | tamper + concurrency tests |
| DEF-03 | **High** | Issue lifecycle (validate→escalate→correct→verify→close) is static UI only | Phase I scope cut | Phases 4–5 (C) | lifecycle E2E |
| DEF-04 | **High** | Zero automated tests, lint, or CI | never added | Phase 0/1: Jest+Supertest+RTL+Playwright, GitHub Actions | gates green |
| DEF-05 | **Medium** | Worker role absent (3 of 4 roles) | Phase I scope cut | Phase 1 (A) | role-matrix tests |
| DEF-06 | **Medium** | Evidence falls back to worksite coords when geo missing — fabricates a location | controller default | reject when `geoTag` required (Decision D-2) | negative test |
| DEF-07 | **Medium** | `/uploads` served without authorization | static mount | authenticated download route (D-3) | authz test |
| DEF-08 | **Medium** | Upload validation is MIME+extension only (no signature sniffing) | Phase I scope | Phase 1 hardening (B) | malicious-file tests |
| DEF-09 | **Medium** | No pagination (`.limit(200)`), no rate limiting, no logout endpoint, no password change/reset, no user/workflow CRUD | Phase I scope | Phase 1 (A) | API tests |
| DEF-10 | **Low** | Dashboard shows dummy values (labelled); `Issue.timeline` unused; seeded evidence has no binaries | Phase I scope | Phases 4/6 | aggregate tests |
| DEF-11 | **Low** | No lockfiles; academic source docs (.docx/.pdf/.pptx) absent from repo | delivery gap | commit lockfiles post-merge; supply docs or confirm (D-5) | — |

No critical security defect was found in static review (uniform 401s, bcrypt, scoped queries,
no hash leakage, no committed secrets). Dynamic security testing is still required (§F).

## F. Remaining work & decisions for owner approval

**F1. Current project health:** Good. Phase I delivers authentication, jurisdiction/scheme
scoping, task assignment, per-scheme evidence capture, read-only configuration, and honest
static previews — roughly the "30% of final scope" the README claims. The remaining ~70%
(Modules 3-engine, 6–9 lifecycle, 11-chain, 12–17) is unstarted but the models already carry
the shapes Phase II needs, so no schema rewrite is expected.

**F2. Missing features (by module):** workflow engine + CRUD/versioning (M3), validation/issue/
escalation/corrective/verification/closure logic (M6–M9), real audit writer (M11), real
dashboards/reports/exports (M12–M13), notifications (M14), Worker portal (M15), offline queue
(M16), admin user/role management (M1/M17). Full register: RTM.

**F3. Technical / security / integration / database risks:**
*Technical:* hardcoded transitions will conflict with the engine unless refactored behind a
service (planned). *Security:* static uploads, MIME-only validation, no rate limiting, JWT in
localStorage (XSS exposure) — all addressable in Phase 1. *Integration:* merge is manual and
unexecuted; auto-wiring conventions must be preserved or B/C/D break silently. *Database:*
indexes are present and sensible; `AuditLog` lacks immutability guards; seed truncates demo
collections (safe only because it scopes by `isSynthetic`/`payload.demo`).

**F4. Responsibility allocation:** unchanged from §8; formalised in the architecture doc §3.

**F5. Roadmap & dependencies:** Phases 0–8 in the architecture doc §4. Critical path:
merge → test harness → workflow engine → audit writer → issue lifecycle → notifications/
reports → worker/offline → hardening/deploy. Member D's Phase II list (P2-01…F-10) is adopted
as the backlog and re-sequenced onto this path.

**F6. Quality-gate plan (§14):** per-merge gates (install, boot, build, unit, integration,
lint, no secrets, no broken imports, no unauthorized access) enforced by CI from Phase 1;
final gates (full regression, all RTM rows VERIFIED, lifecycle E2E, documented limitations)
before delivery. MongoDB-dependent tests use `mongodb-memory-server` so they run without a
local install.

**F7. Decisions needed (architecture doc §6):** D-1 merge strategy, D-2 coordinate fallback,
D-3 upload authorization, D-4 test stack, D-5 missing academic documents. **Recommendation:
approve all five as proposed, then execute Phase 0 (merge + baseline) in the next step.**

## G. Engineering verdict

**PASS WITH KNOWN NON-BLOCKING ISSUES.**

Phase I code is syntactically sound, architecturally coherent, honestly labelled, and safe to
build on. The BLOCKED/FAIL items (live-DB verification, automated tests) are environmental and
scope gaps, not defects in what exists. No critical test is being hidden; none is claimed.
**Next step on approval:** Phase 0 — perform the canonical merge, install the test harness,
and re-run the manual checklist + first automated suite against a real (in-memory) database.

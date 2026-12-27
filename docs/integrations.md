# Government-system integrations — status and plan

## Current status: simulated only (no live calls)

KarmaSetu does **not** call any government system today. Tasks carry
simulated cross-references (`externalRefs.nmmsRef`, `externalRefs.eShramRef`,
`externalRefs.misRef` on the Task model) so screens can show how a real
integration would surface, but no HTTP client, credential, or sync job is
bundled. This is deliberate: none of these systems offers a public
self-serve API for a college/demo deployment, and a fake client that
pretends to sync would be worse than an honest simulation.

| System | Field today | Live integration blocked on |
| --- | --- | --- |
| NMMS (National MGNREGA Management System) | `externalRefs.nmmsRef` (simulated) | Department-issued credentials, API specification, network allowlisting |
| e-Shram | `externalRefs.eShramRef` (simulated) | Data-sharing approval; worker personal data must never be sent without consent — see DPDP notes in `docs/deployment.md` |
| JJM / SBM-G MIS | `externalRefs.misRef` (simulated) | State MIS API access / reporting formats from the programme authority |

## What is needed before any live integration

1. **Authorisation:** an MoU or written approval from the programme
   authority naming KarmaSetu (or its deploying body) as an authorised
   consumer, with the permitted data sets.
2. **Credentials & endpoints:** base URLs, client certificates or API
   keys, rate limits, and the official API specification (request/response
   schemas, error codes, idempotency rules).
3. **Data-protection review:** which personal data leaves KarmaSetu, for
   what purpose, with what consent/notice. Worker-linked identifiers
   (e.g. e-Shram UAN) are personal data under the DPDP Act — a ground-up
   design, not a sync afterthought.
4. **Network:** egress allowlisting from the hosting environment and TLS
   verification against the government endpoints.

## Proposed adapter seam (when the above exists)

- New `server/services/integrations/` module per system exposing the same
  operations KarmaSetu already performs internally (task created, evidence
  submitted, task closed), implemented as an **outbox**: domain events are
  recorded locally first, then a leased worker (same pattern as the SLA
  monitor lease) delivers them idempotently using `externalRefs` as the
  idempotency keys.
- Configuration via environment only (never committed), e.g. proposed
  names: `NMMS_BASE_URL`, `NMMS_API_KEY`, `ESHRAM_BASE_URL`,
  `MIS_BASE_URL`. Do **not** add real values until an adapter consumes form.
- Every integration write keeps the local audit chain authoritative:
  external acknowledgements are recorded as audit payloads, never the
  other way round.

## Non-goals for now

No scraping of government portals, no shared/pooled credentials, no
sending of evidence photos or worker data to third parties, and no
"live sync" claims in UI or reports until a real, authorised adapter with
reconciliation reporting exists.

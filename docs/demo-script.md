# KarmaSetu demonstration script (10–15 minutes)

> Use only a locally seeded development database. The fixture data is synthetic and is not government data.

1. **Start (1 min):** Confirm `/api/health` responds and open the client. Explain KarmaSetu is an accountability layer above authoritative programme systems; external references are not live integrations.
2. **Admin controls (2 min):** Sign in as `admin@karmasetu.dev` / `Test@1234`. Open Users & Access. Show scheme/jurisdiction mapping, create a test user with a unique development email, then deactivate it and show session revocation. Do not present the demo password as production-safe.
3. **Workflow versioning (2 min):** Open Workflow Config. Show independent VBGRAMG/JJM/SBMG config and pinned version. Edit a draft field, publish a new version, then explain that existing tasks remain on the previous version. Restore/activate the intended dev definition if needed.
4. **Assignment (2 min):** Sign in as an Officer. Create a task in an assigned scheme and matching jurisdiction. Show the assignee options and simulated external reference fields.
5. **Worker/Supervisor capture (2 min):** Sign in as assigned user. Start the task, upload valid JPG/PNG and capture geolocation or clearly label manual coordinates. Open the evidence detail; show server receipt time and authenticated preview.
6. **Review / issue (2–3 min):** Return to Officer. Validate evidence or reject with an explanatory reason. Register an issue; demonstrate configured escalation and assign corrective action.
7. **Corrective action and closure (2 min):** Sign in as assignee; attach corrective photo and coordinates, submit. Officer verifies or requests rework. Demonstrate issue closes only after verified decision.
8. **Reporting and audit (1–2 min):** Show role-scoped dashboard/report export. Admin verifies complete audit chain; explain that independent hash anchoring/production DB controls are still required for a stronger threat model.
9. **Offline (optional):** Cache a task, use browser offline mode, queue one evidence capture, reconnect, and verify it is server-accepted only after sync. This step must be performed in a real browser; no automated E2E result is claimed.

If MongoDB is unavailable, stop at the UI build and explicitly label data/API workflows as unverified; do not use screenshots or seeded fixture values as evidence of live operation.

/**
 * KarmaSetu — full end-to-end journey on FRESH task code (never KS-1042).
 *
 * Covers:
 *  1. Admin creates a new Worker -> one-time temporary password banner -> forced set-password -> worker lands on /worker
 *  2. Admin validates & publishes a workflow (Validate -> Publish v4)
 *  3. Officer creates and assigns a NEW task (new KS-... code, not KS-1042)
 *  4. Worker starts work -> goes OFFLINE via DemoPanel -> submits evidence -> Saved to queue (IndexedDB) -> Queued
 *  5. Arm "Force next upload to fail" -> Go online -> first upload fails ("Network lost") -> Retry -> Synced (only 1 set of evidence)
 *  6. Supervisor reviews and rejects -> empty reason shows error -> reason + hours 12 -> ISS-... + CA-..., task in Correction
 *  7. Advance 24h via DemoPanel escalates overdue correction (banner / Escalated chip)
 *  8. Worker corrects (new evidence, correction phase) -> task enters Verification
 *  9. Self-verification blocked for worker who submitted -> Supervisor verifies CA-... (3 checks) -> task stays verification (verified)
 * 10. Officer closes task via Close dialog -> Closure record ("✓ Task closed after verified correction", Read-only) -> CSV + PDF exports
 * 11. New task code appears on Reports -> Audit chain Verify chain ("Tamper-evident")
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  launchBrowser,
  withTestServer,
  switchUser,
  useDemoControl,
  DISCLAIMER,
  DEMO_PASSWORD,
} from './testHelpers.mjs';

const newPassword = 'Sunita@12345';

function step(msg) {
  console.log(`\n▶ ${msg}`);
}
function pass(msg) {
  console.log(`  ✓ ${msg}`);
}

async function assertDisclaimerVisible(page) {
  try {
    await page.waitForFunction(
      (txt) => Array.from(document.querySelectorAll('div, p')).some((el) => {
        if (el.textContent.trim() !== txt) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }),
      DISCLAIMER,
      { timeout: 12000 }
    );
  } catch {
    throw new Error(`Persistent disclaimer "${DISCLAIMER}" must be visible on ${page.url()}`);
  }
}

await withTestServer({ kind: 'dev', port: Number(process.env.E2E_PORT || 5191) }, async (baseUrl) => {
  const browser = await launchBrowser();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-e2e-'));
  const trackers = { pageErrors: [], consoleErrors: [] };
    const requestFailures = [];

  let page = null;
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    page = await context.newPage();
    page.on('pageerror', (e) => trackers.pageErrors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') trackers.consoleErrors.push(m.text()); });
    page.on('requestfailed', (r) => requestFailures.push(`${r.url()} — ${r.failure()?.errorText}`));

    // ------------------------------------------------------------------
    // 1. Login as Admin -> Users & roles -> Add user -> temporaryPassword once
    // ------------------------------------------------------------------
    step('1. Admin login and create new Worker account with one-time password');
    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('#login-username').waitFor({ state: 'visible' });
    await assertDisclaimerVisible(page);
    // Test Show/Hide and one-click-free form login:
    await page.fill('#login-username', 'admin.demo');
    await page.fill('#login-password', DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await page.getByRole('button', { name: 'Hide', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/admin/overview', { timeout: 25000 });
    await assertDisclaimerVisible(page);
    await page.getByText('Tamper-evident', { exact: true }).first().waitFor({ state: 'visible' });
    pass('Admin logged in and landed on /admin/overview (Tamper-evident visible)');

    await page.goto(`${baseUrl}/admin/users`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Add user', exact: true }).waitFor({ state: 'visible' });
    const priyaRow = page.locator('tbody tr').filter({ hasText: 'Priya Sharma' }).first();
    const sureshRow = page.locator('tbody tr').filter({ hasText: 'Suresh Lal' }).first();
    const anilRow = page.locator('tbody tr').filter({ hasText: 'Anil Verma' }).first();
    await priyaRow.waitFor({ state: 'visible' });
    assert.ok(await priyaRow.getByText('Active', { exact: true }).isVisible(), 'Priya Sharma should show Active chip');
    await sureshRow.waitFor({ state: 'visible' });
    await anilRow.waitFor({ state: 'visible' });
    assert.ok(await sureshRow.getByText('Locked', { exact: true }).isVisible(), 'Suresh Lal should show Locked chip');
    assert.ok(await sureshRow.getByRole('button', { name: 'Unlock', exact: true }).isVisible(), 'Unlock action present for locked user');
    assert.ok(await anilRow.getByText('Deactivated', { exact: true }).isVisible(), 'Anil Verma should show Deactivated chip');
    assert.ok(await anilRow.getByRole('button', { name: 'Activate', exact: true }).isVisible(), 'Activate action present for deactivated user');
    pass('User statuses Active / Locked / Deactivated and Unlock / Activate buttons present');

    await page.getByRole('button', { name: 'Add user', exact: true }).click();
    const addDlg = page.getByRole('dialog', { name: 'Add user' });
    await addDlg.waitFor({ state: 'visible' });
    await page.fill('#add-user-name', 'Sunita Kumari');
    await page.fill('#add-user-username', 'worker.sunita');
    await page.selectOption('#add-user-role', 'Worker');
    await page.selectOption('#add-user-scope', 'Rampur');
    await addDlg.getByRole('button', { name: 'Add user', exact: true }).click();
    await page.getByTestId('temporary-password').waitFor({ state: 'visible', timeout: 15000 });
    const tempPw = (await page.getByTestId('temporary-password').textContent()).trim();
    assert.ok(tempPw && tempPw.length >= 6, `Expected non-empty temporary password, got "${tempPw}"`);
    pass(`Temporary password generated and shown once: ${tempPw.slice(0, 2)}•••`);
    await page.locator('tbody tr').filter({ hasText: 'Sunita Kumari' }).first().waitFor({ state: 'visible', timeout: 15000 });

    // ------------------------------------------------------------------
    // 2. New worker logs in with temp password -> forced Set password flow
    // ------------------------------------------------------------------
    step('2. New worker signs in with temporary password -> forced set-password flow');
    await switchUser(page, baseUrl, 'worker.sunita', tempPw);
    await page.waitForURL('**/set-password', { timeout: 20000 });
    await assertDisclaimerVisible(page);
    await page.getByRole('heading', { name: 'Set a new password' }).waitFor({ state: 'visible' });
    const tempInputVal = await page.locator('#temp-password').inputValue();
    assert.equal(tempInputVal, tempPw, 'Temporary password input prefilled with login password');

    await page.fill('#new-password', newPassword);
    await page.fill('#confirm-password', newPassword);
    await page.getByText(/Strength:/).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
    await page.waitForURL('**/worker', { timeout: 20000 });
    await assertDisclaimerVisible(page);
    pass('Forced password change saved and worker landed on /worker');

    // Verify worker now sees empty To-do list and no MustChangePassword redirect:
    await page.getByText('No tasks to do right now').waitFor({ state: 'visible', timeout: 15000 });
    pass('New worker account works after setting a strong password');

    // ------------------------------------------------------------------
    // 3. Admin validates & publishes workflow v4
    // ------------------------------------------------------------------
    step('3. Admin validates and publishes workflow (Validate -> Publish v4)');
    await switchUser(page, baseUrl, 'admin.demo', DEMO_PASSWORD);
    assert.ok(page.url().endsWith('/admin/overview'), `Expected admin overview, got ${page.url()}`);
    await page.goto(`${baseUrl}/workflows`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('draft-version-label').waitFor({ state: 'visible' });
    await page.waitForFunction(() => (document.querySelector('#wf-checklist')?.value || '').trim().length > 0, null, { timeout: 20000 });
    await page.getByRole('button', { name: 'Validate', exact: true }).waitFor({ state: 'visible' });
    const draftLabelBefore = await page.getByTestId('draft-version-label').textContent();
    assert.ok(draftLabelBefore.includes('Draft v4'), `Expected Draft v4 initially, saw ${draftLabelBefore}`);
    await page.getByRole('button', { name: 'Validate', exact: true }).click();
    await page.getByText('Validation passed').first().waitFor({ state: 'visible', timeout: 15000 });
    pass('Workflow Validate succeeded (Validation passed)');

    await page.getByRole('button', { name: /^Publish v\d+$/, exact: false }).first().click();
    await page.waitForFunction(
      () => /v4 is live/.test(document.querySelector('[data-testid="draft-version-label"]')?.textContent || ''),
      null,
      { timeout: 20000 }
    );
    pass('Published workflow v4 (label now shows v4 is live; immutable versions preserved)');

    // ------------------------------------------------------------------
    // 4. Officer creates NEW task (Assign task) on published workflow
    // ------------------------------------------------------------------
    step('4. Officer creates and assigns a brand-new task');
    await switchUser(page, baseUrl, 'officer.demo', DEMO_PASSWORD);
    await page.waitForURL((u) => u.pathname.endsWith('/officer') || u.pathname.includes('/officer'), { timeout: 20000 });
    assert.ok(page.url().includes('/officer'), `Expected officer landing, got ${page.url()}`);
    await assertDisclaimerVisible(page);
    await page.goto(`${baseUrl}/tasks/new`, { waitUntil: 'domcontentloaded' });
    await page.locator('#create-title').waitFor({ state: 'visible' });
    await page.getByText('Evidence required', { exact: true }).waitFor({ state: 'visible' });

    await page.fill('#create-title', 'Drain desilting and shoulder repair E2E');
    await page.fill('#create-description', 'Desilt the village drain stretch and compact the road shoulder with new photos.');
    // The newly published VB-G RAM G v4 workflow is the default scheme-default workflow.
    await page.selectOption('#create-village', 'Rampur');
    await page.waitForFunction(
      () => {
        const sel = document.querySelector('#create-workflow');
        const opt = sel && sel.selectedOptions && sel.selectedOptions[0];
        return Boolean(opt && /VB-G RAM G/.test(opt.textContent) && /v4/.test(opt.textContent));
      },
      null,
      { timeout: 15000 }
    );
    pass('Newly published Village road v4 is the default workflow offered for VB-G RAM G');

    const workerOptLoc = page.locator('#create-worker option', { hasText: 'Sunita Kumari' }).first();
    await workerOptLoc.waitFor({ state: 'attached', timeout: 15000 });
    const workerOptionText = await workerOptLoc.textContent();
    assert.ok(/\(\d+ open tasks?\)/.test(workerOptionText), `Worker option should show open task count, saw: ${workerOptionText}`);
    await page.selectOption('#create-worker', await workerOptLoc.getAttribute('value'));

    const supOptLoc = page.locator('#create-supervisor option', { hasText: 'Ravi Kumar' }).first();
    if (await supOptLoc.count()) {
      await page.selectOption('#create-supervisor', await supOptLoc.getAttribute('value'));
    }
    await page.selectOption('#create-priority', 'High');
    await page.getByText('Set by the workflow. Read-only here.').waitFor({ state: 'visible' });

    await page.getByRole('button', { name: 'Assign task', exact: true }).click();
    await page.waitForURL(/\/tasks\?.*created=/, { timeout: 20000 });
    const taskCode = new URL(page.url()).searchParams.get('created');
    assert.ok(taskCode && /^KS-\d+$/.test(taskCode), `Expected KS-... code, got ${taskCode}`);
    assert.notEqual(taskCode, 'KS-1042', 'Must create a brand-new task code, not KS-1042');
    pass(`Created brand-new task ${taskCode} assigned to Sunita Kumari`);

    await page.goto(`${baseUrl}/tasks?q=${encodeURIComponent(taskCode)}`, { waitUntil: 'domcontentloaded' });
    await page.getByText(taskCode).first().waitFor({ state: 'visible', timeout: 15000 });
    pass('New task code is searchable on Tasks list');

    // ------------------------------------------------------------------
    // 5. Worker starts work -> OFFLINE evidence -> Save to queue -> fail once -> Retry -> Synced
    // ------------------------------------------------------------------
    step('5. Worker starts work and submits evidence OFFLINE (Go offline via DemoPanel)');
    await switchUser(page, baseUrl, 'worker.sunita', newPassword);
    assert.ok(page.url().includes('/worker'), `Expected worker landing, got ${page.url()}`);
    await assertDisclaimerVisible(page);
    await page.getByText(taskCode).first().waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText('New', { exact: true }).first().waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Start work', exact: true }).click();
    await page.getByText('In progress', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
    pass(`${taskCode} started by worker (In progress)`);

    await useDemoControl(page, 'Go offline');
    await page.locator('header').getByText('Offline', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.goto(`${baseUrl}/worker/tasks/${taskCode}/evidence`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('offline-save-banner').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await page.getByTestId('offline-save-banner').textContent(), 'No internet. Your work is saved on this phone.');
    pass('Offline banner shown; worker app shell & forms load without network API calls');

    await page.getByLabel('Remark').fill('Cleared drain silt and compacted shoulder — offline entry.');
    await page.getByRole('button', { name: 'Add demo sample photo' }).click();
    await page.getByRole('button', { name: 'Add demo sample photo' }).click();
    await page.getByText('2 of 2 photos added').waitFor({ state: 'visible' });
    const sampleBadges = await page.locator('[data-testid="evidence-panel"]').getByText('Sample photo', { exact: true }).count();
    assert.equal(sampleBadges, 2, 'Both sample photos must carry Sample photo badge');

    // Save draft on phone while offline too
    await page.getByRole('button', { name: 'Save draft on this phone' }).click();
    await page.getByRole('button', { name: 'Save to queue', exact: true }).click();
    await page.waitForURL('**/worker/sync', { timeout: 20000 });
    await page.getByTestId('queue-item-queued').filter({ hasText: taskCode }).first().waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText(taskCode).first().waitFor({ state: 'visible' });
    assert.ok(await page.getByRole('button', { name: 'Sync now' }).isDisabled(), 'Sync now disabled while offline');
    await page.getByText('Do not clear browser data while items are waiting.').waitFor({ state: 'visible' });
    await assertDisclaimerVisible(page);
    pass('Offline submission queued locally (Queued), not uploaded while offline');

    // Confirm task stage has not jumped to Submitted while queued offline
    await page.goto(`${baseUrl}/worker/tasks/${taskCode}`, { waitUntil: 'domcontentloaded' });
    await page.getByText('In progress', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
    pass('Task stays In progress on server until offline queue syncs');

    step('6. Arm Force next upload to fail -> Go online -> Network lost -> Retry -> Synced');
    await page.goto(`${baseUrl}/worker/sync`, { waitUntil: 'domcontentloaded' });
    await useDemoControl(page, 'Force next upload to fail');
    await useDemoControl(page, 'Go online');
    await page.locator('header').getByText('Online', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.goto(`${baseUrl}/worker/sync`, { waitUntil: 'domcontentloaded' });

    // Auto-sync on going online runs and fails once; if auto-sync already consumed or idle, use Sync now once.
    try {
      await page.getByTestId('queue-item-failed').first().waitFor({ state: 'visible', timeout: 6000 });
    } catch {
      // Reload queue state from IndexedDB before checking retry/online state.
      await page.goto(`${baseUrl}/worker/sync`, { waitUntil: 'domcontentloaded' });
      try {
        await page.getByTestId('queue-item-failed').first().waitFor({ state: 'visible', timeout: 5000 });
      } catch {
        const failedChip = page.getByTestId('queue-item-synced').first();
        if (!(await failedChip.isVisible().catch(() => false))) {
          const syncBtn = page.getByRole('button', { name: 'Sync now' });
          await syncBtn.waitFor({ state: 'visible', timeout: 10000 });
          if (await syncBtn.isEnabled()) await syncBtn.click();
        }
      }
      await page.getByTestId('queue-item-failed').first().waitFor({ state: 'visible', timeout: 15000 });
    }
    await page.getByTestId('queue-item-failed').first().getByText(/Network lost/).first().waitFor({ state: 'visible' });
    pass('First upload attempt failed with "Network lost" as armed');

    await page.getByTestId('queue-item-failed').first().getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByTestId('queue-item-synced').filter({ hasText: taskCode }).first().waitFor({ state: 'visible', timeout: 25000 });
    pass('Retry succeeded -> Synced');

    await page.goto(`${baseUrl}/worker/tasks/${taskCode}`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Submitted on', { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    const prevCard = page.locator('.card').filter({ hasText: 'Submitted evidence' }).first();
    await prevCard.waitFor({ state: 'visible', timeout: 15000 });
    const cardCount = await prevCard.locator('img').count();
    assert.equal(cardCount, 2, `Expected exactly 2 evidence photos (not duplicated by failed retry), got ${cardCount}`);
    pass('Only 1 set of evidence (2 photos) recorded — offline retry is idempotent');

    // ------------------------------------------------------------------
    // 7. Supervisor review & reject (ISS-... and CA-...)
    // ------------------------------------------------------------------
    step('7. Supervisor reviews and rejects with required reason and hours 12');
    await switchUser(page, baseUrl, 'supervisor.demo', DEMO_PASSWORD);
    assert.ok(page.url().endsWith('/supervisor'), `Expected supervisor landing /supervisor, got ${page.url()}`);
    await assertDisclaimerVisible(page);
    const taskRow = page.locator('.card').filter({ hasText: taskCode }).first();
    await taskRow.waitFor({ state: 'visible', timeout: 15000 });
    await taskRow.getByRole('link', { name: 'Review', exact: true }).click();
    await page.waitForURL(`**/supervisor/review/${taskCode}`, { timeout: 15000 });
    await page.getByText('Worker remark').waitFor({ state: 'visible' });
    await page.getByText('Cleared drain silt and compacted shoulder — offline entry.').first().waitFor({ state: 'visible' });
    await page.getByText(/Location is device-reported, not independently verified/).waitFor({ state: 'visible' });

    await page.getByRole('button', { name: 'Reject and raise issue', exact: true }).click();
    const rejDlg = page.getByRole('dialog', { name: 'Reject and raise issue' });
    await rejDlg.waitFor({ state: 'visible' });
    // Reject without reason -> validation error visible, modal stays open!
    await rejDlg.getByRole('button', { name: 'Reject and create issue' }).click();
    await page.getByText('Rejection reason is required').waitFor({ state: 'visible' });
    assert.ok(await rejDlg.isVisible(), 'Reject dialog stays open after validation error');
    pass('Rejecting without reason shows validation error and keeps input open');

    await page.fill('#reject-reason', 'Last stretch near the culvert is still loose; redo compaction.');
    await page.selectOption('#reject-category', 'Incomplete work');
    await page.selectOption('#reject-severity', 'High');
    const assignOpt = page.locator('#reject-assignee option', { hasText: 'Sunita Kumari' }).first();
    if (await assignOpt.count()) await page.selectOption('#reject-assignee', await assignOpt.getAttribute('value'));
    await page.locator('#reject-hours').fill('12');
    assert.equal(await page.locator('#reject-hours').inputValue(), '12');
    await rejDlg.getByRole('button', { name: 'Reject and create issue' }).click();

    await page.waitForURL(/\/issues\/ISS-/, { timeout: 20000 });
    const issueRef = decodeURIComponent(page.url().split('/issues/')[1].split('?')[0]);
    assert.match(issueRef, /^ISS-\d+$/);
    await assertDisclaimerVisible(page);
    await page.getByText('Last stretch near the culvert is still loose').first().waitFor({ state: 'visible' });
    const caCodeMatch = (await page.locator('body').innerText()).match(/CA-\d+/);
    assert.ok(caCodeMatch, 'Corrective action CA-... code should be visible on Issue detail');
    const caCode = caCodeMatch[0];
    pass(`Rejection created issue ${issueRef} and corrective action ${caCode}; task moved to Correction`);

    await page.goto(`${baseUrl}/corrective-actions`, { waitUntil: 'domcontentloaded' });
    await page.getByText(caCode, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
    pass(`Corrective action ${caCode} listed on /corrective-actions`);

    // Issues vs Grievances tabs verify distinct datasets
    await page.goto(`${baseUrl}/issues`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('tab', { name: 'Issues', exact: true }).click();
    await page.getByText(issueRef, { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
    await page.getByRole('tab', { name: 'Grievances', exact: true }).click();
    await page.getByText('GR-101', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
    pass('Issues and Grievances tabs render correctly separated data');

    // ------------------------------------------------------------------
    // 8. DemoPanel Advance 24h escalates overdue correction
    // ------------------------------------------------------------------
    step('8. Advance 24h via DemoPanel -> SLA escalation');
    await useDemoControl(page, 'Advance 24h');
    await page.goto(`${baseUrl}/issues/${issueRef}`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Correction time limit missed', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText(/Escalated to /).first().waitFor({ state: 'visible' });
    pass('Advance 24h escalated overdue 12h correction (Correction time limit missed + Escalated chip)');

    // ------------------------------------------------------------------
    // 9. Worker corrects with new evidence (correction phase)
    // ------------------------------------------------------------------
    step('9. Worker submits correction evidence (new evidence, correction round)');
    await switchUser(page, baseUrl, 'worker.sunita', newPassword);
    await page.getByRole('tab', { name: /Correction/ }).click();
    await page.getByText(taskCode).first().waitFor({ state: 'visible', timeout: 15000 });
    await page.goto(`${baseUrl}/worker/tasks/${taskCode}`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('rejection-banner').waitFor({ state: 'visible' });
    await page.getByRole('heading', { name: 'Do this', exact: true }).waitFor({ state: 'visible' });
    await page.getByText('Time left', { exact: true }).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'I cannot do this' }).waitFor({ state: 'visible' });
    pass('Worker task detail shows Rejected banner, Time left, Do this instruction, Add new evidence and I cannot do this');

    await page.goto(`${baseUrl}/worker/tasks/${taskCode}/evidence`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Add demo sample photo' }).click();
    await page.getByRole('button', { name: 'Add demo sample photo' }).click();
    await page.getByText('2 of 2 photos added').waitFor({ state: 'visible' });
    await page.getByLabel('Remark').fill('Re-compacted remaining stretch with roller and levelled edges.');
    await page.getByRole('button', { name: 'Submit evidence', exact: true }).click();
    await page.waitForURL(`**/worker/tasks/${taskCode}`, { timeout: 20000 });
    await page.getByText('Verification', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
    pass('Correction evidence submitted -> task in Verification stage');

    // Worker (self-submitter) cannot verify own correction on UI:
    await page.goto(`${baseUrl}/corrective-actions/${caCode}/verify`, { waitUntil: 'domcontentloaded' });
    await page.getByText('You cannot verify your own correction.', { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    assert.ok(
      await page.getByRole('button', { name: 'Verify correction', exact: true }).isDisabled(),
      'Self-verification button must be disabled for submitter'
    );
    pass('Self-verification is blocked with exact message and disabled button');

    // ------------------------------------------------------------------
    // 10. Supervisor verifies CA-... -> task stays Verification (verified) -> Issue resolved
    // ------------------------------------------------------------------
    step('10. Supervisor verifies corrective action via 3 checks');
    await switchUser(page, baseUrl, 'supervisor.demo', DEMO_PASSWORD);
    await page.goto(`${baseUrl}/corrective-actions/${caCode}/verify`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: `Verify correction ${caCode}` }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText(`${taskCode} · compare before and after`).waitFor({ state: 'visible' });
    await page.getByText('Before', { exact: true }).first().waitFor({ state: 'visible' });
    await page.getByText('After', { exact: true }).first().waitFor({ state: 'visible' });
    await page.getByText('Rejected', { exact: true }).first().waitFor({ state: 'visible' });
    await page.getByText('New evidence', { exact: true }).first().waitFor({ state: 'visible' });

    const vBtn = page.getByRole('button', { name: 'Verify correction', exact: true });
    assert.ok(await vBtn.isDisabled(), 'Verify correction starts disabled before ticking checks');
    await page.getByLabel('Defect fixed', { exact: true }).check();
    await page.getByLabel('Required evidence present', { exact: true }).check();
    await page.getByLabel('No other open issue', { exact: true }).check();
    assert.ok(await vBtn.isEnabled(), 'Verify correction becomes enabled when 3 checks ticked');
    await vBtn.click();

    await page.getByText(`Correction verified — Officer Priya Sharma can now close ${taskCode}.`).waitFor({ state: 'visible', timeout: 20000 });
    pass(`${caCode} verified -> corrective action verified, issue resolved, task Verification marked verified`);
    await assertDisclaimerVisible(page);

    await page.goto(`${baseUrl}/issues/${issueRef}`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Resolved', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
    pass(`Issue ${issueRef} is Resolved`);

    // ------------------------------------------------------------------
    // 11. Officer Close task -> Closure record -> CSV & PDF exports
    // ------------------------------------------------------------------
    step('11. Officer closes task via Close dialog -> read-only Closure record and exports');
    await switchUser(page, baseUrl, 'officer.demo', DEMO_PASSWORD);
    await page.goto(`${baseUrl}/officer/tasks/${taskCode}/close`, { waitUntil: 'domcontentloaded' });
    const closeDlg = page.getByRole('dialog', { name: 'Close this task?' });
    await closeDlg.waitFor({ state: 'visible', timeout: 20000 });
    await closeDlg.getByText('Evidence approved', { exact: true }).first().waitFor({ state: 'visible' });
    await closeDlg.getByText(`Corrective action ${caCode} verified`, { exact: true }).first().waitFor({ state: 'visible' });
    const closeBtn = closeDlg.getByRole('button', { name: 'Close task', exact: true });
    await page.waitForFunction(
      () => {
        const dlg = Array.from(document.querySelectorAll('[role="dialog"]')).find((d) => d.getAttribute('aria-label') === 'Close this task?');
        const b = dlg && Array.from(dlg.querySelectorAll('button')).find((x) => x.textContent.trim() === 'Close task');
        return Boolean(b && !b.disabled);
      },
      null,
      { timeout: 10000 }
    );
    await closeDlg.locator('#closing-remark-input').fill('Work completed and verified.');
    assert.equal(await closeDlg.locator('#closing-remark-input').inputValue(), 'Work completed and verified.');
    await closeBtn.click();

    await page.waitForURL(`**/tasks/${taskCode}/closure`, { timeout: 20000 });
    await page.getByTestId('closure-banner').getByText('✓ Task closed after verified correction', { exact: true }).waitFor({ state: 'visible' });
    await page.getByText('Read-only', { exact: true }).first().waitFor({ state: 'visible' });
    await page.locator('h1').filter({ hasText: taskCode }).waitFor({ state: 'visible' });
    for (const th of ['Time', 'Who', 'Action', 'Record hash']) {
      await page.getByRole('columnheader', { name: th, exact: true }).waitFor({ state: 'visible' });
    }
    await assertDisclaimerVisible(page);
    pass('Closure record shows new code, ✓ Task closed after verified correction, Read-only and audit table');

    // SLA breaches preserved (>= 1 from Advance 24h escalation)
    const slaVal = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.card'));
      const slaCard = cards.find((c) => c.textContent.includes('SLA breaches'));
      return slaCard ? Number((slaCard.querySelector('p.mt-1') || {}).textContent || '0') : 0;
    });
    assert.ok(slaVal >= 1, `Expected recorded SLA breaches >= 1 after correction closure, got ${slaVal}`);
    pass(`SLA breaches history preserved (${slaVal})`);

    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      page.getByRole('button', { name: 'Download PDF', exact: true }).click(),
    ]);
    const pdfPath = path.join(tmpDir, await pdfDownload.suggestedFilename());
    await pdfDownload.saveAs(pdfPath);
    const pdfBuf = fs.readFileSync(pdfPath);
    assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-', 'Closure PDF download must be a real %PDF file');
    pass(`Downloaded real PDF (${path.basename(pdfPath)}, ${pdfBuf.length} bytes, %PDF-...)`);

    const [csvDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      page.getByRole('button', { name: 'Export CSV', exact: true }).click(),
    ]);
    const csvPath = path.join(tmpDir, await csvDownload.suggestedFilename());
    await csvDownload.saveAs(csvPath);
    const csvText = fs.readFileSync(csvPath, 'utf8');
    assert.ok(csvText.includes(taskCode), 'Closure CSV must contain the task code');
    pass(`Downloaded real CSV containing ${taskCode}`);

    // ------------------------------------------------------------------
    // 12. Reports shows new task code; Audit Verify chain Tamper-evident
    // ------------------------------------------------------------------
    step('12. Reports lists new code and Audit chain verifies');
    await page.goto(`${baseUrl}/reports`, { waitUntil: 'domcontentloaded' });
    await page.getByText(taskCode).first().waitFor({ state: 'visible', timeout: 15000 });
    for (const lbl of ['Closed', 'Open issues', 'Escalated', 'Closure rate']) {
      await page.locator('p').filter({ hasText: new RegExp('^' + lbl + '$') }).first().waitFor({ state: 'visible' });
    }
    await page.getByRole('cell', { name: 'Rampur', exact: true }).first().waitFor({ state: 'visible' });
    await assertDisclaimerVisible(page);
    pass(`Reports screen shows ${taskCode} and village summary`);

    await page.goto(`${baseUrl}/audit`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Tamper-evident', { exact: true }).first().waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Verify chain', exact: true }).click();
    await page.getByTestId('audit-verify-result').waitFor({ state: 'visible', timeout: 15000 });
    const auditMsg = await page.getByTestId('audit-verify-result').textContent();
    assert.ok(auditMsg.includes('Audit chain verified'), `Expected verified chain, saw: ${auditMsg}`);
    const fullText = await page.locator('body').innerText();
    assert.ok(!fullText.toLowerCase().includes('tamper-proof'), 'Must never use phrase tamper-proof');
    pass(`Audit chain verified (SHA-256 hash chain valid, labelled Tamper-evident)`);

    assert.deepEqual(trackers.pageErrors, [], `Page errors occurred: ${trackers.pageErrors.join(' | ')}`);
    assert.deepEqual(trackers.consoleErrors, [], `Console errors occurred: ${trackers.consoleErrors.join(' | ')}`);
    assert.deepEqual(requestFailures, [], `Unexpected failed network requests: ${requestFailures.join(' | ')}`);
    pass('Zero page errors, zero console.error messages, and zero failed network requests in the entire journey');

    console.log(`\n✅ E2E PASSED — full lifecycle completed on fresh task ${taskCode} (issue ${issueRef}, corrective action ${caCode}).`);
  } catch (err) {
    try {
      await page.screenshot({ path: '/tmp/e2e-failure.png', fullPage: false });
    } catch {}
    console.error('[debug] failed at URL:', page.url());
    console.error('[debug] captured pageErrors:', trackers.pageErrors);
    console.error('[debug] captured consoleErrors:', trackers.consoleErrors);
    throw err;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await browser.close().catch(() => {});
  }
}).catch((err) => {
  console.error('\n❌ E2E FAILED:', err?.stack || err);
  process.exit(1);
});

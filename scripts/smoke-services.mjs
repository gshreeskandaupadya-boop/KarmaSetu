import { createRequire } from 'module';
const require = createRequire('/home/user/Y_is_this_project/package.json');
const { chromium } = require('playwright-core');

const browser = await chromium.launch({
  executablePath: '/tmp/ks-browser/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
  env: {
    ...process.env,
    LD_LIBRARY_PATH: [
      '/tmp/ks-browser/al2023-libs/lib',
      '/tmp/ks-browser',
      '/tmp/al2023-libs/lib',
      process.env.LD_LIBRARY_PATH || '',
    ].filter(Boolean).join(':'),
  },
});
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error') console.log('BROWSER CONSOLE ERR:', m.text()); });
page.on('pageerror', e => console.log('PAGEERROR:', e.message));

await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });

const results = await page.evaluate(async () => {
  const log = [];
  const ok = (name, cond, extra = '') => {
    log.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
    if (!cond) throw new Error('Assertion failed: ' + name + ' ' + extra);
  };
  const load = async (p) => import(p);
  const authService = (await load('/src/member-a/services/authService.js')).default;
  const userService = (await load('/src/member-a/services/userService.js')).default;
  const workflowService = (await load('/src/member-a/services/workflowService.js')).default;
  const taskService = (await load('/src/member-b/services/taskService.js')).default;
  const evidenceService = (await load('/src/member-b/services/evidenceService.js')).default;
  const issueService = (await load('/src/member-c/services/issueService.js')).default;
  const reportService = (await load('/src/member-d/services/reportService.js')).default;
  const notificationService = (await load('/src/member-d/services/notificationService.js')).default;
  const auditService = (await load('/src/member-d/services/auditService.js')).default;

  try {
    // Wrong login once on throwaway username
    try {
      await authService.login('nobody.test', 'Wrong123');
      ok('wrong login throws', false);
    } catch (e) {
      ok('wrong login 401 attempts left', e.status === 401 && e.message.includes('attempts left'), e.message);
    }

    const adminLogin = await authService.login('ADMIN.DEMO', 'Demo@12345');
    ok('admin login case-insensitive', adminLogin.user.role === 'Admin');
    const chain0 = await auditService.verifyChain();
    ok('initial audit chain valid', chain0.valid === true, JSON.stringify(chain0));

    // Users
    const createdU = await userService.createUser({ name: 'Test User One', username: 'test.user1', role: 'Worker', villages: ['Sitapur'] });
    ok('create user returns temp password & mustChangePassword', Boolean(createdU.temporaryPassword) && createdU.user.mustChangePassword === true, createdU.temporaryPassword);
    try {
      await userService.createUser({ name: 'Dup User', username: 'test.user1', role: 'Worker' });
      ok('duplicate username conflict', false);
    } catch (e) {
      ok('duplicate username conflict 409', e.status === 409);
    }

    // Login as new user -> forced password
    await authService.login('test.user1', createdU.temporaryPassword);
    try {
      await authService.setNewPassword({ temporaryPassword: createdU.temporaryPassword, newPassword: 'short' });
      ok('weak password rejected', false);
    } catch (e) {
      ok('weak password rejected 422', e.status === 422, JSON.stringify(e.fieldErrors));
    }
    const pwRes = await authService.setNewPassword({ temporaryPassword: createdU.temporaryPassword, newPassword: 'College#2026New' });
    ok('strong password accepted & flag cleared', pwRes.user.mustChangePassword === false);
    await authService.logout();

    // Re-login admin -> builder
    await authService.login('admin.demo', 'Demo@12345');
    const bs0 = await workflowService.getBuilderState();
    log.push(`INFO builder initial: draft v${bs0.workflow.version}, live v${bs0.liveVersion}, hasDraft=${bs0.hasDraft}, evidenceSummary=${bs0.workflow.evidenceRules?.minPhotos}`);
    const val = await workflowService.validateWorkflow(bs0.workflow);
    ok('validate draft valid', val.valid === true, JSON.stringify(val.fieldErrors));
    const pub = await workflowService.publishWorkflow(bs0.workflow);
    ok('publish workflow version 4 published', pub.version === 4 && pub.status === 'published', `v${pub.version}`);
    const adminOv = await reportService.getOverviewSummary();
    ok('overview summary works', adminOv.cards.schemes === 3 && Array.isArray(adminOv.tasksByScheme) && adminOv.tasksByScheme.length === 3);
    await authService.logout();

    // Officer creates task
    await authService.login('officer.demo', 'Demo@12345');
    const workers = await userService.listUsers({ role: 'Worker' });
    const meena = workers.find((w) => w.username === 'worker.demo');
    const t1 = await taskService.createTask({
      title: 'E2E Demo Pothole Repair',
      description: 'Demo work order created by Officer Priya',
      schemeId: 'sch-vbgramg',
      village: 'Rampur',
      workerId: meena.id,
      supervisorId: 'u_supervisor',
      priority: 'High',
      dueDate: '2026-12-29',
      action: 'assign',
      latitude: 26.84,
      longitude: 80.94,
    });
    ok('create task assigned stage', t1.stage === 'assigned' && t1.code.startsWith('KS-'), `${t1.code} stage=${t1.stage}`);
    await authService.logout();

    // Worker: KS-1042 and new task
    await authService.login('worker.demo', 'Demo@12345');
    const startR = await taskService.startWork(t1.code);
    ok('start work -> in_progress', startR.stage === 'in_progress');
    const ks1042Start = await taskService.startWork('KS-1042');
    ok('KS-1042 start work', ks1042Start.stage === 'in_progress');

    // Submit initial offline on t1
    await taskService.setSimulatedOffline(true);
    const sPhotos = evidenceService.buildSamplePhotos(2, 'road-clean');
    const offRes = await evidenceService.submitEvidence({
      taskId: t1.code, phase: 'initial', photos: sPhotos, remark: 'Potholes filled and compacted',
      location: { lat: 26.84, lng: 80.94 },
    });
    ok('offline submit queued', offRes.queued === true && offRes.item.status === 'queued', offRes.item.id + ' photos=' + offRes.item.photoCount);
    const tDuringOffline = await taskService.getTask(t1.code);
    ok('offline read works & task still in_progress', tDuringOffline.task.stage === 'in_progress');

    // Go online -> auto sync
    await taskService.setSimulatedOffline(false);
    await new Promise(r => setTimeout(r, 2200));
    const qAfterAuto = await taskService.getQueue();
    const qItemAuto = qAfterAuto.find(q => q.taskId === t1.id || q.taskCode === t1.code);
    log.push(`INFO after auto-sync: item status=${qItemAuto?.status} taskStage=${(await taskService.getTask(t1.code)).task.stage}`);
    if (qItemAuto?.status !== 'synced') {
      const sRes = await taskService.syncNow();
      log.push('manual sync result ' + JSON.stringify({ synced: sRes.synced, failed: sRes.failed }));
    }
    const tAfterSync = await taskService.getTask(t1.code);
    ok('initial evidence synced -> task submitted', tAfterSync.task.stage === 'submitted' && tAfterSync.evidence.length === 2);
    await authService.logout();

    // Supervisor rejects
    await authService.login('supervisor.demo', 'Demo@12345');
    const queue = await taskService.listTasks({ reviewQueue: true });
    ok('review queue includes t1', queue.some(q => q.code === t1.code), queue.map(q=>q.code).join(','));
    try {
      await taskService.rejectReview(t1.code, { reason: '', category: 'Incomplete work', hours: 12 });
      ok('empty reason rejected 422', false);
    } catch (e) {
      ok('empty reason rejected 422', e.status === 422);
    }
    const rej = await taskService.rejectReview(t1.code, {
      reason: 'Half road left open', category: 'Incomplete work', severity: 'High', hours: 12, assigneeId: meena.id,
    });
    ok('reject creates issue ISS- and CA- and Correction', rej.issue.reference.startsWith('ISS-') && rej.correctiveAction.code.startsWith('CA-') && rej.task.stage === 'correction', `${rej.issue.reference} ${rej.correctiveAction.code}`);

    // Advance 24h -> escalates
    const adv1 = await taskService.advanceTime(24);
    const esc1 = await taskService.listEscalations();
    const myEsc1 = esc1.filter(e => e.taskId === t1.id);
    ok('advance 24h escalates rejected issue', myEsc1.length >= 1, `adv1.escalatedCount=${adv1.escalatedCount} myEsc=${myEsc1.length}`);
    const adv2 = await taskService.advanceTime(24);
    ok('second advance 24h creates 0 duplicate escalations', adv2.escalatedCount === 0, `adv2 count=${adv2.escalatedCount}`);
    await authService.logout();

    // Worker correction offline + failNextUpload + retry
    await authService.login('worker.demo', 'Demo@12345');
    await taskService.setSimulatedOffline(true);
    const cPhotos = evidenceService.buildSamplePhotos(2, 'road-clean');
    const cOff = await evidenceService.submitEvidence({
      taskId: t1.code, phase: 'correction', photos: cPhotos, remark: 'Remaining 20 m fixed and compacted',
      location: { lat: 26.84, lng: 80.94 },
    });
    ok('correction offline queued', cOff.queued === true);
    const myQid = cOff.item.id;
    await taskService.setFailNextUpload(true);
    await taskService.setSimulatedOffline(false);
    await new Promise(r => setTimeout(r, 2400));
    const qFail = (await taskService.getQueue()).find(q => q.id === myQid);
    log.push(`INFO after fail-next-upload reconnect: status=${qFail?.status} error=${qFail?.error} flags=${JSON.stringify(await taskService.getDemoState())}`);
    if (qFail.status !== 'failed') {
      // run sync now to trigger the failure flag
      await taskService.syncNow();
    }
    const qFail2 = (await taskService.getQueue()).find(q => q.id === myQid);
    ok('failNextUpload causes Failed + Network lost', qFail2.status === 'failed' && qFail2.error === 'Network lost', JSON.stringify(qFail2));
    const afterRetry = await taskService.retryQueueItem(myQid);
    ok('Retry works -> Synced and task verification', afterRetry.status === 'synced' && (await taskService.getTask(t1.code)).task.stage === 'verification');
    // Idempotency check: re-sync again -> evidence count stays 4
    await taskService.syncNow();
    const tVerif = await taskService.getTask(t1.code);
    ok('no duplicate evidence after multiple syncs', tVerif.evidence.length === 4, `ev count=${tVerif.evidence.length}`);

    // Role gating: worker cannot close or verify
    try {
      await taskService.closeTask(t1.code, { remark: 'close' });
      ok('worker cannot close (403)', false);
    } catch (e) { ok('worker cannot close (403)', e.status === 403); }
    try {
      await taskService.verifyCorrection(t1.code, { checks: { defectFixed: true, evidencePresent: true, noOtherOpenIssue: true } });
      ok('worker cannot verify (403)', false);
    } catch (e) { ok('worker cannot verify (403)', e.status === 403); }
    await authService.logout();

    // Supervisor verifies
    await authService.login('supervisor.demo', 'Demo@12345');
    const vb = await taskService.getVerification(t1.code);
    ok('verification bundle before/after & self flag', vb.beforeEvidence.length === 2 && vb.afterEvidence.length === 2 && vb.isSelf === false, `b=${vb.beforeEvidence.length} a=${vb.afterEvidence.length}`);
    const vr = await taskService.verifyCorrection(t1.code, {
      checks: { defectFixed: true, evidencePresent: true, noOtherOpenIssue: true },
    });
    ok('verifyCorrection sets verified/resolved & verification stage', vr.correctiveAction.status === 'verified' && vr.issue.status === 'resolved' && vr.task.verificationPassed === true);
    await authService.logout();

    // Officer closes
    await authService.login('officer.demo', 'Demo@12345');
    try {
      await taskService.closeTask('KS-1031', { remark: 'try' });
      ok('close blocked on correction task', false);
    } catch (e) {
      ok('close blocked on correction task 422 CLOSE_BLOCKED', e.status === 422 && e.code === 'CLOSE_BLOCKED');
    }
    const clCheck = await taskService.getCloseChecklist(t1.code);
    ok('close checklist canClose true', clCheck.canClose === true, JSON.stringify(clCheck));
    const closed = await taskService.closeTask(t1.code, { remark: 'Work completed and verified.' });
    ok('officer closes task', closed.stage === 'closed');
    const rec = await taskService.getClosureRecord(t1.code);
    log.push('INFO closure stats ' + JSON.stringify(rec.closure));
    ok('closure record verifiedCorrection true & breaches >= 1', rec.closure.verifiedCorrection === true && rec.closure.slaBreaches >= 1 && rec.timeline.length >= 5);

    const rep = await reportService.getReports({});
    ok('report contains closed new task & 3 villages', rep.tasks.some(t => t.code === t1.code) && rep.villages.length === 3);
    const csvBlob = await reportService.exportTasksCsv({});
    const csvTxt = await csvBlob.text();
    ok('CSV export has task code', csvTxt.includes(t1.code) && csvTxt.includes('Task ID'));
    const pdfBlob = await reportService.exportTasksPdf({});
    const pdfHead = await pdfBlob.slice(0, 8).text();
    const pdfFull = await pdfBlob.text();
    ok('PDF export starts %PDF- and has task code', pdfHead.startsWith('%PDF-') && pdfFull.includes(t1.code), pdfHead);
    const cPdf = await reportService.exportClosurePdf(t1.code);
    const cPdfTxt = await cPdf.text();
    ok('closure PDF valid %PDF and has code', cPdfTxt.startsWith('%PDF-') && cPdfTxt.includes(t1.code));

    // Grievance
    const gRes = await issueService.raiseGrievance({ taskId: 'KS-1047', category: 'Material shortage', reason: 'Sample grievance from test' });
    ok('grievance GR- ref created', gRes.issue.reference.startsWith('GR-') && gRes.issue.type === 'grievance', gRes.issue.reference);

    // Issue reassign & comment
    const issList = await issueService.listIssues({ type: 'issue' });
    ok('issues list non-empty', issList.length >= 2);
    const reassignRes = await issueService.reassignIssue(issList[0].reference, { assigneeId: meena.id, hours: 48 });
    ok('reassign with new deadline works', reassignRes.issue.assigneeId === meena.id);
    await issueService.addComment(issList[0].reference, 'Checking site tomorrow');
    ok('comment saved', true);

    // Notifications
    const nUnread = await notificationService.getUnreadCount();
    ok('notifications exist with unread count', typeof nUnread === 'number' && nUnread > 0, `unread=${nUnread}`);
    await notificationService.markAllRead();
    ok('mark all read -> 0', (await notificationService.getUnreadCount()) === 0);

    // Final chain verify
    const chainEnd = await auditService.verifyChain();
    ok('audit chain STILL VALID after all transitions', chainEnd.valid === true, `checked=${chainEnd.checked}`);

    // Reset demo data
    const rst = await taskService.resetDemoData();
    ok('reset demo data works and keeps admin/officer session valid', rst.signedInAs === 'officer.demo');
    await taskService.me; // noop
    const tks = await taskService.listTasks();
    const chainReset = await auditService.verifyChain();
    ok('after reset fresh tasks and valid chain', tks.length >= 12 && chainReset.valid === true);
  } catch (err) {
    log.push('EXCEPTION: ' + (err?.stack || err?.message || String(err)));
  }
  return log;
});

console.log(results.join('\n'));
await browser.close();

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// End-to-end workflow over HTTP (contract §4 and §9). One ordered journey on a *_test database:
// login → create users → publish workflow → create and assign task → start → deadline escalation
// (demo clock) → offline 503 → failed upload then retry → review → reject → correction →
// verification → close → closure record → reports → audit chain. Every step uses the contract route.
const PASSWORD = 'E2e-Workflow-Password-1!';
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'E2E workflow published version';
const BASE_WORKFLOW_NAME = 'E2E base workflow version';
const TITLE = 'E2E workflow task';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 9)]);
const KEYS = ['assigned', 'in_progress', 'submitted', 'review', 'correction', 'verification', 'closed'];
const VERIFY_CHECKS = { defectFixed: true, evidencePresent: true, noOtherOpenIssue: true };
const jurisdiction = { district: 'E2E District', block: 'Central', gramPanchayat: 'GP-E2E' };
const EMAILS = {
  admin: 'e2e.admin@example.test',
  officer: 'e2e.officer@example.test',
  supervisor: 'e2e.supervisor@example.test',
  reviewer: 'e2e.reviewer@example.test',
  worker: 'e2e.worker@example.test',
};

let mongoose;
let request;
let app;
let setDemoState;
let Scheme;
let User;
let Task;
let Evidence;
let Issue;
let CorrectiveAction;
let WorkflowDefinition;
let Notification;
let LoginAttemptBucket;
let AuditLog;
let scheme;
const tokens = {};
const userIds = {};

function tokenFrom(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'login sets the session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

async function login(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login ${email}: ${res.text}`);
  return tokenFrom(res);
}

function completeWorkflowBody(overrides = {}) {
  return {
    schemeId: String(scheme._id),
    name: WORKFLOW_NAME,
    stages: KEYS.map((key, index) => ({ key, label: `Stage ${index + 1}`, slaHours: 24 + index })),
    evidenceRules: { minPhotos: 2, requireLocation: true, requireRemark: true, maxSizeMb: 4, allowedFormats: ['jpg', 'png'] },
    reviewChecklist: ['Site photo is clear', 'Geo-tag matches the worksite'],
    ...overrides,
  };
}

function evidenceForm(req, { phase = 'initial', remark = 'Embankment work done' } = {}) {
  return req
    .field('phase', phase)
    .field('remark', remark)
    .field('location', JSON.stringify({ lat: 12.9, lng: 77.6, accuracyM: 8 }))
    .attach('photos', JPEG, { filename: 'site-1.jpg', contentType: 'image/jpeg' })
    .attach('photos', JPEG, { filename: 'site-2.jpg', contentType: 'image/jpeg' });
}

async function cleanup() {
  const emails = Object.values(EMAILS);
  const users = await User.find({ email: { $in: emails } }).select('_id').lean();
  const ids = users.map((u) => u._id);
  const schemeDoc = await Scheme.findOne({ code: SCHEME_CODE }).select('_id').lean();
  if (schemeDoc) {
    const tasks = await Task.find({ $or: [{ scheme: schemeDoc._id }, { assignedTo: { $in: ids } }] }).select('_id').lean();
    const taskIds = tasks.map((t) => t._id);
    const issueIds = (await Issue.find({ task: { $in: taskIds } }).select('_id').lean()).map((i) => i._id);
    await CorrectiveAction.deleteMany({ issue: { $in: issueIds } });
    await Issue.deleteMany({ task: { $in: taskIds } });
    const rows = await Evidence.find({ task: { $in: taskIds } }).select('+storageKey +extraPhotoKeys').lean();
    const { deletePhoto } = require('../../services/photoStore');
    await Promise.all(rows.flatMap((row) => [row.storageKey, ...(row.extraPhotoKeys || [])])
      .filter((key) => mongoose.isValidObjectId(key)).map((key) => deletePhoto(key)));
    await Evidence.deleteMany({ task: { $in: taskIds } });
    await Task.deleteMany({ _id: { $in: taskIds } });
    await WorkflowDefinition.deleteMany({ scheme: schemeDoc._id });
  }
  await Notification.deleteMany({ user: { $in: ids } });
  await User.deleteMany({ email: { $in: emails } });
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run the end-to-end workflow');
    return;
  }
  const databaseName = new URL(mongoUri).pathname.replace(/^\//, '');
  if (!/_test$/i.test(databaseName)) throw new Error('Refusing to run: test database name must end in _test');
  mongoose = require('mongoose');
  request = require('supertest');
  app = require('../../app');
  ({ setDemoState } = require('../../services/demoState'));
  Scheme = require('../../models/Scheme');
  User = require('../../models/User');
  Task = require('../../models/Task');
  Evidence = require('../../models/Evidence');
  Issue = require('../../models/Issue');
  CorrectiveAction = require('../../models/CorrectiveAction');
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  Notification = require('../../models/Notification');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  AuditLog = require('../../models/AuditLog');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), Evidence.init(), Issue.init(), CorrectiveAction.init(), WorkflowDefinition.init()]);
  await cleanup();
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (e2e tests)' } }, { upsert: true, new: true });
  // Only the first Admin is created directly (the create-admin bootstrap); everyone else goes through POST /users.
  const bcrypt = require('bcrypt');
  const admin = await User.create({ name: 'E2E Admin', email: EMAILS.admin, passwordHash: await bcrypt.hash(PASSWORD, 4), role: 'Admin' });
  userIds.admin = admin._id;
  tokens.admin = await login(EMAILS.admin);
});

after(async () => {
  if (!canRun || !mongoose) return;
  if (setDemoState) await setDemoState({ offline: false, failNextUpload: false, offsetHours: 0 });
  await cleanup();
  await mongoose.disconnect();
});

test('the full workflow runs end to end over HTTP and every step is audited', { skip: !canRun }, async () => {
  const admin = tokens.admin;

  // 1. Create users through POST /users (Admin): name, email, password, role, schemes and a district jurisdiction.
  for (const [key, role] of [['officer', 'Officer'], ['supervisor', 'Supervisor'], ['reviewer', 'Supervisor'], ['worker', 'Worker']]) {
    // The worker initially reports to the reviewer so that Supervisor can reject
    // the evidence. The journey moves this report before independent verification.
    const manager = role === 'Officer' ? userIds.admin : role === 'Supervisor' ? userIds.officer : userIds.reviewer;
    const managerRole = role === 'Officer' ? 'Admin' : role === 'Supervisor' ? 'Officer' : 'Supervisor';
    const created = await request(app).post('/api/users').set('Authorization', `Bearer ${admin}`)
      .send({ name: `E2E ${key}`, email: EMAILS[key], password: PASSWORD, role, schemes: [String(scheme._id)], jurisdiction, reportsTo: manager, reportsToRole: managerRole });
    assert.equal(created.status, 201, `create ${key}: ${created.text}`);
    userIds[key] = created.body.data.id;
  }
  for (const key of ['officer', 'supervisor', 'reviewer', 'worker']) tokens[key] = await login(EMAILS[key]);

  // 2. Publish a workflow version (builder: draft, then publish). Publishing inherits the engine stages
  //    and transitions from the live version, so a base version is created first, as the builder tests do.
  await WorkflowDefinition.create({
    scheme: scheme._id,
    name: BASE_WORKFLOW_NAME,
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'] },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'] },
      { key: 'validation', label: 'Validation', order: 3, permittedRoles: ['Officer', 'Supervisor'] },
      { key: 'complete', label: 'Complete', order: 4, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [
      { from: 'assignment', to: 'evidence', permittedRoles: ['Supervisor', 'Worker'] },
      { from: 'validation', to: 'complete', permittedRoles: ['Officer', 'Admin'] },
    ],
    issueTransitions: [
      { from: 'new', to: 'open', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'open', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
      { from: 'corrective_action', to: 'verification', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'verification', to: 'closed', permittedRoles: ['Admin', 'Officer'] },
      { from: 'verification', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'], requiresNote: true },
    ],
    evidenceRequirements: { photo: true, geoTag: true, timestamp: true, remarks: true, maxPhotoMb: 5, allowedFormats: ['jpg', 'jpeg', 'png'] },
    escalationRules: [],
    isActive: true,
  });
  const draft = await request(app).put('/api/workflows/draft').set('Authorization', `Bearer ${admin}`).send(completeWorkflowBody());
  assert.equal(draft.status, 200, draft.text);
  const published = await request(app).post('/api/workflows/publish').set('Authorization', `Bearer ${admin}`).send(completeWorkflowBody());
  assert.equal(published.status, 201, published.text);
  const live = await WorkflowDefinition.findOne({ scheme: scheme._id, name: WORKFLOW_NAME, isActive: true }).lean();
  assert.ok(live, 'the published workflow is live');

  // 3. Officer creates and assigns a task whose deadline is one hour away.
  const deadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const created = await request(app).post('/api/tasks').set('Authorization', `Bearer ${tokens.officer}`).send({
    title: TITLE, description: 'End-to-end journey', scheme: String(scheme._id),
    worksite: { name: 'E2E Site', lat: 12.9, lng: 77.6 }, assignedTo: userIds.worker, priority: 'medium', deadline,
  });
  assert.equal(created.status, 201, created.text);
  const code = created.body.data.code;
  assert.match(code, /^KS-\d+$/);
  assert.equal(created.body.data.status, 'assigned');

  // 4. The worker starts the task.
  const started = await request(app).post(`/api/tasks/${code}/start`).set('Authorization', `Bearer ${tokens.worker}`).send({});
  assert.equal(started.status, 200, started.text);
  assert.equal(started.body.data.status, 'in_progress');

  // 5. Deadline escalation: advance the demo clock past the deadline. The SLA scan notifies the worker.
  const advanced = await request(app).post('/api/demo/advance-time').set('Authorization', `Bearer ${admin}`).send({ hours: 2 });
  assert.equal(advanced.status, 200, advanced.text);
  assert.ok(advanced.body.data.sla.tasks >= 1, 'the overdue task is picked up by the SLA scan');
  const overdue = await Notification.findOne({ user: userIds.worker, type: 'sla_overdue' }).lean();
  assert.ok(overdue, 'the worker receives a deadline-overdue notification');
  const reset = await request(app).post('/api/demo/reset').set('Authorization', `Bearer ${admin}`).send({});
  assert.equal(reset.status, 200, reset.text);
  assert.equal(reset.body.data.offsetHours, 0, 'the clock is back to real time for the rest of the journey');

  // 6. Offline: the upload is refused with 503 Network lost while the simulated network is down.
  assert.equal((await request(app).post('/api/demo/offline').set('Authorization', `Bearer ${admin}`).send({ offline: true })).status, 200);
  const offline = await evidenceForm(request(app).post(`/api/tasks/${code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`), { remark: 'Offline attempt' });
  assert.equal(offline.status, 503);
  assert.equal(offline.body.message, 'Network lost');
  assert.equal((await request(app).post('/api/demo/offline').set('Authorization', `Bearer ${admin}`).send({ offline: false })).status, 200);

  // 7. Failed upload, then retry: the first online upload fails once, the retry is accepted.
  assert.equal((await request(app).post('/api/demo/fail-next-upload').set('Authorization', `Bearer ${admin}`).send({ fail: true })).status, 200);
  const failed = await evidenceForm(request(app).post(`/api/tasks/${code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`));
  assert.equal(failed.status, 503, 'the armed upload fails once');
  const retried = await evidenceForm(request(app).post(`/api/tasks/${code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`));
  assert.equal(retried.status, 201, retried.text);
  const afterUpload = await request(app).get(`/api/tasks/${code}`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(afterUpload.body.data.task.status, 'evidence_submitted');
  assert.equal(await Evidence.countDocuments({ task: afterUpload.body.data.task._id }), 1, 'the retry did not create a duplicate');

  // 8. Review: the officer starts it, the reviewer rejects it. The task goes back for correction.
  assert.equal((await request(app).post(`/api/tasks/${code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({})).status, 200);
  const rejected = await request(app).post(`/api/tasks/${code}/review/reject`).set('Authorization', `Bearer ${tokens.reviewer}`)
    .send({ reason: 'Photos do not show the finished embankment', category: 'quality', severity: 'high', hours: 72 });
  assert.equal(rejected.status, 200, rejected.text);
  assert.match(rejected.body.data.issue.referenceNumber, /^ISS-\d+$/);
  const actionId = rejected.body.data.correctiveAction._id;
  const issueId = rejected.body.data.issue._id;

  // 9. Correction: the worker submits corrective photos; the action is submitted and the issue awaits verification.
  const correction = await evidenceForm(request(app).post(`/api/tasks/${code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`), { phase: 'correction', remark: 'Closer photos of the embankment' });
  assert.equal(correction.status, 201, correction.text);
  assert.equal((await CorrectiveAction.findById(actionId).lean()).status, 'submitted');

  // 10. Verification: a different supervisor checks the correction and the issue closes.
  // Move the worker to that supervisor's reporting line through the Admin API.
  // Access changes revoke sessions, so the worker logs in again for later checks.
  const moved = await request(app).patch(`/api/users/${userIds.worker}`).set('Authorization', `Bearer ${admin}`)
    .send({ reportsTo: userIds.supervisor });
  assert.equal(moved.status, 200, moved.text);
  tokens.worker = await login(EMAILS.worker);
  const verify = await request(app).post(`/api/tasks/${code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor}`)
    .send({ checks: VERIFY_CHECKS, note: 'Embankment visible and complete' });
  assert.equal(verify.status, 200, verify.text);
  assert.equal((await CorrectiveAction.findById(actionId).lean()).status, 'verified');
  assert.equal((await Issue.findById(issueId).lean()).status, 'closed');

  // 11. Closure: the checklist is green and the officer closes the task.
  const checklist = await request(app).get(`/api/tasks/${code}/close-checklist`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(checklist.status, 200, checklist.text);
  assert.equal(checklist.body.data.canClose, true, JSON.stringify(checklist.body.data.conditions));
  const closed = await request(app).post(`/api/tasks/${code}/close`).set('Authorization', `Bearer ${tokens.officer}`).send({ remark: 'Verified after correction, closed' });
  assert.equal(closed.status, 200, closed.text);
  assert.equal(closed.body.data.status, 'closed');

  // 12. Closure record and reports.
  const record = await request(app).get(`/api/tasks/${code}/closure-record`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(record.status, 200, record.text);
  assert.ok(record.body.data.recordHash, 'the closure record carries a hash');
  const csv = await request(app).get(`/api/tasks/${code}/closure-record.csv`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(csv.status, 200);
  assert.ok(csv.text.includes(code), 'the CSV names the task');
  const summary = await request(app).get('/api/reports/summary').set('Authorization', `Bearer ${admin}`);
  assert.equal(summary.status, 200, summary.text);
  assert.ok(summary.body.data.cards.closed >= 1, 'the closed task appears in the report');

  // 13. Audit: the chain verifies, and this task's history shows the steps.
  const chain = await request(app).get('/api/audit/verify').set('Authorization', `Bearer ${admin}`);
  assert.equal(chain.status, 200, chain.text);
  if (!chain.body.data.valid) {
    // Show the row that does not verify, so the cause is visible in the CI annotation.
    const { computeHash } = require('../../services/auditChain');
    const bad = await AuditLog.findOne({ sequence: chain.body.data.firstInvalidSequence }).lean();
    const recomputed = bad && computeHash(bad);
    assert.fail(`audit chain broke: ${JSON.stringify({
      reason: chain.body.data.reason, sequence: chain.body.data.firstInvalidSequence,
      action: bad?.action, entityType: bad?.entityType, entityId: bad?.entityId, actor: bad?.actor,
      timestamp: bad?.timestamp, payload: bad?.payload, prevHash: bad?.prevHash,
      storedHash: bad?.hash, recomputedHash: recomputed,
    })}`);
  }
  const trail = await request(app).get(`/api/tasks/${code}/audit`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(trail.status, 200, trail.text);
  const actions = trail.body.data.entries.map((row) => row.action);
  for (const expected of ['task.review.reject', 'task.correction.submit', 'task.verification.verify', 'task.close']) {
    assert.ok(actions.includes(expected), `audit trail has ${expected}`);
  }
});

test('the journey refuses each role outside its permissions', { skip: !canRun }, async () => {
  // Each token must still be a valid session before the role check is meaningful.
  for (const key of ['worker', 'officer', 'supervisor']) {
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokens[key]}`);
    assert.equal(me.status, 200, `${key} session is valid: ${me.text}`);
  }
  const expectations = [
    ['worker', 'get', '/api/audit', 403],
    ['worker', 'post', '/api/tasks', 403],
    ['officer', 'post', '/api/demo/reset', 403],
    ['supervisor', 'get', '/api/audit/verify', 403],
  ];
  for (const [key, method, path, status] of expectations) {
    const res = await request(app)[method](path).set('Authorization', `Bearer ${tokens[key]}`).send({});
    assert.equal(res.status, status, `${key} ${method.toUpperCase()} ${path}: ${res.text}`);
  }
});

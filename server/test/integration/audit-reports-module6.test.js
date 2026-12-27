const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Module 6: audit scope and chain check, task audit, report summary and admin overview, exports, notification POST reads. Fixtures use the
// JJM scheme (upserted, never deleted) and a dedicated pinned workflow.
const PASSWORD = 'Review-Test-Password-1!';
const EMAILS = {
  officer: 'ar.officer@example.test',
  supervisor: 'ar.supervisor@example.test',
  supervisor2: 'ar.supervisor2@example.test',
  worker: 'ar.worker@example.test',
  worker2: 'ar.worker2@example.test',
  officer2: 'ar.officer2@example.test',
  admin: 'ar.admin@example.test',
  outside: 'ar.outside@example.test',
};
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Audit and report test workflow';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(32, 3)]);

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let Evidence;
let Issue;
let AuditLogModel;
let Notification;
let logAudit;
let CorrectiveAction;
let WorkflowDefinition;
let AuditLog;
let LoginAttemptBucket;
let scheme;
let workflow;
const users = {};
const tokens = {};
const jurisdiction = { district: 'Review District', block: 'South', gramPanchayat: 'GP-R1' };
const createdTaskIds = [];

function tokenFrom(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'login sets the session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

async function loginAs(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login for ${email}`);
  return tokenFrom(res);
}

/** A task already at the given point in the lifecycle, created through the model. */
async function newTask(overrides = {}) {
  const task = await Task.create({
    title: 'Review fixture task',
    description: 'Created for review tests',
    scheme: scheme._id,
    worksite: { name: 'Review Site', lat: 12.9, lng: 77.6 },
    jurisdiction,
    assignedTo: users.worker._id,
    assignedBy: users.officer._id,
    status: 'evidence_submitted',
    currentStage: { key: 'evidence', label: 'Evidence capture' },
    workflow: workflow._id,
    workflowVersion: workflow.version,
    assignmentHistory: [{ assignedTo: users.worker._id, assignedBy: users.officer._id, note: 'Initial assignment' }],
    statusHistory: [{ status: 'assigned', stageKey: 'assignment', by: users.officer._id, note: 'Task assigned' }],
    ...overrides,
  });
  createdTaskIds.push(task._id);
  return task;
}

/** Original (initial) evidence submitted by the assigned user. */
async function seedOriginalEvidence(task, submitter, overrides = {}) {
  return Evidence.create({
    task: task._id, submittedBy: submitter._id, photoPath: '', storageKey: '', originalName: 'site.jpg', mimeType: 'image/jpeg', sizeBytes: JPEG.length,
    lat: 12.9, lng: 77.6, capturedAt: new Date(), remarks: 'Initial site work', geoSource: 'browser', purpose: 'original', ...overrides,
  });
}

async function cleanup() {
  const emails = Object.values(EMAILS);
  const userDocs = await User.find({ email: { $in: emails } }).select('_id').lean();
  const userIds = userDocs.map((u) => u._id);
  const schemeDoc = await Scheme.findOne({ code: SCHEME_CODE }).select('_id').lean();
  if (schemeDoc) {
    const tasks = await Task.find({ $or: [{ scheme: schemeDoc._id }, { assignedTo: { $in: userIds } }] }).select('_id').lean();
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
  await User.deleteMany({ email: { $in: emails } });
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run audit report tests');
    return;
  }
  const databaseName = new URL(mongoUri).pathname.replace(/^\//, '');
  if (!/_test$/i.test(databaseName)) throw new Error('Refusing to run: test database name must end in _test');
  mongoose = require('mongoose');
  request = require('supertest');
  app = require('../../app');
  Scheme = require('../../models/Scheme');
  User = require('../../models/User');
  Task = require('../../models/Task');
  Evidence = require('../../models/Evidence');
  Issue = require('../../models/Issue');
  AuditLogModel = require('../../models/AuditLog');
  Notification = require('../../models/Notification');
  logAudit = require('../../utils/audit').logAudit;
  CorrectiveAction = require('../../models/CorrectiveAction');
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  AuditLog = require('../../models/AuditLog');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), Evidence.init(), Issue.init(), CorrectiveAction.init()]);
  await cleanup();
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (audit report tests)' } }, { upsert: true, new: true });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const granted = [scheme._id];
  const created = await User.create([
    { name: 'PH Officer', email: EMAILS.officer, passwordHash, role: 'Officer', schemes: granted, jurisdiction },
    { name: 'PH Supervisor', email: EMAILS.supervisor, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'PH Supervisor Two', email: EMAILS.supervisor2, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'PH Worker', email: EMAILS.worker, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'PH Worker Two', email: EMAILS.worker2, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'PH Officer Two', email: EMAILS.officer2, passwordHash, role: 'Officer', schemes: granted, jurisdiction },
    { name: 'PH Admin', email: EMAILS.admin, passwordHash, role: 'Admin' },
    { name: 'PH Outside', email: EMAILS.outside, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction: { district: 'Other District', block: 'East', gramPanchayat: 'GP-9' } },
  ]);
  [users.officer, users.supervisor, users.supervisor2, users.worker, users.worker2, users.officer2, users.admin, users.outside] = created;
  // Stage keys match every seeded scheme: evidence, validation, complete.
  workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: WORKFLOW_NAME,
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
  for (const key of Object.keys(EMAILS)) tokens[key] = await loginAs(EMAILS[key]);
});

after(async () => {
  if (!canRun) return;
  await cleanup();
  await mongoose.disconnect();
});




async function markerFor(task, action) {
  await logAudit(action, 'Task', task._id, { task: String(task._id) }, users.admin);
}

test('audit list: Admin sees every entry, Officer sees only entries inside task scope; the chain check is Admin-only and never says tamper-proof', { skip: !canRun }, async () => {
  const inScope = await newTask();
  const outOfScope = await newTask({ jurisdiction: { district: 'Other District', block: 'East', gramPanchayat: 'GP-9' }, assignedTo: users.outside._id });
  await markerFor(inScope, 'ar.test.in-scope');
  await markerFor(outOfScope, 'ar.test.out-of-scope');

  const admin = await request(app).get('/api/audit?action=ar.test.out-of-scope').set('Authorization', `Bearer ${tokens.admin}`);
  assert.equal(admin.status, 200, admin.text);
  assert.ok(admin.body.data.entries.length >= 1, 'admin sees the out-of-scope entry');

  const officerIn = await request(app).get('/api/audit?action=ar.test.in-scope').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(officerIn.status, 200, officerIn.text);
  assert.ok(officerIn.body.data.entries.length >= 1, 'officer sees in-scope entries');
  const officerOut = await request(app).get('/api/audit?action=ar.test.out-of-scope').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(officerOut.status, 200);
  assert.equal(officerOut.body.data.entries.length, 0, 'officer does not see out-of-scope entries');

  const workerList = await request(app).get('/api/audit').set('Authorization', `Bearer ${tokens.worker}`);
  assert.equal(workerList.status, 403);
  const officerVerify = await request(app).get('/api/audit/verify').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(officerVerify.status, 403);
  const anonymous = await request(app).get('/api/audit/verify');
  assert.equal(anonymous.status, 401);

  const verify = await request(app).get('/api/audit/verify').set('Authorization', `Bearer ${tokens.admin}`);
  assert.equal(verify.status, 200, verify.text);
  assert.equal(verify.body.data.valid, true, JSON.stringify(verify.body.data));
  assert.ok(verify.body.data.checked >= 2);
  assert.match(verify.body.data.message, /Tamper-evident/);
  assert.doesNotMatch(verify.body.data.message, /tamper-proof/i);
});

test('task audit returns the task trail for in-scope users (by id or code), and refuses outside users', { skip: !canRun }, async () => {
  const task = await newTask();
  await markerFor(task, 'ar.test.task-trail');
  const byId = await request(app).get(`/api/tasks/${task._id}/audit`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(byId.status, 200, byId.text);
  assert.ok(byId.body.data.entries.some((entry) => entry.action === 'ar.test.task-trail'));

  const fresh = await Task.findById(task._id).lean();
  if (fresh.code) {
    const byCode = await request(app).get(`/api/tasks/${fresh.code}/audit`).set('Authorization', `Bearer ${tokens.officer}`);
    assert.equal(byCode.status, 200);
    assert.ok(byCode.body.data.entries.some((entry) => entry.action === 'ar.test.task-trail'));
  }
  const outside = await request(app).get(`/api/tasks/${task._id}/audit`).set('Authorization', `Bearer ${tokens.outside}`);
  assert.equal(outside.status, 403, outside.text);
  const worker = await request(app).get(`/api/tasks/${task._id}/audit`).set('Authorization', `Bearer ${tokens.worker2}`);
  assert.equal(worker.status, 403, 'a worker cannot read the task audit trail');
});

test('report summary is scoped, validates filters, and the admin overview adds the audit check (Admin only)', { skip: !canRun }, async () => {
  await newTask();
  const summary = await request(app).get('/api/reports/summary').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(summary.status, 200, summary.text);
  assert.equal(typeof summary.body.data.cards.closureRate, 'number');
  assert.ok(summary.body.data.cards.tasks >= 1);
  assert.ok(Array.isArray(summary.body.data.villageRows));

  const badStatus = await request(app).get('/api/reports/summary?status=nope').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(badStatus.status, 422);
  const foreignScheme = await request(app).get(`/api/reports/summary?schemeId=${new mongoose.Types.ObjectId()}`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(foreignScheme.status, 403);
  const badDate = await request(app).get('/api/reports/summary?dateFrom=not-a-date').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(badDate.status, 422);

  const officerOverview = await request(app).get('/api/reports/admin-overview').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(officerOverview.status, 403);
  const overview = await request(app).get('/api/reports/admin-overview').set('Authorization', `Bearer ${tokens.admin}`);
  assert.equal(overview.status, 200, overview.text);
  assert.equal(overview.body.data.auditCheck.valid, true);
  assert.doesNotMatch(overview.body.data.auditCheck.message, /tamper-proof/i);
});

test('contract exports return CSV and PDF with attachment headers; unknown types are refused', { skip: !canRun }, async () => {
  await newTask();
  const csv = await request(app).get('/api/reports/export.csv?type=tasks').set('Authorization', `Bearer ${tokens.officer}`).buffer(true).parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks).toString('utf8')));
  });
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.headers['content-disposition'], /attachment/);
  assert.match(csv.body, /^\uFEFF/);

  const pdf = await request(app).get('/api/reports/export.pdf?type=tasks').set('Authorization', `Bearer ${tokens.officer}`).buffer(true).parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers['content-type'], /application\/pdf/);
  assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');

  const bad = await request(app).get('/api/reports/export.csv?type=bogus').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(bad.status, 422);
});

test('notifications can be marked read with POST (contract) and unknown ids are 404', { skip: !canRun }, async () => {
  const item = await Notification.create({ user: users.officer._id, type: 'escalation', title: 'Test item', message: 'Read me', dedupeKey: `ar-test-${Date.now()}` });
  const one = await request(app).post(`/api/notifications/${item._id}/read`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(one.status, 200, one.text);
  const missing = await request(app).post(`/api/notifications/${new mongoose.Types.ObjectId()}/read`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(missing.status, 404);
  const all = await request(app).post('/api/notifications/read-all').set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(all.status, 200, all.text);
  await Notification.deleteOne({ _id: item._id });
});

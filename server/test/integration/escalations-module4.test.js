const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Module 4: escalations list (open/resolved/all), scope, and resolution rules. Fixtures use the
// JJM scheme (upserted, never deleted) and a dedicated pinned workflow.
const PASSWORD = 'Review-Test-Password-1!';
const EMAILS = {
  officer: 'es.officer@example.test',
  supervisor: 'es.supervisor@example.test',
  supervisor2: 'es.supervisor2@example.test',
  worker: 'es.worker@example.test',
  worker2: 'es.worker2@example.test',
  officer2: 'es.officer2@example.test',
  admin: 'es.admin@example.test',
  outside: 'es.outside@example.test',
};
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Escalation module test workflow';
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
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run escalation module tests');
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
  CorrectiveAction = require('../../models/CorrectiveAction');
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  AuditLog = require('../../models/AuditLog');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), Evidence.init(), Issue.init(), CorrectiveAction.init()]);
  await cleanup();
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (escalation tests)' } }, { upsert: true, new: true });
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




async function escalatedIssue(overrides = {}) {
  const task = await newTask();
  return Issue.create({
    task: task._id, workflow: workflow._id, workflowVersion: workflow.version, raisedBy: users.worker._id,
    referenceNumber: `ISS-${Math.floor(Math.random() * 1e9)}`, type: 'sla_breach', severity: 'high',
    description: 'Overdue correction', status: 'escalated', escalatedAt: new Date(Date.now() - 3600000), ...overrides,
  });
}

test('the escalations list is scoped, filters open/resolved/all, and hides closed issues from open', { skip: !canRun }, async () => {
  const open = await escalatedIssue();
  const closed = await escalatedIssue({ status: 'closed', closedAt: new Date() });
  const invalid = await request(app).get('/api/escalations?status=bogus').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(invalid.status, 422);

  const officer = await request(app).get('/api/escalations').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(officer.status, 200, officer.text);
  const openIds = officer.body.data.items.map((item) => String(item._id));
  assert.ok(openIds.includes(String(open._id)));
  assert.ok(!openIds.includes(String(closed._id)), 'closed issues are not open escalations');

  const worker = await request(app).get('/api/escalations').set('Authorization', `Bearer ${tokens.worker}`);
  assert.equal(worker.status, 200);
  assert.ok(worker.body.data.items.some((item) => String(item._id) === String(open._id)), 'the assigned worker sees the escalation on own task');

  const outside = await request(app).get('/api/escalations').set('Authorization', `Bearer ${tokens.outside}`);
  assert.equal(outside.status, 200);
  assert.equal(outside.body.data.items.some((item) => String(item._id) === String(open._id)), false);

  const all = await request(app).get('/api/escalations?status=all').set('Authorization', `Bearer ${tokens.officer}`);
  assert.ok(all.body.data.items.some((item) => String(item._id) === String(closed._id)));
});

test('resolving an escalation records who, when and the note; it is refused for workers, out of scope, not escalated, and twice', { skip: !canRun }, async () => {
  const issue = await escalatedIssue();
  const id = String(issue._id);

  const workerTry = await request(app).post(`/api/escalations/${id}/resolve`).set('Authorization', `Bearer ${tokens.worker}`).send({ note: 'Done' });
  assert.equal(workerTry.status, 403);
  const outsideTry = await request(app).post(`/api/escalations/${id}/resolve`).set('Authorization', `Bearer ${tokens.outside}`).send({ note: 'Done' });
  assert.equal(outsideTry.status, 403);
  const malformed = await request(app).post('/api/escalations/not-an-id/resolve').set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(malformed.status, 404);
  const missing = await request(app).post(`/api/escalations/${new mongoose.Types.ObjectId()}/resolve`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(missing.status, 404);

  const tooLong = await request(app).post(`/api/escalations/${id}/resolve`).set('Authorization', `Bearer ${tokens.officer}`).send({ note: 'x'.repeat(1001) });
  assert.equal(tooLong.status, 422);

  const resolved = await request(app).post(`/api/escalations/${id}/resolve`).set('Authorization', `Bearer ${tokens.officer}`).send({ note: 'Crew reassigned, work done' });
  assert.equal(resolved.status, 200, resolved.text);
  assert.equal(resolved.body.data.escalationResolution.note, 'Crew reassigned, work done');
  assert.equal(String(resolved.body.data.escalationResolution.resolvedBy._id), String(users.officer._id));
  const stored = await Issue.findById(issue._id).lean();
  assert.ok(stored.escalationResolution.resolvedAt);
  assert.equal(stored.status, 'escalated', 'resolving an escalation does not change the issue status');

  const again = await request(app).post(`/api/escalations/${id}/resolve`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(again.status, 409);

  const openList = await request(app).get('/api/escalations').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(openList.body.data.items.some((item) => String(item._id) === id), false);
  const resolvedList = await request(app).get('/api/escalations?status=resolved').set('Authorization', `Bearer ${tokens.officer}`);
  assert.ok(resolvedList.body.data.items.some((item) => String(item._id) === id));
});

test('an issue that was never escalated cannot be resolved as an escalation', { skip: !canRun }, async () => {
  const task = await newTask();
  const plain = await Issue.create({
    task: task._id, workflow: workflow._id, workflowVersion: workflow.version, raisedBy: users.worker._id,
    referenceNumber: `ISS-${Math.floor(Math.random() * 1e9)}`, type: 'quality', severity: 'low', description: 'Not escalated', status: 'open',
  });
  const res = await request(app).post(`/api/escalations/${plain._id}/resolve`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(res.status, 409);
});

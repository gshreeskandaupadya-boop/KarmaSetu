const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Module 3: issue and grievance references, :ref routes, reassignment, comments, resolution rules, corrective-action references. Fixtures use the
// JJM scheme (upserted, never deleted) and a dedicated pinned workflow.
const PASSWORD = 'Review-Test-Password-1!';
const EMAILS = {
  officer: 'is.officer@example.test',
  supervisor: 'is.supervisor@example.test',
  supervisor2: 'is.supervisor2@example.test',
  worker: 'is.worker@example.test',
  worker2: 'is.worker2@example.test',
  officer2: 'is.officer2@example.test',
  admin: 'is.admin@example.test',
  outside: 'is.outside@example.test',
};
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Issue module test workflow';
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
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run issue module tests');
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
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (issue tests)' } }, { upsert: true, new: true });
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
  await linkReportingChain([
    [users.officer, users.admin], [users.officer2, users.admin],
    [users.supervisor, users.officer], [users.supervisor2, users.officer2],
    [users.worker, users.supervisor], [users.worker2, users.supervisor2], [users.outside, users.officer],
  ]);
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



async function openTask() {
  return newTask();
}

async function reportIssue(token, task, extra = {}) {
  return request(app).post('/api/issues').set('Authorization', `Bearer ${token}`)
    .send({ taskId: String(task._id), type: 'quality', severity: 'medium', description: 'Pipe joint leaking at the valve', ...extra });
}

test('new work issues carry an ISS- reference and are readable by that reference, with the contract detail fields', { skip: !canRun }, async () => {
  const task = await openTask();
  const created = await reportIssue(tokens.worker, task);
  assert.equal(created.status, 201, created.text);
  const ref = created.body.data.referenceNumber;
  assert.match(ref, /^ISS-\d+$/);

  const byRef = await request(app).get(`/api/issues/${ref}`).set('Authorization', `Bearer ${tokens.worker}`);
  assert.equal(byRef.status, 200, byRef.text);
  assert.equal(byRef.body.data.issue._id, created.body.data._id);
  assert.equal(byRef.body.data.canManage, false, 'a worker cannot manage issues');
  assert.equal(byRef.body.data.correctiveAction, null);
  assert.deepEqual(byRef.body.data.comments, []);
  assert.ok('beforeEvidence' in byRef.body.data && 'afterEvidence' in byRef.body.data);

  const byId = await request(app).get(`/api/issues/${created.body.data._id}`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(byId.status, 200);
  assert.equal(byId.body.data.canManage, true);

  const unknown = await request(app).get('/api/issues/ISS-999999999').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(unknown.status, 404);
  const outside = await request(app).get(`/api/issues/${ref}`).set('Authorization', `Bearer ${tokens.outside}`);
  assert.equal(outside.status, 403, outside.text);
});

test('grievances are GR- references, need a reason, are resolved by an officer without corrective actions, and are Officer/Admin-resolved only', { skip: !canRun }, async () => {
  const task = await openTask();
  const short = await request(app).post('/api/grievances').set('Authorization', `Bearer ${tokens.worker}`).send({ taskId: String(task._id), reason: ' a ' });
  assert.equal(short.status, 422);

  const filed = await request(app).post('/api/grievances').set('Authorization', `Bearer ${tokens.worker}`)
    .send({ taskId: String(task._id), category: 'Payment', reason: 'Wages not paid for the last week' });
  assert.equal(filed.status, 201, filed.text);
  assert.match(filed.body.data.referenceNumber, /^GR-\d+$/);
  assert.equal(filed.body.data.type, 'grievance');
  assert.match(filed.body.data.description, /^Payment: Wages not paid/);

  const workerResolve = await request(app).post(`/api/issues/${filed.body.data.referenceNumber}/resolve`).set('Authorization', `Bearer ${tokens.worker}`).send({ note: 'Done' });
  assert.equal(workerResolve.status, 403);
  const resolved = await request(app).post(`/api/issues/${filed.body.data.referenceNumber}/resolve`).set('Authorization', `Bearer ${tokens.officer}`).send({ note: 'Wages paid' });
  assert.equal(resolved.status, 200, resolved.text);
  assert.equal(resolved.body.data.status, 'closed');

  const outside = await request(app).post('/api/grievances').set('Authorization', `Bearer ${tokens.outside}`)
    .send({ taskId: String(task._id), reason: 'Not my task to report' });
  assert.equal(outside.status, 403);
});

test('comments and reassignment work by reference; reassignment needs a future deadline and an eligible officer', { skip: !canRun }, async () => {
  // This case intentionally crosses reporting teams. Admin performs the route;
  // the recipient is in the second Officer's own valid chain.
  const task = await newTask({ assignedTo: users.worker2._id, assignedBy: users.officer2._id });
  const issue = (await reportIssue(tokens.worker2, task)).body.data;
  const ref = issue.referenceNumber;

  const comment = await request(app).post(`/api/issues/${ref}/comments`).set('Authorization', `Bearer ${tokens.admin}`).send({ text: 'Visited the site, valve is stuck' });
  assert.equal(comment.status, 201, comment.text);
  const detail = await request(app).get(`/api/issues/${ref}`).set('Authorization', `Bearer ${tokens.admin}`);
  assert.ok(detail.body.data.comments.some((item) => item.text === 'Visited the site, valve is stuck'));

  const deadline = new Date(Date.now() + 3 * 86400000).toISOString();
  const workerTry = await request(app).post(`/api/issues/${ref}/reassign`).set('Authorization', `Bearer ${tokens.worker2}`).send({ assigneeId: String(users.officer2._id), deadlineAt: deadline });
  assert.equal(workerTry.status, 403);
  const missingDeadline = await request(app).post(`/api/issues/${ref}/reassign`).set('Authorization', `Bearer ${tokens.admin}`).send({ assigneeId: String(users.officer2._id) });
  assert.equal(missingDeadline.status, 422);
  const pastDeadline = await request(app).post(`/api/issues/${ref}/reassign`).set('Authorization', `Bearer ${tokens.admin}`).send({ assigneeId: String(users.officer2._id), deadlineAt: '2001-01-01T00:00:00Z' });
  assert.equal(pastDeadline.status, 422);
  const ineligible = await request(app).post(`/api/issues/${ref}/reassign`).set('Authorization', `Bearer ${tokens.admin}`).send({ assigneeId: String(users.outside._id), deadlineAt: deadline });
  assert.equal(ineligible.status, 422);

  const ok = await request(app).post(`/api/issues/${ref}/reassign`).set('Authorization', `Bearer ${tokens.admin}`).send({ assigneeId: String(users.officer2._id), deadlineAt: deadline, note: 'Second officer covers the ward' });
  assert.equal(ok.status, 200, ok.text);
  const stored = await Issue.findById(issue._id).lean();
  assert.equal(String(stored.routedTo), String(users.officer2._id));
  assert.equal(new Date(stored.slaDueAt).toISOString(), deadline);
  assert.ok(stored.timeline.at(-1).note.includes('Second officer covers the ward'));
});

test('work issues resolve only after their corrective action is verified (422 CA_NOT_VERIFIED); corrective actions read by CA code', { skip: !canRun }, async () => {
  const task = await openTask();
  const issue = (await reportIssue(tokens.worker, task)).body.data;
  const ref = issue.referenceNumber;

  const action = await request(app).post(`/api/issues/${ref}/corrective-actions`).set('Authorization', `Bearer ${tokens.officer}`)
    .send({ assignedTo: String(users.worker._id), description: 'Replace the valve gasket', deadline: new Date(Date.now() + 2 * 86400000).toISOString() });
  assert.equal(action.status, 201, action.text);
  const code = action.body.data.code;
  assert.match(code, /^CA-\d+$/);

  const blocked = await request(app).post(`/api/issues/${ref}/resolve`).set('Authorization', `Bearer ${tokens.officer}`).send({ note: 'Looks fine' });
  assert.equal(blocked.status, 422);
  assert.equal(blocked.body.code, 'CA_NOT_VERIFIED');

  const single = await request(app).get(`/api/corrective-actions/${code}`).set('Authorization', `Bearer ${tokens.worker}`);
  assert.equal(single.status, 200, single.text);
  assert.equal(single.body.data.description, 'Replace the valve gasket');
  const byId = await request(app).get(`/api/corrective-actions/${action.body.data._id}`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(byId.status, 200);
  const listed = await request(app).get('/api/corrective-actions?status=assigned').set('Authorization', `Bearer ${tokens.worker}`);
  assert.equal(listed.status, 200);
  assert.ok(listed.body.data.some((row) => row.code === code));

  const missing = await request(app).get('/api/corrective-actions/CA-999999').set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(missing.status, 404);
  const outside = await request(app).get(`/api/corrective-actions/${code}`).set('Authorization', `Bearer ${tokens.outside}`);
  assert.equal(outside.status, 403, outside.text);
  const outsideList = await request(app).get('/api/corrective-actions').set('Authorization', `Bearer ${tokens.outside}`);
  assert.equal(outsideList.status, 200);
  assert.equal(outsideList.body.data.some((row) => row.code === code), false);
});

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Contract §6 issue routes as the Issue Centre now calls them:
// POST /issues { taskId, reason, category?, severity? }, POST /issues/:ref/comments { text },
// POST /issues/:ref/resolve { note? }. Also checks the 422 for a missing reason.
const PASSWORD = 'Issue-Shape-Password-1!';
const OFFICER_EMAIL = 'is.officer@example.test';
const WORKER_EMAIL = 'is.worker@example.test';
const ADMIN_EMAIL = 'shape.admin@example.test';
const SUPERVISOR_EMAIL = 'shape.supervisor@example.test';
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Issue contract shape workflow';
const TITLE = 'Issue shape task';
const REASON = 'Contract shape reason for the issue';
const jurisdiction = { district: 'Issue District', block: 'Hill', gramPanchayat: 'GP-I1' };

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let Issue;
let WorkflowDefinition;
let LoginAttemptBucket;
let PermissionMatrix;
let savedMatrix;
let scheme;
let admin;
let officer;
let supervisor;
let worker;
let task;
let officerToken;

function tokenFrom(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'login sets the session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

async function cleanup() {
  const tasks = await Task.find({ title: new RegExp(`^${TITLE}`) }).select('_id').lean();
  const ids = tasks.map((t) => t._id);
  await Issue.deleteMany({ task: { $in: ids } });
  await Task.deleteMany({ _id: { $in: ids } });
  await User.deleteMany({ email: { $in: [OFFICER_EMAIL, WORKER_EMAIL, ADMIN_EMAIL, SUPERVISOR_EMAIL] } });
  await WorkflowDefinition.deleteMany({ name: WORKFLOW_NAME });
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run issue shape tests');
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
  Issue = require('../../models/Issue');
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  PermissionMatrix = require('../../models/PermissionMatrix');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), Issue.init()]);
  // Other test files can leave a global matrix that denies Officer access. Save it, use the default, restore after.
  savedMatrix = await PermissionMatrix.findById(PermissionMatrix.GLOBAL_ID).lean();
  await PermissionMatrix.deleteOne({ _id: PermissionMatrix.GLOBAL_ID });
  await cleanup();
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (issue tests)' } }, { upsert: true, new: true });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  [admin, officer, supervisor, worker] = await User.create([
    { name: 'Shape Admin', email: ADMIN_EMAIL, passwordHash, role: 'Admin' },
    { name: 'IS Officer', email: OFFICER_EMAIL, passwordHash, role: 'Officer', schemes: [scheme._id], jurisdiction },
    { name: 'Shape Supervisor', email: SUPERVISOR_EMAIL, passwordHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction },
    { name: 'IS Worker', email: WORKER_EMAIL, passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction },
  ]);
  await linkReportingChain([[officer, admin], [supervisor, officer], [worker, supervisor]]);
  const workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: WORKFLOW_NAME,
    version: 1,
    isActive: true,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'] },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'] },
    ],
    issueTransitions: [{ from: 'new', to: 'open', permittedRoles: ['Worker', 'Supervisor', 'Officer', 'Admin'] }],
    escalationRules: [],
  });
  task = await Task.create({
    title: `${TITLE} one`,
    scheme: scheme._id,
    worksite: { name: 'Issue Site', lat: 12.9, lng: 77.6 },
    jurisdiction,
    assignedTo: worker._id,
    assignedBy: officer._id,
    status: 'in_progress',
    currentStage: { key: 'evidence', label: 'Evidence capture' },
    workflow: workflow._id,
    workflowVersion: 1,
  });
  const login = await request(app).post('/api/auth/login').send({ email: OFFICER_EMAIL, password: PASSWORD });
  assert.equal(login.status, 200);
  officerToken = tokenFrom(login);
});

after(async () => {
  if (!canRun || !mongoose) return;
  await cleanup();
  if (savedMatrix) await PermissionMatrix.replaceOne({ _id: PermissionMatrix.GLOBAL_ID }, savedMatrix, { upsert: true });
  else await PermissionMatrix.deleteOne({ _id: PermissionMatrix.GLOBAL_ID });
  await mongoose.disconnect();
});

test('POST /issues accepts the contract body { taskId, reason, category, severity }', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .post('/api/issues')
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ taskId: String(task._id), reason: REASON, category: 'quality', severity: 'high' });
  assert.ok([200, 201].includes(res.status), `created, got ${res.status}: ${res.body.message}`);
  assert.equal(res.body.data.type, 'quality');
  assert.equal(res.body.data.severity, 'high');
  assert.equal(res.body.data.description, REASON);
  assert.ok(res.body.data.referenceNumber, 'issue has a reference');
});

test('POST /issues without a reason returns 422 naming the reason', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .post('/api/issues')
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ taskId: String(task._id), category: 'quality', severity: 'low' });
  assert.equal(res.status, 422);
  assert.equal(res.body.message, 'Reason is required');
});

test('comment then resolve on a reference work through the contract routes', async (context) => {
  if (!canRun) return context.skip('no test database');
  const created = await request(app)
    .post('/api/issues')
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ taskId: String(task._id), reason: 'Second issue for resolve', category: 'other', severity: 'low' });
  assert.ok([200, 201].includes(created.status));
  const ref = created.body.data.referenceNumber;

  const comment = await request(app)
    .post(`/api/issues/${ref}/comments`)
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ text: 'Checked with the site team' });
  assert.equal(comment.status, 201, comment.body.message);

  const resolved = await request(app)
    .post(`/api/issues/${ref}/resolve`)
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ note: 'Fixed on site' });
  assert.equal(resolved.status, 200, resolved.body.message);
  assert.equal(resolved.body.data.status, 'closed');
});

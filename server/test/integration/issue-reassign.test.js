const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// POST /issues/:ref/reassign { assigneeId, deadlineAt, note? } and GET /issues/:ref/assignees.
// Eligible reviewers: active Officer with the scheme granted and the same jurisdiction.
// (Contract §6 issue routes as the Issue Centre now calls them:
// POST /issues { taskId, reason, category?, severity? }, POST /issues/:ref/comments { text },
// POST /issues/:ref/resolve { note? }. Also checks the 422 for a missing reason.
const PASSWORD = 'Issue-Shape-Password-1!';
const OFFICER_EMAIL = 'is.officer@example.test';
const OFFICER2_EMAIL = 'is.officer2@example.test';
const WORKER_EMAIL = 'is.worker@example.test';
const ADMIN_EMAIL = 'reassign.admin@example.test';
const SUPERVISOR_EMAIL = 'reassign.supervisor@example.test';
const REASON = 'Reassign test reason';
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Issue contract shape workflow';
const TITLE = 'Issue reassign task';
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
let officer2;
let supervisor;
let worker;
let task;
let adminToken;
let issueRef;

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
  await User.deleteMany({ email: { $in: [OFFICER_EMAIL, OFFICER2_EMAIL, WORKER_EMAIL, ADMIN_EMAIL, SUPERVISOR_EMAIL] } });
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
  [admin, officer, officer2, supervisor, worker] = await User.create([
    { name: 'Reassign Admin', email: ADMIN_EMAIL, passwordHash, role: 'Admin' },
    { name: 'IS Officer', email: OFFICER_EMAIL, passwordHash, role: 'Officer', schemes: [scheme._id], jurisdiction },
    { name: 'IS Officer Two', email: OFFICER2_EMAIL, passwordHash, role: 'Officer', schemes: [scheme._id], jurisdiction },
    { name: 'Reassign Supervisor', email: SUPERVISOR_EMAIL, passwordHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction },
    { name: 'IS Worker', email: WORKER_EMAIL, passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction },
  ]);
  await linkReportingChain([[officer, admin], [officer2, admin], [supervisor, officer2], [worker, supervisor]]);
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
  const login = await request(app).post('/api/auth/login').send({ email: ADMIN_EMAIL, password: PASSWORD });
  assert.equal(login.status, 200);
  adminToken = tokenFrom(login);
});

after(async () => {
  if (!canRun || !mongoose) return;
  await cleanup();
  if (savedMatrix) await PermissionMatrix.replaceOne({ _id: PermissionMatrix.GLOBAL_ID }, savedMatrix, { upsert: true });
  else await PermissionMatrix.deleteOne({ _id: PermissionMatrix.GLOBAL_ID });
  await mongoose.disconnect();
});

test('setup: an issue exists for the reassign tests', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .post('/api/issues')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ taskId: String(task._id), reason: REASON, category: 'quality', severity: 'high' });
  assert.ok([200, 201].includes(res.status), res.body.message);
  issueRef = res.body.data.referenceNumber;
});

test('assignees list includes the eligible Officer and excludes the Worker', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app).get(`/api/issues/${issueRef}/assignees`).set('Authorization', `Bearer ${adminToken}`);
  assert.equal(res.status, 200);
  const ids = res.body.data.map((u) => String(u._id));
  assert.ok(ids.includes(String(officer2._id)), 'second officer is eligible');
  assert.ok(!ids.includes(String(worker._id)), 'worker is not eligible');
});

test('reassign refuses a past deadline with 422', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .post(`/api/issues/${issueRef}/reassign`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ assigneeId: String(officer2._id), deadlineAt: '2001-01-01T00:00:00Z' });
  assert.equal(res.status, 422);
  assert.match(res.body.message, /deadlineAt/);
});

test('reassign refuses an ineligible assignee (Worker) with 422', async (context) => {
  if (!canRun) return context.skip('no test database');
  const deadlineAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const res = await request(app)
    .post(`/api/issues/${issueRef}/reassign`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ assigneeId: String(worker._id), deadlineAt });
  assert.equal(res.status, 422);
  assert.match(res.body.message, /authorized/);
});

test('reassign to an eligible Officer sets routedTo and the SLA deadline, then refuses a repeat with 409', async (context) => {
  if (!canRun) return context.skip('no test database');
  const deadlineAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const res = await request(app)
    .post(`/api/issues/${issueRef}/reassign`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ assigneeId: String(officer2._id), deadlineAt, note: 'Covering the ward' });
  assert.equal(res.status, 200, res.body.message);
  assert.equal(String(res.body.data.issue.routedTo), String(officer2._id));
  assert.equal(new Date(res.body.data.issue.slaDueAt).toISOString(), deadlineAt);

  const repeat = await request(app)
    .post(`/api/issues/${issueRef}/reassign`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ assigneeId: String(officer2._id), deadlineAt });
  assert.equal(repeat.status, 409);
});

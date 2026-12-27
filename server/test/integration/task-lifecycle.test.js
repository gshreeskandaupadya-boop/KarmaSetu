const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

const PASSWORD = 'Lifecycle-Test-Password-1!';
const EMAILS = ['tl.officer@example.test', 'tl.admin@example.test', 'tl.worker@example.test', 'tl.worker2@example.test', 'tl.outside@example.test', 'tl.supervisor@example.test'];
const SCHEME_CODE = 'VBGRAMG';
let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let WorkflowDefinition;
let AuditLog;
let LoginAttemptBucket;
let scheme;
let officer;
let admin;
let worker;
let worker2;
let outside;
let supervisor;
let workflow;
let officerToken;
let adminToken;
let workerToken;
let worker2Token;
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

async function newTask(overrides = {}) {
  const task = await Task.create({
    title: 'Lifecycle fixture task',
    description: 'Created for lifecycle tests',
    scheme: scheme._id,
    worksite: { name: 'Lifecycle Site', lat: 12.91, lng: 77.61 },
    jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' },
    assignedTo: worker._id,
    assignedBy: officer._id,
    status: 'assigned',
    currentStage: { key: 'assignment', label: 'Assigned' },
    workflow: workflow._id,
    workflowVersion: workflow.version,
    assignmentHistory: [{ assignedTo: worker._id, assignedBy: officer._id, note: 'Initial assignment' }],
    statusHistory: [{ status: 'assigned', stageKey: 'assignment', by: officer._id, note: 'Task assigned' }],
    ...overrides,
  });
  createdTaskIds.push(task._id);
  return task;
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run task lifecycle tests');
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
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  AuditLog = require('../../models/AuditLog');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init()]);
  // Only this file's fixtures are touched; other integration files share the database.
  await cleanup();
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.create({ code: SCHEME_CODE, name: 'Task Lifecycle Test Scheme' });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const jurisdiction = { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' };
  [officer, admin, worker, worker2, outside, supervisor] = await User.create([
    { name: 'TL Officer', email: EMAILS[0], passwordHash, role: 'Officer', schemes: [scheme._id], jurisdiction },
    { name: 'TL Admin', email: EMAILS[1], passwordHash, role: 'Admin' },
    { name: 'TL Worker', email: EMAILS[2], passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction },
    { name: 'TL Worker Two', email: EMAILS[3], passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction },
    { name: 'TL Outside', email: EMAILS[4], passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction: { district: 'Other District', block: 'East', gramPanchayat: 'GP-9' } },
    { name: 'TL Supervisor', email: EMAILS[5], passwordHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction },
  ]);
  await linkReportingChain([[officer, admin], [supervisor, officer], [worker, supervisor], [worker2, supervisor], [outside, supervisor]]);
  workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: 'Task lifecycle test workflow',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assigned', order: 0, permittedRoles: ['Officer', 'Admin'] },
      { key: 'execution', label: 'Execution', order: 1, permittedRoles: ['Worker', 'Supervisor'] },
      { key: 'closure', label: 'Closure', order: 2, permittedRoles: ['Officer', 'Admin'] },
      { key: 'complete', label: 'Complete', order: 3, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [
      { from: 'assignment', to: 'execution', permittedRoles: ['Worker', 'Supervisor'] },
      { from: 'closure', to: 'complete', permittedRoles: ['Officer', 'Admin'] },
    ],
    issueTransitions: [{ from: 'new', to: 'open', permittedRoles: ['Worker', 'Supervisor', 'Officer', 'Admin'] }],
    evidenceRequirements: { photo: false, geoTag: false, timestamp: true, remarks: false },
    escalationRules: [],
    isActive: true,
  });
  officerToken = await loginAs(EMAILS[0]);
  adminToken = await loginAs(EMAILS[1]);
  workerToken = await loginAs(EMAILS[2]);
  worker2Token = await loginAs(EMAILS[3]);
});

async function cleanup() {
  const users = await User.find({ email: { $in: EMAILS } }).select('_id').lean();
  const userIds = users.map((u) => u._id);
  const schemes = await Scheme.find({ code: SCHEME_CODE }).select('_id').lean();
  await Task.deleteMany({ $or: [{ scheme: { $in: schemes.map((s) => s._id) } }, { assignedTo: { $in: userIds } }] });
  await WorkflowDefinition.deleteMany({ scheme: { $in: schemes.map((s) => s._id) } });
  await User.deleteMany({ email: { $in: EMAILS } });
  await Scheme.deleteMany({ code: SCHEME_CODE });
}

after(async () => {
  if (!canRun) return;
  await cleanup();
  await mongoose.disconnect();
});

test('every task gets a unique KS-#### code when it is created', { skip: !canRun }, async () => {
  const a = await newTask();
  const b = await newTask();
  assert.match(a.code, /^KS-\d{4,}$/);
  assert.match(b.code, /^KS-\d{4,}$/);
  assert.notEqual(a.code, b.code);
  assert.ok(Number(a.code.slice(3)) > Task.TASK_CODE_BASE);
});

test('GET /api/tasks/:ref finds a task by code and answers 404 for unknown or malformed refs', { skip: !canRun }, async () => {
  const task = await newTask();
  const found = await request(app).get(`/api/tasks/${task.code}`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(found.status, 200);
  assert.equal(found.body.data.task.code, task.code);
  const lower = await request(app).get(`/api/tasks/${task.code.toLowerCase()}`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(lower.status, 200, 'codes are matched case-insensitively');
  const unknown = await request(app).get('/api/tasks/KS-999999999').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(unknown.status, 404);
  const malformed = await request(app).get('/api/tasks/not-a-ref').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(malformed.status, 404);
  const anonymous = await request(app).get(`/api/tasks/${task.code}`);
  assert.equal(anonymous.status, 401);
});

test('an Officer assigns a task by code to an in-jurisdiction worker and the history grows', { skip: !canRun }, async () => {
  const task = await newTask();
  const res = await request(app).post(`/api/tasks/${task.code}/assign`)
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ workerId: String(worker2._id), note: 'Covering the site visit' });
  assert.equal(res.status, 200, res.text);
  const persisted = await Task.findById(task._id).lean();
  assert.equal(String(persisted.assignedTo), String(worker2._id));
  assert.equal(persisted.assignmentHistory.length, 2);
  assert.equal(persisted.assignmentHistory[1].note, 'Covering the site visit');
  const audit = await AuditLog.findOne({ action: 'task.assign', entityId: task._id }).lean();
  assert.ok(audit, 'task.assign is audited');
});

test('assignment is refused for non-Officer roles, out-of-jurisdiction workers, unknown users and started tasks', { skip: !canRun }, async () => {
  const task = await newTask();
  const byWorker = await request(app).post(`/api/tasks/${task.code}/assign`).set('Authorization', `Bearer ${workerToken}`).send({ workerId: String(worker2._id) });
  assert.equal(byWorker.status, 403);
  const outsideJurisdiction = await request(app).post(`/api/tasks/${task.code}/assign`).set('Authorization', `Bearer ${officerToken}`).send({ workerId: String(outside._id) });
  assert.equal(outsideJurisdiction.status, 422);
  const unknownUser = await request(app).post(`/api/tasks/${task.code}/assign`).set('Authorization', `Bearer ${officerToken}`).send({ workerId: '000000000000000000000001' });
  assert.equal(unknownUser.status, 422);
  const malformed = await request(app).post(`/api/tasks/${task.code}/assign`).set('Authorization', `Bearer ${officerToken}`).send({ workerId: 'nope' });
  assert.equal(malformed.status, 422);
  const sameAssignee = await request(app).post(`/api/tasks/${task.code}/assign`).set('Authorization', `Bearer ${officerToken}`).send({ workerId: String(worker._id) });
  assert.equal(sameAssignee.status, 422);
  await Task.updateOne({ _id: task._id }, { $set: { status: 'in_progress' } });
  const started = await request(app).post(`/api/tasks/${task.code}/assign`).set('Authorization', `Bearer ${officerToken}`).send({ workerId: String(worker2._id) });
  assert.equal(started.status, 409);
  const unchanged = await Task.findById(task._id).lean();
  assert.equal(String(unchanged.assignedTo), String(worker._id), 'refused assignments change nothing');
});

test('the assigned worker starts the task by code; the status and stage advance and are audited', { skip: !canRun }, async () => {
  const task = await newTask();
  const res = await request(app).post(`/api/tasks/${task.code}/start`).set('Authorization', `Bearer ${workerToken}`).send({ note: 'On site' });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.status, 'in_progress');
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'in_progress');
  assert.equal(persisted.currentStage.key, 'execution');
  assert.equal(persisted.statusHistory.at(-1).note, 'On site');
  const audit = await AuditLog.findOne({ action: 'task.status.update', entityId: task._id }).lean();
  assert.ok(audit, 'task.status.update is audited');
});

test('start is refused for other workers, for Admin (not a permitted transition role), and twice', { skip: !canRun }, async () => {
  const task = await newTask();
  const otherWorker = await request(app).post(`/api/tasks/${task.code}/start`).set('Authorization', `Bearer ${worker2Token}`).send({});
  assert.equal(otherWorker.status, 403);
  const admin403 = await request(app).post(`/api/tasks/${task.code}/start`).set('Authorization', `Bearer ${adminToken}`).send({});
  assert.equal(admin403.status, 403);
  const first = await request(app).post(`/api/tasks/${task.code}/start`).set('Authorization', `Bearer ${workerToken}`).send({});
  assert.equal(first.status, 200);
  const again = await request(app).post(`/api/tasks/${task.code}/start`).set('Authorization', `Bearer ${workerToken}`).send({});
  assert.equal(again.status, 422);
  const missing = await request(app).post('/api/tasks/KS-999999999/start').set('Authorization', `Bearer ${workerToken}`).send({});
  assert.equal(missing.status, 404);
});

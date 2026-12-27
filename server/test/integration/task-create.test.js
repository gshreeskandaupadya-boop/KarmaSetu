const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// POST /api/tasks (Officer create-task screen). Wrong inputs must come back as
// 422 with field-level errors, never as a 500 from a bad ObjectId or date.
const PASSWORD = 'Create-Test-Password-1!';
const OFFICER_EMAIL = 'cr.officer@example.test';
const WORKER_EMAIL = 'cr.worker@example.test';
const ADMIN_EMAIL = 'cr.admin@example.test';
const SUPERVISOR_EMAIL = 'cr.supervisor@example.test';
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Create task test workflow';
const TITLE = 'Create test task';
const jurisdiction = { district: 'Create District', block: 'East', gramPanchayat: 'GP-C1' };

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let WorkflowDefinition;
let LoginAttemptBucket;
let PermissionMatrix;
let savedMatrix;
let scheme;
let admin;
let officer;
let supervisor;
let worker;
let token;

// Cookie-authenticated unsafe requests need an allowed Origin (CSRF guard). API clients
// send the same session token as a Bearer header, as the contract allows.
function tokenFrom(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'login sets the session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

async function cleanup() {
  await Task.deleteMany({ title: new RegExp(`^${TITLE}`) });
  await User.deleteMany({ email: { $in: [OFFICER_EMAIL, WORKER_EMAIL, ADMIN_EMAIL, SUPERVISOR_EMAIL] } });
  await WorkflowDefinition.deleteMany({ name: WORKFLOW_NAME });
}

function validBody(overrides = {}) {
  return {
    title: TITLE,
    description: 'Created by the create-task test',
    scheme: String(scheme._id),
    worksite: { name: 'Create Site', lat: 12.9, lng: 77.6 },
    assignedTo: String(worker._id),
    priority: 'medium',
    ...overrides,
  };
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run task create tests');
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
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  PermissionMatrix = require('../../models/PermissionMatrix');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init()]);
  // Other test files can leave a global permission matrix that denies Officer task access.
  // Save it, use the default matrix for this file, and restore it in after().
  savedMatrix = await PermissionMatrix.findById(PermissionMatrix.GLOBAL_ID).lean();
  await PermissionMatrix.deleteOne({ _id: PermissionMatrix.GLOBAL_ID });
  await cleanup();
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (create tests)' } }, { upsert: true, new: true });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  [admin, officer, supervisor, worker] = await User.create([
    { name: 'CR Admin', email: ADMIN_EMAIL, passwordHash, role: 'Admin' },
    { name: 'CR Officer', email: OFFICER_EMAIL, passwordHash, role: 'Officer', schemes: [scheme._id], jurisdiction },
    { name: 'CR Supervisor', email: SUPERVISOR_EMAIL, passwordHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction },
    { name: 'CR Worker', email: WORKER_EMAIL, passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction },
  ]);
  await linkReportingChain([[officer, admin], [supervisor, officer], [worker, supervisor]]);
  await WorkflowDefinition.create({
    scheme: scheme._id,
    name: WORKFLOW_NAME,
    version: 1,
    isActive: true,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'] },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'] },
    ],
  });
  const login = await request(app).post('/api/auth/login').send({ email: OFFICER_EMAIL, password: PASSWORD });
  assert.equal(login.status, 200);
  token = tokenFrom(login);
});

after(async () => {
  if (!canRun || !mongoose) return;
  await cleanup();
  if (savedMatrix) await PermissionMatrix.replaceOne({ _id: PermissionMatrix.GLOBAL_ID }, savedMatrix, { upsert: true });
  else await PermissionMatrix.deleteOne({ _id: PermissionMatrix.GLOBAL_ID });
  await mongoose.disconnect();
});

test('a valid create returns 201 at the first workflow stage', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app).post('/api/tasks').set('Authorization', `Bearer ${token}`).send(validBody());
  assert.equal(res.status, 201);
  assert.equal(res.body.data.currentStage.label, 'Assignment');
  assert.equal(res.body.data.status, 'assigned');
});

test('a malformed scheme ID returns 422 with a scheme field error, not 500', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app).post('/api/tasks').set('Authorization', `Bearer ${token}`).send(validBody({ scheme: 'not-an-id' }));
  assert.equal(res.status, 422);
  assert.ok(res.body.errors.some((e) => e.field === 'scheme'));
});

test('a malformed assignee ID returns 422 with an assignedTo field error, not 500', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app).post('/api/tasks').set('Authorization', `Bearer ${token}`).send(validBody({ assignedTo: '123' }));
  assert.equal(res.status, 422);
  assert.ok(res.body.errors.some((e) => e.field === 'assignedTo'));
});

test('an invalid deadline returns 422 with a deadline field error', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app).post('/api/tasks').set('Authorization', `Bearer ${token}`).send(validBody({ deadline: 'next tuesday-ish' }));
  assert.equal(res.status, 422);
  assert.ok(res.body.errors.some((e) => e.field === 'deadline'));
});

test('missing title and worksite coordinates are reported per field', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .post('/api/tasks')
    .set('Authorization', `Bearer ${token}`)
    .send(validBody({ title: '', worksite: { name: '', lat: '', lng: '' } }));
  assert.equal(res.status, 422);
  const fields = res.body.errors.map((e) => e.field);
  for (const field of ['title', 'worksite.name', 'worksite.lat', 'worksite.lng']) assert.ok(fields.includes(field), `${field} reported`);
});

test('a Worker cannot create tasks', async (context) => {
  if (!canRun) return context.skip('no test database');
  const login = await request(app).post('/api/auth/login').send({ email: WORKER_EMAIL, password: PASSWORD });
  assert.equal(login.status, 200);
  const res = await request(app).post('/api/tasks').set('Authorization', `Bearer ${tokenFrom(login)}`).send(validBody());
  assert.equal(res.status, 403);
});

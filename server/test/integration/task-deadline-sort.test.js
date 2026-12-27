const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Officer task list: deadline ordering keeps undated tasks last, and malformed
// scheme/assignee filter IDs are rejected with 422 instead of reaching Mongo.
const PASSWORD = 'Deadline-Test-Password-1!';
const OFFICER_EMAIL = 'dl.officer@example.test';
const WORKER_EMAIL = 'dl.worker@example.test';
const ADMIN_EMAIL = 'dl.admin@example.test';
const SUPERVISOR_EMAIL = 'dl.supervisor@example.test';
const SCHEME_CODE = 'JJM';
const TITLE_PREFIX = 'Deadline order fixture';
const jurisdiction = { district: 'Deadline District', block: 'West', gramPanchayat: 'GP-D1' };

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

async function cleanup() {
  const users = await User.find({ email: { $in: [OFFICER_EMAIL, WORKER_EMAIL, ADMIN_EMAIL, SUPERVISOR_EMAIL] } }).select('_id').lean();
  const userIds = users.map((u) => u._id);
  await Task.deleteMany({ title: new RegExp(`^${TITLE_PREFIX}`) });
  await User.deleteMany({ email: { $in: [OFFICER_EMAIL, WORKER_EMAIL, ADMIN_EMAIL, SUPERVISOR_EMAIL] } });
  await WorkflowDefinition.deleteMany({ name: 'Deadline order workflow', scheme: { $exists: true } });
  return userIds;
}

function tokenFrom(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'login sets the session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run task deadline tests');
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
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (deadline tests)' } }, { upsert: true, new: true });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  [admin, officer, supervisor, worker] = await User.create([
    { name: 'DL Admin', email: ADMIN_EMAIL, passwordHash, role: 'Admin' },
    { name: 'DL Officer', email: OFFICER_EMAIL, passwordHash, role: 'Officer', schemes: [scheme._id], jurisdiction },
    { name: 'DL Supervisor', email: SUPERVISOR_EMAIL, passwordHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction },
    { name: 'DL Worker', email: WORKER_EMAIL, passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction },
  ]);
  await linkReportingChain([[officer, admin], [supervisor, officer], [worker, supervisor]]);
  const workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: 'Deadline order workflow',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'] },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'] },
    ],
  });
  const base = { scheme: scheme._id, worksite: { name: 'Deadline Site', lat: 12.9, lng: 77.6 }, jurisdiction, assignedTo: worker._id, assignedBy: officer._id, status: 'assigned', currentStage: { key: 'assignment', label: 'Assignment' }, workflow: workflow._id, workflowVersion: 1 };
  const now = Date.now();
  await Task.create([
    { ...base, title: `${TITLE_PREFIX} late`, deadline: new Date(now + 9 * 86400000) },
    { ...base, title: `${TITLE_PREFIX} undated` },
    { ...base, title: `${TITLE_PREFIX} soon`, deadline: new Date(now + 86400000) },
    { ...base, title: `${TITLE_PREFIX} middle`, deadline: new Date(now + 4 * 86400000) },
  ]);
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

test('sortBy=deadline asc lists earliest deadlines first and undated tasks last', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .get('/api/tasks')
    .query({ sortBy: 'deadline', sortOrder: 'asc', q: TITLE_PREFIX, limit: 10 })
    .set('Cookie', `karmasetu_session=${encodeURIComponent(token)}`);
  assert.equal(res.status, 200);
  const titles = res.body.data.items.map((t) => t.title.replace(`${TITLE_PREFIX} `, ''));
  assert.deepEqual(titles, ['soon', 'middle', 'late', 'undated']);
});

test('sortBy=deadline pages without losing or duplicating undated tasks', async (context) => {
  if (!canRun) return context.skip('no test database');
  const seen = [];
  for (const page of [1, 2]) {
    const res = await request(app)
      .get('/api/tasks')
      .query({ sortBy: 'deadline', sortOrder: 'asc', q: TITLE_PREFIX, limit: 2, page })
      .set('Cookie', `karmasetu_session=${encodeURIComponent(token)}`);
    assert.equal(res.status, 200);
    seen.push(...res.body.data.items.map((t) => t.title));
  }
  assert.equal(new Set(seen).size, 4);
  assert.equal(seen.at(-1), `${TITLE_PREFIX} undated`);
});

test('a malformed scheme filter returns 422, not a server error', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .get('/api/tasks')
    .query({ scheme: 'not-an-id' })
    .set('Cookie', `karmasetu_session=${encodeURIComponent(token)}`);
  assert.equal(res.status, 422);
  assert.equal(res.body.success, false);
});

test('a malformed assignee filter returns 422 on the deadline sort path too', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .get('/api/tasks')
    .query({ assignedTo: '123', sortBy: 'deadline' })
    .set('Cookie', `karmasetu_session=${encodeURIComponent(token)}`);
  assert.equal(res.status, 422);
});

test('a valid scheme filter with deadline sort is cast and returns the fixtures', async (context) => {
  if (!canRun) return context.skip('no test database');
  const res = await request(app)
    .get('/api/tasks')
    .query({ scheme: String(scheme._id), assignedTo: String(worker._id), sortBy: 'deadline', sortOrder: 'asc', q: TITLE_PREFIX })
    .set('Cookie', `karmasetu_session=${encodeURIComponent(token)}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.items.length, 4);
  assert.equal(res.body.data.items[0].scheme.code, SCHEME_CODE);
});

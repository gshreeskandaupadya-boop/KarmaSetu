const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Contract POST /tasks/:ref/evidence { photos, remark, location: { lat, lng, accuracyM }, phase }.
// Includes the demo gates (offline → 503 "Network lost", fail-next-upload once) that the
// legacy /evidence route had, so the offline and retry demos still work on the contract path.
const PASSWORD = 'Evidence-Contract-Password-1!';
const WORKER_EMAIL = 'ec.worker@example.test';
const OFFICER_EMAIL = 'ec.officer@example.test';
const ADMIN_EMAIL = 'ec.admin@example.test';
const SUPERVISOR_EMAIL = 'ec.supervisor@example.test';
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Evidence contract workflow';
const TITLE = 'Evidence contract task';
const jurisdiction = { district: 'Evidence District', block: 'Plain', gramPanchayat: 'GP-E1' };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let Evidence;
let WorkflowDefinition;
let LoginAttemptBucket;
let setDemoState;
let scheme;
let admin;
let worker;
let officer;
let supervisor;
let workflow;
let workerToken;
const createdTaskIds = [];
let officerToken;

function tokenFrom(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'login sets the session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

async function newTask() {
  const task = await Task.create({
    title: `${TITLE} ${Math.random().toString(36).slice(2, 8)}`,
    scheme: scheme._id,
    worksite: { name: 'Evidence Site', lat: 12.9, lng: 77.6 },
    jurisdiction,
    assignedTo: worker._id,
    assignedBy: officer._id,
    status: 'in_progress',
    currentStage: { key: 'evidence', label: 'Evidence capture' },
    workflow: workflow._id,
    workflowVersion: workflow.version,
    assignmentHistory: [{ assignedTo: worker._id, assignedBy: officer._id, note: 'Initial assignment' }],
    statusHistory: [{ status: 'in_progress', stageKey: 'evidence', by: worker._id, note: 'Started' }],
  });
  createdTaskIds.push(task._id);
  return task;
}

function submit(task, token, { photos = 2, remark = 'Site work done', location = JSON.stringify({ lat: 12.9, lng: 77.6, accuracyM: 8 }) } = {}) {
  let req = request(app).post(`/api/tasks/${task._id}/evidence`).set('Authorization', `Bearer ${token}`);
  for (let i = 0; i < photos; i += 1) req = req.attach('photos', JPEG, { filename: `site-${i}.jpg`, contentType: 'image/jpeg' });
  return req.field('remark', remark).field('location', location).field('phase', 'initial').field('geoSource', 'browser');
}

async function cleanup() {
  const ids = createdTaskIds.slice();
  const rows = await Evidence.find({ task: { $in: ids } }).select('+storageKey +extraPhotoKeys').lean();
  const { deletePhoto } = require('../../services/photoStore');
  await Promise.all(rows.flatMap((row) => [row.storageKey, ...(row.extraPhotoKeys || [])])
    .filter((key) => mongoose.isValidObjectId(key)).map((key) => deletePhoto(key)));
  await Evidence.deleteMany({ task: { $in: ids } });
  await Task.deleteMany({ _id: { $in: ids } });
  await User.deleteMany({ email: { $in: [WORKER_EMAIL, OFFICER_EMAIL, ADMIN_EMAIL, SUPERVISOR_EMAIL] } });
  await WorkflowDefinition.deleteMany({ name: WORKFLOW_NAME });
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run contract evidence tests');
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
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  ({ setDemoState } = require('../../services/demoState'));
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), Evidence.init(), WorkflowDefinition.init()]);
  await cleanup();
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (evidence tests)' } }, { upsert: true, new: true });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  [admin, officer, supervisor, worker] = await User.create([
    { name: 'EC Admin', email: ADMIN_EMAIL, passwordHash, role: 'Admin' },
    { name: 'EC Officer', email: OFFICER_EMAIL, passwordHash, role: 'Officer', schemes: [scheme._id], jurisdiction },
    { name: 'EC Supervisor', email: SUPERVISOR_EMAIL, passwordHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction },
    { name: 'EC Worker', email: WORKER_EMAIL, passwordHash, role: 'Worker', schemes: [scheme._id], jurisdiction },
  ]);
  await linkReportingChain([[officer, admin], [supervisor, officer], [worker, supervisor]]);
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
    transitions: [{ from: 'assignment', to: 'evidence', permittedRoles: ['Supervisor', 'Worker'] }],
    issueTransitions: [],
    evidenceRequirements: { photo: true, geoTag: true, timestamp: true, remarks: true, maxPhotoMb: 5, allowedFormats: ['jpg', 'jpeg', 'png'] },
    escalationRules: [],
    isActive: true,
  });
  const workerLogin = await request(app).post('/api/auth/login').send({ email: WORKER_EMAIL, password: PASSWORD });
  assert.equal(workerLogin.status, 200);
  workerToken = tokenFrom(workerLogin);
  const officerLogin = await request(app).post('/api/auth/login').send({ email: OFFICER_EMAIL, password: PASSWORD });
  assert.equal(officerLogin.status, 200);
  officerToken = tokenFrom(officerLogin);
});

after(async () => {
  if (!canRun || !mongoose) return;
  if (setDemoState) await setDemoState({ offline: false, failNextUpload: false });
  await cleanup();
  await mongoose.disconnect();
});

test('Worker submits photos[] with remark and location JSON to the contract route', async (context) => {
  if (!canRun) return context.skip('no test database');
  const task = await newTask();
  const res = await submit(task, workerToken);
  assert.ok([200, 201].includes(res.status), `accepted, got ${res.status}: ${res.body.message}`);
  const list = await request(app).get(`/api/tasks/${task._id}/evidence`).set('Authorization', `Bearer ${workerToken}`);
  assert.equal(list.status, 200);
  assert.ok(list.body.data.length >= 1, 'evidence is stored for the task');
  assert.ok(list.body.data.every((row) => row.remarks === 'Site work done'), 'remark is mapped from the contract field');
});

test('a malformed location returns 422 with a location field error', async (context) => {
  if (!canRun) return context.skip('no test database');
  const task = await newTask();
  const res = await submit(task, workerToken, { location: '{not json' });
  assert.equal(res.status, 422);
  assert.ok(res.body.errors.some((e) => e.field === 'location'));
});

test('the offline gate returns 503 Network lost on the contract route, then the upload works once back online', async (context) => {
  if (!canRun) return context.skip('no test database');
  const task = await newTask();
  await setDemoState({ offline: true });
  try {
    const blocked = await submit(task, workerToken);
    assert.equal(blocked.status, 503);
    assert.equal(blocked.body.message, 'Network lost');
  } finally {
    await setDemoState({ offline: false });
  }
  const retried = await submit(task, workerToken);
  assert.ok([200, 201].includes(retried.status), `retry after reconnect, got ${retried.status}`);
});

test('arming a failed upload fails the next contract upload once, and the retry succeeds', async (context) => {
  if (!canRun) return context.skip('no test database');
  const task = await newTask();
  await setDemoState({ failNextUpload: true });
  const failed = await submit(task, workerToken);
  assert.equal(failed.status, 503);
  assert.equal(failed.body.message, 'Network lost');
  const retried = await submit(task, workerToken);
  assert.ok([200, 201].includes(retried.status), `retry succeeds, got ${retried.status}`);
});

test('an Officer cannot submit evidence on the contract route', async (context) => {
  if (!canRun) return context.skip('no test database');
  const task = await newTask();
  const res = await submit(task, officerToken);
  assert.equal(res.status, 403);
});

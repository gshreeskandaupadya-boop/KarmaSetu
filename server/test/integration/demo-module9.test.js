const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Module 9: demo routes (state, offline, advance-time, fail-next-upload, reset). Uses the VBGRAMG scheme
// with its own users, tasks and issues. Demo switches are global, so each test restores them.
const PASSWORD = 'Demo-Module9-Password-1!';
const EMAILS = {
  admin: 'dm9.admin@example.test',
  officer: 'dm9.officer@example.test',
  supervisor: 'dm9.supervisor@example.test',
  worker: 'dm9.worker@example.test',
};
const SCHEME_CODE = 'VBGRAMG';
const WORKFLOW_NAME = 'Demo module 9 test workflow';
const TITLE_PREFIX = 'Demo module 9 fixture';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 9)]);

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let Issue;
let Evidence;
let WorkflowDefinition;
let LocalDraft;
let SyncQueueItem;
let DemoState;
let AuditLog;
let scheme;
let workflow;
const tokens = {};
const ids = {};
const jurisdiction = { district: 'Demo District', block: 'West', gramPanchayat: 'GP-D9' };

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

async function cleanup() {
  const userDocs = await User.find({ email: { $in: Object.values(EMAILS) } }).select('_id').lean();
  const userIds = userDocs.map((u) => u._id);
  const tasks = await Task.find({ title: new RegExp(`^${TITLE_PREFIX}`) }).select('_id').lean();
  const taskIds = tasks.map((t) => t._id);
  await Issue.deleteMany({ task: { $in: taskIds } });
  await Evidence.deleteMany({ task: { $in: taskIds } });
  await SyncQueueItem.deleteMany({ $or: [{ owner: { $in: userIds } }, { task: { $in: taskIds } }] });
  await LocalDraft.deleteMany({ owner: { $in: userIds } });
  await Task.deleteMany({ _id: { $in: taskIds } });
  if (scheme) await WorkflowDefinition.deleteMany({ scheme: scheme._id, name: WORKFLOW_NAME });
  await User.deleteMany({ email: { $in: Object.values(EMAILS) } });
}

async function newTask(label) {
  return Task.create({
    title: `${TITLE_PREFIX} ${label}`,
    description: 'Created for demo tool tests',
    scheme: scheme._id,
    worksite: { name: 'Demo Site', lat: 12.9, lng: 77.6 },
    jurisdiction,
    assignedTo: ids.worker,
    assignedBy: ids.supervisor,
    status: 'in_progress',
    currentStage: { key: 'evidence', label: 'Evidence capture' },
    workflow: workflow._id,
    workflowVersion: workflow.version,
    assignmentHistory: [{ assignedTo: ids.worker, assignedBy: ids.supervisor, note: 'Demo fixture' }],
    statusHistory: [{ status: 'assigned', stageKey: 'assignment', by: ids.supervisor, note: 'Task assigned' }],
  });
}

async function enqueue(clientId, taskId, expectStatus = 201) {
  const res = await request(app).post('/api/sync/queue').set('Authorization', `Bearer ${tokens.worker}`)
    .field('clientId', clientId).field('taskId', String(taskId)).field('lat', '12.9').field('lng', '77.6')
    .field('capturedAt', new Date().toISOString()).field('remarks', 'Demo upload')
    .attach('photo', JPEG, { filename: `${clientId}.jpg`, contentType: 'image/jpeg' });
  assert.equal(res.status, expectStatus, res.text);
  return res.body.data;
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run demo tool tests');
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
  Evidence = require('../../models/Evidence');
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  LocalDraft = require('../../models/LocalDraft');
  SyncQueueItem = require('../../models/SyncQueueItem');
  DemoState = require('../../models/DemoState');
  AuditLog = require('../../models/AuditLog');
  const LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), Issue.init(), Evidence.init(), LocalDraft.init(), SyncQueueItem.init(), DemoState.init()]);
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Village Sanitation (demo tests)' } }, { upsert: true, new: true });
  await cleanup();
  await DemoState.deleteMany({});
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const granted = [scheme._id];
  const created = await User.create([
    { name: 'DM Admin', email: EMAILS.admin, passwordHash, role: 'Admin', schemes: granted, jurisdiction },
    { name: 'DM Officer', email: EMAILS.officer, passwordHash, role: 'Officer', schemes: granted, jurisdiction },
    { name: 'DM Supervisor', email: EMAILS.supervisor, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'DM Worker', email: EMAILS.worker, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
  ]);
  const byEmail = Object.fromEntries(created.map((u) => [u.email, u]));
  ids.worker = byEmail[EMAILS.worker]._id;
  ids.supervisor = byEmail[EMAILS.supervisor]._id;
  const latest = await WorkflowDefinition.findOne({ scheme: scheme._id }).sort({ version: -1 }).select('version').lean();
  workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: WORKFLOW_NAME,
    version: (latest?.version || 0) + 1,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'] },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'] },
      { key: 'complete', label: 'Complete', order: 3, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [{ from: 'assignment', to: 'evidence', permittedRoles: ['Supervisor', 'Worker'] }],
    issueTransitions: [{ from: 'new', to: 'open', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] }],
    evidenceRequirements: { photo: true, geoTag: true, timestamp: true, remarks: false, maxPhotoMb: 5, allowedFormats: ['jpg', 'jpeg', 'png'], minPhotos: 1 },
    escalationRules: [],
    isActive: false,
  });
  for (const key of Object.keys(EMAILS)) tokens[key] = await loginAs(EMAILS[key]);
});

after(async () => {
  if (!canRun) return;
  await DemoState.deleteMany({});
  await cleanup();
  await mongoose.disconnect();
});

const get = (path, token) => request(app).get(path).set('Authorization', `Bearer ${token}`);
const post = (path, token, body) => request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);

test('every demo route is Admin only, and anonymous callers are refused', { skip: !canRun }, async () => {
  assert.equal((await request(app).get('/api/demo/state')).status, 401);
  for (const role of ['officer', 'supervisor', 'worker']) {
    assert.equal((await get('/api/demo/state', tokens[role])).status, 403, `${role} state`);
    assert.equal((await post('/api/demo/offline', tokens[role], { offline: true })).status, 403, `${role} offline`);
    assert.equal((await post('/api/demo/advance-time', tokens[role], { hours: 1 })).status, 403, `${role} advance`);
    assert.equal((await post('/api/demo/fail-next-upload', tokens[role], { fail: true })).status, 403, `${role} fail`);
    assert.equal((await post('/api/demo/reset', tokens[role], {})).status, 403, `${role} reset`);
  }
  const state = await get('/api/demo/state', tokens.admin);
  assert.equal(state.status, 200);
  assert.equal(state.body.data.offline, false);
  assert.equal(state.body.data.failNextUpload, false);
  assert.equal(state.body.data.offsetHours, 0);
});

test('the simulated network blocks uploads and sync, while queueing still works; the switch is validated', { skip: !canRun }, async () => {
  assert.equal((await post('/api/demo/offline', tokens.admin, {})).status, 422);
  assert.equal((await post('/api/demo/offline', tokens.admin, { offline: 'yes' })).status, 422);

  const task = await newTask('offline-switch');
  ids.task = String(task._id);
  const beforeOffline = await enqueue('dm9-before-offline', task._id);
  assert.equal(beforeOffline.status, 'queued');

  const off = await post('/api/demo/offline', tokens.admin, { offline: true });
  assert.equal(off.status, 200, off.text);
  assert.equal(off.body.data.offline, true);
  assert.equal(off.body.data.browserOnline, false);

  const blocked = await post('/api/sync/queue/sync', tokens.worker, {});
  assert.equal(blocked.status, 503);
  assert.equal(blocked.body.message, 'Network lost');
  const directUpload = await request(app).post('/api/evidence').set('Authorization', `Bearer ${tokens.worker}`)
    .field('taskId', ids.task).attach('photo', JPEG, { filename: 'direct.jpg', contentType: 'image/jpeg' });
  assert.equal(directUpload.status, 503);
  assert.equal(directUpload.body.message, 'Network lost');
  assert.equal(await Evidence.countDocuments({ task: task._id }), 0, 'a refused upload creates no evidence');

  // A second task, so both items are valid when the network returns and the queue empties.
  const task2 = await newTask('offline-queued');
  const queuedOffline = await enqueue('dm9-while-offline', task2._id);
  assert.equal(queuedOffline.status, 'queued', 'uploads can be queued while offline');

  assert.equal((await post('/api/demo/offline', tokens.admin, { offline: false })).status, 200);
  const synced = await post('/api/sync/queue/sync', tokens.worker, {});
  assert.equal(synced.status, 200, synced.text);
  assert.equal(synced.body.data.synced, 2, 'both queued items sync once the network is back');
  assert.equal(await SyncQueueItem.countDocuments({ owner: ids.worker, status: { $ne: 'synced' } }), 0, 'the queue is empty');
});

test('arming a failed upload makes the next upload fail once with Network lost, and the item retries cleanly', { skip: !canRun }, async () => {
  const task = await newTask('armed-failure');
  const item = await enqueue('dm9-armed', task._id);
  assert.equal((await post('/api/demo/fail-next-upload', tokens.admin, { fail: 'yes' })).status, 422);
  const armed = await post('/api/demo/fail-next-upload', tokens.admin, { fail: true });
  assert.equal(armed.status, 200);
  assert.equal(armed.body.data.failNextUpload, true);

  const failed = await post('/api/sync/queue/sync', tokens.worker, {});
  assert.equal(failed.body.data.failed, 1);
  const failedItem = failed.body.data.items.find((row) => row.id === item.id);
  assert.equal(failedItem.status, 'failed');
  assert.equal(failedItem.lastError, 'Network lost');
  assert.equal((await get('/api/demo/state', tokens.admin)).body.data.failNextUpload, false, 'the failure is consumed once');

  assert.equal((await post(`/api/sync/queue/${item.id}/retry`, tokens.worker, {})).status, 200);
  const retried = await post('/api/sync/queue/sync', tokens.worker, {});
  assert.equal(retried.body.data.synced, 1, 'the retry succeeds');

  // The same switch also fails the next online evidence upload, once.
  const task2 = await newTask('armed-online');
  await post('/api/demo/fail-next-upload', tokens.admin, { fail: true });
  const first = await request(app).post('/api/evidence').set('Authorization', `Bearer ${tokens.worker}`)
    .field('taskId', String(task2._id)).field('lat', '12.9').field('lng', '77.6').field('capturedAt', new Date().toISOString())
    .attach('photo', JPEG, { filename: 'online.jpg', contentType: 'image/jpeg' });
  assert.equal(first.status, 503);
  assert.equal(first.body.message, 'Network lost');
  assert.equal(await Evidence.countDocuments({ task: task2._id }), 0);
});

test('advance-time validates the hours, moves the clock, and escalates issues that are now overdue', { skip: !canRun }, async () => {
  for (const bad of [0, 721, 'soon']) {
    assert.equal((await post('/api/demo/advance-time', tokens.admin, { hours: bad })).status, 422, `hours ${String(bad)}`);
  }
  const task = await newTask('sla');
  const issue = await Issue.create({
    task: task._id, workflow: workflow._id, workflowVersion: workflow.version, raisedBy: ids.worker,
    referenceNumber: `ISS-DM9-${Date.now()}`, type: 'quality', severity: 'high',
    description: 'Demo overdue correction', status: 'open', slaDueAt: new Date(Date.now() + 12 * 3600 * 1000),
  });
  const before = Date.now();
  const advanced = await post('/api/demo/advance-time', tokens.admin, { hours: 24 });
  assert.equal(advanced.status, 200, advanced.text);
  assert.equal(advanced.body.data.offsetHours, 24);
  assert.equal(advanced.body.data.sla.skipped, undefined, 'the SLA scan ran');
  assert.ok(advanced.body.data.sla.issues >= 1);
  const clock = new Date(advanced.body.data.nowIso).getTime();
  assert.ok(Math.abs(clock - (before + 24 * 3600 * 1000)) < 60 * 1000, 'the simulated clock is 24 hours ahead');

  const escalated = await Issue.findById(issue._id).lean();
  assert.ok(escalated.escalatedAt, 'the overdue issue is escalated');
  assert.equal((await get('/api/demo/state', tokens.admin)).body.data.offsetHours, 24);
});

test('reset clears queued uploads and local drafts and restores the switches and clock, leaving tasks in place', { skip: !canRun }, async () => {
  await post('/api/demo/offline', tokens.admin, { offline: true });
  await post('/api/demo/fail-next-upload', tokens.admin, { fail: true });
  await request(app).put('/api/drafts/dm9-reset-draft').set('Authorization', `Bearer ${tokens.worker}`).send({ data: { note: 'draft' } });

  const reset = await post('/api/demo/reset', tokens.admin, {});
  assert.equal(reset.status, 200, reset.text);
  assert.equal(reset.body.data.offline, false);
  assert.equal(reset.body.data.failNextUpload, false);
  assert.equal(reset.body.data.offsetHours, 0);
  assert.ok(reset.body.data.cleared.drafts >= 1);
  assert.equal(await SyncQueueItem.countDocuments({ owner: ids.worker }), 0);
  assert.equal(await LocalDraft.countDocuments({ owner: ids.worker }), 0);
  assert.ok(await Task.countDocuments({ title: new RegExp(`^${TITLE_PREFIX}`) }) > 0, 'tasks are not removed by reset');
  assert.ok(await AuditLog.exists({ action: 'demo.reset' }), 'the reset is audited');
});

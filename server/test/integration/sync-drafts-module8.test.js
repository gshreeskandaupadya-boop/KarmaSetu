const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Module 8: local drafts (PUT/GET/discard /drafts/:key) and the offline evidence queue
// (/sync/queue, retry, sync). Uses the VBGRAMG scheme with its own workflow version and tasks.
const PASSWORD = 'Sync-Test-Password-1!';
const EMAILS = {
  worker: 'sy.worker@example.test',
  worker2: 'sy.worker2@example.test',
  supervisor: 'sy.supervisor@example.test',
  officer: 'sy.officer@example.test',
  admin: 'sy.admin@example.test',
};
const SCHEME_CODE = 'VBGRAMG';
const WORKFLOW_NAME = 'Sync module test workflow';
const TITLE_PREFIX = 'Sync module fixture';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let Evidence;
let WorkflowDefinition;
let LocalDraft;
let SyncQueueItem;
let scheme;
let workflow;
const tokens = {};
const ids = {};
const jurisdiction = { district: 'Sync District', block: 'East', gramPanchayat: 'GP-S1' };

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
  await Evidence.deleteMany({ task: { $in: taskIds } });
  await SyncQueueItem.deleteMany({ $or: [{ owner: { $in: userIds } }, { task: { $in: taskIds } }] });
  await LocalDraft.deleteMany({ owner: { $in: userIds } });
  await Task.deleteMany({ _id: { $in: taskIds } });
  if (scheme) await WorkflowDefinition.deleteMany({ scheme: scheme._id, name: WORKFLOW_NAME });
  await User.deleteMany({ email: { $in: Object.values(EMAILS) } });
}

async function newTask(title, status = 'in_progress') {
  return Task.create({
    title: `${TITLE_PREFIX} ${title}`,
    description: 'Created for offline sync tests',
    scheme: scheme._id,
    worksite: { name: 'Sync Site', lat: 12.9, lng: 77.6 },
    jurisdiction,
    assignedTo: ids.worker,
    assignedBy: ids.supervisor,
    status,
    currentStage: { key: 'evidence', label: 'Evidence capture' },
    workflow: workflow._id,
    workflowVersion: workflow.version,
    assignmentHistory: [{ assignedTo: ids.worker, assignedBy: ids.supervisor, note: 'Sync fixture' }],
    statusHistory: [{ status: 'assigned', stageKey: 'assignment', by: ids.supervisor, note: 'Task assigned' }],
  });
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run offline sync tests');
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
  LocalDraft = require('../../models/LocalDraft');
  SyncQueueItem = require('../../models/SyncQueueItem');
  const LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), Evidence.init(), LocalDraft.init(), SyncQueueItem.init()]);
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Village Sanitation (sync tests)' } }, { upsert: true, new: true });
  await cleanup();
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const granted = [scheme._id];
  const created = await User.create([
    { name: 'SY Worker', email: EMAILS.worker, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'SY Worker Two', email: EMAILS.worker2, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'SY Supervisor', email: EMAILS.supervisor, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'SY Officer', email: EMAILS.officer, passwordHash, role: 'Officer', schemes: granted, jurisdiction },
    { name: 'SY Admin', email: EMAILS.admin, passwordHash, role: 'Admin', schemes: granted, jurisdiction },
  ]);
  const byEmail = Object.fromEntries(created.map((u) => [u.email, u]));
  ids.worker = byEmail[EMAILS.worker]._id;
  ids.worker2 = byEmail[EMAILS.worker2]._id;
  ids.supervisor = byEmail[EMAILS.supervisor]._id;
  const latest = await WorkflowDefinition.findOne({ scheme: scheme._id }).sort({ version: -1 }).select('version').lean();
  workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: WORKFLOW_NAME,
    version: (latest?.version || 0) + 1,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'] },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'] },
      { key: 'validation', label: 'Validation', order: 3, permittedRoles: ['Officer'] },
      { key: 'complete', label: 'Complete', order: 4, permittedRoles: ['Officer', 'Admin'] },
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
  await cleanup();
  await mongoose.disconnect();
});

const get = (path, token) => request(app).get(path).set('Authorization', `Bearer ${token}`);
const put = (path, token, body) => request(app).put(path).set('Authorization', `Bearer ${token}`).send(body);
const post = (path, token, body) => request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);

test('drafts are saved, read, overwritten and discarded per user; other users never see them', { skip: !canRun }, async () => {
  const key = 'evidence:sync-draft-1';
  const saved = await put(`/api/drafts/${key}`, tokens.worker, { key, data: { remarks: 'half typed', step: 2 } });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(saved.body.data.data, { remarks: 'half typed', step: 2 });

  const read = await get(`/api/drafts/${key}`, tokens.worker);
  assert.equal(read.status, 200);
  assert.equal(read.body.data.data.step, 2);

  const overwritten = await put(`/api/drafts/${key}`, tokens.worker, { data: { remarks: 'done', step: 3 } });
  assert.equal(overwritten.status, 200);
  assert.equal((await get(`/api/drafts/${key}`, tokens.worker)).body.data.data.step, 3);

  assert.equal((await get(`/api/drafts/${key}`, tokens.worker2)).status, 404, 'another worker cannot read this draft');
  assert.equal((await get(`/api/drafts/${key}`, tokens.supervisor)).status, 404, 'a supervisor cannot read this draft');

  const discarded = await post(`/api/drafts/${key}/discard`, tokens.worker);
  assert.equal(discarded.status, 200);
  assert.equal(discarded.body.data.discarded, true);
  assert.equal((await get(`/api/drafts/${key}`, tokens.worker)).status, 404, 'a discarded draft reads as missing');
  const again = await post(`/api/drafts/${key}/discard`, tokens.worker);
  assert.equal(again.status, 200);
  assert.equal(again.body.data.discarded, false);
});

test('draft requests are validated: key format, key in body, object data and size', { skip: !canRun }, async () => {
  assert.equal((await put('/api/drafts/bad%20key', tokens.worker, { data: {} })).status, 422);
  assert.equal((await put('/api/drafts/ok-key', tokens.worker, { key: 'other', data: {} })).status, 422);
  assert.equal((await put('/api/drafts/ok-key', tokens.worker, { data: 'text' })).status, 422);
  assert.equal((await put('/api/drafts/ok-key', tokens.worker, { data: { blob: 'x'.repeat(70 * 1024) } })).status, 422);
  assert.equal((await get('/api/drafts/ok-key', tokens.worker)).status, 404, 'refused saves leave nothing behind');
});

test('only supervisors and workers use the offline queue; officers and admins are refused', { skip: !canRun }, async () => {
  assert.equal((await get('/api/sync/queue', tokens.officer)).status, 403);
  assert.equal((await get('/api/sync/queue', tokens.admin)).status, 403);
  assert.equal((await post('/api/sync/queue/sync', tokens.officer, {})).status, 403);
});

test('queueing an upload validates the request, keeps it idempotent per client id, and enforces assignment', { skip: !canRun }, async () => {
  const task = await newTask('queue-validation');
  ids.task = String(task._id);
  const missingClient = await request(app).post('/api/sync/queue').set('Authorization', `Bearer ${tokens.worker}`)
    .field('taskId', ids.task).attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(missingClient.status, 422);

  const notAssigned = await request(app).post('/api/sync/queue').set('Authorization', `Bearer ${tokens.worker2}`)
    .field('clientId', 'c-other').field('taskId', ids.task).attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(notAssigned.status, 403);

  const forged = await request(app).post('/api/sync/queue').set('Authorization', `Bearer ${tokens.worker}`)
    .field('clientId', 'c-forged').field('taskId', ids.task).attach('photo', Buffer.from('not an image at all'), { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(forged.status, 422);

  const queued = await request(app).post('/api/sync/queue').set('Authorization', `Bearer ${tokens.worker}`)
    .field('clientId', 'c-first').field('taskId', ids.task).field('lat', '12.91').field('lng', '77.61')
    .field('capturedAt', new Date().toISOString()).field('remarks', 'Pipe laid').attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(queued.status, 201, queued.text);
  assert.equal(queued.body.data.status, 'queued');
  assert.equal(queued.body.data.photoCount, 1);
  ids.itemFirst = queued.body.data.id;

  const repeat = await request(app).post('/api/sync/queue').set('Authorization', `Bearer ${tokens.worker}`)
    .field('clientId', 'c-first').field('taskId', ids.task).attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(repeat.status, 200);
  assert.equal(repeat.body.data.id, ids.itemFirst, 'the same client id returns the same item');
});

test('a queued upload is listed with counts, then synced into real evidence exactly once', { skip: !canRun }, async () => {
  const listed = await get('/api/sync/queue', tokens.worker);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.counts.queued, 1);
  assert.ok(listed.body.data.items.some((item) => item.id === ids.itemFirst && item.status === 'queued'));

  const synced = await post('/api/sync/queue/sync', tokens.worker, {});
  assert.equal(synced.status, 200, synced.text);
  assert.equal(synced.body.data.synced, 1);
  assert.equal(synced.body.data.failed, 0);
  const item = await SyncQueueItem.findById(ids.itemFirst).lean();
  assert.equal(item.status, 'synced');
  assert.ok(item.evidence, 'the synced item points at its evidence record');
  assert.deepEqual(item.photoKeys, [], 'queue copies of the photos are removed after sync');
  const evidence = await Evidence.findById(item.evidence).lean();
  assert.equal(String(evidence.task), ids.task);
  assert.equal(evidence.remarks, 'Pipe laid');
  assert.equal((await Task.findById(ids.task).lean()).status, 'evidence_submitted');

  const again = await post('/api/sync/queue/sync', tokens.worker, {});
  assert.equal(again.body.data.processed, 0, 'a synced item is never applied twice');
  assert.equal(await Evidence.countDocuments({ task: ids.task }), 1);
});

test('a rejected upload is marked failed with the reason, can be retried, and retry is refused for other states', { skip: !canRun }, async () => {
  // The task is now evidence_submitted, so a second upload for it will be refused on sync.
  const queued = await request(app).post('/api/sync/queue').set('Authorization', `Bearer ${tokens.worker}`)
    .field('clientId', 'c-late').field('taskId', ids.task).attach('photo', JPEG, { filename: 'late.jpg', contentType: 'image/jpeg' });
  assert.equal(queued.status, 201, queued.text);
  ids.itemLate = queued.body.data.id;

  const failedRun = await post('/api/sync/queue/sync', tokens.worker, {});
  assert.equal(failedRun.body.data.failed, 1);
  const failed = failedRun.body.data.items.find((item) => item.id === ids.itemLate);
  assert.equal(failed.status, 'failed');
  assert.match(failed.lastError, /already been submitted/);
  assert.equal(failed.attempts, 1);
  assert.equal((await SyncQueueItem.findById(ids.itemLate).lean()).attempts, 1);

  const counts = await get('/api/sync/queue', tokens.worker);
  assert.equal(counts.body.data.counts.failed, 1);

  // Retry only moves a failed item back to queued; a second retry of a queued item is refused.
  assert.equal((await post(`/api/sync/queue/${ids.itemLate}/retry`, tokens.worker, {})).status, 200);
  assert.equal((await post(`/api/sync/queue/${ids.itemLate}/retry`, tokens.worker, {})).status, 409);
  assert.equal((await post(`/api/sync/queue/${ids.itemLate}/retry`, tokens.worker2, {})).status, 404, 'another worker cannot retry this item');
  assert.equal((await post('/api/sync/queue/000000000000000000000000/retry', tokens.worker, {})).status, 404);

  const retried = await post('/api/sync/queue/sync', tokens.worker, { options: { retryFailed: false } });
  assert.equal(retried.body.data.processed, 1, 'the queued retry is picked up');
  assert.equal((await SyncQueueItem.findById(ids.itemLate).lean()).attempts, 2);
});

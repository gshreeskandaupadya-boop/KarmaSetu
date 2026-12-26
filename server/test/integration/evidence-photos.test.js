const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Module 2: evidence validation, multi-photo submission, GridFS photos and /photos. Fixtures use the
// JJM scheme (upserted, never deleted) and a dedicated pinned workflow.
const PASSWORD = 'Review-Test-Password-1!';
const EMAILS = {
  officer: 'ph.officer@example.test',
  supervisor: 'ph.supervisor@example.test',
  supervisor2: 'ph.supervisor2@example.test',
  worker: 'ph.worker@example.test',
  worker2: 'ph.worker2@example.test',
  admin: 'ph.admin@example.test',
  outside: 'ph.outside@example.test',
};
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Evidence photo test workflow';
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
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run evidence photo tests');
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
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (photo tests)' } }, { upsert: true, new: true });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const granted = [scheme._id];
  const created = await User.create([
    { name: 'PH Officer', email: EMAILS.officer, passwordHash, role: 'Officer', schemes: granted, jurisdiction },
    { name: 'PH Supervisor', email: EMAILS.supervisor, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'PH Supervisor Two', email: EMAILS.supervisor2, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'PH Worker', email: EMAILS.worker, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'PH Worker Two', email: EMAILS.worker2, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'PH Admin', email: EMAILS.admin, passwordHash, role: 'Admin' },
    { name: 'PH Outside', email: EMAILS.outside, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction: { district: 'Other District', block: 'East', gramPanchayat: 'GP-9' } },
  ]);
  [users.officer, users.supervisor, users.supervisor2, users.worker, users.worker2, users.admin, users.outside] = created;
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


async function inProgressTask(overrides = {}) {
  return newTask({ status: 'in_progress', currentStage: { key: 'evidence', label: 'Evidence capture' }, ...overrides });
}

function formFor(task, extra = {}) {
  return { taskId: String(task._id), lat: '12.9', lng: '77.6', remarks: 'Pipe laid to the ward edge', ...extra };
}

async function photoCount() {
  return mongoose.connection.db.collection('photos.files').countDocuments({});
}

test('validate reports missing remarks and an invalid photo without writing anything', { skip: !canRun }, async () => {
  const task = await inProgressTask();
  const before = await photoCount();
  const missingRemark = await request(app).post('/api/evidence/validate').set('Authorization', `Bearer ${tokens.worker}`)
    .field('taskId', String(task._id)).field('lat', '12.9').field('lng', '77.6').field('remarks', '')
    .attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(missingRemark.status, 200, missingRemark.text);
  assert.equal(missingRemark.body.data.valid, false);
  assert.ok(missingRemark.body.data.errors.some((item) => item.field === 'remarks'));

  const fake = await request(app).post('/api/evidence/validate').set('Authorization', `Bearer ${tokens.worker}`)
    .field('taskId', String(task._id)).field('lat', '12.9').field('lng', '77.6').field('remarks', 'ok')
    .attach('photo', Buffer.from('not an image'), { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(fake.status, 200, fake.text);
  assert.ok(fake.body.data.errors.some((item) => item.field === 'photo'));

  const valid = await request(app).post('/api/evidence/validate').set('Authorization', `Bearer ${tokens.worker}`)
    .field(formFor(task))
    .attach('photos', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' })
    .attach('photos', PNG, { filename: 'b.png', contentType: 'image/png' });
  assert.equal(valid.status, 200, valid.text);
  assert.equal(valid.body.data.valid, true, JSON.stringify(valid.body.data.errors));
  assert.equal(valid.body.data.photoCount, 2);

  assert.equal(await Evidence.countDocuments({ task: task._id }), 0, 'validate never creates evidence');
  assert.equal(await photoCount(), before, 'validate never stores photos');
  const untouched = await Task.findById(task._id).lean();
  assert.equal(untouched.status, 'in_progress');
});

test('validate refuses unknown tasks and users outside the task scope', { skip: !canRun }, async () => {
  const task = await inProgressTask();
  const unknown = await request(app).post('/api/evidence/validate').set('Authorization', `Bearer ${tokens.worker}`)
    .field('taskId', String(new mongoose.Types.ObjectId())).field('lat', '12.9').field('lng', '77.6').field('remarks', 'x');
  assert.equal(unknown.status, 404);
  const outside = await request(app).post('/api/evidence/validate').set('Authorization', `Bearer ${tokens.outside}`)
    .field(formFor(task));
  assert.equal(outside.status, 403, outside.text);
  const noTask = await request(app).post('/api/evidence/validate').set('Authorization', `Bearer ${tokens.worker}`).field('remarks', 'x');
  assert.equal(noTask.status, 422);
});

test('submit accepts a photos array, stores each photo in GridFS and serves it back byte-for-byte', { skip: !canRun }, async () => {
  const task = await inProgressTask();
  const submitted = await request(app).post('/api/evidence').set('Authorization', `Bearer ${tokens.worker}`)
    .field(formFor(task))
    .attach('photos', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' })
    .attach('photos', PNG, { filename: 'b.png', contentType: 'image/png' });
  assert.equal(submitted.status, 201, submitted.text);
  const evidence = await Evidence.findById(submitted.body.data._id).select('+storageKey +extraPhotoKeys').lean();
  assert.ok(mongoose.isValidObjectId(evidence.storageKey), 'primary photo is a GridFS id, not a disk name');
  assert.equal(evidence.extraPhotoKeys.length, 1);
  assert.ok(mongoose.isValidObjectId(evidence.extraPhotoKeys[0]));

  const first = await request(app).get(`/api/photos/${evidence.storageKey}`).set('Authorization', `Bearer ${tokens.worker}`);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.data.mimeType, 'image/jpeg');
  assert.equal(first.body.data.dataUrl, `data:image/jpeg;base64,${JPEG.toString('base64')}`);

  // An officer in the jurisdiction can read the photo; an unassigned supervisor cannot (scope is per assignment).
  const second = await request(app).get(`/api/photos/${evidence.extraPhotoKeys[0]}`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(second.status, 200, second.text);
  assert.equal(second.body.data.mimeType, 'image/png');
  assert.equal(second.body.data.dataUrl, `data:image/png;base64,${PNG.toString('base64')}`);

  const fileRoute = await request(app).get(`/api/evidence/file/${evidence._id}`).set('Authorization', `Bearer ${tokens.officer}`).buffer(true).parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.equal(fileRoute.status, 200);
  assert.equal(Buffer.compare(fileRoute.body, JPEG), 0, 'the file route streams the GridFS bytes');
});

test('submit with a forged photo is refused and leaves no evidence and no stored bytes behind', { skip: !canRun }, async () => {
  const task = await inProgressTask();
  const before = await photoCount();
  const res = await request(app).post('/api/evidence').set('Authorization', `Bearer ${tokens.worker}`)
    .field(formFor(task))
    .attach('photo', Buffer.from('plain text pretending to be a photo'), { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(res.status, 422, res.text);
  assert.equal(await Evidence.countDocuments({ task: task._id }), 0);
  assert.equal(await photoCount(), before);
});

test('the photos route enforces authentication, scope and the id format', { skip: !canRun }, async () => {
  const task = await inProgressTask();
  const submitted = await request(app).post('/api/evidence').set('Authorization', `Bearer ${tokens.worker}`)
    .field(formFor(task)).attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(submitted.status, 201, submitted.text);
  const evidence = await Evidence.findById(submitted.body.data._id).select('+storageKey').lean();

  const anonymous = await request(app).get(`/api/photos/${evidence.storageKey}`);
  assert.equal(anonymous.status, 401);
  const outside = await request(app).get(`/api/photos/${evidence.storageKey}`).set('Authorization', `Bearer ${tokens.outside}`);
  assert.equal(outside.status, 403, outside.text);
  const malformed = await request(app).get('/api/photos/not-an-id').set('Authorization', `Bearer ${tokens.admin}`);
  assert.equal(malformed.status, 404);
  const missing = await request(app).get(`/api/photos/${new mongoose.Types.ObjectId()}`).set('Authorization', `Bearer ${tokens.admin}`);
  assert.equal(missing.status, 404);
});

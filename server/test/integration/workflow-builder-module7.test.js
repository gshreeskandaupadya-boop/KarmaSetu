const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Module 7: workflow builder (GET /builder, POST /drafts, PUT /draft, POST /validate, POST /publish).
// Uses the SBMG scheme, restores the previously live version in cleanup, and never deletes other workflows.
const PASSWORD = 'Builder-Test-Password-1!';
const EMAILS = {
  admin: 'wb.admin@example.test',
  officer: 'wb.officer@example.test',
  worker: 'wb.worker@example.test',
  supervisor: 'wb.supervisor@example.test',
};
const SCHEME_CODE = 'SBMG';
const LIVE_NAME = 'Builder module live version';
const PUBLISHED_NAME = 'Builder module published version';
const KEYS = ['assigned', 'in_progress', 'submitted', 'review', 'correction', 'verification', 'closed'];

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let WorkflowDefinition;
let WorkflowDraft;
let scheme;
let live;
let previouslyActive = [];
let baseVersion = 1;
const tokens = {};
const jurisdiction = { district: 'Builder District', block: 'North', gramPanchayat: 'GP-B1' };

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

function completeBody(overrides = {}) {
  return {
    schemeId: String(scheme._id),
    name: PUBLISHED_NAME,
    stages: KEYS.map((key, index) => ({ key, label: `Stage ${index + 1}`, slaHours: 24 + index })),
    evidenceRules: { minPhotos: 2, requireLocation: true, requireRemark: true, maxSizeMb: 4, allowedFormats: ['jpg', 'png'] },
    reviewChecklist: ['Site photo is clear', 'Geo-tag matches the worksite'],
    ...overrides,
  };
}

async function liveVersionId() {
  const active = await WorkflowDefinition.find({ scheme: scheme._id, isActive: true }).select('_id version').lean();
  return active.map((item) => String(item._id)).sort();
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run workflow builder tests');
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
  WorkflowDraft = require('../../models/WorkflowDraft');
  const LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([User.init(), Task.init(), WorkflowDefinition.init(), WorkflowDraft.init()]);
  await LoginAttemptBucket.deleteMany({});
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Swachh Bharat (builder tests)' } }, { upsert: true, new: true });
  await cleanupFixtures();
  previouslyActive = await liveVersionId();
  // Deactivate the previous live versions for the test so the builder reads a known live version.
  await WorkflowDefinition.updateMany({ scheme: scheme._id, isActive: true }, { $set: { isActive: false } });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const granted = [scheme._id];
  await User.create([
    { name: 'WB Admin', email: EMAILS.admin, passwordHash, role: 'Admin', schemes: granted, jurisdiction },
    { name: 'WB Officer', email: EMAILS.officer, passwordHash, role: 'Officer', schemes: granted, jurisdiction },
    { name: 'WB Supervisor', email: EMAILS.supervisor, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'WB Worker', email: EMAILS.worker, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
  ]);
  // Other suites may already have versions for this scheme; the unique (scheme, version) index needs a fresh number.
  const latestVersion = await WorkflowDefinition.findOne({ scheme: scheme._id }).sort({ version: -1 }).select('version').lean();
  baseVersion = (latestVersion?.version || 0) + 1;
  live = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: LIVE_NAME,
    version: baseVersion,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'] },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'] },
      { key: 'validation', label: 'Validation', order: 3, permittedRoles: ['Officer'] },
      { key: 'complete', label: 'Complete', order: 4, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [
      { from: 'assignment', to: 'evidence', permittedRoles: ['Supervisor', 'Worker'] },
      { from: 'evidence', to: 'validation', permittedRoles: ['Officer'], requiresEvidence: true },
      { from: 'validation', to: 'complete', permittedRoles: ['Officer', 'Admin'] },
    ],
    issueTransitions: [
      { from: 'new', to: 'open', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'open', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
    ],
    evidenceRequirements: { photo: true, geoTag: true, timestamp: true, remarks: false, maxPhotoMb: 5, allowedFormats: ['jpg', 'jpeg', 'png'] },
    escalationRules: [],
    isActive: true,
  });
  for (const key of Object.keys(EMAILS)) tokens[key] = await loginAs(EMAILS[key]);
});

async function cleanupFixtures() {
  if (!scheme) return;
  await WorkflowDraft.deleteMany({ scheme: scheme._id });
  const userDocs = await User.find({ email: { $in: Object.values(EMAILS) } }).select('_id').lean();
  const userIds = userDocs.map((u) => u._id);
  await Task.deleteMany({ $or: [{ scheme: scheme._id }, { assignedTo: { $in: userIds } }] });
  await WorkflowDefinition.deleteMany({ scheme: scheme._id, name: { $in: [LIVE_NAME, PUBLISHED_NAME] } });
  await User.deleteMany({ email: { $in: Object.values(EMAILS) } });
}

after(async () => {
  if (!canRun) return;
  await cleanupFixtures();
  // Restore whichever versions were live before this suite ran.
  if (previouslyActive.length) {
    await WorkflowDefinition.updateMany({ _id: { $in: previouslyActive } }, { $set: { isActive: true } });
  }
  await mongoose.disconnect();
});

const get = (path, token) => request(app).get(path).set('Authorization', `Bearer ${token}`);
const send = (method, path, token, body) => request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);

test('GET /workflows/builder: Admin reads the editable config with live version info; others are refused', { skip: !canRun }, async () => {
  const missing = await get('/api/workflows/builder', tokens.admin);
  assert.equal(missing.status, 422);
  const unknown = await get('/api/workflows/builder?schemeId=NOPE', tokens.admin);
  assert.equal(unknown.status, 404);
  const res = await get(`/api/workflows/builder?schemeId=${scheme._id}`, tokens.admin);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.liveVersion, baseVersion);
  assert.equal(res.body.data.nextVersion, baseVersion + 1);
  assert.equal(res.body.data.workflow.source, 'live');
  assert.deepEqual(res.body.data.stages.map((stage) => stage.key), KEYS);
  assert.equal(res.body.data.draft, null);
  for (const role of ['officer', 'worker', 'supervisor']) {
    assert.equal((await get(`/api/workflows/builder?schemeId=${scheme._id}`, tokens[role])).status, 403, `${role} builder`);
  }
});

test('POST /workflows/validate reports every missing piece and passes a complete configuration', { skip: !canRun }, async () => {
  const partial = await send('post', '/api/workflows/validate', tokens.admin, { schemeId: String(scheme._id), name: 'x' });
  assert.equal(partial.status, 200, partial.text);
  assert.equal(partial.body.data.valid, false);
  assert.ok(partial.body.data.fieldErrors.stages);
  assert.ok(partial.body.data.fieldErrors.reviewChecklist);
  assert.ok(Array.isArray(partial.body.data.errors));

  const complete = await send('post', '/api/workflows/validate', tokens.admin, completeBody());
  assert.equal(complete.status, 200, complete.text);
  assert.equal(complete.body.data.valid, true, JSON.stringify(complete.body.data.errors));
  assert.equal(complete.body.data.summary.stageCount, 7);

  assert.equal((await send('post', '/api/workflows/validate', tokens.officer, completeBody())).status, 403);
});

test('draft save writes only the draft: the live version is unchanged, and a second create is refused', { skip: !canRun }, async () => {
  const before = await liveVersionId();
  const bad = await send('put', '/api/workflows/draft', tokens.admin, { schemeId: String(scheme._id), stages: [{ key: 'approval', label: 'x', slaHours: 1 }] });
  assert.equal(bad.status, 422);
  assert.ok(bad.body.details.errors.length);

  const saved = await send('put', '/api/workflows/draft', tokens.admin, { schemeId: String(scheme._id), name: 'Draft in progress', reviewChecklist: ['Check the photo'] });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.data.name, 'Draft in progress');
  assert.deepEqual(await liveVersionId(), before, 'saving a draft leaves the live version active');

  const builderAfterSave = await get(`/api/workflows/builder?schemeId=${scheme._id}`, tokens.admin);
  assert.equal(builderAfterSave.body.data.workflow.source, 'draft');
  assert.ok(builderAfterSave.body.data.draft.id);

  const duplicate = await send('post', '/api/workflows/drafts', tokens.admin, { schemeId: String(scheme._id) });
  assert.equal(duplicate.status, 409);
  assert.equal((await send('post', '/api/workflows/drafts', tokens.officer, { schemeId: String(scheme._id) })).status, 403);
});

test('publishing an invalid configuration returns 422 with details and creates nothing', { skip: !canRun }, async () => {
  const count = await WorkflowDefinition.countDocuments({ scheme: scheme._id });
  const res = await send('post', '/api/workflows/publish', tokens.admin, { schemeId: String(scheme._id), reviewChecklist: [] });
  assert.equal(res.status, 422, res.text);
  assert.ok(res.body.details.errors.length);
  // The draft inherits the seven live stages, so the empty checklist is the blocking error here.
  assert.ok(res.body.details.fieldErrors.reviewChecklist);
  assert.equal(await WorkflowDefinition.countDocuments({ scheme: scheme._id }), count);
});

test('publishing the draft creates an immutable version, activates it, and deactivates the old one', { skip: !canRun }, async () => {
  const builderNow = await get(`/api/workflows/builder?schemeId=${scheme._id}`, tokens.admin);
  const draftId = builderNow.body.data.draft.id;
  const published = await send('post', '/api/workflows/publish', tokens.admin, { id: draftId, ...completeBody() });
  assert.equal(published.status, 201, published.text);
  assert.equal(published.body.data.version, baseVersion + 1);
  assert.equal(published.body.data.isActive, true);
  assert.equal(published.body.data.name, PUBLISHED_NAME);
  assert.equal(published.body.data.builder.stages.length, 7);
  assert.equal(published.body.data.evidenceRequirements.minPhotos, 2);
  assert.deepEqual(published.body.data.evidenceRequirements.allowedFormats, ['jpg', 'png']);
  assert.deepEqual(published.body.data.evidenceRequirements.allowedMimeTypes, ['image/jpeg', 'image/png']);
  // Engine stages and transitions are inherited from the live version.
  assert.deepEqual(published.body.data.stages.map((stage) => stage.key), ['assignment', 'evidence', 'validation', 'complete']);

  const oldDoc = await WorkflowDefinition.findById(live._id).lean();
  assert.equal(oldDoc.isActive, false, 'the previous live version is deactivated');
  assert.equal(oldDoc.name, LIVE_NAME, 'the previous version is unchanged');
  assert.equal(await WorkflowDraft.countDocuments({ scheme: scheme._id }), 0, 'the published draft is removed');

  const live2 = await get(`/api/workflows?live=true`, tokens.admin);
  const mine = live2.body.data.find((item) => String(item.scheme?._id || item.scheme) === String(scheme._id));
  assert.equal(mine.version, baseVersion + 1);
});

test('a published minPhotos is enforced by the evidence rules a task pins to that version', { skip: !canRun }, async () => {
  const version = await WorkflowDefinition.findOne({ scheme: scheme._id, name: PUBLISHED_NAME }).lean();
  const worker = await User.findOne({ email: EMAILS.worker }).select('_id').lean();
  const officer = await User.findOne({ email: EMAILS.officer }).select('_id').lean();
  const task = await Task.create({
    title: 'Builder rules fixture',
    description: 'Created for builder tests',
    scheme: scheme._id,
    worksite: { name: 'Builder Site', lat: 12.9, lng: 77.6 },
    jurisdiction,
    assignedTo: worker._id,
    assignedBy: officer._id,
    status: 'in_progress',
    currentStage: { key: 'evidence', label: 'Evidence capture' },
    workflow: version._id,
    workflowVersion: version.version,
    assignmentHistory: [{ assignedTo: worker._id, assignedBy: officer._id, note: 'Builder fixture' }],
    statusHistory: [{ status: 'assigned', stageKey: 'assignment', by: officer._id, note: 'Task assigned' }],
  });
  const res = await get(`/api/tasks/${task._id}/evidence-rules`, tokens.worker);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.minPhotos, 2);
  assert.equal(res.body.data.requireRemark, true);
  assert.equal(res.body.data.maxSizeMb, 4);
  assert.deepEqual(res.body.data.allowedFormats, ['jpg', 'png']);
});

test('publish and draft writes are refused for Officers and Supervisors; an unknown draft id is 404', { skip: !canRun }, async () => {
  assert.equal((await send('post', '/api/workflows/publish', tokens.officer, completeBody())).status, 403);
  assert.equal((await send('post', '/api/workflows/publish', tokens.supervisor, completeBody())).status, 403);
  assert.equal((await send('put', '/api/workflows/draft', tokens.officer, { schemeId: String(scheme._id) })).status, 403);
  const unknownDraft = await send('post', '/api/workflows/publish', tokens.admin, { id: '000000000000000000000000' });
  assert.equal(unknownDraft.status, 404);
});

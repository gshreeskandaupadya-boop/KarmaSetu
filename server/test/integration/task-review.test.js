const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { linkReportingChain } = require('./reportingFixtures');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

// Contract §4 review, correction, verification and closure. Fixtures use the
// JJM scheme (upserted, never deleted) and a dedicated pinned workflow.
const PASSWORD = 'Review-Test-Password-1!';
const EMAILS = {
  officer: 'rv.officer@example.test',
  supervisor: 'rv.supervisor@example.test',
  supervisor2: 'rv.supervisor2@example.test',
  worker: 'rv.worker@example.test',
  worker2: 'rv.worker2@example.test',
  worker3: 'rv.worker3@example.test',
  admin: 'rv.admin@example.test',
  outside: 'rv.outside@example.test',
};
const SCHEME_CODE = 'JJM';
const WORKFLOW_NAME = 'Task review test workflow';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);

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
    await Evidence.deleteMany({ task: { $in: taskIds } });
    await Task.deleteMany({ _id: { $in: taskIds } });
    await WorkflowDefinition.deleteMany({ scheme: schemeDoc._id });
  }
  await User.deleteMany({ email: { $in: emails } });
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run task review tests');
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
  scheme = await Scheme.findOneAndUpdate({ code: SCHEME_CODE }, { $setOnInsert: { name: 'Jal Jeevan Mission (review tests)' } }, { upsert: true, new: true });
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const granted = [scheme._id];
  const created = await User.create([
    { name: 'RV Officer', email: EMAILS.officer, passwordHash, role: 'Officer', schemes: granted, jurisdiction },
    { name: 'RV Supervisor', email: EMAILS.supervisor, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'RV Supervisor Two', email: EMAILS.supervisor2, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction },
    { name: 'RV Worker', email: EMAILS.worker, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'RV Worker Two', email: EMAILS.worker2, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'RV Worker Three', email: EMAILS.worker3, passwordHash, role: 'Worker', schemes: granted, jurisdiction },
    { name: 'RV Admin', email: EMAILS.admin, passwordHash, role: 'Admin' },
    { name: 'RV Outside', email: EMAILS.outside, passwordHash, role: 'Supervisor', schemes: granted, jurisdiction: { district: 'Other District', block: 'East', gramPanchayat: 'GP-9' } },
  ]);
  [users.officer, users.supervisor, users.supervisor2, users.worker, users.worker2, users.worker3, users.admin, users.outside] = created;
  await linkReportingChain([
    [users.officer, users.admin], [users.supervisor, users.officer], [users.supervisor2, users.officer],
    [users.worker, users.supervisor], [users.worker2, users.supervisor], [users.worker3, users.supervisor2],
    [users.outside, users.officer],
  ]);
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

test('review start moves submitted evidence into the validation stage, for a non-assigned supervisor in scope', { skip: !canRun }, async () => {
  const task = await newTask();
  await seedOriginalEvidence(task, users.worker);
  const res = await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.supervisor}`).send({});
  assert.equal(res.status, 200, res.text);
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.currentStage.key, 'validation');
  assert.equal(persisted.status, 'evidence_submitted');
  assert.equal(persisted.statusHistory.at(-1).note, 'Review started');
  const audit = await AuditLog.findOne({ action: 'task.review.start', entityId: task._id }).lean();
  assert.ok(audit, 'task.review.start is audited');
});

test('review start is refused for workers, supervisors outside scope, tasks without submitted evidence, and a second start', { skip: !canRun }, async () => {
  const task = await newTask();
  await seedOriginalEvidence(task, users.worker);
  const byWorker = await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.worker}`).send({});
  assert.equal(byWorker.status, 403, 'workers are not reviewers');
  const outside = await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.outside}`).send({});
  assert.equal(outside.status, 403, 'a supervisor outside the jurisdiction cannot review');
  const first = await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(first.status, 200, 'an officer may open review');
  const again = await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.supervisor}`).send({});
  assert.equal(again.status, 409, 'review cannot start twice');

  const notSubmitted = await newTask({ status: 'in_progress', currentStage: { key: 'evidence', label: 'Evidence capture' } });
  const early = await request(app).post(`/api/tasks/${notSubmitted.code}/review/start`).set('Authorization', `Bearer ${tokens.supervisor}`).send({});
  assert.equal(early.status, 409, 'review needs submitted evidence');
  const missing = await request(app).post('/api/tasks/KS-999999999/review/start').set('Authorization', `Bearer ${tokens.supervisor}`).send({});
  assert.equal(missing.status, 404);
});

test('a non-submitting supervisor approves reviewed evidence; the evidence and task move to validated and audit', { skip: !canRun }, async () => {
  const task = await newTask();
  const evidence = await seedOriginalEvidence(task, users.worker);
  await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  const res = await request(app).post(`/api/tasks/${task.code}/review/approve`).set('Authorization', `Bearer ${tokens.supervisor}`)
    .send({ checks: [true, true, true], note: 'Photo and location match the worksite' });
  assert.equal(res.status, 200, res.text);
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'validated');
  assert.equal(persisted.verificationPassed, true);
  assert.equal(persisted.currentStage.key, 'validation');
  assert.match(persisted.statusHistory.at(-1).note, /Review approved: Photo and location match/);
  const reviewed = await Evidence.findById(evidence._id).lean();
  assert.equal(reviewed.status, 'validated');
  assert.equal(String(reviewed.verifiedBy), String(users.supervisor._id));
  assert.ok(await AuditLog.findOne({ action: 'task.review.approve', entityId: task._id }).lean(), 'task.review.approve is audited');
});

test('review approval is refused for the submitter, for officers, before review starts, and with unconfirmed checks', { skip: !canRun }, async () => {
  // The assigned supervisor submitted the evidence, so they cannot approve it.
  const selfTask = await newTask({ assignedTo: users.supervisor._id, status: 'evidence_submitted', currentStage: { key: 'validation', label: 'Validation' } });
  await seedOriginalEvidence(selfTask, users.supervisor);
  const selfReview = await request(app).post(`/api/tasks/${selfTask.code}/review/approve`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ checks: [true] });
  assert.equal(selfReview.status, 403, 'a submitter cannot approve their own evidence');

  const task = await newTask();
  await seedOriginalEvidence(task, users.worker);
  const beforeStart = await request(app).post(`/api/tasks/${task.code}/review/approve`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ checks: [true] });
  assert.equal(beforeStart.status, 409, 'review must start first');
  await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  const byOfficer = await request(app).post(`/api/tasks/${task.code}/review/approve`).set('Authorization', `Bearer ${tokens.officer}`).send({ checks: [true] });
  assert.equal(byOfficer.status, 403, 'only a supervisor approves reviews');
  const missingChecks = await request(app).post(`/api/tasks/${task.code}/review/approve`).set('Authorization', `Bearer ${tokens.supervisor}`).send({});
  assert.equal(missingChecks.status, 422);
  const unconfirmed = await request(app).post(`/api/tasks/${task.code}/review/approve`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ checks: { photo: true, location: false } });
  assert.equal(unconfirmed.status, 422, 'a single unchecked item blocks approval');
  const untouched = await Task.findById(task._id).lean();
  assert.equal(untouched.status, 'evidence_submitted', 'refused approvals change nothing');
  assert.equal(untouched.verificationPassed, false);
});

test('review rejection raises an ISS issue and an assigned corrective action, and returns the task to correction', { skip: !canRun }, async () => {
  const task = await newTask();
  const original = await seedOriginalEvidence(task, users.worker);
  await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  const before = Date.now();
  const res = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`)
    .send({ reason: 'Photo does not show the completed embankment', category: 'quality', severity: 'high' });
  assert.equal(res.status, 200, res.text);
  assert.match(res.body.data.issue.referenceNumber, /^ISS-\d+$/);
  assert.equal(res.body.data.correctiveAction.status, 'assigned');
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'in_progress');
  assert.equal(persisted.currentStage.key, 'evidence');
  assert.equal(persisted.verificationPassed, false);
  const issue = await Issue.findById(res.body.data.issue._id).lean();
  assert.equal(issue.type, 'quality');
  assert.equal(issue.severity, 'high');
  assert.equal(issue.status, 'corrective_action');
  const action = await CorrectiveAction.findById(res.body.data.correctiveAction._id).lean();
  assert.equal(String(action.assignedTo), String(users.worker._id), 'the task assignee receives the correction by default');
  const hoursLeft = (action.deadline.getTime() - before) / 3600000;
  assert.ok(hoursLeft > 71.9 && hoursLeft < 72.1, 'default correction deadline is 72 hours');
  const reviewed = await Evidence.findById(original._id).lean();
  assert.equal(reviewed.status, 'rejected');
  assert.match(reviewed.rejectionReason, /embankment/);
  assert.ok(await AuditLog.findOne({ action: 'task.review.reject', entityId: task._id }).lean(), 'task.review.reject is audited');
});

test('rejection can reassign correction to another in-scope worker, and refuses bad input and unsafe callers', { skip: !canRun }, async () => {
  const task = await newTask();
  await seedOriginalEvidence(task, users.worker);
  await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  const shortReason = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: '  a ' });
  assert.equal(shortReason.status, 422);
  const spacedReason = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'a b' });
  assert.equal(spacedReason.status, 422, 'spaces do not count toward the 3-character minimum');
  const badSeverity = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'Not enough detail', severity: 'urgent-ish' });
  assert.equal(badSeverity.status, 422);
  const badHours = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'Not enough detail', hours: 0 });
  assert.equal(badHours.status, 422);
  const officerAssignee = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'Not enough detail', assigneeId: String(users.officer._id) });
  assert.equal(officerAssignee.status, 422, 'correction goes to a Worker or Supervisor');
  const outsideAssignee = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'Not enough detail', assigneeId: String(users.outside._id) });
  assert.equal(outsideAssignee.status, 422, 'the correction assignee must be in scope');
  const byWorker = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.worker}`).send({ reason: 'Not enough detail' });
  assert.equal(byWorker.status, 403);
  const untouched = await Task.findById(task._id).lean();
  assert.equal(untouched.status, 'evidence_submitted', 'refused rejections change nothing');

  const ok = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`)
    .send({ reason: 'Location is off the worksite', assigneeId: String(users.worker2._id), hours: 24 });
  assert.equal(ok.status, 200, ok.text);
  const moved = await Task.findById(task._id).lean();
  assert.equal(String(moved.assignedTo), String(users.worker2._id), 'the task moves to the correction assignee');
  assert.equal(moved.assignmentHistory.length, 2);
  const action = await CorrectiveAction.findById(ok.body.data.correctiveAction._id).lean();
  assert.equal(String(action.assignedTo), String(users.worker2._id));
});

test('rejection is refused for the submitter and before review starts', { skip: !canRun }, async () => {
  const selfTask = await newTask({ assignedTo: users.supervisor._id, currentStage: { key: 'validation', label: 'Validation' } });
  await seedOriginalEvidence(selfTask, users.supervisor);
  const self = await request(app).post(`/api/tasks/${selfTask.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'Not enough detail' });
  assert.equal(self.status, 403);
  const task = await newTask();
  await seedOriginalEvidence(task, users.worker);
  const early = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'Not enough detail' });
  assert.equal(early.status, 409);
  assert.equal(await Issue.countDocuments({ task: task._id }), 0, 'no issue is created without a review');
});

const TEXT_AS_PHOTO = Buffer.from('this is not an image');

test('the assigned worker submits initial evidence by code; evidence rules and the evidence list are readable', { skip: !canRun }, async () => {
  const task = await newTask({ status: 'in_progress', currentStage: { key: 'evidence', label: 'Evidence capture' } });
  const submitted = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'initial').field('lat', '12.9').field('lng', '77.6').field('remarks', 'Embankment completed')
    .attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(submitted.status, 201, submitted.text);
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'evidence_submitted');
  const rules = await request(app).get(`/api/tasks/${task.code}/evidence-rules`).set('Authorization', `Bearer ${tokens.supervisor}`);
  assert.equal(rules.status, 200, rules.text);
  assert.deepEqual(rules.body.data, { minPhotos: 1, requireLocation: true, requireRemark: true, maxSizeMb: 5, allowedFormats: ['jpg', 'jpeg', 'png'] });
  const list = await request(app).get(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(list.status, 200, list.text);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.data[0].phase, 'initial');
  const other = await request(app).get(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.outside}`);
  assert.equal(other.status, 403, 'evidence is scoped');
  const anonymous = await request(app).get(`/api/tasks/${task.code}/evidence`);
  assert.equal(anonymous.status, 401);
});

test('a rejected review sends the worker a correction; the correction photo submits the corrective action and returns the task to review', { skip: !canRun }, async () => {
  const task = await newTask({ status: 'in_progress', currentStage: { key: 'evidence', label: 'Evidence capture' } });
  const initial = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'initial').field('lat', '12.9').field('lng', '77.6').field('remarks', 'First attempt')
    .attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(initial.status, 201, initial.text);
  await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  const rejected = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`)
    .send({ reason: 'Photo is too far from the worksite' });
  assert.equal(rejected.status, 200, rejected.text);
  const actionId = rejected.body.data.correctiveAction._id;

  const correction = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'correction').field('lat', '12.9001').field('lng', '77.6001').field('remarks', 'Closer photo from the embankment')
    .attach('photo', JPEG, { filename: 'fix.jpg', contentType: 'image/jpeg' });
  assert.equal(correction.status, 201, correction.text);
  const action = await CorrectiveAction.findById(actionId).lean();
  assert.equal(action.status, 'submitted');
  assert.ok(action.evidence, 'the correction evidence is linked to the action');
  const evidence = await Evidence.findById(action.evidence).lean();
  assert.equal(evidence.purpose, 'corrective');
  assert.equal(String(evidence.issue), String(action.issue));
  const issue = await Issue.findById(action.issue).lean();
  assert.equal(issue.status, 'verification');
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'evidence_submitted');
  assert.equal(persisted.currentStage.key, 'validation');
  assert.ok(await AuditLog.findOne({ action: 'task.correction.submit', entityId: task._id }).lean(), 'task.correction.submit is audited');
  const list = await request(app).get(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.supervisor}`);
  assert.deepEqual(list.body.data.map((row) => row.phase), ['initial', 'correction']);
});

test('correction evidence is refused for other users, without a photo or valid coordinates, and a second initial capture', { skip: !canRun }, async () => {
  const task = await newTask({ status: 'evidence_submitted', currentStage: { key: 'validation', label: 'Validation' } });
  await seedOriginalEvidence(task, users.worker);
  await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  const rejected = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`)
    .send({ reason: 'Need a clearer photo', assigneeId: String(users.worker._id) });
  assert.equal(rejected.status, 200, rejected.text);

  const byOther = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker2}`)
    .field('phase', 'correction').field('lat', '12.9').field('lng', '77.6').field('remarks', 'Not my task')
    .attach('photo', JPEG, { filename: 'fix.jpg', contentType: 'image/jpeg' });
  assert.equal(byOther.status, 403);
  const noPhoto = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'correction').field('lat', '12.9').field('lng', '77.6').field('remarks', 'Forgot the photo');
  assert.equal(noPhoto.status, 422);
  const notImage = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'correction').field('lat', '12.9').field('lng', '77.6').field('remarks', 'Renamed text file')
    .attach('photo', TEXT_AS_PHOTO, { filename: 'fake.jpg', contentType: 'image/jpeg' });
  assert.equal(notImage.status, 422, 'the file signature must match a JPG or PNG');
  const noCoords = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'correction').field('remarks', 'No location')
    .attach('photo', JPEG, { filename: 'fix.jpg', contentType: 'image/jpeg' });
  assert.equal(noCoords.status, 422, 'location is required by the pinned evidence rules');
  const unknownPhase = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'final').attach('photo', JPEG, { filename: 'fix.jpg', contentType: 'image/jpeg' });
  assert.equal(unknownPhase.status, 422);
  const stillOpen = await CorrectiveAction.findOne({ issue: rejected.body.data.issue._id }).lean();
  assert.equal(stillOpen.status, 'assigned', 'refused correction leaves the action open');

  const secondInitial = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker}`)
    .field('phase', 'initial').field('lat', '12.9').field('lng', '77.6').field('remarks', 'Second initial')
    .attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(secondInitial.status, 409, 'an initial capture cannot be repeated');
});

/** Drives a task through initial evidence, review rejection and a correction submission, all via the API. */
async function runToCorrection({ assignee = users.worker3, assignToken = tokens.worker3, reviewerToken = tokens.supervisor2 } = {}) {
  const task = await newTask({ assignedTo: assignee._id, status: 'in_progress', currentStage: { key: 'evidence', label: 'Evidence capture' } });
  const initial = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${assignToken}`)
    .field('phase', 'initial').field('lat', '12.9').field('lng', '77.6').field('remarks', 'First attempt')
    .attach('photo', JPEG, { filename: 'site.jpg', contentType: 'image/jpeg' });
  assert.equal(initial.status, 201, initial.text);
  const started = await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  assert.equal(started.status, 200, started.text);
  const rejected = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${reviewerToken}`)
    .send({ reason: 'Photo is too far from the worksite' });
  assert.equal(rejected.status, 200, rejected.text);
  const correction = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${assignToken}`)
    .field('phase', 'correction').field('lat', '12.9001').field('lng', '77.6001').field('remarks', 'Closer photo')
    .attach('photo', JPEG, { filename: 'fix.jpg', contentType: 'image/jpeg' });
  assert.equal(correction.status, 201, correction.text);
  return { task, actionId: rejected.body.data.correctiveAction._id, issueId: rejected.body.data.issue._id };
}

const VERIFY_CHECKS = { defectFixed: true, evidencePresent: true, noOtherOpenIssue: true };

test('the verification view shows the before and after evidence and whether this supervisor can verify', { skip: !canRun }, async () => {
  const { task, actionId } = await runToCorrection();
  const view = await request(app).get(`/api/tasks/${task.code}/verification`).set('Authorization', `Bearer ${tokens.supervisor2}`);
  assert.equal(view.status, 200, view.text);
  assert.equal(view.body.data.correctiveAction._id, actionId);
  assert.ok(view.body.data.beforeEvidence, 'the rejected original evidence is shown');
  assert.equal(view.body.data.beforeEvidence.purpose, 'original');
  assert.equal(view.body.data.afterEvidence.purpose, 'corrective');
  assert.equal(view.body.data.isSelf, false);
  assert.equal(view.body.data.canVerify, true);
  assert.equal(view.body.data.blockedReason, null);
  assert.equal(view.body.data.evidenceRules.minPhotos, 1);
  const byOfficer = await request(app).get(`/api/tasks/${task.code}/verification`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(byOfficer.status, 200);
  assert.equal(byOfficer.body.data.canVerify, false, 'officers view but do not verify');
  assert.match(byOfficer.body.data.blockedReason, /Only a supervisor/);
  const byWorker = await request(app).get(`/api/tasks/${task.code}/verification`).set('Authorization', `Bearer ${tokens.worker3}`);
  assert.equal(byWorker.status, 403);
});

test('verification is refused for the correction submitter, for missing or false checks, and while another issue is open', { skip: !canRun }, async () => {
  // The Supervisor-only rejection route cannot create a self-correction through
  // the public journey. Seed that state after a valid correction so this guard
  // remains covered without broadening review or evidence-submission scope.
  const selfRun = await runToCorrection();
  await Evidence.updateOne(
    { task: selfRun.task._id, purpose: 'corrective' },
    { $set: { submittedBy: users.supervisor2._id } }
  );
  const selfView = await request(app).get(`/api/tasks/${selfRun.task.code}/verification`).set('Authorization', `Bearer ${tokens.supervisor2}`);
  assert.equal(selfView.status, 200, selfView.text);
  assert.equal(selfView.body.data.isSelf, true);
  assert.equal(selfView.body.data.canVerify, false);
  assert.match(selfView.body.data.blockedReason, /you submitted/i);
  const selfVerify = await request(app).post(`/api/tasks/${selfRun.task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ checks: VERIFY_CHECKS });
  assert.equal(selfVerify.status, 403);

  const { task, issueId } = await runToCorrection();
  const noChecks = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({});
  assert.equal(noChecks.status, 422);
  const falseCheck = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`)
    .send({ checks: { ...VERIFY_CHECKS, defectFixed: false } });
  assert.equal(falseCheck.status, 422);
  const other = await Issue.create({ task: task._id, raisedBy: users.officer._id, description: 'Separate drainage defect', type: 'other', severity: 'low', status: 'open', timeline: [{ status: 'open', by: users.officer._id }] });
  const blocked = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ checks: VERIFY_CHECKS });
  assert.equal(blocked.status, 422, 'another open issue blocks verification');
  const view = await request(app).get(`/api/tasks/${task.code}/verification`).set('Authorization', `Bearer ${tokens.supervisor2}`);
  assert.equal(view.body.data.otherOpenIssues, 1);
  assert.equal(view.body.data.canVerify, false);
  await Issue.updateOne({ _id: other._id }, { $set: { status: 'closed' } });
  const stillOpen = await Issue.findById(issueId).lean();
  assert.equal(stillOpen.status, 'verification', 'refused verifications change nothing');
});

test('a supervisor verifies the correction: the action is verified, the issue closes, and the task is ready for closure', { skip: !canRun }, async () => {
  const { task, actionId, issueId } = await runToCorrection();
  const res = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`)
    .send({ checks: VERIFY_CHECKS, note: 'Embankment visible and complete' });
  assert.equal(res.status, 200, res.text);
  const action = await CorrectiveAction.findById(actionId).lean();
  assert.equal(action.status, 'verified');
  assert.equal(String(action.verifiedBy), String(users.supervisor2._id));
  const issue = await Issue.findById(issueId).lean();
  assert.equal(issue.status, 'closed');
  assert.ok(issue.closedAt);
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'validated');
  assert.equal(persisted.verificationPassed, true);
  assert.equal(persisted.currentStage.key, 'validation');
  assert.ok(await AuditLog.findOne({ action: 'task.verification.verify', entityId: task._id }).lean(), 'task.verification.verify is audited');
  const again = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ checks: VERIFY_CHECKS });
  assert.equal(again.status, 409, 'a verified task cannot be verified again');
});

test('a rejected verification returns the correction to the assignee, who can submit again', { skip: !canRun }, async () => {
  const { task, actionId, issueId } = await runToCorrection();
  const missing = await request(app).post(`/api/tasks/${task.code}/verification/reject`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ reason: '  x ' });
  assert.equal(missing.status, 422);
  const res = await request(app).post(`/api/tasks/${task.code}/verification/reject`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ reason: 'The defect is still visible' });
  assert.equal(res.status, 200, res.text);
  const action = await CorrectiveAction.findById(actionId).lean();
  assert.equal(action.status, 'assigned');
  const issue = await Issue.findById(issueId).lean();
  assert.equal(issue.status, 'corrective_action');
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'in_progress');
  assert.equal(persisted.currentStage.key, 'evidence');
  assert.equal(persisted.verificationPassed, false);
  const rejectedEvidence = await Evidence.findOne({ task: task._id, purpose: 'corrective' }).sort({ createdAt: 1 }).lean();
  assert.equal(rejectedEvidence.status, 'rejected');
  assert.match(rejectedEvidence.rejectionReason, /still visible/);
  const again = await request(app).post(`/api/tasks/${task.code}/evidence`).set('Authorization', `Bearer ${tokens.worker3}`)
    .field('phase', 'correction').field('lat', '12.9002').field('lng', '77.6002').field('remarks', 'Defect removed')
    .attach('photo', JPEG, { filename: 'fix2.jpg', contentType: 'image/jpeg' });
  assert.equal(again.status, 201, 'the assignee can submit a new correction after rework');
  const resubmitted = await CorrectiveAction.findById(actionId).lean();
  assert.equal(resubmitted.status, 'submitted');
  assert.equal(resubmitted.history.at(-1).status, 'submitted');
});

async function verifiedCorrection() {
  const run = await runToCorrection();
  const verified = await request(app).post(`/api/tasks/${run.task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ checks: VERIFY_CHECKS });
  assert.equal(verified.status, 200, verified.text);
  return run;
}

test('the close checklist explains each condition and closing needs every one met', { skip: !canRun }, async () => {
  const { task } = await runToCorrection();
  const before = await request(app).get(`/api/tasks/${task.code}/close-checklist`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(before.status, 200, before.text);
  assert.equal(before.body.data.canClose, false);
  const awaiting = before.body.data.conditions.find((item) => item.key === 'awaiting_closure');
  assert.equal(awaiting.met, false);
  assert.ok(awaiting.reason, 'an unmet condition carries a reason');
  const bySupervisor = await request(app).get(`/api/tasks/${task.code}/close-checklist`).set('Authorization', `Bearer ${tokens.supervisor2}`);
  assert.equal(bySupervisor.status, 403, 'only officers and admins read the checklist');
  const verified = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ checks: VERIFY_CHECKS });
  assert.equal(verified.status, 200);
  const after = await request(app).get(`/api/tasks/${task.code}/close-checklist`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(after.body.data.canClose, true);
  assert.ok(after.body.data.conditions.every((item) => item.met && item.reason === null));
});

test('closing is refused with CLOSE_BLOCKED until every condition is met, and for non-officers and missing remarks', { skip: !canRun }, async () => {
  const { task } = await runToCorrection();
  const notYet = await request(app).post(`/api/tasks/${task.code}/close`).set('Authorization', `Bearer ${tokens.officer}`).send({ remark: 'Closing now' });
  assert.equal(notYet.status, 422);
  assert.equal(notYet.body.errors[0].code, 'CLOSE_BLOCKED');
  assert.ok(notYet.body.errors[0].conditions.some((item) => item.key === 'awaiting_closure'));
  const verified = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ checks: VERIFY_CHECKS });
  assert.equal(verified.status, 200);
  const other = await Issue.create({ task: task._id, raisedBy: users.officer._id, description: 'Late drainage complaint', type: 'other', severity: 'low', status: 'open', timeline: [{ status: 'open', by: users.officer._id }] });
  const openIssue = await request(app).post(`/api/tasks/${task.code}/close`).set('Authorization', `Bearer ${tokens.officer}`).send({ remark: 'Closing now' });
  assert.equal(openIssue.status, 422);
  assert.equal(openIssue.body.errors[0].code, 'CLOSE_BLOCKED');
  assert.ok(openIssue.body.errors[0].conditions.some((item) => item.key === 'no_open_issues'));
  await Issue.updateOne({ _id: other._id }, { $set: { status: 'closed' } });
  const bySupervisor = await request(app).post(`/api/tasks/${task.code}/close`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ remark: 'Closing now' });
  assert.equal(bySupervisor.status, 403, 'only the officer closes a task');
  const noRemark = await request(app).post(`/api/tasks/${task.code}/close`).set('Authorization', `Bearer ${tokens.officer}`).send({ remark: ' a ' });
  assert.equal(noRemark.status, 422);
  const stillValidated = await Task.findById(task._id).lean();
  assert.equal(stillValidated.status, 'validated', 'refused closures change nothing');
});

test('the officer closes a verified task; the closure is stored, audited, and the record is read-only', { skip: !canRun }, async () => {
  const { task } = await verifiedCorrection();
  const res = await request(app).post(`/api/tasks/${task.code}/close`).set('Authorization', `Bearer ${tokens.officer}`).send({ remark: 'Embankment verified and closed' });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.status, 'closed');
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'closed');
  assert.equal(persisted.currentStage.key, 'complete');
  assert.equal(persisted.closure.remark, 'Embankment verified and closed');
  assert.equal(String(persisted.closure.closedBy), String(users.officer._id));
  assert.ok(await AuditLog.findOne({ action: 'task.close', entityId: task._id }).lean(), 'task.close is audited');
  const again = await request(app).post(`/api/tasks/${task.code}/close`).set('Authorization', `Bearer ${tokens.officer}`).send({ remark: 'Closing again' });
  assert.equal(again.status, 422, 'a closed task cannot be closed again');
  const verifyAgain = await request(app).post(`/api/tasks/${task.code}/verification/verify`).set('Authorization', `Bearer ${tokens.supervisor2}`).send({ checks: VERIFY_CHECKS });
  assert.equal(verifyAgain.status, 409, 'a closed task cannot be re-verified');
});

test('the closure record is returned as JSON, CSV and PDF with the task code, a stable hash and the verified-correction flag', { skip: !canRun }, async () => {
  const { task } = await verifiedCorrection();
  await request(app).post(`/api/tasks/${task.code}/close`).set('Authorization', `Bearer ${tokens.officer}`).send({ remark: 'Closed for the record' });
  const json = await request(app).get(`/api/tasks/${task.code}/closure-record`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(json.status, 200, json.text);
  const record = json.body.data;
  assert.equal(record.task.code, task.code);
  assert.equal(record.readOnly, true);
  assert.equal(record.verifiedCorrection, true);
  assert.equal(record.evidence.length, 2, 'the original and the correction are both in the record');
  assert.equal(record.issues.length, 1);
  assert.equal(record.correctiveActions[0].status, 'verified');
  assert.match(record.recordHash, /^[a-f0-9]{64}$/);
  assert.ok(record.timeline.length > 0);
  const again = await request(app).get(`/api/tasks/${task.code}/closure-record`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(again.body.data.recordHash, record.recordHash, 'the hash is stable while the record is unchanged');

  const csv = await request(app).get(`/api/tasks/${task.code}/closure-record.csv`).set('Authorization', `Bearer ${tokens.officer}`).buffer(true).parse((response, done) => {
    let data = ''; response.on('data', (chunk) => { data += chunk; }); response.on('end', () => done(null, data));
  });
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.headers['content-disposition'], /closure-record\.csv/);
  assert.ok(csv.body.includes(task.code), 'the CSV carries the task code');

  const pdf = await request(app).get(`/api/tasks/${task.code}/closure-record.pdf`).set('Authorization', `Bearer ${tokens.officer}`).buffer(true).parse((response, done) => {
    const chunks = []; response.on('data', (chunk) => chunks.push(chunk)); response.on('end', () => done(null, Buffer.concat(chunks)));
  });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');

  const byWorker = await request(app).get(`/api/tasks/${task.code}/closure-record`).set('Authorization', `Bearer ${tokens.worker3}`);
  assert.equal(byWorker.status, 403, 'workers do not read the closure record');
});

test('GET /tasks/:ref returns the review bundle: issues, corrective actions, escalations and the closing checklist', { skip: !canRun }, async () => {
  const { task, issueId, actionId } = await runToCorrection();
  const res = await request(app).get(`/api/tasks/${task.code}`).set('Authorization', `Bearer ${tokens.officer}`);
  assert.equal(res.status, 200, res.text);
  const bundle = res.body.data;
  assert.equal(bundle.task.code, task.code);
  assert.equal(bundle.issues.length, 1);
  assert.equal(String(bundle.issues[0]._id), issueId);
  assert.equal(bundle.correctiveActions.length, 1);
  assert.equal(String(bundle.correctiveActions[0]._id), actionId);
  assert.deepEqual(bundle.grievances, []);
  assert.deepEqual(bundle.escalations, []);
  assert.equal(bundle.closing.canClose, false);
  assert.ok(bundle.evidence.length >= 2, 'the bundle keeps the evidence list');
});

test('the legacy advance route cannot close a task, so closure always goes through the checklist', { skip: !canRun }, async () => {
  const task = await newTask({ status: 'validated', verificationPassed: true, currentStage: { key: 'validation', label: 'Validation' } });
  await seedOriginalEvidence(task, users.worker);
  const officer = await request(app).patch(`/api/tasks/${task._id}/advance`).set('Authorization', `Bearer ${tokens.officer}`).send({ to: 'complete', note: 'skip checklist' });
  assert.equal(officer.status, 409, officer.text);
  assert.match(officer.body.message, /close/i, 'the refusal points to POST /close');
  const admin = await request(app).patch(`/api/tasks/${task._id}/advance`).set('Authorization', `Bearer ${tokens.admin}`).send({ to: 'complete' });
  assert.equal(admin.status, 409, 'no role can close through advance');
  const persisted = await Task.findById(task._id).lean();
  assert.equal(persisted.status, 'validated', 'refused advance changes nothing');
  assert.equal(persisted.currentStage.key, 'validation');
});

test('contract issue steps refuse when the pinned workflow does not configure the issue transition, and change nothing', { skip: !canRun }, async () => {
  const task = await newTask();
  await seedOriginalEvidence(task, users.worker);
  await request(app).post(`/api/tasks/${task.code}/review/start`).set('Authorization', `Bearer ${tokens.officer}`).send({});
  await WorkflowDefinition.updateOne({ _id: workflow._id }, { $pull: { issueTransitions: { from: 'open', to: 'corrective_action' } } });
  try {
    const refused = await request(app).post(`/api/tasks/${task.code}/review/reject`).set('Authorization', `Bearer ${tokens.supervisor}`).send({ reason: 'Photo does not match the worksite' });
    assert.equal(refused.status, 409, refused.text);
    assert.match(refused.body.message, /open → corrective_action is not configured/);
  } finally {
    await WorkflowDefinition.updateOne({ _id: workflow._id }, { $push: { issueTransitions: { from: 'open', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] } } });
  }
  assert.equal(await Issue.countDocuments({ task: task._id }), 0, 'no issue is created when the edge is missing');
  const untouched = await Task.findById(task._id).lean();
  assert.equal(untouched.status, 'evidence_submitted');
  assert.equal(untouched.currentStage.key, 'validation');
});

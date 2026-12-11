const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

let mongoose;
let request;
let app;
let Scheme;
let User;
let Task;
let WorkflowDefinition;
let Evidence;
let worker;
let otherWorker;
let admin;
let scheme;
let task;
let evidence;
let token;
let otherToken;
let adminToken;

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run MongoDB integration tests');
    return;
  }
  const parsed = new URL(mongoUri);
  const databaseName = parsed.pathname.replace(/^\//, '');
  if (!databaseName || !/_test$/i.test(databaseName)) {
    throw new Error('Refusing to run destructive integration setup: test database name must end in _test');
  }

  mongoose = require('mongoose');
  request = require('supertest');
  app = require('../../app');
  Scheme = require('../../models/Scheme');
  User = require('../../models/User');
  Task = require('../../models/Task');
  WorkflowDefinition = require('../../models/WorkflowDefinition');
  Evidence = require('../../models/Evidence');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  if (!/_test$/i.test(mongoose.connection.name)) throw new Error('Connected database is not a _test database');
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));

  scheme = await Scheme.create({ code: 'JJM', name: 'Jal Jeevan Mission Test' });
  // Generate a fixture hash to exercise the same bcrypt login verification path as production.
  const bcrypt = require('bcrypt');
  const generatedHash = await bcrypt.hash('KarmaSetu-Integration-Password!', 4);

  [worker, otherWorker] = await User.create([
    { name: 'Worker One', email: 'worker.one@example.test', passwordHash: generatedHash, role: 'Worker', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' } },
    { name: 'Worker Two', email: 'worker.two@example.test', passwordHash: generatedHash, role: 'Worker', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'South', gramPanchayat: 'GP-2' } },
  ]);
  admin = await User.create({ name: 'Test Admin', email: 'admin@example.test', passwordHash: generatedHash, role: 'Admin', schemes: [] });
  const workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: 'Integration test workflow',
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
  [task] = await Task.create([
    { title: 'Own task', description: 'Integration fixture', scheme: scheme._id, worksite: { name: 'Site One', lat: 12.9, lng: 77.6 }, jurisdiction: worker.jurisdiction, assignedTo: worker._id, assignedBy: worker._id, status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1 },
    { title: 'Other task', description: 'Foreign scope fixture', scheme: scheme._id, worksite: { name: 'Site Two', lat: 13.0, lng: 77.7 }, jurisdiction: otherWorker.jurisdiction, assignedTo: otherWorker._id, assignedBy: otherWorker._id, status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1 },
  ]);
  evidence = await Evidence.create({ task: task._id, submittedBy: worker._id, lat: 12.9, lng: 77.6, capturedAt: new Date(), status: 'submitted', purpose: 'original' });

  const login = async (email) => {
    const response = await request(app).post('/api/auth/login').send({ email, password: 'KarmaSetu-Integration-Password!' });
    assert.equal(response.status, 200, response.text);
    return response.body.data.token;
  };
  token = await login(worker.email);
  otherToken = await login(otherWorker.email);
  adminToken = await login(admin.email);
}, { timeout: 60000 });

after(async () => {
  if (mongoose?.connection?.readyState) await mongoose.disconnect();
});

test('API requires authentication and rejects invalid bearer tokens', { skip: !canRun }, async () => {
  const missing = await request(app).get('/api/tasks');
  assert.equal(missing.status, 401);
  const invalid = await request(app).get('/api/tasks').set('Authorization', 'Bearer not.a.valid.token');
  assert.equal(invalid.status, 401);
});

test('unknown email and wrong password use the same authentication error', { skip: !canRun }, async () => {
  const unknown = await request(app).post('/api/auth/login').send({ email: 'unknown@example.test', password: 'wrong-password' });
  const wrongPassword = await request(app).post('/api/auth/login').send({ email: worker.email, password: 'wrong-password' });
  assert.equal(unknown.status, 401);
  assert.equal(wrongPassword.status, 401);
  assert.equal(unknown.body.message, wrongPassword.body.message);
});

test('login and profile return a safe live-user projection', { skip: !canRun }, async () => {
  const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.data.email, worker.email);
  assert.equal(Object.hasOwn(response.body.data, 'passwordHash'), false);
});

test('Worker task listing is assignment-scoped and IDOR detail access is denied', { skip: !canRun }, async () => {
  const ownList = await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`);
  assert.equal(ownList.status, 200, ownList.text);
  const rows = ownList.body.data.items;
  assert.deepEqual(rows.map((row) => row._id), [String(task._id)]);

  const foreign = await Task.findOne({ assignedTo: otherWorker._id }).lean();
  const denied = await request(app).get(`/api/tasks/${foreign._id}`).set('Authorization', `Bearer ${token}`);
  assert.equal(denied.status, 403);
});

test('Worker can report an issue for own assignment but cannot use another task ID', { skip: !canRun }, async () => {
  const ownIssue = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send({
    taskId: String(task._id), type: 'quality', severity: 'medium', description: 'Observed quality discrepancy in test fixture',
  });
  assert.equal(ownIssue.status, 201, ownIssue.text);
  assert.match(ownIssue.body.data.referenceNumber, /^KS-\d{4}-[A-F0-9]{8}$/);

  const foreign = await Task.findOne({ assignedTo: otherWorker._id }).lean();
  const denied = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send({
    taskId: String(foreign._id), type: 'other', severity: 'low', description: 'Should not be accepted',
  });
  assert.equal(denied.status, 403);
});

test('evidence discrepancy flag is role-gated, auditable, and cannot be duplicated', { skip: !canRun }, async () => {
  const forbidden = await request(app).post(`/api/issues/evidence/${evidence._id}/flag`).set('Authorization', `Bearer ${token}`).send({ reason: 'Worker must not review own evidence' });
  assert.equal(forbidden.status, 403);

  const flagged = await request(app).post(`/api/issues/evidence/${evidence._id}/flag`).set('Authorization', `Bearer ${adminToken}`).send({ reason: 'Coordinates need a second review' });
  assert.equal(flagged.status, 200, flagged.text);
  assert.equal(flagged.body.data.discrepancyFlag.active, true);
  assert.equal(flagged.body.data.reviewHistory.at(-1).action, 'flagged');

  const duplicate = await request(app).post(`/api/issues/evidence/${evidence._id}/flag`).set('Authorization', `Bearer ${adminToken}`).send({ reason: 'Duplicate flag' });
  assert.equal(duplicate.status, 409);
  const audit = await require('../../models/AuditLog').findOne({ action: 'evidence.discrepancy.flag', entityId: String(evidence._id) }).lean();
  assert.ok(audit);
});

test('scheme catalogue edits are Admin-only, audited, and retain fixed scheme codes', { skip: !canRun }, async () => {
  const forbidden = await request(app).patch(`/api/schemes/${scheme._id}`).set('Authorization', `Bearer ${token}`).send({ name: 'Worker override' });
  assert.equal(forbidden.status, 403);

  const invalid = await request(app).patch(`/api/schemes/${scheme._id}`).set('Authorization', `Bearer ${adminToken}`).send({ code: 'UNAPPROVED' });
  assert.equal(invalid.status, 422);

  const update = await request(app).patch(`/api/schemes/${scheme._id}`).set('Authorization', `Bearer ${adminToken}`).send({ name: 'JJM Integration Catalogue', description: 'Updated test-only description' });
  assert.equal(update.status, 200, update.text);
  assert.equal(update.body.data.code, 'JJM');
  assert.equal(update.body.data.name, 'JJM Integration Catalogue');
  const audit = await require('../../models/AuditLog').findOne({ action: 'scheme.update', entityId: String(scheme._id) }).lean();
  assert.ok(audit);
});

test('scheme deactivation is blocked while an active workflow or open assignment exists', { skip: !canRun }, async () => {
  const response = await request(app).patch(`/api/schemes/${scheme._id}`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false });
  assert.equal(response.status, 409);
  const unchanged = await Scheme.findById(scheme._id).lean();
  assert.equal(unchanged.isActive, true);
});

test('final task transition follows the pinned workflow and persists closed status', { skip: !canRun }, async () => {
  const closingTask = await Task.create({
    title: 'Task ready for closure', scheme: scheme._id,
    worksite: { name: 'Closure Site', lat: 12.9, lng: 77.6 },
    jurisdiction: worker.jurisdiction, assignedTo: worker._id, assignedBy: admin._id,
    status: 'validated', currentStage: { key: 'closure', label: 'Closure' }, workflow: task.workflow, workflowVersion: 1,
  });
  const forbidden = await request(app).patch(`/api/tasks/${closingTask._id}/advance`)
    .set('Authorization', `Bearer ${token}`).send({ to: 'complete' });
  assert.equal(forbidden.status, 403);

  const invalid = await request(app).patch(`/api/tasks/${closingTask._id}/advance`)
    .set('Authorization', `Bearer ${adminToken}`).send({ to: 'execution' });
  assert.equal(invalid.status, 422);

  const closed = await request(app).patch(`/api/tasks/${closingTask._id}/advance`)
    .set('Authorization', `Bearer ${adminToken}`).send({ to: 'complete' });
  assert.equal(closed.status, 200, closed.text);
  assert.equal(closed.body.data.status, 'closed');
  assert.equal(closed.body.data.currentStage.key, 'complete');
  const persisted = await Task.findById(closingTask._id).lean();
  assert.equal(persisted.status, 'closed');
  assert.equal(persisted.statusHistory.at(-1).status, 'closed');
});

test('password change validates the current secret and revokes active sessions', { skip: !canRun }, async () => {
  const newPassword = 'KarmaSetu-Changed-Password-2026!';
  const changed = await request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: 'KarmaSetu-Integration-Password!', newPassword });
  assert.equal(changed.status, 200, changed.text);

  const revoked = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(revoked.status, 401);

  const login = await request(app).post('/api/auth/login').send({ email: worker.email, password: newPassword });
  assert.equal(login.status, 200, login.text);
  const profile = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${login.body.data.token}`);
  assert.equal(profile.status, 200, profile.text);

  const wrongCurrent = await request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${login.body.data.token}`)
    .send({ currentPassword: 'incorrect-current-password', newPassword: 'Another-Strong-Password-2026!' });
  assert.equal(wrongCurrent.status, 401);
});

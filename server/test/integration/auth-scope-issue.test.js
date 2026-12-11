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
let worker;
let otherWorker;
let scheme;
let task;
let token;
let otherToken;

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
  const workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: 'Integration test workflow',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assigned', order: 0, permittedRoles: ['Officer', 'Admin'] },
      { key: 'execution', label: 'Execution', order: 1, permittedRoles: ['Worker', 'Supervisor'] },
    ],
    transitions: [{ from: 'assignment', to: 'execution', permittedRoles: ['Worker', 'Supervisor'] }],
    issueTransitions: [{ from: 'new', to: 'open', permittedRoles: ['Worker', 'Supervisor', 'Officer', 'Admin'] }],
    evidenceRequirements: { photo: false, geoTag: false, timestamp: true, remarks: false },
    escalationRules: [],
    isActive: true,
  });
  [task] = await Task.create([
    { title: 'Own task', description: 'Integration fixture', scheme: scheme._id, worksite: { name: 'Site One', lat: 12.9, lng: 77.6 }, jurisdiction: worker.jurisdiction, assignedTo: worker._id, assignedBy: worker._id, status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1 },
    { title: 'Other task', description: 'Foreign scope fixture', scheme: scheme._id, worksite: { name: 'Site Two', lat: 13.0, lng: 77.7 }, jurisdiction: otherWorker.jurisdiction, assignedTo: otherWorker._id, assignedBy: otherWorker._id, status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1 },
  ]);

  const login = async (email) => {
    const response = await request(app).post('/api/auth/login').send({ email, password: 'KarmaSetu-Integration-Password!' });
    assert.equal(response.status, 200, response.text);
    return response.body.data.token;
  };
  token = await login(worker.email);
  otherToken = await login(otherWorker.email);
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

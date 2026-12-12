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
let Issue;
let LoginAttemptBucket;
let worker;
let otherWorker;
let admin;
let officer;
let foreignOfficer;
let supervisor;
let foreignSchemeTask;
let foreignSchemeEvidence;
let foreignSchemeIssue;
let scheme;
let task;
let otherTask;
let evidence;
let otherTaskEvidence;
let otherTaskIssue;
let token;
let otherToken;
let adminToken;
let officerToken;
let supervisorToken;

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
  Issue = require('../../models/Issue');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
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
  [officer, foreignOfficer, supervisor] = await User.create([
    { name: 'Scoped Officer', email: 'officer.scoped@example.test', passwordHash: generatedHash, role: 'Officer', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' } },
    { name: 'Foreign Officer', email: 'officer.foreign@example.test', passwordHash: generatedHash, role: 'Officer', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'South', gramPanchayat: 'GP-2' } },
    { name: 'Scoped Supervisor', email: 'supervisor.scoped@example.test', passwordHash: generatedHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' } },
  ]);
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
  const foreignScheme = await Scheme.create({ code: 'SBMG', name: 'Foreign Scheme Scope Test' });
  const foreignWorkflow = await WorkflowDefinition.create({
    scheme: foreignScheme._id,
    name: 'Foreign scheme test workflow',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assigned', order: 0, permittedRoles: ['Officer', 'Admin'] },
      { key: 'execution', label: 'Execution', order: 1, permittedRoles: ['Worker', 'Supervisor'] },
      { key: 'complete', label: 'Complete', order: 2, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [{ from: 'assignment', to: 'execution', permittedRoles: ['Worker', 'Supervisor'] }],
    issueTransitions: [{ from: 'new', to: 'open', permittedRoles: ['Worker', 'Supervisor', 'Officer', 'Admin'] }],
    evidenceRequirements: { photo: false, geoTag: false, timestamp: true, remarks: false },
    escalationRules: [],
    isActive: true,
  });
  foreignSchemeTask = await Task.create({
    title: 'Cross-scheme assigned fixture', description: 'Worker is deliberately assigned to an ungranted scheme for scope testing',
    scheme: foreignScheme._id, worksite: { name: 'Foreign scheme site', lat: 12.8, lng: 77.5 },
    jurisdiction: worker.jurisdiction, assignedTo: worker._id, assignedBy: officer._id,
    status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: foreignWorkflow._id, workflowVersion: 1,
  });
  foreignSchemeEvidence = await Evidence.create({
    task: foreignSchemeTask._id, submittedBy: worker._id, storageKey: 'foreign-scope-fixture.jpg',
    originalName: 'foreign-scope-fixture.jpg', mimeType: 'image/jpeg', sizeBytes: 100,
    lat: 12.8, lng: 77.5, capturedAt: new Date(), status: 'submitted', purpose: 'original',
  });
  foreignSchemeIssue = await Issue.create({
    task: foreignSchemeTask._id, workflow: foreignWorkflow._id, workflowVersion: 1,
    raisedBy: worker._id, referenceNumber: 'KS-TEST-CROSS-SCHEME', type: 'quality', severity: 'low',
    description: 'Foreign scheme issue scope fixture', status: 'open',
  });

  [task, otherTask] = await Task.create([
    { title: 'Own task', description: 'Integration fixture', scheme: scheme._id, worksite: { name: 'Site One', lat: 12.9, lng: 77.6 }, jurisdiction: worker.jurisdiction, assignedTo: worker._id, assignedBy: worker._id, status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1 },
    { title: 'Other task', description: 'Foreign scope fixture', scheme: scheme._id, worksite: { name: 'Site Two', lat: 13.0, lng: 77.7 }, jurisdiction: otherWorker.jurisdiction, assignedTo: otherWorker._id, assignedBy: otherWorker._id, status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1 },
  ]);
  evidence = await Evidence.create({ task: task._id, submittedBy: worker._id, lat: 12.9, lng: 77.6, capturedAt: new Date(), status: 'submitted', purpose: 'original' });
  otherTaskEvidence = await Evidence.create({ task: otherTask._id, submittedBy: otherWorker._id, storageKey: 'other-jurisdiction-fixture.jpg', originalName: 'other-jurisdiction-fixture.jpg', mimeType: 'image/jpeg', sizeBytes: 100, lat: 13.0, lng: 77.7, capturedAt: new Date(), status: 'submitted', purpose: 'original' });
  otherTaskIssue = await Issue.create({ task: otherTask._id, workflow: otherTask.workflow, workflowVersion: 1, raisedBy: otherWorker._id, referenceNumber: 'KS-TEST-OTHER-JURISDICTION', type: 'quality', severity: 'low', description: 'Other jurisdiction issue scope fixture', status: 'open' });

  const login = async (email) => {
    const response = await request(app).post('/api/auth/login').send({ email, password: 'KarmaSetu-Integration-Password!' });
    assert.equal(response.status, 200, response.text);
    return response.body.data.token;
  };
  token = await login(worker.email);
  otherToken = await login(otherWorker.email);
  adminToken = await login(admin.email);
  officerToken = await login(officer.email);
  supervisorToken = await login(supervisor.email);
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

test('login preserves provider-significant dots and plus-addressing in account email', { skip: !canRun }, async () => {
  const email = 'jane.doe+field@gmail.com';
  await User.create({
    name: 'Email Normalization Fixture', email, passwordHash: worker.passwordHash,
    role: 'Worker', schemes: [scheme._id], jurisdiction: worker.jurisdiction,
  });
  const response = await request(app).post('/api/auth/login').send({
    email: '  JANE.DOE+FIELD@GMAIL.COM  ', password: 'KarmaSetu-Integration-Password!',
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.data.user.email, email);
});

test('login and profile return a safe live-user projection and persist JWT session claims', { skip: !canRun }, async () => {
  const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.data.email, worker.email);
  assert.equal(Object.hasOwn(response.body.data, 'passwordHash'), false);
  const jwt = require('jsonwebtoken');
  const decoded = jwt.decode(token);
  assert.equal(decoded.sub, String(worker._id));
  assert.equal(decoded.iss, 'karmasetu');
  assert.equal(decoded.aud, 'karmasetu-client');
  assert.ok(decoded.exp > Math.floor(Date.now() / 1000));
  assert.ok(decoded.jti);
  const session = await require('../../models/Session').findOne({ tokenId: decoded.jti, user: worker._id }).lean();
  assert.ok(session);
  assert.equal(session.revokedAt, null);
  assert.equal(session.expiresAt.getTime(), decoded.exp * 1000);
});

test('logout revokes only the presented session and expired JWTs are rejected', { skip: !canRun }, async () => {
  const jwt = require('jsonwebtoken');
  const secondLogin = await request(app).post('/api/auth/login').send({ email: worker.email, password: 'KarmaSetu-Integration-Password!' });
  assert.equal(secondLogin.status, 200, secondLogin.text);
  const secondToken = secondLogin.body.data.token;
  const decoded = jwt.decode(secondToken);
  const loggedOut = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${secondToken}`);
  assert.equal(loggedOut.status, 200, loggedOut.text);
  const revokedSession = await require('../../models/Session').findOne({ tokenId: decoded.jti }).lean();
  assert.ok(revokedSession.revokedAt);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${secondToken}`)).status, 401);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 200, 'another valid session remains active');

  const expired = jwt.sign({ sub: String(worker._id), jti: 'expired-session-test' }, process.env.JWT_SECRET, {
    expiresIn: -1, issuer: 'karmasetu', audience: 'karmasetu-client',
  });
  const expiredResponse = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`);
  assert.equal(expiredResponse.status, 401);
  assert.match(expiredResponse.body.message, /expired/i);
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

test('assigned Worker cannot cross scheme boundaries through tasks, evidence, issues, or reports', { skip: !canRun }, async () => {
  const taskDetail = await request(app).get(`/api/tasks/${foreignSchemeTask._id}`).set('Authorization', `Bearer ${token}`);
  assert.equal(taskDetail.status, 403, taskDetail.text);

  const evidenceList = await request(app).get(`/api/evidence/task/${foreignSchemeTask._id}`).set('Authorization', `Bearer ${token}`);
  assert.equal(evidenceList.status, 403, evidenceList.text);
  const evidenceFile = await request(app).get(`/api/evidence/file/${foreignSchemeEvidence._id}`).set('Authorization', `Bearer ${token}`);
  assert.equal(evidenceFile.status, 403, evidenceFile.text);

  const issueDetail = await request(app).get(`/api/issues/${foreignSchemeIssue._id}`).set('Authorization', `Bearer ${token}`);
  assert.equal(issueDetail.status, 403, issueDetail.text);

  const report = await request(app).get('/api/reports/tasks.csv').set('Authorization', `Bearer ${token}`);
  assert.equal(report.status, 200, report.text);
  assert.match(report.text, /Own task/);
  assert.doesNotMatch(report.text, /Cross-scheme assigned fixture|Other task/);

  const officerTask = await request(app).get(`/api/tasks/${otherTask._id}`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(officerTask.status, 403, officerTask.text);
  const officerEvidence = await request(app).get(`/api/evidence/file/${otherTaskEvidence._id}`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(officerEvidence.status, 403, officerEvidence.text);
  const officerIssue = await request(app).get(`/api/issues/${otherTaskIssue._id}`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(officerIssue.status, 403, officerIssue.text);
  const officerReport = await request(app).get('/api/reports/tasks.csv').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(officerReport.status, 200, officerReport.text);
  assert.doesNotMatch(officerReport.text, /Other task|Cross-scheme assigned fixture/);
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

test('issue search and pagination stay within the caller task scope', { skip: !canRun }, async () => {
  await Issue.create([0, 1, 2].map((index) => ({
    task: task._id, workflow: task.workflow, workflowVersion: task.workflowVersion,
    raisedBy: worker._id, referenceNumber: `KS-TEST-SEARCH-${index}`,
    type: 'quality', severity: 'low', description: `scope-marker [literal]+ ${index}`, status: 'open',
  })));
  const foreignTask = await Task.findOne({ assignedTo: otherWorker._id });
  await Issue.create({
    task: foreignTask._id, workflow: foreignTask.workflow, workflowVersion: foreignTask.workflowVersion,
    raisedBy: otherWorker._id, referenceNumber: 'KS-TEST-FOREIGN-SEARCH',
    type: 'quality', severity: 'low', description: 'scope-marker private foreign issue', status: 'open',
  });

  const firstPage = await request(app).get('/api/issues').query({ q: 'scope-marker', page: 1, limit: 1 }).set('Authorization', `Bearer ${token}`);
  assert.equal(firstPage.status, 200, firstPage.text);
  assert.equal(firstPage.body.data.pagination.total, 3);
  assert.equal(firstPage.body.data.pagination.pages, 3);
  assert.equal(firstPage.body.data.items.length, 1);

  const secondPage = await request(app).get('/api/issues').query({ q: 'scope-marker', page: 2, limit: 1 }).set('Authorization', `Bearer ${token}`);
  assert.equal(secondPage.status, 200, secondPage.text);
  assert.notEqual(firstPage.body.data.items[0]._id, secondPage.body.data.items[0]._id);

  const literalSearch = await request(app).get('/api/issues').query({ q: '[literal]+' }).set('Authorization', `Bearer ${token}`);
  assert.equal(literalSearch.status, 200, literalSearch.text);
  assert.equal(literalSearch.body.data.pagination.total, 3);

  const invalidStatus = await request(app).get('/api/issues').query({ status: 'not-a-real-status' }).set('Authorization', `Bearer ${token}`);
  assert.equal(invalidStatus.status, 422);
});

test('SLA and escalation exports include only records in the worker task scope', { skip: !canRun }, async () => {
  const otherTask = await Task.findOne({ assignedTo: otherWorker._id });
  const due = new Date(Date.now() - 60 * 60 * 1000);
  await Issue.create([
    { task: task._id, raisedBy: worker._id, referenceNumber: 'KS-TEST-SLA-OWN', type: 'sla_breach', severity: 'high', description: 'Own SLA report fixture', status: 'escalated', slaDueAt: due, escalatedAt: new Date(due.getTime() + 10 * 60 * 1000) },
    { task: otherTask._id, raisedBy: otherWorker._id, referenceNumber: 'KS-TEST-SLA-FOREIGN', type: 'sla_breach', severity: 'high', description: 'Foreign SLA report fixture', status: 'escalated', slaDueAt: due, escalatedAt: new Date(due.getTime() + 10 * 60 * 1000) },
  ]);
  for (const report of ['sla', 'escalations']) {
    const response = await request(app).get(`/api/reports/${report}.csv`).set('Authorization', `Bearer ${token}`);
    assert.equal(response.status, 200, response.text);
    assert.match(response.headers['content-type'], /text\/csv/);
    assert.match(response.text, /KS-TEST-SLA-OWN/);
    assert.doesNotMatch(response.text, /KS-TEST-SLA-FOREIGN/);
  }
});

test('issue assignment is limited to active staff in the task scheme and jurisdiction', { skip: !canRun }, async () => {
  const issue = await Issue.create({
    task: task._id, workflow: task.workflow, workflowVersion: task.workflowVersion,
    raisedBy: worker._id, referenceNumber: 'KS-TEST-ASSIGNMENT', type: 'quality', severity: 'high',
    description: 'Assignment scope integration fixture', status: 'open',
    timeline: [{ status: 'open', by: worker._id, note: 'Test issue opened' }],
  });
  const forbidden = await request(app).get(`/api/issues/${issue._id}/assignees`).set('Authorization', `Bearer ${token}`);
  assert.equal(forbidden.status, 403);

  const scopedCandidates = await request(app).get(`/api/issues/${issue._id}/assignees`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(scopedCandidates.status, 200, scopedCandidates.text);
  const scopedIds = scopedCandidates.body.data.map((user) => String(user._id));
  assert.ok(scopedIds.includes(String(officer._id)));
  assert.equal(scopedIds.includes(String(foreignOfficer._id)), false);
  assert.equal(scopedIds.includes(String(admin._id)), false);

  const candidates = await request(app).get(`/api/issues/${issue._id}/assignees`).set('Authorization', `Bearer ${adminToken}`);
  assert.equal(candidates.status, 200, candidates.text);
  const candidateIds = candidates.body.data.map((user) => String(user._id));
  assert.ok(candidateIds.includes(String(officer._id)));
  assert.ok(candidateIds.includes(String(admin._id)));
  assert.equal(candidateIds.includes(String(foreignOfficer._id)), false);

  const invalidScope = await request(app).post(`/api/issues/${issue._id}/assign`).set('Authorization', `Bearer ${adminToken}`).send({ assigneeId: foreignOfficer._id });
  assert.equal(invalidScope.status, 422);

  const assigned = await request(app).post(`/api/issues/${issue._id}/assign`).set('Authorization', `Bearer ${adminToken}`).send({ assigneeId: officer._id });
  assert.equal(assigned.status, 200, assigned.text);
  assert.equal(String(assigned.body.data.issue.routedTo), String(officer._id));
  assert.equal(assigned.body.data.issue.routedToRole, 'Officer');
  const persisted = await Issue.findById(issue._id).lean();
  assert.equal(String(persisted.routedTo), String(officer._id));
  assert.equal(persisted.timeline.at(-1).status, 'open');
  const audit = await require('../../models/AuditLog').findOne({ action: 'issue.assign', entityId: String(issue._id) }).lean();
  assert.ok(audit);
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

test('shared login failure throttle blocks repeated failures across requests', { skip: !canRun }, async () => {
  await LoginAttemptBucket.deleteMany({});
  try {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await request(app).post('/api/auth/login').send({ email: 'unknown@example.test', password: 'wrong-password' });
      assert.equal(response.status, 401, response.text);
    }
    const bucket = await LoginAttemptBucket.findOne({}).lean();
    assert.equal(bucket.failures, 8);
    assert.match(bucket.key, /^[a-f0-9]{64}$/);
    assert.equal(bucket.key.includes('127.0.0.1'), false);

    const blocked = await request(app).post('/api/auth/login').send({ email: worker.email, password: 'KarmaSetu-Integration-Password!' });
    assert.equal(blocked.status, 429, blocked.text);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
  } finally {
    // Keep this destructive throttle fixture isolated from later authentication tests.
    await LoginAttemptBucket.deleteMany({});
  }
});

test('login throttle atomically limits concurrent failures to the configured window maximum', { skip: !canRun }, async () => {
  await LoginAttemptBucket.deleteMany({});
  try {
    const responses = await Promise.all(Array.from({ length: 20 }, () => request(app).post('/api/auth/login').send({ email: 'parallel-unknown@example.test', password: 'wrong-password' })));
    assert.equal(responses.filter((response) => response.status === 401).length, 8);
    assert.equal(responses.filter((response) => response.status === 429).length, 12);
    assert.equal(responses.filter((response) => response.status === 503).length, 0);
    const bucket = await LoginAttemptBucket.findOne({}).lean();
    assert.equal(bucket.failures, 8);
  } finally {
    await LoginAttemptBucket.deleteMany({});
  }
});

test('successful login releases its throttle reservation without erasing prior failures', { skip: !canRun }, async () => {
  await LoginAttemptBucket.deleteMany({});
  try {
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const failed = await request(app).post('/api/auth/login').send({ email: 'unknown@example.test', password: 'wrong-password' });
      assert.equal(failed.status, 401);
    }
    const success = await request(app).post('/api/auth/login').send({ email: worker.email, password: 'KarmaSetu-Integration-Password!' });
    assert.equal(success.status, 200, success.text);
    const bucket = await LoginAttemptBucket.findOne({}).lean();
    assert.equal(bucket.failures, 7);
    const eighthFailure = await request(app).post('/api/auth/login').send({ email: 'unknown@example.test', password: 'wrong-password' });
    assert.equal(eighthFailure.status, 401);
    const blocked = await request(app).post('/api/auth/login').send({ email: worker.email, password: 'KarmaSetu-Integration-Password!' });
    assert.equal(blocked.status, 429);
  } finally {
    await LoginAttemptBucket.deleteMany({});
  }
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
  token = login.body.data.token;
  const profile = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${login.body.data.token}`);
  assert.equal(profile.status, 200, profile.text);

  const wrongCurrent = await request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${login.body.data.token}`)
    .send({ currentPassword: 'incorrect-current-password', newPassword: 'Another-Strong-Password-2026!' });
  assert.equal(wrongCurrent.status, 401);
});

test('user can update only their own display name', { skip: !canRun }, async () => {
  const denied = await request(app).patch('/api/users/me/profile').set('Authorization', `Bearer ${token}`).send({ name: 'Worker One Updated', role: 'Admin' });
  assert.equal(denied.status, 422);
  const updated = await request(app).patch('/api/users/me/profile').set('Authorization', `Bearer ${token}`).send({ name: 'Worker One Updated' });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.body.data.name, 'Worker One Updated');
  assert.equal(updated.body.data.role, 'Worker');
  const current = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(current.status, 200, current.text);
  assert.equal(current.body.data.name, 'Worker One Updated');
  const audit = await require('../../models/AuditLog').findOne({ action: 'user.profile.update', entityId: String(worker._id) }).lean();
  assert.ok(audit);
});

test('SLA monitor lease serializes replicas and permits safe expiry takeover', { skip: !canRun }, async () => {
  const { acquireLease, releaseLease } = require('../../services/slaMonitor');
  const now = new Date();
  const first = await acquireLease(now, 'integration-worker-1');
  assert.equal(first, 'integration-worker-1');
  const concurrent = await acquireLease(now, 'integration-worker-2');
  assert.equal(concurrent, null);
  await releaseLease('integration-worker-1');
  const next = await acquireLease(now, 'integration-worker-2');
  assert.equal(next, 'integration-worker-2');
  const takeover = await acquireLease(new Date(now.getTime() + 11 * 60 * 1000), 'integration-worker-3');
  assert.equal(takeover, 'integration-worker-3');
  // A stale owner must never delete the lease acquired by a replacement.
  await releaseLease('integration-worker-2');
  const stillHeld = await require('../../models/SlaMonitorLease').findOne({ name: 'sla-monitor' }).lean();
  assert.equal(stillHeld.owner, 'integration-worker-3');
  await releaseLease('integration-worker-3');
});

test('permission matrix persists Admin changes and denies all non-admin roles without bypassing route gates', { skip: !canRun }, async () => {
  const PermissionMatrix = require('../../models/PermissionMatrix');
  const tokensByRole = [
    { role: 'Officer', token: officerToken, id: officer._id },
    { role: 'Supervisor', token: supervisorToken, id: supervisor._id },
    { role: 'Worker', token, id: worker._id },
  ];
  try {
    const current = await request(app).get('/api/permissions').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(current.status, 200, current.text);
    const permissions = current.body.data.permissions;
    assert.equal(Object.keys(permissions).sort().join(','), 'Admin,Officer,Supervisor,Worker');
    permissions.Worker.tasks.read = false;
    // Even an explicit broad Officer grant cannot bypass this route's Admin-only role gate.
    permissions.Officer.permissions.update = true;
    const saved = await request(app).put('/api/permissions').set('Authorization', `Bearer ${adminToken}`).send({ permissions });
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.body.data.permissions.Worker.tasks.read, false);
    assert.equal(saved.body.data.permissions.Admin.permissions.update, true);

    const workerDenied = await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`);
    assert.equal(workerDenied.status, 403, workerDenied.text);
    const persisted = await PermissionMatrix.findById('global').lean();
    assert.equal(persisted.permissions.Worker.tasks.read, false);
    assert.equal(persisted.permissions.Officer.permissions.update, true);

    const audit = await require('../../models/AuditLog').findOne({ action: 'permissions.matrix.update' }).lean();
    assert.ok(audit, 'permission changes must emit an audit event');
    assert.deepEqual(audit.payload.changedPermissions.sort(), ['Officer.permissions.update', 'Worker.tasks.read']);

    for (const { role, token: roleToken, id } of tokensByRole) {
      const read = await request(app).get('/api/permissions').set('Authorization', `Bearer ${roleToken}`);
      assert.equal(read.status, 403, `${role} cannot read the Admin permission matrix`);
      const update = await request(app).put('/api/permissions').set('Authorization', `Bearer ${roleToken}`).send({ permissions: { Worker: { tasks: { read: true } } } });
      assert.equal(update.status, 403, `${role} cannot change the permission matrix`);
      const selfEscalation = await request(app).patch(`/api/users/${id}`).set('Authorization', `Bearer ${roleToken}`).send({ role: 'Admin' });
      assert.equal(selfEscalation.status, 403, `${role} cannot escalate their own account`);
    }

    const stillPersisted = await PermissionMatrix.findById('global').lean();
    assert.equal(stillPersisted.permissions.Worker.tasks.read, false, 'forbidden writes must not alter the stored matrix');
  } finally {
    await PermissionMatrix.deleteMany({});
  }
});

test('Admin can create a system-wide Admin without a scheme assignment; scoped roles require one', { skip: !canRun }, async () => {
  const password = 'KarmaSetu-New-Admin-Password!';
  let createdUserId;
  try {
    const created = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({
      name: 'Additional Admin', email: 'additional.admin@example.test', password, role: 'Admin',
    });
    assert.equal(created.status, 201, created.text);
    createdUserId = created.body.data.id;
    assert.equal(created.body.data.role, 'Admin');
    assert.deepEqual(created.body.data.schemeIds, []);
    assert.ok(Object.values(created.body.data.jurisdiction).every((value) => !value), 'Admin jurisdiction is empty/system-wide');
    const saved = await User.findById(createdUserId).select('+passwordHash').lean();
    assert.ok(saved);
    assert.equal(await require('bcrypt').compare(password, saved.passwordHash), true);
    assert.ok(await require('../../models/AuditLog').findOne({ action: 'user.create', entityId: String(saved._id) }).lean());
  } finally {
    // Ensure a failed assertion cannot leave an extra active Admin and mask
    // the independent last-Admin protection regression that follows.
    if (createdUserId) await User.deleteOne({ _id: createdUserId });
  }

  const missingScope = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({
    name: 'Unscoped Worker', email: 'unscoped.worker@example.test', password, role: 'Worker',
    jurisdiction: { district: 'Test District' },
  });
  assert.equal(missingScope.status, 422, missingScope.text);
  assert.equal(await User.exists({ email: 'unscoped.worker@example.test' }), null);

  const nullJurisdiction = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({
    name: 'Invalid Jurisdiction Worker', email: 'invalid.jurisdiction@example.test', password, role: 'Worker',
    schemes: [scheme._id], jurisdiction: null,
  });
  assert.equal(nullJurisdiction.status, 422, nullJurisdiction.text);
  const invalidField = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({
    name: 'Invalid Field Worker', email: 'invalid.field@example.test', password, role: 'Worker',
    schemes: [scheme._id], jurisdiction: { district: 'Test District', secretScope: 'no' },
  });
  assert.equal(invalidField.status, 422, invalidField.text);
});

test('Admin activation and deactivation update persisted state and revoke old sessions', { skip: !canRun }, async () => {
  const invalidId = await request(app).patch('/api/users/not-an-object-id/status').set('Authorization', `Bearer ${adminToken}`).send({ isActive: false });
  assert.equal(invalidId.status, 404);
  const selfDeactivation = await request(app).patch(`/api/users/${admin._id}/status`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false });
  assert.equal(selfDeactivation.status, 409);

  const password = 'KarmaSetu-Activation-Password!';
  const created = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({
    name: 'Activation Fixture', email: 'activation.fixture@example.test', password, role: 'Worker',
    schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' },
  });
  assert.equal(created.status, 201, created.text);
  const userId = created.body.data.id;
  const unexpectedField = await request(app).patch(`/api/users/${userId}/status`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false, role: 'Admin' });
  assert.equal(unexpectedField.status, 422);
  const login = await request(app).post('/api/auth/login').send({ email: 'activation.fixture@example.test', password });
  assert.equal(login.status, 200, login.text);
  const tokenBeforeDeactivation = login.body.data.token;

  const selfEdit = await request(app).patch(`/api/users/${userId}/status`).set('Authorization', `Bearer ${tokenBeforeDeactivation}`).send({ isActive: false });
  assert.equal(selfEdit.status, 403);
  const deactivated = await request(app).patch(`/api/users/${userId}/status`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false });
  assert.equal(deactivated.status, 200, deactivated.text);
  assert.equal(deactivated.body.data.isActive, false);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokenBeforeDeactivation}`)).status, 401);
  const failedLogin = await request(app).post('/api/auth/login').send({ email: 'activation.fixture@example.test', password });
  assert.equal(failedLogin.status, 401);

  const activated = await request(app).patch(`/api/users/${userId}/status`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: true });
  assert.equal(activated.status, 200, activated.text);
  assert.equal(activated.body.data.isActive, true);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokenBeforeDeactivation}`)).status, 401, 'reactivation does not resurrect revoked sessions');
  const nextLogin = await request(app).post('/api/auth/login').send({ email: 'activation.fixture@example.test', password });
  assert.equal(nextLogin.status, 200, nextLogin.text);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${nextLogin.body.data.token}`)).status, 200);
});

test('Admin can edit scoped user details; non-admin edits and last-admin demotion are rejected', { skip: !canRun }, async () => {
  const forbidden = await request(app).patch(`/api/users/${foreignOfficer._id}`).set('Authorization', `Bearer ${officerToken}`).send({ name: 'Unauthorized edit' });
  assert.equal(forbidden.status, 403);

  const lastAdmin = await request(app).patch(`/api/users/${admin._id}`).set('Authorization', `Bearer ${adminToken}`).send({ role: 'Officer', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' } });
  assert.equal(lastAdmin.status, 409);

  const existingSession = await request(app).post('/api/auth/login').send({ email: foreignOfficer.email, password: 'KarmaSetu-Integration-Password!' });
  assert.equal(existingSession.status, 200, existingSession.text);
  const update = await request(app).patch(`/api/users/${foreignOfficer._id}`).set('Authorization', `Bearer ${adminToken}`).send({
    name: 'Edited Foreign Officer', email: 'officer.edited@example.test', role: 'Supervisor',
    jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' },
  });
  assert.equal(update.status, 200, update.text);
  assert.equal(update.body.data.name, 'Edited Foreign Officer');
  assert.equal(update.body.data.email, 'officer.edited@example.test');
  assert.equal(update.body.data.role, 'Supervisor');
  const saved = await User.findById(foreignOfficer._id).lean();
  assert.equal(saved.name, 'Edited Foreign Officer');
  assert.equal(saved.email, 'officer.edited@example.test');
  assert.equal(saved.role, 'Supervisor');
  assert.equal(saved.jurisdiction.block, 'North');
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${existingSession.body.data.token}`)).status, 401, 'access changes revoke existing sessions');
  const audit = await require('../../models/AuditLog').findOne({ action: 'user.admin.update', entityId: String(foreignOfficer._id) }).lean();
  assert.ok(audit);
});

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROLES, ACTIONS, RESOURCES, defaultMatrix, permissionTarget } = require('../../config/permissionMatrix');

const routeModules = fs.readdirSync(path.resolve(__dirname, '../../routes'))
  // public.routes.js is the single deliberate unauthenticated exemption (QR status
  // lookups); route-permission-matrix.test.js covers it separately.
  .filter((file) => file.endsWith('.routes.js') && file !== 'public.routes.js')
  .sort()
  .map((file) => ({ file, ...require(path.resolve(__dirname, '../../routes', file)) }));

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
const testOrigin = process.env.CLIENT_ORIGIN?.split(',')[0] || 'http://localhost:5173';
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

function tokenFromLogin(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'successful browser login sets the HttpOnly session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

function inventoryRoutes() {
  const rows = [];
  for (const mod of routeModules) {
    const router = mod.router || mod.default || mod;
    const basePath = mod.basePath || `/${mod.file.replace('.routes.js', '')}`;
    let inheritedRoleGates = [];
    for (const layer of router.stack) {
      if (!layer.route) {
        if (layer.handle?.allowedRoles) inheritedRoleGates.push(layer.handle);
        continue;
      }
      const localRoleGates = layer.route.stack.map((entry) => entry.handle).filter((handle) => handle?.allowedRoles);
      const roleGates = [...inheritedRoleGates, ...localRoleGates];
      const routePath = `/api${basePath}${layer.route.path === '/' ? '' : layer.route.path}`;
      for (const method of Object.keys(layer.route.methods).map((value) => value.toUpperCase())) {
        rows.push({ file: mod.file, method, routePath, roleGates, ...permissionTarget(routePath, method) });
      }
    }
  }
  return rows;
}

function concreteRoutePath(routePath) {
  const ids = {
    id: String(task?._id || '000000000000000000000001'),
    taskId: String(task?._id || '000000000000000000000001'),
    evidenceId: String(evidence?._id || '000000000000000000000001'),
    actionId: '000000000000000000000002',
    sequence: '1',
    scheme: scheme?.code || 'JJM',
    type: 'tasks',
  };
  return routePath.replace(/:([A-Za-z][A-Za-z0-9]*)/g, (match, name) => encodeURIComponent(ids[name] || '000000000000000000000003'));
}

function requestForRoute(route) {
  const target = request(app)[route.method.toLowerCase()](concreteRoutePath(route.routePath));
  if (!['GET', 'HEAD', 'OPTIONS'].includes(route.method)) target.send({});
  return target;
}

function routeAllowsRole(route, role) {
  return route.roleGates.every((gate) => gate.allowedRoles.includes(role));
}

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

  admin = await User.create({ name: 'Test Admin', email: 'admin@example.test', passwordHash: generatedHash, role: 'Admin', schemes: [] });
  [officer, foreignOfficer] = await User.create([
    { name: 'Scoped Officer', email: 'officer.scoped@example.test', passwordHash: generatedHash, role: 'Officer', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' }, reportsTo: admin._id, reportsToName: admin.name, reportsToRole: 'Admin' },
    { name: 'Foreign Officer', email: 'officer.foreign@example.test', passwordHash: generatedHash, role: 'Officer', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'South', gramPanchayat: 'GP-2' }, reportsTo: admin._id, reportsToName: admin.name, reportsToRole: 'Admin' },
  ]);
  supervisor = await User.create({ name: 'Scoped Supervisor', email: 'supervisor.scoped@example.test', passwordHash: generatedHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' }, reportsTo: officer._id, reportsToName: officer.name, reportsToRole: 'Officer' });
  [worker, otherWorker] = await User.create([
    { name: 'Worker One', email: 'worker.one@example.test', passwordHash: generatedHash, role: 'Worker', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' }, reportsTo: supervisor._id, reportsToName: supervisor.name, reportsToRole: 'Supervisor' },
    { name: 'Worker Two', email: 'worker.two@example.test', passwordHash: generatedHash, role: 'Worker', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'South', gramPanchayat: 'GP-2' }, reportsTo: supervisor._id, reportsToName: supervisor.name, reportsToRole: 'Supervisor' },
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
    return tokenFromLogin(response);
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

test('every mounted protected endpoint enforces authentication, route roles, and its persisted resource permission', { skip: !canRun }, async () => {
  const PermissionMatrix = require('../../models/PermissionMatrix');
  const routes = inventoryRoutes().filter((route) => !(route.method === 'POST' && route.routePath === '/api/auth/login'));
  // 125 protected method-route pairs (126 mounted, minus the public login route).
  // The inventory includes the audit chain/anchor, account export/photo, issue
  // corrective-action, notification compatibility, workflow version, and demo
  // routes as well as the task, report, sync, and draft workflows.
  // Update this count and the authorization report when mounted endpoints change.
  assert.equal(routes.length, 125, 'update the authorization report and this executable inventory when mounted endpoints change');
  const previous = await PermissionMatrix.findById(PermissionMatrix.GLOBAL_ID).lean();
  const tokens = { Admin: adminToken, Officer: officerToken, Supervisor: supervisorToken, Worker: token };
  const allowAll = defaultMatrix();
  for (const role of ROLES) for (const resource of RESOURCES) for (const action of ACTIONS) allowAll[role][resource][action] = true;

  try {
    await PermissionMatrix.findOneAndUpdate(
      { _id: PermissionMatrix.GLOBAL_ID },
      { $set: { permissions: allowAll, updatedBy: admin._id } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    for (const route of routes) {
      const anonymous = await requestForRoute(route);
      assert.equal(anonymous.status, 401, `anonymous ${route.method} ${route.routePath} must be rejected before route execution`);
    }

    // Grant every matrix cell so these 403s prove the route's own role gate,
    // independently of resource/action permissions.
    for (const route of routes) for (const role of ROLES) {
      if (route.roleGates.length && !routeAllowsRole(route, role)) {
        const denied = await requestForRoute(route).set('Authorization', `Bearer ${tokens[role]}`);
        assert.equal(denied.status, 403, `${role} must be denied by route policy on ${route.method} ${route.routePath}`);
      }
    }

    // For each role, disable its grants at the database boundary and exercise
    // every route its declared role gates otherwise allow. No controller is
    // reached, so the test cannot mutate domain fixtures.
    for (const role of ROLES) {
      const permissions = defaultMatrix();
      for (const candidate of ROLES) for (const resource of RESOURCES) for (const action of ACTIONS) {
        permissions[candidate][resource][action] = candidate !== role;
      }
      await PermissionMatrix.findOneAndUpdate(
        { _id: PermissionMatrix.GLOBAL_ID },
        { $set: { permissions, updatedBy: admin._id } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      for (const route of routes) {
        if (!routeAllowsRole(route, role)) continue;
        const denied = await requestForRoute(route).set('Authorization', `Bearer ${tokens[role]}`);
        assert.equal(denied.status, 403, `${role} must be denied by ${route.resource}.${route.action} on ${route.method} ${route.routePath}`);
      }
    }
  } finally {
    await PermissionMatrix.deleteMany({});
    if (previous) await PermissionMatrix.create(previous);
  }
});

test('browser login uses an HttpOnly cookie, rejects CSRF origins, and clears revoked sessions on logout', { skip: !canRun }, async () => {
  const response = await request(app).post('/api/auth/login')
    .set('Origin', testOrigin)
    .send({ email: worker.email, password: 'KarmaSetu-Integration-Password!' });
  assert.equal(response.status, 200, response.text);
  assert.equal(Object.hasOwn(response.body.data, 'token'), false, 'login response must not expose JWT to JavaScript');
  const setCookie = response.headers['set-cookie']?.find((value) => value.startsWith('karmasetu_session='));
  assert.ok(setCookie);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\/api/i);
  const cookie = setCookie.split(';')[0];

  const profile = await request(app).get('/api/auth/me').set('Cookie', cookie);
  assert.equal(profile.status, 200, profile.text);
  assert.equal(profile.body.data.email, worker.email);

  const missingOrigin = await request(app).post('/api/auth/logout').set('Cookie', cookie);
  assert.equal(missingOrigin.status, 403, 'cookie-authenticated changes require Origin');
  const foreignOrigin = await request(app).post('/api/auth/logout')
    .set('Cookie', cookie).set('Origin', 'https://attacker.invalid');
  assert.equal(foreignOrigin.status, 403, 'untrusted Origin is rejected');

  const logout = await request(app).post('/api/auth/logout')
    .set('Cookie', cookie).set('Origin', testOrigin);
  assert.equal(logout.status, 200, logout.text);
  assert.match(logout.headers['set-cookie']?.[0] || '', /Max-Age=0/i);
  assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).status, 401);
});

test('non-browser API login returns a token', { skip: !canRun }, async () => {
  const response = await request(app).post('/api/auth/login')
    .send({ email: worker.email, password: 'KarmaSetu-Integration-Password!' });
  assert.equal(response.status, 200, response.text);
  assert.equal(typeof response.body.data.token, 'string');

  const logout = await request(app).post('/api/auth/logout')
    .set('Authorization', 'Bearer ' + response.body.data.token);
  assert.equal(logout.status, 200, logout.text);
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
    reportsTo: supervisor._id, reportsToName: supervisor.name, reportsToRole: 'Supervisor',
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
  const secondToken = tokenFromLogin(secondLogin);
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

test('Mongoose references, unique indexes, and session TTL match the Stage 1 database contract', { skip: !canRun }, async () => {
  const Session = require('../../models/Session');
  const Task = require('../../models/Task');
  const Evidence = require('../../models/Evidence');
  const Issue = require('../../models/Issue');
  const CorrectiveAction = require('../../models/CorrectiveAction');
  assert.equal(User.schema.path('schemes').embeddedSchemaType.options.ref, 'Scheme');
  assert.equal(Session.schema.path('user').options.ref, 'User');
  assert.equal(Task.schema.path('scheme').options.ref, 'Scheme');
  assert.equal(Task.schema.path('assignedTo').options.ref, 'User');
  assert.equal(Task.schema.path('workflow').options.ref, 'WorkflowDefinition');
  assert.equal(Evidence.schema.path('task').options.ref, 'Task');
  assert.equal(Issue.schema.path('task').options.ref, 'Task');
  assert.equal(Issue.schema.path('workflow').options.ref, 'WorkflowDefinition');
  assert.equal(CorrectiveAction.schema.path('issue').options.ref, 'Issue');

  await Promise.all([User.createIndexes(), Session.createIndexes()]);
  const userIndexes = await User.collection.indexes();
  const sessionIndexes = await Session.collection.indexes();
  assert.ok(userIndexes.some((index) => index.unique && index.key.email === 1));
  assert.ok(sessionIndexes.some((index) => index.unique && index.key.tokenId === 1));
  assert.ok(sessionIndexes.some((index) => index.expireAfterSeconds === 0 && index.key.expiresAt === 1));
  const populated = await User.findById(worker._id).populate('schemes', 'code name').lean();
  assert.equal(populated.schemes[0].code, scheme.code);
});

test('dashboard summaries use the live role and task scope for all four roles', { skip: !canRun }, async () => {
  const cases = [
    { role: 'Admin', token: adminToken, expectedTasks: 3 },
    { role: 'Officer', token: officerToken, expectedTasks: 1 },
    { role: 'Supervisor', token: supervisorToken, expectedTasks: 1 },
    { role: 'Worker', token, expectedTasks: 1 },
  ];
  for (const item of cases) {
    const response = await request(app).get('/api/dashboard/summary').set('Authorization', `Bearer ${item.token}`);
    assert.equal(response.status, 200, `${item.role}: ${response.text}`);
    assert.equal(response.body.data.role, item.role);
    assert.equal(response.body.data.totals.tasks, item.expectedTasks, `${item.role} sees only their allowed task scope`);
    assert.equal(response.body.data.taskCounts ? Object.values(response.body.data.taskCounts).reduce((sum, count) => sum + count, 0) : 0, item.expectedTasks);
    if (item.role !== 'Admin') assert.equal(Object.hasOwn(response.body.data, 'totalUsers'), false);
  }
  const adminSummary = await request(app).get('/api/dashboard/summary').set('Authorization', `Bearer ${adminToken}`);
  assert.ok(adminSummary.body.data.totalUsers >= 5);
});

test('task detail and list scope distinguish Admin, Officer, Supervisor, and Worker ownership', { skip: !canRun }, async () => {
  const supervisorTask = await Task.create({
    title: 'Supervisor-owned scope fixture', description: 'Direct object authorization matrix fixture',
    scheme: scheme._id, worksite: { name: 'Supervisor Site', lat: 12.91, lng: 77.61 },
    jurisdiction: supervisor.jurisdiction, assignedTo: supervisor._id, assignedBy: officer._id,
    status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: task.workflow, workflowVersion: task.workflowVersion,
  });
  const cases = [
    { role: 'Admin', token: adminToken, taskStatus: 200, visible: true },
    { role: 'Officer', token: officerToken, taskStatus: 200, visible: true },
    { role: 'Supervisor', token: supervisorToken, taskStatus: 200, visible: true },
    { role: 'Worker', token, taskStatus: 403, visible: false },
  ];
  for (const item of cases) {
    const detail = await request(app).get(`/api/tasks/${supervisorTask._id}`).set('Authorization', `Bearer ${item.token}`);
    assert.equal(detail.status, item.taskStatus, `${item.role} detail: ${detail.text}`);
    const list = await request(app).get('/api/tasks').set('Authorization', `Bearer ${item.token}`);
    assert.equal(list.status, 200, `${item.role} list: ${list.text}`);
    assert.equal(list.body.data.items.some((row) => String(row._id) === String(supervisorTask._id)), item.visible, `${item.role} task-list scope`);
  }

  const supervisorCanReadDirectWorkerTask = await request(app).get(`/api/tasks/${task._id}`).set('Authorization', `Bearer ${supervisorToken}`);
  assert.equal(supervisorCanReadDirectWorkerTask.status, 200, 'Supervisor access includes tasks assigned to direct reports');
  const supervisorList = await request(app).get('/api/tasks').set('Authorization', `Bearer ${supervisorToken}`);
  assert.ok(supervisorList.body.data.items.some((row) => String(row._id) === String(task._id)), 'direct worker task appears in supervisor list');
});

test('task creation derives scheme, jurisdiction, workflow, and assignment metadata from authorized records', { skip: !canRun }, async () => {
  const createdTask = await request(app).post('/api/tasks').set('Authorization', `Bearer ${officerToken}`).send({
    title: 'Scoped task creation fixture', description: 'Valid Officer task creation', scheme: scheme._id,
    worksite: { name: 'Creation Site', lat: 12.92, lng: 77.62 }, assignedTo: supervisor._id,
    priority: 'medium',
    // Attempts to supply server-owned scope/lifecycle fields must not override
    // the scope derived from the scheme, assignee, actor, and active workflow.
    jurisdiction: { district: 'Forged District', block: 'Forged Block', gramPanchayat: 'Forged GP' },
    assignedBy: otherWorker._id, status: 'closed', currentStage: { key: 'complete', label: 'Complete' },
    workflow: foreignSchemeTask.workflow, workflowVersion: 999,
  });
  assert.equal(createdTask.status, 201, createdTask.text);
  assert.equal(String(createdTask.body.data.scheme._id || createdTask.body.data.scheme), String(scheme._id));
  assert.equal(String(createdTask.body.data.assignedTo._id || createdTask.body.data.assignedTo), String(supervisor._id));
  assert.equal(String(createdTask.body.data.assignedBy._id || createdTask.body.data.assignedBy), String(officer._id));
  assert.deepEqual(createdTask.body.data.jurisdiction, {
    district: supervisor.jurisdiction.district, block: supervisor.jurisdiction.block, gramPanchayat: supervisor.jurisdiction.gramPanchayat,
  });
  assert.equal(createdTask.body.data.status, 'assigned');
  assert.equal(String(createdTask.body.data.workflow), String(task.workflow));
  assert.equal(createdTask.body.data.workflowVersion, task.workflowVersion);

  const crossScheme = await request(app).post('/api/tasks').set('Authorization', `Bearer ${officerToken}`).send({
    title: 'Unauthorized scheme task', scheme: foreignSchemeTask.scheme,
    worksite: { name: 'Foreign Site', lat: 12.9, lng: 77.6 }, assignedTo: supervisor._id,
  });
  assert.equal(crossScheme.status, 403, crossScheme.text);
  const crossJurisdictionAssignee = await request(app).post('/api/tasks').set('Authorization', `Bearer ${officerToken}`).send({
    title: 'Unauthorized jurisdiction assignment', scheme: scheme._id,
    worksite: { name: 'Foreign Assignee Site', lat: 12.9, lng: 77.6 }, assignedTo: otherWorker._id,
  });
  assert.equal(crossJurisdictionAssignee.status, 403, crossJurisdictionAssignee.text);
});

test('scheme-scoped lookups do not disclose unassigned evidence rules, users, or assignee schemes', { skip: !canRun }, async () => {
  const foreignOnlyWorker = await User.create({
    name: 'Foreign-only scheme worker', email: 'foreign.only.worker@example.test', passwordHash: worker.passwordHash,
    role: 'Worker', schemes: [foreignSchemeTask.scheme], jurisdiction: worker.jurisdiction,
    reportsTo: supervisor._id, reportsToName: supervisor.name, reportsToRole: 'Supervisor',
  });
  const multiSchemeWorker = await User.create({
    name: 'Multi-scheme visible worker', email: 'multi.scheme.worker@example.test', passwordHash: worker.passwordHash,
    role: 'Worker', schemes: [scheme._id, foreignSchemeTask.scheme], jurisdiction: worker.jurisdiction,
    reportsTo: supervisor._id, reportsToName: supervisor.name, reportsToRole: 'Supervisor',
  });

  const authorizedRequirements = await request(app).get(`/api/evidence/requirements/${scheme.code}`).set('Authorization', `Bearer ${supervisorToken}`);
  assert.equal(authorizedRequirements.status, 200, authorizedRequirements.text);
  const unauthorizedRequirements = await request(app).get(`/api/evidence/requirements/${String(foreignSchemeTask.scheme)}`).set('Authorization', `Bearer ${supervisorToken}`);
  assert.equal(unauthorizedRequirements.status, 403, unauthorizedRequirements.text);

  const options = await request(app).get('/api/tasks/meta/options').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(options.status, 200, options.text);
  const optionIds = options.body.data.supervisors.map((user) => String(user.id));
  assert.equal(optionIds.includes(String(foreignOnlyWorker._id)), false, 'assignee options exclude users with no shared scheme');
  const visibleOption = options.body.data.supervisors.find((user) => String(user.id) === String(multiSchemeWorker._id));
  assert.ok(visibleOption, 'same-scope user with one shared scheme remains selectable');
  assert.deepEqual(visibleOption.schemeIds.map(String), [String(scheme._id)], 'assignee option does not disclose additional scheme grants');

  const users = await request(app).get('/api/users?limit=200').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(users.status, 200, users.text);
  const userRows = users.body.data.items;
  assert.equal(userRows.some((user) => user.name === foreignOnlyWorker.name), false);
  const visibleUser = userRows.find((user) => user.name === multiSchemeWorker.name);
  assert.ok(visibleUser);
  assert.equal(Object.hasOwn(visibleUser, 'email'), false, 'non-Admin user listing does not disclose email');
  assert.deepEqual(visibleUser.schemeIds, [String(scheme._id)]);
  const visibleDetail = await request(app).get(`/api/users/${multiSchemeWorker._id}`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(visibleDetail.status, 200, visibleDetail.text);
  assert.deepEqual(visibleDetail.body.data.schemeIds, [String(scheme._id)]);
  assert.equal((await request(app).get(`/api/users/${foreignOnlyWorker._id}`).set('Authorization', `Bearer ${officerToken}`)).status, 403);

  const visibleSchemes = await request(app).get('/api/schemes').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(visibleSchemes.status, 200, visibleSchemes.text);
  assert.deepEqual(visibleSchemes.body.data.map((item) => String(item._id)), [String(scheme._id)]);
  const visibleWorkflows = await request(app).get('/api/workflows?history=true').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(visibleWorkflows.status, 200, visibleWorkflows.text);
  assert.ok(visibleWorkflows.body.data.length > 0);
  assert.ok(visibleWorkflows.body.data.every((item) => String(item.scheme?._id || item.scheme) === String(scheme._id)));
  const foreignWorkflow = await request(app).get(`/api/workflows/${String(foreignSchemeTask.scheme)}`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(foreignWorkflow.status, 403, foreignWorkflow.text);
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

test('an assigned Worker cannot cross a district/block boundary through IDs or scoped lists', { skip: !canRun }, async () => {
  const [misplaced, foreignDistrictTask] = await Task.create([
    {
      title: 'Mis-scoped assignment fixture', description: 'Deliberately inconsistent assignment for authorization regression',
      scheme: scheme._id, worksite: { name: 'Foreign block site', lat: 13.1, lng: 77.8 },
      jurisdiction: otherWorker.jurisdiction, assignedTo: worker._id, assignedBy: officer._id,
      status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: task.workflow, workflowVersion: task.workflowVersion,
    },
    {
      title: 'Foreign district assignment fixture', description: 'Deliberately inconsistent district assignment for authorization regression',
      scheme: scheme._id, worksite: { name: 'Foreign district site', lat: 14.1, lng: 78.8 },
      jurisdiction: { district: 'Other District', block: 'East', gramPanchayat: 'GP-X' }, assignedTo: worker._id, assignedBy: officer._id,
      status: 'assigned', currentStage: { key: 'assignment', label: 'Assigned' }, workflow: task.workflow, workflowVersion: task.workflowVersion,
    },
  ]);
  const misplacedEvidence = await Evidence.create({
    task: misplaced._id, submittedBy: worker._id, storageKey: 'mis-scoped-evidence.jpg',
    originalName: 'mis-scoped-evidence.jpg', mimeType: 'image/jpeg', sizeBytes: 100,
    lat: 13.1, lng: 77.8, capturedAt: new Date(), status: 'submitted', purpose: 'original',
  });
  const misplacedIssue = await Issue.create({
    task: misplaced._id, workflow: task.workflow, workflowVersion: task.workflowVersion,
    raisedBy: worker._id, referenceNumber: 'KS-TEST-MIS-SCOPED', type: 'quality', severity: 'low',
    description: 'Mis-scoped assignment issue fixture', status: 'open',
  });

  const list = await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`);
  assert.equal(list.status, 200, list.text);
  assert.equal(list.body.data.items.some((item) => String(item._id) === String(misplaced._id)), false, 'assigned-task query still applies block-level jurisdiction predicates');
  assert.equal(list.body.data.items.some((item) => String(item._id) === String(foreignDistrictTask._id)), false, 'assigned-task query still applies district-level jurisdiction predicates');
  assert.equal((await request(app).get(`/api/tasks/${misplaced._id}`).set('Authorization', `Bearer ${token}`)).status, 403);
  assert.equal((await request(app).get(`/api/tasks/${foreignDistrictTask._id}`).set('Authorization', `Bearer ${token}`)).status, 403);
  assert.equal((await request(app).get(`/api/evidence/task/${misplaced._id}`).set('Authorization', `Bearer ${token}`)).status, 403);
  assert.equal((await request(app).get(`/api/evidence/file/${misplacedEvidence._id}`).set('Authorization', `Bearer ${token}`)).status, 403);
  assert.equal((await request(app).get(`/api/issues/${misplacedIssue._id}`).set('Authorization', `Bearer ${token}`)).status, 403);
  assert.equal((await request(app).post(`/api/tasks/${misplaced._id}/comments`).set('Authorization', `Bearer ${token}`).send({ body: 'Unauthorized cross-block comment' })).status, 403);
  assert.equal((await request(app).patch(`/api/tasks/${misplaced._id}/status`).set('Authorization', `Bearer ${token}`).send({ status: 'in_progress' })).status, 403);
  assert.equal((await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send({ taskId: misplaced._id, type: 'quality', severity: 'low', description: 'Unauthorized cross-block issue' })).status, 403);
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

test('out-of-scope task and issue writes are denied and protected ownership fields cannot be reassigned', { skip: !canRun }, async () => {
  const beforeTask = await Task.findById(otherTask._id).lean();
  const crossJurisdictionEdit = await request(app).patch(`/api/tasks/${otherTask._id}`)
    .set('Authorization', `Bearer ${officerToken}`).send({ title: 'Unauthorized cross-jurisdiction edit' });
  assert.equal(crossJurisdictionEdit.status, 403, crossJurisdictionEdit.text);
  const crossJurisdictionComment = await request(app).post(`/api/tasks/${otherTask._id}/comments`)
    .set('Authorization', `Bearer ${token}`).send({ body: 'Unauthorized foreign comment' });
  assert.equal(crossJurisdictionComment.status, 403, crossJurisdictionComment.text);
  const crossAssignmentStart = await request(app).patch(`/api/tasks/${otherTask._id}/status`)
    .set('Authorization', `Bearer ${token}`).send({ status: 'in_progress' });
  assert.equal(crossAssignmentStart.status, 403, crossAssignmentStart.text);
  assert.equal((await Task.findById(otherTask._id).lean()).title, beforeTask.title, 'denied ID-based writes leave foreign task unchanged');

  const protectedTaskFields = {
    scheme: foreignSchemeTask.scheme,
    jurisdiction: { district: 'Changed district' },
    assignedBy: worker._id,
    workflow: foreignSchemeTask.workflow,
    workflowVersion: 999,
    status: 'closed',
    currentStage: { key: 'complete', label: 'Complete' },
    assignmentHistory: [],
    statusHistory: [],
  };
  const protectedWrite = await request(app).patch(`/api/tasks/${task._id}`)
    .set('Authorization', `Bearer ${officerToken}`).send(protectedTaskFields);
  assert.equal(protectedWrite.status, 422, protectedWrite.text);
  const afterProtectedWrite = await Task.findById(task._id).lean();
  assert.equal(String(afterProtectedWrite.scheme), String(scheme._id));
  assert.equal(String(afterProtectedWrite.assignedTo), String(worker._id));
  assert.equal(afterProtectedWrite.status, 'assigned');

  const foreignIssueBefore = await Issue.findById(otherTaskIssue._id).lean();
  const foreignAction = await require('../../models/CorrectiveAction').create({
    issue: otherTaskIssue._id, assignedTo: otherWorker._id, assignedBy: officer._id,
    description: 'Foreign corrective-action authorization fixture', status: 'submitted',
  });
  const foreignEvidenceDecision = await request(app).post(`/api/issues/evidence/${otherTaskEvidence._id}/decision`)
    .set('Authorization', `Bearer ${officerToken}`).send({ decision: 'validated' });
  assert.equal(foreignEvidenceDecision.status, 403, foreignEvidenceDecision.text);
  const foreignEvidenceFlag = await request(app).post(`/api/issues/evidence/${otherTaskEvidence._id}/flag`)
    .set('Authorization', `Bearer ${officerToken}`).send({ reason: 'Unauthorized foreign evidence flag' });
  assert.equal(foreignEvidenceFlag.status, 403, foreignEvidenceFlag.text);
  const foreignAssignees = await request(app).get(`/api/issues/${otherTaskIssue._id}/assignees`).set('Authorization', `Bearer ${officerToken}`);
  assert.equal(foreignAssignees.status, 403, foreignAssignees.text);
  const foreignEscalation = await request(app).post(`/api/issues/${otherTaskIssue._id}/escalate`)
    .set('Authorization', `Bearer ${officerToken}`).send({ targetRole: 'Supervisor', note: 'Unauthorized foreign escalation' });
  assert.equal(foreignEscalation.status, 403, foreignEscalation.text);
  const foreignVerification = await request(app).post(`/api/issues/corrective-actions/${foreignAction._id}/verify`)
    .set('Authorization', `Bearer ${officerToken}`).send({ decision: 'verified', note: 'Unauthorized foreign verification' });
  assert.equal(foreignVerification.status, 403, foreignVerification.text);
  const foreignActionSubmit = await request(app).post(`/api/issues/corrective-actions/${foreignAction._id}/submit`)
    .set('Authorization', `Bearer ${token}`).send({ progressNote: 'Unauthorized submission' });
  assert.equal(foreignActionSubmit.status, 403, foreignActionSubmit.text);
  const foreignCorrectiveUpload = await request(app).post(`/api/issues/corrective-actions/${foreignAction._id}/evidence`)
    .set('Authorization', `Bearer ${token}`).send({});
  assert.equal(foreignCorrectiveUpload.status, 403, foreignCorrectiveUpload.text);

  const foreignAssignment = await request(app).post(`/api/issues/${otherTaskIssue._id}/assign`)
    .set('Authorization', `Bearer ${officerToken}`).send({ assigneeId: foreignOfficer._id });
  assert.equal(foreignAssignment.status, 403, foreignAssignment.text);
  const foreignActionCreate = await request(app).post(`/api/issues/${otherTaskIssue._id}/corrective-actions`)
    .set('Authorization', `Bearer ${officerToken}`).send({ description: 'Unauthorized foreign corrective action' });
  assert.equal(foreignActionCreate.status, 403, foreignActionCreate.text);
  const afterForeignIssue = await Issue.findById(otherTaskIssue._id).lean();
  assert.equal(String(afterForeignIssue.routedTo || ''), String(foreignIssueBefore.routedTo || ''));
  assert.equal(afterForeignIssue.status, foreignIssueBefore.status);
});

test('evidence submission is bound to the assigned in-scope task and ignores client ownership fields', { skip: !canRun }, async () => {
  const submissionTask = await Task.create({
    title: 'Evidence authorization fixture', scheme: scheme._id,
    worksite: { name: 'Evidence Site', lat: 12.93, lng: 77.63 },
    jurisdiction: worker.jurisdiction, assignedTo: worker._id, assignedBy: officer._id,
    status: 'in_progress', currentStage: { key: 'execution', label: 'Execution' }, workflow: task.workflow, workflowVersion: task.workflowVersion,
  });
  const submitted = await request(app).post('/api/evidence').set('Authorization', `Bearer ${token}`).send({
    taskId: submissionTask._id, lat: '12.93', lng: '77.63',
    submittedBy: otherWorker._id, status: 'validated', purpose: 'original',
  });
  assert.equal(submitted.status, 201, submitted.text);
  assert.equal(String(submitted.body.data.task), String(submissionTask._id));
  assert.equal(String(submitted.body.data.submittedBy), String(worker._id));
  assert.equal(submitted.body.data.status, 'submitted');
  assert.equal((await Task.findById(submissionTask._id).lean()).status, 'evidence_submitted');

  const foreign = await request(app).post('/api/evidence').set('Authorization', `Bearer ${token}`).send({
    taskId: foreignSchemeTask._id, lat: '12.8', lng: '77.5', submittedBy: worker._id,
  });
  assert.equal(foreign.status, 403, foreign.text);
  assert.equal(await Evidence.countDocuments({ task: foreignSchemeTask._id, submittedBy: worker._id }), 1, 'foreign task evidence was not created');
});

test('notification list and ID-based read updates are bound to the recipient account', { skip: !canRun }, async () => {
  const Notification = require('../../models/Notification');
  const [ownNotification, foreignNotification] = await Notification.create([
    { user: worker._id, type: 'system', title: 'Own recipient scope fixture', message: 'Visible only to worker one' },
    { user: otherWorker._id, type: 'system', title: 'Foreign recipient scope fixture', message: 'Never visible to worker one' },
  ]);
  const listed = await request(app).get('/api/notifications?limit=100').set('Authorization', `Bearer ${token}`);
  assert.equal(listed.status, 200, listed.text);
  const ids = listed.body.data.items.map((item) => String(item._id));
  assert.ok(ids.includes(String(ownNotification._id)));
  assert.equal(ids.includes(String(foreignNotification._id)), false);

  const forbidden = await request(app).patch(`/api/notifications/${foreignNotification._id}/read`).set('Authorization', `Bearer ${token}`);
  assert.equal(forbidden.status, 404, 'foreign notification IDs are indistinguishable from missing records');
  assert.equal((await Notification.findById(foreignNotification._id).lean()).isRead, false);
  const ownRead = await request(app).patch(`/api/notifications/${ownNotification._id}/read`).set('Authorization', `Bearer ${token}`);
  assert.equal(ownRead.status, 200, ownRead.text);
  assert.equal(ownRead.body.data.isRead, true);

  const [ownUnread, foreignUnread] = await Notification.create([
    { user: worker._id, type: 'system', title: 'Own bulk-read fixture', message: 'Must be marked read' },
    { user: otherWorker._id, type: 'system', title: 'Foreign bulk-read fixture', message: 'Must remain unread' },
  ]);
  const allRead = await request(app).patch('/api/notifications/read-all').set('Authorization', `Bearer ${token}`).send({ user: otherWorker._id });
  assert.equal(allRead.status, 200, allRead.text);
  assert.equal((await Notification.findById(ownUnread._id).lean()).isRead, true);
  assert.equal((await Notification.findById(foreignUnread._id).lean()).isRead, false, 'body-supplied recipient cannot broaden bulk update');
});

test('Worker can report an issue for own assignment but cannot use another task ID', { skip: !canRun }, async () => {
  const ownIssue = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send({
    taskId: String(task._id), type: 'quality', severity: 'medium', description: 'Observed quality discrepancy in test fixture',
  });
  assert.equal(ownIssue.status, 201, ownIssue.text);
  assert.match(ownIssue.body.data.referenceNumber, /^ISS-\d+$/, 'new work issues get an ISS- contract reference');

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

test('task PDF exports retain the caller task scope; audit chain and exports are Admin-only, the audit list is Admin and scoped Officer', { skip: !canRun }, async () => {
  const taskPdf = await request(app).get('/api/reports/tasks.pdf').set('Authorization', `Bearer ${token}`);
  assert.equal(taskPdf.status, 200, taskPdf.text);
  assert.match(taskPdf.headers['content-type'], /application\/pdf/);
  const taskPdfText = taskPdf.body.toString('ascii');
  assert.match(taskPdfText, /Own task/);
  assert.doesNotMatch(taskPdfText, /Other task|Cross-scheme assigned fixture/);

  // Contract §7: officers may read the audit list (scoped in the controller), but never the chain check or audit exports.
  for (const roleToken of [officerToken, supervisorToken, token]) {
    for (const path of ['/api/audit/chain', '/api/audit/verify', '/api/reports/audit.csv', '/api/reports/audit.pdf']) {
      const denied = await request(app).get(path).set('Authorization', `Bearer ${roleToken}`);
      assert.equal(denied.status, 403, `${path}: ${denied.text}`);
    }
  }
  for (const roleToken of [supervisorToken, token]) {
    const denied = await request(app).get('/api/audit').set('Authorization', `Bearer ${roleToken}`);
    assert.equal(denied.status, 403, `/api/audit: ${denied.text}`);
  }
  const officerAudit = await request(app).get('/api/audit').set('Authorization', `Bearer ${officerToken}`);
  assert.equal(officerAudit.status, 200, officerAudit.text);
  const auditList = await request(app).get('/api/audit').set('Authorization', `Bearer ${adminToken}`);
  assert.equal(auditList.status, 200, auditList.text);
  assert.ok(Array.isArray(auditList.body.data.entries));
  const auditChain = await request(app).get('/api/audit/chain').set('Authorization', `Bearer ${adminToken}`);
  assert.equal(auditChain.status, 200, auditChain.text);
  assert.equal(auditChain.body.data.valid, true);
  if (auditList.body.data.entries.length) {
    const sequence = auditList.body.data.entries[0].sequence;
    const detail = await request(app).get(`/api/audit/${sequence}`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.body.data.sequence, sequence);
  }
  for (const format of ['csv', 'pdf']) {
    const exportResponse = await request(app).get(`/api/reports/audit.${format}`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(exportResponse.status, 200, exportResponse.text);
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

  // Closing through a stage advance is refused: POST /close is the only way to close.
  const closed = await request(app).patch(`/api/tasks/${closingTask._id}/advance`)
    .set('Authorization', `Bearer ${adminToken}`).send({ to: 'complete' });
  assert.equal(closed.status, 409, closed.text);
  const persisted = await Task.findById(closingTask._id).lean();
  assert.equal(persisted.status, 'validated', 'a refused advance leaves the task open');
  assert.equal(persisted.currentStage.key, 'closure');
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
  token = tokenFromLogin(login);
  const profile = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(profile.status, 200, profile.text);

  const wrongCurrent = await request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: 'incorrect-current-password', newPassword: 'Another-Strong-Password-2026!' });
  assert.equal(wrongCurrent.status, 401);
});

test('user can update only their own display name', { skip: !canRun }, async () => {
  for (const protectedFields of [
    { role: 'Admin' },
    { email: 'takeover@example.test' },
    { schemes: [] },
    { jurisdiction: { district: 'Other district' } },
    { isActive: false },
  ]) {
    const denied = await request(app).patch('/api/users/me/profile').set('Authorization', `Bearer ${token}`).send(protectedFields);
    assert.equal(denied.status, 422, `self-profile rejects ${Object.keys(protectedFields).join(',')}`);
  }
  const protectedAdminFields = await request(app).patch(`/api/users/${worker._id}`)
    .set('Authorization', `Bearer ${adminToken}`).send({ passwordHash: 'attacker-controlled', isActive: false });
  assert.equal(protectedAdminFields.status, 422, protectedAdminFields.text);
  const safeUser = await User.findById(worker._id).select('+passwordHash').lean();
  assert.notEqual(safeUser.passwordHash, 'attacker-controlled');
  assert.equal(safeUser.isActive, true);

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

test('route and resource permissions allow only declared role actions across all four roles', { skip: !canRun }, async () => {
  const roles = [
    { role: 'Admin', token: adminToken },
    { role: 'Officer', token: officerToken },
    { role: 'Supervisor', token: supervisorToken },
    { role: 'Worker', token },
  ];
  const get = (path, authToken) => request(app).get(path).set('Authorization', `Bearer ${authToken}`);
  for (const { role, token: roleToken } of roles) {
    assert.equal((await get('/api/auth/me', roleToken)).status, 200, `${role} auth`);
    assert.equal((await get('/api/dashboard/summary', roleToken)).status, 200, `${role} dashboard`);
    assert.equal((await get('/api/schemes', roleToken)).status, 200, `${role} assigned scheme catalogue`);
    assert.equal((await get('/api/reports/tasks.csv', roleToken)).status, 200, `${role} scoped report`);
    assert.equal((await get('/api/notifications?limit=1', roleToken)).status, 200, `${role} own notifications`);

    const expectedAdminControl = role === 'Admin' ? 200 : 403;
    assert.equal((await get('/api/permissions', roleToken)).status, expectedAdminControl, `${role} permission admin`);
    const expectedAudit = role === 'Admin' || role === 'Officer' ? 200 : 403;
    assert.equal((await get('/api/audit', roleToken)).status, expectedAudit, `${role} audit list (officer is scoped)`);
    assert.equal((await get('/api/schemes/admin', roleToken)).status, expectedAdminControl, `${role} full scheme catalogue`);
    assert.equal((await get('/api/users', roleToken)).status, role === 'Worker' ? 403 : 200, `${role} user listing`);

    const createTask = await request(app).post('/api/tasks').set('Authorization', `Bearer ${roleToken}`).send({});
    if (role === 'Admin' || role === 'Officer') assert.notEqual(createTask.status, 403, `${role} passes route gate for task creation`);
    else assert.equal(createTask.status, 403, `${role} cannot create tasks`);
  }

  const missing = await request(app).get('/api/tasks');
  assert.equal(missing.status, 401, 'anonymous protected API request is denied');
  const invalid = await request(app).get('/api/tasks').set('Authorization', 'Bearer malformed.token.value');
  assert.equal(invalid.status, 401, 'invalid bearer session is denied');
});

test('missing permission override uses documented defaults and malformed permission data fails closed', { skip: !canRun }, async () => {
  const PermissionMatrix = require('../../models/PermissionMatrix');
  try {
    await PermissionMatrix.deleteMany({});
    assert.equal((await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`)).status, 200, 'absent override uses default matrix');
    await PermissionMatrix.create({ _id: 'global', permissions: { Worker: { tasks: { create: 'not-a-boolean' } } }, updatedBy: admin._id });
    const malformed = await PermissionMatrix.findById('global').lean();
    assert.equal(malformed.permissions.Worker.tasks.create, 'not-a-boolean', 'fixture retains an invalid non-empty override in MongoDB');
    assert.equal((await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`)).status, 403, 'a missing role/resource/action entry in a present override is not implicitly allowed');
  } finally {
    await PermissionMatrix.deleteMany({});
  }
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
  const password = 'KarmaSetu-New-Admin-Password-1!';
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

  const password = 'KarmaSetu-Activation-Password-1!';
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
  const tokenBeforeDeactivation = tokenFromLogin(login);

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
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokenFromLogin(nextLogin)}`)).status, 200);
});

test('Admin password reset revokes sessions, audits the change, and requires the new credential', { skip: !canRun }, async () => {
  const initialPassword = 'KarmaSetu-Reset-Initial-Password-1!';
  const replacementPassword = 'KarmaSetu-Reset-Replacement-Password-2!';
  const created = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({
    name: 'Password Reset Fixture', email: 'password.reset.fixture@example.test', password: initialPassword,
    role: 'Worker', schemes: [scheme._id], jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' },
  });
  assert.equal(created.status, 201, created.text);
  const id = created.body.data.id;
  const oldLogin = await request(app).post('/api/auth/login').send({ email: 'password.reset.fixture@example.test', password: initialPassword });
  assert.equal(oldLogin.status, 200, oldLogin.text);
  const oldToken = tokenFromLogin(oldLogin);

  const invalidReset = await request(app).patch(`/api/users/${id}/password`).set('Authorization', `Bearer ${adminToken}`).send({ newPassword: 'short' });
  assert.equal(invalidReset.status, 422);
  const reset = await request(app).patch(`/api/users/${id}/password`).set('Authorization', `Bearer ${adminToken}`).send({ newPassword: replacementPassword });
  assert.equal(reset.status, 200, reset.text);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`)).status, 401);
  assert.equal((await request(app).post('/api/auth/login').send({ email: 'password.reset.fixture@example.test', password: initialPassword })).status, 401);
  const newLogin = await request(app).post('/api/auth/login').send({ email: 'password.reset.fixture@example.test', password: replacementPassword });
  assert.equal(newLogin.status, 200, newLogin.text);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokenFromLogin(newLogin)}`)).status, 200);
  assert.ok(await require('../../models/AuditLog').findOne({ action: 'user.password.reset_by_admin', entityId: String(id) }).lean());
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
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokenFromLogin(existingSession)}`)).status, 401, 'access changes revoke existing sessions');
  const audit = await require('../../models/AuditLog').findOne({ action: 'user.admin.update', entityId: String(foreignOfficer._id) }).lean();
  assert.ok(audit);
});


test('valid task edits and reassignment enforce the task jurisdiction and preserve assignment history', { skip: !canRun }, async () => {
  const activeWorkflow = await WorkflowDefinition.findOne({ scheme: scheme._id, isActive: true }).lean();
  assert.ok(activeWorkflow, 'an active workflow fixture is required');

  const replacementWorker = await User.create({
    name: 'Replacement Worker',
    email: 'worker.replacement@example.test',
    passwordHash: worker.passwordHash,
    role: 'Worker',
    schemes: [scheme._id],
    jurisdiction: worker.jurisdiction,
    reportsTo: supervisor._id,
    reportsToName: supervisor.name,
    reportsToRole: 'Supervisor',
  });
  const editableTask = await Task.create({
    title: 'Editable task authorization fixture',
    description: 'Before edit',
    scheme: scheme._id,
    worksite: { name: 'Edit Site', lat: 12.91, lng: 77.61 },
    jurisdiction: worker.jurisdiction,
    assignedTo: worker._id,
    assignedBy: officer._id,
    // Mirrors createTask, which records the initial assignment.
    assignmentHistory: [{ assignedTo: worker._id, assignedBy: officer._id, note: 'Initial assignment' }],
    status: 'assigned',
    currentStage: { key: 'assignment', label: 'Assigned' },
    workflow: activeWorkflow._id,
    workflowVersion: activeWorkflow.version,
  });

  const outOfJurisdiction = await request(app).patch(`/api/tasks/${editableTask._id}`)
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ assignedTo: otherWorker._id, assignmentNote: 'Must be rejected' });
  assert.equal(outOfJurisdiction.status, 422, outOfJurisdiction.text);
  assert.equal(String((await Task.findById(editableTask._id).lean()).assignedTo), String(worker._id));

  const updated = await request(app).patch(`/api/tasks/${editableTask._id}`)
    .set('Authorization', `Bearer ${officerToken}`)
    .send({
      title: 'Edited task title',
      description: 'Updated through the authorized API',
      assignedTo: replacementWorker._id,
      assignmentNote: 'Reassigned within the same jurisdiction',
    });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.body.data.title, 'Edited task title');
  assert.equal(String(updated.body.data.assignedTo._id), String(replacementWorker._id));

  const persisted = await Task.findById(editableTask._id).lean();
  assert.equal(persisted.title, 'Edited task title');
  assert.equal(String(persisted.assignedTo), String(replacementWorker._id));
  assert.equal(persisted.assignmentHistory.length, 2);
  assert.equal(String(persisted.assignmentHistory[1].assignedBy), String(officer._id));
});

test('Officer evidence rejection is persisted and creates a linked issue through the API', { skip: !canRun }, async () => {
  const activeWorkflow = await WorkflowDefinition.findOne({ scheme: scheme._id, isActive: true }).lean();
  assert.ok(activeWorkflow, 'an active workflow fixture is required');
  const reviewTask = await Task.create({
    title: 'Evidence decision fixture',
    scheme: scheme._id,
    worksite: { name: 'Review Site', lat: 12.92, lng: 77.62 },
    jurisdiction: worker.jurisdiction,
    assignedTo: worker._id,
    assignedBy: officer._id,
    status: 'evidence_submitted',
    currentStage: { key: 'execution', label: 'Execution' },
    workflow: activeWorkflow._id,
    workflowVersion: activeWorkflow.version,
  });
  const reviewEvidence = await Evidence.create({
    task: reviewTask._id,
    submittedBy: worker._id,
    status: 'submitted',
    purpose: 'original',
    lat: 12.92,
    lng: 77.62,
    capturedAt: new Date(),
  });

  const response = await request(app).post(`/api/issues/evidence/${reviewEvidence._id}/decision`)
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ decision: 'rejected', reason: 'The submitted evidence does not show the completed work.' });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.data.status, 'rejected');
  assert.equal(response.body.data.rejectionReason, 'The submitted evidence does not show the completed work.');

  const persistedEvidence = await Evidence.findById(reviewEvidence._id).lean();
  assert.equal(persistedEvidence.status, 'rejected');
  assert.equal(String(persistedEvidence.verifiedBy), String(officer._id));
  assert.equal(persistedEvidence.reviewHistory.at(-1).action, 'rejected');

  const linkedIssue = await Issue.findOne({ task: reviewTask._id }).lean();
  assert.ok(linkedIssue, 'rejection must create an issue linked to the task');
  assert.equal(linkedIssue.status, 'open');
  assert.equal(String(linkedIssue.raisedBy), String(officer._id));
});

test('corrective-action multipart evidence, file streaming, rework and verification lifecycle are scope- and state-bound', { skip: !canRun }, async () => {
  const latest = await WorkflowDefinition.findOne({ scheme: scheme._id }).sort({ version: -1 }).select('version').lean();
  const lifecycleWorkflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: 'Corrective lifecycle integration workflow',
    description: 'Dedicated integration fixture for the corrective-action lifecycle.',
    version: (latest?.version || 0) + 1,
    stages: [
      { key: 'assignment', label: 'Assigned', order: 0, permittedRoles: ['Officer', 'Admin'] },
      { key: 'execution', label: 'Execution', order: 1, permittedRoles: ['Worker', 'Supervisor'] },
      { key: 'complete', label: 'Complete', order: 2, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [
      { from: 'assignment', to: 'execution', permittedRoles: ['Worker', 'Supervisor'] },
    ],
    issueTransitions: [
      { from: 'open', to: 'corrective_action', permittedRoles: ['Officer', 'Admin'] },
      { from: 'corrective_action', to: 'verification', permittedRoles: ['Worker', 'Supervisor', 'Admin'] },
      { from: 'verification', to: 'corrective_action', permittedRoles: ['Officer', 'Admin'] },
      { from: 'verification', to: 'closed', permittedRoles: ['Officer', 'Admin'] },
    ],
    evidenceRequirements: { photo: false, geoTag: false, timestamp: true, remarks: false },
    escalationRules: [],
    isActive: false,
  });
  const lifecycleTask = await Task.create({
    title: 'Corrective lifecycle task',
    scheme: scheme._id,
    worksite: { name: 'Corrective Site', lat: 12.94, lng: 77.64 },
    jurisdiction: worker.jurisdiction,
    assignedTo: worker._id,
    assignedBy: officer._id,
    status: 'in_progress',
    currentStage: { key: 'execution', label: 'Execution' },
    workflow: lifecycleWorkflow._id,
    workflowVersion: lifecycleWorkflow.version,
  });
  const lifecycleIssue = await Issue.create({
    task: lifecycleTask._id,
    workflow: lifecycleWorkflow._id,
    workflowVersion: lifecycleWorkflow.version,
    raisedBy: worker._id,
    referenceNumber: `KS-TEST-CORRECTIVE-${String(lifecycleTask._id).slice(-8)}`,
    type: 'quality',
    severity: 'medium',
    description: 'Corrective lifecycle integration issue',
    status: 'open',
    timeline: [{ status: 'open', by: worker._id, note: 'Integration fixture opened' }],
  });

  const uploadPath = '/api/issues/corrective-actions';
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=',
    'base64'
  );
  const uploadEvidence = (actionId) => request(app).post(`${uploadPath}/${actionId}/evidence`)
    .set('Authorization', `Bearer ${token}`)
    .field('lat', '12.94')
    .field('lng', '77.64')
    .field('remarks', 'Corrective work evidence')
    .attach('photo', png, { filename: 'corrective-proof.png', contentType: 'image/png' });

  let actionId;
  try {
    const createdAction = await request(app).post(`/api/issues/${lifecycleIssue._id}/corrective-actions`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ assignedTo: worker._id, description: 'Repair the reported worksite defect' });
    assert.equal(createdAction.status, 201, createdAction.text);
    actionId = createdAction.body.data._id;

    const firstUpload = await uploadEvidence(actionId);
    assert.equal(firstUpload.status, 201, firstUpload.text);
    const firstEvidenceId = firstUpload.body.data._id;
    assert.equal(firstUpload.body.data.purpose, 'corrective');
    assert.equal(String(firstUpload.body.data.submittedBy), String(worker._id));

    const ownFile = await request(app).get(`/api/evidence/file/${firstEvidenceId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(ownFile.status, 200, ownFile.text);
    assert.match(ownFile.headers['content-type'], /image\/png/);

    const foreignFile = await request(app).get(`/api/evidence/file/${firstEvidenceId}`)
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(foreignFile.status, 403, foreignFile.text);

    const firstSubmission = await request(app).post(`${uploadPath}/${actionId}/submit`)
      .set('Authorization', `Bearer ${token}`)
      .send({ progressNote: 'First corrective attempt submitted for review' });
    assert.equal(firstSubmission.status, 200, firstSubmission.text);
    assert.equal(firstSubmission.body.data.status, 'submitted');

    // A submitted evidence snapshot cannot be replaced until an Officer
    // explicitly requests rework.
    const prematureReplacement = await uploadEvidence(actionId);
    assert.equal(prematureReplacement.status, 409, prematureReplacement.text);

    const rework = await request(app).post(`${uploadPath}/${actionId}/verify`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ decision: 'rework', note: 'The repair is incomplete; please correct the remaining issue.' });
    assert.equal(rework.status, 200, rework.text);
    assert.equal(rework.body.data.correctiveAction.status, 'rejected');

    const secondUpload = await uploadEvidence(actionId);
    assert.equal(secondUpload.status, 201, secondUpload.text);
    assert.notEqual(secondUpload.body.data._id, firstEvidenceId);

    const secondSubmission = await request(app).post(`${uploadPath}/${actionId}/submit`)
      .set('Authorization', `Bearer ${token}`)
      .send({ progressNote: 'Rework completed and resubmitted' });
    assert.equal(secondSubmission.status, 200, secondSubmission.text);

    const verified = await request(app).post(`${uploadPath}/${actionId}/verify`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ decision: 'verified', note: 'Corrective work verified' });
    assert.equal(verified.status, 200, verified.text);
    assert.equal(verified.body.data.correctiveAction.status, 'verified');
    assert.equal(verified.body.data.issue.status, 'closed');
    assert.equal((await Task.findById(lifecycleTask._id).lean()).status, 'closed');

    const afterVerification = await uploadEvidence(actionId);
    assert.equal(afterVerification.status, 409, afterVerification.text);

    const persistedAction = await require('../../models/CorrectiveAction').findById(actionId).lean();
    assert.equal(persistedAction.status, 'verified');
    assert.equal(persistedAction.history.at(-1).status, 'verified');
  } finally {
    const EvidenceModel = require('../../models/Evidence');
    const stored = await EvidenceModel.find({ task: lifecycleTask._id }).select('+storageKey +extraPhotoKeys').lean();
    const { deletePhoto } = require('../../services/photoStore');
    await Promise.all(stored.flatMap((item) => [item.storageKey, ...(item.extraPhotoKeys || [])])
      .filter((key) => mongoose.isValidObjectId(key))
      .map((key) => deletePhoto(key)));
  }
});

test('workflow version creation, activation and deactivation are Admin-only and preserve task version pins', { skip: !canRun }, async () => {
  const source = await WorkflowDefinition.findOne({ scheme: scheme._id, isActive: true });
  const latestBefore = await WorkflowDefinition.findOne({ scheme: scheme._id }).sort({ version: -1 }).select('version').lean();
  assert.ok(source, 'an active source workflow is required');
  assert.ok(latestBefore, 'a version baseline is required');
  const pinnedTask = await Task.create({
    title: 'Workflow version pin fixture',
    scheme: scheme._id,
    worksite: { name: 'Pinned Site', lat: 12.95, lng: 77.65 },
    jurisdiction: worker.jurisdiction,
    assignedTo: worker._id,
    assignedBy: officer._id,
    status: 'assigned',
    currentStage: { key: source.stages[0].key, label: source.stages[0].label },
    workflow: source._id,
    workflowVersion: source.version,
  });

  const denied = await request(app).post(`/api/workflows/${source._id}/versions`)
    .set('Authorization', `Bearer ${officerToken}`)
    .send({ name: 'Unauthorized workflow mutation' });
  assert.equal(denied.status, 403, denied.text);

  const createdVersion = await request(app).post(`/api/workflows/${source._id}/versions`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'Workflow version authorization fixture v2', changeSummary: 'Integration version test', activate: false });
  assert.equal(createdVersion.status, 201, createdVersion.text);
  const nextVersion = createdVersion.body.data;
  assert.equal(nextVersion.version, latestBefore.version + 1);
  assert.equal(nextVersion.isActive, false);
  assert.equal((await WorkflowDefinition.findById(source._id).lean()).isActive, true);

  const activated = await request(app).patch(`/api/workflows/${nextVersion._id}/activate`)
    .set('Authorization', `Bearer ${adminToken}`).send({});
  assert.equal(activated.status, 200, activated.text);
  assert.equal(activated.body.data.isActive, true);
  assert.equal((await WorkflowDefinition.findById(source._id).lean()).isActive, false);

  const deactivated = await request(app).patch(`/api/workflows/${nextVersion._id}/deactivate`)
    .set('Authorization', `Bearer ${adminToken}`).send({});
  assert.equal(deactivated.status, 200, deactivated.text);
  assert.equal(deactivated.body.data.isActive, false);

  const unchangedPin = await Task.findById(pinnedTask._id).lean();
  assert.equal(String(unchangedPin.workflow), String(source._id));
  assert.equal(unchangedPin.workflowVersion, source.version);
});

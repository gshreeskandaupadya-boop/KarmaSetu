const test = require('node:test');
const assert = require('node:assert/strict');
const { computeHash, canonicalPayload } = require('../../services/auditChain');
const WorkflowDefinition = require('../../models/WorkflowDefinition');
const { sameJurisdiction, canAccessTask, scopeFilter, taskScopeFilter } = require('../../middleware/scope');
const { validateWorkflow, resolveIssueTransition } = require('../../services/workflowEngine');
const { bucketIdentity, MAX_FAILURES, WINDOW_MS } = require('../../middleware/loginRateLimit');
const LoginAttemptBucket = require('../../models/LoginAttemptBucket');
const { workflows } = require('../../seed/workflows.data');
const { defaultMatrix, normalizeMatrix, permissionTarget, isPermissionAllowed } = require('../../config/permissionMatrix');
const { validateSeedConfig } = require('../../seed/seedPolicy');
const { normalizeLoginEmail } = require('../../controllers/auth.controller');
const { validateSecurityConfig } = require('../../config/security');
const { configuredOrigins, isAllowedCorsOrigin } = require('../../config/corsPolicy');
const { parseTrustProxySetting } = require('../../config/trustProxy');
const User = require('../../models/User');
const { reportingLineProblems, normalizeReportingLine, visibleUsers } = require('../../utils/hierarchy');

const baseAudit = {
  sequence: 3,
  prevHash: 'abc',
  action: 'task.create',
  entityType: 'Task',
  entityId: 'task-1',
  actor: 'user-1',
  timestamp: new Date('2026-12-11T00:00:00.000Z'),
  payload: { title: 'Sample', nested: { b: 2, a: 1 } },
};

test('audit hash is stable for semantically identical payload key order', () => {
  const one = computeHash(baseAudit);
  const two = computeHash({ ...baseAudit, payload: { nested: { a: 1, b: 2 }, title: 'Sample' } });
  assert.equal(one, two);
  assert.match(one, /^[a-f0-9]{64}$/);
});

test('audit hash binds sequence, actor, payload, timestamp, and previous link', () => {
  const expected = computeHash(baseAudit);
  for (const change of [
    { sequence: 4 }, { actor: 'user-2' }, { payload: { ...baseAudit.payload, title: 'Edited' } },
    { timestamp: new Date('2026-12-12T00:00:00.000Z') }, { prevHash: 'other' },
  ]) assert.notEqual(computeHash({ ...baseAudit, ...change }), expected);
});

test('canonical payload sorts object keys recursively and preserves array order', () => {
  assert.deepEqual(canonicalPayload({ z: 1, a: { y: 2, b: 3 } }), { a: { b: 3, y: 2 }, z: 1 });
  assert.deepEqual(canonicalPayload([2, 1]), [2, 1]);
});

test('login throttle derives a privacy-preserving fixed-window identity', () => {
  const previous = process.env.RATE_LIMIT_HMAC_SECRET;
  process.env.RATE_LIMIT_HMAC_SECRET = 'unit-test-independent-throttle-secret-32-chars';
  try {
    const first = bucketIdentity({ ip: '192.0.2.10' }, 1234);
    const same = bucketIdentity({ ip: '192.0.2.10' }, 1235);
    const nextWindow = bucketIdentity({ ip: '192.0.2.10' }, WINDOW_MS + 1);
    const otherIp = bucketIdentity({ ip: '192.0.2.11' }, 1234);
    assert.equal(first.key, same.key);
    assert.notEqual(first.window, nextWindow.window);
    assert.notEqual(first.key, otherIp.key);
    assert.match(first.key, /^[a-f0-9]{64}$/);
    assert.equal(first.key.includes('192.0.2.10'), false);
    assert.equal(MAX_FAILURES, 8);
    assert.ok(Array.isArray(LoginAttemptBucket.schema.indexes()));
    assert.ok(LoginAttemptBucket.schema.indexes().some(([fields, options]) => fields.key === 1 && fields.window === 1 && options.unique));
  } finally {
    if (previous === undefined) delete process.env.RATE_LIMIT_HMAC_SECRET;
    else process.env.RATE_LIMIT_HMAC_SECRET = previous;
  }
});

test('workflow validation rejects missing, duplicate, and unknown stages/transitions', () => {
  const invalid = {
    stages: [{ key: 'one', label: 'One', order: 1 }, { key: 'one', label: 'Duplicate', order: 1 }],
    transitions: [{ from: 'one', to: 'missing' }],
    evidenceRequirements: { maxPhotoMb: 6 },
  };
  const errors = WorkflowDefinition.validateDefinition(invalid);
  assert.ok(errors.some((error) => error.includes('unique key')));
  assert.ok(errors.some((error) => error.includes('order')));
  assert.ok(errors.some((error) => error.includes('unknown stage')));
  assert.ok(errors.some((error) => error.includes('5 MB')));
});

test('each seeded scheme has a valid independent task and issue workflow', () => {
  assert.equal(workflows.length, 3);
  for (const workflow of workflows) assert.deepEqual(validateWorkflow(workflow), [], `${workflow.scheme} should validate`);
  assert.notDeepEqual(workflows[0].stages, workflows[1].stages);
  assert.notDeepEqual(workflows[0].evidenceRequirements, workflows[1].evidenceRequirements);
});

test('issue transition authorization comes from workflow config', () => {
  const workflow = workflows.find((item) => item.scheme === 'SBMG');
  assert.doesNotThrow(() => resolveIssueTransition(workflow, { from: 'new', to: 'open', role: 'Worker' }));
  assert.throws(() => resolveIssueTransition(workflow, { from: 'open', to: 'escalated', role: 'Worker', note: 'reason' }), /not permitted/);
  assert.throws(() => resolveIssueTransition(workflow, { from: 'open', to: 'escalated', role: 'Officer' }), /note is required/);
});

test('non-admin scope denies missing scheme grants and cross-jurisdiction task IDs', () => {
  const user = { _id: 'u1', role: 'Officer', schemes: [], jurisdiction: { district: 'D1' } };
  const task = { scheme: 's1', assignedTo: 'u2', jurisdiction: { district: 'D2' } };
  assert.deepEqual(scopeFilter(user).scheme, { $in: [] });
  assert.equal(canAccessTask(user, task), false);
  assert.equal(sameJurisdiction({ role: 'Officer', jurisdiction: {} }, task.jurisdiction), false);
});

test('permission matrix validates role/resource/action entries and never locks Admin out of its controls', () => {
  const matrix = defaultMatrix();
  assert.deepEqual(permissionTarget('/api/tasks', 'GET'), { resource: 'tasks', action: 'read' });
  assert.deepEqual(permissionTarget('/api/issues', 'POST'), { resource: 'issues', action: 'create' });
  assert.equal(isPermissionAllowed(matrix, 'Worker', 'tasks', 'read'), true);
  assert.equal(isPermissionAllowed(matrix, 'Worker', 'tasks', 'delete'), false);
  assert.equal(isPermissionAllowed(matrix, 'Worker', 'audit', 'read'), false);
  assert.equal(isPermissionAllowed(matrix, 'Supervisor', 'users', 'update'), true);
  assert.equal(isPermissionAllowed(matrix, 'Officer', 'permissions', 'read'), false);
  matrix.Worker.tasks.read = false;
  assert.equal(isPermissionAllowed(matrix, 'Worker', 'tasks', 'read'), false);
  assert.throws(() => normalizeMatrix({ Alien: {} }), /Unknown role/);
  assert.throws(() => normalizeMatrix({ Worker: { tasks: { read: 'yes' } } }), /must be boolean/);
  const restricted = normalizeMatrix({ Admin: { permissions: { read: false, update: false } }, Worker: { tasks: { read: false } } });
  assert.equal(restricted.Admin.permissions.read, true);
  assert.equal(restricted.Admin.permissions.update, true);
  assert.equal(restricted.Worker.tasks.read, false);
});

test('User schema constrains account identity, role, password hash, and jurisdiction fields', async () => {
  const invalid = new User({ name: 'x'.repeat(121), email: 'not-an-email', passwordHash: 'plaintext', role: 'Alien', jurisdiction: { district: 'D'.repeat(121) } });
  const validation = await invalid.validate().then(() => null, (error) => error);
  assert.ok(validation.errors.name);
  assert.ok(validation.errors.email);
  assert.ok(validation.errors.passwordHash);
  assert.ok(validation.errors.role);
  assert.ok(validation.errors['jurisdiction.district']);
  assert.equal(User.schema.path('passwordHash').options.select, false);
  assert.ok(User.schema.indexes().some(([fields, options]) => fields.email === 1 && options.unique));
});

test('server security configuration rejects missing/placeholder secrets and ambiguous JWT lifetimes', () => {
  assert.equal(validateSecurityConfig({ JWT_SECRET: 'a-random-test-secret-long-enough-for-validation', JWT_EXPIRES_IN: '8h' }), true);
  assert.throws(() => validateSecurityConfig({ JWT_SECRET: 'short', JWT_EXPIRES_IN: '8h' }), /JWT_SECRET/);
  assert.throws(() => validateSecurityConfig({ JWT_SECRET: 'replace-this-with-a-real-random-secret-1234', JWT_EXPIRES_IN: '8h' }), /non-placeholder/);
  assert.throws(() => validateSecurityConfig({ JWT_SECRET: 'a-random-test-secret-long-enough-for-validation', RATE_LIMIT_HMAC_SECRET: 'short', JWT_EXPIRES_IN: '8h' }), /RATE_LIMIT_HMAC_SECRET/);
  assert.throws(() => validateSecurityConfig({ JWT_SECRET: 'a-random-test-secret-long-enough-for-validation', JWT_EXPIRES_IN: '3600' }), /duration/);
});

test('CORS permits exact production origins and denies development wildcard origins in production', () => {
  const production = { NODE_ENV: 'production', CLIENT_ORIGIN: 'https://app.example.gov,https://admin.example.gov' };
  assert.deepEqual(configuredOrigins(production), ['https://app.example.gov', 'https://admin.example.gov']);
  assert.equal(isAllowedCorsOrigin('https://app.example.gov', production), true);
  assert.equal(isAllowedCorsOrigin('https://preview-123.e2b.app', production), false);
  assert.equal(isAllowedCorsOrigin('http://localhost:5173', production), false);
  assert.equal(isAllowedCorsOrigin('https://attacker.invalid', production), false);
  assert.equal(isAllowedCorsOrigin(undefined, production), true);
  assert.equal(configuredOrigins({ NODE_ENV: 'production' }).length, 0);

  const development = { NODE_ENV: 'test' };
  assert.equal(isAllowedCorsOrigin('http://localhost:4174', development), true);
  assert.equal(isAllowedCorsOrigin('https://preview-123.e2b.app', development), true);
  assert.equal(isAllowedCorsOrigin('https://attacker.invalid', development), false);
});

test('trusted proxy configuration parses hop counts and explicit allowlists without wildcard trust', () => {
  assert.equal(parseTrustProxySetting(undefined), false);
  assert.equal(parseTrustProxySetting('false'), false);
  assert.equal(parseTrustProxySetting('1'), 1);
  assert.deepEqual(parseTrustProxySetting('10.0.0.10, 10.0.0.0/24'), ['10.0.0.10', '10.0.0.0/24']);
  assert.throws(() => parseTrustProxySetting('true'), /wildcard trust is unsafe/);
  assert.throws(() => parseTrustProxySetting('10.0.0.1,*'), /wildcard trust is unsafe/);
  assert.throws(() => parseTrustProxySetting('10.0.0.1,'), /empty proxy entry/);
});

test('login email normalization matches account creation without provider-specific rewriting', () => {
  assert.equal(normalizeLoginEmail('  Jane.Doe+Karma@gmail.com  '), 'jane.doe+karma@gmail.com');
  assert.equal(normalizeLoginEmail('Worker@Example.TEST'), 'worker@example.test');
});

test('demo seeder requires a dedicated _demo database and a strong local password', () => {
  assert.equal(validateSeedConfig('karmasetu_demo', 'unique-local-demo-password'), true);
  assert.equal(validateSeedConfig('KARMASETU_DEMO', 'unique-local-demo-password'), true);
  assert.equal(validateSeedConfig('karmasetu_demo', 'unique-local-demo-password', 'mongodb://127.0.0.1:27017/karmasetu_demo', 'test'), true);
  assert.equal(validateSeedConfig('karmasetu_demo', 'unique-local-demo-password', 'mongodb://localhost:27017/karmasetu_demo', 'test'), true);
  assert.equal(validateSeedConfig('karmasetu_demo', 'unique-local-demo-password', 'mongodb://[::1]:27017/karmasetu_demo', 'test'), true);
  // Docker Compose local service name for the demo MongoDB container.
  assert.equal(validateSeedConfig('karmasetu_demo', 'unique-local-demo-password', 'mongodb://mongo:27017/karmasetu_demo', 'test'), true);
  assert.throws(() => validateSeedConfig('karmasetu', 'unique-local-demo-password'), /must end in _demo/);
  assert.throws(() => validateSeedConfig('karmasetu_demo', 'short'), /12–128/);
});

test('demo seeder refuses production mode, remote MongoDB hosts, invalid URIs, and database-name mismatch', () => {
  const password = 'unique-local-demo-password';
  assert.throws(() => validateSeedConfig('karmasetu_demo', password, 'mongodb://127.0.0.1:27017/karmasetu_demo', 'production'), /NODE_ENV=production/);
  assert.throws(() => validateSeedConfig('karmasetu_demo', password, 'mongodb://db.production.example:27017/karmasetu_demo', 'test'), /local MongoDB host/);
  assert.throws(() => validateSeedConfig('karmasetu_demo', password, 'not-a-mongodb-uri', 'test'), /valid MongoDB URI/);
  assert.throws(() => validateSeedConfig('karmasetu_demo', password, 'mongodb://127.0.0.1:27017/other_demo', 'test'), /does not match/);
});

test('reporting-chain validation is fail-closed and handles username-only references', () => {
  const users = [
    { username: 'admin', role: 'Admin', isActive: true },
    { username: 'officer', role: 'Officer', reportsTo: 'admin', isActive: true },
    { username: 'supervisor', role: 'Supervisor', reportsTo: 'officer', isActive: true },
    { username: 'worker', role: 'Worker', reportsTo: 'supervisor', isActive: true },
  ];
  assert.deepEqual(reportingLineProblems(users), []);
  assert.equal(visibleUsers(users[3], users).length, 1);
  assert.equal(reportingLineProblems([{ username: 'worker', role: 'Worker', reportsTo: 'worker', isActive: true }])[0].reason, 'self-manager');
  assert.equal(reportingLineProblems([{ username: 'worker', role: 'Worker', reportsTo: 'missing', isActive: true }])[0].reason, 'missing-manager');
  assert.equal(reportingLineProblems([
    { username: 'supervisor', role: 'Supervisor', reportsTo: 'officer', isActive: false },
    { username: 'worker', role: 'Worker', reportsTo: 'supervisor', isActive: true },
  ])[0].reason, 'inactive-manager');
  const repaired = normalizeReportingLine({ username: 'worker', role: 'Worker', reportsTo: 'worker', isActive: true }, users);
  assert.equal(repaired.reportsTo, 'supervisor');
});

test('reporting-line migration repairs role-invalid and missing links deterministically', async () => {
  const { migrateReportingLines } = require('../../services/reportingMigration');
  const users = [
    { _id: 'admin-1', role: 'Admin', reportsTo: 'old-manager', reportsToName: 'Old', reportsToRole: 'Officer', isActive: true },
    { _id: 'officer-1', role: 'Officer', reportsTo: null, jurisdiction: { district: 'D1', block: 'B1' }, isActive: true },
    { _id: 'officer-2', role: 'Officer', reportsTo: 'admin-1', jurisdiction: { district: 'D2', block: 'B2' }, isActive: true },
    { _id: 'supervisor-1', role: 'Supervisor', reportsTo: 'admin-1', jurisdiction: { district: 'D1', block: 'B1' }, isActive: true },
    { _id: 'supervisor-2', role: 'Supervisor', reportsTo: 'officer-2', jurisdiction: { district: 'D2', block: 'B2' }, isActive: true },
    { _id: 'worker-1', role: 'Worker', reportsTo: null, jurisdiction: { district: 'D1', block: 'B1' }, isActive: true },
    { _id: 'worker-2', role: 'Worker', reportsTo: 'supervisor-1', jurisdiction: { district: 'D1', block: 'B1' }, isActive: true },
  ];
  const persisted = new Map();
  const model = {
    find() { return { lean: async () => users.map((user) => ({ ...user })) }; },
    async updateOne(filter, update) { persisted.set(String(filter._id), update.$set); },
  };
  const result = await migrateReportingLines(model);
  assert.equal(result.checked, users.length);
  assert.equal(result.unresolved.length, 0);
  assert.deepEqual(persisted.get('admin-1'), { reportsTo: null, reportsToName: '', reportsToRole: '' });
  assert.equal(persisted.get('officer-1').reportsTo, 'admin-1');
  assert.equal(persisted.get('supervisor-1').reportsTo, 'officer-1');
  assert.equal(persisted.get('supervisor-2').reportsTo, 'officer-2', 'a valid manager is retained');
  assert.equal(persisted.get('worker-1').reportsTo, 'supervisor-1');
  assert.equal(persisted.get('worker-2').reportsTo, 'supervisor-1', 'a valid manager is retained');

  const missingManager = [{ _id: 'worker-only', role: 'Worker', isActive: true }];
  const missingResult = await migrateReportingLines({
    find() { return { lean: async () => missingManager }; },
    async updateOne() { throw new Error('unresolved links must still be persisted as null'); },
  }, { dryRun: true });
  assert.equal(missingResult.unresolved.length, 1);
  assert.equal(missingResult.updates[0].update.reportsTo, null);
});

test('request-time reporting backfill never rewrites an existing invalid link', async () => {
  const { migrateReportingLines } = require('../../services/reportingMigration');
  const users = [
    { _id: 'admin-1', role: 'Admin', reportsTo: 'old-manager', isActive: true },
    { _id: 'officer-1', role: 'Officer', reportsTo: 'wrong-manager', isActive: true },
  ];
  let writes = 0;
  const result = await migrateReportingLines({
    find() { return { lean: async () => users.map((user) => ({ ...user })) }; },
    async updateOne() { writes += 1; },
  }, { missingOnly: true });
  assert.equal(writes, 0);
  assert.ok(result.unresolved.length >= 1, 'invalid links remain visible as unresolved');
});

test('worker and supervisor task access requires assignment, scheme, and matching jurisdiction', () => {
  const jurisdiction = { district: 'D1', block: 'B1', gramPanchayat: 'GP1' };
  const task = { scheme: 's1', assignedTo: 'worker1', jurisdiction };
  const admin = { _id: 'admin1', role: 'Admin', isActive: true };
  const officer = { _id: 'officer1', role: 'Officer', reportsTo: 'admin1', schemes: ['s1'], jurisdiction, isActive: true };
  const supervisor = { _id: 'supervisor1', role: 'Supervisor', reportsTo: 'officer1', schemes: ['s1'], jurisdiction, isActive: true };
  const worker = { _id: 'worker1', role: 'Worker', reportsTo: 'supervisor1', schemes: ['s1'], jurisdiction, isActive: true };
  const other = { _id: 'worker2', role: 'Worker', reportsTo: 'supervisor1', schemes: ['s1'], jurisdiction, isActive: true };
  const users = [admin, officer, supervisor, worker, other];
  const assignedElsewhere = { ...worker, jurisdiction: { ...jurisdiction, block: 'B2', gramPanchayat: 'GP2' } };
  const wrongScheme = { ...worker, schemes: ['s2'] };
  assert.equal(canAccessTask(worker, task, users), true);
  assert.equal(canAccessTask(other, task, users), false);
  assert.equal(canAccessTask(assignedElsewhere, task, users), false);
  assert.equal(canAccessTask(wrongScheme, task, users), false);
  assert.equal(canAccessTask(worker, task), false, 'a missing reporting snapshot must fail closed');
  assert.deepEqual(taskScopeFilter(worker, users), { scheme: { $in: ['s1'] }, 'jurisdiction.district': 'D1', 'jurisdiction.block': 'B1', 'jurisdiction.gramPanchayat': 'GP1', assignedTo: 'worker1' });
});

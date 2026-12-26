const test = require('node:test');
const assert = require('node:assert/strict');
const { computeHash, canonicalPayload } = require('../../services/auditChain');
const WorkflowDefinition = require('../../../../A/server/models/WorkflowDefinition');
const { sameJurisdiction, canAccessTask, scopeFilter, taskScopeFilter } = require('../../../../A/server/middleware/scope');
const { validateWorkflow, resolveIssueTransition } = require('../../../../A/server/services/workflowEngine');
const { bucketIdentity, MAX_FAILURES, WINDOW_MS } = require('../../../../A/server/middleware/loginRateLimit');
const LoginAttemptBucket = require('../../../../A/server/models/LoginAttemptBucket');
const { workflows } = require('../../seed/workflows.data');
const { defaultMatrix, normalizeMatrix, permissionTarget, isPermissionAllowed } = require('../../../../A/server/config/permissionMatrix');
const { validateSeedConfig } = require('../../seed/seedPolicy');
const { normalizeLoginEmail } = require('../../../../A/server/controllers/auth.controller');
const { validateSecurityConfig } = require('../../../../A/server/config/security');
const { configuredOrigins, isAllowedCorsOrigin } = require('../../../../A/server/config/corsPolicy');
const { parseTrustProxySetting } = require('../../../../A/server/config/trustProxy');
const User = require('../../../../A/server/models/User');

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

test('worker and supervisor task access requires assignment, scheme, and matching jurisdiction', () => {
  const jurisdiction = { district: 'D1', block: 'B1', gramPanchayat: 'GP1' };
  const task = { scheme: 's1', assignedTo: 'worker1', jurisdiction };
  const worker = { _id: 'worker1', role: 'Worker', schemes: ['s1'], jurisdiction };
  const other = { _id: 'worker2', role: 'Worker', schemes: ['s1'], jurisdiction };
  const assignedElsewhere = { ...worker, jurisdiction: { ...jurisdiction, block: 'B2', gramPanchayat: 'GP2' } };
  const wrongScheme = { ...worker, schemes: ['s2'] };
  assert.equal(canAccessTask(worker, task), true);
  assert.equal(canAccessTask(other, task), false);
  assert.equal(canAccessTask(assignedElsewhere, task), false);
  assert.equal(canAccessTask(wrongScheme, task), false);
  assert.deepEqual(taskScopeFilter(worker), { scheme: { $in: ['s1'] }, 'jurisdiction.district': 'D1', 'jurisdiction.block': 'B1', 'jurisdiction.gramPanchayat': 'GP1', assignedTo: 'worker1' });
});

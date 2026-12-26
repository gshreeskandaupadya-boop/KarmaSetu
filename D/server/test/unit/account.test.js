const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePhone,
  validateAccountPatch,
  validatePasswordChange,
  scopeLabelFor,
  accountStatus,
  accountShape,
} = require('../../../../A/server/utils/account');
const { permissionTarget, defaultMatrix, isPermissionAllowed } = require('../../../../A/server/config/permissionMatrix');
const User = require('../../../../A/server/models/User');

test('account phone normalisation matches the client rules', () => {
  assert.equal(normalizePhone('98765 43210'), '+919876543210');
  assert.equal(normalizePhone('+91-98765-43210'), '+919876543210');
  assert.equal(normalizePhone('09876543210'), '+919876543210');
  assert.equal(normalizePhone(''), '');
  assert.equal(normalizePhone('1234567890'), null);
  assert.equal(normalizePhone('98765'), null);
});

test('PATCH /me accepts only phone/language and flags Admin-only fields', () => {
  assert.deepEqual(validateAccountPatch({ phone: '9876543210', language: 'hi' }).clean, {
    phone: '+919876543210',
    language: 'hi',
  });
  for (const patch of [{ role: 'Admin' }, { villages: ['Devpur'] }, { scopeLabel: 'Devpur' }, { name: 'X' }, { employeeId: 'x' }, { isActive: false }]) {
    assert.equal(validateAccountPatch(patch).privileged.length, 1, JSON.stringify(patch));
  }
  assert.ok(validateAccountPatch({ language: 'de' }).fieldErrors.language);
  assert.ok(validateAccountPatch({}).fieldErrors.form);
});

test('POST /me/password enforces the app-wide password rules', () => {
  assert.deepEqual(
    validatePasswordChange({ currentPassword: 'Demo@12345', newPassword: 'College#2026New', confirmPassword: 'College#2026New' }).fieldErrors,
    {}
  );
  assert.ok(validatePasswordChange({ currentPassword: 'a', newPassword: 'short' }).fieldErrors.newPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'a', newPassword: 'NoSymbol123' }).fieldErrors.newPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'College#2026New', newPassword: 'College#2026New' }).fieldErrors.newPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'a', newPassword: 'College#2026New', confirmPassword: 'Other#1234' }).fieldErrors.confirmPassword);
});

test('/api/me maps to the me resource and every role may use it', () => {
  assert.deepEqual(permissionTarget('/api/me', 'GET'), { resource: 'me', action: 'read' });
  assert.deepEqual(permissionTarget('/api/me', 'PATCH'), { resource: 'me', action: 'update' });
  // POST /me/password is a `create` action by the matrix method mapping.
  assert.deepEqual(permissionTarget('/api/me/password', 'POST'), { resource: 'me', action: 'create' });
  const matrix = defaultMatrix();
  for (const role of ['Admin', 'Officer', 'Supervisor', 'Worker']) {
    assert.equal(isPermissionAllowed(matrix, role, 'me', 'read'), true, role);
    assert.equal(isPermissionAllowed(matrix, role, 'me', 'update'), true, role);
    assert.equal(isPermissionAllowed(matrix, role, 'me', 'create'), true, role);
  }
});

test('accountShape exposes read-only profile fields without secrets', () => {
  const shape = accountShape({
    _id: 'u1',
    name: 'Meena Devi',
    email: 'worker.demo@karmasetu.dev',
    employeeId: 'worker.demo',
    phone: '+919876543210',
    language: 'hi',
    role: 'Worker',
    jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
    isActive: true,
    passwordHash: 'must-not-leak',
  });
  assert.equal(shape.username, 'worker.demo');
  assert.equal(shape.employeeId, 'worker.demo');
  assert.equal(shape.role, 'Worker');
  assert.equal(shape.scopeLabel, 'Ramanagara, Chikkaballi');
  assert.equal(shape.status, 'active');
  assert.equal(shape.statusLabel, 'Active');
  assert.equal(shape.language, 'hi');
  assert.ok(!('passwordHash' in shape));
  assert.equal(scopeLabelFor({ role: 'Admin' }), 'All schemes');
  assert.deepEqual(accountStatus({ isActive: false }), { status: 'inactive', statusLabel: 'Deactivated' });
});

test('User model carries self-service phone/language/employeeId fields', () => {
  assert.equal(User.schema.path('phone').instance, 'String');
  assert.equal(User.schema.path('language').instance, 'String');
  assert.deepEqual(User.schema.path('language').enumValues, ['en', 'kn', 'hi']);
  assert.equal(User.schema.path('employeeId').instance, 'String');
});

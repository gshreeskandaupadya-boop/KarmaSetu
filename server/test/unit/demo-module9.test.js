const { test } = require('node:test');
const assert = require('node:assert/strict');
const { demoToolsEnabled, parseAdvanceHours, MAX_ADVANCE_HOURS } = require('../../services/demoState');
const { effectiveMatrix, permissionTarget, isPermissionAllowed, ROLES } = require('../../config/permissionMatrix');

test('demo tools are off in production and when DEMO_TOOLS=false', () => {
  assert.equal(demoToolsEnabled({ NODE_ENV: 'development' }), true);
  assert.equal(demoToolsEnabled({}), true);
  assert.equal(demoToolsEnabled({ NODE_ENV: 'production' }), false);
  assert.equal(demoToolsEnabled({ NODE_ENV: 'test', DEMO_TOOLS: 'false' }), false);
  assert.equal(demoToolsEnabled({ NODE_ENV: 'test', DEMO_TOOLS: 'FALSE' }), false);
});

test('advance-time accepts whole hours from 1 to 720 and refuses everything else', () => {
  assert.deepEqual(parseAdvanceHours(24), { ok: true, hours: 24 });
  assert.deepEqual(parseAdvanceHours('24'), { ok: true, hours: 24 });
  assert.deepEqual(parseAdvanceHours(MAX_ADVANCE_HOURS), { ok: true, hours: 720 });
  for (const bad of [0, -1, 1.5, 721, 'abc', '', null, undefined, '1e3', true]) {
    assert.equal(parseAdvanceHours(bad).ok, false, `refuses ${String(bad)}`);
  }
});

test('demo routes are Admin only: the demo resource is granted to Admin by default and to no one else', () => {
  assert.deepEqual(permissionTarget('/api/demo/state', 'GET'), { resource: 'demo', action: 'read' });
  assert.deepEqual(permissionTarget('/api/demo/reset', 'POST'), { resource: 'demo', action: 'create' });
  const matrix = effectiveMatrix(undefined);
  assert.equal(isPermissionAllowed(matrix, 'Admin', 'demo', 'create'), true);
  for (const role of ROLES.filter((role) => role !== 'Admin')) {
    assert.equal(isPermissionAllowed(matrix, role, 'demo', 'read'), false, role);
  }
});

test('a stored matrix saved before the demo resource existed still lets Admin in, and a denial is honoured', () => {
  const legacy = { Admin: { tasks: { read: true } } };
  assert.equal(isPermissionAllowed(effectiveMatrix(legacy), 'Admin', 'demo', 'read'), true);
  assert.equal(isPermissionAllowed(effectiveMatrix({ Admin: { demo: { read: false } } }), 'Admin', 'demo', 'read'), false);
  assert.equal(isPermissionAllowed(effectiveMatrix('garbage'), 'Admin', 'demo', 'read'), false, 'malformed stored data fails closed');
});

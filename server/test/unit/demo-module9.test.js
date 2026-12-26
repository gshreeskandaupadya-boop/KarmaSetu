const { test } = require('node:test');
const assert = require('node:assert/strict');
const { demoToolsEnabled, parseAdvanceHours, MAX_ADVANCE_HOURS } = require('../../services/demoState');
const { defaultMatrix, permissionTarget, isPermissionAllowed, ROLES } = require('../../config/permissionMatrix');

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

test('demo routes are Admin only: they map to the Admin-only permissions resource', () => {
  assert.deepEqual(permissionTarget('/api/demo/state', 'GET'), { resource: 'permissions', action: 'read' });
  assert.deepEqual(permissionTarget('/api/demo/reset', 'POST'), { resource: 'permissions', action: 'create' });
  const matrix = defaultMatrix();
  assert.equal(isPermissionAllowed(matrix, 'Admin', 'permissions', 'create'), true);
  for (const role of ROLES.filter((role) => role !== 'Admin')) {
    assert.equal(isPermissionAllowed(matrix, role, 'permissions', 'read'), false, role);
    assert.equal(isPermissionAllowed(matrix, role, 'permissions', 'create'), false, role);
  }
});

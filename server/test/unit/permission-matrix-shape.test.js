const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ROLES, RESOURCES, defaultMatrix, normalizeMatrix } = require('../../config/permissionMatrix');

// GET /api/permissions returns this matrix and the Admin page renders one
// section per resource key it receives. Every server resource must be present
// for every role, or the page silently omits it (regression: "me" was missing).
test('the permission matrix exposes every server resource for every role', () => {
  const matrix = defaultMatrix();
  assert.deepEqual(Object.keys(matrix), ROLES);
  for (const role of ROLES) {
    assert.deepEqual(Object.keys(matrix[role]), RESOURCES, `${role} resource keys`);
  }
  assert.ok(RESOURCES.includes('me'), 'the me resource is part of the matrix');
});

test('a saved matrix keeps every resource after normalisation', () => {
  const normalized = normalizeMatrix(defaultMatrix());
  for (const role of ROLES) {
    assert.deepEqual(Object.keys(normalized[role]), RESOURCES, `${role} resource keys after normalise`);
  }
});

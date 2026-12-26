const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../../app');
const { ALLOWED_VILLAGES } = require('../../config/villages');
const { listVillages } = require('../../controllers/village.controller');
const { isPermissionAllowed, ROLES } = require('../../config/permissionMatrix');

function fakeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('allowed village list is the contract list Rampur, Sitapur, Devpur', () => {
  assert.deepEqual([...ALLOWED_VILLAGES], ['Rampur', 'Sitapur', 'Devpur']);
  assert.equal(Object.isFrozen(ALLOWED_VILLAGES), true);
});

test('listVillages returns the envelope with the village array', () => {
  const res = fakeRes();
  listVillages({ user: { role: 'Worker' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(res.body.data, ['Rampur', 'Sitapur', 'Devpur']);
});

test('listVillages returns a copy, so callers cannot mutate the config', () => {
  const res = fakeRes();
  listVillages({ user: { role: 'Admin' } }, res);
  res.body.data.push('Injected');
  assert.equal(ALLOWED_VILLAGES.includes('Injected'), false);
});

test('GET /api/villages without a token is rejected with 401 (no database needed)', async () => {
  const res = await request(app).get('/api/villages');
  assert.equal(res.status, 401);
  assert.equal(res.body.success, false);
});

test('a stored matrix saved before villages existed still grants read to every role', () => {
  const oldStored = { Admin: {}, Officer: {}, Supervisor: {}, Worker: {} };
  for (const role of ROLES) {
    assert.equal(isPermissionAllowed(oldStored, role, 'villages', 'read'), true, role);
  }
});

test('an explicit stored denial is still honoured', () => {
  const stored = { Worker: { villages: { read: false } } };
  assert.equal(isPermissionAllowed(stored, 'Worker', 'villages', 'read'), false);
});

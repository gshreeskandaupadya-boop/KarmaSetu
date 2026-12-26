const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { computeHash } = require('../../services/auditChain');

// What MongoDB keeps of a payload when it is saved with Mongoose defaults: empty objects are
// removed (minimize) and undefined values are not written.
function savedAsMongooseKeeps(value) {
  if (value === undefined) return undefined;
  if (value === null || value instanceof Date || value instanceof mongoose.Types.ObjectId) return value;
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : savedAsMongooseKeeps(item)));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      const kept = savedAsMongooseKeeps(item);
      if (kept === undefined) continue;
      if (kept && typeof kept === 'object' && !(kept instanceof Date) && !(kept instanceof mongoose.Types.ObjectId) && !Array.isArray(kept) && Object.keys(kept).length === 0) continue;
      out[key] = kept;
    }
    return out;
  }
  return value;
}

function row(payload) {
  return {
    sequence: 22, prevHash: 'a'.repeat(64), action: 'user.create', entityType: 'User',
    entityId: 'U1', actor: 'A1', timestamp: new Date('2026-12-26T16:27:30.455Z'), payload,
  };
}

test('an Admin user.create payload with an empty jurisdiction verifies after it is saved (the CI case)', () => {
  const payload = { role: 'Admin', schemes: [], jurisdiction: {} };
  const hashAtWrite = computeHash(row(payload));
  const saved = savedAsMongooseKeeps(payload);
  assert.deepEqual(saved, { role: 'Admin', schemes: [] }, 'the empty object is not kept');
  assert.equal(computeHash(row(saved)), hashAtWrite);
});

test('undefined values and nested empty objects do not change the hash once saved', () => {
  const payload = { title: 'Site', deadline: undefined, nested: { note: undefined, inner: {} }, list: [1, undefined] };
  const saved = savedAsMongooseKeeps(payload);
  assert.equal(computeHash(row(saved)), computeHash(row(payload)));
});

test('null, dates and ids are kept as written, so they verify unchanged', () => {
  const objectId = new mongoose.Types.ObjectId();
  const payload = { note: null, at: new Date('2026-12-27T00:00:00.000Z'), task: objectId, hours: 2 };
  const saved = savedAsMongooseKeeps(payload);
  assert.equal(computeHash(row(saved)), computeHash(row(payload)));
});

test('a changed value still changes the hash (tamper detection is kept)', () => {
  assert.notEqual(
    computeHash(row({ role: 'Admin', schemes: [] })),
    computeHash(row({ role: 'Officer', schemes: [] })),
  );
});

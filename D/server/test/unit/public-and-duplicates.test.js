const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { hammingDistance, findClosestDuplicate, normalizeHash } = require('../../../../C/server/utils/perceptualHash');
const Task = require('../../../../B/server/models/Task');

test('perceptual hash validation and normalization', () => {
  assert.equal(normalizeHash('0123456789ABCDEF'), '0123456789abcdef');
  assert.equal(normalizeHash('xyz'), '');
  assert.equal(normalizeHash(''), '');
  assert.equal(normalizeHash(undefined), '');
  assert.equal(normalizeHash('0123'), '');
});

test('hamming distance counts differing bits', () => {
  assert.equal(hammingDistance('0000000000000000', '0000000000000000'), 0);
  assert.equal(hammingDistance('0000000000000000', '0000000000000001'), 1);
  assert.equal(hammingDistance('0000000000000000', 'ffffffffffffffff'), 64);
  assert.equal(hammingDistance('not-a-hash', '0000000000000000'), null);
});

test('findClosestDuplicate respects the similarity threshold', () => {
  const candidates = [
    { id: 'a', hash: '0000000000000000' },
    { id: 'b', hash: 'ffffffffffffffff' },
  ];
  assert.deepEqual(findClosestDuplicate('0000000000000001', candidates), { id: 'a', distance: 1 });
  assert.equal(findClosestDuplicate('5555555555555555', candidates), null);
  assert.equal(findClosestDuplicate('', candidates), null);
  assert.equal(findClosestDuplicate('0000000000000000', []), null);
});

test('new tasks receive an unguessable public token by default', () => {
  const base = {
    title: 'Test task',
    scheme: new mongoose.Types.ObjectId(),
    worksite: { name: 'Site', lat: 13.0, lng: 77.0 },
    assignedTo: new mongoose.Types.ObjectId(),
    assignedBy: new mongoose.Types.ObjectId(),
  };
  const first = new Task(base);
  const second = new Task(base);
  assert.match(first.publicToken, /^[0-9a-f]{36}$/);
  assert.match(second.publicToken, /^[0-9a-f]{36}$/);
  assert.notEqual(first.publicToken, second.publicToken);
});

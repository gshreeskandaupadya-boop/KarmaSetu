import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncEntries, isSameCapture } from '../../src/modules/tasks/offlineSyncCore.js';

const CAPTURED = '2026-12-26T10:00:00.000Z';
function entry(overrides = {}) {
  return { id: 'local-1', taskId: 'T1', capturedAt: CAPTURED, status: 'queued', attempts: 0, remarks: '', ...overrides };
}
function harness({ queue, serverRows = {}, uploadError = null, fetchError = null }) {
  const updates = [];
  const removed = [];
  const uploads = [];
  const progress = [];
  return {
    updates, removed, uploads, progress,
    run: () => syncEntries({
      queue,
      fetchServerEvidence: async (taskId) => {
        if (fetchError) throw fetchError;
        return serverRows[taskId] || [];
      },
      upload: async (e) => { uploads.push(e.id); if (uploadError) throw uploadError; },
      update: async (row) => { updates.push(row); },
      remove: async (id) => { removed.push(id); },
      onProgress: (taskId) => progress.push(taskId),
    }),
  };
}

test('isSameCapture matches within one second and rejects other captures', () => {
  assert.equal(isSameCapture({ capturedAt: CAPTURED }, entry()), true);
  assert.equal(isSameCapture({ capturedAt: '2026-12-26T10:00:00.500Z' }, entry()), true);
  assert.equal(isSameCapture({ capturedAt: '2026-12-26T09:00:00.000Z' }, entry()), false);
  assert.equal(isSameCapture({}, entry()), false);
});

test('an accepted capture is reconciled without being sent again', async () => {
  const h = harness({ queue: [entry()], serverRows: { T1: [{ capturedAt: CAPTURED }] } });
  const result = await h.run();
  assert.deepEqual(result, { synced: 1, failed: 0, conflicts: 0 });
  assert.deepEqual(h.uploads, []);
  assert.deepEqual(h.removed, ['local-1']);
});

test('an earlier accepted capture on the task does not drop a different queued capture', async () => {
  const h = harness({ queue: [entry()], serverRows: { T1: [{ capturedAt: '2026-12-25T08:00:00.000Z' }] } });
  const result = await h.run();
  assert.equal(result.synced, 1);
  assert.deepEqual(h.uploads, ['local-1'], 'the queued capture is uploaded');
});

test('a network failure marks the entry failed with the error, and keeps it for retry', async () => {
  const h = harness({ queue: [entry()], uploadError: { status: 0, message: 'Cannot reach the server' } });
  const result = await h.run();
  assert.deepEqual(result, { synced: 0, failed: 1, conflicts: 0 });
  assert.deepEqual(h.removed, []);
  const last = h.updates.at(-1);
  assert.equal(last.status, 'failed');
  assert.equal(last.attempts, 1);
  assert.equal(last.lastError, 'Cannot reach the server');
});

test('a 503 demo failure is retried successfully on the next pass', async () => {
  const q = [entry()];
  const first = harness({ queue: q, uploadError: { status: 503, message: 'Network lost' } });
  assert.equal((await first.run()).failed, 1);
  const failedRow = first.updates.at(-1);
  const second = harness({ queue: [failedRow] });
  const result = await second.run();
  assert.deepEqual(result, { synced: 1, failed: 0, conflicts: 0 });
  assert.deepEqual(second.removed, ['local-1']);
});

test('a 409 from the server marks the entry as a conflict and keeps it for review', async () => {
  const h = harness({ queue: [entry()], uploadError: { status: 409, message: 'Evidence has already been submitted' } });
  const result = await h.run();
  assert.deepEqual(result, { synced: 0, failed: 0, conflicts: 1 });
  assert.equal(h.updates.at(-1).status, 'conflict');
  assert.deepEqual(h.removed, []);
});

test('conflict entries are not sent again', async () => {
  const h = harness({ queue: [entry({ status: 'conflict' })] });
  const result = await h.run();
  assert.deepEqual(result, { synced: 0, failed: 0, conflicts: 1 });
  assert.deepEqual(h.uploads, []);
});

test('a failed reconcile lookup counts as a failure and does not upload blindly', async () => {
  const h = harness({ queue: [entry()], fetchError: { status: 0, message: 'offline' } });
  const result = await h.run();
  assert.equal(result.failed, 1);
  assert.deepEqual(h.uploads, []);
});

test('several queued captures for one task are each uploaded in order', async () => {
  const queue = [entry({ id: 'a', capturedAt: '2026-12-26T10:00:00.000Z' }), entry({ id: 'b', capturedAt: '2026-12-26T11:00:00.000Z' })];
  const h = harness({ queue });
  const result = await h.run();
  assert.equal(result.synced, 2);
  assert.deepEqual(h.uploads, ['a', 'b']);
  assert.deepEqual(h.progress, ['T1', 'T1']);
});

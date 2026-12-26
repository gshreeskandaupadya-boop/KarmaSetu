const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isValidDraftKey, validateDraftPayload, countByStatus, claimableStatuses, outcomeFor, MAX_DRAFT_BYTES } = require('../../services/offlineSync');

test('draft keys accept the client key format and refuse anything else', () => {
  assert.equal(isValidDraftKey('evidence:task-KS-1042'), true);
  assert.equal(isValidDraftKey('a.b_c-1'), true);
  assert.equal(isValidDraftKey(''), false);
  assert.equal(isValidDraftKey('x'.repeat(121)), false);
  assert.equal(isValidDraftKey('../etc/passwd'), false);
  assert.equal(isValidDraftKey('has space'), false);
  assert.equal(isValidDraftKey(undefined), false);
});

test('draft payloads must be plain objects under the size limit', () => {
  assert.equal(validateDraftPayload({ remarks: 'ok' }), null);
  assert.match(validateDraftPayload([1, 2]), /must be an object/);
  assert.match(validateDraftPayload('text'), /must be an object/);
  assert.match(validateDraftPayload(null), /must be an object/);
  assert.match(validateDraftPayload({ big: 'x'.repeat(MAX_DRAFT_BYTES) }), /larger than 64 KB/);
});

test('queue counts always report all four statuses', () => {
  assert.deepEqual(countByStatus([]), { queued: 0, uploading: 0, failed: 0, synced: 0 });
  assert.deepEqual(countByStatus([{ status: 'queued' }, { status: 'failed' }, { status: 'queued' }, { status: 'bogus' }]), { queued: 2, uploading: 0, failed: 1, synced: 0 });
});

test('a sync run claims queued items only, plus failed items when retry is requested', () => {
  assert.deepEqual(claimableStatuses({}), ['queued']);
  assert.deepEqual(claimableStatuses({ retryFailed: true }), ['queued', 'failed']);
  assert.deepEqual(claimableStatuses({ retryFailed: 'yes' }), ['queued'], 'only a boolean true enables retry');
});

test('a successful apply is synced with the evidence id; any other result is failed with the server message', () => {
  assert.deepEqual(outcomeFor({ status: 201, body: { data: { _id: 'abc' } } }), { status: 'synced', lastError: '', evidenceId: 'abc' });
  const failed = outcomeFor({ status: 409, body: { message: 'Evidence has already been submitted for this task' } });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.evidenceId, null);
  assert.match(failed.lastError, /already been submitted/);
  assert.equal(outcomeFor({ status: 500, body: {} }).lastError, 'Upload could not be applied');
  assert.equal(outcomeFor({ status: 422, body: { message: 'x'.repeat(900) } }).lastError.length, 500);
});

test('the permission matrix maps drafts to the profile grant and sync to the evidence grant', () => {
  const { permissionTarget, isPermissionAllowed, defaultMatrix } = require('../../config/permissionMatrix');
  assert.deepEqual(permissionTarget('/api/drafts/abc', 'PUT'), { resource: 'me', action: 'update' });
  assert.deepEqual(permissionTarget('/api/sync/queue/sync', 'POST'), { resource: 'evidence', action: 'create' });
  const matrix = defaultMatrix();
  assert.equal(isPermissionAllowed(matrix, 'Worker', 'evidence', 'create'), true);
  assert.equal(isPermissionAllowed(matrix, 'Officer', 'evidence', 'create'), false);
});

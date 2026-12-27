/**
 * Pure helpers for the offline queue and local drafts (contract §5). No database access here,
 * so the rules are unit-tested without MongoDB.
 */

const DRAFT_KEY = /^[A-Za-z0-9_.:-]{1,120}$/;
const MAX_DRAFT_BYTES = 64 * 1024;

function isValidDraftKey(key) {
  return typeof key === 'string' && DRAFT_KEY.test(key);
}

/** Returns an error message, or null when the draft payload is acceptable. */
function validateDraftPayload(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return 'Draft data must be an object';
  let size;
  try {
    size = Buffer.byteLength(JSON.stringify(data), 'utf8');
  } catch {
    return 'Draft data must be JSON-serialisable';
  }
  if (size > MAX_DRAFT_BYTES) return 'Draft is larger than 64 KB';
  return null;
}

/** Counts per status, always including all four statuses so the client can render zeros. */
function countByStatus(items) {
  const counts = { queued: 0, uploading: 0, failed: 0, synced: 0 };
  for (const item of items) if (Object.prototype.hasOwnProperty.call(counts, item.status)) counts[item.status] += 1;
  return counts;
}

/**
 * Which queue items a sync run may claim. Queued items always qualify; failed items only when the
 * caller asks to retry them. Uploading items belong to a run in progress and are never claimed.
 */
function claimableStatuses(options = {}) {
  return options.retryFailed === true ? ['queued', 'failed'] : ['queued'];
}

/** Maps a result of applying an item (an HTTP-like status and body) to the next queue status. */
function outcomeFor({ status, body }) {
  if (status >= 200 && status < 300) {
    return { status: 'synced', lastError: '', evidenceId: body?.data?._id ? String(body.data._id) : null };
  }
  const message = String(body?.message || 'Upload could not be applied').slice(0, 500);
  return { status: 'failed', lastError: message, evidenceId: null };
}

module.exports = { isValidDraftKey, validateDraftPayload, countByStatus, claimableStatuses, outcomeFor, MAX_DRAFT_BYTES };

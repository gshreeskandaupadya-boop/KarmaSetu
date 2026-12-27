/**
 * Pure sync logic for queued evidence. No browser or network imports, so it can be
 * unit-tested in Node. The browser wiring lives in offlineEvidenceSync.js.
 *
 * Entry states: queued (never tried), uploading, failed (retry allowed), conflict
 * (server refused: the task is no longer accepting this evidence; kept for review).
 */

const SAME_CAPTURE_WINDOW_MS = 1000;

/** True when a server evidence row is the same capture as the queued entry. */
export function isSameCapture(serverRow, entry) {
  if (!serverRow?.capturedAt || !entry?.capturedAt) return false;
  const a = new Date(serverRow.capturedAt).getTime();
  const b = new Date(entry.capturedAt).getTime();
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= SAME_CAPTURE_WINDOW_MS;
}

/**
 * @param {object} deps
 * @param {Array} deps.queue            queued entries, oldest first
 * @param {(taskId) => Promise<Array>} deps.fetchServerEvidence
 * @param {(entry) => Promise<void>} deps.upload
 * @param {(entry) => Promise<void>} deps.update   persist a changed entry
 * @param {(id) => Promise<void>} deps.remove
 * @param {(taskId) => void} [deps.onProgress]
 * @returns {Promise<{synced:number, failed:number, conflicts:number}>}
 */
export async function syncEntries({ queue, fetchServerEvidence, upload, update, remove, onProgress = () => {} }) {
  let synced = 0;
  let failed = 0;
  let conflicts = 0;
  for (const entry of queue) {
    if (entry.status === 'conflict') { conflicts += 1; continue; }
    try {
      await update({ ...entry, status: 'uploading', lastError: '' });
      // Reconcile: the response may have been lost after the server accepted this capture.
      const serverRows = await fetchServerEvidence(entry.taskId);
      if ((serverRows || []).some((row) => isSameCapture(row, entry))) {
        await remove(entry.id);
        synced += 1;
        onProgress(entry.taskId);
        continue;
      }
      await upload(entry);
      await remove(entry.id);
      synced += 1;
      onProgress(entry.taskId);
    } catch (error) {
      const attempts = (entry.attempts || 0) + 1;
      const isConflict = error?.status === 409;
      if (isConflict) conflicts += 1; else failed += 1;
      await update({
        ...entry,
        attempts,
        status: isConflict ? 'conflict' : 'failed',
        lastError: error?.message || 'Synchronization failed',
      });
    }
  }
  return { synced, failed, conflicts };
}

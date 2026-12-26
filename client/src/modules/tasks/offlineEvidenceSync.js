import api from '../../api/axios';
import { getQueuedEvidence, removeQueueEntry, updateQueueEntry } from './offlineEvidenceStore';

let activeSync = null;

export function syncQueuedEvidence(onProgress = () => {}) {
  if (!navigator.onLine) return Promise.resolve({ synced: 0, remaining: 0 });
  if (activeSync) return activeSync;
  activeSync = (async () => {
    let synced = 0;
    const queue = await getQueuedEvidence();
    for (const entry of queue) {
      try {
        const { data } = await api.get(`/evidence/task/${entry.taskId}`);
        if ((data.data || []).length) {
          // Reconcile a response-lost-after-acceptance case without resending.
          await removeQueueEntry(entry.id);
          synced += 1;
          onProgress(entry.taskId);
          continue;
        }
        const form = new FormData();
        if (entry.photo) form.append('photo', entry.photo, entry.photo.name);
        form.append('remark', entry.remarks || '');
        form.append('location', JSON.stringify({ lat: Number(entry.lat), lng: Number(entry.lng) }));
        form.append('phase', 'initial');
        form.append('capturedAt', entry.capturedAt);
        form.append('geoSource', entry.geoSource || 'manual');
        await api.post(`/tasks/${entry.taskId}/evidence`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 30000 });
        await removeQueueEntry(entry.id);
        synced += 1;
        onProgress(entry.taskId);
      } catch (error) {
        const attempts = (entry.attempts || 0) + 1;
        await updateQueueEntry({ ...entry, attempts, status: error.status === 409 ? 'conflict' : 'queued', lastError: error.message || 'Synchronization failed' });
      }
    }
    const remaining = (await getQueuedEvidence()).length;
    return { synced, remaining };
  })().finally(() => { activeSync = null; });
  return activeSync;
}

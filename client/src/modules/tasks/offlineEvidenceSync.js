import api from '../../api/axios';
import { getQueuedEvidence, removeQueueEntry, updateQueueEntry } from './offlineEvidenceStore';
import { syncEntries } from './offlineSyncCore';

let activeSync = null;

/** Uploads queued evidence through the contract route POST /tasks/:id/evidence. */
export function syncQueuedEvidence(onProgress = () => {}) {
  if (!navigator.onLine) return Promise.resolve({ synced: 0, failed: 0, conflicts: 0, remaining: null });
  if (activeSync) return activeSync;
  activeSync = (async () => {
    const queue = await getQueuedEvidence();
    const result = await syncEntries({
      queue,
      fetchServerEvidence: async (taskId) => {
        const { data } = await api.get(`/tasks/${taskId}/evidence`);
        return data.data || [];
      },
      upload: async (entry) => {
        const form = new FormData();
        if (entry.photo) form.append('photo', entry.photo, entry.photo.name);
        form.append('remark', entry.remarks || '');
        form.append('location', JSON.stringify({ lat: Number(entry.lat), lng: Number(entry.lng) }));
        form.append('phase', 'initial');
        form.append('capturedAt', entry.capturedAt);
        form.append('geoSource', entry.geoSource || 'manual');
        await api.post(`/tasks/${entry.taskId}/evidence`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 30000 });
      },
      update: updateQueueEntry,
      remove: removeQueueEntry,
      onProgress,
    });
    const remaining = (await getQueuedEvidence()).length;
    return { ...result, remaining };
  })().finally(() => { activeSync = null; });
  return activeSync;
}

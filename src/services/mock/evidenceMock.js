import { getDb, isOfflineSync, mockDelay } from './db';
import { requireActor } from './session';
import {
  buildDemoSamplePhotos,
  deleteDraftCore,
  getDraftCore,
  listEvidenceForTask,
  listQueueCore,
  retryQueueItemCore,
  runSyncQueueCore,
  saveDraftCore,
  submitEvidenceCore,
  validateEvidenceInput,
} from './submissionEngine';
import { assertTaskScope, canAccessMockTask, evidenceRulesForTask, findTaskRef } from './engine';
import { forbiddenError, notFoundError } from '../errors';
import { evidenceSummaryText } from '../shared/evidenceRules';

export function normalizeSubmitArgs(a, b) {
  if (typeof a === 'string' && b && typeof b === 'object') {
    return { ...b, taskId: b.taskId || a };
  }
  return a && typeof a === 'object' ? a : {};
}

export const evidenceMock = {
  async listEvidence(taskRef) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const task = await findTaskRef(taskRef, db);
    if (!task) throw notFoundError('Task not found.');
    await assertTaskScope(task, actor);
    return listEvidenceForTask(db, task.id);
  },

  async submitEvidence(a, b) {
    const payload = normalizeSubmitArgs(a, b);
    return submitEvidenceCore(payload);
  },

  async validateEvidence(a, b) {
    const payload = normalizeSubmitArgs(a, b);
    const actor = await requireActor();
    const db = await getDb();
    const task = payload.taskId || payload.ref ? await findTaskRef(payload.taskId || payload.ref, db) : null;
    if (task) await assertTaskScope(task, actor);
    const rules = task ? evidenceRulesForTask(task) : { minPhotos: 2, requireLocation: true, requireRemark: true };
    return validateEvidenceInput(
      { photos: payload.photos || [], remark: payload.remark || '', location: payload.location },
      rules
    );
  },

  async getEvidenceRules(taskRef) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const task = await findTaskRef(taskRef, db);
    if (!task) throw notFoundError('Task not found.');
    await assertTaskScope(task, actor);
    const rules = evidenceRulesForTask(task);
    return {
      rules,
      summary: evidenceSummaryText(rules),
      workflowVersion: task.workflowVersion,
      workflowVersionId: task.workflowVersionId || task.workflowId,
      checklist: task.checklistItems || [],
    };
  },

  async getPhoto(photoId) {
    const actor = await requireActor();
    const db = await getDb();
    const p = await db.get('photos', photoId);
    if (!p) throw notFoundError('Photo not found.');
    if (actor.role !== 'Admin') {
      const [evidence, queue, users, schemes] = await Promise.all([
        db.getAll('evidence'),
        db.getAll('queue'),
        db.getAll('users'),
        db.getAll('schemes'),
      ]);
      const relatedEvidence = evidence.find((item) => item.photoId === photoId || item.photoIds?.includes(photoId)
        || item.beforeEvidenceIds?.includes(photoId) || item.afterEvidenceIds?.includes(photoId));
      const relatedQueue = queue.find((item) => item.ownerUserId === actor.id && item.photoIds?.includes(photoId));
      const taskId = relatedEvidence?.taskId || relatedQueue?.taskId || p.taskId;
      const task = taskId ? await db.get('tasks', taskId) : null;
      if (!task || !canAccessMockTask(task, actor, users, schemes)) throw forbiddenError('You do not have access to this photo (403).');
      if (!relatedEvidence && !relatedQueue && p.ownerUserId !== actor.id) throw forbiddenError('You do not have access to this photo (403).');
    }
    return { ...p, url: p.dataUrl };
  },

  buildSamplePhotos(count = 2, kind = 'road-clean') {
    return buildDemoSamplePhotos(count, kind);
  },

  async getQueue(params = {}) {
    return listQueueCore(params);
  },
  async listQueue(params = {}) {
    return listQueueCore(params);
  },
  async retryQueueItem(id) {
    return retryQueueItemCore(id);
  },
  async syncNow(options = {}) {
    return runSyncQueueCore(options);
  },
  async syncQueue(options = {}) {
    return runSyncQueueCore(options);
  },

  async saveDraft(key, data) {
    if (key && typeof key === 'object') return saveDraftCore(key.id || `draft:${key.taskId}:${key.phase || 'initial'}`, key);
    return saveDraftCore(key, data || {});
  },
  async getDraft(key) {
    return getDraftCore(key);
  },
  async deleteDraft(key) {
    return deleteDraftCore(key);
  },
};

void isOfflineSync;

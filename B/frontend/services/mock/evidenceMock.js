import { getDb, isOfflineSync, mockDelay } from '../../../../A/frontend/services/mock/db';
import { requireActor } from '../../../../A/frontend/services/mock/session';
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
import { assertTaskScope, canViewTask, evidenceRulesForTask, findTaskRef } from '../../../../A/frontend/services/mock/engine';
import { notFoundError } from '../../../../A/frontend/services/errors';
import { evidenceSummaryText } from '../../../../C/frontend/services/shared/evidenceRules';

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
    assertTaskScope(task, actor);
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
    if (task) assertTaskScope(task, actor);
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
    assertTaskScope(task, actor);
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
    void actor;
    const db = await getDb();
    const p = await db.get('photos', photoId);
    if (!p) throw notFoundError('Photo not found.');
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

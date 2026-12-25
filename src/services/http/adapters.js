/**
 * Real backend adapters (HTTP over JWT Bearer) matching API_CONTRACT.md 1:1.
 * Every method signature and resolved value shape matches the mock adapter.
 */
import { httpClient, httpRequest, unwrapResponse, buildParams } from '../httpClient';
import { ApiError, fromHttpError } from '../errors';
import { VILLAGES } from '../shared/constants';
import { downloadBlob } from '../shared/exportBuilders';

function unwrap(res) {
  const data = unwrapResponse(res);
  return data === undefined ? res?.data : data;
}

export const authHttp = {
  async login(identifier, password) {
    const body = typeof identifier === 'string' ? { username: identifier, password } : identifier;
    const res = await httpRequest({ method: 'POST', url: '/auth/login', data: body });
    const data = unwrap(res) || {};
    return {
      user: data.user || data,
      token: data.token || data.accessToken || null,
    };
  },
  async logout() {
    try {
      await httpRequest({ method: 'POST', url: '/auth/logout' });
    } finally {
      try {
        localStorage.removeItem('karmasetu_token');
        localStorage.removeItem('karmasetu_user');
      } catch {
        // ignore
      }
    }
    return { ok: true };
  },
  async me() {
    const res = await httpRequest({ method: 'GET', url: '/auth/me' });
    const data = unwrap(res);
    return data?.user || data;
  },
  async getCurrentUser() {
    try {
      if (typeof localStorage !== 'undefined' && !localStorage.getItem('karmasetu_token')) return null;
    } catch {
      return null;
    }
    try {
      return await authHttp.me();
    } catch {
      return null;
    }
  },
  async setNewPassword(payload = {}) {
    const body = {
      currentPassword: payload.currentPassword || payload.temporaryPassword || '',
      newPassword: payload.newPassword || '',
    };
    const res = await httpRequest({ method: 'POST', url: '/auth/change-password', data: body });
    const data = unwrap(res) || {};
    return { ok: true, user: data.user || data };
  },
};

/**
 * Self-service account adapter (HTTP) — GET /me, PATCH /me, POST /me/password.
 * The server enforces the same contract as the mock adapter: PATCH /me only
 * accepts `phone` and `language` for the signed-in user; role / scope /
 * identity / status attempts are answered 403 (Admin-only, via PATCH
 * /users/:id), and password changes use the app-wide password rules.
 * The adapter forwards the payload unchanged so the server stays the
 * permission authority; the Account page only ever sends phone/language.
 */
export const meHttp = {
  async getMe() {
    const res = await httpRequest({ method: 'GET', url: '/me' });
    const data = unwrap(res);
    return data?.user || data;
  },
  async updateMe(patch = {}) {
    const res = await httpRequest({ method: 'PATCH', url: '/me', data: patch });
    const d = unwrap(res);
    return d?.user || d;
  },
  async changeMyPassword(payload = {}) {
    const body = {
      currentPassword: payload.currentPassword || payload.temporaryPassword || '',
      newPassword: payload.newPassword || '',
    };
    if (payload.confirmPassword !== undefined) body.confirmPassword = payload.confirmPassword;
    const res = await httpRequest({ method: 'POST', url: '/me/password', data: body });
    const data = unwrap(res) || {};
    return { ok: true, user: data.user || data, message: data.message };
  },
  async exportMyData() {
    const res = await httpClient.get('/me/export', { responseType: 'blob' });
    return res.data;
  },
};

export const userHttp = {
  async listUsers(filters = {}) {
    const res = await httpRequest({ method: 'GET', url: '/users', params: buildParams(filters) });
    const data = unwrap(res);
    return Array.isArray(data) ? data : data?.users || [];
  },
  async getUser(id) {
    const res = await httpRequest({ method: 'GET', url: `/users/${encodeURIComponent(id)}` });
    const data = unwrap(res);
    return data?.user || data;
  },
  async createUser(data) {
    const res = await httpRequest({ method: 'POST', url: '/users', data });
    return unwrap(res);
  },
  async updateUser(id, patch) {
    const res = await httpRequest({ method: 'PATCH', url: `/users/${encodeURIComponent(id)}`, data: patch });
    const d = unwrap(res);
    return d?.user || d;
  },
  async unlockUser(id) {
    const res = await httpRequest({ method: 'POST', url: `/users/${encodeURIComponent(id)}/unlock` });
    const d = unwrap(res);
    return d?.user || d;
  },
  async setUserActive(id, isActive) {
    const res = await httpRequest({
      method: 'PATCH',
      url: `/users/${encodeURIComponent(id)}/status`,
      data: { isActive: Boolean(isActive) },
    });
    const d = unwrap(res);
    return d?.user || d;
  },
  async anonymizeUser(id) {
    const res = await httpRequest({ method: 'POST', url: `/users/${encodeURIComponent(id)}/anonymize`, data: {} });
    const d = unwrap(res);
    return d?.user || d;
  },
  async listVillages() {
    try {
      const res = await httpRequest({ method: 'GET', url: '/villages' });
      const d = unwrap(res);
      return Array.isArray(d) ? d : VILLAGES;
    } catch (err) {
      if (err?.status === 404) return VILLAGES;
      throw err;
    }
  },
};

export const workflowHttp = {
  async listSchemes() {
    const res = await httpRequest({ method: 'GET', url: '/schemes' });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.schemes || [];
  },
  async getScheme(idOrCode) {
    const res = await httpRequest({ method: 'GET', url: `/schemes/${encodeURIComponent(idOrCode)}` });
    return unwrap(res);
  },
  async updateScheme(idOrCode, patch) {
    const res = await httpRequest({ method: 'PATCH', url: `/schemes/${encodeURIComponent(idOrCode)}`, data: patch });
    const d = unwrap(res);
    return d?.scheme || d;
  },
  async listWorkflows(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/workflows', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.workflows || [];
  },
  async listLiveWorkflows() {
    const res = await httpRequest({ method: 'GET', url: '/workflows', params: { live: true } });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.workflows || [];
  },
  async getBuilderState(params = {}) {
    const p = typeof params === 'string' ? { schemeId: params } : params;
    const res = await httpRequest({ method: 'GET', url: '/workflows/builder', params: buildParams(p) });
    return unwrap(res);
  },
  async createWorkflowDraft(data = {}) {
    const res = await httpRequest({ method: 'POST', url: '/workflows/drafts', data });
    const d = unwrap(res);
    return d?.workflow || d;
  },
  async saveWorkflowDraft(data = {}) {
    const res = await httpRequest({ method: 'PUT', url: '/workflows/draft', data });
    const d = unwrap(res);
    return d?.workflow || d;
  },
  async validateWorkflow(dataOrId = {}) {
    const body = typeof dataOrId === 'string' ? { workflowId: dataOrId } : dataOrId;
    const res = await httpRequest({ method: 'POST', url: '/workflows/validate', data: body });
    return unwrap(res);
  },
  async publishWorkflow(input = {}) {
    const body = typeof input === 'string' ? { workflowId: input } : input;
    const res = await httpRequest({ method: 'POST', url: '/workflows/publish', data: body });
    const d = unwrap(res);
    return d?.workflow || d;
  },
};

export const taskHttp = {
  async listTasks(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/tasks', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.tasks || [];
  },
  async getTask(ref) {
    const res = await httpRequest({ method: 'GET', url: `/tasks/${encodeURIComponent(ref)}` });
    return unwrap(res);
  },
  async createTask(data) {
    const res = await httpRequest({ method: 'POST', url: '/tasks', data });
    const d = unwrap(res);
    return d?.task || d;
  },
  async assignTask(ref, data) {
    const res = await httpRequest({ method: 'POST', url: `/tasks/${encodeURIComponent(ref)}/assign`, data });
    const d = unwrap(res);
    return d?.task || d;
  },
  async startWork(ref) {
    const res = await httpRequest({ method: 'POST', url: `/tasks/${encodeURIComponent(ref)}/start`, data: {} });
    const d = unwrap(res);
    return d?.task || d;
  },
  async claimReview(ref) {
    const res = await httpRequest({ method: 'POST', url: `/tasks/${encodeURIComponent(ref)}/review/start`, data: {} });
    const d = unwrap(res);
    return d?.task || d;
  },
  async approveReview(ref, data = {}) {
    const res = await httpRequest({
      method: 'POST',
      url: `/tasks/${encodeURIComponent(ref)}/review/approve`,
      data,
    });
    const d = unwrap(res);
    return d?.task || d;
  },
  async rejectReview(ref, data = {}) {
    const res = await httpRequest({
      method: 'POST',
      url: `/tasks/${encodeURIComponent(ref)}/review/reject`,
      data,
    });
    return unwrap(res);
  },
  async getVerification(ref) {
    const res = await httpRequest({ method: 'GET', url: `/tasks/${encodeURIComponent(ref)}/verification` });
    return unwrap(res);
  },
  async verifyCorrection(ref, data = {}) {
    const res = await httpRequest({
      method: 'POST',
      url: `/tasks/${encodeURIComponent(ref)}/verification/verify`,
      data,
    });
    return unwrap(res);
  },
  async rejectAgain(ref, data = {}) {
    const res = await httpRequest({
      method: 'POST',
      url: `/tasks/${encodeURIComponent(ref)}/verification/reject`,
      data,
    });
    return unwrap(res);
  },
  async getCloseChecklist(ref) {
    const res = await httpRequest({ method: 'GET', url: `/tasks/${encodeURIComponent(ref)}/close-checklist` });
    return unwrap(res);
  },
  async closeTask(ref, data = {}) {
    const res = await httpRequest({
      method: 'POST',
      url: `/tasks/${encodeURIComponent(ref)}/close`,
      data,
    });
    const d = unwrap(res);
    return d?.task || d;
  },
  async getClosureRecord(ref) {
    const res = await httpRequest({ method: 'GET', url: `/tasks/${encodeURIComponent(ref)}/closure-record` });
    return unwrap(res);
  },
  async listEscalations(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/escalations', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.escalations || [];
  },
  async resolveEscalation(id, reason) {
    const res = await httpRequest({
      method: 'POST',
      url: `/escalations/${encodeURIComponent(id)}/resolve`,
      data: { reason },
    });
    return unwrap(res);
  },
  async submitEvidence(a, b) {
    return evidenceHttp.submitEvidence(a, b);
  },
  async getQueue() {
    const res = await httpRequest({ method: 'GET', url: '/sync/queue' });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.items || [];
  },
  async retryQueueItem(id) {
    const res = await httpRequest({ method: 'POST', url: `/sync/queue/${encodeURIComponent(id)}/retry` });
    const d = unwrap(res);
    return d?.item || d;
  },
  async syncNow(options = {}) {
    const res = await httpRequest({ method: 'POST', url: '/sync/queue/sync', data: options });
    return unwrap(res);
  },
  async saveDraft(key, data) {
    const res = await httpRequest({ method: 'PUT', url: `/drafts/${encodeURIComponent(key)}`, data: { key, data } });
    return unwrap(res);
  },
  async getDraft(key) {
    try {
      const res = await httpRequest({ method: 'GET', url: `/drafts/${encodeURIComponent(key)}` });
      return unwrap(res) || null;
    } catch (err) {
      if (err?.status === 404) return null;
      throw err;
    }
  },
  async deleteDraft(key) {
    const res = await httpRequest({ method: 'POST', url: `/drafts/${encodeURIComponent(key)}/discard` });
    return unwrap(res);
  },
  async getDemoState() {
    const res = await httpRequest({ method: 'GET', url: '/demo/state' });
    return unwrap(res);
  },
  async setSimulatedOffline(value) {
    const res = await httpRequest({ method: 'POST', url: '/demo/offline', data: { offline: Boolean(value) } });
    return unwrap(res);
  },
  async advanceTime(hours = 24) {
    const res = await httpRequest({ method: 'POST', url: '/demo/advance-time', data: { hours } });
    return unwrap(res);
  },
  async setFailNextUpload(value = true) {
    const res = await httpRequest({ method: 'POST', url: '/demo/fail-next-upload', data: { fail: Boolean(value) } });
    return unwrap(res);
  },
  async resetDemoData() {
    const res = await httpRequest({ method: 'POST', url: '/demo/reset', data: {} });
    return unwrap(res);
  },
};

async function photoToBlobFile(photo) {
  if (!photo) return null;
  if (typeof Blob !== 'undefined' && photo instanceof Blob) return photo;
  if (photo.file) return photoToBlobFile(photo.file);
  const src = photo.dataUrl || photo.url || photo.localUrl || '';
  if (!src || !src.startsWith('data:')) return null;
  try {
    const blob = await (await fetch(src)).blob();
    return new File([blob], photo.name || 'evidence.jpg', { type: blob.type || photo.type || 'image/jpeg' });
  } catch {
    return null;
  }
}

export const evidenceHttp = {
  async listEvidence(taskRef) {
    const res = await httpRequest({ method: 'GET', url: `/evidence/task/${encodeURIComponent(taskRef)}` });
    const d = unwrap(res);
    const rows = Array.isArray(d) ? d : d?.evidence || [];
    return rows.map((row) => ({
      ...row,
      id: row.id || row._id,
      photoId: row._id,
      url: row.url || row.photoPath || '',
    }));
  },
  async submitEvidence(a, b) {
    const payload = typeof a === 'string' && b ? { ...b, taskId: a } : a;
    const form = new FormData();
    form.append('taskId', payload.taskId || payload.taskCode || '');
    const loc = payload.location || {};
    const lat = loc.lat ?? loc.latitude;
    const lng = loc.lng ?? loc.longitude;
    if (lat !== undefined && lat !== null && lat !== '') form.append('lat', String(lat));
    if (lng !== undefined && lng !== null && lng !== '') form.append('lng', String(lng));
    form.append('capturedAt', payload.capturedAt || new Date().toISOString());
    form.append('remarks', payload.remark || payload.remarks || '');
    form.append('geoSource', payload.geoSource || (lat !== undefined && lat !== null ? 'browser' : 'worksite'));
    if (payload.perceptualHash) form.append('perceptualHash', payload.perceptualHash);
    const first = (payload.photos || [])[0] || payload.photo;
    if (first) {
      const file = await photoToBlobFile(first);
      if (file) form.append('photo', file, file.name || 'evidence.jpg');
    }
    const res = await httpRequest({ method: 'POST', url: '/evidence', data: form });
    return unwrap(res);
  },
  async validateEvidence(a, b) {
    const payload = typeof a === 'string' && b ? { ...b, taskId: a } : a;
    const res = await httpRequest({
      method: 'POST',
      url: '/evidence/validate',
      data: payload,
    });
    return unwrap(res);
  },
  async getEvidenceRules(taskRef) {
    const res = await httpRequest({ method: 'GET', url: `/tasks/${encodeURIComponent(taskRef)}/evidence-rules` });
    return unwrap(res);
  },
  async getPhoto(photoId) {
    const base = String(httpClient.defaults?.baseURL || '').replace(/\/$/, '');
    const url = `${base}/evidence/file/${encodeURIComponent(photoId)}`;
    return { id: photoId, url, dataUrl: url };
  },
  buildSamplePhotos() {
    return [];
  },
  async getQueue() {
    return taskHttp.getQueue();
  },
  async retryQueueItem(id) {
    return taskHttp.retryQueueItem(id);
  },
  async syncNow(options) {
    return taskHttp.syncNow(options);
  },
  async saveDraft(key, data) {
    return taskHttp.saveDraft(key, data);
  },
  async getDraft(key) {
    return taskHttp.getDraft(key);
  },
  async deleteDraft(key) {
    return taskHttp.deleteDraft(key);
  },
};

export const issueHttp = {
  async listIssues(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/issues', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.issues || [];
  },
  async getIssue(ref) {
    const res = await httpRequest({ method: 'GET', url: `/issues/${encodeURIComponent(ref)}` });
    return unwrap(res);
  },
  async createIssue(data) {
    const res = await httpRequest({ method: 'POST', url: '/issues', data });
    return unwrap(res);
  },
  async raiseGrievance(data) {
    const res = await httpRequest({ method: 'POST', url: '/grievances', data });
    return unwrap(res);
  },
  async assignCorrectiveAction(issueRef, data) {
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(issueRef)}/corrective-actions`,
      data,
    });
    return unwrap(res);
  },
  async listCorrectiveActions(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/corrective-actions', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.correctiveActions || [];
  },
  async getCorrectiveAction(ref) {
    const res = await httpRequest({ method: 'GET', url: `/corrective-actions/${encodeURIComponent(ref)}` });
    return unwrap(res);
  },
  async reassignIssue(ref, data) {
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(ref)}/reassign`,
      data,
    });
    return unwrap(res);
  },
  async addComment(issueRef, textOrObj) {
    const body = typeof textOrObj === 'string' ? { text: textOrObj } : textOrObj;
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(issueRef)}/comments`,
      data: body,
    });
    return unwrap(res);
  },
  async resolveIssue(issueRef, data = {}) {
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(issueRef)}/resolve`,
      data,
    });
    return unwrap(res);
  },
};

async function blobFromHttp(url, params) {
  const res = await httpRequest({
    method: 'GET',
    url,
    params: buildParams(params),
    responseType: 'blob',
  });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
  return blob;
}

export const reportHttp = {
  async getReports(filters = {}) {
    const res = await httpRequest({ method: 'GET', url: '/reports/summary', params: buildParams(filters) });
    return unwrap(res);
  },
  async getOverviewSummary() {
    const res = await httpRequest({ method: 'GET', url: '/reports/admin-overview' });
    return unwrap(res);
  },
  async exportTasksCsv(filters = {}) {
    return blobFromHttp('/reports/export.csv', filters);
  },
  async exportTasksPdf(filters = {}) {
    return blobFromHttp('/reports/export.pdf', filters);
  },
  async downloadTasksCsv(filters = {}) {
    const blob = await reportHttp.exportTasksCsv(filters);
    const filename = 'karmasetu-tasks-report.csv';
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
  async downloadTasksPdf(filters = {}) {
    const blob = await reportHttp.exportTasksPdf(filters);
    const filename = 'karmasetu-tasks-report.pdf';
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
  async exportClosureCsv(ref) {
    return blobFromHttp(`/tasks/${encodeURIComponent(ref)}/closure-record.csv`);
  },
  async exportClosurePdf(ref) {
    return blobFromHttp(`/tasks/${encodeURIComponent(ref)}/closure-record.pdf`);
  },
  async downloadClosureCsv(ref) {
    const blob = await reportHttp.exportClosureCsv(ref);
    const filename = `karmasetu-closure-${ref}.csv`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
  async downloadClosurePdf(ref) {
    const blob = await reportHttp.exportClosurePdf(ref);
    const filename = `karmasetu-closure-${ref}.pdf`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
};

export const notificationHttp = {
  async listNotifications(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/notifications', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.notifications || [];
  },
  async getBellSummary() {
    const list = await notificationHttp.listNotifications({ limit: 12 });
    const unreadCount = list.filter((n) => !n.read).length;
    return { notifications: list, unreadCount };
  },
  async getUnreadCount() {
    const list = await notificationHttp.listNotifications({ unreadOnly: true });
    return list.length;
  },
  async markRead(id) {
    const res = await httpRequest({ method: 'POST', url: `/notifications/${encodeURIComponent(id)}/read` });
    const d = unwrap(res);
    return d?.notification || d;
  },
  async markAllRead() {
    const res = await httpRequest({ method: 'POST', url: '/notifications/read-all' });
    return unwrap(res);
  },
};

export const auditHttp = {
  async listAudit(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/audit', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.entries || d?.audit || [];
  },
  async verifyChain() {
    const res = await httpRequest({ method: 'GET', url: '/audit/chain' });
    return unwrap(res);
  },
  async getTaskAudit(ref) {
    const res = await httpRequest({ method: 'GET', url: '/audit', params: buildParams({ entityId: ref, limit: 200 }) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.entries || d?.timeline || [];
  },
  async listAnchors() {
    const res = await httpRequest({ method: 'GET', url: '/audit/anchors' });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.anchors || [];
  },
  async createAnchor(note = '') {
    const res = await httpRequest({ method: 'POST', url: '/audit/anchors', data: { note } });
    return unwrap(res);
  },
  async verifyAnchor(id) {
    const res = await httpRequest({ method: 'GET', url: `/audit/anchors/${encodeURIComponent(id)}/verify` });
    return unwrap(res);
  },
};

void httpClient;
void fromHttpError;
void ApiError;

import { IS_MOCK } from '../../../A/frontend/config';
import { ensureMockReady } from '../../../A/frontend/services/mock/boot';
import { taskMock } from './mock/taskMock';
import { evidenceMock } from './mock/evidenceMock';
import { demoMock } from '../../../D/frontend/services/mock/demoMock';
import { taskHttp } from '../../../A/frontend/services/http/adapters';

async function mockWrap(fn) {
  await ensureMockReady();
  return fn();
}

export const taskService = {
  async listTasks(params = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.listTasks(params));
    return taskHttp.listTasks(params);
  },

  async getTasks(params = {}) {
    return taskService.listTasks(params);
  },

  async getTask(ref) {
    if (IS_MOCK) return mockWrap(() => taskMock.getTask(ref));
    return taskHttp.getTask(ref);
  },

  async getTaskBundle(ref) {
    return taskService.getTask(ref);
  },

  async createTask(data) {
    if (IS_MOCK) return mockWrap(() => taskMock.createTask(data));
    return taskHttp.createTask(data);
  },

  async assignTask(ref, data) {
    if (IS_MOCK) return mockWrap(() => taskMock.assignTask(ref, data));
    return taskHttp.assignTask(ref, data);
  },

  async startWork(ref) {
    if (IS_MOCK) return mockWrap(() => taskMock.startWork(ref));
    return taskHttp.startWork(ref);
  },

  async claimReview(ref) {
    if (IS_MOCK) return mockWrap(() => taskMock.claimReview(ref));
    return taskHttp.claimReview(ref);
  },

  async reviewTask(ref, payload = {}) {
    const approved = payload.approved !== undefined
      ? Boolean(payload.approved)
      : String(payload.decision || '').toLowerCase() !== 'reject';
    if (approved) return taskService.approveReview(ref, payload);
    return taskService.rejectReview(ref, payload);
  },

  async approveReview(ref, data = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.approveReview(ref, data));
    return taskHttp.approveReview(ref, data);
  },

  async rejectReview(ref, data = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.rejectReview(ref, data));
    return taskHttp.rejectReview(ref, data);
  },

  async rejectTask(ref, data = {}) {
    return taskService.rejectReview(ref, data);
  },

  async getVerification(ref) {
    if (IS_MOCK) return mockWrap(() => taskMock.getVerification(ref));
    return taskHttp.getVerification(ref);
  },

  async verifyCorrection(ref, data = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.verifyCorrection(ref, data));
    return taskHttp.verifyCorrection(ref, data);
  },

  async approveCorrection(ref, data = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.approveCorrection(ref, data));
    return taskHttp.verifyCorrection(ref, { ...data, decision: 'approve' });
  },

  async rejectAgain(ref, data = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.rejectAgain(ref, data));
    return taskHttp.rejectAgain(ref, data);
  },

  async rejectCorrection(ref, data = {}) {
    return taskService.rejectAgain(ref, data);
  },

  async getCloseChecklist(ref) {
    if (IS_MOCK) return mockWrap(() => taskMock.getCloseChecklist(ref));
    return taskHttp.getCloseChecklist(ref);
  },

  async getClosingConditions(ref) {
    return taskService.getCloseChecklist(ref);
  },

  async closeTask(ref, data = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.closeTask(ref, data));
    return taskHttp.closeTask(ref, data);
  },

  async getClosureRecord(ref) {
    if (IS_MOCK) return mockWrap(() => taskMock.getClosureRecord(ref));
    return taskHttp.getClosureRecord(ref);
  },

  async getClosure(ref) {
    return taskService.getClosureRecord(ref);
  },

  async listEscalations(params = {}) {
    if (IS_MOCK) return mockWrap(() => taskMock.listEscalations(params));
    return taskHttp.listEscalations(params);
  },

  async resolveEscalation(id, reason) {
    if (IS_MOCK) return mockWrap(() => taskMock.resolveEscalation(id, reason));
    return taskHttp.resolveEscalation(id, reason);
  },

  // Evidence submission & offline queue convenience methods (shared with evidenceService).
  async submitEvidence(a, b) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.submitEvidence(a, b));
    return taskHttp.submitEvidence(a, b);
  },
  async submitWork(a, b) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.submitEvidence(a, b));
    return taskHttp.submitEvidence(a, b);
  },
  async listEvidence(taskRef) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.listEvidence(taskRef));
    const d = await taskHttp.getTask(taskRef);
    return d?.evidence || [];
  },

  async getQueue() {
    if (IS_MOCK) return mockWrap(() => evidenceMock.getQueue());
    return taskHttp.getQueue();
  },
  async listQueue() {
    return taskService.getQueue();
  },
  async retryQueueItem(id) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.retryQueueItem(id));
    return taskHttp.retryQueueItem(id);
  },
  async retryQueue(id) {
    return taskService.retryQueueItem(id);
  },
  async syncNow(options = {}) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.syncNow(options));
    return taskHttp.syncNow(options);
  },
  async syncQueue(options = {}) {
    return taskService.syncNow(options);
  },
  async saveDraft(key, data) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.saveDraft(key, data));
    return taskHttp.saveDraft(key, data);
  },
  async getDraft(key) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.getDraft(key));
    return taskHttp.getDraft(key);
  },
  async deleteDraft(key) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.deleteDraft(key));
    return taskHttp.deleteDraft(key);
  },

  // Demo simulation controls (mock panel, mock backend behaviour).
  async getDemoState() {
    if (IS_MOCK) return demoMock.getDemoState();
    return taskHttp.getDemoState();
  },
  async setSimulatedOffline(value) {
    if (IS_MOCK) return demoMock.setSimulatedOffline(value);
    return taskHttp.setSimulatedOffline(value);
  },
  async setOffline(value) {
    return taskService.setSimulatedOffline(value);
  },
  async advanceTime(hours = 24) {
    if (IS_MOCK) return demoMock.advanceTime(hours);
    return taskHttp.advanceTime(hours);
  },
  async setFailNextUpload(value = true) {
    if (IS_MOCK) return demoMock.setFailNextUpload(value);
    return taskHttp.setFailNextUpload(value);
  },
  async resetDemoData() {
    if (IS_MOCK) return demoMock.resetDemoData();
    return taskHttp.resetDemoData();
  },
  async resetDemo() {
    return taskService.resetDemoData();
  },
};

export default taskService;

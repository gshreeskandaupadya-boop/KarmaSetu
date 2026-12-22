import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { evidenceMock } from './mock/evidenceMock';
import { demoMock } from './mock/demoMock';
import { evidenceHttp } from './http/adapters';

async function mockWrap(fn) {
  await ensureMockReady();
  return fn();
}

export const evidenceService = {
  async listEvidence(taskRef) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.listEvidence(taskRef));
    return evidenceHttp.listEvidence(taskRef);
  },

  async submitEvidence(a, b) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.submitEvidence(a, b));
    return evidenceHttp.submitEvidence(a, b);
  },

  async submit(a, b) {
    return evidenceService.submitEvidence(a, b);
  },

  async validateEvidence(a, b) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.validateEvidence(a, b));
    return evidenceHttp.validateEvidence(a, b);
  },

  async getEvidenceRules(taskRef) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.getEvidenceRules(taskRef));
    return evidenceHttp.getEvidenceRules(taskRef);
  },

  async getPhoto(photoId) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.getPhoto(photoId));
    return evidenceHttp.getPhoto(photoId);
  },

  buildSamplePhotos(count = 2, kind = 'road-clean') {
    if (IS_MOCK) return evidenceMock.buildSamplePhotos(count, kind);
    return evidenceHttp.buildSamplePhotos(count, kind);
  },

  async getQueue() {
    if (IS_MOCK) return mockWrap(() => evidenceMock.getQueue());
    return evidenceHttp.getQueue();
  },
  async listQueue() {
    return evidenceService.getQueue();
  },
  async retryQueueItem(id) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.retryQueueItem(id));
    return evidenceHttp.retryQueueItem(id);
  },
  async retryQueue(id) {
    return evidenceService.retryQueueItem(id);
  },
  async syncNow(options = {}) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.syncNow(options));
    return evidenceHttp.syncNow(options);
  },
  async syncQueue(options = {}) {
    return evidenceService.syncNow(options);
  },

  async saveDraft(key, data) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.saveDraft(key, data));
    return evidenceHttp.saveDraft(key, data);
  },
  async getDraft(key) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.getDraft(key));
    return evidenceHttp.getDraft(key);
  },
  async deleteDraft(key) {
    if (IS_MOCK) return mockWrap(() => evidenceMock.deleteDraft(key));
    return evidenceHttp.deleteDraft(key);
  },

  async getDemoState() {
    if (IS_MOCK) return demoMock.getDemoState();
    return evidenceService.getDemoStateHttp ? evidenceService.getDemoStateHttp() : null;
  },
};

export default evidenceService;

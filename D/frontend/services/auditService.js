import { IS_MOCK } from '../../../A/frontend/config';
import { ensureMockReady } from '../../../A/frontend/services/mock/boot';
import { auditMock } from './mock/analyticsMock';
import { auditHttp } from '../../../A/frontend/services/http/adapters';

async function mockWrap(fn) {
  await ensureMockReady();
  return fn();
}

export const auditService = {
  async listAudit(params = {}) {
    if (IS_MOCK) return mockWrap(() => auditMock.listAudit(params));
    return auditHttp.listAudit(params);
  },

  async getAuditLog(params = {}) {
    return auditService.listAudit(params);
  },

  async verifyChain() {
    if (IS_MOCK) return mockWrap(() => auditMock.verifyChain());
    return auditHttp.verifyChain();
  },

  async verifyAuditChain() {
    return auditService.verifyChain();
  },

  async getTaskAudit(ref) {
    if (IS_MOCK) return mockWrap(() => auditMock.getTaskAudit(ref));
    return auditHttp.getTaskAudit(ref);
  },

  async listAnchors() {
    if (IS_MOCK) return mockWrap(() => auditMock.listAnchors());
    return auditHttp.listAnchors();
  },

  async createAnchor(note = '') {
    if (IS_MOCK) return mockWrap(() => auditMock.createAnchor(note));
    return auditHttp.createAnchor(note);
  },

  async verifyAnchor(id) {
    if (IS_MOCK) return mockWrap(() => auditMock.verifyAnchor(id));
    return auditHttp.verifyAnchor(id);
  },
};

export default auditService;

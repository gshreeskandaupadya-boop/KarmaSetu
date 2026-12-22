import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { auditMock } from './mock/analyticsMock';
import { auditHttp } from './http/adapters';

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
};

export default auditService;

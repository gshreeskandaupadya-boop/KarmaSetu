import { IS_MOCK } from '../../../A/frontend/config';
import { ensureMockReady } from '../../../A/frontend/services/mock/boot';
import { issueMock } from './mock/issueMock';
import { issueHttp } from '../../../A/frontend/services/http/adapters';

async function mockWrap(fn) {
  await ensureMockReady();
  return fn();
}

export const issueService = {
  async listIssues(params = {}) {
    if (IS_MOCK) return mockWrap(() => issueMock.listIssues(params));
    return issueHttp.listIssues(params);
  },

  async listGrievances(params = {}) {
    return issueService.listIssues({ ...params, type: 'grievance' });
  },

  async getIssue(ref) {
    if (IS_MOCK) return mockWrap(() => issueMock.getIssue(ref));
    return issueHttp.getIssue(ref);
  },

  async createIssue(data = {}) {
    if (IS_MOCK) return mockWrap(() => issueMock.createIssue(data));
    return issueHttp.createIssue(data);
  },

  async reportProblem(data = {}) {
    return issueService.createIssue(data);
  },

  async raiseGrievance(data = {}) {
    if (IS_MOCK) return mockWrap(() => issueMock.raiseGrievance(data));
    return issueHttp.raiseGrievance(data);
  },

  async createGrievance(data = {}) {
    return issueService.raiseGrievance(data);
  },

  async assignCorrectiveAction(issueRef, data = {}) {
    if (IS_MOCK) return mockWrap(() => issueMock.assignCorrectiveAction(issueRef, data));
    return issueHttp.assignCorrectiveAction(issueRef, data);
  },

  async listCorrectiveActions(params = {}) {
    if (IS_MOCK) return mockWrap(() => issueMock.listCorrectiveActions(params));
    return issueHttp.listCorrectiveActions(params);
  },

  async getCorrectiveActions(params = {}) {
    return issueService.listCorrectiveActions(params);
  },

  async getCorrectiveAction(ref) {
    if (IS_MOCK) return mockWrap(() => issueMock.getCorrectiveAction(ref));
    return issueHttp.getCorrectiveAction(ref);
  },

  async reassignIssue(issueRef, data = {}) {
    if (IS_MOCK) return mockWrap(() => issueMock.reassignIssue(issueRef, data));
    return issueHttp.reassignIssue(issueRef, data);
  },

  async addComment(issueRef, textOrObj) {
    if (IS_MOCK) return mockWrap(() => issueMock.addComment(issueRef, textOrObj));
    return issueHttp.addComment(issueRef, textOrObj);
  },

  async addIssueComment(issueRef, textOrObj) {
    return issueService.addComment(issueRef, textOrObj);
  },

  async resolveIssue(issueRef, data = {}) {
    if (IS_MOCK) return mockWrap(() => issueMock.resolveIssue(issueRef, data));
    return issueHttp.resolveIssue(issueRef, data);
  },
};

export default issueService;

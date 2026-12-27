import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { workflowMock } from './mock/workflowMock';
import { workflowHttp } from './http/adapters';
import { STAGES_FOR_BUILDER } from './shared/constants';

export const workflowService = {
  async listSchemes() {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.listSchemes();
    }
    return workflowHttp.listSchemes();
  },

  async getScheme(idOrCode) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.getScheme(idOrCode);
    }
    return workflowHttp.getScheme(idOrCode);
  },

  async updateScheme(idOrCode, patch) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.updateScheme(idOrCode, patch);
    }
    return workflowHttp.updateScheme(idOrCode, patch);
  },

  async listWorkflows(params = {}) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.listWorkflows(params);
    }
    return workflowHttp.listWorkflows(params);
  },

  async listLiveWorkflows() {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.listLiveWorkflows();
    }
    return workflowHttp.listLiveWorkflows();
  },

  async listActiveWorkflows() {
    return workflowService.listLiveWorkflows();
  },

  async getBuilderState(params = {}) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.getBuilderState(params);
    }
    return workflowHttp.getBuilderState(params);
  },

  async getWorkflowBuilder(params = {}) {
    return workflowService.getBuilderState(params);
  },

  async createWorkflowDraft(data = {}) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.createWorkflowDraft(data);
    }
    return workflowHttp.createWorkflowDraft(data);
  },

  async saveWorkflowDraft(data = {}) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.saveWorkflowDraft(data);
    }
    return workflowHttp.saveWorkflowDraft(data);
  },

  async saveDraft(data = {}) {
    return workflowService.saveWorkflowDraft(data);
  },

  async validateWorkflow(input = {}) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.validateWorkflow(input);
    }
    return workflowHttp.validateWorkflow(input);
  },

  async publishWorkflow(input = {}) {
    if (IS_MOCK) {
      await ensureMockReady();
      return workflowMock.publishWorkflow(input);
    }
    return workflowHttp.publishWorkflow(input);
  },

  stageTemplate() {
    return JSON.parse(JSON.stringify(STAGES_FOR_BUILDER));
  },
};

export default workflowService;

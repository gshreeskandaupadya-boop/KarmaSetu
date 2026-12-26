import { IS_MOCK } from '../../../A/frontend/config';
import { ensureMockReady } from '../../../A/frontend/services/mock/boot';
import {
  reportMock,
  downloadTasksCsvCore,
  downloadTasksPdfCore,
  downloadClosureCsvCore,
  downloadClosurePdfCore,
  exportTasksCsvCore,
  exportTasksPdfCore,
  exportClosureCsvCore,
  exportClosurePdfCore,
} from './mock/analyticsMock';
import { reportHttp } from '../../../A/frontend/services/http/adapters';

async function mockWrap(fn) {
  await ensureMockReady();
  return fn();
}

export const reportService = {
  async getReports(filters = {}) {
    if (IS_MOCK) return mockWrap(() => reportMock.getReports(filters));
    return reportHttp.getReports(filters);
  },

  async getReport(filters = {}) {
    return reportService.getReports(filters);
  },

  async getOverviewSummary() {
    if (IS_MOCK) return mockWrap(() => reportMock.getOverviewSummary());
    return reportHttp.getOverviewSummary();
  },

  async getAdminOverview() {
    return reportService.getOverviewSummary();
  },

  async exportTasksCsv(filters = {}) {
    if (IS_MOCK) return mockWrap(() => exportTasksCsvCore(filters));
    return reportHttp.exportTasksCsv(filters);
  },

  async exportTasksPdf(filters = {}) {
    if (IS_MOCK) return mockWrap(() => exportTasksPdfCore(filters));
    return reportHttp.exportTasksPdf(filters);
  },

  async downloadTasksCsv(filters = {}) {
    if (IS_MOCK) return mockWrap(() => downloadTasksCsvCore(filters));
    return reportHttp.downloadTasksCsv(filters);
  },

  async downloadTasksPdf(filters = {}) {
    if (IS_MOCK) return mockWrap(() => downloadTasksPdfCore(filters));
    return reportHttp.downloadTasksPdf(filters);
  },

  async exportClosureCsv(ref) {
    if (IS_MOCK) return mockWrap(() => exportClosureCsvCore(ref));
    return reportHttp.exportClosureCsv(ref);
  },

  async exportClosurePdf(ref) {
    if (IS_MOCK) return mockWrap(() => exportClosurePdfCore(ref));
    return reportHttp.exportClosurePdf(ref);
  },

  async downloadClosureCsv(ref) {
    if (IS_MOCK) return mockWrap(() => downloadClosureCsvCore(ref));
    return reportHttp.downloadClosureCsv(ref);
  },

  async downloadClosurePdf(ref) {
    if (IS_MOCK) return mockWrap(() => downloadClosurePdfCore(ref));
    return reportHttp.downloadClosurePdf(ref);
  },
};

export default reportService;

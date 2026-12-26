import { IS_MOCK } from '../../../A/frontend/config';
import { ensureMockReady } from '../../../A/frontend/services/mock/boot';
import { notificationMock } from './mock/analyticsMock';
import { notificationHttp } from '../../../A/frontend/services/http/adapters';

async function mockWrap(fn) {
  await ensureMockReady();
  return fn();
}

export const notificationService = {
  async listNotifications(params = {}) {
    if (IS_MOCK) return mockWrap(() => notificationMock.listNotifications(params));
    return notificationHttp.listNotifications(params);
  },

  async getBellSummary() {
    if (IS_MOCK) return mockWrap(() => notificationMock.getBellSummary());
    return notificationHttp.getBellSummary();
  },

  async getSummary() {
    return notificationService.getBellSummary();
  },

  async getUnreadCount() {
    if (IS_MOCK) return mockWrap(() => notificationMock.getUnreadCount());
    return notificationHttp.getUnreadCount();
  },

  async markRead(id) {
    if (IS_MOCK) return mockWrap(() => notificationMock.markRead(id));
    return notificationHttp.markRead(id);
  },

  async markAsRead(id) {
    return notificationService.markRead(id);
  },

  async markAllRead() {
    if (IS_MOCK) return mockWrap(() => notificationMock.markAllRead());
    return notificationHttp.markAllRead();
  },
};

export default notificationService;

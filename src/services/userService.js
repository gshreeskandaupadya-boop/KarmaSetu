import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { userMock } from './mock/authUsersMock';
import { userHttp } from './http/adapters';

export const userService = {
  async listUsers(filters = {}) {
    if (IS_MOCK) {
      await ensureMockReady();
      return userMock.listUsers(filters);
    }
    return userHttp.listUsers(filters);
  },

  async getUser(id) {
    if (IS_MOCK) {
      await ensureMockReady();
      return userMock.getUser(id);
    }
    return userHttp.getUser(id);
  },

  async createUser(data) {
    if (IS_MOCK) {
      await ensureMockReady();
      return userMock.createUser(data);
    }
    return userHttp.createUser(data);
  },

  async updateUser(id, patch) {
    if (IS_MOCK) {
      await ensureMockReady();
      return userMock.updateUser(id, patch);
    }
    return userHttp.updateUser(id, patch);
  },

  async unlockUser(id) {
    if (IS_MOCK) {
      await ensureMockReady();
      return userMock.unlockUser(id);
    }
    return userHttp.unlockUser(id);
  },

  async setUserActive(id, isActive) {
    if (IS_MOCK) {
      await ensureMockReady();
      return userMock.setUserStatus(id, isActive);
    }
    return userHttp.setUserActive(id, isActive);
  },

  async setUserStatus(id, isActive) {
    return userService.setUserActive(id, isActive);
  },

  async anonymizeUser(id) {
    if (IS_MOCK) {
      await ensureMockReady();
      return userMock.anonymizeUser(id);
    }
    return userHttp.anonymizeUser(id);
  },

  async activateUser(id) {
    return userService.setUserActive(id, true);
  },

  async deactivateUser(id) {
    return userService.setUserActive(id, false);
  },

  async listVillages() {
    if (IS_MOCK) return userMock.listVillages();
    return userHttp.listVillages();
  },
};

export default userService;

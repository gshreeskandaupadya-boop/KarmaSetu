import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { accountMock } from './mock/authUsersMock';
import { meHttp } from './http/adapters';

/**
 * Self-service account facade (`/account` page).
 *
 * Delegates to the mock adapter (`accountMock`) or the HTTP adapter
 * (`meHttp`: GET /me, PATCH /me, POST /me/password) exactly like the other
 * `*Service` facades. Successful updates refresh the cached session user so
 * shells and the AuthContext stay in sync.
 */
function cacheUser(user) {
  try {
    if (user) localStorage.setItem('karmasetu_user', JSON.stringify(user));
  } catch {
    // ignore
  }
}

export const accountService = {
  async getMe() {
    if (IS_MOCK) {
      await ensureMockReady();
      return accountMock.getMe();
    }
    return meHttp.getMe();
  },

  async updateMe(patch = {}) {
    const user = IS_MOCK
      ? (await ensureMockReady(), await accountMock.updateMe(patch))
      : await meHttp.updateMe(patch);
    if (user) {
      cacheUser(user);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karmasetu:auth-changed', { detail: { reason: 'account-updated' } }));
      }
    }
    return user;
  },

  async changeMyPassword(payload = {}) {
    const res = IS_MOCK
      ? (await ensureMockReady(), await accountMock.changeMyPassword(payload))
      : await meHttp.changeMyPassword(payload);
    if (res?.user) {
      cacheUser(res.user);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karmasetu:auth-changed', { detail: { reason: 'account-updated' } }));
      }
    }
    return res;
  },

  async exportMyData() {
    if (IS_MOCK) {
      await ensureMockReady();
      return accountMock.exportMyData();
    }
    return meHttp.exportMyData();
  },
};

export default accountService;

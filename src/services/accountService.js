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
function fileToDataUrl(file) {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Could not read photo'));
      reader.readAsDataURL(file);
    });
  }
  return file?.dataUrl || '';
}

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

  async updateProfilePhoto(file) {
    if (!file) throw new Error('Choose a JPG or PNG profile photo.');
    if (file.type && !['image/jpeg', 'image/png'].includes(file.type)) throw new Error('Profile photo must be JPG or PNG.');
    if (Number(file.size) > 2 * 1024 * 1024) throw new Error('Profile photo must be 2 MB or smaller.');
    const user = IS_MOCK
      ? (await ensureMockReady(), await accountMock.updateMe({ photo: await fileToDataUrl(file) }))
      : await meHttp.uploadProfilePhoto(file);
    if (user) {
      cacheUser(user);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('karmasetu:auth-changed', { detail: { reason: 'account-updated' } }));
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

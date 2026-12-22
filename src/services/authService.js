import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { authMock } from './mock/authUsersMock';
import { authHttp } from './http/adapters';
import { DEMO_PASSWORD, DEMO_USERNAME_BY_ROLE } from './shared/constants';

const DEMO_ACCOUNTS = [
  { role: 'Admin', username: DEMO_USERNAME_BY_ROLE.Admin, label: 'Admin', demoUser: 'Admin demo' },
  { role: 'Officer', username: DEMO_USERNAME_BY_ROLE.Officer, name: 'Priya Sharma', label: 'Officer (Priya Sharma)' },
  { role: 'Supervisor', username: DEMO_USERNAME_BY_ROLE.Supervisor, name: 'Ravi Kumar', label: 'Supervisor (Ravi Kumar)' },
  { role: 'Worker', username: DEMO_USERNAME_BY_ROLE.Worker, name: 'Meena Devi', label: 'Worker (Meena Devi)' },
];

function cacheUser(user) {
  try {
    if (user) localStorage.setItem('karmasetu_user', JSON.stringify(user));
    else localStorage.removeItem('karmasetu_user');
  } catch {
    // ignore
  }
}

export const authService = {
  async login(usernameOrCredentials, password) {
    const creds =
      typeof usernameOrCredentials === 'string'
        ? { username: usernameOrCredentials, password }
        : usernameOrCredentials;
    const res = IS_MOCK
      ? (await ensureMockReady(), await authMock.login(creds))
      : await authHttp.login(creds);
    if (res?.token) {
      try {
        localStorage.setItem('karmasetu_token', res.token);
      } catch {
        // ignore storage errors
      }
    }
    cacheUser(res?.user);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('karmasetu:auth-changed', { detail: { reason: 'login' } }));
    }
    return res;
  },

  async logout() {
    if (IS_MOCK) {
      await ensureMockReady();
      await authMock.logout();
    } else {
      await authHttp.logout();
    }
    try {
      localStorage.removeItem('karmasetu_token');
      localStorage.removeItem('karmasetu_user');
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('karmasetu:auth-changed', { detail: { reason: 'logout' } }));
    }
    return { ok: true };
  },

  async me() {
    if (IS_MOCK) {
      await ensureMockReady();
      return authMock.me();
    }
    return authHttp.me();
  },

  async getCurrentUser() {
    if (IS_MOCK) {
      await ensureMockReady();
      return authMock.getCurrentUser();
    }
    return authHttp.getCurrentUser();
  },

  async setNewPassword(payload) {
    const res = IS_MOCK
      ? (await ensureMockReady(), await authMock.setNewPassword(payload))
      : await authHttp.setNewPassword(payload);
    if (res?.user) {
      cacheUser(res.user);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karmasetu:auth-changed', { detail: { reason: 'password-changed' } }));
      }
    }
    return res;
  },

  async changePassword(payload) {
    return authService.setNewPassword(payload);
  },

  listDemoAccounts() {
    return DEMO_ACCOUNTS.map((d) => ({
      ...d,
      password: IS_MOCK ? DEMO_PASSWORD : undefined,
    }));
  },

  isMockMode() {
    return IS_MOCK;
  },
};

export default authService;

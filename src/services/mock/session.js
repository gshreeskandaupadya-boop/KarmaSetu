import { getDb } from './db';
import { publicUser } from './engine';
import { ApiError } from '../errors';

export const TOKEN_KEY = 'karmasetu_token';
export const USER_CACHE_KEY = 'karmasetu_user';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function storeSession(token, user) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    if (user) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(publicUser(user)));
  } catch {
    // localStorage may be disabled; session map in IndexedDB still persists for this run.
  }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_CACHE_KEY);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('karmasetu:auth-changed'));
  }
}

export async function resolveActor(dbHandle = null) {
  const db = dbHandle || (await getDb());
  const token = getStoredToken();
  if (!token) return null;
  const session = await db.get('sessions', token);
  if (!session) return null;
  const user = await db.get('users', session.userId);
  if (!user || user.isActive === false) return null;
  return user;
}

export async function requireActor(options = {}) {
  const { allowPasswordChange = false } = options;
  const user = await resolveActor();
  if (!user) {
    throw new ApiError({
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Your session has expired. Please sign in again.',
    });
  }
  if (user.mustChangePassword && !allowPasswordChange) {
    throw new ApiError({
      status: 403,
      code: 'PASSWORD_CHANGE_REQUIRED',
      message: 'Set a new password before continuing.',
    });
  }
  return user;
}

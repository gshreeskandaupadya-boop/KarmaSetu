import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { USER_KEY } from '../api/axios';
import { clearOfflineData } from '../../../B/client/modules/tasks/offlineEvidenceStore';

const AuthContext = createContext(null);

const readStoredUser = () => {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readStoredUser);
  // The cookie is HttpOnly, so its presence cannot be inspected by JavaScript.
  // Always revalidate with the server before treating a cached user as logged in.
  const [loading, setLoading] = useState(true);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // The cookie may already have expired or been revoked; local/offline state
      // is cleared regardless and the server rejects the stale session.
    } finally {
      await clearOfflineData();
      localStorage.removeItem(USER_KEY);
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const { data } = await api.get('/auth/me');
    localStorage.setItem(USER_KEY, JSON.stringify(data.data));
    setUser(data.data);
    return data.data;
  }, []);

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    const loggedInUser = data.data.user;
    localStorage.setItem(USER_KEY, JSON.stringify(loggedInUser));
    setUser(loggedInUser);
    return loggedInUser;
  }, []);

  // Revalidate a stored session on boot so role/scheme changes take effect.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get('/auth/me');
        if (cancelled) return;
        localStorage.setItem(USER_KEY, JSON.stringify(data.data));
        setUser(data.data);
      } catch {
        if (!cancelled) {
          localStorage.removeItem(USER_KEY);
          setUser(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Axios interceptor fires this when any protected request returns 401.
  useEffect(() => {
    const onUnauthorized = () => logout();
    window.addEventListener('karmasetu:unauthorized', onUnauthorized);
    return () => window.removeEventListener('karmasetu:unauthorized', onUnauthorized);
  }, [logout]);

  // User projection is only a cache; storage events keep tabs' UI in sync.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === USER_KEY && !event.newValue) {
        setUser(null);
        clearOfflineData();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      logout,
      refreshUser,
      isAuthenticated: Boolean(user),
      hasRole: (...roles) => Boolean(user && roles.flat().includes(user.role)),
    }),
    [user, loading, login, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export default AuthContext;

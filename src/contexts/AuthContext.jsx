import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { authService } from '../services/authService';

const AuthContext = createContext(null);

function readCachedUser() {
  try {
    const raw = localStorage.getItem('karmasetu_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const fetchingRef = useRef(false);

  const refreshUser = useCallback(async () => {
    if (fetchingRef.current) return null;
    fetchingRef.current = true;
    try {
      const current = await authService.getCurrentUser();
      setUser(current || null);
      return current || null;
    } catch {
      setUser(null);
      return null;
    } finally {
      fetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        fetchingRef.current = true;
        const u = await authService.getCurrentUser();
        if (active) setUser(u || null);
      } catch {
        if (active) setUser(null);
      } finally {
        fetchingRef.current = false;
        if (active) setLoading(false);
      }
    })();

    // IMPORTANT: bare 'karmasetu:auth-changed' events are also emitted by session.js's
    // clearStoredSession(). Calling getCurrentUser() in response to them would recurse forever.
    // Handle auth-changed from localStorage cache synchronously without calling getCurrentUser().
    const onAuthChanged = (ev) => {
      const detail = ev?.detail || {};
      if (detail.reason === 'login') {
        const cached = readCachedUser();
        if (cached) setUser(cached);
        else refreshUser();
        return;
      }
      // logout, password-changed, session cleared, reset-demo — sync from cache (null when cleared)
      setUser(readCachedUser());
    };
    const onUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener('karmasetu:auth-changed', onAuthChanged);
    window.addEventListener('karmasetu:unauthorized', onUnauthorized);
    return () => {
      active = false;
      window.removeEventListener('karmasetu:auth-changed', onAuthChanged);
      window.removeEventListener('karmasetu:unauthorized', onUnauthorized);
    };
  }, [refreshUser]);

  const login = useCallback(async (username, password) => {
    const res = await authService.login(username, password);
    if (res?.user) setUser(res.user);
    return res;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, setUser, loading, login, logout, refreshUser, isAuthenticated: Boolean(user) }),
    [user, loading, login, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

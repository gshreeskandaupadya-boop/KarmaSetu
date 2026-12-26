import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { workflowService } from '../services/workflowService';
import { taskService } from '../../../B/frontend/services/taskService';
import { notificationService } from '../../../D/frontend/services/notificationService';
import { useAuth } from './AuthContext';

const DataContext = createContext(null);

export function DataProvider({ children }) {
  const { user } = useAuth();
  const activeUser = user && !user.mustChangePassword ? user : null;

  const [schemes, setSchemes] = useState([]);
  const [selectedSchemeId, setSelectedSchemeIdState] = useState(() => {
    try {
      return localStorage.getItem('karmasetu_scheme') || '';
    } catch {
      return '';
    }
  });
  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true
  );
  const [demoOffline, setDemoOffline] = useState(false);
  const [demoState, setDemoState] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [dataTick, setDataTick] = useState(0);

  const debounceTimer = useRef(null);

  const refreshDemoState = useCallback(async () => {
    try {
      const ds = await taskService.getDemoState();
      if (ds) {
        setDemoState(ds);
        setDemoOffline(Boolean(ds.demoOffline || ds.simulatedOffline));
      }
    } catch {
      // ignore demo state read errors
    }
  }, []);

  const refreshSchemes = useCallback(async () => {
    if (!activeUser) return;
    try {
      const list = await workflowService.listSchemes();
      if (Array.isArray(list)) {
        setSchemes(list);
        setSelectedSchemeIdState((prev) => {
          if (prev && list.some((s) => s.id === prev)) return prev;
          const primary = list.find((s) => s.isPrimary) || list[0];
          return primary ? primary.id : '';
        });
      }
    } catch {
      // non-blocking background fetch
    }
  }, [activeUser]);

  const refreshUnread = useCallback(async () => {
    if (!activeUser) {
      setUnreadCount(0);
      return;
    }
    try {
      const count = await notificationService.getUnreadCount();
      if (typeof count === 'number') setUnreadCount(count);
    } catch {
      // ignore
    }
  }, [activeUser]);

  const refresh = useCallback(() => {
    setDataTick((t) => t + 1);
    refreshUnread();
    refreshDemoState();
  }, [refreshUnread, refreshDemoState]);

  useEffect(() => {
    if (activeUser) {
      refreshSchemes();
      refreshUnread();
      refreshDemoState();
    } else {
      setSchemes([]);
      setUnreadCount(0);
    }
  }, [activeUser?.id, activeUser?.role, activeUser?.mustChangePassword, refreshSchemes, refreshUnread, refreshDemoState]);

  useEffect(() => {
    const scheduleTick = () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        setDataTick((t) => t + 1);
        refreshUnread();
        refreshDemoState();
      }, 140);
    };
    const onOnline = () => {
      setBrowserOnline(true);
      scheduleTick();
    };
    const onOffline = () => {
      setBrowserOnline(false);
      scheduleTick();
    };
    window.addEventListener('karmasetu:data-change', scheduleTick);
    window.addEventListener('karmasetu:network-change', scheduleTick);
    window.addEventListener('karmasetu:demo-reset', scheduleTick);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    refreshDemoState();
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      window.removeEventListener('karmasetu:data-change', scheduleTick);
      window.removeEventListener('karmasetu:network-change', scheduleTick);
      window.removeEventListener('karmasetu:demo-reset', scheduleTick);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshDemoState]);

  useEffect(() => {
    if (!selectedSchemeId) return;
    try {
      localStorage.setItem('karmasetu_scheme', selectedSchemeId);
    } catch {
      // ignore
    }
  }, [selectedSchemeId]);

  const setSelectedSchemeId = useCallback((id) => {
    setSelectedSchemeIdState(String(id || ''));
  }, []);

  const isOffline = !browserOnline || demoOffline;
  const effectiveSchemeId = selectedSchemeId && schemes.some((s) => s.id === selectedSchemeId) ? selectedSchemeId : schemes.find((s) => s.isPrimary)?.id || schemes[0]?.id || '';

  const value = useMemo(
    () => ({
      schemes,
      selectedSchemeId: effectiveSchemeId,
      setSelectedSchemeId,
      isOffline,
      offline: isOffline,
      browserOnline,
      demoOffline,
      simulatedOffline: demoOffline,
      demoState,
      refreshDemoState,
      unreadCount,
      refreshUnread,
      dataTick,
      refresh,
      refreshSchemes,
    }),
    [
      schemes,
      effectiveSchemeId,
      setSelectedSchemeId,
      isOffline,
      browserOnline,
      demoOffline,
      demoState,
      refreshDemoState,
      unreadCount,
      refreshUnread,
      dataTick,
      refresh,
      refreshSchemes,
    ]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useAppData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useAppData must be used within DataProvider');
  return ctx;
}

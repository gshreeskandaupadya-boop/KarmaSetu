import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ClipboardList, RefreshCw, Bell, User, ChevronLeft, LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { evidenceService } from '../services/evidenceService';
import { DEMO_DISCLAIMER } from '../services/shared/constants';
import { DemoPanel } from '../components/DemoPanel';

export function WorkerShell({ children }) {
  const { user, logout } = useAuth();
  const { t, lang, setLang } = useLang();
  const { isOffline, unreadCount, dataTick } = useAppData();
  const location = useLocation();
  const navigate = useNavigate();
  const [pendingSync, setPendingSync] = useState(0);

  useEffect(() => {
    let cancelled = false;
    evidenceService
      .getQueue()
      .then((items) => {
        if (cancelled || !Array.isArray(items)) return;
        setPendingSync(items.filter((i) => i.status === 'queued' || i.status === 'failed' || i.status === 'uploading').length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [dataTick, location.pathname]);

  const tabs = [
    { label: t('tasks') === 'कार्य' ? 'Tasks' : 'Tasks', labelHi: 'कार्य', text: lang === 'hi' ? 'कार्य' : 'Tasks', path: '/worker', icon: ClipboardList },
    { label: t('sync'), text: t('sync'), path: '/worker/sync', icon: RefreshCw },
    { label: t('alerts'), text: t('alerts'), path: '/worker/alerts', icon: Bell },
    // The Me tab opens the shared Account page.
    { label: t('me'), text: t('me'), path: '/account', icon: User },
  ];

  const isTabActive = (path) => {
    if (path === '/worker') {
      return location.pathname === '/worker' || location.pathname.startsWith('/worker/tasks');
    }
    if (path === '/account') {
      return location.pathname === '/account' || location.pathname === '/worker/me';
    }
    return location.pathname.startsWith(path);
  };

  const isTabRoot =
    location.pathname === '/worker' ||
    location.pathname === '/worker/sync' ||
    location.pathname === '/worker/alerts' ||
    location.pathname === '/account' ||
    location.pathname === '/worker/me';

  const headerTitle =
    location.pathname === '/worker'
      ? t('myTasks')
      : location.pathname.startsWith('/worker/sync')
        ? t('sync')
        : location.pathname.startsWith('/worker/alerts')
          ? t('alerts')
          : location.pathname === '/account' || location.pathname === '/worker/me'
            ? t('myAccount')
            : location.pathname.includes('/evidence')
              ? t('addEvidence')
              : location.pathname.startsWith('/worker/tasks')
                ? 'Task details'
                : t('myTasks');

  const doLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-dvh bg-[#ECEFF1]">
      <div className="mx-auto min-h-dvh w-full max-w-[480px] bg-[#F5F7F8] text-[#16212B]">
        <header className="fixed left-1/2 top-0 z-40 w-full max-w-[480px] -translate-x-1/2 bg-[#0B3F3C] text-white shadow-sm">
          <div className="flex h-16 items-center justify-between gap-2 px-3">
            <div className="flex min-w-0 items-center gap-1.5">
              {!isTabRoot && (
                <button
                  type="button"
                  onClick={() => navigate('/worker')}
                  aria-label="Back to tasks"
                  className="flex h-12 w-9 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10"
                >
                  <ChevronLeft size={24} />
                </button>
              )}
              <div className="min-w-0">
                <p className="truncate text-base font-bold leading-tight text-white">{headerTitle}</p>
                <p className="truncate text-[11px] leading-tight text-[#B9D8D5]">KarmaSetu · {user?.name}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  isOffline ? 'bg-[#FEF3DC] text-[#9A5B00]' : 'bg-[#E8F5EE] text-[#1F7A4D]'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isOffline ? 'bg-[#9A5B00]' : 'bg-[#1F7A4D]'}`} />
                {isOffline ? t('offline') : t('online')}
              </span>
              <button
                type="button"
                onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}
                aria-label="Switch language"
                className="flex h-12 w-12 items-center justify-center rounded-lg text-sm font-bold text-white hover:bg-white/10"
              >
                {lang === 'hi' ? 'EN' : 'HI'}
              </button>
            </div>
          </div>
        </header>

        <main className="px-3.5 pb-[132px] pt-[76px]">{children}
          <DemoPanel />
        </main>

        <div className="fixed bottom-[60px] left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t border-[#EEF1F3] bg-white/95 px-2 py-1 text-center text-[10px] font-medium leading-tight text-[#5F6B76]">
          {DEMO_DISCLAIMER}
        </div>

        <nav
          className="fixed bottom-0 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2 border-t border-[#E1E6EA] bg-white"
          aria-label="Worker tabs"
        >
          <div className="grid h-[60px] grid-cols-4">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = isTabActive(tab.path);
              return (
                <Link
                  key={tab.path}
                  to={tab.path}
                  className={`relative flex h-full flex-col items-center justify-center gap-0.5 border-t-[3px] text-[11px] font-medium ${
                    active ? 'border-t-[#0F5E59] text-[#0F5E59]' : 'border-t-transparent text-muted'
                  }`}
                >
                  <span className="relative">
                    <Icon size={20} />
                    {tab.path === '/worker/sync' && pendingSync > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#9A5B00] px-1 text-[9px] font-bold text-white">
                        {pendingSync}
                      </span>
                    )}
                    {tab.path === '/worker/alerts' && unreadCount > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B3261E] px-1 text-[9px] font-bold text-white">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    )}
                  </span>
                  <span>{tab.text}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}

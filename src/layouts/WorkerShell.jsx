import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ClipboardList, RefreshCw, Bell, User, ChevronLeft, LogOut, Home } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { evidenceService } from '../services/evidenceService';
import { SAMPLE_DATA_LABEL } from '../config';
import { DEMO_DISCLAIMER } from '../services/shared/constants';
import { initials } from '../services/shared/format';
import { ConfirmDialog } from '../components/ui';
import { DemoPanel } from '../components/DemoPanel';

export function WorkerShell({ children }) {
  const { user, logout } = useAuth();
  const { t, lang, setLang } = useLang();
  const { isOffline, unreadCount, dataTick } = useAppData();
  const location = useLocation();
  const navigate = useNavigate();
  const [pendingSync, setPendingSync] = useState(0);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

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
    { label: t('home') || 'Home', text: t('home') || 'Home', path: '/worker', icon: Home },
    { label: t('yourTasks') || 'Your tasks', text: t('yourTasks') || 'Your tasks', path: '/worker/your-tasks', icon: ClipboardList },
    { label: t('sync') || 'Sync', text: t('sync') || 'Sync', path: '/worker/sync', icon: RefreshCw },
    { label: t('alerts') || 'Alerts', text: t('alerts') || 'Alerts', path: '/worker/alerts', icon: Bell },
    { label: t('me') || 'Me', text: t('me') || 'Me', path: '/account', icon: User },
  ];

  const isTabActive = (path) => {
    if (path === '/worker') {
      return location.pathname === '/worker' || location.pathname.startsWith('/worker/tasks');
    }
    if (path === '/worker/your-tasks') {
      return location.pathname === '/worker/your-tasks';
    }
    if (path === '/account') {
      return location.pathname === '/account' || location.pathname === '/worker/me';
    }
    return location.pathname.startsWith(path);
  };

  const isTabRoot =
    location.pathname === '/worker' ||
    location.pathname === '/worker/your-tasks' ||
    location.pathname === '/worker/sync' ||
    location.pathname === '/worker/alerts' ||
    location.pathname === '/account' ||
    location.pathname === '/worker/me';

  const headerTitle =
    location.pathname === '/worker'
      ? t('workerHome') || 'Worker Home'
      : location.pathname === '/worker/your-tasks'
        ? t('yourTasks') || 'Your tasks'
        : location.pathname.startsWith('/worker/sync')
          ? t('sync') || 'Sync'
          : location.pathname.startsWith('/worker/alerts')
            ? t('alerts') || 'Alerts'
            : location.pathname === '/account' || location.pathname === '/worker/me'
              ? t('myAccount') || 'My account'
              : location.pathname.includes('/evidence')
                ? t('addEvidence') || 'Add evidence'
                : location.pathname.startsWith('/worker/tasks')
                  ? t('tasks') || 'Task details'
                  : 'Worker Portal';

  const doLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login');
    } finally {
      setLoggingOut(false);
    }
  };

  const requestSignOut = () => {
    if (pendingSync > 0) {
      setLogoutConfirmOpen(true);
    } else {
      doLogout();
    }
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
                onClick={() => setLang(lang === 'en' ? 'kn' : lang === 'kn' ? 'hi' : 'en')}
                aria-label="Switch language"
                className="flex h-12 w-10 items-center justify-center rounded-lg text-xs font-bold text-white hover:bg-white/10"
              >
                {lang === 'en' ? 'EN' : lang === 'kn' ? 'KN' : 'HI'}
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAvatarMenuOpen((o) => !o)}
                  aria-label="User profile menu"
                  aria-expanded={avatarMenuOpen}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-xs font-bold text-white hover:bg-white/30"
                >
                  {user?.photo ? (
                    <img src={user.photo} alt={user.name} className="h-9 w-9 rounded-full object-cover" />
                  ) : (
                    initials(user?.name, user?.role || 'Worker')
                  )}
                </button>
                {avatarMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-50 cursor-default" onClick={() => setAvatarMenuOpen(false)} />
                    <div className="absolute right-0 top-11 z-50 w-44 rounded-xl border border-[#CBD5DC] bg-white p-1.5 shadow-xl">
                      <div className="border-b border-[#EEF1F3] px-3 py-2">
                        <p className="truncate text-xs font-bold text-[#16212B]">{user?.name}</p>
                        <p className="truncate text-[10px] text-muted">{user?.role} · {user?.username}</p>
                      </div>
                      <Link
                        to="/account"
                        onClick={() => setAvatarMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[#16212B] hover:bg-[#F5F7F8]"
                      >
                        <User size={15} className="text-[#0F5E59]" />
                        <span>{t('myAccount') || 'Profile'}</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          setAvatarMenuOpen(false);
                          requestSignOut();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#B3261E] hover:bg-[#FBE7E6]"
                      >
                        <LogOut size={15} />
                        <span>{t('signOut') || 'Sign out'}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="px-3.5 pb-[84px] pt-[76px]">{children}
          <DemoPanel />
          <p className="mt-5 text-center text-[11px] leading-snug text-muted">
            {SAMPLE_DATA_LABEL ? DEMO_DISCLAIMER : 'KarmaSetu · independent workflow tool · not a government portal'}
          </p>
        </main>

        <nav
          className="fixed bottom-0 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2 border-t border-[#E1E6EA] bg-white"
          aria-label="Worker tabs"
        >
          <div className="grid h-[60px] grid-cols-5">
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

      <ConfirmDialog
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          doLogout();
        }}
        title="Sign out with uploads not synced?"
        confirmText="Log out anyway"
        danger
        loading={loggingOut}
      >
        <p className="text-sm text-muted">
          You have {pendingSync} upload{pendingSync === 1 ? '' : 's'} that {pendingSync === 1 ? 'has' : 'have'} not
          synced yet. They stay safely on this phone and will upload when you are online — signing out will not delete them.
        </p>
      </ConfirmDialog>
    </div>
  );
}

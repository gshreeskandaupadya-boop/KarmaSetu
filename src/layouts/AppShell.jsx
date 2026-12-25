import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  User,
  Layers,
  GitBranch,
  ClipboardList,
  FileText,
  AlertTriangle,
  Wrench,
  Bell,
  LogOut,
  Search,
  Menu,
  MapPin,
  Home,
  ShieldCheck,
  BarChart3,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { notificationService } from '../services/notificationService';
import { notificationTargetPath } from '../services/shared/notificationLink';
import { DEMO_DISCLAIMER, LANDING_BY_ROLE } from '../services/shared/constants';
import { initials } from '../services/shared/format';
import { Modal } from '../components/ui';
import { DemoPanel } from '../components/DemoPanel';

export const ROLE_NAV = {
  Admin: [
    { labelKey: 'overview', label: 'Overview', path: '/admin/overview', icon: LayoutDashboard },
    { labelKey: 'usersAndRoles', label: 'Users & roles', path: '/admin/users', icon: Users },
    { labelKey: 'schemes', label: 'Schemes', path: '/schemes', icon: Layers },
    { labelKey: 'workflows', label: 'Workflows', path: '/workflows', icon: GitBranch },
    { labelKey: 'auditLog', label: 'Audit log', path: '/audit', icon: ShieldCheck },
    { labelKey: 'reports', label: 'Reports', path: '/reports', icon: BarChart3 },
  ],
  Officer: [
    { labelKey: 'dashboard', label: 'Dashboard', path: '/officer', icon: LayoutDashboard },
    { labelKey: 'tasks', label: 'Tasks', path: '/tasks', icon: ClipboardList },
    { labelKey: 'issues', label: 'Issues', path: '/issues', icon: AlertTriangle },
    { labelKey: 'correctiveActions', label: 'Corrective actions', path: '/corrective-actions', icon: Wrench },
    { labelKey: 'reports', label: 'Reports', path: '/reports', icon: FileText },
    { labelKey: 'auditHistory', label: 'Audit history', path: '/audit', icon: ShieldCheck },
  ],
  Supervisor: [
    { labelKey: 'myQueue', label: 'My queue', path: '/supervisor', icon: ClipboardList },
    { labelKey: 'tasks', label: 'Tasks', path: '/tasks', icon: Layers },
    { labelKey: 'issues', label: 'Issues', path: '/issues', icon: AlertTriangle },
    { labelKey: 'correctiveActions', label: 'Corrective actions', path: '/corrective-actions', icon: Wrench },
    { labelKey: 'fieldTeam', label: 'Field team', path: '/field-team', icon: Users },
    { labelKey: 'reports', label: 'Reports', path: '/reports', icon: FileText },
  ],
};

const MOBILE_TABS_BY_ROLE = {
  Admin: [
    { label: 'Home', labelKey: 'home', path: '/admin/overview', icon: Home },
    { label: 'Users', labelKey: 'users', path: '/admin/users', icon: Users },
    { label: 'Flows', labelKey: 'flows', path: '/workflows', icon: GitBranch },
    { label: 'Reports', labelKey: 'reports', path: '/reports', icon: BarChart3 },
  ],
  Officer: [
    { label: 'Home', labelKey: 'home', path: '/officer', icon: Home },
    { label: 'Tasks', labelKey: 'tasks', path: '/tasks', icon: ClipboardList },
    { label: 'Issues', labelKey: 'issues', path: '/issues', icon: AlertTriangle },
    { label: 'Reports', labelKey: 'reports', path: '/reports', icon: BarChart3 },
  ],
  Supervisor: [
    { label: 'Queue', labelKey: 'queue', path: '/supervisor', icon: ClipboardList },
    { label: 'Tasks', labelKey: 'tasks', path: '/tasks', icon: Layers },
    { label: 'Issues', labelKey: 'issues', path: '/issues', icon: AlertTriangle },
    { label: 'Reports', labelKey: 'reports', path: '/reports', icon: BarChart3 },
  ],
};

const TITLES_BY_PATH = [
  [/^\/admin\/overview/, 'Overview', 'overview'],
  [/^\/admin\/users/, 'Users & roles', 'usersAndRoles'],
  [/^\/schemes/, 'Schemes', 'schemes'],
  [/^\/workflows/, 'Workflows', 'workflows'],
  [/^\/audit/, 'Audit log', 'auditLog'],
  [/^\/reports/, 'Reports', 'reports'],
  [/^\/officer$/, 'Dashboard', 'dashboard'],
  [/^\/supervisor$/, 'My queue', 'myQueue'],
  [/^\/tasks\/new/, 'Create task', 'createTask'],
  [/^\/tasks\/[^/]+\/closure/, 'Closure record', 'closureRecord'],
  [/^\/tasks/, 'Tasks', 'tasks'],
  [/^\/issues/, 'Issues', 'issues'],
  [/^\/corrective-actions/, 'Corrective actions', 'correctiveActions'],
  [/^\/field-team/, 'Field team', 'fieldTeam'],
  [/^\/notifications/, 'Notifications', 'notifications'],
];

function resolveHeaderTitle(pathname) {
  for (const [re, label, key] of TITLES_BY_PATH) {
    if (re.test(pathname)) return { label, key };
  }
  return { label: 'KarmaSetu', key: '' };
}

export function NotificationBell({ light = false }) {
  const { user } = useAuth();
  const { t } = useLang();
  const { unreadCount, dataTick, refreshUnread } = useAppData();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    notificationService
      .getBellSummary()
      .then((res) => {
        if (!cancelled) {
          setItems(res?.notifications || []);
          if (typeof res?.unreadCount === 'number') refreshUnread();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, dataTick, refreshUnread]);

  const markAll = async () => {
    try {
      await notificationService.markAllRead();
      setItems((list) => list.map((n) => ({ ...n, read: true, isRead: true })));
      refreshUnread();
    } catch {
      // ignore
    }
  };

  const openItem = async (n) => {
    setOpen(false);
    if (!n.read && !n.isRead) {
      try {
        await notificationService.markRead(n.id);
      } catch {
        // ignore
      }
    }
    refreshUnread();
    navigate(notificationTargetPath(n, user?.role));
  };

  return (
    <div className="relative flex items-center">
      <button
        type="button"
        aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`relative flex h-12 w-12 items-center justify-center rounded-lg md:h-10 md:w-10 ${open ? 'bg-[#E8F4F3] text-[#0F5E59]' : 'text-[#16212B] hover:bg-[#F5F7F8]'}`}
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 flex min-w-[18px] items-center justify-center rounded-full bg-[#FBE7E6] px-1 text-[10px] font-bold leading-[18px] text-[#B3261E] ring-2 ring-white md:bg-[#B3261E] md:text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[85] cursor-default" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="Notifications"
            className="fixed left-4 right-4 top-[68px] z-[95] overflow-hidden rounded-xl border border-[#E1E6EA] bg-white shadow-2xl md:left-auto md:right-8 md:w-[360px]"
          >
            <div className="border-b border-[#EEF1F3] px-4 py-3">
              <p className="text-base font-bold text-[#16212B]">{t('notifications')}</p>
            </div>
            <div className="max-h-[60vh] overflow-y-auto px-4 py-2">
              {loading && !items.length ? (
                <p className="py-6 text-center text-xs text-muted">Loading notifications…</p>
              ) : items.length ? (
                <ul className="divide-y divide-[#F1F4F6]">
                  {items.slice(0, 8).map((n) => {
                    const isUnread = !n.read && !n.isRead;
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => openItem(n)}
                          className="flex w-full items-start gap-3 py-3 text-left hover:bg-[#F8FAFB]"
                        >
                          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${isUnread ? 'bg-[#0F5E59]' : 'bg-[#CBD5DC]'}`} />
                          <span className="min-w-0 flex-1">
                            <span className={`block text-sm leading-snug ${isUnread ? 'font-semibold' : 'font-medium'} text-[#16212B]`}>
                              {n.title}
                            </span>
                            {n.message && <span className="mt-0.5 line-clamp-1 block text-xs text-muted">{n.message}</span>}
                            <span className="mt-0.5 block text-xs text-muted">{n.timeText || n.meta || ''}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="py-6 text-center text-xs text-muted">No notifications yet.</p>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-[#EEF1F3] px-4 py-2">
              <button
                type="button"
                onClick={markAll}
                className="min-h-[40px] rounded-md px-1 text-left text-sm font-semibold text-[#0F5E59] hover:underline"
              >
                {t('markAllRead')}
              </button>
              <Link
                to="/notifications"
                onClick={() => setOpen(false)}
                className="flex min-h-[40px] items-center text-xs font-semibold text-muted hover:text-[#0F5E59]"
              >
                View all
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function AppShell({ children }) {
  const { user, logout } = useAuth();
  const { t, lang, setLang } = useLang();
  const { schemes, selectedSchemeId, setSelectedSchemeId, isOffline, dataTick, refreshUnread } = useAppData();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const currentSearchRef = useRef('');

  const role = user?.role || 'Officer';
  const navItems = ROLE_NAV[role] || [];
  const tabs = MOBILE_TABS_BY_ROLE[role] || [];

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = params.get('q') || '';
    currentSearchRef.current = q;
    if (location.pathname.startsWith('/tasks')) setSearchInput(q);
  }, [location.pathname, location.search]);

  useEffect(() => {
    refreshUnread();
  }, [dataTick, refreshUnread]);

  const selectedSchemeObj = useMemo(
    () => schemes.find((s) => s.id === selectedSchemeId) || schemes[0],
    [schemes, selectedSchemeId]
  );

  const isItemActive = (path) => {
    if (path === '/admin/overview' || path === '/officer' || path === '/supervisor') return location.pathname === path;
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  const submitSearch = (e) => {
    e?.preventDefault?.();
    const q = searchInput.trim();
    navigate(q ? `/tasks?q=${encodeURIComponent(q)}` : '/tasks');
  };

  const doLogout = async () => {
    await logout();
    navigate('/login');
  };

  const schemeSelect = (compact = false) => (
    <label className={`flex items-center gap-1.5 rounded-lg border border-[#C7D0D8] bg-white text-xs font-medium text-[#16212B] ${compact ? 'h-11 shrink-0 px-2' : 'h-10 px-3'}`}>
      <span className="whitespace-nowrap text-muted">{t('scheme')}:</span>
      <select
        aria-label={t('scheme')}
        value={selectedSchemeObj?.id || ''}
        onChange={(e) => setSelectedSchemeId(e.target.value)}
        className={`min-w-0 cursor-pointer bg-transparent font-semibold text-[#16212B] outline-none ${compact ? 'w-[96px] text-xs' : 'max-w-[170px] text-xs'}`}
      >
        {(schemes.length ? schemes : [{ id: 'sch-vbgramg', name: 'VB-G RAM G' }]).map((s) => (
          <option key={s.id} value={s.id}>
            {s.simulated ? `${s.name} (sim.)` : s.name}
          </option>
        ))}
      </select>
    </label>
  );

  const headerInfo = resolveHeaderTitle(location.pathname);
  const headerTitle = headerInfo.key ? t(headerInfo.key) : headerInfo.label;

  return (
    <div className="min-h-dvh bg-[#F5F7F8] text-[#16212B]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[232px] flex-col bg-[#0B3F3C] md:flex">
        <Link to={LANDING_BY_ROLE[role] || '/'} className="flex h-16 shrink-0 items-center px-6 text-[22px] font-bold tracking-tight text-white">
          KarmaSetu
        </Link>
        <nav className="mt-2 flex-1 space-y-1 overflow-y-auto px-3" aria-label="Primary">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 text-[14px] font-medium transition-colors ${
                  active ? 'bg-[#0F5E59] text-white shadow-sm' : 'text-[#CFE4E2] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon size={18} className="shrink-0" />
                <span className="truncate">{t(item.labelKey) || item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="space-y-2 p-4 text-[11px] leading-snug text-[#B9D8D5]">
          <p className="text-xs font-semibold text-white">{role} · {user?.name}</p>
          <p>{DEMO_DISCLAIMER}</p>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col md:pl-[232px]">
        <header className="sticky top-0 z-30 border-b border-[#E1E6EA] bg-white">
          <div className="hidden h-16 items-center gap-3 px-6 md:flex xl:px-8">
            {schemeSelect(false)}
            <form onSubmit={submitSearch} className="relative min-w-0 max-w-[380px] flex-1" role="search">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('searchPlaceholder')}
                aria-label="Search tasks"
                className="h-10 w-full rounded-lg border border-[#D4DCE2] bg-[#F8FAFB] pl-9 pr-3 text-xs text-[#16212B] placeholder:text-[#5F6B76] focus:border-[#0F5E59] focus:bg-white"
              />
            </form>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {isOffline && (
                <span className="rounded-full bg-[#FEF3DC] px-2.5 py-1 text-xs font-semibold text-[#9A5B00]">{t('offline')}</span>
              )}
              <span className="hidden rounded-full bg-[#EEF1F3] px-2.5 py-1 text-[11px] font-medium text-[#4A5560] lg:inline-flex">{t('sampleData')}</span>
              <div className="flex items-center rounded-md border border-[#E1E6EA] px-1 py-0.5 text-xs font-semibold">
                <button type="button" onClick={() => setLang('en')} className={`rounded px-1.5 py-1 ${lang === 'en' ? 'bg-[#E8F4F3] text-[#0F5E59]' : 'text-muted'}`}>EN</button>
                <span className="text-[#D4DCE2]">|</span>
                <button type="button" onClick={() => setLang('kn')} className={`rounded px-1.5 py-1 ${lang === 'kn' ? 'bg-[#E8F4F3] text-[#0F5E59]' : 'text-muted'}`}>KN</button>
                <span className="text-[#D4DCE2]">|</span>
                <button type="button" onClick={() => setLang('hi')} className={`rounded px-1.5 py-1 ${lang === 'hi' ? 'bg-[#E8F4F3] text-[#0F5E59]' : 'text-muted'}`}>HI</button>
              </div>
              <NotificationBell />
              <Link
                to="/account"
                aria-label={t('myAccount')}
                title={t('myAccount')}
                className="hidden items-center gap-2 pl-1 md:flex"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E8F4F3] text-xs font-bold text-[#0F5E59]">
                  {initials(user?.name, role)}
                </span>
                <span className="hidden max-w-[120px] leading-tight xl:block">
                  <span className="block truncate text-xs font-semibold text-[#16212B]">{user?.name}</span>
                  <span className="block text-[11px] text-muted">{role}</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={doLogout}
                title={t('signOut')}
                aria-label={t('signOut')}
                className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-[#F5F7F8] hover:text-[#16212B]"
              >
                <LogOut size={17} />
                <span className="hidden 2xl:inline">{t('signOut')}</span>
              </button>
            </div>
          </div>

          <div className="bg-[#0B3F3C] md:hidden">
            <div className="flex h-16 items-center justify-between gap-2 px-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-base font-bold text-white">{headerTitle}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {isOffline && <span className="rounded-full bg-[#FEF3DC] px-2 py-0.5 text-[10px] font-bold text-[#9A5B00]">{t('offline')}</span>}
                <button
                  type="button"
                  onClick={() => setLang(lang === 'en' ? 'kn' : lang === 'kn' ? 'hi' : 'en')}
                  aria-label="Toggle language"
                  className="flex h-12 min-w-[48px] items-center justify-center rounded-lg px-2 text-xs font-bold text-white hover:bg-white/10"
                >
                  {lang === 'en' ? 'EN' : lang === 'kn' ? 'KN' : 'HI'}
                </button>
                <NotificationBell light />
              </div>
            </div>
            <div className="flex items-center gap-2 border-b border-[#E1E6EA] bg-white px-3 py-2">
              {schemeSelect(true)}
              <form onSubmit={submitSearch} className="relative min-w-0 flex-1" role="search">
                <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search tasks..."
                  aria-label="Search tasks"
                  className="h-11 w-full min-w-0 rounded-lg border border-[#D4DCE2] bg-[#F8FAFB] pl-8 pr-2 text-sm text-[#16212B] placeholder:text-[#5F6B76]"
                />
              </form>
            </div>
          </div>
        </header>

        <main className="w-full max-w-full flex-1 px-4 pb-[128px] pt-5 sm:px-6 md:px-8 md:pb-12 md:pt-6">{children}
          <DemoPanel />
        </main>
      </div>

      <div className="fixed inset-x-0 bottom-[60px] z-30 border-t border-[#EEF1F3] bg-white/95 px-2 py-1 text-center text-[10px] font-medium leading-tight text-[#5F6B76] md:hidden">
        {DEMO_DISCLAIMER}
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E1E6EA] bg-white md:hidden" aria-label="Mobile tabs">
        <div className="grid h-[60px] w-full grid-cols-5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = isItemActive(tab.path);
            return (
              <Link
                key={tab.path}
                to={tab.path}
                className={`flex h-full min-w-0 flex-col items-center justify-center gap-0.5 border-t-[3px] text-[11px] font-medium ${
                  active ? 'border-t-[#0F5E59] text-[#0F5E59]' : 'border-t-transparent text-muted'
                }`}
              >
                <Icon size={19} />
                <span className="max-w-full truncate px-0.5">{tab.labelKey ? t(tab.labelKey) : tab.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className={`flex h-full min-w-0 flex-col items-center justify-center gap-0.5 border-t-[3px] text-[11px] font-medium ${
              menuOpen ? 'border-t-[#0F5E59] text-[#0F5E59]' : 'border-t-transparent text-muted'
            }`}
          >
            <Menu size={19} />
            <span>{t('menu')}</span>
          </button>
        </div>
      </nav>

      <Modal open={menuOpen} onClose={() => setMenuOpen(false)} variant="sheet">
        <div className="max-h-[88dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 md:hidden" role="dialog" aria-modal="true" aria-label={t('menu')}>
          <div className="mb-4 flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-base font-bold text-[#16212B]">{user?.name}</p>
              <p className="text-xs text-muted">{role} · {user?.username}</p>
            </div>
            <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-[#F5F7F8]">
              <X size={20} />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isItemActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMenuOpen(false)}
                  className={`flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-sm font-semibold ${
                    active ? 'bg-[#E8F4F3] text-[#0F5E59]' : 'text-[#16212B] hover:bg-[#F5F7F8]'
                  }`}
                >
                  <Icon size={19} className="shrink-0" />
                  <span>{t(item.labelKey) || item.label}</span>
                </Link>
              );
            })}
            <Link to="/notifications" onClick={() => setMenuOpen(false)} className="flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-sm font-semibold text-[#16212B] hover:bg-[#F5F7F8]">
              <Bell size={19} className="shrink-0" />
              <span>{t('notifications')}</span>
            </Link>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-[#F5F7F8] p-3">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <MapPin size={14} /> {schemes.length} schemes · 3 villages
            </span>
            <button type="button" onClick={() => { setLang(lang === 'en' ? 'kn' : lang === 'kn' ? 'hi' : 'en'); }} className="min-h-[40px] rounded-md border border-[#C7D0D8] bg-white px-3 text-xs font-bold text-[#16212B]">
              {lang === 'en' ? 'ಕನ್ನಡ' : lang === 'kn' ? 'हिंदी' : 'English'}
            </button>
          </div>
          <button type="button" onClick={doLogout} className="btn-outline mt-3 w-full text-[#B3261E]">
            <LogOut size={17} /> {t('signOut')}
          </button>
        </div>
      </Modal>
    </div>
  );
}

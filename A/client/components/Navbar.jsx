import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';

const ROLE_TONE = {
  Admin: 'bg-slate-900 text-white',
  Officer: 'bg-brand-100 text-brand-900',
  Supervisor: 'bg-amber-100 text-amber-900',
  Worker: 'bg-emerald-100 text-emerald-900',
};

/**
 * Top navigation. Menu entries are NOT hard-coded: App.jsx passes every
 * `nav` entry declared by a module's routes.jsx, already filtered by role.
 */
export default function Navbar({ navItems = [] }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;
    const refresh = () => api.get('/notifications', { params: { limit: 1 } }).then(({ data }) => { if (active) setUnread(data.data?.unread || 0); }).catch(() => {});
    refresh();
    const timer = window.setInterval(refresh, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  if (!user) return null;

  const handleLogout = async () => {
    // Complete the server revocation attempt and local/offline cleanup before
    // leaving the authenticated route. logout() always clears client state,
    // even if the session has already expired or the server is unavailable.
    await logout();
    navigate('/login', { replace: true });
  };

  const linkClass = ({ isActive }) =>
    `shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
        <Link to="/" className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-700 text-lg font-black text-white">
            क
          </span>
          <span className="leading-tight">
            <span className="block text-base font-bold tracking-tight text-slate-900">KarmaSetu</span>
            <span className="hidden text-[11px] font-medium text-slate-500 sm:block">
              Works accountability layer
            </span>
          </span>
        </Link>

        <nav className="ml-4 hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto xl:flex" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink key={item.path} to={item.path} className={linkClass} end>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <Link to="/notifications" className="relative rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
            Notifications{unread > 0 && <span className="ml-2 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
          </Link>
          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold leading-tight text-slate-900">{user.name}</p>
            <span
              className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                ROLE_TONE[user.role] || 'bg-slate-100 text-slate-700'
              }`}
            >
              {user.role}
            </span>
          </div>
          <button type="button" onClick={handleLogout} className="btn-secondary hidden sm:inline-flex">
            Log out
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="btn-secondary px-3 xl:hidden"
            aria-expanded={open}
            aria-label="Toggle navigation"
          >
            ☰
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-slate-100 bg-white px-4 py-3 xl:hidden">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            {user.name} · {user.role}
          </p>
          <div className="grid gap-1">
            {navItems.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                end
                className={linkClass}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
            <button type="button" onClick={handleLogout} className="btn-secondary mt-2">
              Log out
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

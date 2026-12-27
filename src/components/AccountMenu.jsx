import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { evidenceService } from '../services/evidenceService';
import { initials } from '../services/shared/format';
import { ConfirmDialog } from './ui';
import { AuthenticatedImage } from './AuthenticatedImage';

export function useUnsyncedUploads() {
  const { user } = useAuth();
  const { dataTick } = useAppData();
  const location = useLocation();
  const [items, setItems] = useState([]);

  useEffect(() => {
    let cancelled = false;
    if (!user?.id) {
      setItems([]);
      return undefined;
    }
    evidenceService
      .getQueue()
      .then((list) => {
        if (!cancelled) setItems(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, dataTick, location.pathname]);

  const pending = items.filter((item) => ['queued', 'uploading', 'failed'].includes(item.status));
  return { items, pending, pendingCount: pending.length };
}

/** Shared sign-out flow: queued evidence is never cleared by this hook. */
export function useSignOut() {
  const { logout } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const { pendingCount } = useUnsyncedUploads();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const doLogout = useCallback(async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login');
    } finally {
      setLoggingOut(false);
    }
  }, [logout, navigate]);

  const requestSignOut = useCallback(() => {
    if (pendingCount > 0) setConfirmOpen(true);
    else void doLogout();
  }, [pendingCount, doLogout]);

  const warning = (
    <ConfirmDialog
      open={confirmOpen}
      onClose={() => setConfirmOpen(false)}
      onConfirm={() => {
        setConfirmOpen(false);
        void doLogout();
      }}
      title={t('signOutWithUploads')}
      confirmText={t('signOut')}
      cancelText={t('cancel')}
      danger
      loading={loggingOut}
    >
      <p className="text-sm text-muted">
        {t('signOutWarning', { count: pendingCount })}
      </p>
      <p className="mt-2 text-xs text-muted">{t('uploadsStaySafe')}</p>
    </ConfirmDialog>
  );

  return { requestSignOut, doLogout, warning, pendingCount, loggingOut, confirmOpen, setConfirmOpen };
}

/** Visible avatar menu used by desktop, mobile and Worker shells. */
export function AvatarMenu({ light = false, onSignOut, className = '' }) {
  const { user } = useAuth();
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className={`relative flex items-center ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={t('profileMenu') || 'User profile menu'}
        aria-expanded={open}
        data-testid="avatar-menu-button"
        className={`flex h-10 w-10 items-center justify-center overflow-hidden rounded-full text-xs font-bold transition-colors ${
          light ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-[#E8F4F3] text-[#0F5E59] hover:bg-[#D8EBE9]'
        }`}
      >
        {user?.photo || user?.avatarUrl ? (
          <AuthenticatedImage
            src={user.photo || user.avatarUrl}
            alt={user.name || t('profile')}
            className="h-full w-full object-cover"
            fallback={<span className="text-xs font-bold">{initials(user?.name, user?.role || 'Worker')}</span>}
          />
        ) : (
          initials(user?.name, user?.role || 'Worker')
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[70] cursor-default" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="menu"
            aria-label={t('profileMenu') || 'User profile menu'}
            className="absolute right-0 top-12 z-[80] w-52 rounded-xl border border-[#CBD5DC] bg-white p-1.5 shadow-xl"
          >
            <div className="border-b border-[#EEF1F3] px-3 py-2">
              <p className="truncate text-xs font-bold text-[#16212B]">{user?.name || t('fullNameRequired')}</p>
              <p className="truncate text-[10px] text-muted">{user?.role} · {user?.username || user?.employeeId}</p>
            </div>
            <Link
              to="/account"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold text-[#16212B] hover:bg-[#F5F7F8]"
              data-testid="avatar-profile-link"
            >
              <User size={15} className="text-[#0F5E59]" />
              <span>{t('profile')}</span>
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSignOut?.();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-[#B3261E] hover:bg-[#FBE7E6]"
              data-testid="avatar-sign-out"
            >
              <LogOut size={15} />
              <span>{t('signOut')}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

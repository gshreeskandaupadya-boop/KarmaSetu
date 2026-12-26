import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { notificationService } from '../services/notificationService';
import { notificationTargetPath } from '../services/shared/notificationLink';
import { relativeTime } from '../../../A/frontend/services/shared/format';
import { useAuth } from '../../../A/frontend/contexts/AuthContext';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import { useToast } from '../../../A/frontend/contexts/ToastContext';
import { Skeleton, EmptyState, ErrorState } from '../../../A/frontend/components/ui';

export function NotificationsPage() {
  const { user } = useAuth();
  const { t } = useLang();
  const { dataTick, refreshUnread } = useAppData();
  const toastApi = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await notificationService.listNotifications({});
      setItems(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const markAll = async () => {
    try {
      await notificationService.markAllRead();
      setItems((prev) => prev.map((n) => ({ ...n, read: true, isRead: true })));
      refreshUnread();
      toastApi.toast('All notifications marked as read.', 'success');
    } catch (err) {
      toastApi.toast(err?.message || 'Could not mark all as read.', 'error');
    }
  };

  const openItem = async (n) => {
    try {
      if (!n.read && !n.isRead) await notificationService.markRead(n.id);
      refreshUnread();
    } catch {
      // keep navigating even if read-mark fails
    }
    navigate(notificationTargetPath(n, user?.role));
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('notifications')}</h1>
          <p className="mt-0.5 text-xs text-muted">{items.filter((i) => !i.read && !i.isRead).length} unread</p>
        </div>
        <button type="button" className="btn-outline text-xs" onClick={markAll}>
          {t('markAllRead')}
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={Bell} title="No notifications" description="Task updates and escalations will appear here." />
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => {
            const isUnread = !n.read && !n.isRead;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => openItem(n)}
                className={`card block w-full p-4 text-left transition-colors hover:border-[#0F5E59] ${isUnread ? 'border-[#BBDAD7] bg-[#F3FAF9]' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-[#16212B]">{n.title}</p>
                  {isUnread && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#0F5E59]" aria-label="Unread" />}
                </div>
                {n.message && <p className="mt-1 text-xs text-muted">{n.message}</p>}
                <p className="mt-2 text-xs text-muted">{relativeTime(n.createdAt)}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

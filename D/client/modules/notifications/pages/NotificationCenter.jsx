import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../../../A/client/api/axios';
import { useAuth } from '../../../../../A/client/context/AuthContext';
import Loader from '../../../../../A/client/components/Loader';
import { useToast } from '../../../../../A/client/components/Toast';

export default function NotificationCenter() {
  const [data, setData] = useState({ items: [], unread: 0, pagination: {} });
  const [loading, setLoading] = useState(true);
  const { success, error: toastError } = useToast();
  const { user } = useAuth();
  const load = useCallback(async () => {
    setLoading(true);
    try { const response = await api.get('/notifications'); setData(response.data.data); }
    catch (err) { toastError(err.message); }
    finally { setLoading(false); }
  }, [toastError]);
  useEffect(() => { load(); }, [load]);
  const readOne = async (item) => {
    try { await api.patch(`/notifications/${item._id}/read`); await load(); }
    catch (err) { toastError(err.message); }
  };
  const readAll = async () => {
    try { await api.patch('/notifications/read-all'); success('All notifications marked read'); await load(); }
    catch (err) { toastError(err.message); }
  };
  const target = (item) => {
    if (item.entityType === 'Issue') return '/issues';
    if (item.entityType === 'Task') {
      const paths = { Admin: '/admin/tasks', Officer: '/officer/tasks', Supervisor: '/supervisor', Worker: '/worker/tasks' };
      return `${paths[user?.role] || '/dashboard'}/${item.entityId}`;
    }
    return item.link || '/dashboard';
  };
  if (loading) return <Loader label="Loading notifications…" />;
  return <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
    <header className="mb-5 flex items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Updates</p><h1 className="mt-1 text-2xl font-bold">Notifications</h1><p className="mt-1 text-sm text-slate-600">{data.unread || 0} unread · in-app delivery only; external email is not configured.</p></div><button className="btn-secondary" disabled={!data.unread} onClick={readAll}>Mark all read</button></header>
    <section className="card divide-y divide-slate-100">{data.items?.length ? data.items.map((item) => <article key={item._id} className={`flex items-start justify-between gap-4 p-4 ${item.isRead ? '' : 'bg-brand-50/50'}`}><div><div className="flex items-center gap-2"><h2 className="text-sm font-semibold">{item.title}</h2>{!item.isRead && <span className="h-2 w-2 rounded-full bg-brand-700" aria-label="Unread" />}</div><p className="mt-1 text-sm text-slate-600">{item.message}</p><p className="mt-1 text-[11px] text-slate-400">{item.type.replace(/_/g, ' ')} · {new Date(item.createdAt).toLocaleString()}</p></div><div className="flex flex-none gap-2">{item.entityId && <Link className="btn-secondary" to={target(item)} onClick={() => { if (!item.isRead) api.patch(`/notifications/${item._id}/read`).catch(() => {}); }}>Open</Link>}{!item.isRead && <button className="btn-secondary" onClick={() => readOne(item)}>Mark read</button>}</div></article>) : <p className="p-8 text-center text-sm text-slate-500">No notifications yet.</p>}</section>
  </div>;
}

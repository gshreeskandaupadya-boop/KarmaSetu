import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../../../A/client/api/axios';
import Loader from '../../../../../A/client/components/Loader';
import StatusBadge from '../../../../../A/client/components/StatusBadge';
import { formatDay } from '../utils/format';

export default function WorkerPortal() {
  const [state, setState] = useState({ loading: true, error: '', tasks: [] });
  useEffect(() => {
    let active = true;
    api.get('/tasks', { params: { limit: 100 } })
      .then(({ data }) => { if (active) setState({ loading: false, error: '', tasks: Array.isArray(data.data) ? data.data : data.data?.items || [] }); })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, tasks: [] }); });
    return () => { active = false; };
  }, []);
  if (state.loading) return <Loader label="Loading assigned work…" />;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <header className="mb-6"><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Worker portal</p><h1 className="mt-1 text-2xl font-bold text-slate-900">My assigned work</h1><p className="mt-1 text-sm text-slate-600">Only work assigned to your account is shown. Offline submissions are not accepted by the server until synchronization completes.</p></header>
      {state.error && <div role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{state.error}</div>}
      {!state.tasks.length ? <div className="card p-8 text-center text-sm text-slate-500">No work is assigned to your account yet.</div> : (
        <div className="grid gap-3">{state.tasks.map((task) => <article className="card flex flex-wrap items-center justify-between gap-4 p-4" key={task._id}>
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><StatusBadge value={task.status} /><span className="text-xs font-semibold text-slate-500">{task.scheme?.code}</span></div><h2 className="mt-2 font-semibold text-slate-900">{task.title}</h2><p className="mt-1 text-xs text-slate-500">Due {formatDay(task.deadline)} · {task.worksite?.name}</p></div>
          <Link className="btn-secondary" to={`/worker/tasks/${task._id}`}>Open work</Link>
        </article>)}</div>
      )}
    </div>
  );
}

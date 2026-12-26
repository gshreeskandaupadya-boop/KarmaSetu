import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../../../A/client/context/AuthContext';
import api from '../../../../../A/client/api/axios';
import Loader from '../../../../../A/client/components/Loader';

const METRICS = [
  ['tasks', 'Tasks'], ['assigned', 'Assigned'], ['in_progress', 'In progress'],
  ['evidence_submitted', 'Evidence submitted'], ['openIssues', 'Open issues'],
  ['escalatedIssues', 'Escalated issues'], ['correctiveActions', 'Corrective actions'],
  ['overdueTasks', 'Overdue tasks'], ['overdueIssues', 'Overdue issues'],
];

function Metric({ label, value }) {
  return <div className="card px-4 py-4"><p className="text-2xl font-bold text-slate-900">{Number(value || 0).toLocaleString()}</p><p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p></div>;
}

export default function Dashboard() {
  const { user } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', data: null });
  useEffect(() => {
    let active = true;
    api.get('/dashboard/summary')
      .then(({ data }) => { if (active) setState({ loading: false, error: '', data: data.data }); })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, data: null }); });
    return () => { active = false; };
  }, []);
  if (state.loading) return <Loader label="Loading live dashboard…" />;
  const data = state.data;
  const metricValues = { ...data?.taskCounts, ...data?.totals };
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">{user?.role === 'Admin' ? 'Administration' : 'Programme overview'}</p><h1 className="mt-1 text-2xl font-bold text-slate-900">{user?.role === 'Admin' ? 'Admin dashboard' : 'Dashboard'}</h1><p className="mt-1 text-sm text-slate-600">{user?.name} · {user?.role} · figures are live database aggregates within your access scope</p></div><div className="flex flex-wrap gap-2">{user?.role === 'Admin' && <Link to="/admin/tasks" className="btn-secondary">Open all tasks</Link>}{user?.role === 'Admin' && <Link to="/audit" className="btn-secondary">Open audit trail</Link>}</div></header>
      {state.error && <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Dashboard data could not be loaded: {state.error}</div>}
      {data && <>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{METRICS.map(([key, label]) => <Metric key={key} label={label} value={metricValues[key]} />)}{user?.role === 'Admin' && <Metric label="Active users" value={data.totalUsers} />}</div>
        <section className="card mt-6 overflow-hidden"><div className="card-header"><div><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Scheme summary</h2><p className="mt-1 text-xs text-slate-400">Refreshed {new Date(data.generatedAt).toLocaleString()}</p></div><span className="text-xs text-slate-500">Issue closure rate: {data.totals.closureRate}%</span></div><div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Scheme</th><th>Total tasks</th><th>Assigned</th><th>In progress</th><th>Evidence submitted</th><th>Validated / closed</th></tr></thead><tbody>{data.byScheme.length ? data.byScheme.map((row) => <tr key={row.code}><td><span className="font-semibold">{row.code}</span><span className="ml-2 text-xs text-slate-500">{row.name}</span></td><td>{row.total}</td><td>{row.taskCounts.assigned || 0}</td><td>{row.taskCounts.in_progress || 0}</td><td>{row.taskCounts.evidence_submitted || 0}</td><td>{(row.taskCounts.validated || 0) + (row.taskCounts.closed || 0)}</td></tr>) : <tr><td colSpan="6" className="py-8 text-center text-slate-500">No records are available in this scope.</td></tr>}</tbody></table></div></section>
      </>}
    </div>
  );
}

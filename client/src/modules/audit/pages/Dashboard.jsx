import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import DemoPanel from '../../admin/components/DemoPanel';

const METRICS = [
  ['tasks', 'Tasks'], ['assigned', 'Assigned'], ['in_progress', 'In progress'],
  ['evidence_submitted', 'Evidence submitted'], ['openIssues', 'Open issues'],
  ['escalatedIssues', 'Escalated issues'], ['correctiveActions', 'Corrective actions'],
  ['overdueTasks', 'Overdue tasks'], ['overdueIssues', 'Overdue issues'],
];

function Metric({ label, value }) {
  return <div className="card px-4 py-4"><p className="text-2xl font-bold text-slate-900">{Number(value || 0).toLocaleString()}</p><p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p></div>;
}

function Skeleton({ rows = 3 }) {
  return <div className="space-y-2" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, index) => <div key={index} className="h-6 animate-pulse rounded bg-slate-100" />)}</div>;
}

function ErrorLine({ message, onRetry }) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><span>{message}</span><button className="btn-secondary" onClick={onRetry}>Retry</button></div>;
}

/** Admin overview (spec screen 3): counters, scheme table, recent activity, audit chain check, actions. */
function AdminOverview() {
  const [summary, setSummary] = useState({ loading: true, error: '', data: null });
  const [activity, setActivity] = useState({ loading: true, error: '', items: [] });
  const [chain, setChain] = useState({ loading: true, error: '', result: null });

  const loadSummary = useCallback(() => {
    setSummary((prev) => ({ ...prev, loading: true, error: '' }));
    api.get('/dashboard/summary')
      .then(({ data }) => setSummary({ loading: false, error: '', data: data.data }))
      .catch((error) => setSummary({ loading: false, error: error.message, data: null }));
  }, []);
  const loadActivity = useCallback(() => {
    setActivity((prev) => ({ ...prev, loading: true, error: '' }));
    api.get('/audit', { params: { limit: 8 } })
      .then(({ data }) => setActivity({ loading: false, error: '', items: data.data?.entries || [] }))
      .catch((error) => setActivity({ loading: false, error: error.message, items: [] }));
  }, []);
  const loadChain = useCallback(() => {
    setChain((prev) => ({ ...prev, loading: true, error: '' }));
    api.get('/audit/verify')
      .then(({ data }) => setChain({ loading: false, error: '', result: data.data }))
      .catch((error) => setChain({ loading: false, error: error.message, result: null }));
  }, []);

  useEffect(() => { loadSummary(); loadActivity(); loadChain(); }, [loadSummary, loadActivity, loadChain]);

  const data = summary.data;
  const retryAll = () => { loadSummary(); loadActivity(); loadChain(); };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Administration</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Admin dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">Live figures from the database. The audit chain is tamper-evident, not tamper-proof.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/tasks" className="btn-secondary">Open all tasks</Link>
          <Link to="/admin/users" className="btn-primary">Add user</Link>
          <Link to="/admin/workflows" className="btn-secondary">New workflow</Link>
        </div>
      </header>

      {summary.loading && <div className="mt-5"><Loader label="Loading live dashboard…" /></div>}
      {summary.error && <div className="mt-5"><ErrorLine message={`Dashboard data could not be loaded: ${summary.error}`} onRetry={retryAll} /></div>}

      {data && (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="Active users" value={data.totalUsers} />
            <Metric label="Schemes" value={data.totalSchemes} />
            <Metric label="Open tasks" value={data.totals.openTasks} />
            <Metric label="Escalated issues" value={data.totals.escalatedIssues} />
          </div>

          <section className="card mt-6 overflow-hidden">
            <div className="card-header">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Tasks by scheme</h2>
                <p className="mt-1 text-xs text-slate-400">Refreshed {new Date(data.generatedAt).toLocaleString()} · closure rate {data.totals.closureRate}%</p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead><tr><th>Scheme</th><th>Total tasks</th><th>Assigned</th><th>In progress</th><th>Evidence submitted</th><th>Validated / closed</th></tr></thead>
                <tbody>
                  {data.byScheme.length ? data.byScheme.map((row) => (
                    <tr key={row.code}>
                      <td><span className="font-semibold">{row.code}</span><span className="ml-2 text-xs text-slate-500">{row.name}</span></td>
                      <td>{row.total}</td>
                      <td>{row.taskCounts.assigned || 0}</td>
                      <td>{row.taskCounts.in_progress || 0}</td>
                      <td>{row.taskCounts.evidence_submitted || 0}</td>
                      <td>{(row.taskCounts.validated || 0) + (row.taskCounts.closed || 0)}</td>
                    </tr>
                  )) : <tr><td colSpan="6" className="py-8 text-center text-slate-500">No schemes yet. <Link className="font-semibold text-brand-700" to="/admin/schemes">Open the scheme catalogue</Link>.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="card-header"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Recent activity</h2><Link to="/audit" className="text-xs font-semibold text-brand-700">Open audit trail</Link></div>
          <div className="card-body">
            {activity.loading && <Skeleton />}
            {activity.error && <ErrorLine message={`Recent activity could not be loaded: ${activity.error}`} onRetry={loadActivity} />}
            {!activity.loading && !activity.error && (activity.items.length ? (
              <ul className="divide-y divide-slate-100">
                {activity.items.map((entry) => (
                  <li key={entry._id || entry.sequence} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span><span className="font-semibold text-slate-900">{entry.action}</span> <span className="text-slate-500">by {entry.actorName}</span></span>
                    <span className="text-xs text-slate-500">{entry.timestamp ? new Date(entry.timestamp).toLocaleString() : ''}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">No activity has been recorded yet.</p>)}
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="card-header"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Audit chain check</h2></div>
          <div className="card-body">
            {chain.loading && <Skeleton rows={2} />}
            {chain.error && <ErrorLine message={`The audit chain could not be checked: ${chain.error}`} onRetry={loadChain} />}
            {chain.result && (
              <div className="space-y-3">
                <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${chain.result.valid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{chain.result.valid ? 'Chain intact' : 'Integrity failure'}</span>
                <p className="text-sm text-slate-700">{chain.result.message}</p>
                <p className="text-xs text-slate-500">Entries checked: {Number(chain.result.checked || 0).toLocaleString()}</p>
                <button className="btn-secondary" onClick={loadChain}>Check again</button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Officer, Supervisor and Worker dashboard (unchanged behaviour). */
function ProgrammeDashboard() {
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
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Programme overview</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Dashboard</h1><p className="mt-1 text-sm text-slate-600">{user?.name} · {user?.role} · figures are live database aggregates within your access scope</p></div></header>
      {state.error && <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Dashboard data could not be loaded: {state.error}</div>}
      {data && <>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{METRICS.map(([key, label]) => <Metric key={key} label={label} value={metricValues[key]} />)}</div>
        <section className="card mt-6 overflow-hidden"><div className="card-header"><div><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Scheme summary</h2><p className="mt-1 text-xs text-slate-400">Refreshed {new Date(data.generatedAt).toLocaleString()}</p></div><span className="text-xs text-slate-500">Issue closure rate: {data.totals.closureRate}%</span></div><div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Scheme</th><th>Total tasks</th><th>Assigned</th><th>In progress</th><th>Evidence submitted</th><th>Validated / closed</th></tr></thead><tbody>{data.byScheme.length ? data.byScheme.map((row) => <tr key={row.code}><td><span className="font-semibold">{row.code}</span><span className="ml-2 text-xs text-slate-500">{row.name}</span></td><td>{row.total}</td><td>{row.taskCounts.assigned || 0}</td><td>{row.taskCounts.in_progress || 0}</td><td>{row.taskCounts.evidence_submitted || 0}</td><td>{(row.taskCounts.validated || 0) + (row.taskCounts.closed || 0)}</td></tr>) : <tr><td colSpan="6" className="py-8 text-center text-slate-500">No records are available in this scope.</td></tr>}</tbody></table></div></section>
      </>}
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  return user?.role === 'Admin' ? (
    <>
      <AdminOverview />
      <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6"><DemoPanel /></div>
    </>
  ) : <ProgrammeDashboard />;
}

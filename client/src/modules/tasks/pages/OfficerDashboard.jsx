import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import api from '../../../api/axios';
import TaskTable from '../components/TaskTable';
import TaskFilters from '../components/TaskFilters';
import useTasks from '../components/useTasks';
import useSchemes from '../components/useSchemes';
import TaskPagination from '../components/TaskPagination';

/** Spec screen 6: counters first (each one filters the table), then tasks sorted by urgency. */
const COUNTERS = [
  { key: 'assigned', label: 'Assigned', tone: 'text-sky-700 bg-sky-50 border-sky-200' },
  { key: 'in_progress', label: 'In progress', tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  { key: 'evidence_submitted', label: 'Evidence submitted', tone: 'text-amber-700 bg-amber-50 border-amber-200' },
];

function Skeleton() {
  return <div className="grid gap-3 sm:grid-cols-3" aria-busy="true" aria-label="Loading counters">{COUNTERS.map((card) => <div key={card.key} className="h-20 animate-pulse rounded-xl bg-slate-100" />)}</div>;
}

export default function OfficerDashboard() {
  const { user } = useAuth();
  // Urgency order: earliest deadline first; tasks without a deadline go last (server sorts them).
  const [filters, setFilters] = useState({ scheme: '', status: '', priority: '', q: '', sortBy: 'deadline', sortOrder: 'asc' });
  const { tasks, loading, error, reload, pagination, setPage } = useTasks(filters);
  const { schemes } = useSchemes();
  const [counts, setCounts] = useState({ loading: true, error: '', values: null });

  const loadCounts = useCallback(() => {
    setCounts((prev) => ({ ...prev, loading: true, error: '' }));
    api.get('/dashboard/summary')
      .then(({ data }) => setCounts({ loading: false, error: '', values: data.data?.taskCounts || {} }))
      .catch((err) => setCounts({ loading: false, error: err.message, values: null }));
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  const toggleStatus = (key) => setFilters((current) => ({ ...current, status: current.status === key ? '' : key }));

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Officer</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Tasks in my jurisdiction</h1>
          <p className="mt-1 text-sm text-slate-600">
            {user?.jurisdiction?.block ? `${user.jurisdiction.block}, ${user.jurisdiction.district}. ` : ''}
            Assign new work to supervisors and review the evidence they submit.
          </p>
        </div>
        <Link to="/officer/tasks/new" className="btn-primary">+ Create task</Link>
      </header>

      <div className="mt-5">
        {counts.loading && <Skeleton />}
        {counts.error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <span>Counters could not be loaded: {counts.error}</span>
            <button className="btn-secondary" onClick={loadCounts}>Retry</button>
          </div>
        )}
        {counts.values && (
          <div className="grid gap-3 sm:grid-cols-3">
            {COUNTERS.map((card) => {
              const active = filters.status === card.key;
              return (
                <button
                  type="button"
                  key={card.key}
                  aria-pressed={active}
                  onClick={() => toggleStatus(card.key)}
                  className={`min-h-16 rounded-xl border px-4 py-3 text-left ${card.tone} ${active ? 'ring-2 ring-brand-700' : ''}`}
                >
                  <p className="text-2xl font-bold leading-none">{Number(counts.values[card.key] || 0).toLocaleString()}</p>
                  <p className="mt-1 text-xs font-semibold uppercase tracking-wide">{card.label}{active ? ' · filtered' : ''}</p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="card mt-5">
        <TaskFilters filters={filters} setFilters={setFilters} schemes={schemes} />
        {loading ? (
          <div className="p-5 text-sm text-slate-500" aria-busy="true">Loading tasks…</div>
        ) : error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-5 py-8 text-sm text-rose-700">
            <span>Tasks could not be loaded: {error}</span>
            <button className="btn-secondary" onClick={reload}>Retry</button>
          </div>
        ) : (
          <>
            <p className="px-5 pt-3 text-xs text-slate-500">Showing {tasks.length} of {pagination.total} task{pagination.total === 1 ? '' : 's'}</p>
            <TaskTable tasks={tasks} basePath="/officer/tasks" emptyMessage="No tasks match this filter in your jurisdiction. Create a task to start." />
            <TaskPagination pagination={pagination} onPage={setPage} loading={loading} />
          </>
        )}
      </div>
    </div>
  );
}

import { Link } from 'react-router-dom';
import { useAuth } from '../../../../../A/client/context/AuthContext';
import { useToast } from '../../../../../A/client/components/Toast';
import StatusBadge from '../../../../../A/client/components/StatusBadge';
import Loader from '../../../../../A/client/components/Loader';
import api from '../../../../../A/client/api/axios';
import useTasks from '../components/useTasks';
import useSchemes from '../components/useSchemes';
import TaskFilters from '../components/TaskFilters';
import { formatDay, relativeDeadline, jurisdictionLabel, PRIORITY_LABELS } from '../utils/format';
import { useState } from 'react';
import TaskPagination from '../components/TaskPagination';

/** Small summary strip: assigned / in progress / evidence submitted. */
export function StatusSummary({ tasks }) {
  const counts = tasks.reduce(
    (acc, task) => ({ ...acc, [task.status]: (acc[task.status] || 0) + 1 }),
    {}
  );
  const cards = [
    { key: 'assigned', label: 'Assigned', tone: 'text-sky-700 bg-sky-50 border-sky-200' },
    { key: 'in_progress', label: 'In progress', tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
    {
      key: 'evidence_submitted',
      label: 'Evidence submitted',
      tone: 'text-amber-700 bg-amber-50 border-amber-200',
    },
  ];

  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      {cards.map((card) => (
        <div key={card.key} className={`rounded-xl border px-4 py-3 ${card.tone}`}>
          <p className="text-2xl font-bold leading-none">{counts[card.key] || 0}</p>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide">{card.label}</p>
        </div>
      ))}
    </div>
  );
}

/** Shared task card list used by the supervisor dashboard. */
export function SupervisorTaskList({ tasks, onStart, busyId }) {
  if (!tasks.length) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="text-3xl" aria-hidden="true">
          🌾
        </p>
        <p className="mt-2 text-sm text-slate-500">No tasks are assigned to you for this filter.</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((task) => {
        const deadline = relativeDeadline(task.deadline);
        return (
          <li key={task._id} className="px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/supervisor/${task._id}`}
                    className="text-sm font-semibold text-slate-900 hover:text-brand-700"
                  >
                    {task.title}
                  </Link>
                  <StatusBadge value={task.status} />
                  <StatusBadge value={task.priority} label={`${PRIORITY_LABELS[task.priority]} priority`} />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {task.scheme?.code} · {task.worksite?.name} · {jurisdictionLabel(task.jurisdiction)}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Deadline {formatDay(task.deadline)} · <span className={deadline.tone}>{deadline.label}</span>
                </p>
              </div>
              <div className="flex flex-none items-center gap-2">
                {task.status === 'assigned' && (
                  <button
                    type="button"
                    className="btn-primary px-3 py-1.5 text-xs"
                    disabled={busyId === task._id}
                    onClick={() => onStart(task)}
                  >
                    {busyId === task._id ? 'Starting…' : 'Start work'}
                  </button>
                )}
                {task.status === 'in_progress' && (
                  <Link to={`/supervisor/${task._id}/evidence`} className="btn-primary px-3 py-1.5 text-xs">
                    Submit evidence
                  </Link>
                )}
                <Link to={`/supervisor/${task._id}`} className="btn-secondary px-3 py-1.5 text-xs">
                  Details
                </Link>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function SupervisorDashboard() {
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  const [filters, setFilters] = useState({ scheme: '', status: '', priority: '', q: '' });
  const { tasks, loading, error, reload, pagination, setPage } = useTasks(filters);
  const { schemes } = useSchemes();
  const [busyId, setBusyId] = useState(null);

  const startWork = async (task) => {
    setBusyId(task._id);
    try {
      await api.patch(`/tasks/${task._id}/status`, { status: 'in_progress' });
      success('Task moved to in progress');
      await reload();
    } catch (err) {
      toastError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Supervisor</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">My assigned tasks</h1>
          <p className="mt-1 text-sm text-slate-600">
            {user?.jurisdiction?.gramPanchayat
              ? `Works in ${jurisdictionLabel(user.jurisdiction)}. `
              : ''}
            Start a task, then submit geo-tagged evidence on site.
          </p>
        </div>
        <Link to="/supervisor" className="text-xs font-semibold text-slate-500 hover:text-slate-700">
          Refresh list
        </Link>
      </header>

      <div className="mt-5">
        <StatusSummary tasks={tasks} />
      </div>

      <div className="card">
        <TaskFilters filters={filters} setFilters={setFilters} schemes={schemes} />
        {loading ? (
          <Loader label="Loading your tasks…" />
        ) : error ? (
          <div className="px-5 py-8 text-center text-sm text-rose-700">{error}</div>
        ) : (
          <>
            <SupervisorTaskList tasks={tasks} onStart={startWork} busyId={busyId} />
            <TaskPagination pagination={pagination} onPage={setPage} loading={loading} />
          </>
        )}
      </div>
    </div>
  );
}

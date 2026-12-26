import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../../../A/client/context/AuthContext';
import Loader from '../../../../../A/client/components/Loader';
import TaskTable from '../components/TaskTable';
import TaskFilters from '../components/TaskFilters';
import useTasks from '../components/useTasks';
import useSchemes from '../components/useSchemes';
import { StatusSummary } from './SupervisorDashboard';
import TaskPagination from '../components/TaskPagination';

export default function OfficerDashboard() {
  const { user } = useAuth();
  const [filters, setFilters] = useState({ scheme: '', status: '', priority: '', q: '' });
  const { tasks, loading, error, pagination, setPage } = useTasks(filters);
  const { schemes } = useSchemes();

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
        <Link to="/officer/tasks/new" className="btn-primary">
          + Create task
        </Link>
      </header>

      <div className="mt-5">
        <StatusSummary tasks={tasks} />
      </div>

      <div className="card">
        <TaskFilters filters={filters} setFilters={setFilters} schemes={schemes} />
        {loading ? (
          <Loader label="Loading tasks…" />
        ) : error ? (
          <div className="px-5 py-8 text-center text-sm text-rose-700">{error}</div>
        ) : (
          <>
            <TaskTable tasks={tasks} basePath="/officer/tasks" emptyMessage="No tasks match this filter in your jurisdiction." />
            <TaskPagination pagination={pagination} onPage={setPage} loading={loading} />
          </>
        )}
      </div>
    </div>
  );
}

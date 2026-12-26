import { useState } from 'react';
import { Link } from 'react-router-dom';
import Loader from '../../../../../A/client/components/Loader';
import TaskTable from '../components/TaskTable';
import TaskFilters from '../components/TaskFilters';
import useTasks from '../components/useTasks';
import useSchemes from '../components/useSchemes';
import { StatusSummary } from './SupervisorDashboard';
import TaskPagination from '../components/TaskPagination';

export default function AdminAllTasks() {
  const [filters, setFilters] = useState({ scheme: '', status: '', priority: '', q: '' });
  const { tasks, loading, error, pagination, setPage } = useTasks(filters);
  const { schemes } = useSchemes();

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Administration</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">All tasks</h1>
          <p className="mt-1 text-sm text-slate-600">
            Cross-scheme, cross-jurisdiction view. Admins can audit where every assignment currently sits.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/workflows" className="btn-secondary">
            Workflow configuration
          </Link>
          <Link to="/admin/tasks/new" className="btn-primary">
            + Create task
          </Link>
        </div>
      </header>

      <div className="mt-5">
        <StatusSummary tasks={tasks} />
      </div>

      <div className="card">
        <TaskFilters filters={filters} setFilters={setFilters} schemes={schemes} />
        {loading ? (
          <Loader label="Loading all tasks…" />
        ) : error ? (
          <div className="px-5 py-8 text-center text-sm text-rose-700">{error}</div>
        ) : (
          <>
            <div className="flex items-center justify-between px-5 py-2 text-xs text-slate-500">
              <span>{tasks.length} task(s) on this page</span>
              <span>Newest first · paginated results</span>
            </div>
            <TaskTable tasks={tasks} basePath="/admin/tasks" emptyMessage="No tasks have been created yet." />
            <TaskPagination pagination={pagination} onPage={setPage} loading={loading} />
          </>
        )}
      </div>
    </div>
  );
}

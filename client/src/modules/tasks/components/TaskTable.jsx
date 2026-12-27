import { Link } from 'react-router-dom';
import StatusBadge from '../../../components/StatusBadge';
import { formatDay, jurisdictionLabel, relativeDeadline, PRIORITY_LABELS } from '../utils/format';

/**
 * Shared task table. `basePath` controls where row links point so the same
 * table serves supervisor, officer and admin screens.
 */
export default function TaskTable({ tasks, basePath, showAssignee = true, emptyMessage = 'No tasks yet.' }) {
  if (!tasks.length) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="text-3xl" aria-hidden="true">
          📋
        </p>
        <p className="mt-2 text-sm text-slate-500">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th>Task</th>
            <th>Scheme</th>
            {showAssignee && <th>Assignee</th>}
            <th>Priority</th>
            <th>Status</th>
            <th>Deadline</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => {
            const deadline = relativeDeadline(task.deadline);
            return (
              <tr key={task._id} className="hover:bg-slate-50/70">
                <td>
                  <Link to={`${basePath}/${task._id}`} className="font-semibold text-slate-900 hover:text-brand-700">
                    {task.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {task.worksite?.name}
                    {task.jurisdiction?.block ? ` · ${jurisdictionLabel(task.jurisdiction)}` : ''}
                  </p>
                </td>
                <td>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    {task.scheme?.code || '—'}
                  </span>
                </td>
                {showAssignee && <td className="text-sm">{task.assignedTo?.name || '—'}</td>}
                <td>
                  <StatusBadge value={task.priority} label={PRIORITY_LABELS[task.priority]} />
                </td>
                <td>
                  <StatusBadge value={task.status} />
                  {task.currentStage?.label && <p className="mt-1 text-[11px] text-slate-500">Stage: {task.currentStage.label}</p>}
                </td>
                <td>
                  <span className="text-xs text-slate-600">{formatDay(task.deadline)}</span>
                  <p className={`text-[11px] ${deadline.tone}`}>{deadline.label}</p>
                </td>
                <td className="text-right">
                  <Link to={`${basePath}/${task._id}`} className="text-xs font-semibold text-brand-700 hover:underline">
                    Open →
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

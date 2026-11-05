import { Link } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
const LIFECYCLE_STEPS = [
  { key: 'assignment', label: 'Assignment' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'validation', label: 'Validation' },
  { key: 'issue', label: 'Issue' },
  { key: 'escalation', label: 'Escalation' },
  { key: 'corrective_action', label: 'Corrective action' },
  { key: 'verification', label: 'Verification' },
  { key: 'closure', label: 'Closure' },
];

const SCHEME_ROWS = [
  { code: 'VBGRAMG', name: 'VB-G RAM G', assigned: 14, pending: 6, grievances: 2, escalated: 1, closed: 5 },
  { code: 'JJM', name: 'Jal Jeevan Mission', assigned: 11, pending: 4, grievances: 3, escalated: 2, closed: 2 },
  { code: 'SBMG', name: 'Swachh Bharat Mission (Gramin)', assigned: 9, pending: 3, grievances: 1, escalated: 0, closed: 5 },
];

const TOTALS = SCHEME_ROWS.reduce(
  (acc, row) => ({
    assigned: acc.assigned + row.assigned,
    pending: acc.pending + row.pending,
    grievances: acc.grievances + row.grievances,
    escalated: acc.escalated + row.escalated,
    closed: acc.closed + row.closed,
  }),
  { assigned: 0, pending: 0, grievances: 0, escalated: 0, closed: 0 }
);

function Metric({ label, value, tone = 'text-slate-900' }) {
  return (
    <div className="card px-4 py-4">
      <p className={`text-2xl font-bold ${tone}`}>{value}</p>
      <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Programme overview</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            {user?.name} · {user?.role} · cross-scheme snapshot
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge-phase2">Coming in Phase II</span>
          <Link to="/audit" className="btn-secondary">
            Open audit trail
          </Link>
        </div>
      </header>

      <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        All figures below are illustrative dummy values for the Phase I demo. Charts and live aggregates
        are Phase II work; the seeded database is the source once the reporting API lands.
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Metric label="Assigned" value={TOTALS.assigned} />
        <Metric label="Pending evidence" value={TOTALS.pending} tone="text-amber-700" />
        <Metric label="Open grievances" value={TOTALS.grievances} tone="text-rose-700" />
        <Metric label="Escalated" value={TOTALS.escalated} tone="text-orange-700" />
        <Metric label="Closed" value={TOTALS.closed} tone="text-emerald-700" />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <section className="card overflow-hidden">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Counts per scheme</h2>
            <span className="text-xs text-slate-400">Dummy data</span>
          </div>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Scheme</th>
                  <th>Assigned</th>
                  <th>Pending</th>
                  <th>Grievances</th>
                  <th>Escalated</th>
                  <th>Closed</th>
                </tr>
              </thead>
              <tbody>
                {SCHEME_ROWS.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <p className="text-xs font-bold text-slate-800">{row.code}</p>
                      <p className="text-[11px] text-slate-500">{row.name}</p>
                    </td>
                    <td className="text-sm">{row.assigned}</td>
                    <td className="text-sm text-amber-700">{row.pending}</td>
                    <td className="text-sm text-rose-700">{row.grievances}</td>
                    <td className="text-sm text-orange-700">{row.escalated}</td>
                    <td className="text-sm text-emerald-700">{row.closed}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold">
                  <td className="text-xs uppercase tracking-wide text-slate-500">Total</td>
                  <td className="text-sm">{TOTALS.assigned}</td>
                  <td className="text-sm">{TOTALS.pending}</td>
                  <td className="text-sm">{TOTALS.grievances}</td>
                  <td className="text-sm">{TOTALS.escalated}</td>
                  <td className="text-sm">{TOTALS.closed}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <aside className="space-y-5">
          <section className="card">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Lifecycle funnel</h2>
            </div>
            <div className="card-body">
              <ol className="space-y-2">
                {LIFECYCLE_STEPS.map((step, index) => {
                  const width = 100 - index * 9;
                  return (
                    <li key={step.key}>
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                        <span>{step.label}</span>
                        <span className="text-slate-400">{index < 4 ? `${12 - index * 2}` : `${Math.max(2, 6 - index)}`}</span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-slate-100">
                        <div className="h-2 rounded-full bg-brand-600" style={{ width: `${width}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-3 text-[11px] text-slate-400">
                Illustrative shape only — no live counters yet.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Quick links</h2>
            </div>
            <div className="card-body grid gap-2 text-sm">
              <Link to="/admin/tasks" className="font-semibold text-brand-700 hover:underline">
                All tasks →
              </Link>
              <Link to="/admin/workflows" className="font-semibold text-brand-700 hover:underline">
                Workflow configuration →
              </Link>
              <Link to="/audit" className="font-semibold text-brand-700 hover:underline">
                Audit trail →
              </Link>
              <Link to="/issues/validation" className="font-semibold text-brand-700 hover:underline">
                Issue lifecycle preview →
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

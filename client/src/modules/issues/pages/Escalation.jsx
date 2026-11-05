import { useState } from 'react';
import { Link } from 'react-router-dom';
import PhaseTwoNotice from '../components/PhaseTwoNotice';
import LifecycleStepper from '../components/LifecycleStepper';
import useIssues from '../useIssues';
import { DUMMY_ISSUES, ISSUE_STATUS_LABEL, SEVERITY_TONE } from '../dummyData';
import Loader from '../../../components/Loader';

const ROUTED_ROLE = {
  critical: 'District Officer',
  high: 'Block Officer',
  medium: 'Gram Panchayat Officer',
  low: 'Panchayat Secretary',
};

const SLA_BY_SEVERITY = { critical: 24, high: 48, medium: 72, low: 120 };

function SlaCountdown({ issue }) {
  // Deliberately static: the live SLA timer is Phase II.
  const due = issue.slaDueAt ? new Date(issue.slaDueAt) : null;
  const hours = SLA_BY_SEVERITY[issue.severity] || 72;
  const overdue = due ? due.getTime() < Date.now() : false;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
        overdue
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : 'border-slate-200 bg-white text-slate-600'
      }`}
      title="Static placeholder — the SLA timer engine ships in Phase II"
    >
      ⏱ {overdue ? 'SLA window elapsed' : `${hours}h window`} · static
    </span>
  );
}

export default function Escalation() {
  const { issues, source, loading } = useIssues();
  const [escalated, setEscalated] = useState({});

  const escalationIssues = issues.filter((issue) =>
    ['open', 'escalated'].includes(issue.status)
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Escalation</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Escalation &amp; grievance routing</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Unresolved issues escalate by severity and SLA. Routing rules live in the scheme’s workflow
            definition, not in code.
          </p>
        </div>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Data source: {source === 'api' ? 'seeded /api/issues' : 'bundled sample'}
        </span>
      </header>

      <div className="mt-4">
        <PhaseTwoNotice what="Escalation routing and the SLA timer" />
      </div>

      <div className="mt-4 card card-body">
        <LifecycleStepper activeStep="escalation" />
      </div>

      {loading ? (
        <Loader label="Loading escalation queue…" />
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <section className="card overflow-hidden">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Escalation queue</h2>
              <span className="text-xs text-slate-400">{escalationIssues.length} open item(s)</span>
            </div>
            {escalationIssues.length ? (
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Issue</th>
                      <th>Severity</th>
                      <th>Routed to</th>
                      <th>SLA</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {escalationIssues.map((issue) => (
                      <tr key={issue._id}>
                        <td>
                          <p className="text-sm font-semibold text-slate-900">{issue.task?.title}</p>
                          <p className="text-xs text-slate-500">
                            {issue.task?.scheme?.code} · {issue.task?.jurisdiction?.block || '—'}
                          </p>
                        </td>
                        <td>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase ${
                              SEVERITY_TONE[issue.severity]
                            }`}
                          >
                            {issue.severity}
                          </span>
                        </td>
                        <td className="text-xs">
                          <p className="font-semibold text-slate-800">{ROUTED_ROLE[issue.severity]}</p>
                          <p className="text-slate-500">{issue.routedTo?.name || 'Unassigned in Phase I'}</p>
                        </td>
                        <td>
                          <SlaCountdown issue={issue} />
                        </td>
                        <td className="text-xs font-medium text-slate-600">
                          {ISSUE_STATUS_LABEL[issue.status] || issue.status}
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="btn-secondary px-2.5 py-1 text-[11px]"
                            onClick={() =>
                              setEscalated((prev) => ({ ...prev, [issue._id]: true }))
                            }
                          >
                            Escalate
                          </button>
                          {escalated[issue._id] && (
                            <p className="mt-1 text-[10px] font-semibold text-amber-700">Phase II</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="card-body text-sm text-slate-500">No open escalations in the sample set.</div>
            )}
          </section>

          <aside className="space-y-5">
            <section className="card">
              <div className="card-header">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                  Routing matrix (sample)
                </h2>
              </div>
              <div className="card-body space-y-2 text-xs">
                {Object.entries(ROUTED_ROLE).map(([severity, role]) => (
                  <div key={severity} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${SEVERITY_TONE[severity]}`}
                    >
                      {severity}
                    </span>
                    <span className="text-slate-600">
                      {role} · {SLA_BY_SEVERITY[severity]}h
                    </span>
                  </div>
                ))}
                <p className="pt-2 text-[11px] leading-relaxed text-slate-500">
                  In Phase II these rows are generated from each scheme’s <code>escalationRules</code>.
                </p>
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Resolved samples</h2>
              </div>
              <div className="card-body space-y-2">
                {DUMMY_ISSUES.filter((issue) => ['corrective_action', 'verification'].includes(issue.status)).map(
                  (issue) => (
                    <div key={issue._id} className="rounded-lg border border-slate-100 px-3 py-2">
                      <p className="text-xs font-semibold text-slate-800">{issue.task?.title}</p>
                      <p className="text-[11px] text-slate-500">{ISSUE_STATUS_LABEL[issue.status]}</p>
                    </div>
                  )
                )}
                <Link to="/issues/corrective-action" className="block pt-1 text-xs font-semibold text-brand-700 hover:underline">
                  Open corrective action →
                </Link>
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

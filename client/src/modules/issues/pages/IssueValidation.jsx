import { useState } from 'react';
import { Link } from 'react-router-dom';
import PhaseTwoNotice from '../components/PhaseTwoNotice';
import LifecycleStepper from '../components/LifecycleStepper';
import useIssues from '../useIssues';
import {
  DUMMY_ISSUES,
  ISSUE_STATUS_LABEL,
  SEVERITY_TONE,
  STATUS_TO_STEP,
} from '../dummyData';
import Loader from '../../../components/Loader';

const TYPE_LABEL = {
  validation_failed: 'Validation failed',
  sla_breach: 'SLA breach',
  grievance: 'Grievance',
  quality: 'Quality',
  other: 'Other',
};

export default function IssueValidation() {
  const { issues, source, loading } = useIssues();
  const [selectedId, setSelectedId] = useState(DUMMY_ISSUES[0]._id);
  const [flagMessage, setFlagMessage] = useState('');

  const selected = issues.find((issue) => issue._id === selectedId) || issues[0];
  const activeStep = STATUS_TO_STEP[selected?.status] || 'validation';

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Validation</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Validation &amp; issue raising</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            After evidence arrives, an officer validates it against the scheme rules. Failed validation
            raises an issue that enters the escalation path.
          </p>
        </div>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Data source: {source === 'api' ? 'seeded /api/issues' : 'bundled sample'}
        </span>
      </header>

      <div className="mt-4">
        <PhaseTwoNotice what="Validation and issue raising" />
      </div>

      <div className="mt-4 card card-body">
        <LifecycleStepper activeStep={activeStep} />
      </div>

      {loading ? (
        <Loader label="Loading sample issues…" />
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_1fr]">
          <section className="card overflow-hidden">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                Evidence queue (sample)
              </h2>
              <span className="text-xs text-slate-400">{issues.length} items</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {issues.map((issue) => (
                <li key={issue._id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(issue._id);
                      setFlagMessage('');
                    }}
                    className={`w-full px-5 py-3 text-left transition hover:bg-slate-50 ${
                      issue._id === selectedId ? 'bg-brand-50/70' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{issue.task?.title}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          SEVERITY_TONE[issue.severity]
                        }`}
                      >
                        {issue.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {issue.task?.scheme?.code} · {issue.task?.worksite?.name} ·{' '}
                      {TYPE_LABEL[issue.type] || issue.type}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {selected && (
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                    Validate evidence
                  </h2>
                  <p className="text-xs text-slate-400">{selected.task?.title}</p>
                </div>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                  {ISSUE_STATUS_LABEL[selected.status] || selected.status}
                </span>
              </div>
              <div className="card-body space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-600">
                  <p className="font-semibold text-slate-800">Evidence snapshot</p>
                  <p className="mt-1">
                    Photo present · Geo-tag {selected.task?.scheme?.code === 'JJM' ? 'optional' : 'required'} ·
                    Timestamp recorded · Remarks added
                  </p>
                  <p className="mt-1 text-slate-400">
                    Dummy evidence thumbnail — real photo renders here from /uploads in Phase II.
                  </p>
                  <div className="mt-2 flex h-24 items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-[11px] text-slate-400">
                    12.7288, 77.2643 · captured 2026-10-18 14:12
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Validation checks
                  </p>
                  <ul className="mt-2 space-y-1.5 text-sm">
                    {[
                      'Photo matches the worksite',
                      'Geo-tag inside the worksite radius',
                      'Captured within the SLA window',
                      'Visible asset matches the task description',
                    ].map((check) => (
                      <li key={check} className="flex items-start gap-2 text-slate-600">
                        <span className="mt-0.5 text-emerald-600" aria-hidden="true">
                          ○
                        </span>
                        {check}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setFlagMessage('Validation will be stored in Phase II. No action was taken.')}
                  >
                    Validate
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setFlagMessage('Issue raising is a Phase II flow. No issue was created.')}
                  >
                    Flag issue
                  </button>
                </div>

                {flagMessage && (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {flagMessage}
                  </p>
                )}

                <p className="border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
                  {selected.description}
                </p>
                <Link to="/issues/escalation" className="text-xs font-semibold text-brand-700 hover:underline">
                  View escalation queue →
                </Link>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

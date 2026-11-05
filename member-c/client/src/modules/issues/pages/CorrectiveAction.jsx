import { useState } from 'react';
import { Link } from 'react-router-dom';
import PhaseTwoNotice from '../components/PhaseTwoNotice';
import LifecycleStepper from '../components/LifecycleStepper';
import useIssues from '../useIssues';
import {
  DUMMY_CORRECTIVE_ACTIONS,
  ISSUE_STATUS_LABEL,
  SEVERITY_TONE,
} from '../dummyData';
import Loader from '../../../components/Loader';

export default function CorrectiveAction() {
  const { issues, loading } = useIssues();
  const [selectedId, setSelectedId] = useState(DUMMY_CORRECTIVE_ACTIONS[0].issueId);
  const [submitted, setSubmitted] = useState(false);

  const actions = DUMMY_CORRECTIVE_ACTIONS;
  const selected = actions.find((action) => action.issueId === selectedId) || actions[0];
  const issue = issues.find((item) => item._id === selected.issueId);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Remediation</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Corrective action</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            The supervisor records what was fixed and attaches supporting evidence; the officer then
            verifies it before closure.
          </p>
        </div>
        <Link to="/issues/verification" className="btn-secondary">
          Go to verification →
        </Link>
      </header>

      <div className="mt-4">
        <PhaseTwoNotice what="Corrective action capture" />
      </div>

      <div className="mt-4 card card-body">
        <LifecycleStepper activeStep="corrective_action" />
      </div>

      {loading ? (
        <Loader label="Loading sample corrective actions…" />
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.2fr]">
          <section className="card overflow-hidden">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                Actions in progress
              </h2>
              <span className="text-xs text-slate-400">{actions.length} samples</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {actions.map((action) => (
                <li key={action.issueId}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(action.issueId);
                      setSubmitted(false);
                    }}
                    className={`w-full px-5 py-3 text-left transition hover:bg-slate-50 ${
                      action.issueId === selectedId ? 'bg-brand-50/70' : ''
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900">
                      {issue?.task?.title || actions.find((a) => a.issueId === action.issueId)?.issueId}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">{action.status}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Due {action.dueBy}</p>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                  Record corrective action
                </h2>
                <p className="text-xs text-slate-400">{issue?.task?.title || 'Sample issue'}</p>
              </div>
              {issue && (
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${SEVERITY_TONE[issue.severity]}`}>
                  {issue.severity}
                </span>
              )}
            </div>
            <div className="card-body space-y-4">
              {issue && (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{issue.description}</p>
              )}

              <div>
                <p className="label">Action taken</p>
                <p className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                  {selected.action}
                </p>
              </div>

              <div>
                <p className="label">Supporting evidence</p>
                <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-3">
                  <span className="flex h-12 w-12 flex-none items-center justify-center rounded-md bg-white text-lg ring-1 ring-slate-200">
                    📷
                  </span>
                  <div className="text-xs">
                    <p className="font-semibold text-slate-700">{selected.evidenceLabel}</p>
                    <p className="text-slate-400">Photo + geo-tag reused from the evidence module</p>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="label">Status</p>
                  <p className="text-sm text-slate-700">
                    {ISSUE_STATUS_LABEL[issue?.status] || 'Corrective action'}
                  </p>
                </div>
                <div>
                  <p className="label">Verification owner</p>
                  <p className="text-sm text-slate-700">{issue?.routedTo?.name || 'Block Officer'}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => setSubmitted(true)}
                  disabled={submitted}
                >
                  Submit for verification
                </button>
                <Link to="/issues/verification" className="btn-secondary">
                  Verification screen
                </Link>
              </div>

              {submitted && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Not submitted — corrective action execution is a Phase II feature. This preview only shows
                  the intended interaction.
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

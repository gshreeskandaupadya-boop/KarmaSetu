import { useState } from 'react';
import { Link } from 'react-router-dom';
import PhaseTwoNotice from '../components/PhaseTwoNotice';
import LifecycleStepper from '../components/LifecycleStepper';
import useIssues from '../useIssues';
import { ISSUE_STATUS_LABEL, SEVERITY_TONE } from '../dummyData';
import Loader from '../../../components/Loader';

const TIMELINE = [
  { key: 'raised', label: 'Issue raised', at: '2026-10-18 14:20', actor: 'R. Kulkarni · Officer' },
  { key: 'escalated', label: 'Escalated to Block Officer', at: '2026-10-19 09:05', actor: 'System rule (static)' },
  { key: 'action', label: 'Corrective action recorded', at: '2026-10-21 16:40', actor: 'L. Manjula · Supervisor' },
  { key: 'verified', label: 'Verification pending', at: '—', actor: 'S. Gowda · Officer' },
];

export default function Verification() {
  const { issues, loading } = useIssues();
  const [state, setState] = useState({ verified: false, closed: false });
  const [notice, setNotice] = useState('');

  const issue = issues.find((item) => ['verification', 'corrective_action', 'closed'].includes(item.status)) || issues[0];
  const activeStep = state.closed ? 'closure' : state.verified ? 'verification' : 'verification';

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Closure</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Verification &amp; closure</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            The officer verifies that the corrective action actually resolved the issue, then closes the
            loop with an immutable audit entry.
          </p>
        </div>
        <span className="badge-phase2">Coming in Phase II</span>
      </header>

      <div className="mt-4">
        <PhaseTwoNotice what="Verification and closure" />
      </div>

      <div className="mt-4 card card-body">
        <LifecycleStepper activeStep={activeStep} />
      </div>

      {loading ? (
        <Loader label="Loading verification queue…" />
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.3fr_1fr]">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                  Awaiting verification
                </h2>
                <p className="text-xs text-slate-400">{issue?.task?.title}</p>
              </div>
              {state.closed ? (
                <span className="rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase text-emerald-700">
                  ✓ Closed
                </span>
              ) : (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-bold uppercase text-slate-600">
                  {ISSUE_STATUS_LABEL[issue?.status] || 'Verification'}
                </span>
              )}
            </div>

            <div className="card-body space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-100 px-3 py-2">
                  <p className="label">Scheme</p>
                  <p className="text-sm text-slate-800">{issue?.task?.scheme?.code || 'SBMG'}</p>
                </div>
                <div className="rounded-lg border border-slate-100 px-3 py-2">
                  <p className="label">Severity</p>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase ${SEVERITY_TONE[issue?.severity || 'medium']}`}>
                    {issue?.severity || 'medium'}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-100 px-3 py-2 sm:col-span-2">
                  <p className="label">Corrective action</p>
                  <p className="text-sm text-slate-800">
                    Chamber lid opened and photographed; supervisor remarks confirm the second chamber is now
                    visible. New geo-tagged photo attached.
                  </p>
                </div>
              </div>

              <div>
                <p className="label">Lifecycle timeline (sample)</p>
                <ol className="space-y-3">
                  {TIMELINE.map((entry, index) => (
                    <li key={entry.key} className="flex gap-3">
                      <span className="mt-1 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-700 ring-1 ring-brand-200">
                        {index + 1}
                      </span>
                      <div className="text-xs">
                        <p className="font-semibold text-slate-800">{entry.label}</p>
                        <p className="text-slate-500">
                          {entry.at} · {entry.actor}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={state.verified || state.closed}
                  onClick={() => {
                    setState((prev) => ({ ...prev, verified: true }));
                    setNotice('Verification is a Phase II action — the issue was not updated.');
                  }}
                >
                  {state.verified ? 'Verified (preview)' : 'Verify correction'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!state.verified || state.closed}
                  onClick={() => {
                    setState((prev) => ({ ...prev, closed: true }));
                    setNotice('Closure is a Phase II action — no audit entry was written.');
                  }}
                >
                  {state.closed ? 'Closed (preview)' : 'Close issue'}
                </button>
                <Link to="/issues/validation" className="btn-secondary">
                  Back to validation
                </Link>
              </div>

              {notice && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {notice}
                </p>
              )}
            </div>
          </section>

          <aside className="space-y-5">
            <section className="card">
              <div className="card-header">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                  What closure will do
                </h2>
              </div>
              <div className="card-body">
                <ul className="space-y-2 text-xs text-slate-600">
                  {[
                    'Freeze the issue record and its corrective action',
                    'Append a verified closure entry to the audit hash chain',
                    'Notify the supervisor and the scheme MIS owner',
                    'Reopen automatically if the asset fails a later check',
                  ].map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="text-brand-600" aria-hidden="true">
                        ◆
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                  None of the above run in Phase I; the buttons above only change local preview state.
                </p>
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Closed issues</h2>
              </div>
              <div className="card-body">
                <p className="text-sm text-slate-500">
                  No issue has been closed yet. Closed records will appear here with their audit hash.
                </p>
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

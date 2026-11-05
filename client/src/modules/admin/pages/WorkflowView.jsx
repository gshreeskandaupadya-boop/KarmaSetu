import { useEffect, useMemo, useState } from 'react';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';

const SCHEME_TONE = {
  VBGRAMG: 'border-brand-200 bg-brand-50 text-brand-800',
  JJM: 'border-sky-200 bg-sky-50 text-sky-800',
  SBMG: 'border-amber-200 bg-amber-50 text-amber-800',
};

function Requirement({ active, label }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-400'
      }`}
    >
      <span aria-hidden="true">{active ? '✓' : '—'}</span>
      {label}
    </span>
  );
}

export default function WorkflowView() {
  const [workflows, setWorkflows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeScheme, setActiveScheme] = useState('all');
  const { error: toastError } = useToast();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get('/workflows');
        if (!cancelled) setWorkflows(data.data || []);
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          toastError(err.message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toastError]);

  const visible = useMemo(() => {
    if (activeScheme === 'all') return workflows;
    return workflows.filter((w) => w.scheme?.code === activeScheme);
  }, [workflows, activeScheme]);

  if (loading) return <Loader label="Loading workflow definitions…" />;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Configuration</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Workflow definitions</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Stages, permitted roles, evidence rules and SLA values are stored as configuration data, not
            hard-coded logic. Phase II will let administrators edit these definitions.
          </p>
        </div>
        <span className="badge-phase2">Read-only in Phase I</span>
      </header>

      <div className="mt-5 flex flex-wrap gap-2">
        {['all', 'VBGRAMG', 'JJM', 'SBMG'].map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setActiveScheme(code)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              activeScheme === code
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-slate-300 bg-white text-slate-600 hover:border-brand-300'
            }`}
          >
            {code === 'all' ? 'All schemes' : code}
          </button>
        ))}
      </div>

      {error && !workflows.length ? (
        <div className="card mt-6 border-rose-200 p-6 text-sm text-rose-700">{error}</div>
      ) : (
        <div className="mt-6 grid gap-5 xl:grid-cols-2">
          {visible.map((workflow) => (
            <article key={workflow._id} className="card">
              <div className="card-header">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                        SCHEME_TONE[workflow.scheme?.code] || 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      {workflow.scheme?.code}
                    </span>
                    <h2 className="text-base font-semibold text-slate-900">{workflow.name}</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {workflow.scheme?.name} · version {workflow.version} · {workflow.stages.length} stages
                  </p>
                </div>
              </div>

              <div className="card-body space-y-4">
                <p className="text-sm leading-relaxed text-slate-600">{workflow.description}</p>

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Stages &amp; SLA
                  </h3>
                  <ol className="space-y-2">
                    {[...workflow.stages]
                      .sort((a, b) => (a.order || 0) - (b.order || 0))
                      .map((stage, index) => (
                        <li
                          key={stage.key}
                          className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2"
                        >
                          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand-700 text-[11px] font-bold text-white">
                            {index + 1}
                          </span>
                          <span className="text-sm font-semibold text-slate-800">{stage.label}</span>
                          <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                            {stage.permittedRoles?.join(' / ')}
                          </span>
                          <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                            SLA {stage.slaHours}h
                          </span>
                        </li>
                      ))}
                  </ol>
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Evidence rules
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <Requirement active={workflow.evidenceRequirements?.photo} label="Photo" />
                    <Requirement active={workflow.evidenceRequirements?.geoTag} label="Geo-tag" />
                    <Requirement active={workflow.evidenceRequirements?.timestamp} label="Timestamp" />
                    <Requirement active={workflow.evidenceRequirements?.remarks} label="Remarks" />
                    <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                      Max {workflow.evidenceRequirements?.maxPhotoMb || 5} MB
                    </span>
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Escalation rules
                  </h3>
                  {workflow.escalationRules?.length ? (
                    <ul className="space-y-1.5">
                      {workflow.escalationRules.map((rule) => (
                        <li key={rule.key || rule.label} className="text-sm text-slate-600">
                          <span className="font-medium text-slate-800">{rule.label}</span> → routes to{' '}
                          {rule.toRole} · {rule.severity} severity
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-slate-400">No escalation rules configured.</p>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import StatusBadge from '../../../components/StatusBadge';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/Toast';
import EvidenceViewer from '../components/EvidenceViewer';
import LifecycleStepper from '../components/LifecycleStepper';
import { formatDate, formatDay, jurisdictionLabel, PRIORITY_LABELS } from '../utils/format';

export default function TaskDetail({ basePath = '/officer/tasks', backTo = '/officer', backLabel = 'My jurisdiction' }) {
  const { id } = useParams();
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  const [state, setState] = useState({ loading: true, error: '', task: null, evidence: [], workflow: null });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const { data } = await api.get(`/tasks/${id}`);
      setState({ loading: false, error: '', ...data.data });
    } catch (err) {
      setState({ loading: false, error: err.message, task: null, evidence: [], workflow: null });
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const startWork = async () => {
    setBusy(true);
    try {
      await api.patch(`/tasks/${id}/status`, { status: 'in_progress' });
      success('Task moved to in progress');
      await load();
    } catch (err) {
      toastError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (state.loading) return <Loader label="Loading task…" />;
  if (state.error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="card border-rose-200 p-6 text-sm text-rose-700">{state.error}</div>
      </div>
    );
  }

  const { task, evidence, workflow } = state;
  const isAssignee = String(task.assignedTo?._id || task.assignedTo) === String(user?.id || user?._id);
  const canStart = user?.role === 'Supervisor' && isAssignee && task.status === 'assigned';
  const canUpload = user?.role === 'Supervisor' && isAssignee && task.status === 'in_progress';
  const mustStartFirst = user?.role === 'Supervisor' && isAssignee && task.status === 'assigned';

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <Link to={backTo} className="font-semibold text-brand-700 hover:underline">
          {backLabel}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="truncate">{task.title}</span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <section className="card">
            <div className="card-header">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={task.status} />
                  <StatusBadge value={task.priority} label={`${PRIORITY_LABELS[task.priority]} priority`} />
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    {task.scheme?.code}
                  </span>
                </div>
                <h1 className="mt-2 text-xl font-bold text-slate-900">{task.title}</h1>
                <p className="mt-1 text-xs text-slate-500">
                  Current stage: <span className="font-semibold text-slate-700">{task.currentStage?.label || 'Assignment'}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {canStart && (
                  <button type="button" className="btn-primary" onClick={startWork} disabled={busy}>
                    {busy ? 'Starting…' : 'Start work'}
                  </button>
                )}
                {canUpload && (
                  <Link to={`${basePath}/${task._id}/evidence`} className="btn-primary">
                    Submit evidence
                  </Link>
                )}
                {mustStartFirst && (
                  <span className="self-center text-xs font-medium text-slate-500">
                    Start the task to enable evidence upload
                  </span>
                )}
              </div>
            </div>
            <div className="card-body space-y-4">
              <p className="text-sm leading-relaxed text-slate-700">
                {task.description || 'No description was added for this task.'}
              </p>

              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Worksite</dt>
                  <dd className="text-slate-800">{task.worksite?.name}</dd>
                  <dd className="text-xs text-slate-500">
                    {task.worksite?.lat?.toFixed(6)}, {task.worksite?.lng?.toFixed(6)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Jurisdiction</dt>
                  <dd className="text-slate-800">{jurisdictionLabel(task.jurisdiction)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Assigned to</dt>
                  <dd className="text-slate-800">{task.assignedTo?.name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Assigned by</dt>
                  <dd className="text-slate-800">{task.assignedBy?.name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Deadline</dt>
                  <dd className="text-slate-800">{formatDay(task.deadline)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Created</dt>
                  <dd className="text-slate-800">{formatDate(task.createdAt)}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-3 text-xs">
                <a
                  className="font-semibold text-brand-700 hover:underline"
                  href={`https://www.openstreetmap.org/?mlat=${task.worksite?.lat}&mlon=${task.worksite?.lng}#map=16/${task.worksite?.lat}/${task.worksite?.lng}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open worksite on map ↗
                </a>
              </div>
            </div>
          </section>

          {workflow?.stages?.length ? (
            <section className="card">
              <div className="card-header">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Workflow stages</h2>
                <span className="text-xs text-slate-400">{workflow.name}</span>
              </div>
              <div className="card-body">
                <LifecycleStepper stages={workflow.stages} currentStage={task.currentStage} />
              </div>
            </section>
          ) : null}

          <EvidenceViewer
            evidence={evidence}
            canUpload={canUpload}
            taskId={task._id}
            requirements={workflow?.evidenceRequirements}
          />
        </div>

        <aside className="space-y-5">
          <section className="card">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Cross-scheme references</h2>
              <span className="badge-phase2">Simulated</span>
            </div>
            <div className="card-body space-y-3 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">NMMS reference</p>
                <p className={task.externalRefs?.nmmsRef ? 'font-mono text-slate-800' : 'text-slate-400'}>
                  {task.externalRefs?.nmmsRef || 'Not provided'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">e-Shram reference</p>
                <p className={task.externalRefs?.eShramRef ? 'font-mono text-slate-800' : 'text-slate-400'}>
                  {task.externalRefs?.eShramRef || 'Not provided'}
                </p>
              </div>
              <p className="text-xs leading-relaxed text-slate-500">
                Stored for traceability only. KarmaSetu does not write to NMMS or e-Shram in Phase I.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Status history</h2>
            </div>
            <div className="card-body">
              {task.statusHistory?.length ? (
                <ol className="space-y-3">
                  {[...task.statusHistory].reverse().map((entry, index) => (
                    <li key={`${entry.status}-${index}`} className="flex gap-3 text-xs">
                      <span className="mt-1 h-2 w-2 flex-none rounded-full bg-brand-600" />
                      <div>
                        <p className="font-semibold text-slate-800">
                          {entry.status.replace(/_/g, ' ')}
                          {entry.stageKey ? ` · ${entry.stageKey}` : ''}
                        </p>
                        <p className="text-slate-500">{formatDate(entry.at)}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-slate-400">No status changes recorded.</p>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

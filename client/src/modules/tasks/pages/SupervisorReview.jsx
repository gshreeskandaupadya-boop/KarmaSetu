import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../../../api/axios';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/Toast';
import Loader from '../../../components/Loader';
import StatusBadge from '../../../components/StatusBadge';
import EvidenceViewer from '../components/EvidenceViewer';
import LifecycleStepper from '../components/LifecycleStepper';
import { formatDay } from '../utils/format';
import {
  REJECT_CATEGORIES, REJECT_SEVERITIES, CORRECTION_HOURS_DEFAULT, CORRECTION_HOURS_MAX,
  reviewChecklistItems, reviewPhase, buildApprovePayload, allChecked, validateRejection,
} from '../reviewRules';

const EMPTY_REJECT = { reason: '', category: '', severity: 'medium', hours: String(CORRECTION_HOURS_DEFAULT) };

/** Spec screen 11: review checklist gates approval; reject opens a dialog with reason, category, severity and time limit. */
export default function SupervisorReview({ basePath = '/supervisor', backTo = '/supervisor' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  const [state, setState] = useState({ loading: true, error: '', task: null, evidence: [], workflow: null });
  const [checked, setChecked] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reject, setReject] = useState(EMPTY_REJECT);
  const [rejectErrors, setRejectErrors] = useState({});
  const [decisionError, setDecisionError] = useState('');

  const load = async () => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const { data } = await api.get(`/tasks/${id}`);
      setState({ loading: false, error: '', task: data.data.task, evidence: data.data.evidence || [], workflow: data.data.workflow || null });
    } catch (err) {
      setState({ loading: false, error: err.message || 'Could not load the task', task: null, evidence: [], workflow: null });
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  if (state.loading) return <Loader label="Loading review…" />;
  if (state.error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {state.error}
          <div className="mt-3 flex gap-2"><button type="button" className="btn-secondary min-h-[48px]" onClick={load}>Retry</button><Link className="btn-secondary min-h-[48px]" to={backTo}>Back</Link></div>
        </div>
      </div>
    );
  }

  const { task, evidence, workflow } = state;
  const items = reviewChecklistItems(workflow);
  const { phase } = reviewPhase({ task, evidence, user });
  const canDecide = phase === 'in_review';
  const ready = allChecked(checked, items.length);

  const run = async (action, payload, message) => {
    setBusy(true);
    setDecisionError('');
    try {
      await api.post(`/tasks/${task._id}/review/${action}`, payload);
      success(message);
      return true;
    } catch (err) {
      setDecisionError(err.message || 'The server refused this action');
      if (err.errors && Array.isArray(err.errors)) {
        setRejectErrors(err.errors.reduce((acc, item) => ({ ...acc, [String(item.field)]: item.message }), {}));
      }
      toastError(err.message || 'The server refused this action');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startReview = async () => {
    if (await run('start', {}, 'Review started')) await load();
  };

  const approve = async () => {
    if (!ready) return;
    const ok = await run('approve', buildApprovePayload(checked, note), 'Evidence approved. The officer can now verify and close the task.');
    if (ok) navigate(backTo);
  };

  const submitReject = async (event) => {
    event.preventDefault();
    const { fieldErrors, payload } = validateRejection(reject);
    setRejectErrors(fieldErrors);
    if (!payload) return;
    const ok = await run('reject', payload, 'Evidence returned to the worker for correction');
    if (ok) navigate(backTo);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <Link to={backTo} className="text-sm font-medium text-brand-700 hover:underline">← My tasks</Link>
      <header className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Supervisor review{task.code ? ` · ${task.code}` : ''}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{task.title}</h1>
          <p className="mt-1 text-xs text-slate-500">Due {formatDay(task.deadline)} · {task.worksite?.name}</p>
        </div>
        <StatusBadge value={task.status} />
      </header>

      {workflow?.stages?.length > 0 && (
        <div className="mt-4"><LifecycleStepper stages={workflow.stages} currentStage={task.currentStage} /></div>
      )}

      {phase === 'not_waiting' && (
        <div role="status" className="mt-5 card p-6 text-sm text-slate-600">
          This task is not waiting for review (status: {task.status.replace(/_/g, ' ')}).
          <Link className="ml-2 font-medium text-brand-700 hover:underline" to={`${basePath}/${task._id}`}>Open the task</Link>
        </div>
      )}

      {phase === 'own_evidence' && (
        <div role="status" className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          You submitted this evidence, so you cannot review it. Another Supervisor must approve or return it.
        </div>
      )}

      {decisionError && <div role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{decisionError}</div>}

      <div className="mt-5">
        <EvidenceViewer evidence={evidence} canUpload={false} taskId={task._id} requirements={workflow?.evidenceRequirements} />
      </div>

      {phase === 'needs_start' && (
        <section className="card mt-5 p-5">
          <p className="text-sm text-slate-600">Start the review to open the checklist. Review stays with this task until you approve it or return it.</p>
          <button type="button" className="btn-primary mt-3 min-h-[48px]" onClick={startReview} disabled={busy}>{busy ? 'Starting…' : 'Start review'}</button>
        </section>
      )}

      {canDecide && (
        <section className="card mt-5" aria-labelledby="checklist-heading">
          <div className="card-header"><h2 id="checklist-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-500">Review checklist</h2></div>
          <div className="space-y-3 p-5">
            {items.map((label, index) => (
              <label key={label} className="flex min-h-[48px] cursor-pointer items-center gap-3 text-sm text-slate-800">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-brand-700"
                  checked={checked[index] === true}
                  onChange={(event) => setChecked((prev) => items.map((_, i) => (i === index ? event.target.checked : prev[i] === true)))}
                />
                {label}
              </label>
            ))}
            <label className="block text-sm font-medium text-slate-700">
              Note (optional)
              <textarea className="input mt-1" rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            {!ready && <p className="text-xs text-slate-500">Tick every item to enable approval.</p>}
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className="btn-primary min-h-[48px]" onClick={approve} disabled={!ready || busy}>{busy ? 'Saving…' : 'Approve evidence'}</button>
              <button type="button" className="btn-secondary min-h-[48px]" onClick={() => setRejectOpen(true)} disabled={busy}>Return for correction</button>
            </div>
          </div>
        </section>
      )}

      {rejectOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center" role="presentation">
          <form role="dialog" aria-modal="true" aria-labelledby="reject-title" className="card w-full max-w-md space-y-4 p-5" onSubmit={submitReject} noValidate>
            <h2 id="reject-title" className="text-lg font-semibold text-slate-900">Return for correction</h2>
            <label className="block text-sm font-medium text-slate-700">
              Reason (required)
              <textarea className="input mt-1" rows={3} maxLength={2000} value={reject.reason} aria-invalid={Boolean(rejectErrors.reason)} aria-describedby={rejectErrors.reason ? 'reject-reason-error' : undefined} onChange={(event) => setReject({ ...reject, reason: event.target.value })} />
              {rejectErrors.reason && <span id="reject-reason-error" className="mt-1 block text-xs text-rose-700">{rejectErrors.reason}</span>}
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Category
              <select className="input mt-1" value={reject.category} onChange={(event) => setReject({ ...reject, category: event.target.value })}>
                {REJECT_CATEGORIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Severity
              <select className="input mt-1" value={reject.severity} onChange={(event) => setReject({ ...reject, severity: event.target.value })}>
                {REJECT_SEVERITIES.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Time limit for correction (hours, 1–{CORRECTION_HOURS_MAX})
              <input type="number" min={1} max={CORRECTION_HOURS_MAX} step={1} className="input mt-1" value={reject.hours} aria-invalid={Boolean(rejectErrors.hours)} onChange={(event) => setReject({ ...reject, hours: event.target.value })} />
              {rejectErrors.hours && <span className="mt-1 block text-xs text-rose-700">{rejectErrors.hours}</span>}
            </label>
            <p className="text-xs text-slate-500">The correction is assigned to the current assignee of this task.</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button type="button" className="btn-secondary min-h-[48px]" onClick={() => { setRejectOpen(false); setRejectErrors({}); }} disabled={busy}>Cancel</button>
              <button type="submit" className="btn-primary min-h-[48px]" disabled={busy}>{busy ? 'Returning…' : 'Return for correction'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

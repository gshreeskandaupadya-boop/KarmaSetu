import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { taskService } from '../../../B/frontend/services/taskService';
import { userService } from '../../../A/frontend/services/userService';
import { ISSUE_CATEGORIES, SEVERITIES } from '../../../A/frontend/services/shared/constants';
import { formatTime } from '../../../A/frontend/services/shared/format';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import { useToast } from '../../../A/frontend/contexts/ToastContext';
import {
  SlaChip,
  StageStepper,
  EvidenceGallery,
  Skeleton,
  EmptyState,
  ErrorState,
  Modal,
} from '../../../A/frontend/components/ui';

export function ReviewPage() {
  const params = useParams();
  const ref = decodeURIComponent(params.taskId || params.code || params.taskRef || '');
  const { t } = useLang();
  const { dataTick } = useAppData();
  const toastApi = useToast();
  const navigate = useNavigate();

  const [bundle, setBundle] = useState(null);
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState({});
  const [reviewNote, setReviewNote] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      const [b, us] = await Promise.all([
        taskService.getTask(ref),
        userService.listUsers({ role: 'Worker' }).catch(() => []),
      ]);
      setBundle(b);
      setWorkers((Array.isArray(us) ? us : []).filter((u) => u.isActive !== false));
      const items = b?.task?.checklistItems || b?.task?.workflowSnapshot?.reviewChecklist || [];
      setChecked((prev) => {
        const next = {};
        items.forEach((label, i) => {
          next[i] = prev[i] !== undefined ? prev[i] : false;
        });
        return next;
      });
    } catch (err) {
      setError(err?.message || 'Could not load task review.');
    } finally {
      setLoading(false);
    }
  }, [ref]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  if (loading) return <Skeleton lines={4} />;
  if (error || !bundle?.task) {
    return <ErrorState message={error || 'Task not found.'} onRetry={load} />;
  }

  const task = bundle.task;
  const checklistItems =
    (task.checklistItems && task.checklistItems.length && task.checklistItems) ||
    task?.workflowSnapshot?.reviewChecklist || ['Photos are clear', 'Full 200 m is covered', 'Surface is compacted'];
  const allTicked = checklistItems.every((_, i) => Boolean(checked[i]));
  const canReviewNow = task.stage === 'submitted' || task.stage === 'review';

  const submittedEvidence = (bundle.evidence || []).filter((e) => e.status === 'submitted' || e.round === 'initial' || e.round === 'correction');
  const displayEvidence = (bundle.evidence || []).length ? (bundle.evidence || []) : submittedEvidence;
  const latestEv = (bundle.evidence || []).slice(-1)[0] || null;
  const workerRemarkText = reviewNote
    ? ''
    : latestEv?.remark || 'Potholes filled and compacted.';

  const handleApprove = async () => {
    if (!allTicked || busy) return;
    setBusy(true);
    try {
      const checksArray = checklistItems.map((_, i) => Boolean(checked[i]));
      await taskService.approveReview(task.code, {
        checks: checksArray,
        checklist: checksArray,
        note: reviewNote,
        reviewNote,
      });
      toastApi.toast(`${task.code} evidence approved — moved to Verification.`, 'success');
      navigate(`/tasks/${encodeURIComponent(task.code)}`);
    } catch (err) {
      toastApi.toast(err?.message || 'Could not approve evidence.', 'error');
      if (err?.fieldErrors?.checklist) setError(err.fieldErrors.checklist);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">Review {task.code}</h1>
          <p className="mt-0.5 text-xs text-muted sm:text-sm">
            {task.title} · {task.workerName || 'Worker'} · submitted {task.submittedAt ? formatTime(task.submittedAt) : 'today'}
          </p>
        </div>
        <SlaChip task={task} prefix="SLA " tone={task.sla?.overdue || task.sla?.tone === 'danger' ? 'danger' : 'success'} />
      </div>

      <div className="card p-4">
        <StageStepper stage={task.stage === 'submitted' ? 'review' : task.stage} verificationPassed={task.verificationPassed} />
      </div>

      {!canReviewNow && (
        <div className="rounded-xl bg-[#FEF3DC] px-4 py-3 text-xs font-semibold text-[#9A5B00]">
          This task is now at {task.stageLabel} stage — review actions are disabled because its review is already recorded.
        </div>
      )}
      {error && <ErrorState message={error} onRetry={load} />}

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="card space-y-3 p-4 sm:p-5 lg:col-span-2">
          <h2 className="text-base font-bold text-[#16212B]">Submitted evidence</h2>
          <EvidenceGallery
            items={displayEvidence}
            columns={2}
            captionFor={(ev) => ev.caption || ev.remark || undefined}
            emptyText="No submitted photos for this round yet."
          />
          <p className="text-xs text-muted">Click a photo to zoom. Location is device-reported, not independently verified.</p>
          <div className="rounded-xl border border-[#EEF1F3] bg-[#FAFBFC] p-3.5">
            <p className="text-sm font-bold text-[#16212B]">Worker remark</p>
            <p className="mt-1 text-sm text-[#16212B]">{workerRemarkText || latestEv?.remark || '—'}</p>
          </div>
          {(bundle.issues || []).length > 0 && (
            <div className="pt-1 text-xs text-muted">
              Linked issues: {(bundle.issues || []).map((i) => i.reference).join(', ')}
            </div>
          )}
        </div>

        <div className="card p-4 sm:p-5">
          <h2 className="mb-3 text-base font-bold text-[#16212B]">Checklist</h2>
          <div className="space-y-2.5">
            {checklistItems.map((label, i) => (
              <label key={i} className="flex min-h-[40px] cursor-pointer items-start gap-2.5 text-sm text-[#16212B]">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#0F5E59]"
                  checked={Boolean(checked[i])}
                  disabled={!canReviewNow}
                  onChange={(e) => setChecked((prev) => ({ ...prev, [i]: e.target.checked }))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="mt-4">
            <label htmlFor="review-note" className="label">Review note</label>
            <input
              id="review-note"
              type="text"
              className="input"
              placeholder="Add a note..."
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
            />
          </div>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              className="btn-primary w-full"
              disabled={!allTicked || !canReviewNow || busy}
              onClick={handleApprove}
            >
              {busy ? 'Approving…' : 'Approve evidence'}
            </button>
            <button
              type="button"
              className="btn-danger-outline w-full"
              disabled={!canReviewNow || busy}
              onClick={() => setRejectOpen(true)}
            >
              Reject and raise issue
            </button>
          </div>
          <p className="mt-3 text-xs text-muted">Approve unlocks when every item is ticked.</p>
        </div>
      </div>

      <RejectIssueDialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        task={task}
        workers={workers}
        onRejected={(res) => {
          if (res?.issue?.reference) navigate(`/issues/${encodeURIComponent(res.issue.reference)}`);
          else navigate(`/tasks/${encodeURIComponent(task.code)}`);
        }}
      />
    </div>
  );
}

export function RejectIssueDialog({ open, onClose, task, workers = [], onRejected }) {
  const { t } = useLang();
  const toastApi = useToast();

  const [reason, setReason] = useState('');
  const [category, setCategory] = useState('Incomplete work');
  const [severity, setSeverity] = useState('High');
  const [assigneeId, setAssigneeId] = useState(task?.workerId || '');
  const [hours, setHours] = useState('72');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setCategory('Incomplete work');
      setSeverity('High');
      setAssigneeId(task?.workerId || workers.find((w) => w.role === 'Worker')?.id || '');
      setHours('72');
      setErrors({});
    }
  }, [open, task?.workerId]);

  const submit = async (e) => {
    e.preventDefault();
    setErrors({});
    if (!String(reason).trim()) {
      setErrors({ reason: 'Rejection reason is required' });
      return;
    }
    setSubmitting(true);
    try {
      const hrsNum = Number(hours);
      const payload = {
        reason: reason.trim(),
        category,
        severity,
        assigneeId: assigneeId || task.workerId,
        hours: Number.isFinite(hrsNum) && hrsNum > 0 ? hrsNum : 72,
        timeLimitHours: Number.isFinite(hrsNum) && hrsNum > 0 ? hrsNum : 72,
        note: '',
      };
      const res = await taskService.rejectReview(task.code, payload);
      const issRef = res?.issue?.reference || '';
      const caCode = res?.correctiveAction?.code || '';
      toastApi.toast(`Rejected ${task.code}${issRef ? ` · ${issRef}` : ''}${caCode ? ` · ${caCode}` : ''}`, 'success');
      onClose?.();
      if (onRejected) onRejected(res);
    } catch (err) {
      const fe = err?.fieldErrors || err?.details?.fieldErrors || {};
      setErrors(Object.keys(fe).length ? fe : { form: err?.message || 'Could not reject evidence.' });
      toastApi.toast(err?.message || 'Could not reject evidence.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const assigneeOptions = useMemo(() => {
    const opts = Array.isArray(workers) ? workers.filter((w) => w.role === 'Worker') : [];
    if (task?.workerId && !opts.some((w) => w.id === task.workerId)) {
      return [{ id: task.workerId, name: task.workerName || 'Assigned worker', role: 'Worker' }, ...opts];
    }
    return opts.length ? opts : [{ id: task?.workerId || '', name: task?.workerName || 'Meena Devi', role: 'Worker' }];
  }, [workers, task]);

  return (
    <Modal open={open} onClose={submitting ? undefined : onClose} variant="sheet">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Reject and raise issue"
        className="max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:p-8 md:max-w-[640px] md:rounded-2xl"
      >
        <h3 className="text-xl font-bold text-[#16212B]">Reject and raise issue</h3>

        <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
          <div>
            <label htmlFor="reject-reason" className="label">Reason (required)</label>
            <input
              id="reject-reason"
              name="reason"
              type="text"
              className={`input ${errors.reason ? 'input-error' : ''}`}
              placeholder="20 m near the culvert is unfinished."
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (errors.reason) setErrors((prev) => ({ ...prev, reason: '' }));
              }}
            />
            {errors.reason && (
              <p className="field-error" role="alert">{errors.reason}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="reject-category" className="label">Category</label>
              <select id="reject-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {ISSUE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="reject-severity" className="label">Severity</label>
              <select id="reject-severity" className="input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="reject-assignee" className="label">Assign correction to</label>
            <select id="reject-assignee" className="input" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              {assigneeOptions.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            {errors.assigneeId && <p className="field-error">{errors.assigneeId}</p>}
          </div>

          <div>
            <label htmlFor="reject-hours" className="label">Correct within</label>
            <div className="relative">
              <input
                id="reject-hours"
                name="hours"
                type="number"
                min="1"
                max="720"
                inputMode="numeric"
                className="input pr-16"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">hours</span>
            </div>
          </div>

          {errors.form && (
            <p role="alert" className="rounded-lg bg-[#FBE7E6] px-3 py-2 text-xs font-semibold text-[#B3261E]">{errors.form}</p>
          )}

          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-outline w-full sm:w-auto" onClick={onClose} disabled={submitting}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn-danger-outline w-full sm:w-auto" disabled={submitting}>
              {submitting ? 'Creating…' : 'Reject and create issue'}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

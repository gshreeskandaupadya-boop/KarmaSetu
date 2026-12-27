import React, { useState } from 'react';
import { issueService } from '../services/issueService';
import { ISSUE_CATEGORIES, GRIEVANCE_CATEGORIES, SEVERITIES } from '../services/shared/constants';
import { useLang } from '../contexts/LangContext';
import { useToast } from '../contexts/ToastContext';
import { Modal } from './ui';
import { txt } from '../i18nPages';

export function ReportProblemModal({ open, onClose, task, onReported }) {
  const { t } = useLang();
  const toastApi = useToast();
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState(ISSUE_CATEGORIES[ISSUE_CATEGORIES.length - 1] || 'Other');
  const [severity, setSeverity] = useState('Medium');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (open) {
      setReason('');
      setFieldErrors({});
      setCategory('Other');
      setSeverity('Medium');
    }
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    if (!reason.trim() || reason.trim().length < 3) {
      setFieldErrors({ reason: 'Please describe the problem (at least 3 characters).' });
      return;
    }
    setSaving(true);
    setFieldErrors({});
    try {
      const res = await issueService.reportProblem({
        taskId: task?.code || task?.id || task,
        reason: reason.trim(),
        category,
        severity,
      });
      const ref = res?.issue?.reference || '';
      toastApi.toast(ref ? `Issue ${ref} reported to your supervisor.` : 'Problem reported.', 'success');
      setReason('');
      onClose?.();
      if (onReported) onReported(res);
    } catch (err) {
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
      toastApi.toast(err?.message || 'Could not report problem.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? undefined : onClose} variant="sheet">
      <div className="max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:p-6 md:max-w-[520px] md:rounded-2xl" role="dialog" aria-modal="true" aria-label={t('reportProblem')}>
        <h3 className="text-lg font-bold text-[#16212B]">{t('reportProblem')}</h3>
        <p className="mt-1 text-xs text-muted">{task?.code} · {task?.title}</p>
        <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
          <div>
            <label htmlFor="rp-reason" className="label">{txt('Problem details (required)')}</label>
            <textarea
              id="rp-reason"
              className={`input ${fieldErrors.reason ? 'input-error' : ''}`}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={txt('Describe what is blocking or defective on site...')}
            />
            {fieldErrors.reason && <p className="field-error">{fieldErrors.reason}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rp-category" className="label">{t('category')}</label>
              <select id="rp-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {ISSUE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="rp-severity" className="label">{t('severity')}</label>
              <select id="rp-severity" className="input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-outline" onClick={onClose} disabled={saving}>{t('cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Reporting…' : 'Report problem'}</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

export function GrievanceModal({ open, onClose, task, onSubmitted }) {
  const { t } = useLang();
  const toastApi = useToast();
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState(GRIEVANCE_CATEGORIES[0] || 'Site access');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (open) {
      setReason('');
      setFieldErrors({});
      setCategory(GRIEVANCE_CATEGORIES[0] || 'Site access');
    }
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    if (!reason.trim() || reason.trim().length < 3) {
      setFieldErrors({ reason: 'Please explain why you cannot do this work.' });
      return;
    }
    setSaving(true);
    setFieldErrors({});
    try {
      const res = await issueService.raiseGrievance({
        taskId: task?.code || task?.id,
        category,
        reason: reason.trim(),
        village: task?.village,
      });
      const ref = res?.issue?.reference || '';
      toastApi.toast(ref ? `Grievance ${ref} registered.` : 'Grievance registered.', 'success');
      onClose?.();
      if (onSubmitted) onSubmitted(res);
    } catch (err) {
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
      toastApi.toast(err?.message || 'Could not submit grievance.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? undefined : onClose} variant="sheet">
      <div className="max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:p-6 md:max-w-[520px] md:rounded-2xl" role="dialog" aria-modal="true" aria-label={txt('Grievance')}>
        <h3 className="text-lg font-bold text-[#16212B]">{txt('Raise a grievance')}</h3>
        <p className="mt-1 text-xs text-muted">{t('cannotDoThis')} · {task?.code} · {task?.title}</p>
        <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
          <div>
            <label htmlFor="grv-category" className="label">{t('category')}</label>
            <select id="grv-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {GRIEVANCE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="grv-reason" className="label">{txt('Reason (required)')}</label>
            <textarea
              id="grv-reason"
              className={`input ${fieldErrors.reason ? 'input-error' : ''}`}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={txt('Explain why the correction cannot be done...')}
            />
            {fieldErrors.reason && <p className="field-error">{fieldErrors.reason}</p>}
          </div>
          <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-outline" onClick={onClose} disabled={saving}>{t('cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Submitting…' : 'Submit grievance'}</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

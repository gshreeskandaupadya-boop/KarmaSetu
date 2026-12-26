/**
 * Supervisor review rules shared by the review page and its tests. No browser imports.
 * Mirrors server/services/taskReview.js so the UI blocks what the server would refuse.
 */

export const DEFAULT_REVIEW_CHECKLIST = [
  'Photos show the completed work',
  'Location matches the worksite',
  'Remarks match the photos',
];

export const REJECT_CATEGORIES = [
  { value: '', label: 'Not specified (validation failed)' },
  { value: 'validation_failed', label: 'Validation failed' },
  { value: 'quality', label: 'Quality' },
  { value: 'other', label: 'Other' },
];

export const REJECT_SEVERITIES = ['low', 'medium', 'high', 'critical'];
export const CORRECTION_HOURS_MIN = 1;
export const CORRECTION_HOURS_MAX = 168;
export const CORRECTION_HOURS_DEFAULT = 72;

/** Checklist items from the task's pinned workflow, or the default three when none are configured. */
export function reviewChecklistItems(workflow) {
  const items = (workflow?.reviewChecklist || []).map((item) => String(item).trim()).filter(Boolean);
  return items.length ? items : DEFAULT_REVIEW_CHECKLIST;
}

/**
 * Review state of a task for this viewer.
 * phase: 'not_waiting' | 'needs_start' | 'in_review' | 'own_evidence'
 */
export function reviewPhase({ task, evidence = [], user }) {
  if (!task || task.status !== 'evidence_submitted') return { phase: 'not_waiting' };
  const latest = evidence[evidence.length - 1];
  const submitter = latest?.submittedBy?._id || latest?.submittedBy;
  if (submitter && user && String(submitter) === String(user.id || user._id)) return { phase: 'own_evidence' };
  if (task.currentStage?.key !== 'validation') return { phase: 'needs_start' };
  return { phase: 'in_review' };
}

/** Approve payload: every checklist item must be ticked, so checks is all true. */
export function buildApprovePayload(checked, note = '') {
  const checks = Array.isArray(checked) ? checked.map((value) => value === true) : [];
  const trimmed = String(note || '').trim().slice(0, 1000);
  return trimmed ? { checks, note: trimmed } : { checks };
}

export function allChecked(checked, total) {
  return total > 0 && Array.isArray(checked) && checked.length === total && checked.every((value) => value === true);
}

/** Client-side check of the reject dialog. Returns { fieldErrors, payload }. */
export function validateRejection(form) {
  const fieldErrors = {};
  const reason = String(form.reason || '').trim();
  if (reason.replace(/\s/g, '').length < 3) fieldErrors.reason = 'Enter a reason of at least 3 characters';
  if (form.severity && !REJECT_SEVERITIES.includes(form.severity)) fieldErrors.severity = 'Choose a severity';
  const hours = form.hours === '' || form.hours === undefined ? CORRECTION_HOURS_DEFAULT : Number(form.hours);
  if (!Number.isInteger(hours) || hours < CORRECTION_HOURS_MIN || hours > CORRECTION_HOURS_MAX) {
    fieldErrors.hours = `Enter whole hours between ${CORRECTION_HOURS_MIN} and ${CORRECTION_HOURS_MAX}`;
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors, payload: null };
  const payload = { reason, severity: form.severity || 'medium', hours };
  if (form.category) payload.category = form.category;
  return { fieldErrors, payload };
}

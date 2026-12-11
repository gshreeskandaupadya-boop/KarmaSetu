export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDay(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function relativeDeadline(deadline) {
  if (!deadline) return { label: 'No deadline', tone: 'text-slate-400' };
  const diffMs = new Date(deadline).getTime() - Date.now();
  const days = Math.ceil(diffMs / 86400000);
  if (Number.isNaN(days)) return { label: 'No deadline', tone: 'text-slate-400' };
  if (diffMs < 0) return { label: `Overdue by ${Math.abs(days)}d`, tone: 'text-rose-600 font-semibold' };
  if (days <= 2) return { label: `Due in ${days}d`, tone: 'text-amber-600 font-semibold' };
  return { label: `Due in ${days}d`, tone: 'text-slate-500' };
}

export function jurisdictionLabel(jurisdiction = {}) {
  const parts = [jurisdiction.gramPanchayat, jurisdiction.block, jurisdiction.district].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Jurisdiction not set';
}

export const STATUS_LABELS = {
  assigned: 'Assigned',
  in_progress: 'In progress',
  evidence_submitted: 'Evidence submitted',
};

export const PRIORITY_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

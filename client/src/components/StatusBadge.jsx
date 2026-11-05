const STYLES = {
  // task statuses
  assigned: 'bg-sky-50 text-sky-700 border-sky-200',
  in_progress: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  evidence_submitted: 'bg-amber-50 text-amber-700 border-amber-200',
  closed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  // priorities
  low: 'bg-slate-50 text-slate-600 border-slate-200',
  medium: 'bg-sky-50 text-sky-700 border-sky-200',
  high: 'bg-orange-50 text-orange-700 border-orange-200',
  urgent: 'bg-rose-50 text-rose-700 border-rose-200',
  // issue states
  open: 'bg-amber-50 text-amber-700 border-amber-200',
  escalated: 'bg-rose-50 text-rose-700 border-rose-200',
  corrective_action: 'bg-violet-50 text-violet-700 border-violet-200',
  verification: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  critical: 'bg-rose-100 text-rose-800 border-rose-300',
};

const LABELS = {
  in_progress: 'In progress',
  evidence_submitted: 'Evidence submitted',
  corrective_action: 'Corrective action',
};

export default function StatusBadge({ value, label, className = '' }) {
  if (!value) return null;
  const key = String(value).toLowerCase();
  const style = STYLES[key] || 'bg-slate-50 text-slate-600 border-slate-200';
  const text = label || LABELS[key] || key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style} ${className}`}
    >
      {text}
    </span>
  );
}

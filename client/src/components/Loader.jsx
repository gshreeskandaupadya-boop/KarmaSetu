export default function Loader({ label = 'Loading…', inline = false }) {
  if (inline) {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-slate-500" role="status">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
        {label}
      </span>
    );
  }

  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3" role="status">
      <span className="h-9 w-9 animate-spin rounded-full border-4 border-brand-200 border-t-brand-700" />
      <p className="text-sm font-medium text-slate-500">{label}</p>
    </div>
  );
}

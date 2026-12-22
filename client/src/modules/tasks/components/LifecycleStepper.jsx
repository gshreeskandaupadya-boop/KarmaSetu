/**
 * Renders the task's configured stages with the current stage highlighted.
 * Pure presentation — the Stage I engine is not executed.
 */
export default function LifecycleStepper({ stages = [], currentStage }) {
  if (!stages.length) return null;
  const ordered = [...stages].sort((a, b) => (a.order || 0) - (b.order || 0));
  const currentIndex = Math.max(
    0,
    ordered.findIndex((stage) => stage.key === currentStage?.key)
  );

  return (
    <ol className="flex flex-wrap gap-2">
      {ordered.map((stage, index) => {
        const done = index < currentIndex;
        const active = index === currentIndex;
        return (
          <li
            key={stage.key}
            className={`flex min-w-[130px] flex-1 flex-col gap-1 rounded-lg border px-3 py-2 ${
              active
                ? 'border-brand-300 bg-brand-50'
                : done
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-slate-200 bg-white'
            }`}
          >
            <span className="flex items-center gap-2">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                  active
                    ? 'bg-brand-700 text-white'
                    : done
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {done ? '✓' : index + 1}
              </span>
              <span className="text-xs font-semibold text-slate-800">{stage.label}</span>
            </span>
            <span className="text-[11px] text-slate-500">
              {stage.permittedRoles?.join(' / ') || '—'} · SLA {stage.slaHours}h
            </span>
          </li>
        );
      })}
    </ol>
  );
}

import { LIFECYCLE_STEPS } from '../dummyData';

/**
 * assignment -> evidence -> validation -> issue -> escalation ->
 * corrective action -> verification -> closure
 * `activeStep` is a step key; every earlier step renders as complete.
 */
export default function LifecycleStepper({ activeStep = 'issue' }) {
  const activeIndex = Math.max(
    0,
    LIFECYCLE_STEPS.findIndex((step) => step.key === activeStep)
  );

  return (
    <ol className="flex flex-wrap gap-1.5" aria-label="KarmaSetu lifecycle">
      {LIFECYCLE_STEPS.map((step, index) => {
        const done = index < activeIndex;
        const active = index === activeIndex;
        return (
          <li
            key={step.key}
            aria-current={active ? 'step' : undefined}
            className={`flex flex-1 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${
              active
                ? 'border-brand-400 bg-brand-50 text-brand-800'
                : done
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-400'
            }`}
          >
            <span
              className={`flex h-4 w-4 flex-none items-center justify-center rounded-full text-[9px] font-bold ${
                active ? 'bg-brand-700 text-white' : done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
              }`}
            >
              {done ? '✓' : index + 1}
            </span>
            <span className="truncate">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

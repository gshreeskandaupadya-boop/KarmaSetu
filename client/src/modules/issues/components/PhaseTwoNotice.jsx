/** Consistent "not wired yet" banner used by every Phase II screen. */
export default function PhaseTwoNotice({ what = 'This workflow engine' }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
      <p>
        <span className="mr-2 inline-flex rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-900">
          Coming in Phase II
        </span>
        {what} is shown with sample data. Buttons on this screen are intentionally inert.
      </p>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Static preview</span>
    </div>
  );
}

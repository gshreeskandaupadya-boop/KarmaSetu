export default function TaskPagination({ pagination, onPage, loading = false }) {
  const page = pagination?.page || 1;
  const pages = pagination?.pages || 1;
  const total = pagination?.total || 0;
  return <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500"><span>Page {page} of {pages} · {total} record(s)</span><div className="flex gap-2"><button className="btn-secondary px-3 py-1.5" disabled={loading || page <= 1} onClick={() => onPage(page - 1)}>Previous</button><button className="btn-secondary px-3 py-1.5" disabled={loading || page >= pages} onClick={() => onPage(page + 1)}>Next</button></div></div>;
}

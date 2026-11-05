import { useEffect, useState } from 'react';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';
// Local formatter keeps this module independent of other members' folders.
function formatDate(value) {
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

function shortHash(value = '') {
  if (!value) return '—';
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
}

export default function AuditChain() {
  const { error: toastError } = useToast();
  const [entries, setEntries] = useState([]);
  const [chain, setChain] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [verifyNote, setVerifyNote] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [auditRes, chainRes] = await Promise.all([api.get('/audit'), api.get('/audit/chain')]);
        if (cancelled) return;
        setEntries(auditRes.data.data || []);
        setChain(chainRes.data.data || null);
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          toastError(err.message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toastError]);

  const visible = entries.filter((entry) => {
    if (!filter.trim()) return true;
    const needle = filter.trim().toLowerCase();
    return [entry.action, entry.entityType, entry.actorName].some((field) =>
      String(field || '').toLowerCase().includes(needle)
    );
  });

  if (loading) return <Loader label="Loading audit trail…" />;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Accountability</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Audit trail</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Append-only log where each entry stores the previous hash, so tampering with any block breaks
            every later link.
          </p>
        </div>
        <span className="badge-phase2">Coming in Phase II</span>
      </header>

      {error ? (
        <div className="card mt-5 border-rose-200 p-6 text-sm text-rose-700">{error}</div>
      ) : (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="card px-4 py-3">
              <p className="text-2xl font-bold text-slate-900">{entries.length}</p>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Entries</p>
            </div>
            <div className="card px-4 py-3">
              <p className="text-2xl font-bold text-slate-900">{chain?.blocks?.length ?? 0}</p>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Blocks in chain</p>
            </div>
            <div className="card px-4 py-3">
              <p className={`text-2xl font-bold ${chain?.structurallyLinked ? 'text-emerald-700' : 'text-amber-700'}`}>
                {chain?.structurallyLinked ? 'Linked' : 'Check'}
              </p>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Preview link check</p>
            </div>
          </div>

          <section className="card mt-5">
            <div className="card-header">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Chain blocks</h2>
                <p className="text-xs text-slate-400">
                  hash = SHA256(prevHash + payload + timestamp)
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setVerifyNote('Chain verification is a Phase II feature — no verification was performed.')
                }
              >
                Verify chain
              </button>
            </div>
            <div className="card-body">
              <div className="flex gap-3 overflow-x-auto pb-2">
                {chain?.blocks?.length ? (
                  chain.blocks.map((block, index) => (
                    <div key={block.id} className="flex items-center gap-3">
                      <div className="w-56 flex-none rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="truncate text-xs font-semibold text-slate-800">{block.action}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {block.entityType}#{String(block.entityId).slice(-6)}
                        </p>
                        <p className="mt-1 font-mono text-[10px] text-brand-700">{shortHash(block.hash)}</p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                          prev {shortHash(block.prevHash)}
                        </p>
                        <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          block {index + 1}
                        </p>
                      </div>
                      {index < chain.blocks.length - 1 && (
                        <span className="text-slate-300" aria-hidden="true">
                          →
                        </span>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">No audit entries have been written yet.</p>
                )}
              </div>
              {verifyNote && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {verifyNote}
                </p>
              )}
            </div>
          </section>

          <section className="card mt-5">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Audit entries</h2>
              <input
                className="input max-w-xs"
                placeholder="Filter by action, entity or actor"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Prev hash</th>
                    <th>Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length ? (
                    visible.map((entry) => (
                      <tr key={entry._id}>
                        <td className="whitespace-nowrap text-xs">{formatDate(entry.timestamp)}</td>
                        <td className="text-xs">{entry.actorName}</td>
                        <td className="text-xs font-semibold text-slate-800">{entry.action}</td>
                        <td className="text-xs">
                          {entry.entityType}
                          <span className="ml-1 font-mono text-[10px] text-slate-400">
                            {String(entry.entityId).slice(-6)}
                          </span>
                        </td>
                        <td className="font-mono text-[10px] text-slate-500">{shortHash(entry.prevHash)}</td>
                        <td className="font-mono text-[10px] text-brand-700">{shortHash(entry.hash)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                        No entries match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

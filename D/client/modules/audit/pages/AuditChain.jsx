import { useCallback, useEffect, useState } from 'react';
import api from '../../../../../A/client/api/axios';
import Loader from '../../../../../A/client/components/Loader';
import { useToast } from '../../../../../A/client/components/Toast';

function formatDate(value) { return value ? new Date(value).toLocaleString('en-IN') : '—'; }
function shortHash(value = '') { return value ? `${value.slice(0, 12)}…${value.slice(-8)}` : 'GENESIS'; }

export default function AuditChain() {
  const { error: toastError } = useToast();
  const [entries, setEntries] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [verification, setVerification] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const [{ data: audit }, { data: chain }] = await Promise.all([
        api.get('/audit', { params: { page, limit: 50 } }),
        api.get('/audit/chain'),
      ]);
      setEntries(audit.data.entries || []);
      setPagination(audit.data.pagination || { page, pages: 1, total: 0 });
      setVerification(chain.data);
    } catch (err) { toastError(err.message); }
    finally { setLoading(false); }
  }, [toastError]);

  useEffect(() => { load(1); }, [load]);

  const verify = async () => {
    setBusy(true);
    try {
      const { data } = await api.get('/audit/chain');
      setVerification(data.data);
      if (!data.data.valid) toastError(`Audit integrity failure at sequence ${data.data.firstInvalidSequence}: ${data.data.reason}`);
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  const visible = entries.filter((entry) => [entry.action, entry.entityType, entry.actorName, entry.entityId].some((value) => String(value || '').toLowerCase().includes(filter.trim().toLowerCase())));
  if (loading && !entries.length) return <Loader label="Loading audit records…" />;

  return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Accountability</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Audit trail</h1><p className="mt-1 max-w-3xl text-sm text-slate-600">Append-only SHA-256 linked event log. A valid chain detects stored-record modification when the head hash is independently retained; it does not prevent a privileged database operator from rewriting the entire chain.</p></div><button className="btn-primary" disabled={busy} onClick={verify}>{busy ? 'Verifying…' : 'Verify complete chain'}</button></header>
    <div className="mt-5 grid gap-3 sm:grid-cols-3"><div className="card p-4"><p className="text-2xl font-bold">{pagination.total}</p><p className="text-xs uppercase text-slate-500">Audit records</p></div><div className="card p-4"><p className="text-2xl font-bold">{verification?.checked ?? '—'}</p><p className="text-xs uppercase text-slate-500">Records verified</p></div><div className="card p-4"><p className={`text-2xl font-bold ${verification?.valid ? 'text-emerald-700' : verification ? 'text-rose-700' : 'text-slate-400'}`}>{verification ? (verification.valid ? 'Valid' : 'Integrity error') : 'Not checked'}</p><p className="text-xs uppercase text-slate-500">Chain verification</p></div></div>
    {verification && <div className={`mt-4 rounded-lg border px-4 py-3 text-sm ${verification.valid ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>{verification.valid ? `Verified sequences ${verification.firstSequence || '—'}–${verification.lastSequence || '—'}. Head hash: ${shortHash(verification.headHash)}` : `Integrity failure at ${verification.firstInvalidSequence}: ${verification.reason}`}</div>}
    <section className="card mt-5"><div className="card-header flex-wrap"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Audit entries</h2><input className="input max-w-xs" aria-label="Filter audit entries" placeholder="Filter action, entity or actor" value={filter} onChange={(event) => setFilter(event.target.value)} /></div><div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Sequence / timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Previous hash</th><th>Current hash</th></tr></thead><tbody>{visible.length ? visible.map((entry) => <tr key={entry._id}><td className="text-xs"><span className="font-mono">#{entry.sequence}</span><br />{formatDate(entry.timestamp)}</td><td className="text-xs">{entry.actorName || entry.actor?.name || 'System'}</td><td className="text-xs font-semibold">{entry.action}</td><td className="text-xs">{entry.entityType} <span className="font-mono text-slate-400">{String(entry.entityId).slice(-8)}</span></td><td className="font-mono text-[10px]">{shortHash(entry.prevHash)}</td><td className="font-mono text-[10px]">{shortHash(entry.hash)}</td></tr>) : <tr><td colSpan="6" className="py-8 text-center text-sm text-slate-500">No audit records match.</td></tr>}</tbody></table></div><div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs"><span>Page {pagination.page || 1} of {pagination.pages || 1} · {pagination.total || 0} entries</span><div className="flex gap-2"><button className="btn-secondary" disabled={loading || (pagination.page || 1) <= 1} onClick={() => load((pagination.page || 1) - 1)}>Previous</button><button className="btn-secondary" disabled={loading || (pagination.page || 1) >= (pagination.pages || 1)} onClick={() => load((pagination.page || 1) + 1)}>Next</button></div></div></section>
  </div>;
}

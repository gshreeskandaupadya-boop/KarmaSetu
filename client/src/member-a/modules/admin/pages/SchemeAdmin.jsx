import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';

export default function SchemeAdmin() {
  const [schemes, setSchemes] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const { success, error: toastError } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/schemes/admin');
      const rows = data.data || [];
      setSchemes(rows);
      setDrafts(Object.fromEntries(rows.map((scheme) => [scheme._id, { name: scheme.name, description: scheme.description || '' }])));
    } catch (err) { toastError(err.message); }
    finally { setLoading(false); }
  }, [toastError]);

  useEffect(() => { load(); }, [load]);

  const save = async (scheme) => {
    setBusy(scheme._id);
    try {
      const { data } = await api.patch(`/schemes/${scheme._id}`, drafts[scheme._id]);
      setSchemes((items) => items.map((item) => item._id === scheme._id ? data.data : item));
      success(`${scheme.code} catalogue details updated`);
    } catch (err) { toastError(err.message); }
    finally { setBusy(''); }
  };

  const toggleActive = async (scheme) => {
    const next = !scheme.isActive;
    if (next === false && !window.confirm(`Deactivate ${scheme.code}? It must have no active workflow, open tasks, or unresolved issues.`)) return;
    setBusy(scheme._id);
    try {
      const { data } = await api.patch(`/schemes/${scheme._id}`, { isActive: next });
      setSchemes((items) => items.map((item) => item._id === scheme._id ? data.data : item));
      success(`${scheme.code} ${next ? 'activated' : 'deactivated'}`);
    } catch (err) { toastError(err.message); }
    finally { setBusy(''); }
  };

  if (loading) return <Loader label="Loading scheme catalogue…" />;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Administration</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Scheme catalogue</h1><p className="mt-2 max-w-3xl text-sm text-slate-600">Manage the supported scheme names and availability. Scheme identifiers are fixed to the approved initial catalogue; workflow stages, evidence, SLA and escalation settings are managed in Workflow Configuration.</p></div>
        <button type="button" className="btn-secondary" onClick={load} disabled={Boolean(busy)}>Refresh</button>
      </header>
      <div className="space-y-4">
        {schemes.map((scheme) => <article className="card" key={scheme._id}>
          <div className="card-header flex-wrap">
            <div><div className="flex items-center gap-2"><h2 className="font-semibold text-slate-900">{scheme.code}</h2><span className={`rounded-full px-2 py-1 text-xs font-bold ${scheme.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{scheme.isActive ? 'Active' : 'Inactive'}</span></div><p className="mt-1 text-xs text-slate-500">Catalogue record · updated {scheme.updatedAt ? new Date(scheme.updatedAt).toLocaleString() : '—'}</p></div>
            <button type="button" className={scheme.isActive ? 'btn-secondary' : 'btn-primary'} disabled={Boolean(busy)} onClick={() => toggleActive(scheme)}>{busy === scheme._id ? 'Saving…' : scheme.isActive ? 'Deactivate scheme' : 'Activate scheme'}</button>
          </div>
          <form className="card-body grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); save(scheme); }}>
            <label className="text-xs font-semibold text-slate-600">Display name<input className="input mt-1" maxLength={160} required value={drafts[scheme._id]?.name || ''} onChange={(event) => setDrafts((current) => ({ ...current, [scheme._id]: { ...current[scheme._id], name: event.target.value } }))} /></label>
            <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Description<textarea className="input mt-1" rows={2} maxLength={1000} value={drafts[scheme._id]?.description || ''} onChange={(event) => setDrafts((current) => ({ ...current, [scheme._id]: { ...current[scheme._id], description: event.target.value } }))} /></label>
            <div><button type="submit" className="btn-primary" disabled={Boolean(busy)}>{busy === scheme._id ? 'Saving…' : 'Save catalogue details'}</button></div>
          </form>
        </article>)}
        {!schemes.length && <div className="card p-6 text-sm text-slate-500">No scheme catalogue entries are configured.</div>}
      </div>
    </div>
  );
}

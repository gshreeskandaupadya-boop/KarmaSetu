import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';

function editableDefinition(workflow) {
  return JSON.stringify({
    name: workflow.name,
    description: workflow.description,
    stages: workflow.stages,
    transitions: workflow.transitions || [],
    issueTransitions: workflow.issueTransitions || [],
    evidenceRequirements: workflow.evidenceRequirements,
    escalationRules: workflow.escalationRules || [],
    changeSummary: '',
  }, null, 2);
}

export default function WorkflowAdmin() {
  const [workflows, setWorkflows] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const { success, error: toastError } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/workflows', { params: { history: 'true' } });
      const list = data.data || [];
      setWorkflows(list);
      setDrafts(Object.fromEntries(list.map((workflow) => [workflow._id, editableDefinition(workflow)])));
    } catch (err) { toastError(err.message); }
    finally { setLoading(false); }
  }, [toastError]);

  useEffect(() => { load(); }, [load]);

  const publishVersion = async (workflow) => {
    const key = workflow._id;
    setBusy(key);
    try {
      let definition;
      try { definition = JSON.parse(drafts[key]); }
      catch { toastError('Workflow editor must contain valid JSON'); return; }
      await api.post(`/workflows/${key}/versions`, { ...definition, activate: true });
      success('New workflow version published. Existing tasks retain their pinned version.');
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(''); }
  };

  const activate = async (workflow) => {
    setBusy(workflow._id);
    try {
      await api.patch(`/workflows/${workflow._id}/activate`);
      success(`Workflow version ${workflow.version} activated`);
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(''); }
  };

  const deactivate = async (workflow) => {
    if (!window.confirm(`Deactivate ${workflow.scheme?.code} workflow version ${workflow.version}? Existing tasks remain pinned to it.`)) return;
    setBusy(workflow._id);
    try {
      await api.patch(`/workflows/${workflow._id}/deactivate`);
      success('Workflow deactivated');
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(''); }
  };

  if (loading) return <Loader label="Loading workflow versions…" />;
  const latestActive = new Set(workflows.filter((item) => item.isActive).map((item) => String(item.scheme?._id || item.scheme)));
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="mb-6"><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Administration</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Workflow version management</h1><p className="mt-2 max-w-3xl text-sm text-slate-600">Publish a new immutable version by editing the configuration JSON. The server validates stages and transitions. In-flight tasks keep the workflow version they were created with. No official scheme policies are inferred by this editor.</p></header>
      {!workflows.length && <div className="card p-6 text-sm text-slate-600">No workflows found. Create one through the authenticated workflow API after adding a scheme.</div>}
      <div className="space-y-5">{workflows.map((workflow) => {
        const schemeId = String(workflow.scheme?._id || workflow.scheme);
        const canPublish = workflow.isActive;
        const active = latestActive.has(schemeId);
        return <section className="card" key={workflow._id}>
          <div className="card-header flex-wrap"><div><div className="flex items-center gap-2"><h2 className="font-semibold text-slate-900">{workflow.scheme?.code} · {workflow.name}</h2><span className={`rounded-full px-2 py-1 text-xs font-bold ${workflow.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{workflow.isActive ? 'Active' : 'Historical'}</span></div><p className="mt-1 text-xs text-slate-500">Version {workflow.version} · {workflow.stages?.length || 0} stages · created {new Date(workflow.createdAt).toLocaleString()}</p></div>
            {!workflow.isActive && !active && <button className="btn-secondary" disabled={Boolean(busy)} onClick={() => activate(workflow)}>Activate this version</button>}
            {workflow.isActive && <button className="btn-secondary" disabled={Boolean(busy)} onClick={() => deactivate(workflow)}>Deactivate</button>}
          </div>
          <div className="card-body"><label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Version definition (JSON)</label><textarea className="input min-h-[380px] font-mono text-xs" spellCheck="false" aria-label={`Workflow version ${workflow.version} JSON`} value={drafts[workflow._id] || ''} onChange={(event) => setDrafts((current) => ({ ...current, [workflow._id]: event.target.value }))} disabled={!canPublish || Boolean(busy)} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-slate-500">Only the active version can be used as a template. {active ? 'Publishing creates the next version and activates it.' : 'No active version for this scheme; publish a new version from a current active template after configuring it.'}</p>{canPublish && <button className="btn-primary" disabled={Boolean(busy)} onClick={() => publishVersion(workflow)}>{busy === workflow._id ? 'Publishing…' : `Publish new version from v${workflow.version}`}</button>}</div>
          </div>
        </section>;
      })}</div>
    </div>
  );
}

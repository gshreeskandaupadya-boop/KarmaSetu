import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';

/**
 * Workflow builder (spec screen 5), on the module 7 builder API:
 * GET /workflows/builder, POST /workflows/drafts, PUT /workflows/draft,
 * POST /workflows/validate, POST /workflows/publish.
 * The contract's builder stores a label, a time limit, scheme-wide evidence
 * rules and a review checklist per stage set. Per-stage roles, approve/reject
 * paths and escalation targets are not part of that contract, so they are not
 * editable here (see PROGRESS.md).
 */

const STAGE_HELP = {
  assigned: 'Worker has been given the task',
  in_progress: 'Work is under way on site',
  submitted: 'Evidence has been submitted',
  review: 'Supervisor reviews the evidence',
  correction: 'Worker corrects after a rejection',
  verification: 'Officer verifies the correction',
  closed: 'Task is closed and recorded',
};
const FORMATS = ['jpg', 'jpeg', 'png'];

function toForm(payload) {
  return {
    name: payload.workflow?.name || '',
    stages: (payload.stages || []).map((stage) => ({ key: stage.key, label: stage.label, slaHours: stage.slaHours })),
    evidenceRules: { ...payload.evidenceRules, allowedFormats: payload.evidenceRules?.allowedFormats || [] },
    checklistText: (payload.reviewChecklist || []).join('\n'),
  };
}

function toBody(form, schemeId) {
  return {
    schemeId,
    name: form.name,
    stages: form.stages.map((stage) => ({ key: stage.key, label: stage.label, slaHours: stage.slaHours === '' ? '' : Number(stage.slaHours) })),
    evidenceRules: {
      ...form.evidenceRules,
      minPhotos: Number(form.evidenceRules.minPhotos),
      maxSizeMb: Number(form.evidenceRules.maxSizeMb),
    },
    reviewChecklist: form.checklistText.split('\n'),
  };
}

export default function WorkflowAdmin() {
  const { success, error: toastError } = useToast();
  const [schemes, setSchemes] = useState({ loading: true, error: '', items: [] });
  const [schemeId, setSchemeId] = useState('');
  const [meta, setMeta] = useState({ loading: false, error: '', payload: null });
  const [form, setForm] = useState(null);
  const [selectedKey, setSelectedKey] = useState('assigned');
  const [validation, setValidation] = useState(null);
  const [validatedKey, setValidatedKey] = useState('');
  const [busy, setBusy] = useState('');

  const loadSchemes = useCallback(() => {
    setSchemes((prev) => ({ ...prev, loading: true, error: '' }));
    api.get('/schemes/admin')
      .then(({ data }) => {
        const items = data.data || [];
        setSchemes({ loading: false, error: '', items });
        setSchemeId((current) => current || (items[0] ? String(items[0]._id) : ''));
      })
      .catch((error) => setSchemes({ loading: false, error: error.message, items: [] }));
  }, []);

  const loadBuilder = useCallback((id) => {
    if (!id) return;
    setMeta({ loading: true, error: '', payload: null });
    setValidation(null);
    setValidatedKey('');
    api.get('/workflows/builder', { params: { schemeId: id } })
      .then(({ data }) => {
        setMeta({ loading: false, error: '', payload: data.data });
        setForm(toForm(data.data));
        setSelectedKey(data.data.stages?.[0]?.key || 'assigned');
      })
      .catch((error) => setMeta({ loading: false, error: error.message, payload: null }));
  }, []);

  useEffect(() => { loadSchemes(); }, [loadSchemes]);
  useEffect(() => { loadBuilder(schemeId); }, [schemeId, loadBuilder]);

  const formKey = useMemo(() => JSON.stringify(form), [form]);
  const isValidated = Boolean(validation?.valid) && validatedKey === formKey;

  const updateForm = (update) => {
    setForm((current) => ({ ...current, ...update(current) }));
    setValidation(null);
    setValidatedKey('');
  };
  const updateStage = (key, patch) => updateForm((current) => ({
    stages: current.stages.map((stage) => (stage.key === key ? { ...stage, ...patch } : stage)),
  }));

  const runValidate = async () => {
    setBusy('validate');
    try {
      const { data } = await api.post('/workflows/validate', toBody(form, schemeId));
      setValidation(data.data);
      setValidatedKey(formKey);
      if (data.data.valid) success('Workflow is valid and can be published');
      else toastError('Fix the highlighted problems before publishing');
    } catch (error) { toastError(error.message); }
    finally { setBusy(''); }
  };

  const saveDraft = async () => {
    setBusy('draft');
    try {
      if (meta.payload?.draft) await api.put('/workflows/draft', toBody(form, schemeId));
      else await api.post('/workflows/drafts', toBody(form, schemeId));
      success('Draft saved. The live version is unchanged.');
      loadBuilder(schemeId);
    } catch (error) { toastError(error.message); }
    finally { setBusy(''); }
  };

  const publish = async () => {
    setBusy('publish');
    try {
      const { data } = await api.post('/workflows/publish', toBody(form, schemeId));
      success(data.data?.version ? `Version ${data.data.version} published. Running tasks keep their old version.` : 'New version published. Running tasks keep their old version.');
      loadBuilder(schemeId);
    } catch (error) { toastError(error.message); }
    finally { setBusy(''); }
  };

  if (schemes.loading) return <Loader label="Loading schemes…" />;
  if (schemes.error) return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><div role="alert" className="card p-6 text-sm text-rose-800"><p>Schemes could not be loaded: {schemes.error}</p><button className="btn-primary mt-4" onClick={loadSchemes}>Retry</button></div></div>
  );
  if (!schemes.items.length) return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><div className="card p-8 text-center text-sm text-slate-600">No schemes yet. Add a scheme in the <a className="font-semibold text-brand-700" href="/admin/schemes">scheme catalogue</a> before building a workflow.</div></div>
  );

  const selectedStage = form?.stages.find((stage) => stage.key === selectedKey);
  // The server returns fieldErrors as a list of { field, message } (or a map); render text only.
  const fieldErrorText = (fe) => {
    if (!fe) return [];
    if (Array.isArray(fe)) return fe.map((item) => `${item.field}: ${item.message}`);
    return Object.entries(fe).map(([field, message]) => `${field}: ${message}`);
  };
  const invalidFields = fieldErrorText(validation?.fieldErrors);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Administration</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Workflow builder</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">Validate before you publish. Publishing creates a new version; tasks already running keep the version they started with.</p>
        </div>
        <label className="text-xs font-semibold text-slate-600">Scheme
          <select className="input mt-1 min-w-48" value={schemeId} onChange={(event) => { setSchemeId(event.target.value); }}>
            {schemes.items.map((scheme) => <option key={scheme._id} value={String(scheme._id)}>{scheme.code} · {scheme.name}</option>)}
          </select>
        </label>
      </header>

      {meta.loading && <Loader label="Loading workflow builder…" />}
      {meta.error && !meta.loading && (
        <div role="alert" className="card p-6 text-sm text-rose-800"><p>The workflow could not be loaded: {meta.error}</p><button className="btn-primary mt-4" onClick={() => loadBuilder(schemeId)}>Retry</button></div>
      )}

      {form && meta.payload && !meta.loading && (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <section className="card overflow-hidden" aria-label="Stages">
            <div className="card-header"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Stages</h2></div>
            <ol className="divide-y divide-slate-100">
              {form.stages.map((stage, index) => (
                <li key={stage.key}>
                  <button type="button" aria-current={stage.key === selectedKey ? 'step' : undefined} onClick={() => setSelectedKey(stage.key)} className={`flex w-full min-h-12 items-start gap-3 px-4 py-3 text-left ${stage.key === selectedKey ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
                    <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">{index + 1}</span>
                    <span><span className="block text-sm font-semibold text-slate-900">{stage.label}</span><span className="block text-xs text-slate-500">{stage.slaHours} h time limit</span></span>
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <div className="space-y-6">
            <section className="card">
              <div className="card-header"><div><h2 className="font-semibold text-slate-900">{selectedStage?.label}</h2><p className="mt-1 text-xs text-slate-500">{STAGE_HELP[selectedKey]}</p></div></div>
              <div className="card-body grid gap-4 md:grid-cols-2">
                <label className="text-xs font-semibold">Stage name
                  <input className="input mt-1" maxLength={60} value={selectedStage?.label || ''} onChange={(event) => updateStage(selectedKey, { label: event.target.value })} />
                </label>
                <label className="text-xs font-semibold">Time limit (hours)
                  <input className="input mt-1" type="number" min={0} max={2000} value={selectedStage?.slaHours ?? ''} onChange={(event) => updateStage(selectedKey, { slaHours: event.target.value === '' ? '' : Number(event.target.value) })} />
                </label>
              </div>
            </section>

            <section className="card">
              <div className="card-header"><h2 className="font-semibold text-slate-900">Evidence rules (all stages)</h2></div>
              <div className="card-body grid gap-4 md:grid-cols-2">
                <label className="text-xs font-semibold">Minimum photos
                  <input className="input mt-1" type="number" min={0} max={10} value={form.evidenceRules.minPhotos ?? ''} onChange={(event) => updateForm((current) => ({ evidenceRules: { ...current.evidenceRules, minPhotos: event.target.value === '' ? '' : Number(event.target.value) } }))} />
                </label>
                <label className="text-xs font-semibold">Largest photo (MB, 1 to 5)
                  <input className="input mt-1" type="number" min={1} max={5} value={form.evidenceRules.maxSizeMb ?? ''} onChange={(event) => updateForm((current) => ({ evidenceRules: { ...current.evidenceRules, maxSizeMb: event.target.value === '' ? '' : Number(event.target.value) } }))} />
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={Boolean(form.evidenceRules.requireLocation)} onChange={(event) => updateForm((current) => ({ evidenceRules: { ...current.evidenceRules, requireLocation: event.target.checked } }))} />Location required</label>
                <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={Boolean(form.evidenceRules.requireRemark)} onChange={(event) => updateForm((current) => ({ evidenceRules: { ...current.evidenceRules, requireRemark: event.target.checked } }))} />Remark required</label>
                <fieldset className="md:col-span-2"><legend className="mb-2 text-xs font-semibold">Allowed formats</legend>
                  <div className="flex flex-wrap gap-4">{FORMATS.map((format) => (
                    <label key={format} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.evidenceRules.allowedFormats.includes(format)} onChange={(event) => updateForm((current) => ({ evidenceRules: { ...current.evidenceRules, allowedFormats: event.target.checked ? [...current.evidenceRules.allowedFormats, format] : current.evidenceRules.allowedFormats.filter((item) => item !== format) } }))} />{format.toUpperCase()}</label>
                  ))}</div>
                </fieldset>
              </div>
            </section>

            <section className="card">
              <div className="card-header"><h2 className="font-semibold text-slate-900">Review checklist</h2></div>
              <div className="card-body">
                <label className="text-xs font-semibold">One item per line (the supervisor must tick all of them to approve)
                  <textarea className="input mt-1 min-h-32" value={form.checklistText} onChange={(event) => updateForm(() => ({ checklistText: event.target.value }))} />
                </label>
              </div>
            </section>

            {validation && (
              <section role="status" className={`card p-4 text-sm ${validation.valid ? 'border-emerald-200 text-emerald-900' : 'border-rose-200 text-rose-900'}`}>
                <p className="font-semibold">{validation.valid ? 'Valid. You can publish this version.' : 'This workflow cannot be published yet.'}</p>
                {!validation.valid && (
                  <ul className="mt-2 list-disc pl-5">
                    {(validation.errors || []).map((message) => <li key={String(message)}>{String(message)}</li>)}
                    {invalidFields.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                )}
              </section>
            )}
            {!isValidated && validation?.valid && <p className="text-xs text-amber-800">You changed the workflow after validating. Validate again before publishing.</p>}

            <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="text-xs text-slate-500">Live: {meta.payload.liveVersion ? `version ${meta.payload.liveVersion}` : 'none yet'} · next publish: version {meta.payload.nextVersion}</p>
              <div className="flex flex-wrap gap-2">
                <button className="btn-secondary" disabled={Boolean(busy)} onClick={saveDraft}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
                <button className="btn-secondary" disabled={Boolean(busy)} onClick={runValidate}>{busy === 'validate' ? 'Validating…' : 'Validate'}</button>
                <button className="btn-primary" disabled={Boolean(busy) || !isValidated} onClick={publish}>{busy === 'publish' ? 'Publishing…' : 'Publish new version'}</button>
                {!isValidated && <p className="basis-full text-right text-xs text-slate-500">Validate the workflow before publishing.</p>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

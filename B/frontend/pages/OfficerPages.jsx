import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Plus, CheckCircle2, XCircle, ChevronRight, ClipboardList, MapPin } from 'lucide-react';
import { taskService } from '../services/taskService';
import { userService } from '../../../A/frontend/services/userService';
import { workflowService } from '../../../A/frontend/services/workflowService';
import { useAuth } from '../../../A/frontend/contexts/AuthContext';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import { useToast } from '../../../A/frontend/contexts/ToastContext';
import {
  StatusChip,
  SlaChip,
  StageStepper,
  EvidenceGallery,
  Skeleton,
  EmptyState,
  ErrorState,
  Modal,
  ForbiddenView,
} from '../../../A/frontend/components/ui';
import { PublicQrCard } from '../../../A/frontend/components/PublicQrCard';
import { PRIORITIES, VILLAGES, LANDING_BY_ROLE } from '../../../A/frontend/services/shared/constants';
import { formatDateShort, formatDayMonth } from '../../../A/frontend/services/shared/format';

function officerStageTone(t) {
  if (t.isEscalated) return 'danger';
  return undefined;
}

function officerChipLabel(t) {
  if (t.isEscalated && t.stage !== 'closed') return 'Escalated';
  if (t.stage === 'submitted' || t.stage === 'review') return 'Review';
  if (t.stage === 'correction') return 'Correction';
  return t.stageLabel || t.statusLabel || t.stage;
}

function officerChipTone(t) {
  if (t.isEscalated && t.stage !== 'closed') return 'danger';
  if (t.stage === 'submitted' || t.stage === 'review') return 'warning';
  if (t.stage === 'correction') return 'danger';
  if (t.stage === 'closed') return 'success';
  return undefined;
}

export function CloseTaskDialog({ open, onClose, taskRef, onClosed }) {
  const { t } = useLang();
  const toastApi = useToast();
  const navigate = useNavigate();
  const [checklist, setChecklist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [remark, setRemark] = useState('Work completed and verified.');
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState('');

  const loadChecklist = useCallback(async () => {
    if (!taskRef) return;
    setLoading(true);
    try {
      const res = await taskService.getCloseChecklist(taskRef);
      setChecklist(res);
    } catch (err) {
      setChecklist(null);
      toastApi.toast(err?.message || 'Could not load close conditions.', 'error');
    } finally {
      setLoading(false);
    }
  }, [taskRef, toastApi]);

  useEffect(() => {
    if (open) {
      setError('');
      setRemark('Work completed and verified.');
      loadChecklist();
    }
  }, [open, loadChecklist]);

  const submitClose = async () => {
    if (!checklist?.canClose || closing) return;
    setClosing(true);
    setError('');
    try {
      const res = await taskService.closeTask(taskRef, { closingRemark: remark, remark });
      toastApi.toast(`Task ${res?.code || taskRef} closed.`, 'success');
      onClose?.();
      if (onClosed) onClosed(res);
      else navigate(`/tasks/${encodeURIComponent(res?.code || taskRef)}/closure`);
    } catch (err) {
      setError(err?.message || 'Could not close this task.');
      loadChecklist();
    } finally {
      setClosing(false);
    }
  };

  return (
    <Modal open={open} onClose={closing ? undefined : onClose} variant="sheet">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('closeThisTask')}
        className="max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:p-7 md:max-w-[560px] md:rounded-2xl"
      >
        <h3 className="text-xl font-bold text-[#16212B]">{t('closeThisTask')}</h3>

        <div className="mt-4 space-y-3">
          {loading ? (
            <Skeleton lines={2} />
          ) : checklist?.conditions?.length ? (
            checklist.conditions.map((c, i) => (
              <div key={c.key || i} className="flex items-start gap-2.5 text-sm">
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                    c.met ? 'bg-[#E8F5EE] text-[#1F7A4D]' : 'bg-[#FBE7E6] text-[#B3261E]'
                  }`}
                >
                  {c.met ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                </span>
                <span className={c.met ? 'font-medium text-[#16212B]' : 'font-medium text-[#B3261E]'}>
                  {c.met ? c.label : c.reason}
                </span>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted">Loading close conditions…</p>
          )}
        </div>

        <div className="mt-5">
          <label htmlFor="closing-remark-input" className="label">{t('closingRemark')}</label>
          <input
            id="closing-remark-input"
            type="text"
            className="input"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
          />
        </div>

        <p className="mt-2 text-xs text-muted">A closed task is read-only. Your name and time are recorded.</p>

        {error && <p className="mt-3 rounded-lg bg-[#FBE7E6] px-3 py-2 text-xs font-semibold text-[#B3261E]">{error}</p>}

        <div className="mt-6 space-y-2.5 sm:flex sm:flex-row sm:justify-end sm:gap-3 sm:space-y-0">
          <button type="button" className="btn-outline w-full sm:w-auto" onClick={onClose} disabled={closing}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            disabled={!checklist?.canClose || closing || loading}
            onClick={submitClose}
          >
            {closing ? 'Closing…' : t('closeTask')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function OfficerDashboardPage() {
  const { user } = useAuth();
  const { t } = useLang();
  const { dataTick, selectedSchemeId, schemes } = useAppData();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const filterParam = searchParams.get('filter') || '';

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await taskService.listTasks({});
      setTasks(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'Could not load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('goodMorning') : hour < 17 ? t('goodAfternoon') : t('goodEvening');
  const firstName = (user?.name || 'Priya').split(' ')[0];

  const isReview = (tk) => tk.stage === 'submitted' || tk.stage === 'review';
  const isOpen = (tk) => tk.stage !== 'closed' && tk.stage !== 'draft';
  const isOverdue = (tk) => Boolean(tk.isOverdue || tk.sla?.overdue);
  const now = new Date();
  const isClosedThisMonth = (tk) => {
    if (tk.stage !== 'closed' || !tk.closedAt) return false;
    const d = new Date(tk.closedAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  };

  const counts = {
    open: tasks.filter(isOpen).length,
    review: tasks.filter(isReview).length,
    overdue: tasks.filter(isOverdue).length,
    closedMonth: tasks.filter(isClosedThisMonth).length,
  };

  const activeFilter = filterParam || 'all';
  const filteredRows = useMemo(() => {
    return tasks.filter((tk) => {
      if (activeFilter === 'open') return isOpen(tk);
      if (activeFilter === 'review') return isReview(tk);
      if (activeFilter === 'overdue') return isOverdue(tk);
      if (activeFilter === 'closed_month') return isClosedThisMonth(tk);
      return isOpen(tk) || isReview(tk);
    });
  }, [tasks, activeFilter]);

  const cards = [
    { key: 'open', label: t('openTasks'), value: counts.open, color: 'text-[#16212B]' },
    { key: 'review', label: t('waitingReview'), value: counts.review, color: 'text-[#9A5B00]' },
    { key: 'overdue', label: t('overdue'), value: counts.overdue, color: 'text-[#B3261E]' },
    { key: 'closed_month', label: t('closedThisMonth'), value: counts.closedMonth, color: 'text-[#1F7A4D]' },
  ];

  const selectFilter = (key) => {
    setSearchParams(activeFilter === key ? {} : { filter: key });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold text-[#16212B]">{greeting}, {firstName}</h1>
          <p className="mt-0.5 text-sm text-muted">{t('greetingSubtitle')}</p>
        </div>
        <Link to="/tasks/new" className="btn-primary w-full md:w-auto">
          <Plus size={18} /> {t('createTask')}
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        {cards.map((c) => {
          const active = activeFilter === c.key;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => selectFilter(c.key)}
              aria-pressed={active}
              className={`card p-4 text-left transition-shadow sm:p-5 ${
                active ? 'border-[#0F5E59] ring-2 ring-[#0F5E59]/20' : 'hover:border-[#B9CCC9]'
              }`}
            >
              <p className="text-xs font-medium text-muted sm:text-sm">{c.label}</p>
              <p className={`mt-1.5 text-2xl font-extrabold sm:text-3xl ${c.color}`}>{c.value}</p>
            </button>
          );
        })}
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#EEF1F3] px-4 py-3 sm:px-5">
          <h2 className="text-base font-bold text-[#16212B]">
            {activeFilter === 'all'
              ? 'Urgent tasks needing attention'
              : cards.find((c) => c.key === activeFilter)?.label || 'Tasks'}
          </h2>
          <div className="flex items-center gap-3">
            {activeFilter !== 'all' && (
              <button type="button" onClick={() => setSearchParams({})} className="text-xs font-semibold text-[#0F5E59] hover:underline">
                Clear filter
              </button>
            )}
            <Link to="/tasks" className="text-xs font-semibold text-[#0F5E59] hover:underline">All tasks</Link>
          </div>
        </div>

        {loading ? (
          <div className="p-5"><Skeleton lines={4} /></div>
        ) : filteredRows.length === 0 ? (
          <div className="p-5"><EmptyState title="No tasks in this view" description="Select another summary card or create a new task." /></div>
        ) : (
          <>
            <div className="hidden lg:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EEF1F3] bg-[#FAFBFC] text-xs font-semibold text-muted">
                  <tr>
                    <th className="px-5 py-3">Task</th>
                    <th className="px-3 py-3">Village</th>
                    <th className="px-3 py-3">Worker</th>
                    <th className="px-3 py-3">Stage</th>
                    <th className="px-3 py-3">SLA</th>
                    <th className="px-5 py-3">Priority</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F4F6]">
                  {filteredRows.slice(0, 12).map((tk) => (
                    <tr key={tk.id} className="hover:bg-[#FAFCFC]">
                      <td className="px-5 py-3.5">
                        <Link to={`/tasks/${encodeURIComponent(tk.code)}`} className="group block">
                          <span className="font-bold text-[#16212B] group-hover:text-[#0F5E59]">{tk.code}</span>{' '}
                          <span className="text-[#16212B]">· {tk.title}</span>
                        </Link>
                      </td>
                      <td className="px-3 py-3.5 text-muted">{tk.village}</td>
                      <td className="px-3 py-3.5 text-[#16212B]">{tk.workerName || '—'}</td>
                      <td className="px-3 py-3.5">
                        <StatusChip label={officerChipLabel(tk)} tone={officerChipTone(tk)} stage={officerChipTone(tk) ? undefined : tk.stage} />
                      </td>
                      <td className="px-3 py-3.5"><SlaChip task={tk} /></td>
                      <td className="px-5 py-3.5 text-[#16212B]">{tk.priority}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[#F1F4F6] lg:hidden">
              {filteredRows.slice(0, 15).map((tk) => (
                <Link key={tk.id} to={`/tasks/${encodeURIComponent(tk.code)}`} className="block p-4 hover:bg-[#FAFCFC]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-bold text-[#16212B]">{tk.code}</span>
                    <StatusChip label={officerChipLabel(tk)} tone={officerChipTone(tk)} />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {tk.title} · {tk.workerName || '—'} · {tk.sla?.text || tk.slaText || ''}
                  </p>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function toDateInput(daysAhead = 14) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function CreateTaskPage() {
  const { t } = useLang();
  const toastApi = useToast();
  const navigate = useNavigate();
  const { dataTick } = useAppData();

  const [form, setForm] = useState({
    title: '',
    village: 'Rampur',
    workflowId: '',
    description: '',
    workerId: '',
    supervisorId: '',
    priority: 'Medium',
    dueDate: toDateInput(14),
    latitude: '26.8467',
    longitude: '80.9462',
  });
  const [workers, setWorkers] = useState([]);
  const [supervisors, setSupervisors] = useState([]);
  const [liveWorkflows, setLiveWorkflows] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState('');

  const loadMeta = useCallback(async () => {
    setLoadError('');
    try {
      const [wfs, us, ts] = await Promise.all([
        workflowService.listLiveWorkflows(),
        userService.listUsers({}),
        taskService.listTasks({}),
      ]);
      const usersList = Array.isArray(us) ? us : [];
      const wfList = Array.isArray(wfs) ? wfs : [];
      setLiveWorkflows(wfList);
      const activeWorkers = usersList.filter((u) => u.role === 'Worker' && u.isActive !== false && u.status !== 'locked');
      const activeSupervisors = usersList.filter((u) => u.role === 'Supervisor' && u.isActive !== false && u.status !== 'locked');
      setWorkers(activeWorkers);
      setSupervisors(activeSupervisors);
      setTasks(Array.isArray(ts) ? ts : []);

      setForm((prev) => {
        const next = { ...prev };
        const schemeDefault =
          wfList.find((w) => w.schemeId === 'sch-vbgramg' && w.isActive) ||
          wfList.find((w) => w.isPrimary) ||
          wfList[0];
        if (!next.workflowId || !wfList.some((w) => w.id === next.workflowId)) {
          next.workflowId = schemeDefault?.id || '';
        }
        if (!next.workerId || !activeWorkers.some((u) => u.id === next.workerId)) {
          const meena = activeWorkers.find((u) => u.username === 'worker.demo') || activeWorkers[0];
          next.workerId = meena?.id || '';
        }
        const sups = usersList.filter((u) => u.role === 'Supervisor' && u.isActive !== false && u.status !== 'locked');
        const defaultSup = sups.find((u) => u.username === 'supervisor.demo' || u.id === 'u_supervisor') || sups[0];
        if (!next.supervisorId || !sups.some((u) => u.id === next.supervisorId)) {
          next.supervisorId = defaultSup?.id || '';
        }
        return next;
      });
    } catch (err) {
      setLoadError(err?.message || 'Could not load workers and workflows.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const selectedWf =
    liveWorkflows.find((w) => w.id === form.workflowId) ||
    liveWorkflows.find((w) => w.schemeId === 'sch-vbgramg') ||
    liveWorkflows[0] || null;

  const rules = selectedWf?.evidenceRules || { minPhotos: 2, requireLocation: true, requireRemark: true };
  const wfStages = selectedWf?.stages || [];
  const reviewSla = wfStages.find((s) => s.key === 'review')?.slaHours ?? 48;
  const corrSla = wfStages.find((s) => s.key === 'correction')?.slaHours ?? 72;

  const workerOpenCount = (workerId, fallback) => {
    const fromTasks = tasks.filter((tk) => tk.workerId === workerId && tk.stage !== 'closed' && tk.stage !== 'draft').length;
    return fromTasks || Number(fallback || 0);
  };

  const submitForm = async (asDraft) => {
    setSaving(asDraft ? 'draft' : 'assign');
    setFieldErrors({});
    try {
      const schemeId = selectedWf?.schemeId || undefined;
      const payload = {
        title: form.title.trim(),
        village: form.village,
        schemeId,
        workflowId: form.workflowId || undefined,
        description: form.description.trim(),
        workerId: form.workerId || undefined,
        supervisorId: form.supervisorId || undefined,
        priority: form.priority,
        dueDate: form.dueDate,
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
      };
      if (asDraft) {
        payload.action = 'draft';
        payload.saveAsDraft = true;
      }
      const created = await taskService.createTask(payload);
      const tObj = created?.task || created;
      const code = tObj?.code;
      if (asDraft) {
        toastApi.toast(`Draft ${code || ''} saved.`, 'success');
        navigate(`/tasks${code ? `?created=${encodeURIComponent(code)}` : ''}`);
      } else {
        toastApi.toast(`Task ${code} created and assigned${tObj?.workerName ? ` to ${tObj.workerName}` : ''}.`, 'success');
        navigate(`/tasks?created=${encodeURIComponent(code || '')}`);
      }
    } catch (err) {
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
      else if (err?.details?.fieldErrors) setFieldErrors(err.details.fieldErrors);
      toastApi.toast(err?.message || 'Could not create task.', 'error');
    } finally {
      setSaving('');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="hidden text-xs text-muted md:block">
            <Link to="/tasks" className="hover:underline">Tasks</Link> / New
          </p>
          <h1 className="mt-0.5 text-2xl font-bold text-[#16212B]">Create task</h1>
        </div>
      </div>

      {loadError && <ErrorState message={loadError} onRetry={loadMeta} />}

      <div className="grid items-start gap-5 lg:grid-cols-10">
        <div className="card p-5 sm:p-6 lg:col-span-7">
          {loading ? (
            <Skeleton lines={5} />
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); submitForm(false); }} className="space-y-4" noValidate>
              <p className="text-xs font-medium text-muted lg:hidden">Step 1 of 2: work details</p>
              <div>
                <label htmlFor="create-title" className="label">Title</label>
                <input
                  id="create-title"
                  name="title"
                  className={`input ${fieldErrors.title ? 'input-error' : ''}`}
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Road repair, 200 m"
                />
                {fieldErrors.title && <p className="field-error">{fieldErrors.title}</p>}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="create-workflow" className="label">Scheme and workflow</label>
                  <select
                    id="create-workflow"
                    name="workflowId"
                    className="input"
                    value={form.workflowId}
                    onChange={(e) => setForm((f) => ({ ...f, workflowId: e.target.value }))}
                  >
                    {liveWorkflows.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.schemeName || (w.schemeName !== '' ? w.schemeName : '') || (w.schemeId === 'sch-vbgramg' ? 'VB-G RAM G' : 'Scheme')} · {w.name} v{w.version}
                      </option>
                    ))}
                    {!liveWorkflows.length && <option value="">VB-G RAM G · Village road v3</option>}
                  </select>
                  {fieldErrors.workflowId && <p className="field-error">{fieldErrors.workflowId}</p>}
                  {fieldErrors.schemeId && <p className="field-error">{fieldErrors.schemeId}</p>}
                </div>
                <div>
                  <label htmlFor="create-village" className="label">Village</label>
                  <select id="create-village" className="input" value={form.village} onChange={(e) => setForm((f) => ({ ...f, village: e.target.value }))}>
                    {VILLAGES.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  {fieldErrors.village && <p className="field-error">{fieldErrors.village}</p>}
                </div>
              </div>

              <div>
                <label htmlFor="create-description" className="label">Description</label>
                <textarea
                  id="create-description"
                  className="input"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Describe the work to be completed..."
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="create-worker" className="label">Assign worker</label>
                  <select
                    id="create-worker"
                    className={`input ${fieldErrors.workerId ? 'input-error' : ''}`}
                    value={form.workerId}
                    onChange={(e) => setForm((f) => ({ ...f, workerId: e.target.value }))}
                  >
                    <option value="">Select worker</option>
                    {workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({workerOpenCount(w.id, w.openTaskCount)} open tasks)
                      </option>
                    ))}
                  </select>
                  {fieldErrors.workerId && <p className="field-error">{fieldErrors.workerId}</p>}
                </div>
                <div>
                  <label htmlFor="create-supervisor" className="label">Supervisor</label>
                  <select id="create-supervisor" className="input" value={form.supervisorId} onChange={(e) => setForm((f) => ({ ...f, supervisorId: e.target.value }))}>
                    <option value="">Default supervisor</option>
                    {supervisors.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="create-priority" className="label">Priority</label>
                  <select id="create-priority" className="input" value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="create-due" className="label">Due date</label>
                  <input id="create-due" type="date" className="input" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="create-lat" className="label">Latitude</label>
                  <input id="create-lat" type="text" inputMode="decimal" className="input" value={form.latitude} onChange={(e) => setForm((f) => ({ ...f, latitude: e.target.value }))} />
                </div>
                <div>
                  <label htmlFor="create-lng" className="label">Longitude</label>
                  <input id="create-lng" type="text" inputMode="decimal" className="input" value={form.longitude} onChange={(e) => setForm((f) => ({ ...f, longitude: e.target.value }))} />
                </div>
              </div>

              <div className="grid gap-3 pt-2 sm:grid-cols-2">
                <button type="button" className="btn-outline" onClick={() => submitForm(true)} disabled={Boolean(saving)}>
                  {saving === 'draft' ? 'Saving…' : t('saveDraft')}
                </button>
                <button type="submit" className="btn-primary" disabled={Boolean(saving)}>
                  {saving === 'assign' ? 'Assigning…' : t('assignTask')}
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="card p-5 lg:sticky lg:top-24 lg:col-span-3">
          <h2 className="text-base font-bold text-[#16212B]">Evidence required</h2>
          <ul className="mt-3 space-y-2.5 text-sm text-[#16212B]">
            <li className="flex items-start gap-2">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#1F7A4D]" />
              <span>{rules.minPhotos ?? 2} or more photos (JPG/PNG)</span>
            </li>
            {rules.requireLocation !== false && (
              <li className="flex items-start gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#1F7A4D]" />
                <span>Device-reported location</span>
              </li>
            )}
            {rules.requireRemark !== false && (
              <li className="flex items-start gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#1F7A4D]" />
                <span>Remark</span>
              </li>
            )}
          </ul>
          <div className="mt-5 border-t border-[#EEF1F3] pt-4">
            <p className="text-sm font-bold text-[#16212B]">Time limits</p>
            <div className="mt-2 space-y-1.5 text-xs text-muted">
              <p>Review · <span className="font-semibold text-[#16212B]">{reviewSla} h</span></p>
              <p>Correction · <span className="font-semibold text-[#16212B]">{corrSla} h</span></p>
            </div>
          </div>
          <p className="mt-4 text-xs text-muted">Set by the workflow. Read-only here.</p>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
            <MapPin size={14} /> Max photo size 5 MB
          </p>
        </div>
      </div>
    </div>
  );
}

export function TasksListPage() {
  const { t } = useLang();
  const { dataTick } = useAppData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const q = searchParams.get('q') || '';
  const filter = searchParams.get('filter') || 'all';
  const village = searchParams.get('village') || 'all';
  const createdCode = searchParams.get('created') || '';

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await taskService.listTasks({});
      setTasks(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'Could not load tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const updateParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => {
      if (v === undefined || v === null || v === '' || v === 'all') next.delete(k);
      else next.set(k, v);
    });
    setSearchParams(next);
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = tasks.filter((tk) => {
      if (village !== 'all' && tk.village !== village) return false;
      if (filter !== 'all') {
        if (filter === 'open' && !(tk.stage !== 'closed' && tk.stage !== 'draft')) return false;
        else if (filter === 'review' && !(tk.stage === 'submitted' || tk.stage === 'review')) return false;
        else if (filter === 'overdue' && !(tk.isOverdue || tk.sla?.overdue)) return false;
        else if (filter === 'correction' && tk.stage !== 'correction') return false;
        else if (filter === 'escalated' && !tk.isEscalated) return false;
        else if (filter === 'closed' && tk.stage !== 'closed') return false;
        else if (filter === 'draft' && tk.stage !== 'draft') return false;
      }
      if (!needle) return true;
      return [tk.code, tk.title, tk.village, tk.workerName, tk.stageLabel, tk.schemeName]
        .some((x) => String(x || '').toLowerCase().includes(needle));
    });
    if (createdCode) {
      out.sort((a, b) => (a.code === createdCode ? -1 : b.code === createdCode ? 1 : 0));
    }
    return out;
  }, [tasks, q, filter, village, createdCode]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold text-[#16212B]">Tasks</h1>
          <p className="text-sm text-muted">{filtered.length} task(s) · urgency order</p>
        </div>
        <Link to="/tasks/new" className="btn-primary w-full md:w-auto">+ Create task</Link>
      </div>

      {createdCode && (
        <div className="rounded-xl border border-[#B7DFC8] bg-[#E8F5EE] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold text-[#1F7A4D]">
            Task <span className="text-base font-extrabold">{createdCode}</span> saved successfully.
          </div>
          <Link to={`/tasks/${encodeURIComponent(createdCode)}`} className="btn-primary min-h-[38px] px-3 py-1.5 text-xs">Open {createdCode}</Link>
        </div>
      )}

      <div className="card grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="tasks-q" className="label">Search</label>
          <input id="tasks-q" className="input" value={q} placeholder="Code, title, village, worker" onChange={(e) => updateParams({ q: e.target.value })} />
        </div>
        <div>
          <label htmlFor="tasks-filter" className="label">Stage</label>
          <select id="tasks-filter" className="input" value={filter} onChange={(e) => updateParams({ filter: e.target.value })}>
            <option value="all">All stages</option>
            <option value="open">Open</option>
            <option value="review">In review</option>
            <option value="correction">Correction</option>
            <option value="overdue">Overdue</option>
            <option value="escalated">Escalated</option>
            <option value="draft">Draft</option>
            <option value="closed">Closed</option>
          </select>
        </div>
        <div>
          <label htmlFor="tasks-village" className="label">Village</label>
          <select id="tasks-village" className="input" value={village} onChange={(e) => updateParams({ village: e.target.value })}>
            <option value="all">All villages</option>
            {VILLAGES.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      {loading ? (
        <Skeleton lines={4} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No tasks match" description="Try clearing filters or creating a new task." actionLabel="Create task" onAction={() => (window.location.href = '/tasks/new')} />
      ) : (
        <>
          <div className="card hidden overflow-hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF1F3] bg-[#FAFBFC] text-xs font-semibold text-muted">
                <tr>
                  <th className="px-4 py-3">Task</th>
                  <th className="px-3 py-3">Village</th>
                  <th className="px-3 py-3">Worker</th>
                  <th className="px-3 py-3">Stage</th>
                  <th className="px-3 py-3">SLA</th>
                  <th className="px-4 py-3">Priority</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4F6]">
                {filtered.map((tk) => (
                  <tr key={tk.id} className={tk.code === createdCode ? 'bg-[#E8F5EE]/50' : 'hover:bg-[#FAFCFC]'}>
                    <td className="px-4 py-3.5">
                      <Link to={`/tasks/${encodeURIComponent(tk.code)}`} className="font-bold text-[#0F5E59] hover:underline">{tk.code}</Link>
                      <p className="text-xs text-[#16212B]">{tk.title}</p>
                    </td>
                    <td className="px-3 py-3.5 text-muted">{tk.village}</td>
                    <td className="px-3 py-3.5">{tk.workerName || '—'}</td>
                    <td className="px-3 py-3.5"><StatusChip label={officerChipLabel(tk)} tone={officerChipTone(tk)} stage={officerChipTone(tk) ? undefined : tk.stage} /></td>
                    <td className="px-3 py-3.5"><SlaChip task={tk} /></td>
                    <td className="px-4 py-3.5">{tk.priority}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2.5 lg:hidden">
            {filtered.map((tk) => (
              <Link key={tk.id} to={`/tasks/${encodeURIComponent(tk.code)}`} className="card block p-4 hover:border-[#0F5E59]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#16212B]">{tk.code}</span>
                  <StatusChip label={officerChipLabel(tk)} tone={officerChipTone(tk)} />
                </div>
                <p className="mt-1 font-medium text-[#16212B]">{tk.title}</p>
                <p className="mt-1 text-xs text-muted">{tk.village} · {tk.workerName || 'Unassigned'} · {tk.sla?.text || ''}</p>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function TaskDetailPage({ initialCloseOpen = false }) {
  const params = useParams();
  const ref = params.taskId || params.code || params.ref || '';
  const { user } = useAuth();
  const { t } = useLang();
  const { dataTick } = useAppData();
  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [closeOpen, setCloseOpen] = useState(initialCloseOpen);
  const [assignOpen, setAssignOpen] = useState(false);
  const [workers, setWorkers] = useState([]);
  const [assignWorkerId, setAssignWorkerId] = useState('');

  useEffect(() => {
    if (initialCloseOpen) setCloseOpen(true);
  }, [initialCloseOpen]);

  const load = useCallback(async () => {
    try {
      setError(null);
      const b = await taskService.getTask(ref);
      setBundle(b);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [ref]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  useEffect(() => {
    if (!assignOpen) return;
    userService.listUsers({ role: 'Worker' }).then((us) => {
      const active = (us || []).filter((u) => u.isActive !== false);
      setWorkers(active);
      setAssignWorkerId((prev) => prev || active[0]?.id || '');
    }).catch(() => {});
  }, [assignOpen]);

  if (loading) return <Skeleton lines={4} />;
  if (error) {
    const status = error?.status || 500;
    if (status === 403) {
      return <ForbiddenView message={error?.message} onHome={() => { window.location.href = LANDING_BY_ROLE[user?.role] || '/'; }} />;
    }
    return (
      <div className="space-y-4">
        <ErrorState title={status === 404 ? 'Task not found' : 'Could not load task'} message={error?.message || 'Could not load task.'} onRetry={load} />
        <Link to="/tasks" className="btn-outline">Back to tasks</Link>
      </div>
    );
  }
  const task = bundle?.task || {};
  const casById = bundle?.correctiveActions || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
        <div>
          <p className="text-xs text-muted">
            <Link to="/tasks" className="hover:underline">Tasks</Link> / {task.code}
          </p>
          <h1 className="mt-1 text-xl font-bold text-[#16212B] sm:text-2xl">{task.code} · {task.title}</h1>
          <p className="mt-1 text-xs text-muted">
            {task.village} · {task.schemeLabel || task.schemeName} · Workflow v{task.workflowVersion} · Worker: {task.workerName || 'Unassigned'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip label={task.stageLabel || task.statusLabel} stage={task.stage} />
          {task.stage !== 'closed' && task.sla?.text && <SlaChip task={task} />}
        </div>
      </div>

      <div className="card p-4 sm:p-5">
        <StageStepper stage={task.stage} verificationPassed={task.verificationPassed} />
      </div>

      <PublicQrCard task={task} />

      {task.stage === 'closed' && (
        <div className="flex flex-col justify-between gap-3 rounded-xl bg-[#E8F5EE] p-4 sm:flex-row sm:items-center">
          <p className="text-sm font-semibold text-[#1F7A4D]">✓ This task is closed and read-only.</p>
          <Link to={`/tasks/${encodeURIComponent(task.code)}/closure`} className="btn-primary">View closure record</Link>
        </div>
      )}

      {(user?.role === 'Officer' || user?.role === 'Supervisor' || user?.role === 'Worker') && task.stage !== 'closed' && (
        <div className="flex flex-wrap gap-3">
          {user?.role === 'Officer' && (
            <button type="button" className="btn-primary" onClick={() => setCloseOpen(true)}>Close task</button>
          )}
          {user?.role === 'Officer' && task.stage === 'draft' && (
            <button type="button" className="btn-outline" onClick={() => setAssignOpen(true)}>Assign task</button>
          )}
          {user?.role === 'Supervisor' && (task.stage === 'submitted' || task.stage === 'review') && (
            <Link to={`/supervisor/review/${encodeURIComponent(task.code)}`} className="btn-primary">Review evidence</Link>
          )}
          {user?.role === 'Supervisor' && task.stage === 'verification' && (
            <Link to={`/supervisor/verify/${encodeURIComponent(task.code)}`} className="btn-primary">Verify correction</Link>
          )}
          {user?.role === 'Worker' && (task.stage === 'in_progress' || task.stage === 'correction') && (
            <Link to={`/worker/tasks/${encodeURIComponent(task.code)}/evidence`} className="btn-primary">Open evidence form</Link>
          )}
          {user?.role === 'Officer' && task.stage !== 'draft' && (
            <Link to={`/corrective-actions?task=${encodeURIComponent(task.code)}`} className="btn-outline">Corrective actions</Link>
          )}
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <div className="card p-5">
            <h2 className="text-base font-bold text-[#16212B]">Work details</h2>
            <p className="mt-2 text-sm text-[#16212B]">{task.description || '—'}</p>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-muted sm:grid-cols-4">
              <div><p className="text-muted">Priority</p><p className="mt-0.5 font-semibold text-[#16212B]">{task.priority}</p></div>
              <div><p className="text-muted">Due</p><p className="mt-0.5 font-semibold text-[#16212B]">{formatDayMonth(task.dueDate)}</p></div>
              <div><p className="text-muted">Supervisor</p><p className="mt-0.5 font-semibold text-[#16212B]">{task.supervisorName || '—'}</p></div>
              <div><p className="text-muted">Progress</p><p className="mt-0.5 font-semibold text-[#16212B]">{task.progress || 0}%</p></div>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="mb-3 text-base font-bold text-[#16212B]">Evidence ({(bundle?.evidence || []).length})</h2>
            <EvidenceGallery items={bundle?.evidence || []} />
          </div>

          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#16212B]">Issues &amp; corrective actions</h2>
              <Link to="/issues" className="text-xs font-semibold text-[#0F5E59] hover:underline">All issues</Link>
            </div>
            {(bundle?.issues || []).length === 0 && (bundle?.grievances || []).length === 0 ? (
              <p className="text-xs text-muted">No issues linked to this task.</p>
            ) : (
              <ul className="space-y-2.5">
                {(bundle?.issues || []).map((iss) => (
                  <li key={iss.id}>
                    <Link to={`/issues/${encodeURIComponent(iss.reference || iss.id)}`} className="flex items-center justify-between rounded-lg border border-[#EEF1F3] p-3 hover:border-[#0F5E59]">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#16212B]">{iss.reference} · {iss.category || iss.title}</p>
                        <p className="text-xs text-muted">{iss.assigneeName ? `Assigned to ${iss.assigneeName}` : ''}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusChip label={iss.status === 'resolved' ? 'Resolved' : iss.status === 'verification' ? 'Verification' : 'Open'} tone={iss.status === 'resolved' ? 'success' : 'warning'} />
                        <ChevronRight size={15} className="text-muted" />
                      </div>
                    </Link>
                  </li>
                ))}
                {casById.map((ca) => (
                  <li key={ca.id}>
                    <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}`} className="flex items-center justify-between rounded-lg border border-[#EEF1F3] p-3 hover:border-[#0F5E59]">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F5E59]">{ca.code}</p>
                        <p className="text-xs text-muted">{ca.instruction || 'Corrective action'}</p>
                      </div>
                      <StatusChip label={ca.status === 'verified' ? 'Verified' : ca.status === 'submitted' ? 'Verification' : 'Pending'} tone={ca.status === 'verified' ? 'success' : 'warning'} />
                    </Link>
                  </li>
                ))}
                {(bundle?.grievances || []).map((g) => (
                  <li key={g.id}>
                    <Link to={`/issues/${encodeURIComponent(g.reference || g.id)}`} className="flex items-center justify-between rounded-lg border border-[#EEF1F3] p-3 hover:border-[#0F5E59]">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#16212B]">{g.reference} · Grievance</p>
                        <p className="text-xs text-muted">{g.reason}</p>
                      </div>
                      <StatusChip label={g.status === 'resolved' ? 'Resolved' : 'Open'} tone={g.status === 'resolved' ? 'success' : 'warning'} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="card p-5">
            <h3 className="text-sm font-bold text-[#16212B]">Rules &amp; records</h3>
            <p className="mt-2 text-xs text-muted">Evidence: {task.pinnedEvidenceSummary || `${task.evidenceRules?.minPhotos || 2} photos · location · remark`}</p>
            <p className="mt-1 text-xs text-muted">SLA breaches: <span className="font-semibold text-[#16212B]">{task.slaBreaches || 0}</span></p>
            <p className="mt-1 text-xs text-muted">Created by {task.createdByName || 'Officer'} · {formatDateShort(task.createdAt)}</p>
          </div>
        </div>
      </div>

      <CloseTaskDialog open={closeOpen} onClose={() => setCloseOpen(false)} taskRef={task.code} />

      <Modal open={assignOpen} onClose={() => setAssignOpen(false)} variant="sheet">
        <div className="w-full max-w-full rounded-t-2xl bg-white p-6 md:max-w-md md:rounded-2xl" role="dialog" aria-modal="true" aria-label="Assign task">
          <h3 className="text-lg font-bold text-[#16212B]">Assign {task.code}</h3>
          <label htmlFor="assign-worker-select" className="label mt-4">Worker</label>
          <select id="assign-worker-select" className="input" value={assignWorkerId} onChange={(e) => setAssignWorkerId(e.target.value)}>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <div className="mt-5 flex gap-3">
            <button type="button" className="btn-outline flex-1" onClick={() => setAssignOpen(false)}>{t('cancel')}</button>
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={async () => {
                try {
                  await taskService.assignTask(task.code, { workerId: assignWorkerId });
                  setAssignOpen(false);
                  load();
                } catch (err) {
                  setError(err);
                }
              }}
            >
              {t('assignTask')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

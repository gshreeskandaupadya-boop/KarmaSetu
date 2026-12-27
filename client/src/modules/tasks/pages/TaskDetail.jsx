import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import StatusBadge from '../../../components/StatusBadge';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/Toast';
import EvidenceViewer from '../components/EvidenceViewer';
import LifecycleStepper from '../components/LifecycleStepper';
import { formatDate, formatDay, jurisdictionLabel, PRIORITY_LABELS } from '../utils/format';
import { cacheTaskBundles } from '../offlineEvidenceStore';

export default function TaskDetail({ basePath = '/officer/tasks', backTo = '/officer', backLabel = 'My jurisdiction' }) {
  const { id } = useParams();
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  const [state, setState] = useState({ loading: true, error: '', task: null, evidence: [], workflow: null });
  const [busy, setBusy] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [assignees, setAssignees] = useState([]);
  const [editForm, setEditForm] = useState(null);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueDraft, setIssueDraft] = useState({ type: 'other', severity: 'medium', description: '' });

  const load = async () => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const { data } = await api.get(`/tasks/${id}`);
      setState({ loading: false, error: '', ...data.data });
      if (data.data?.task) cacheTaskBundles([{ ...data.data, _id: data.data.task._id }]).catch(() => {});
    } catch (err) {
      setState({ loading: false, error: err.message, task: null, evidence: [], workflow: null });
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const addComment = async (event) => {
    event.preventDefault();
    if (!commentText.trim()) return;
    setBusy(true);
    try {
      await api.post(`/tasks/${id}/comments`, { body: commentText.trim() });
      setCommentText('');
      success('Clarification added');
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  const advanceLifecycle = async (destination) => {
    setBusy(true);
    try {
      if (destination.key === 'complete') {
        // Closing is checked by the server (open issues, verified corrections, remark).
        const remark = window.prompt('Closing remark (at least 3 characters)', '');
        if (remark === null) return;
        await api.post(`/tasks/${id}/close`, { remark });
        success('Task closed');
      } else {
        await api.patch(`/tasks/${id}/advance`, { to: destination.key });
        success(`Task advanced to ${destination.label}`);
      }
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  const startWork = async () => {
    setBusy(true);
    try {
      await api.post(`/tasks/${id}/start`, {});
      success('Task moved to in progress');
      await load();
    } catch (err) {
      toastError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitTaskIssue = async (event) => {
    event.preventDefault();
    if (!issueDraft.description.trim()) return;
    setBusy(true);
    try {
      await api.post('/issues', { ...issueDraft, taskId: task._id });
      setIssueDraft({ type: 'other', severity: 'medium', description: '' });
      setIssueOpen(false);
      success('Issue reported');
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  const openEdit = async () => {
    try {
      const { data } = await api.get('/tasks/meta/options');
      setAssignees(data.data?.supervisors || []);
      setEditForm({
        title: state.task.title || '', description: state.task.description || '', priority: state.task.priority || 'medium',
        deadline: state.task.deadline ? new Date(state.task.deadline).toISOString().slice(0, 10) : '',
        worksite: { ...state.task.worksite }, externalRefs: { ...(state.task.externalRefs || {}) },
        assignedTo: String(state.task.assignedTo?._id || state.task.assignedTo || ''), assignmentNote: '',
      });
      setEditOpen(true);
    } catch (err) { toastError(err.message); }
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editForm) return;
    const payload = { ...editForm, deadline: editForm.deadline || null };
    if (payload.assignedTo === String(state.task.assignedTo?._id || state.task.assignedTo || '')) {
      delete payload.assignedTo;
      delete payload.assignmentNote;
    }
    setBusy(true);
    try {
      await api.patch(`/tasks/${id}`, payload);
      setEditOpen(false);
      success('Task updated');
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  if (state.loading) return <Loader label="Loading task…" />;
  if (state.error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="card border-rose-200 p-6 text-sm text-rose-700">{state.error}</div>
      </div>
    );
  }

  const { task, evidence, workflow, comments = [] } = state;
  const isAssignee = String(task.assignedTo?._id || task.assignedTo) === String(user?.id || user?._id);
  const canStart = ['Supervisor', 'Worker'].includes(user?.role) && isAssignee && task.status === 'assigned';
  const canUpload = ['Supervisor', 'Worker'].includes(user?.role) && isAssignee && task.status === 'in_progress';
  const mustStartFirst = ['Supervisor', 'Worker'].includes(user?.role) && isAssignee && task.status === 'assigned';
  const lifecycleDestinations = task.status === 'validated' && ['Supervisor', 'Officer', 'Admin'].includes(user?.role)
    ? (workflow?.transitions || []).filter((transition) => transition.from === task.currentStage?.key
      && (!transition.permittedRoles?.length || transition.permittedRoles.includes(user.role))
      && workflow?.stages?.some((stage) => stage.key === transition.to && (!stage.permittedRoles?.length || stage.permittedRoles.includes(user.role))))
      .map((transition) => workflow.stages.find((stage) => stage.key === transition.to))
    : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <Link to={backTo} className="font-semibold text-brand-700 hover:underline">
          {backLabel}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="truncate">{task.title}</span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <section className="card">
            <div className="card-header">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={task.status} />
                  <StatusBadge value={task.priority} label={`${PRIORITY_LABELS[task.priority]} priority`} />
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    {task.scheme?.code}
                  </span>
                </div>
                <h1 className="mt-2 text-xl font-bold text-slate-900">{task.title}</h1>
                <p className="mt-1 text-xs text-slate-500">
                  Current stage: <span className="font-semibold text-slate-700">{task.currentStage?.label || 'Assignment'}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {['Officer', 'Admin'].includes(user?.role) && !['evidence_submitted', 'validated', 'closed'].includes(task.status) && (
                  <button type="button" className="btn-secondary" onClick={openEdit}>Edit task</button>
                )}
                {canStart && (
                  <button type="button" className="btn-primary" onClick={startWork} disabled={busy}>
                    {busy ? 'Starting…' : 'Start work'}
                  </button>
                )}
                {['Supervisor', 'Worker'].includes(user?.role) && isAssignee && task.status !== 'closed' && (
                  <button type="button" className="btn-secondary" onClick={() => setIssueOpen((open) => !open)}>Report an issue</button>
                )}
                {user?.role === 'Supervisor' && task.status === 'evidence_submitted' && (
                  <Link to={`${basePath}/${task._id}/review`} className="btn-primary">Review evidence</Link>
                )}
                {canUpload && (
                  <Link to={`${basePath}/${task._id}/evidence`} className="btn-primary">
                    Submit evidence
                  </Link>
                )}
                {mustStartFirst && (
                  <span className="self-center text-xs font-medium text-slate-500">
                    Start the task to enable evidence upload
                  </span>
                )}
                {lifecycleDestinations.map((destination) => (
                  <button key={destination.key} type="button" className="btn-secondary" disabled={busy} onClick={() => advanceLifecycle(destination)}>
                    {busy ? 'Saving…' : `Advance to ${destination.label}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="card-body space-y-4">
              <p className="text-sm leading-relaxed text-slate-700">
                {task.description || 'No description was added for this task.'}
              </p>

              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Worksite</dt>
                  <dd className="text-slate-800">{task.worksite?.name}</dd>
                  <dd className="text-xs text-slate-500">
                    {task.worksite?.lat?.toFixed(6)}, {task.worksite?.lng?.toFixed(6)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Jurisdiction</dt>
                  <dd className="text-slate-800">{jurisdictionLabel(task.jurisdiction)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Assigned to</dt>
                  <dd className="text-slate-800">{task.assignedTo?.name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Assigned by</dt>
                  <dd className="text-slate-800">{task.assignedBy?.name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Deadline</dt>
                  <dd className="text-slate-800">{formatDay(task.deadline)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Created</dt>
                  <dd className="text-slate-800">{formatDate(task.createdAt)}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-3 text-xs">
                <a
                  className="font-semibold text-brand-700 hover:underline"
                  href={`https://www.openstreetmap.org/?mlat=${task.worksite?.lat}&mlon=${task.worksite?.lng}#map=16/${task.worksite?.lat}/${task.worksite?.lng}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open worksite on map ↗
                </a>
              </div>
            </div>
          </section>

          {issueOpen && <section className="card border-amber-200"><div className="card-header"><h2 className="text-sm font-semibold uppercase tracking-wide text-amber-800">Report an issue about this task</h2></div><form className="card-body space-y-3" onSubmit={submitTaskIssue}><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-600">Category<select className="input mt-1" value={issueDraft.type} onChange={(e) => setIssueDraft({ ...issueDraft, type: e.target.value })}><option value="other">Other</option><option value="quality">Quality</option><option value="grievance">Grievance</option></select></label><label className="text-xs font-semibold text-slate-600">Severity<select className="input mt-1" value={issueDraft.severity} onChange={(e) => setIssueDraft({ ...issueDraft, severity: e.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label></div><label className="block text-xs font-semibold text-slate-600">What happened?<textarea required maxLength={4000} className="input mt-1 min-h-24" value={issueDraft.description} onChange={(e) => setIssueDraft({ ...issueDraft, description: e.target.value })} /></label><p className="text-xs text-slate-500">This report is linked to the current task and will be routed according to the configured scheme workflow.</p><div className="flex gap-2"><button className="btn-primary" disabled={busy || !issueDraft.description.trim()}>{busy ? 'Submitting…' : 'Submit issue report'}</button><button type="button" className="btn-secondary" onClick={() => setIssueOpen(false)} disabled={busy}>Cancel</button></div></form></section>}

          {editOpen && editForm && (
            <section className="card">
              <div className="card-header"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Edit task</h2></div>
              <form className="card-body grid gap-3 sm:grid-cols-2" onSubmit={saveEdit}>
                <label className="text-xs font-semibold text-slate-600">Title<input className="input mt-1" required maxLength={200} value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></label>
                <label className="text-xs font-semibold text-slate-600">Priority<select className="input mt-1" value={editForm.priority} onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })}>{['low', 'medium', 'high', 'urgent'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Description<textarea className="input mt-1" rows={3} maxLength={4000} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></label>
                <label className="text-xs font-semibold text-slate-600">Worksite name<input className="input mt-1" required value={editForm.worksite.name} onChange={(e) => setEditForm({ ...editForm, worksite: { ...editForm.worksite, name: e.target.value } })} /></label>
                <label className="text-xs font-semibold text-slate-600">Deadline<input type="date" className="input mt-1" value={editForm.deadline} onChange={(e) => setEditForm({ ...editForm, deadline: e.target.value })} /></label>
                <label className="text-xs font-semibold text-slate-600">Latitude<input type="number" step="any" min="-90" max="90" className="input mt-1" value={editForm.worksite.lat} onChange={(e) => setEditForm({ ...editForm, worksite: { ...editForm.worksite, lat: e.target.value } })} /></label>
                <label className="text-xs font-semibold text-slate-600">Longitude<input type="number" step="any" min="-180" max="180" className="input mt-1" value={editForm.worksite.lng} onChange={(e) => setEditForm({ ...editForm, worksite: { ...editForm.worksite, lng: e.target.value } })} /></label>
                <label className="text-xs font-semibold text-slate-600">NMMS reference<input className="input mt-1" maxLength={120} value={editForm.externalRefs.nmmsRef || ''} onChange={(e) => setEditForm({ ...editForm, externalRefs: { ...editForm.externalRefs, nmmsRef: e.target.value } })} /></label>
                <label className="text-xs font-semibold text-slate-600">e-Shram reference<input className="input mt-1" maxLength={120} value={editForm.externalRefs.eShramRef || ''} onChange={(e) => setEditForm({ ...editForm, externalRefs: { ...editForm.externalRefs, eShramRef: e.target.value } })} /></label>
                <label className="text-xs font-semibold text-slate-600">MIS reference<input className="input mt-1" maxLength={120} value={editForm.externalRefs.misRef || ''} onChange={(e) => setEditForm({ ...editForm, externalRefs: { ...editForm.externalRefs, misRef: e.target.value } })} /></label>
                {task.status === 'assigned' && <>
                  <label className="text-xs font-semibold text-slate-600">Reassign to<select className="input mt-1" value={editForm.assignedTo} onChange={(e) => setEditForm({ ...editForm, assignedTo: e.target.value })}><option value={String(task.assignedTo?._id || task.assignedTo)}>Keep current assignee</option>{assignees.filter((person) => person.id !== String(task.assignedTo?._id || task.assignedTo) && person.schemeIds?.map(String).includes(String(task.scheme?._id || task.scheme))).map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label>
                  <label className="text-xs font-semibold text-slate-600">Reassignment note<input className="input mt-1" maxLength={500} value={editForm.assignmentNote} onChange={(e) => setEditForm({ ...editForm, assignmentNote: e.target.value })} /></label>
                </>}
                <div className="flex gap-2 sm:col-span-2"><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button><button type="button" className="btn-secondary" onClick={() => setEditOpen(false)} disabled={busy}>Cancel</button></div>
                {task.status === 'assigned' && <p className="text-xs text-slate-500 sm:col-span-2">Reassignment is limited to active users in the task scheme and jurisdiction. The workflow version and scheme are fixed for this task.</p>}
              </form>
            </section>
          )}

          {workflow?.stages?.length ? (
            <section className="card">
              <div className="card-header">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Workflow stages</h2>
                <span className="text-xs text-slate-400">{workflow.name}</span>
              </div>
              <div className="card-body">
                <LifecycleStepper stages={workflow.stages} currentStage={task.currentStage} />
              </div>
            </section>
          ) : null}

          <EvidenceViewer
            evidence={evidence}
            canUpload={canUpload}
            taskId={task._id}
            requirements={workflow?.evidenceRequirements}
          />
          <section className="card"><div className="card-header"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Comments & clarifications</h2></div><div className="card-body space-y-3">{comments.length ? comments.map((comment) => <article key={comment._id} className="rounded-lg bg-slate-50 p-3"><p className="text-sm text-slate-800">{comment.body}</p><p className="mt-1 text-[11px] text-slate-500">{comment.author?.name || 'User'} · {formatDate(comment.createdAt)}</p></article>) : <p className="text-sm text-slate-500">No comments have been added.</p>}<form className="flex gap-2" onSubmit={addComment}><input className="input" maxLength={2000} value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Ask for clarification or add a note" aria-label="Task comment" /><button className="btn-secondary" disabled={busy || !commentText.trim()}>Add</button></form></div></section>
        </div>

        <aside className="space-y-5">
          <section className="card">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Cross-scheme references</h2>
              <span className="badge-phase2">Simulated</span>
            </div>
            <div className="card-body space-y-3 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">NMMS reference</p>
                <p className={task.externalRefs?.nmmsRef ? 'font-mono text-slate-800' : 'text-slate-400'}>
                  {task.externalRefs?.nmmsRef || 'Not provided'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">e-Shram reference</p>
                <p className={task.externalRefs?.eShramRef ? 'font-mono text-slate-800' : 'text-slate-400'}>
                  {task.externalRefs?.eShramRef || 'Not provided'}
                </p>
              </div>
              <p className="text-xs leading-relaxed text-slate-500">
                Stored for traceability only. KarmaSetu does not write to NMMS or e-Shram in Phase I.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Status history</h2>
            </div>
            <div className="card-body">
              {task.statusHistory?.length ? (
                <ol className="space-y-3">
                  {[...task.statusHistory].reverse().map((entry, index) => (
                    <li key={`${entry.status}-${index}`} className="flex gap-3 text-xs">
                      <span className="mt-1 h-2 w-2 flex-none rounded-full bg-brand-600" />
                      <div>
                        <p className="font-semibold text-slate-800">
                          {entry.status.replace(/_/g, ' ')}
                          {entry.stageKey ? ` · ${entry.stageKey}` : ''}
                        </p>
                        <p className="text-slate-500">{formatDate(entry.at)}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-slate-400">No status changes recorded.</p>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-header"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Assignment history</h2></div>
            <div className="card-body">
              {task.assignmentHistory?.length ? <ol className="space-y-3">{[...task.assignmentHistory].reverse().map((entry, index) => <li key={`${entry.at}-${index}`} className="border-l-2 border-slate-200 pl-3 text-xs"><p className="font-semibold text-slate-800">Assigned to {entry.assignedTo?.name || 'user'}</p><p className="text-slate-500">by {entry.assignedBy?.name || 'user'} · {formatDate(entry.at)}</p>{entry.note && <p className="mt-1 text-slate-600">{entry.note}</p>}</li>)}</ol> : <p className="text-xs text-slate-400">No assignment history available.</p>}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

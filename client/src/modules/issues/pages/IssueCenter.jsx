import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../../api/axios';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/Toast';
import Loader from '../../../components/Loader';
import StatusBadge from '../../../components/StatusBadge';

const emptyDraft = { taskId: '', type: 'grievance', severity: 'medium', description: '' };
const canReview = (role) => ['Officer', 'Admin'].includes(role);

export default function IssueCenter() {
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  const [issues, setIssues] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 });
  const [selected, setSelected] = useState(null);
  const [actions, setActions] = useState([]);
  const [evidence, setEvidence] = useState([]);
  const [assignees, setAssignees] = useState([]);
  const [assigneeId, setAssigneeId] = useState('');
  const [draft, setDraft] = useState(emptyDraft);
  const [reason, setReason] = useState('');
  const [actionDraft, setActionDraft] = useState({ description: '', deadline: '' });
  const [assignDeadline, setAssignDeadline] = useState(() => new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  const [commentText, setCommentText] = useState('');
  const [progressNote, setProgressNote] = useState('');
  const [correctiveFiles, setCorrectiveFiles] = useState({});
  const [correctiveCoords, setCorrectiveCoords] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [issueResponse, taskResponse] = await Promise.all([
        api.get('/issues', { params: { q: search || undefined, page, limit: 20 } }),
        api.get('/tasks'),
      ]);
      const issueRows = issueResponse.data.data?.items || [];
      setPagination(issueResponse.data.data?.pagination || { page, limit: 20, total: issueRows.length, pages: 1 });
      setIssues(issueRows);
      setTasks(Array.isArray(taskResponse.data.data) ? taskResponse.data.data : taskResponse.data.data?.items || []);
      if (!draft.taskId && (taskResponse.data.data?.[0]?._id || taskResponse.data.data?.items?.[0]?._id)) setDraft((current) => ({ ...current, taskId: (taskResponse.data.data?.[0] || taskResponse.data.data?.items?.[0])._id }));
      if (selected?._id) {
        const refreshed = await api.get(`/issues/${selected._id}`);
        setSelected(refreshed.data.data.issue);
        setActions(refreshed.data.data.correctiveActions || []);
      }
    } catch (err) { setError(err.message || 'Could not load issue data'); }
    finally { setLoading(false); }
  }, [draft.taskId, selected?._id, search, page]);

  useEffect(() => { load(); }, [load]);

  const selectIssue = async (issue) => {
    setSelected(issue);
    setReason('');
    try {
      const [{ data: detail }, { data: evidenceResponse }] = await Promise.all([
        api.get(`/issues/${issue._id}`),
        api.get(`/evidence/task/${issue.task?._id || issue.task}`),
      ]);
      setSelected(detail.data.issue);
      setActions(detail.data.correctiveActions || []);
      setEvidence(evidenceResponse.data || []);
      if (canReview(user?.role)) {
        const { data: assigneeResponse } = await api.get(`/issues/${issue._id}/assignees`);
        setAssignees(assigneeResponse.data || []);
        setAssigneeId(String(detail.data.issue.routedTo?._id || detail.data.issue.routedTo || ''));
      } else {
        setAssignees([]);
        setAssigneeId('');
      }
    } catch (err) { toastError(err.message); }
  };

  const applySearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchDraft.trim());
  };

  const perform = async (request, message) => {
    setBusy(true);
    try { await request(); success(message); await load(); }
    catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  const createIssue = (event) => {
    event.preventDefault();
    // Contract body: { taskId, reason, category?, severity? }.
    return perform(() => api.post('/issues', { taskId: draft.taskId, reason: draft.description, category: draft.type, severity: draft.severity }), 'Issue registered');
  };
  const decideEvidence = (item, decision) => perform(() => api.post(`/issues/evidence/${item._id}/decision`, { decision, reason, severity: 'medium' }), decision === 'validated' ? 'Evidence validated' : 'Evidence rejected; issue created');
  const flagDiscrepancy = async (item) => {
    if (!reason.trim()) return toastError('Enter a discrepancy reason before flagging evidence');
    setBusy(true);
    try {
      const { data } = await api.post(`/issues/evidence/${item._id}/flag`, { reason: reason.trim() });
      setEvidence((current) => current.map((entry) => entry._id === item._id ? data.data : entry));
      success('Evidence discrepancy flagged');
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };
  const escalate = (issue) => perform(() => api.post(`/issues/${issue._id}/escalate`, { note: reason }), 'Issue escalated');
  const assignIssue = (issue) => {
    if (!assigneeId) return toastError('Choose an authorized issue assignee');
    if (!assignDeadline) return toastError('Choose a deadline for the reviewer');
    const deadlineAt = new Date(`${assignDeadline}T23:59:59`);
    if (deadlineAt.getTime() <= Date.now()) return toastError('The reviewer deadline must be in the future');
    // Contract: POST /issues/:ref/reassign { assigneeId, deadlineAt, note? }.
    return perform(() => api.post(`/issues/${issue._id}/reassign`, { assigneeId, deadlineAt: deadlineAt.toISOString(), note: reason.trim() || undefined }), 'Issue assigned');
  };
  const addComment = (issue) => {
    if (!commentText.trim()) return toastError('Enter a comment first');
    return perform(async () => { await api.post(`/issues/${issue._id}/comments`, { text: commentText.trim() }); setCommentText(''); }, 'Comment added');
  };
  const resolveIssue = (issue) => perform(() => api.post(`/issues/${issue._id}/resolve`, { note: reason.trim() || undefined }), 'Issue resolved');
  const assignAction = (issue) => perform(() => api.post(`/issues/${issue._id}/corrective-actions`, actionDraft), 'Corrective action assigned');
  const uploadCorrectiveEvidence = async (action) => {
    const coords = correctiveCoords[action._id] || {};
    const file = correctiveFiles[action._id];
    if (!file || !coords.lat || !coords.lng) return toastError('Select a JPG/PNG and enter coordinates. Manual coordinates are not GPS-verified.');
    const form = new FormData(); form.append('photo', file); form.append('lat', coords.lat); form.append('lng', coords.lng); form.append('capturedAt', new Date().toISOString()); form.append('geoSource', 'manual');
    await perform(() => api.post(`/issues/corrective-actions/${action._id}/evidence`, form, { headers: { 'Content-Type': 'multipart/form-data' } }), 'Corrective evidence attached');
  };
  const submitAction = (action) => perform(() => api.post(`/issues/corrective-actions/${action._id}/submit`, { progressNote }), 'Corrective action submitted for verification');
  const verifyAction = (action, decision) => perform(() => api.post(`/issues/corrective-actions/${action._id}/verify`, { decision, note: reason }), decision === 'verified' ? 'Issue closed after verification' : 'Rework requested');

  const openIssueCount = useMemo(() => issues.filter((issue) => issue.status !== 'closed').length, [issues]);
  if (loading && !issues.length) return <Loader label="Loading issue and grievance records…" />;

  return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Validation and accountability</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Issues & grievances</h1><p className="mt-1 text-sm text-slate-600">Live records only · {openIssueCount} open in your authorized scope · closure requires successful officer verification.</p></div><button className="btn-secondary" onClick={load} disabled={busy || loading}>Refresh</button></header>
    {error && <div role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
    <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
      <div className="space-y-5">
        <section className="card"><div className="card-header"><h2 className="font-semibold">Register an issue or grievance</h2></div><form className="card-body space-y-3" onSubmit={createIssue}>
          <label className="block text-xs font-semibold text-slate-600">Related assignment<select className="input mt-1" required value={draft.taskId} onChange={(e) => setDraft({ ...draft, taskId: e.target.value })}><option value="">Select an assignment</option>{tasks.map((task) => <option key={task._id} value={task._id}>{task.title} · {task.scheme?.code}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-600">Category<select className="input mt-1" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}><option value="grievance">Grievance</option><option value="quality">Quality</option><option value="other">Other</option></select></label><label className="text-xs font-semibold text-slate-600">Severity<select className="input mt-1" value={draft.severity} onChange={(e) => setDraft({ ...draft, severity: e.target.value })}><option>low</option><option>medium</option><option>high</option><option>critical</option></select></label></div>
          <label className="block text-xs font-semibold text-slate-600">Description<textarea className="input mt-1 min-h-24" required maxLength={4000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label><button className="btn-primary" disabled={busy || !tasks.length}>{busy ? 'Saving…' : 'Register issue'}</button>
        </form></section>
        <section className="card"><div className="card-header"><h2 className="font-semibold">Scoped issue register</h2><span className="text-xs text-slate-500">{pagination.total} total</span></div>
          <form className="flex flex-wrap gap-2 border-b border-slate-100 p-3" onSubmit={applySearch} role="search">
            <label className="sr-only" htmlFor="issue-search">Search issues</label>
            <input id="issue-search" className="input min-w-0 flex-1" type="search" maxLength={100} placeholder="Search reference, description, category or task" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
            <button className="btn-secondary" type="submit" disabled={loading}>Search</button>
            {search && <button className="btn-secondary" type="button" disabled={loading} onClick={() => { setSearchDraft(''); setSearch(''); setPage(1); }}>Clear</button>}
          </form>
          <div className="max-h-[680px] divide-y divide-slate-100 overflow-y-auto">{issues.length ? issues.map((issue) => <button key={issue._id} type="button" onClick={() => selectIssue(issue)} className={`block w-full p-4 text-left hover:bg-slate-50 ${selected?._id === issue._id ? 'bg-brand-50' : ''}`}><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-slate-700">{issue.referenceNumber || 'Issue'} · {issue.type}</span><StatusBadge value={issue.status} /></div><p className="mt-1 line-clamp-2 text-sm text-slate-800">{issue.description}</p><p className="mt-1 text-xs text-slate-500">{issue.task?.title || 'Assignment'} · {issue.severity} · due {issue.slaDueAt ? new Date(issue.slaDueAt).toLocaleDateString() : 'SLA not configured'}</p></button>) : <p className="p-6 text-sm text-slate-500">No issue records found in this scope.</p>}</div>
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 p-3 text-xs text-slate-600"><span>Page {pagination.page} of {Math.max(pagination.pages, 1)}</span><div className="flex gap-2"><button className="btn-secondary" type="button" disabled={loading || page <= 1} onClick={() => setPage((current) => Math.max(current - 1, 1))}>Previous</button><button className="btn-secondary" type="button" disabled={loading || page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Next</button></div></div>
        </section>
      </div>
      <section className="card min-h-64"><div className="card-header"><h2 className="font-semibold">Issue lifecycle</h2></div>{!selected ? <div className="card-body text-sm text-slate-500">Select an issue to review its status, history, and corrective actions.</div> : <div className="card-body space-y-5">
        <div><div className="flex flex-wrap items-center gap-2"><StatusBadge value={selected.status} /><span className="text-xs text-slate-500">{selected.referenceNumber}</span></div><h3 className="mt-2 text-lg font-semibold">{selected.description}</h3><p className="mt-1 text-xs text-slate-500">{selected.task?.title || 'Task'} · {selected.type} · {selected.severity} · SLA {selected.slaDueAt ? new Date(selected.slaDueAt).toLocaleString() : 'not configured'}</p></div>
        {canReview(user?.role) && selected.status !== 'closed' && <div className="rounded-lg border border-slate-200 p-3"><label className="block text-xs font-semibold text-slate-600">Decision note / reason<textarea className="input mt-1 min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} /></label><div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]"><label className="text-xs font-semibold text-slate-600">Assign to an authorized reviewer<select className="input mt-1" value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}><option value="">Select reviewer</option>{assignees.map((candidate) => <option key={candidate._id} value={candidate._id}>{candidate.name} · {candidate.role}</option>)}</select></label><label className="text-xs font-semibold text-slate-600">Reviewer deadline<input type="date" className="input mt-1" value={assignDeadline} onChange={(event) => setAssignDeadline(event.target.value)} /></label><button type="button" className="btn-secondary self-end" disabled={busy || !assigneeId || !assignDeadline || selected.status === 'closed'} onClick={() => assignIssue(selected)}>Assign issue</button></div>
          <div className="mt-3 flex flex-wrap gap-2">{['Officer', 'Admin'].includes(user?.role) && <button type="button" className="btn-primary" disabled={busy || selected.status === 'closed'} onClick={() => resolveIssue(selected)}>Resolve issue</button>}</div>
          <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); addComment(selected); }}><input className="input min-w-0 flex-1" maxLength={2000} value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Add a comment to the timeline" aria-label="Issue comment" /><button type="submit" className="btn-secondary" disabled={busy || !commentText.trim()}>Add comment</button></form><div className="mt-3 flex flex-wrap gap-2">{['open', 'escalated'].includes(selected.status) && <button className="btn-secondary" disabled={busy} onClick={() => escalate(selected)}>Escalate</button>}{['open', 'escalated', 'corrective_action'].includes(selected.status) && <button className="btn-primary" disabled={busy || !actionDraft.description.trim()} onClick={() => assignAction(selected)}>Assign corrective action</button>}</div><div className="mt-3 grid gap-2 sm:grid-cols-[1fr_180px]"><input className="input" placeholder="Corrective action description" value={actionDraft.description} onChange={(e) => setActionDraft({ ...actionDraft, description: e.target.value })} /><input className="input" type="date" aria-label="Corrective action deadline" value={actionDraft.deadline} onChange={(e) => setActionDraft({ ...actionDraft, deadline: e.target.value })} /></div></div>}
        {canReview(user?.role) && <section><h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Evidence review</h4>{evidence.length ? evidence.map((item) => <div key={item._id} className="mb-2 rounded-lg border border-slate-200 p-3"><div className="flex justify-between gap-2"><span className="text-sm font-medium">{item.originalName || 'Evidence record'}</span><StatusBadge value={item.status} /></div>{item.discrepancyFlag?.active && <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">Discrepancy flagged: {item.discrepancyFlag.reason}</p>}{item.status === 'submitted' && <div className="mt-2 flex flex-wrap gap-2"><button className="btn-secondary" disabled={busy} onClick={() => decideEvidence(item, 'validated')}>Validate</button><button className="btn-secondary" disabled={busy || !reason.trim()} onClick={() => decideEvidence(item, 'rejected')}>Reject with reason</button><button className="btn-secondary" disabled={busy || !reason.trim() || item.discrepancyFlag?.active} onClick={() => flagDiscrepancy(item)}>Flag discrepancy</button></div>}{item.reviewHistory?.length > 0 && <ol className="mt-2 space-y-1 text-xs text-slate-500">{item.reviewHistory.map((entry, index) => <li key={`${entry.action}-${index}`}>{entry.action} · {entry.by?.name || 'reviewer'} · {new Date(entry.at).toLocaleString()}{entry.reason ? ` · ${entry.reason}` : ''}</li>)}</ol>}</div>) : <p className="text-sm text-slate-500">No evidence records.</p>}</section>}
        {actions.map((action) => <div className="rounded-lg border border-slate-200 p-3" key={action._id}><div className="flex items-center justify-between gap-2"><p className="font-semibold">Corrective action</p><StatusBadge value={action.status} /></div><p className="mt-1 text-sm">{action.description}</p><p className="text-xs text-slate-500">Assigned to {action.assignedTo?.name || 'task assignee'} · due {action.deadline ? new Date(action.deadline).toLocaleDateString() : 'not set'}</p>{['Worker', 'Supervisor', 'Admin'].includes(user?.role) && String(action.assignedTo?._id || action.assignedTo) === String(user?.id || user?._id) && ['assigned', 'rejected'].includes(action.status) && <div className="mt-3 space-y-2"><label className="block text-xs font-semibold">Corrective photo (JPG/PNG, max 5 MB)<input className="input mt-1" type="file" accept="image/jpeg,image/png" onChange={(e) => setCorrectiveFiles((prev) => ({ ...prev, [action._id]: e.target.files?.[0] }))} /></label><div className="grid gap-2 sm:grid-cols-2"><label className="text-xs font-semibold">Latitude (manual)<input className="input mt-1" type="number" min="-90" max="90" step="any" value={correctiveCoords[action._id]?.lat || ''} onChange={(e) => setCorrectiveCoords((prev) => ({ ...prev, [action._id]: { ...prev[action._id], lat: e.target.value } }))} /></label><label className="text-xs font-semibold">Longitude (manual)<input className="input mt-1" type="number" min="-180" max="180" step="any" value={correctiveCoords[action._id]?.lng || ''} onChange={(e) => setCorrectiveCoords((prev) => ({ ...prev, [action._id]: { ...prev[action._id], lng: e.target.value } }))} /></label></div><p className="text-xs text-amber-700">Coordinates entered manually are not represented as GPS-verified.</p><button className="btn-secondary" disabled={busy || !correctiveFiles[action._id]} onClick={() => uploadCorrectiveEvidence(action)}>Attach corrective evidence</button><div className="flex gap-2"><input className="input" placeholder="Progress note" value={progressNote} onChange={(e) => setProgressNote(e.target.value)} /><button className="btn-primary" disabled={busy || !action.evidence} onClick={() => submitAction(action)}>Submit progress</button></div></div>}{canReview(user?.role) && action.status === 'submitted' && <div className="mt-2 flex gap-2"><button className="btn-primary" disabled={busy} onClick={() => verifyAction(action, 'verified')}>Verify and close</button><button className="btn-secondary" disabled={busy || !reason.trim()} onClick={() => verifyAction(action, 'rework')}>Request rework</button></div>}</div>)}
        {!!selected.timeline?.length && <section><h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">History</h4><ol className="space-y-2">{selected.timeline.map((item, index) => <li key={`${item.status}-${index}`} className="border-l-2 border-slate-200 pl-3"><p className="text-xs font-semibold">{item.status} · {new Date(item.at).toLocaleString()}</p><p className="text-xs text-slate-500">{item.note}</p></li>)}</ol></section>}
      </div>}</section>
    </div>
  </div>;
}

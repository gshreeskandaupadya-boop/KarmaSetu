import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, MessageSquare, CheckCircle2 } from 'lucide-react';
import { issueService } from '../services/issueService';
import { taskService } from '../../../B/frontend/services/taskService';
import { userService } from '../../../A/frontend/services/userService';
import { useAuth } from '../../../A/frontend/contexts/AuthContext';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import { useToast } from '../../../A/frontend/contexts/ToastContext';
import {
  StatusChip,
  SlaChip,
  StageStepper,
  EvidenceGallery,
  Timeline,
  Skeleton,
  EmptyState,
  ErrorState,
  Modal,
  ConfirmDialog,
} from '../../../A/frontend/components/ui';
import { ISSUE_CATEGORIES, SEVERITIES } from '../../../A/frontend/services/shared/constants';
import { formatDayMonth, formatFullDateTime, relativeTime, toDatetimeLocal } from '../../../A/frontend/services/shared/format';

function issueStatusChip(st) {
  if (st === 'resolved') return { label: 'Resolved', tone: 'success' };
  if (st === 'verification') return { label: 'Verification', tone: 'info' };
  if (st === 'correction') return { label: 'In correction', tone: 'warning' };
  return { label: 'Open', tone: 'danger' };
}

export function IssuesListPage() {
  const { t } = useLang();
  const { dataTick } = useAppData();
  const { user } = useAuth();
  const toastApi = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') === 'grievances' ? 'grievances' : 'issues';
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [tasks, setTasks] = useState([]);

  const typeParam = tabParam === 'grievances' ? 'grievance' : 'issue';

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await issueService.listIssues({ type: typeParam });
      setIssues(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'Could not load records.');
    } finally {
      setLoading(false);
    }
  }, [typeParam]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  useEffect(() => {
    if (!newOpen) return;
    taskService.listTasks({}).then((list) => setTasks(Array.isArray(list) ? list : [])).catch(() => {});
  }, [newOpen]);

  const filtered = issues.filter((it) => {
    if (status && it.status !== status) return false;
    if (!q.trim()) return true;
    const needle = q.trim().toLowerCase();
    return [it.reference, it.category, it.title, it.reason, it.taskCode, it.assigneeName, it.village]
      .some((v) => String(v || '').toLowerCase().includes(needle));
  });

  const canCreate = user?.role === 'Officer' || user?.role === 'Supervisor';

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">Issues &amp; grievances</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">Issues are resolved only after their corrective action is verified.</p>
        </div>
        {canCreate && (
          <button type="button" className="btn-outline w-full md:w-auto" onClick={() => setNewOpen(true)}>
            + Raise {tabParam === 'grievances' ? 'grievance' : 'issue'}
          </button>
        )}
      </div>

      <div role="tablist" aria-label="Issue type" className="flex gap-2 border-b border-[#E1E6EA]">
        <button
          role="tab"
          type="button"
          aria-selected={tabParam === 'issues'}
          onClick={() => setSearchParams({ tab: 'issues' })}
          className={`min-h-[46px] border-b-2 px-4 text-sm font-semibold ${
            tabParam === 'issues' ? 'border-[#0F5E59] text-[#0F5E59]' : 'border-transparent text-muted hover:text-[#16212B]'
          }`}
        >
          Issues
        </button>
        <button
          role="tab"
          type="button"
          aria-selected={tabParam === 'grievances'}
          onClick={() => setSearchParams({ tab: 'grievances' })}
          className={`min-h-[46px] border-b-2 px-4 text-sm font-semibold ${
            tabParam === 'grievances' ? 'border-[#0F5E59] text-[#0F5E59]' : 'border-transparent text-muted hover:text-[#16212B]'
          }`}
        >
          Grievances
        </button>
      </div>

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label htmlFor="issues-search" className="label">Search</label>
          <input id="issues-search" className="input" placeholder="Reference, task code, category..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div>
          <label htmlFor="issues-status" className="label">Status</label>
          <select id="issues-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="open">Open</option>
            <option value="correction">In correction</option>
            <option value="verification">Verification</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      {loading ? (
        <Skeleton lines={4} />
      ) : filtered.length === 0 ? (
        <EmptyState title={tabParam === 'grievances' ? 'No grievances' : 'No issues found'} description={q || status ? 'Try changing your filters.' : 'Nothing is open in this list right now.'} />
      ) : (
        <>
          <div className="card hidden overflow-hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF1F3] bg-[#FAFBFC] text-xs font-semibold text-muted">
                <tr>
                  <th className="px-5 py-3">Reference</th>
                  <th className="px-3 py-3">Type / category</th>
                  <th className="px-3 py-3">Task</th>
                  <th className="px-3 py-3">Assignee</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3">SLA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4F6]">
                {filtered.map((it) => {
                  const chip = issueStatusChip(it.status);
                  return (
                    <tr key={it.id} className="hover:bg-[#FAFCFC]">
                      <td className="px-5 py-3.5">
                        <Link to={`/issues/${encodeURIComponent(it.reference || it.id)}`} className="font-bold text-[#0F5E59] hover:underline">
                          {it.reference}
                        </Link>
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="font-semibold text-[#16212B]">{it.category || it.title}</p>
                        <p className="text-xs text-muted">{it.village} · {it.severity}</p>
                      </td>
                      <td className="px-3 py-3.5 text-muted">{it.taskCode || '—'}</td>
                      <td className="px-3 py-3.5">{it.assigneeName || '—'}</td>
                      <td className="px-3 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusChip label={chip.label} tone={chip.tone} />
                          {it.isEscalated && <StatusChip label="Escalated" tone="danger" />}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        {it.status === 'resolved' ? <span className="text-xs text-muted">—</span> : <SlaChip task={it} sla={it.sla} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-2.5 lg:hidden">
            {filtered.map((it) => {
              const chip = issueStatusChip(it.status);
              return (
                <Link key={it.id} to={`/issues/${encodeURIComponent(it.reference || it.id)}`} className="card block p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#16212B]">{it.reference}</span>
                    <StatusChip label={chip.label} tone={chip.tone} />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#16212B]">{it.category || it.title}</p>
                  <p className="mt-1 text-xs text-muted">{it.taskCode ? `${it.taskCode} · ` : ''}{it.assigneeName || it.village}</p>
                  {it.isEscalated && <p className="mt-2"><StatusChip label="Escalated" tone="danger" /></p>}
                </Link>
              );
            })}
          </div>
        </>
      )}

      <CreateIssueModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        defaultType={tabParam === 'grievances' ? 'grievance' : 'issue'}
        tasks={tasks}
        onDone={(ref) => {
          load();
          toastApi.toast(`${ref} created.`, 'success');
        }}
      />
    </div>
  );
}

function CreateIssueModal({ open, onClose, defaultType = 'issue', tasks = [], onDone }) {
  const toastApi = useToast();
  const [kind, setKind] = useState(defaultType);
  const [taskCode, setTaskCode] = useState('');
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState(ISSUE_CATEGORIES[0]);
  const [severity, setSeverity] = useState('Medium');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setKind(defaultType);
      setTaskCode(tasks[0]?.code || '');
      setReason('');
      setCategory(ISSUE_CATEGORIES[0]);
      setSeverity('Medium');
      setErr('');
    }
  }, [open, defaultType, tasks]);

  const submit = async (e) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setErr('Please enter a clear reason (at least 3 characters).');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      const res =
        kind === 'grievance'
          ? await issueService.raiseGrievance({ taskId: taskCode || undefined, category, reason: reason.trim() })
          : await issueService.createIssue({ taskId: taskCode || undefined, category, reason: reason.trim(), severity });
      onClose();
      if (onDone) onDone(res?.issue?.reference || 'Record');
    } catch (error) {
      setErr(error?.message || 'Could not create record.');
      toastApi.toast(error?.message || 'Could not create record.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? undefined : onClose} variant="sheet">
      <div className="max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:p-6 md:max-w-[520px] md:rounded-2xl" role="dialog" aria-modal="true" aria-label="Raise issue or grievance">
        <h3 className="text-lg font-bold text-[#16212B]">Raise issue or grievance</h3>
        <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
          <div>
            <label htmlFor="ci-kind" className="label">Type</label>
            <select id="ci-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="issue">Issue (linked to task)</option>
              <option value="grievance">Grievance (worker blocker / shortage)</option>
            </select>
          </div>
          <div>
            <label htmlFor="ci-task" className="label">Task</label>
            <select id="ci-task" className="input" value={taskCode} onChange={(e) => setTaskCode(e.target.value)}>
              {tasks.map((t) => <option key={t.id} value={t.code}>{t.code} · {t.title}</option>)}
              {!tasks.length && <option value="">Current open tasks</option>}
            </select>
          </div>
          <div>
            <label htmlFor="ci-cat" className="label">Category</label>
            <select id="ci-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {ISSUE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {kind === 'issue' && (
            <div>
              <label htmlFor="ci-sev" className="label">Severity</label>
              <select id="ci-sev" className="input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="ci-reason" className="label">Reason</label>
            <textarea id="ci-reason" className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {err && <p className="field-error">{err}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" className="btn-outline flex-1" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary flex-1" disabled={saving}>{saving ? 'Saving…' : 'Create'}</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

export function IssueDetailPage() {
  const params = useParams();
  const ref = decodeURIComponent(params.issueRef || params.ref || params.id || '');
  const { user } = useAuth();
  const { t } = useLang();
  const { dataTick } = useAppData();
  const toastApi = useToast();

  const [data, setData] = useState(null);
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [assigneeId, setAssigneeId] = useState('');
  const [deadline, setDeadline] = useState('');
  const [reassignNote, setReassignNote] = useState('');
  const [reassignErr, setReassignErr] = useState('');
  const [reassigning, setReassigning] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentErr, setCommentErr] = useState('');
  const [commenting, setCommenting] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolveErr, setResolveErr] = useState('');

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await issueService.getIssue(ref);
      setData(res);
      setAssigneeId(res?.issue?.assigneeId || '');
      if (res?.issue?.slaDueAt) {
        setDeadline(toDatetimeLocal(new Date(res.issue.slaDueAt)));
      } else {
        setDeadline(toDatetimeLocal(new Date(Date.now() + 48 * 3600000)));
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [ref]);

  useEffect(() => {
    setLoading(true);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, dataTick]);

  useEffect(() => {
    if (user?.role === 'Worker' || user?.role === 'Admin') return;
    userService.listUsers({}).then((list) => {
      setPeople((Array.isArray(list) ? list : []).filter((u) => (u.role === 'Worker' || u.role === 'Supervisor') && u.isActive !== false));
    }).catch(() => {});
  }, [user?.role]);

  if (loading) return <Skeleton lines={4} />;
  if (error) {
    const status = error?.status || 500;
    return (
      <div className="space-y-4">
        <ErrorState title={status === 403 ? 'Access not allowed' : status === 404 ? 'Not found' : 'Could not load issue'} message={error?.message || 'Could not load issue.'} onRetry={load} />
        <Link to={user?.role === 'Worker' ? '/worker' : '/issues'} className="btn-primary">{user?.role === 'Worker' ? 'Back to my tasks' : 'Back to issues'}</Link>
      </div>
    );
  }

  const issue = data?.issue || {};
  const chip = issueStatusChip(issue.status);
  const canManage = user?.role === 'Officer' || user?.role === 'Supervisor';
  const cas = data?.correctiveActions || [];
  const ca = data?.correctiveAction || cas[0] || null;
  const comments = Array.isArray(data?.comments) ? data.comments : issue?.comments || [];
  const showOverdueBanner = issue.status !== 'resolved' && (issue.isEscalated || issue.sla?.overdue || issue.sla?.tone === 'danger');

  const historyItems = (issue.history || []).map((h, i) => ({
    title: h.title || h.label,
    detail: h.detail || '',
    who: h.actorName || '',
    meta: h.at ? formatFullDateTime(h.at) : '',
    context: h.context || '',
    id: h.id || i,
  }));

  const handleReassign = async (e) => {
    e.preventDefault();
    setReassignErr('');
    if (!assigneeId) {
      setReassignErr('Please choose a person to assign this to.');
      return;
    }
    setReassigning(true);
    try {
      const body = {
        assigneeId,
        note: reassignNote,
      };
      if (deadline) {
        const d = new Date(deadline);
        if (!Number.isNaN(d.getTime())) body.deadlineAt = d.toISOString();
      }
      await issueService.reassignIssue(issue.reference || issue.id, body);
      toastApi.toast(`${issue.reference} reassigned.`, 'success');
      setReassignNote('');
      load();
    } catch (err) {
      setReassignErr(err?.message || 'Could not reassign.');
    } finally {
      setReassigning(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    setCommentErr('');
    if (!commentText.trim()) {
      setCommentErr('Write a comment first.');
      return;
    }
    setCommenting(true);
    try {
      await issueService.addComment(issue.reference || issue.id, commentText.trim());
      setCommentText('');
      load();
    } catch (err) {
      setCommentErr(err?.message || 'Could not add comment.');
    } finally {
      setCommenting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <Link to="/issues" className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5E59] hover:underline">
          <ChevronLeft size={15} /> {issue.reference}
        </Link>
        <div className="mt-1.5 flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{issue.reference} · {issue.category || issue.title || issue.reason}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {issue.severity && <StatusChip label={issue.severity} tone={issue.severity === 'High' ? 'danger' : issue.severity === 'Medium' ? 'warning' : 'info'} />}
            <StatusChip label={chip.label} tone={chip.tone} />
            {issue.isEscalated && issue.status !== 'resolved' && <StatusChip label={`Escalated to ${issue.escalationTarget || 'Officer'}`} tone="danger" />}
          </div>
        </div>
        <p className="mt-1 text-xs text-muted">
          {issue.taskCode && <>Task {issue.taskCode} · </>}{issue.village} · Raised by {issue.raisedByName || 'Supervisor'} · {relativeTime(issue.createdAt)}
        </p>
      </div>

      {showOverdueBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FBE7E6] px-4 py-3 text-sm font-semibold text-[#B3261E]">
          <span className="flex items-center gap-2"><AlertTriangle size={17} /> Correction time limit missed</span>
          <span>{issue.sla?.overdue ? issue.sla.text : issue.sla?.text || 'Overdue'}</span>
        </div>
      )}

      {resolveErr && (
        <div role="alert" className="rounded-xl border border-[#E7BDBB] bg-[#FBE7E6] px-4 py-3 text-sm font-medium text-[#B3261E]">
          {resolveErr}
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <div className="card p-5">
            <h2 className="text-base font-bold text-[#16212B]">Issue details</h2>
            <p className="mt-2 text-sm font-medium text-[#16212B]">{issue.reason || issue.description || issue.title}</p>
            {issue.instruction && (
              <p className="mt-2 rounded-lg bg-[#F5F7F8] p-3 text-xs text-[#16212B]"><span className="font-semibold">Instruction: </span>{issue.instruction}</p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div><p className="text-muted">Assigned to</p><p className="mt-0.5 font-semibold text-[#16212B]">{issue.assigneeName || '—'}</p></div>
              <div><p className="text-muted">Due</p><p className="mt-0.5 font-semibold text-[#16212B]">{issue.slaDueAt ? formatDayMonth(issue.slaDueAt) : '—'}</p></div>
              <div><p className="text-muted">Time left</p><p className="mt-0.5 font-semibold text-[#16212B]">{issue.status === 'resolved' ? 'Resolved' : issue.sla?.text || '—'}</p></div>
            </div>
          </div>

          {ca && (
            <div className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#16212B]">Corrective action {ca.code}</h2>
                <StatusChip label={ca.statusLabel || (ca.status === 'verified' ? 'Verified' : ca.status === 'submitted' ? 'Verification' : 'Pending')} tone={ca.status === 'verified' ? 'success' : ca.status === 'submitted' ? 'info' : 'warning'} />
              </div>
              <p className="mt-1 text-xs text-muted">{ca.assigneeName || issue.assigneeName} · target {ca.deadlineAt ? formatFullDateTime(ca.deadlineAt) : 'set by supervisor'}</p>
              <p className="mt-3 text-sm text-[#16212B]">{ca.instruction || 'Complete the correction and upload new evidence.'}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}`} className="btn-outline text-xs">Open corrective action</Link>
                {user?.role === 'Supervisor' && ca.status === 'submitted' && (
                  <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}/verify`} className="btn-primary text-xs">Verify correction</Link>
                )}
              </div>
            </div>
          )}

          {((data?.beforeEvidence || []).length > 0 || (data?.afterEvidence || []).length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="card p-4">
                <p className="mb-3 text-sm font-bold text-[#16212B]">Before</p>
                <EvidenceGallery items={data.beforeEvidence || []} columns={1} />
              </div>
              <div className="card p-4">
                <p className="mb-3 text-sm font-bold text-[#16212B]">After</p>
                <EvidenceGallery items={data.afterEvidence || []} columns={1} />
              </div>
            </div>
          )}

          {issue.taskId && issue.taskStage && (
            <div className="card p-5">
              <p className="mb-3 text-sm font-bold text-[#16212B]">Task {issue.taskCode || ''} stage</p>
              <StageStepper stage={issue.taskStage} />
            </div>
          )}

          <div className="card p-5">
            <h2 className="mb-4 text-base font-bold text-[#16212B]">History</h2>
            <Timeline items={historyItems} />
          </div>
        </div>

        <div className="space-y-5">
          {canManage && issue.status !== 'resolved' && (
            <div className="card space-y-3 p-5">
              <h2 className="text-base font-bold text-[#16212B]">Reassign with new deadline</h2>
              <form onSubmit={handleReassign} className="space-y-3" noValidate>
                <div>
                  <label htmlFor="issue-assignee" className="label">Assigned to</label>
                  <select id="issue-assignee" className="input" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                    <option value="">Select person</option>
                    {assigneeId && !people.some((p) => p.id === assigneeId) && (
                      <option value={assigneeId}>{issue.assigneeName || 'Current assignee'}</option>
                    )}
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.role})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="issue-deadline" className="label">New deadline</label>
                  <input id="issue-deadline" type="datetime-local" className="input" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="issue-reassign-note" className="label">Note (optional)</label>
                  <input id="issue-reassign-note" type="text" className="input" value={reassignNote} onChange={(e) => setReassignNote(e.target.value)} placeholder="Instructions for new deadline" />
                </div>
                {reassignErr && <p className="field-error">{reassignErr}</p>}
                <button type="submit" className="btn-primary w-full text-xs" disabled={reassigning}>
                  {reassigning ? 'Reassigning…' : 'Reassign with new deadline'}
                </button>
              </form>
            </div>
          )}

          <div className="card p-5">
            <h2 className="text-base font-bold text-[#16212B]">Comments</h2>
            <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
              {!comments.length && <p className="text-xs text-muted">No comments yet.</p>}
              {comments.map((c, i) => (
                <div key={c.id || i} className="rounded-lg bg-[#F8FAFB] p-2.5 text-xs">
                  <p className="font-semibold text-[#16212B]">{c.authorName || c.byName || c.userName || 'User'}</p>
                  <p className="mt-0.5 text-[#16212B] break-words">{c.text || c.body}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{c.createdAt || c.at ? formatFullDateTime(c.createdAt || c.at) : ''}</p>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddComment} className="mt-3 space-y-2" noValidate>
              <label htmlFor="issue-comment" className="label">Comment</label>
              <textarea id="issue-comment" className="input" rows={2} value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Write an update..." />
              {commentErr && <p className="field-error">{commentErr}</p>}
              <button type="submit" className="btn-outline w-full text-xs" disabled={commenting}>
                <MessageSquare size={15} /> {commenting ? 'Posting…' : 'Add comment'}
              </button>
            </form>
          </div>

          {canManage && issue.status !== 'resolved' && (
            <button type="button" className="btn-primary w-full" onClick={() => { setResolveErr(''); setResolveOpen(true); }}>
              <CheckCircle2 size={17} /> Resolve
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        title={`Resolve ${issue.reference}?`}
        message={issue.type === 'grievance' ? 'Confirm this grievance is resolved.' : 'Issues can be resolved once linked corrective actions are verified.'}
        confirmText="Resolve"
        cancelText={t('cancel')}
        onConfirm={async () => {
          try {
            await issueService.resolveIssue(issue.reference || issue.id, { note: 'Verified on site.' });
            setResolveOpen(false);
            setResolveErr('');
            toastApi.toast(`${issue.reference} resolved.`, 'success');
            load();
          } catch (err) {
            setResolveOpen(false);
            setResolveErr(err?.message || 'Cannot resolve issue yet.');
          }
        }}
      />
    </div>
  );
}

export function CorrectiveActionsPage() {
  const { dataTick } = useAppData();
  const { user } = useAuth();
  const { t } = useLang();
  const [searchParams] = useSearchParams();
  const taskFilter = searchParams.get('task') || '';
  const [cas, setCas] = useState([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await issueService.listCorrectiveActions({ status: status || undefined });
      const arr = Array.isArray(list) ? list : [];
      setCas(taskFilter ? arr.filter((ca) => ca.taskCode === taskFilter || ca.taskId === taskFilter) : arr);
    } catch (err) {
      setError(err?.message || 'Could not load corrective actions.');
    } finally {
      setLoading(false);
    }
  }, [status, taskFilter]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  const caStatusChip = (s) =>
    s === 'verified' ? 'success' : s === 'submitted' ? 'info' : 'warning';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('correctiveActions')}</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">Corrective actions follow a rejected task or an open issue.</p>
        </div>
        <div className="w-full sm:w-56">
          <label htmlFor="ca-status" className="label">Status</label>
          <select id="ca-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            <option value="assigned">Pending</option>
            <option value="submitted">Verification</option>
            <option value="verified">Verified</option>
          </select>
        </div>
      </div>

      {taskFilter && <p className="text-xs text-muted">Filtered by task <span className="font-bold">{taskFilter}</span></p>}
      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={4} />
      ) : !cas.length ? (
        <EmptyState title="No corrective actions" description="Corrective actions created on rejection appear here." />
      ) : (
        <div className="space-y-3 lg:space-y-0">
          <div className="card hidden overflow-hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF1F3] bg-[#FAFBFC] text-xs font-semibold text-muted">
                <tr>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-3 py-3">Instruction</th>
                  <th className="px-3 py-3">Task</th>
                  <th className="px-3 py-3">Assignee</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3">Deadline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4F6]">
                {cas.map((ca) => (
                  <tr key={ca.id} className="hover:bg-[#FAFCFC]">
                    <td className="px-5 py-3.5">
                      <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}`} className="font-bold text-[#0F5E59] hover:underline">{ca.code}</Link>
                    </td>
                    <td className="max-w-xs px-3 py-3.5 text-xs text-[#16212B]">{ca.instruction}</td>
                    <td className="px-3 py-3.5 text-xs">{ca.taskCode}</td>
                    <td className="px-3 py-3.5 text-xs">{ca.assigneeName}</td>
                    <td className="px-3 py-3.5"><StatusChip label={ca.statusLabel} tone={caStatusChip(ca.status)} /></td>
                    <td className="px-5 py-3.5 text-xs">{ca.status === 'verified' ? 'Verified' : ca.sla?.text || formatDayMonth(ca.deadlineAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-2.5 lg:hidden">
            {cas.map((ca) => (
              <Link key={ca.id} to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}`} className="card block p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#16212B]">{ca.code}</span>
                  <StatusChip label={ca.statusLabel} tone={caStatusChip(ca.status)} />
                </div>
                <p className="mt-1 text-xs text-[#16212B]">{ca.instruction}</p>
                <p className="mt-1 text-[11px] text-muted">{ca.taskCode} · {ca.assigneeName}</p>
              </Link>
            ))}
          </div>
          {user?.role === 'Supervisor' && cas.some((ca) => ca.status === 'submitted') && (
            <p className="pt-1 text-xs text-muted">Open an item marked <span className="font-semibold">Verification</span> to review before and after evidence.</p>
          )}
        </div>
      )}
    </div>
  );
}

export function CorrectiveActionDetailPage() {
  const params = useParams();
  const ref = decodeURIComponent(params.id || params.caId || params.ref || '');
  const { user } = useAuth();
  const { dataTick } = useAppData();
  const { t } = useLang();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    issueService.getCorrectiveAction(ref)
      .then((res) => { if (!cancelled) setData(res); })
      .catch((err) => { if (!cancelled) setError(err); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [ref, dataTick]);

  if (loading) return <Skeleton lines={3} />;
  if (error) return <ErrorState message={error?.message || 'Could not load corrective action.'} />;

  const ca = data?.correctiveAction || {};
  const issue = data?.issue;
  const task = data?.task;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs text-muted"><Link to="/corrective-actions" className="hover:underline">{t('correctiveActions')}</Link> / {ca.code}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{ca.code}</h1>
          <StatusChip label={ca.statusLabel || ca.status} tone={ca.status === 'verified' ? 'success' : ca.status === 'submitted' ? 'info' : 'warning'} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card space-y-3 p-5 lg:col-span-2">
          <h2 className="text-base font-bold text-[#16212B]">Instruction</h2>
          <p className="text-sm text-[#16212B]">{ca.instruction}</p>
          <div className="grid grid-cols-2 gap-3 pt-2 text-xs text-muted">
            <div><p>Assigned to</p><p className="mt-0.5 font-semibold text-[#16212B]">{ca.assigneeName}</p></div>
            <div><p>Deadline</p><p className="mt-0.5 font-semibold text-[#16212B]">{formatFullDateTime(ca.deadlineAt)}</p></div>
          </div>
        </div>
        <div className="card space-y-3 p-5">
          {issue && (
            <Link to={`/issues/${encodeURIComponent(issue.reference || issue.id)}`} className="btn-outline w-full text-xs">
              Open issue {issue.reference}
            </Link>
          )}
          {task && user?.role !== 'Worker' && (
            <Link to={`/tasks/${encodeURIComponent(task.code || task.id)}`} className="btn-outline w-full text-xs">
              Open task {task.code}
            </Link>
          )}
          {user?.role === 'Supervisor' && (ca.status === 'submitted' || task?.stage === 'verification') && (
            <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}/verify`} className="btn-primary w-full text-xs">
              Verify correction {ca.code}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

async function resolveTaskIdForRef(rawRef) {
  const s = String(rawRef || '').trim();
  const upper = s.toUpperCase();
  if (upper.startsWith('CA-') || s.startsWith('ca_')) {
    const res = await issueService.getCorrectiveAction(s);
    const tId = res?.task?.id || res?.correctiveAction?.taskId;
    return { taskId: tId, caCode: res?.correctiveAction?.code || s };
  }
  if (upper.startsWith('ISS-') || upper.startsWith('GR-') || s.startsWith('iss_')) {
    const res = await issueService.getIssue(s);
    const tId = res?.task?.id || res?.issue?.taskId;
    return { taskId: tId, caCode: res?.correctiveAction?.code || '' };
  }
  return { taskId: s, caCode: '' };
}

export function VerifyCorrectionPage() {
  const params = useParams();
  const rawRef = decodeURIComponent(params.id || params.taskId || params.ref || params.code || '');
  const { t } = useLang();
  const { dataTick } = useAppData();
  const toastApi = useToast();
  const navigate = useNavigate();

  const [ver, setVer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [checks, setChecks] = useState({ defectFixed: false, evidencePresent: false, noOtherOpenIssue: false });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectErr, setRejectErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { taskId, caCode } = await resolveTaskIdForRef(rawRef);
      const v = await taskService.getVerification(taskId);
      setVer({ ...v, __routeCaCode: caCode });
      setChecks({ defectFixed: false, evidencePresent: false, noOtherOpenIssue: false });
      setFormErr('');
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [rawRef]);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  if (loading) return <Skeleton lines={4} />;
  if (error || !ver?.task) {
    return (
      <div className="space-y-4">
        <ErrorState message={error?.message || 'Could not load verification.'} onRetry={load} />
        <Link to="/supervisor" className="btn-outline">Back to my queue</Link>
      </div>
    );
  }

  const task = ver.task;
  const ca = ver.correctiveAction;
  const caCode = ca?.code || ver.__routeCaCode || task.code;
  const allChecked = Boolean(checks.defectFixed && checks.evidencePresent && checks.noOtherOpenIssue);
  const canVerify = Boolean(ver.canVerify);

  const handleVerify = async () => {
    setFormErr('');
    if (!allChecked) {
      setFormErr('Tick all three checks before verifying.');
      return;
    }
    setBusy(true);
    try {
      await taskService.verifyCorrection(task.code, {
        checks: {
          defectFixed: Boolean(checks.defectFixed),
          evidencePresent: Boolean(checks.evidencePresent),
          noOtherOpenIssue: Boolean(checks.noOtherOpenIssue),
        },
        note,
      });
      toastApi.toast(`Correction ${caCode} verified — issue resolved.`, 'success');
      load();
      if (caCode && caCode !== task.code) {
        // Stay on current route; reload refreshes disabled state cleanly.
      }
    } catch (err) {
      const msg = err?.message || 'Could not verify correction.';
      setFormErr(msg);
      toastApi.toast(msg, 'error');
      load();
    } finally {
      setBusy(false);
    }
  };

  const handleRejectAgain = async (e) => {
    e.preventDefault();
    setRejectErr('');
    if (!String(rejectReason).trim() || String(rejectReason).trim().length < 3) {
      setRejectErr('Reason is required');
      return;
    }
    setBusy(true);
    try {
      await taskService.rejectAgain(task.code, { reason: rejectReason.trim() });
      toastApi.toast(`${task.code} sent back to Correction.`, 'success');
      setRejectOpen(false);
      setRejectReason('');
      navigate(`/tasks/${encodeURIComponent(task.code)}`);
    } catch (err) {
      setRejectErr(err?.message || 'Could not reject correction.');
    } finally {
      setBusy(false);
    }
  };

  const selfText =
    ver.selfVerificationBlocked || ver.isSelf
      ? 'You cannot verify your own correction.'
      : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">Verify correction {caCode}</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">{task.code} · compare before and after</p>
          {ver.issue && (
            <p className="mt-1 text-xs text-muted">
              Linked issue <Link to={`/issues/${encodeURIComponent(ver.issue.reference || ver.issue.id)}`} className="font-semibold text-[#0F5E59] hover:underline">{ver.issue.reference}</Link>
              {ver.submitterName ? ` · submitted by ${ver.submitterName}` : ''}
            </p>
          )}
        </div>
        <StatusChip label={task.stageLabel} stage="verification" />
      </div>

      <div className="card p-4">
        <StageStepper stage={task.stage} verificationPassed={task.verificationPassed} />
      </div>

      {!canVerify && ver.blockedReason && (
        <div className="rounded-xl border border-[#F0D9A8] bg-[#FEF3DC] px-4 py-3 text-xs font-semibold text-[#9A5B00]" data-testid="verify-blocked-banner">
          {selfText || ver.blockedReason}
        </div>
      )}

      <div className="grid grid-cols-2 items-stretch gap-2.5 sm:gap-5">
        <div className="card min-w-0 p-3 sm:p-5">
          <div className="mb-3 flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-bold text-[#16212B] sm:text-base">Before</h2>
            <StatusChip label="Rejected" tone="danger" />
          </div>
          <EvidenceGallery items={ver.beforeEvidence || []} columns={1} compact emptyText="No before photos recorded." />
        </div>

        <div className="card min-w-0 p-3 sm:p-5">
          <div className="mb-3 flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-bold text-[#16212B] sm:text-base">After</h2>
            <StatusChip label="New evidence" tone="success" />
          </div>
          <EvidenceGallery items={ver.afterEvidence || []} columns={1} compact emptyText="Waiting for new correction photos." />
        </div>
      </div>

      <p className="text-xs text-muted">Location is device-reported. Before photos were rejected by your review.</p>

      <div className="card p-4 sm:p-5">
        <h2 className="text-base font-bold text-[#16212B]">Verification checks</h2>
        <div className="mt-3 space-y-3">
          {[
            { key: 'defectFixed', label: 'Defect fixed' },
            { key: 'evidencePresent', label: 'Required evidence present' },
            { key: 'noOtherOpenIssue', label: 'No other open issue' },
          ].map((c) => (
            <label key={c.key} className="flex min-h-[44px] cursor-pointer items-start gap-3 text-sm font-medium text-[#16212B]">
              <input
                type="checkbox"
                name={c.key}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#0F5E59]"
                checked={Boolean(checks[c.key])}
                disabled={!canVerify}
                onChange={(e) => setChecks((prev) => ({ ...prev, [c.key]: e.target.checked }))}
              />
              <span>{c.label}</span>
            </label>
          ))}
        </div>
        {ver.otherOpenIssues?.length > 0 && (
          <p className="mt-2 text-xs font-medium text-[#B3261E]">
            Open issues on this task: {ver.otherOpenIssues.map((o) => o.reference).join(', ')}
          </p>
        )}

        <div className="mt-4">
          <label htmlFor="verify-note" className="label">Note (optional)</label>
          <input id="verify-note" className="input" placeholder="Verification note..." value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        {formErr && <p role="alert" className="mt-3 rounded-lg bg-[#FBE7E6] px-3 py-2 text-xs font-semibold text-[#B3261E]">{formErr}</p>}

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            className="btn-primary w-full"
            disabled={!allChecked || !canVerify || busy}
            onClick={handleVerify}
          >
            {busy ? 'Saving…' : 'Verify correction'}
          </button>
          <button
            type="button"
            className="btn-danger-outline w-full"
            disabled={!canVerify || busy}
            onClick={() => { setRejectErr(''); setRejectOpen(true); }}
          >
            Reject again
          </button>
        </div>

        {task.verificationPassed && task.stage === 'verification' && (
          <p className="mt-3 text-center text-xs font-semibold text-[#1F7A4D]">
            ✓ Correction verified — Officer Priya Sharma can now close {task.code}.
          </p>
        )}
      </div>

      <Modal open={rejectOpen} onClose={busy ? undefined : () => setRejectOpen(false)} variant="sheet">
        <div className="w-full max-w-full rounded-t-2xl bg-white p-5 sm:p-6 md:max-w-md md:rounded-2xl" role="dialog" aria-modal="true" aria-label="Reject again">
          <h3 className="text-lg font-bold text-[#16212B]">Reject again</h3>
          <p className="mt-1 text-xs text-muted">{task.code} will go back to Correction.</p>
          <form onSubmit={handleRejectAgain} className="mt-4 space-y-4" noValidate>
            <div>
              <label htmlFor="reject-again-reason" className="label">Reason (required)</label>
              <textarea id="reject-again-reason" className={`input ${rejectErr ? 'input-error' : ''}`} rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
              {rejectErr && <p role="alert" className="field-error">{rejectErr}</p>}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button type="button" className="btn-outline" onClick={() => setRejectOpen(false)} disabled={busy}>{t('cancel')}</button>
              <button type="submit" className="btn-danger" disabled={busy}>{busy ? 'Saving…' : 'Reject again'}</button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}

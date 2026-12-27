import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, MessageSquare, CheckCircle2 } from 'lucide-react';
import { issueService } from '../services/issueService';
import { taskService } from '../services/taskService';
import { userService } from '../services/userService';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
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
} from '../components/ui';
import { ISSUE_CATEGORIES, SEVERITIES } from '../services/shared/constants';
import { relativeTime, toDatetimeLocal } from '../services/shared/format';
import { LocalizedText } from '../components/LocalizedText';

function issueStatusChip(st, t, tStage) {
  if (st === 'resolved') return { label: t('resolved'), tone: 'success' };
  if (st === 'verification') return { label: tStage('verification', 'Verification'), tone: 'info' };
  if (st === 'correction') return { label: t('inCorrection'), tone: 'warning' };
  return { label: t('open'), tone: 'danger' };
}

export function IssuesListPage() {
  const { t, tStage, tVillage, tSeverity, tCategory, tSla, tMsg } = useLang();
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
      setError(tMsg(err?.message) || t('couldNotLoadData'));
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
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('issuesAndGrievances')}</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">{t('issuesResolvedNote')}</p>
        </div>
        {canCreate && (
          <button type="button" className="btn-outline w-full md:w-auto" onClick={() => setNewOpen(true)}>
            {t('raisePrefix', { kind: tabParam === 'grievances' ? t('grievanceKindSingular') : t('issueKindSingular') })}
          </button>
        )}
      </div>

      <div role="tablist" aria-label={t('typeLabel')} className="flex gap-2 border-b border-[#E1E6EA]">
        <button
          role="tab"
          type="button"
          aria-selected={tabParam === 'issues'}
          onClick={() => setSearchParams({ tab: 'issues' })}
          className={`min-h-[46px] border-b-2 px-4 text-sm font-semibold ${
            tabParam === 'issues' ? 'border-[#0F5E59] text-[#0F5E59]' : 'border-transparent text-muted hover:text-[#16212B]'
          }`}
        >
          {t('issues')}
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
          {t('grievances')}
        </button>
      </div>

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label htmlFor="issues-search" className="label">{t('search')}</label>
          <input id="issues-search" className="input" placeholder={t('searchIssuesPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div>
          <label htmlFor="issues-status" className="label">{t('status')}</label>
          <select id="issues-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('allStatuses')}</option>
            <option value="open">{t('open')}</option>
            <option value="correction">{t('inCorrection')}</option>
            <option value="verification">{tStage('verification', 'Verification')}</option>
            <option value="resolved">{t('resolved')}</option>
          </select>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      {loading ? (
        <Skeleton lines={4} />
      ) : filtered.length === 0 ? (
        <EmptyState title={tabParam === 'grievances' ? t('noGrievances') : t('noIssuesFound')} description={q || status ? t('tryChangingFilters') : t('nothingOpenInList')} />
      ) : (
        <>
          <div className="card hidden overflow-hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF1F3] bg-[#FAFBFC] text-xs font-semibold text-muted">
                <tr>
                  <th className="px-5 py-3">{t('referenceCol')}</th>
                  <th className="px-3 py-3">{t('typeCategoryCol')}</th>
                  <th className="px-3 py-3">{t('taskCol')}</th>
                  <th className="px-3 py-3">{t('assigneeCol')}</th>
                  <th className="px-3 py-3">{t('status')}</th>
                  <th className="px-5 py-3">{t('sla')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4F6]">
                {filtered.map((it) => {
                  const chip = issueStatusChip(it.status, t, tStage);
                  return (
                    <tr key={it.id} className="hover:bg-[#FAFCFC]">
                      <td className="px-5 py-3.5">
                        <Link to={`/issues/${encodeURIComponent(it.reference || it.id)}`} className="font-bold text-[#0F5E59] hover:underline">
                          {it.reference}
                        </Link>
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="font-semibold text-[#16212B]">{it.category ? tCategory(it.category, it.category) : it.title}</p>
                        <p className="text-xs text-muted">{tVillage(it.village, it.village)} · {tSeverity(it.severity, it.severity)}</p>
                      </td>
                      <td className="px-3 py-3.5 text-muted">{it.taskCode || '—'}</td>
                      <td className="px-3 py-3.5">{it.assigneeName || '—'}</td>
                      <td className="px-3 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusChip label={chip.label} tone={chip.tone} />
                          {it.isEscalated && <StatusChip label={t('escalated')} tone="danger" />}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        {it.status === 'resolved' ? <span className="text-xs text-muted">—</span> : <SlaChip task={it} sla={tSla(it.sla)} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-2.5 lg:hidden">
            {filtered.map((it) => {
              const chip = issueStatusChip(it.status, t, tStage);
              return (
                <Link key={it.id} to={`/issues/${encodeURIComponent(it.reference || it.id)}`} className="card block p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#16212B]">{it.reference}</span>
                    <StatusChip label={chip.label} tone={chip.tone} />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#16212B]">{it.category ? tCategory(it.category, it.category) : it.title}</p>
                  <p className="mt-1 text-xs text-muted">{it.taskCode ? `${it.taskCode} · ` : ''}{it.assigneeName || tVillage(it.village, it.village)}</p>
                  {it.isEscalated && <p className="mt-2"><StatusChip label={t('escalated')} tone="danger" /></p>}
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
          toastApi.toast(t('recordCreatedToast', { ref }), 'success');
        }}
      />
    </div>
  );
}

function CreateIssueModal({ open, onClose, defaultType = 'issue', tasks = [], onDone }) {
  const { t, tCategory, tSeverity, tMsg } = useLang();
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
      setErr(t('enterClearReasonErr'));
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
      if (onDone) onDone(res?.issue?.reference || t('defaultRecordLabel'));
    } catch (error) {
      const msg = tMsg(error?.message) || t('couldNotLoadData');
      setErr(msg);
      toastApi.toast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? undefined : onClose} variant="sheet">
      <div className="max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:p-6 md:max-w-[520px] md:rounded-2xl" role="dialog" aria-modal="true" aria-label={t('raiseIssueOrGrievance')}>
        <h3 className="text-lg font-bold text-[#16212B]">{t('raiseIssueOrGrievance')}</h3>
        <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
          <div>
            <label htmlFor="ci-kind" className="label">{t('typeLabel')}</label>
            <select id="ci-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="issue">{t('issueTypeOption')}</option>
              <option value="grievance">{t('grievanceTypeOption')}</option>
            </select>
          </div>
          <div>
            <label htmlFor="ci-task" className="label">{t('taskCol')}</label>
            <select id="ci-task" className="input" value={taskCode} onChange={(e) => setTaskCode(e.target.value)}>
              {tasks.map((tk) => <option key={tk.id} value={tk.code}>{tk.code} · {tk.title}</option>)}
              {!tasks.length && <option value="">{t('openTasks')}</option>}
            </select>
          </div>
          <div>
            <label htmlFor="ci-cat" className="label">{t('category')}</label>
            <select id="ci-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {ISSUE_CATEGORIES.map((c) => <option key={c} value={c}>{tCategory(c, c)}</option>)}
            </select>
          </div>
          {kind === 'issue' && (
            <div>
              <label htmlFor="ci-sev" className="label">{t('severity')}</label>
              <select id="ci-sev" className="input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                {SEVERITIES.map((s) => <option key={s} value={s}>{tSeverity(s, s)}</option>)}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="ci-reason" className="label">{t('reason')}</label>
            <textarea id="ci-reason" className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {err && <p className="field-error">{err}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" className="btn-outline flex-1" onClick={onClose}>{t('cancel')}</button>
            <button type="submit" className="btn-primary flex-1" disabled={saving}>{saving ? t('saving') : t('create')}</button>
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
  const { t, tStage, tRole, tVillage, tSeverity, tCategory, tSla, tRelTime, tDate, tMsg } = useLang();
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
        <ErrorState
          title={status === 403 ? t('accessNotAllowed') : status === 404 ? t('notFoundGenericTitle') : t('couldNotLoadData')}
          message={tMsg(error?.message) || t('couldNotLoadData')}
          onRetry={load}
        />
        <Link to={user?.role === 'Worker' ? '/worker' : '/issues'} className="btn-primary">{user?.role === 'Worker' ? t('backToMyTasks') : t('backToIssues')}</Link>
      </div>
    );
  }

  const issue = data?.issue || {};
  const chip = issueStatusChip(issue.status, t, tStage);
  const canManage = user?.role === 'Officer' || user?.role === 'Supervisor';
  const cas = data?.correctiveActions || [];
  const ca = data?.correctiveAction || cas[0] || null;
  const comments = Array.isArray(data?.comments) ? data.comments : issue?.comments || [];
  const showOverdueBanner = issue.status !== 'resolved' && (issue.isEscalated || issue.sla?.overdue || issue.sla?.tone === 'danger');

  const historyItems = (issue.history || []).map((h, i) => ({
    title: h.title || h.label,
    detail: h.detail || '',
    who: h.actorName || '',
    meta: h.at ? tDate(h.at, 'fullDateTime') : '',
    context: h.context || '',
    id: h.id || i,
  }));

  const handleReassign = async (e) => {
    e.preventDefault();
    setReassignErr('');
    if (!assigneeId) {
      setReassignErr(t('choosePersonAssignErr'));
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
      toastApi.toast(t('issueReassignedToast', { ref: issue.reference }), 'success');
      setReassignNote('');
      load();
    } catch (err) {
      setReassignErr(tMsg(err?.message) || t('couldNotLoadData'));
    } finally {
      setReassigning(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    setCommentErr('');
    if (!commentText.trim()) {
      setCommentErr(t('writeCommentFirstErr'));
      return;
    }
    setCommenting(true);
    try {
      await issueService.addComment(issue.reference || issue.id, commentText.trim());
      setCommentText('');
      load();
    } catch (err) {
      setCommentErr(tMsg(err?.message) || t('couldNotLoadData'));
    } finally {
      setCommenting(false);
    }
  };

  const slaDisplay = tSla(issue.sla);

  return (
    <div className="space-y-5">
      <div>
        <Link to="/issues" className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5E59] hover:underline">
          <ChevronLeft size={15} /> {issue.reference}
        </Link>
        <div className="mt-1.5 flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{issue.reference} · {issue.category ? tCategory(issue.category, issue.category) : (issue.title || issue.reason)}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {issue.severity && <StatusChip label={tSeverity(issue.severity, issue.severity)} tone={issue.severity === 'High' ? 'danger' : issue.severity === 'Medium' ? 'warning' : 'info'} />}
            <StatusChip label={chip.label} tone={chip.tone} />
            {issue.isEscalated && issue.status !== 'resolved' && <StatusChip label={t('escalatedTo', { target: tRole(issue.escalationTarget || 'Officer', issue.escalationTarget || 'Officer') })} tone="danger" />}
          </div>
        </div>
        <p className="mt-1 text-xs text-muted">
          {t('raisedByLine', {
            taskPart: issue.taskCode ? `${t('taskCol')} ${issue.taskCode} · ` : '',
            village: tVillage(issue.village, issue.village),
            name: issue.raisedByName || tRole('Supervisor', 'Supervisor'),
            time: tRelTime(relativeTime(issue.createdAt)),
          })}
        </p>
      </div>

      {showOverdueBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FBE7E6] px-4 py-3 text-sm font-semibold text-[#B3261E]">
          <span className="flex items-center gap-2"><AlertTriangle size={17} /> {t('correctionTimeLimitMissed')}</span>
          <span>{slaDisplay?.text || t('overdue')}</span>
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
            <h2 className="text-base font-bold text-[#16212B]">{t('issueDetails')}</h2>
            <p className="mt-2 text-sm font-medium text-[#16212B]"><LocalizedText record={issue} field={issue.reason ? 'reason' : issue.description ? 'description' : 'title'} value={issue.reason || issue.description || issue.title} /></p>
            {issue.instruction && (
              <p className="mt-2 rounded-lg bg-[#F5F7F8] p-3 text-xs text-[#16212B]"><span className="font-semibold">{t('instructionColon')} </span>{issue.instruction}</p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div><p className="text-muted">{t('assignedTo')}</p><p className="mt-0.5 font-semibold text-[#16212B]">{issue.assigneeName || '—'}</p></div>
              <div><p className="text-muted">{t('due')}</p><p className="mt-0.5 font-semibold text-[#16212B]">{issue.slaDueAt ? tDate(issue.slaDueAt, 'dayMonth') : '—'}</p></div>
              <div><p className="text-muted">{t('timeLeft')}</p><p className="mt-0.5 font-semibold text-[#16212B]">{issue.status === 'resolved' ? t('resolved') : slaDisplay?.text || '—'}</p></div>
            </div>
          </div>

          {ca && (
            <div className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#16212B]">{t('correctiveActionCode', { code: ca.code })}</h2>
                <StatusChip
                  label={ca.status === 'verified' ? t('verifiedTag') : ca.status === 'submitted' ? tStage('verification', 'Verification') : t('pending')}
                  tone={ca.status === 'verified' ? 'success' : ca.status === 'submitted' ? 'info' : 'warning'}
                />
              </div>
              <p className="mt-1 text-xs text-muted">
                {t('targetDeadlineMeta', {
                  name: ca.assigneeName || issue.assigneeName,
                  date: ca.deadlineAt ? tDate(ca.deadlineAt, 'fullDateTime') : t('setBySupervisor'),
                })}
              </p>
              <p className="mt-3 text-sm text-[#16212B]">{ca.instruction || t('defaultCaInstruction')}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}`} className="btn-outline text-xs">{t('openCorrectiveAction')}</Link>
                {user?.role === 'Supervisor' && ca.status === 'submitted' && (
                  <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}/verify`} className="btn-primary text-xs">{t('verifyCorrection')}</Link>
                )}
              </div>
            </div>
          )}

          {((data?.beforeEvidence || []).length > 0 || (data?.afterEvidence || []).length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="card p-4">
                <p className="mb-3 text-sm font-bold text-[#16212B]">{t('before')}</p>
                <EvidenceGallery items={data.beforeEvidence || []} columns={1} />
              </div>
              <div className="card p-4">
                <p className="mb-3 text-sm font-bold text-[#16212B]">{t('after')}</p>
                <EvidenceGallery items={data.afterEvidence || []} columns={1} />
              </div>
            </div>
          )}

          {issue.taskId && issue.taskStage && (
            <div className="card p-5">
              <p className="mb-3 text-sm font-bold text-[#16212B]">{t('taskStageHeading', { code: issue.taskCode || '' })}</p>
              <StageStepper stage={issue.taskStage} />
            </div>
          )}

          <div className="card p-5">
            <h2 className="mb-4 text-base font-bold text-[#16212B]">{t('history')}</h2>
            <Timeline items={historyItems} />
          </div>
        </div>

        <div className="space-y-5">
          {canManage && issue.status !== 'resolved' && (
            <div className="card space-y-3 p-5">
              <h2 className="text-base font-bold text-[#16212B]">{t('reassignWithNewDeadline')}</h2>
              <form onSubmit={handleReassign} className="space-y-3" noValidate>
                <div>
                  <label htmlFor="issue-assignee" className="label">{t('assignedTo')}</label>
                  <select id="issue-assignee" className="input" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                    <option value="">{t('selectPerson')}</option>
                    {assigneeId && !people.some((p) => p.id === assigneeId) && (
                      <option value={assigneeId}>{issue.assigneeName || t('assignedTo')}</option>
                    )}
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({tRole(p.role, p.role)})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="issue-deadline" className="label">{t('newDeadline')}</label>
                  <input id="issue-deadline" type="datetime-local" className="input" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="issue-reassign-note" className="label">{t('noteOptional')}</label>
                  <input id="issue-reassign-note" type="text" className="input" value={reassignNote} onChange={(e) => setReassignNote(e.target.value)} placeholder={t('instructionsNewDeadline')} />
                </div>
                {reassignErr && <p className="field-error">{reassignErr}</p>}
                <button type="submit" className="btn-primary w-full text-xs" disabled={reassigning}>
                  {reassigning ? t('reassigning') : t('reassignWithNewDeadline')}
                </button>
              </form>
            </div>
          )}

          <div className="card p-5">
            <h2 className="text-base font-bold text-[#16212B]">{t('comments')}</h2>
            <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
              {!comments.length && <p className="text-xs text-muted">{t('noCommentsYet')}</p>}
              {comments.map((c, i) => (
                <div key={c.id || i} className="rounded-lg bg-[#F8FAFB] p-2.5 text-xs">
                  <p className="font-semibold text-[#16212B]">{c.authorName || c.byName || c.userName || t('userCol')}</p>
                  <p className="mt-0.5 text-[#16212B] break-words">{c.text || c.body}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{c.createdAt || c.at ? tDate(c.createdAt || c.at, 'fullDateTime') : ''}</p>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddComment} className="mt-3 space-y-2" noValidate>
              <label htmlFor="issue-comment" className="label">{t('comment')}</label>
              <textarea id="issue-comment" className="input" rows={2} value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder={t('writeUpdatePlaceholder')} />
              {commentErr && <p className="field-error">{commentErr}</p>}
              <button type="submit" className="btn-outline w-full text-xs" disabled={commenting}>
                <MessageSquare size={15} /> {commenting ? t('posting') : t('addComment')}
              </button>
            </form>
          </div>

          {canManage && issue.status !== 'resolved' && (
            <button type="button" className="btn-primary w-full" onClick={() => { setResolveErr(''); setResolveOpen(true); }}>
              <CheckCircle2 size={17} /> {t('resolve')}
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        title={t('resolveQuestion', { ref: issue.reference })}
        message={issue.type === 'grievance' ? t('resolveGrievanceMsg') : t('resolveIssueMsg')}
        confirmText={t('resolve')}
        cancelText={t('cancel')}
        onConfirm={async () => {
          try {
            await issueService.resolveIssue(issue.reference || issue.id, { note: 'Verified on site.' });
            setResolveOpen(false);
            setResolveErr('');
            toastApi.toast(t('issueResolvedToast', { ref: issue.reference }), 'success');
            load();
          } catch (err) {
            setResolveOpen(false);
            setResolveErr(tMsg(err?.message) || t('couldNotLoadData'));
          }
        }}
      />
    </div>
  );
}

export function CorrectiveActionsPage() {
  const { dataTick } = useAppData();
  const { user } = useAuth();
  const { t, tStage, tSla, tDate, tMsg } = useLang();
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
      setError(tMsg(err?.message) || t('couldNotLoadData'));
    } finally {
      setLoading(false);
    }
  }, [status, taskFilter, t, tMsg]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  const caStatusChip = (s) =>
    s === 'verified' ? 'success' : s === 'submitted' ? 'info' : 'warning';
  const caStatusLabel = (s) =>
    s === 'verified' ? t('verifiedTag') : s === 'submitted' ? tStage('verification', 'Verification') : t('pending');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('correctiveActions')}</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">{t('correctiveActionsSubtitle')}</p>
        </div>
        <div className="w-full sm:w-56">
          <label htmlFor="ca-status" className="label">{t('status')}</label>
          <select id="ca-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('all')}</option>
            <option value="assigned">{t('pending')}</option>
            <option value="submitted">{tStage('verification', 'Verification')}</option>
            <option value="verified">{t('verifiedTag')}</option>
          </select>
        </div>
      </div>

      {taskFilter && <p className="text-xs text-muted">{t('filteredByTask')} <span className="font-bold">{taskFilter}</span></p>}
      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={4} />
      ) : !cas.length ? (
        <EmptyState title={t('noCasTitle')} description={t('noCasDesc')} />
      ) : (
        <div className="space-y-3 lg:space-y-0">
          <div className="card hidden overflow-hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF1F3] bg-[#FAFBFC] text-xs font-semibold text-muted">
                <tr>
                  <th className="px-5 py-3">{t('codeCol')}</th>
                  <th className="px-3 py-3">{t('instructionCol')}</th>
                  <th className="px-3 py-3">{t('taskCol')}</th>
                  <th className="px-3 py-3">{t('assigneeCol')}</th>
                  <th className="px-3 py-3">{t('status')}</th>
                  <th className="px-5 py-3">{t('deadlineCol')}</th>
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
                    <td className="px-3 py-3.5"><StatusChip label={caStatusLabel(ca.status)} tone={caStatusChip(ca.status)} /></td>
                    <td className="px-5 py-3.5 text-xs">{ca.status === 'verified' ? t('verifiedTag') : tSla(ca.sla)?.text || tDate(ca.deadlineAt, 'dayMonth')}</td>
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
                  <StatusChip label={caStatusLabel(ca.status)} tone={caStatusChip(ca.status)} />
                </div>
                <p className="mt-1 text-xs text-[#16212B]">{ca.instruction}</p>
                <p className="mt-1 text-[11px] text-muted">{ca.taskCode} · {ca.assigneeName}</p>
              </Link>
            ))}
          </div>
          {user?.role === 'Supervisor' && cas.some((ca) => ca.status === 'submitted') && (
            <p className="pt-1 text-xs text-muted">{t('openSupervisorTip')}</p>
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
  const { t, tStage, tDate, tMsg } = useLang();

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
  if (error) return <ErrorState message={tMsg(error?.message) || t('couldNotLoadData')} />;

  const ca = data?.correctiveAction || {};
  const issue = data?.issue;
  const task = data?.task;
  const caStatusText = ca.status === 'verified' ? t('verifiedTag') : ca.status === 'submitted' ? tStage('verification', 'Verification') : t('pending');

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs text-muted"><Link to="/corrective-actions" className="hover:underline">{t('correctiveActions')}</Link> / {ca.code}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{ca.code}</h1>
          <StatusChip label={caStatusText} tone={ca.status === 'verified' ? 'success' : ca.status === 'submitted' ? 'info' : 'warning'} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card space-y-3 p-5 lg:col-span-2">
          <h2 className="text-base font-bold text-[#16212B]">{t('instructionCol')}</h2>
          <p className="text-sm text-[#16212B]">{ca.instruction}</p>
          <div className="grid grid-cols-2 gap-3 pt-2 text-xs text-muted">
            <div><p>{t('assignedTo')}</p><p className="mt-0.5 font-semibold text-[#16212B]">{ca.assigneeName}</p></div>
            <div><p>{t('deadline')}</p><p className="mt-0.5 font-semibold text-[#16212B]">{tDate(ca.deadlineAt, 'fullDateTime')}</p></div>
          </div>
        </div>
        <div className="card space-y-3 p-5">
          {issue && (
            <Link to={`/issues/${encodeURIComponent(issue.reference || issue.id)}`} className="btn-outline w-full text-xs">
              {t('openIssueRef', { ref: issue.reference })}
            </Link>
          )}
          {task && user?.role !== 'Worker' && (
            <Link to={`/tasks/${encodeURIComponent(task.code || task.id)}`} className="btn-outline w-full text-xs">
              {t('openTaskRef', { code: task.code })}
            </Link>
          )}
          {user?.role === 'Supervisor' && (ca.status === 'submitted' || task?.stage === 'verification') && (
            <Link to={`/corrective-actions/${encodeURIComponent(ca.code || ca.id)}/verify`} className="btn-primary w-full text-xs">
              {t('verifyCorrectionCode', { code: ca.code })}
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
  const { t, tStage, tMsg } = useLang();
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
        <ErrorState message={tMsg(error?.message) || t('couldNotLoadData')} onRetry={load} />
        <Link to="/supervisor" className="btn-outline">{t('backToQueue')}</Link>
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
      setFormErr(t('tickAllThreeChecksErr'));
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
      toastApi.toast(t('caVerifiedIssueResolvedToast', { code: caCode }), 'success');
      load();
      if (caCode && caCode !== task.code) {
        // Stay on current route; reload refreshes disabled state cleanly.
      }
    } catch (err) {
      const msg = tMsg(err?.message) || t('couldNotLoadData');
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
      setRejectErr(t('reasonRequiredLabel'));
      return;
    }
    setBusy(true);
    try {
      await taskService.rejectAgain(task.code, { reason: rejectReason.trim() });
      toastApi.toast(t('sentBackCorrectionToast', { code: task.code }), 'success');
      setRejectOpen(false);
      setRejectReason('');
      navigate(`/tasks/${encodeURIComponent(task.code)}`);
    } catch (err) {
      setRejectErr(tMsg(err?.message) || t('couldNotLoadData'));
    } finally {
      setBusy(false);
    }
  };

  const selfText =
    ver.selfVerificationBlocked || ver.isSelf
      ? t('cannotVerifyOwnCorrection')
      : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('verifyCorrectionCode', { code: caCode })}</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">{t('compareBeforeAfter', { code: task.code })}</p>
          {ver.issue && (
            <p className="mt-1 text-xs text-muted">
              {t('linkedIssueSubmittedBy')} <Link to={`/issues/${encodeURIComponent(ver.issue.reference || ver.issue.id)}`} className="font-semibold text-[#0F5E59] hover:underline">{ver.issue.reference}</Link>
              {ver.submitterName ? ` · ${t('submittedByName', { name: ver.submitterName })}` : ''}
            </p>
          )}
        </div>
        <StatusChip label={tStage(task.stage, task.stageLabel)} stage="verification" />
      </div>

      <div className="card p-4">
        <StageStepper stage={task.stage} verificationPassed={task.verificationPassed} />
      </div>

      {!canVerify && ver.blockedReason && (
        <div className="rounded-xl border border-[#F0D9A8] bg-[#FEF3DC] px-4 py-3 text-xs font-semibold text-[#9A5B00]" data-testid="verify-blocked-banner">
          {selfText || tMsg(ver.blockedReason)}
        </div>
      )}

      <div className="grid grid-cols-2 items-stretch gap-2.5 sm:gap-5">
        <div className="card min-w-0 p-3 sm:p-5">
          <div className="mb-3 flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-bold text-[#16212B] sm:text-base">{t('before')}</h2>
            <StatusChip label={t('rejected')} tone="danger" />
          </div>
          <EvidenceGallery items={ver.beforeEvidence || []} columns={1} compact emptyText={t('noBeforePhotos')} />
        </div>

        <div className="card min-w-0 p-3 sm:p-5">
          <div className="mb-3 flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-bold text-[#16212B] sm:text-base">{t('after')}</h2>
            <StatusChip label={t('newEvidence')} tone="success" />
          </div>
          <EvidenceGallery items={ver.afterEvidence || []} columns={1} compact emptyText={t('waitingNewCorrectionPhotos')} />
        </div>
      </div>

      <p className="text-xs text-muted">{t('deviceReportedBeforeRejected')}</p>

      <div className="card p-4 sm:p-5">
        <h2 className="text-base font-bold text-[#16212B]">{t('verificationChecks')}</h2>
        <div className="mt-3 space-y-3">
          {[
            { key: 'defectFixed', label: t('defectFixed') },
            { key: 'evidencePresent', label: t('evidencePresent') },
            { key: 'noOtherOpenIssue', label: t('noOtherOpenIssue') },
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
            {t('openIssuesOnTask', { refs: ver.otherOpenIssues.map((o) => o.reference).join(', ') })}
          </p>
        )}

        <div className="mt-4">
          <label htmlFor="verify-note" className="label">{t('noteOptional')}</label>
          <input id="verify-note" className="input" placeholder={t('verificationNotePlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        {formErr && <p role="alert" className="mt-3 rounded-lg bg-[#FBE7E6] px-3 py-2 text-xs font-semibold text-[#B3261E]">{formErr}</p>}

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            className="btn-primary w-full"
            disabled={!allChecked || !canVerify || busy}
            onClick={handleVerify}
          >
            {busy ? t('saving') : t('verifyCorrection')}
          </button>
          <button
            type="button"
            className="btn-danger-outline w-full"
            disabled={!canVerify || busy}
            onClick={() => { setRejectErr(''); setRejectOpen(true); }}
          >
            {t('rejectAgain')}
          </button>
        </div>

        {task.verificationPassed && task.stage === 'verification' && (
          <p className="mt-3 text-center text-xs font-semibold text-[#1F7A4D]">
            {t('officerCanCloseBanner', { code: task.code, name: task.createdByName || task.assignedByName || 'Priya Sharma' })}
          </p>
        )}
      </div>

      <Modal open={rejectOpen} onClose={busy ? undefined : () => setRejectOpen(false)} variant="sheet">
        <div className="w-full max-w-full rounded-t-2xl bg-white p-5 sm:p-6 md:max-w-md md:rounded-2xl" role="dialog" aria-modal="true" aria-label={t('rejectAgain')}>
          <h3 className="text-lg font-bold text-[#16212B]">{t('rejectAgain')}</h3>
          <p className="mt-1 text-xs text-muted">{t('backToCorrectionNote', { code: task.code })}</p>
          <form onSubmit={handleRejectAgain} className="mt-4 space-y-4" noValidate>
            <div>
              <label htmlFor="reject-again-reason" className="label">{t('reasonRequiredLabel')}</label>
              <textarea id="reject-again-reason" className={`input ${rejectErr ? 'input-error' : ''}`} rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
              {rejectErr && <p role="alert" className="field-error">{rejectErr}</p>}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button type="button" className="btn-outline" onClick={() => setRejectOpen(false)} disabled={busy}>{t('cancel')}</button>
              <button type="submit" className="btn-danger" disabled={busy}>{busy ? t('saving') : t('rejectAgain')}</button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}

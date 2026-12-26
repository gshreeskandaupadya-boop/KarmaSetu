import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, Wrench } from 'lucide-react';
import { taskService } from '../services/taskService';
import { userService } from '../../../A/frontend/services/userService';
import { issueService } from '../../../C/frontend/services/issueService';
import { formatTime } from '../../../A/frontend/services/shared/format';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import {
  StatusChip,
  SlaChip,
  Skeleton,
  EmptyState,
  ErrorState,
} from '../../../A/frontend/components/ui';

export function SupervisorQueuePage() {
  const { t } = useLang();
  const { dataTick } = useAppData();
  const [tab, setTab] = useState('review');
  const [reviewTasks, setReviewTasks] = useState([]);
  const [allTasks, setAllTasks] = useState([]);
  const [cas, setCas] = useState([]);
  const [escalations, setEscalations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const [rq, all, caList, escList] = await Promise.all([
        taskService.listTasks({ reviewQueue: true }),
        taskService.listTasks({}),
        issueService.listCorrectiveActions({ status: 'submitted' }),
        taskService.listEscalations({ status: 'open' }).catch(() => []),
      ]);
      setReviewTasks(Array.isArray(rq) ? rq : []);
      setAllTasks(Array.isArray(all) ? all : []);
      setCas(Array.isArray(caList) ? caList : []);
      setEscalations(Array.isArray(escList) ? escList : []);
    } catch (err) {
      setError(err?.message || 'Could not load your review queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  const verificationTasks = useMemo(
    () => allTasks.filter((tk) => tk.stage === 'verification' && !tk.verificationPassed),
    [allTasks]
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('myQueue')}</h1>
          <p className="mt-0.5 text-xs text-muted sm:text-sm">Evidence review and correction verification for your villages</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button type="button" onClick={() => setTab('review')} className={`card p-4 text-left ${tab === 'review' ? 'ring-2 ring-[#0F5E59]/30 border-[#0F5E59]' : ''}`}>
          <p className="text-xs font-medium text-muted">To review</p>
          <p className="mt-1 text-2xl font-extrabold text-[#9A5B00]">{reviewTasks.length}</p>
        </button>
        <button type="button" onClick={() => setTab('verification')} className={`card p-4 text-left ${tab === 'verification' ? 'ring-2 ring-[#0F5E59]/30 border-[#0F5E59]' : ''}`}>
          <p className="text-xs font-medium text-muted">Corrections to verify</p>
          <p className="mt-1 text-2xl font-extrabold text-[#1F5FA8]">{Math.max(cas.length, verificationTasks.length)}</p>
        </button>
        <div className="card p-4">
          <p className="text-xs font-medium text-muted">In progress</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0F5E59]">{allTasks.filter((tk) => tk.stage === 'in_progress').length}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium text-muted">Open escalations</p>
          <p className="mt-1 text-2xl font-extrabold text-[#B3261E]">{escalations.length}</p>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      {loading ? (
        <Skeleton lines={3} />
      ) : tab === 'review' ? (
        <div className="space-y-3">
          {reviewTasks.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title="Review queue is clear" description="Tasks in Submitted or Review stage will appear here." />
          ) : (
            reviewTasks.map((tk) => (
              <div key={tk.id} className="card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#16212B]">{tk.code}</span>
                    <StatusChip label={tk.stage === 'submitted' ? 'Submitted' : 'Review'} tone={tk.stage === 'submitted' ? 'info' : 'warning'} />
                    {tk.isEscalated && <StatusChip label="Escalated" tone="danger" />}
                  </div>
                  <p className="mt-1 text-sm font-medium text-[#16212B]">{tk.title}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {tk.village} · {tk.workerName} · submitted {formatTime(tk.submittedAt || tk.updatedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SlaChip task={tk} />
                  <Link to={`/supervisor/review/${encodeURIComponent(tk.code)}`} className="btn-primary text-xs">
                    Review
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {verificationTasks.length === 0 ? (
            <EmptyState icon={Wrench} title="No corrections waiting for verification" description="Corrections submitted by workers appear here." />
          ) : (
            verificationTasks.map((tk) => (
              <div key={tk.id} className="card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
                <div>
                  <p className="font-bold text-[#16212B]">{tk.code} · {tk.title}</p>
                  <p className="mt-0.5 text-xs text-muted">{tk.village} · Worker: {tk.workerName} · Stage: {tk.stageLabel}</p>
                </div>
                <Link to={`/supervisor/verify/${encodeURIComponent(tk.code)}`} className="btn-primary text-xs">
                  Verify correction
                </Link>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function FieldTeamPage() {
  const { dataTick } = useAppData();
  const { t } = useLang();
  const [users, setUsers] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [village, setVillage] = useState('all');

  const load = useCallback(async () => {
    try {
      setError('');
      const [us, ts] = await Promise.all([
        userService.listUsers({ role: 'Worker' }),
        taskService.listTasks({}),
      ]);
      setUsers((Array.isArray(us) ? us : []).filter((u) => u.role === 'Worker'));
      setTasks(Array.isArray(ts) ? ts : []);
    } catch (err) {
      setError(err?.message || 'Could not load field team.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const filteredWorkers = users.filter((u) => village === 'all' || (u.villages || []).includes(village));

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('fieldTeam')}</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">Workers across Rampur, Sitapur and Devpur with their current open workload</p>
        </div>
        <select aria-label="Filter by village" className="input sm:w-52" value={village} onChange={(e) => setVillage(e.target.value)}>
          <option value="all">All villages</option>
          <option value="Rampur">Rampur</option>
          <option value="Sitapur">Sitapur</option>
          <option value="Devpur">Devpur</option>
        </select>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={4} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredWorkers.map((w) => {
            const wTasks = tasks.filter((tk) => tk.workerId === w.id && tk.stage !== 'closed');
            return (
              <div key={w.id} className="card p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#16212B]">{w.name}</p>
                    <p className="text-xs text-muted">{w.username} · {(w.villages || []).join(', ') || w.scopeLabel}</p>
                  </div>
                  <StatusChip label={w.statusLabel} tone={w.status === 'locked' ? 'danger' : w.isActive ? 'success' : 'muted'} />
                </div>
                <p className="mt-3 text-xs font-semibold text-[#16212B]">{wTasks.length} open task(s)</p>
                {wTasks.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {wTasks.slice(0, 4).map((tk) => (
                      <li key={tk.id}>
                        <Link to={`/tasks/${encodeURIComponent(tk.code)}`} className="flex items-center justify-between rounded-md bg-[#F8FAFB] px-2.5 py-2 text-xs hover:bg-[#E8F4F3]">
                          <span className="font-semibold text-[#16212B]">{tk.code}</span>
                          <StatusChip label={tk.stageLabel} stage={tk.stage} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

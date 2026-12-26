import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { reportService } from '../../../D/frontend/services/reportService';
import { taskService } from '../../../B/frontend/services/taskService';
import { formatDurationDays, formatFullDateTime } from '../../../A/frontend/services/shared/format';
import { useAuth } from '../../../A/frontend/contexts/AuthContext';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import { useToast } from '../../../A/frontend/contexts/ToastContext';
import { StatusChip, StageStepper, Skeleton, ErrorState } from '../../../A/frontend/components/ui';

function shortHash(h) {
  const s = String(h || '');
  if (!s) return '—';
  return s.length <= 14 ? s : `${s.slice(0, 6)}...${s.slice(-4)}`;
}

function formatDayMonthYear(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ClosureRecordPage() {
  const params = useParams();
  const ref = decodeURIComponent(params.taskId || params.id || params.ref || '');
  const { user } = useAuth();
  const { t } = useLang();
  const { dataTick } = useAppData();
  const toastApi = useToast();

  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rec = await taskService.getClosureRecord(ref);
      setBundle(rec);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [ref]);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  if (loading) return <Skeleton lines={4} />;
  if (error) {
    const st = error?.status || 500;
    return (
      <div className="space-y-4">
        <ErrorState title={st === 403 ? 'Access not allowed' : 'Closure record unavailable'} message={error?.message || 'Could not load closure record.'} onRetry={load} />
        <Link to={user?.role === 'Worker' ? '/worker' : '/tasks'} className="btn-primary">Back to tasks</Link>
      </div>
    );
  }

  const task = bundle?.task || {};
  const closure = bundle?.closure || {};
  const isClosed = task.stage === 'closed';
  const recordClosedAt = closure.closedAt || task.closedAt || task.updatedAt;

  const handleExport = async (kind) => {
    setDownloading(kind);
    try {
      if (kind === 'pdf') await reportService.downloadClosurePdf(task.code || ref);
      else await reportService.downloadClosureCsv(task.code || ref);
      toastApi.toast(kind === 'pdf' ? 'Closure PDF downloaded.' : 'Closure CSV downloaded.', 'success');
    } catch (err) {
      toastApi.toast(err?.message || 'Download failed.', 'error');
    } finally {
      setDownloading('');
    }
  };

  const timelineRows = bundle?.timeline || [];
  const backToTaskPath = user?.role === 'Worker' ? `/worker/tasks/${encodeURIComponent(task.code || ref)}` : `/tasks/${encodeURIComponent(task.code || ref)}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div>
          <p className="text-xs text-muted"><Link to={backToTaskPath} className="hover:underline">{task.code}</Link> · {t('closureRecord')}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">Closure record · {task.code}</h1>
            <StatusChip label="Read-only" tone="muted" />
          </div>
          <p className="mt-1 text-xs text-muted">{task.title} · {task.village} · Closed {formatFullDateTime(recordClosedAt)} by {closure.closedByName || task.closedByName || 'Priya Sharma'}</p>
        </div>
        {isClosed && (
          <div className="grid grid-cols-2 gap-2.5 lg:flex">
            <button type="button" className="btn-outline text-xs" onClick={() => handleExport('csv')} disabled={Boolean(downloading)}>
              <Download size={15} /> {downloading === 'csv' ? 'Exporting…' : 'Export CSV'}
            </button>
            <button type="button" className="btn-primary text-xs" onClick={() => handleExport('pdf')} disabled={Boolean(downloading)}>
              <Download size={15} /> {downloading === 'pdf' ? 'Generating…' : 'Download PDF'}
            </button>
          </div>
        )}
      </div>

      <div className="card overflow-hidden p-4 sm:p-5">
        <StageStepper stage={isClosed ? 'closed' : task.stage} verificationPassed={task.verificationPassed} />
      </div>

      {isClosed ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#E8F5EE] px-4 py-4 sm:px-6" data-testid="closure-banner">
            <p className="text-base font-bold text-[#1F7A4D] sm:text-lg">
              {closure.verifiedCorrection ? '✓ Task closed after verified correction' : '✓ Task closed after approved evidence'}
            </p>
            <div className="flex items-center gap-2 text-xs text-[#1F7A4D]">
              <span>{formatDayMonthYear(recordClosedAt)}</span>
              <StatusChip label="Read-only" tone="success" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
            <div className="card p-4 sm:p-5">
              <p className="text-xs font-medium text-muted">Total time</p>
              <p className="mt-1 text-xl font-bold text-[#16212B] sm:text-2xl">{formatDurationDays(Number(closure.assignedToClosedMs) || 0)}</p>
            </div>
            <div className="card p-4 sm:p-5">
              <p className="text-xs font-medium text-muted">Evidence files</p>
              <p className="mt-1 text-xl font-bold text-[#16212B] sm:text-2xl">{closure.evidenceCount ?? (bundle?.evidence || []).length}</p>
            </div>
            <div className="card p-4 sm:p-5">
              <p className="text-xs font-medium text-muted">Issues</p>
              <p className="mt-1 text-xl font-bold text-[#16212B] sm:text-2xl">{closure.issuesCount ?? (bundle?.issues || []).length}</p>
            </div>
            <div className="card p-4 sm:p-5">
              <p className="text-xs font-medium text-muted">SLA breaches</p>
              <p className={`mt-1 text-xl font-bold sm:text-2xl ${(closure.slaBreaches ?? task.slaBreaches ?? 0) > 0 ? 'text-[#B3261E]' : 'text-[#16212B]'}`}>{closure.slaBreaches ?? task.slaBreaches ?? 0}</p>
            </div>
          </div>

          <div className="card p-4 sm:p-5">
            <p className="text-xs font-bold text-[#16212B]">Closing remark</p>
            <p className="mt-1 text-sm text-[#16212B]">{closure.closingRemark || task.closingRemark}</p>
            <p className="mt-2 text-xs text-muted">SLA breach history is kept permanently and is not erased by verified correction.</p>
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-[#EEF1F3] px-4 py-3.5 sm:px-5">
              <h2 className="text-base font-bold text-[#16212B]">Audit timeline</h2>
            </div>

            <div className="hidden md:block">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFBFC] font-semibold text-muted">
                  <tr>
                    <th className="px-5 py-3">Time</th>
                    <th className="px-3 py-3">Who</th>
                    <th className="px-3 py-3">Action</th>
                    <th className="px-5 py-3">Record hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F4F6]">
                  {timelineRows.map((row, i) => (
                    <tr key={row.id || i}>
                      <td className="whitespace-nowrap px-5 py-3 text-muted">{formatFullDateTime(row.time || row.timestamp)}</td>
                      <td className="px-3 py-3 font-medium text-[#16212B]">{row.actorName || row.actor || 'System'}</td>
                      <td className="px-3 py-3 text-[#16212B]">{row.label || row.action}</td>
                      <td className="px-5 py-3 font-mono text-[11px] text-muted">{shortHash(row.hash)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[#F1F4F6] md:hidden">
              {timelineRows.map((row, i) => (
                <div key={row.id || i} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-[#16212B]">{row.label || row.action}</p>
                    <span className="shrink-0 font-mono text-[10px] text-muted">{shortHash(row.hash)}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">{row.actorName || row.actor} · {formatFullDateTime(row.time || row.timestamp)}</p>
                </div>
              ))}
            </div>
            {bundle?.recordHash && (
              <p className="border-t border-[#EEF1F3] bg-[#FAFBFC] px-4 py-3 font-mono text-[11px] text-muted">
                Record hash: {shortHash(bundle.recordHash)}
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="card p-6 text-center">
          <p className="text-base font-semibold text-[#16212B]">This task is not closed yet.</p>
          <p className="mt-1 text-xs text-muted">Current stage: {task.stageLabel}. The closure record becomes read-only once the Officer closes the task.</p>
          <Link to={backToTaskPath} className="btn-primary mt-4">Back to task {task.code}</Link>
        </div>
      )}
    </div>
  );
}

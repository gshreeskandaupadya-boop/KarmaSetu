import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, ShieldCheck, Bell } from 'lucide-react';
import { reportService } from '../services/reportService';
import { auditService } from '../services/auditService';
import { notificationService } from '../services/notificationService';
import { taskService } from '../services/taskService';
import { notificationTargetPath } from '../services/shared/notificationLink';
import { formatDateTime, formatDurationDays, formatFullDateTime, relativeTime } from '../services/shared/format';
import { LANDING_BY_ROLE, VILLAGES } from '../services/shared/constants';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import {
  StatusChip,
  StageStepper,
  Skeleton,
  EmptyState,
  ErrorState,
} from '../components/ui';
import { txt } from '../i18nPages';

export function ReportsPage() {
  const { t } = useLang();
  const { dataTick } = useAppData();
  const toastApi = useToast();

  const [filters, setFilters] = useState({
    schemeId: 'all',
    village: 'all',
    status: 'all',
    dateFrom: '',
    dateTo: '',
  });
  const [taskQuery, setTaskQuery] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const cleanFilters = { ...filters };
      if (!cleanFilters.dateFrom) delete cleanFilters.dateFrom;
      if (!cleanFilters.dateTo) delete cleanFilters.dateTo;
      const data = await reportService.getReports(cleanFilters);
      setReport(data);
    } catch (err) {
      setError(err?.message || 'Could not load reports.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  const currentFilters = () => {
    const clean = { ...filters };
    if (!clean.dateFrom) delete clean.dateFrom;
    if (!clean.dateTo) delete clean.dateTo;
    return clean;
  };

  const exportCsv = async () => {
    setExporting('csv');
    try {
      await reportService.downloadTasksCsv(currentFilters());
      toastApi.toast(txt('Report CSV downloaded.'), 'success');
    } catch (err) {
      toastApi.toast(err?.message || 'Could not export CSV.', 'error');
    } finally {
      setExporting('');
    }
  };

  const exportPdf = async () => {
    setExporting('pdf');
    try {
      await reportService.downloadTasksPdf(currentFilters());
      toastApi.toast(txt('Report PDF downloaded.'), 'success');
    } catch (err) {
      toastApi.toast(err?.message || 'Could not export PDF.', 'error');
    } finally {
      setExporting('');
    }
  };

  const cards = report?.cards || {};
  const rows = report?.villagesSummary || report?.villageRows || report?.villages || [];
  const villageList = Array.isArray(rows) ? rows : [];
  const periodNow = new Date();
  const periodDays = new Date(periodNow.getFullYear(), periodNow.getMonth() + 1, 0).getDate();
  const periodLabel = `Block A · 01–${periodDays} ${periodNow.toLocaleDateString('en-GB', { month: 'short' })} ${periodNow.getFullYear()}`;
  const schemesList = report?.schemes || [];
  const tasksInReport = Array.isArray(report?.tasks) ? report.tasks : [];
  const visibleTasks = tasksInReport.filter((tk) => {
    if (!taskQuery.trim()) return true;
    const q = taskQuery.trim().toLowerCase();
    return [tk.code, tk.title, tk.village, tk.workerName].some((v) => String(v || '').toLowerCase().includes(q));
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('reports')}</h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">{periodLabel}</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 md:flex md:gap-3">
          <button type="button" className="btn-outline text-xs" onClick={exportCsv} disabled={Boolean(exporting)}>
            <Download size={15} /> {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
          </button>
          <button type="button" className="btn-primary text-xs" onClick={exportPdf} disabled={Boolean(exporting)}>
            <Download size={15} /> {exporting === 'pdf' ? 'Exporting…' : 'Download PDF'}
          </button>
        </div>
      </div>

      <div className="card grid grid-cols-2 gap-3 p-4 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-1">
          <label htmlFor="rep-scheme" className="label">{t('schemeName')}</label>
          <select id="rep-scheme" className="input" value={filters.schemeId} onChange={(e) => setFilters((f) => ({ ...f, schemeId: e.target.value }))}>
            <option value="all">{t('allSchemes')}</option>
            {schemesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code === 'VBGRAMG' || !s.simulated ? s.name : `${s.name} (simulated)`}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rep-village" className="label">{t('villageName')}</label>
          <select id="rep-village" className="input" value={filters.village} onChange={(e) => setFilters((f) => ({ ...f, village: e.target.value }))}>
            <option value="all">{t('allVillages')}</option>
            {VILLAGES.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="rep-status" className="label">{t('statusLabel')}</label>
          <select id="rep-status" className="input" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="all">{t('all')}</option>
            <option value="open">{t('open')}</option>
            <option value="closed">{t('closedCol')}</option>
            <option value="overdue">{t('overdueCol')}</option>
            <option value="escalated">{t('escalated')}</option>
          </select>
        </div>
        <div>
          <label htmlFor="rep-from" className="label">{t('dateFrom')}</label>
          <input id="rep-from" type="date" className="input min-w-0" value={filters.dateFrom} onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))} />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="rep-to" className="label">{t('dateTo')}</label>
          <input id="rep-to" type="date" className="input min-w-0" value={filters.dateTo} onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))} />
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">{t('closedCol')}</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#1F7A4D] sm:text-3xl">{cards.closed ?? 0}</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">{t('openIssues')}</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#9A5B00] sm:text-3xl">{cards.openIssues ?? 0}</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">{t('escalated')}</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#B3261E] sm:text-3xl">{cards.escalated ?? 0}</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">{t('closureRate')}</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#16212B] sm:text-3xl">{cards.closureRate ?? 0}%</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-[#EEF1F3] px-4 py-3.5 sm:px-5">
          <h2 className="text-base font-bold text-[#16212B]">{txt('Villages')}</h2>
        </div>
        {loading ? (
          <div className="p-5"><Skeleton lines={2} /></div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#FAFBFC] text-xs font-semibold text-muted">
                  <tr>
                    <th className="px-5 py-3">{t('villageName')}</th>
                    <th className="px-3 py-3">{t('tasksCol')}</th>
                    <th className="px-3 py-3">{t('closedCol')}</th>
                    <th className="px-3 py-3">{t('overdueCol')}</th>
                    <th className="px-5 py-3">{t('openIssues')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F4F6]">
                  {villageList.map((v) => (
                    <tr key={v.village} className="hover:bg-[#FAFCFC]">
                      <td className="px-5 py-3.5 font-semibold text-[#16212B]">{v.village}</td>
                      <td className="px-3 py-3.5">{v.tasks}</td>
                      <td className="px-3 py-3.5 font-semibold text-[#1F7A4D]">{v.closed}</td>
                      <td className={`px-3 py-3.5 ${v.overdue ? 'font-semibold text-[#B3261E]' : 'text-muted'}`}>{v.overdue}</td>
                      <td className={`px-5 py-3.5 ${v.openIssues ? 'font-semibold text-[#9A5B00]' : 'text-muted'}`}>{v.openIssues}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[#F1F4F6] md:hidden">
              {villageList.map((v) => (
                <div key={v.village} className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="font-semibold text-[#16212B]">{v.village}</p>
                    <p className="mt-0.5 text-xs text-muted">{v.overdue} overdue · {v.openIssues} open issues</p>
                  </div>
                  <span className="text-base font-bold text-[#1F7A4D]">{v.closed} / {v.tasks}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-bold text-[#16212B]">Tasks in this report ({visibleTasks.length})</h2>
          <input
            type="search"
            aria-label={txt('Filter report tasks')}
            className="input sm:w-72"
            placeholder={txt('Filter by code or title...')}
            value={taskQuery}
            onChange={(e) => setTaskQuery(e.target.value)}
          />
        </div>
        <ul className="mt-3 divide-y divide-[#F1F4F6]">
          {visibleTasks.map((tk) => (
            <li key={tk.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div className="min-w-0">
                <Link to={`/tasks/${encodeURIComponent(tk.code)}`} className="font-bold text-[#0F5E59] hover:underline">{tk.code}</Link>
                <span className="ml-2 text-[#16212B]">{tk.title}</span>
                <span className="ml-2 text-xs text-muted">· {tk.village}</span>
              </div>
              <StatusChip label={tk.stageLabel} stage={tk.stage} />
            </li>
          ))}
          {!visibleTasks.length && <li className="py-4 text-xs text-muted">{txt('No tasks match these filters.')}</li>}
        </ul>
      </div>
    </div>
  );
}

export function NotificationsPage() {
  const { user } = useAuth();
  const { t } = useLang();
  const { dataTick, refreshUnread } = useAppData();
  const toastApi = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await notificationService.listNotifications({});
      setItems(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const markAll = async () => {
    try {
      await notificationService.markAllRead();
      setItems((prev) => prev.map((n) => ({ ...n, read: true, isRead: true })));
      refreshUnread();
      toastApi.toast(txt('All notifications marked as read.'), 'success');
    } catch (err) {
      toastApi.toast(err?.message || 'Could not mark all as read.', 'error');
    }
  };

  const openItem = async (n) => {
    try {
      if (!n.read && !n.isRead) await notificationService.markRead(n.id);
      refreshUnread();
    } catch {
      // keep navigating even if read-mark fails
    }
    navigate(notificationTargetPath(n, user?.role));
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('notifications')}</h1>
          <p className="mt-0.5 text-xs text-muted">{items.filter((i) => !i.read && !i.isRead).length} unread</p>
        </div>
        <button type="button" className="btn-outline text-xs" onClick={markAll}>
          {t('markAllRead')}
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={Bell} title={txt('No notifications')} description="Task updates and escalations will appear here." />
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => {
            const isUnread = !n.read && !n.isRead;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => openItem(n)}
                className={`card block w-full p-4 text-left transition-colors hover:border-[#0F5E59] ${isUnread ? 'border-[#BBDAD7] bg-[#F3FAF9]' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-[#16212B]">{n.title}</p>
                  {isUnread && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#0F5E59]" aria-label={txt('Unread')} />}
                </div>
                {n.message && <p className="mt-1 text-xs text-muted">{n.message}</p>}
                <p className="mt-2 text-xs text-muted">{relativeTime(n.createdAt)}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AuditAnchorsCard() {
  const { t } = useLang();
  const toastApi = useToast();
  const { dataTick } = useAppData();
  const [anchors, setAnchors] = useState([]);
  const [busy, setBusy] = useState('');
  const [verifyById, setVerifyById] = useState({});

  const load = useCallback(async () => {
    try {
      const list = await auditService.listAnchors();
      setAnchors(Array.isArray(list) ? list : []);
    } catch {
      setAnchors([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const create = async () => {
    setBusy('create');
    try {
      await auditService.createAnchor('');
      toastApi.toast(txt('Audit chain anchored.'), 'success');
      load();
    } catch (err) {
      toastApi.toast(err?.message || 'Could not anchor the chain.', 'error');
    } finally {
      setBusy('');
    }
  };

  const verify = async (id) => {
    setBusy(id);
    try {
      const res = await auditService.verifyAnchor(id);
      setVerifyById((prev) => ({ ...prev, [id]: res }));
      toastApi.toast(res?.valid ? 'Anchor verified.' : res?.reason || 'Anchor verification failed.', res?.valid ? 'success' : 'error');
    } catch (err) {
      toastApi.toast(err?.message || 'Could not verify anchor.', 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#16212B]">{t('auditAnchors')}</h2>
          <p className="mt-0.5 text-xs text-muted">{txt('Snapshots of the chain head — later history rewrites stay detectable.')}</p>
        </div>
        <button type="button" className="btn-primary text-xs" onClick={create} disabled={busy === 'create'}>
          {busy === 'create' ? 'Anchoring…' : t('createAnchor')}
        </button>
      </div>
      {anchors.length === 0 ? (
        <p className="mt-3 text-xs text-muted">{txt('No anchors yet. The first anchor is created automatically within a day, or anchor now.')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#EEF1F3]">
          {anchors.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
              <span className="font-semibold text-[#16212B]">#{a.sequence}</span>
              <span className="font-mono text-muted">{String(a.hash || '').slice(0, 12)}…</span>
              <span className="text-muted">{formatDateTime(a.createdAt)}</span>
              {a.auto && <span className="rounded bg-[#EEF1F3] px-1.5 py-0.5 text-[10px] font-semibold text-muted">{txt('auto')}</span>}
              {verifyById[a.id] && (
                <span className={`font-semibold ${verifyById[a.id].valid ? 'text-[#1F7A4D]' : 'text-[#B3261E]'}`}>
                  {verifyById[a.id].valid ? '✓ verified' : '✗ failed'}
                </span>
              )}
              <button type="button" className="btn-outline ml-auto min-h-[32px] px-2 py-1 text-xs" onClick={() => verify(a.id)} disabled={busy === a.id}>
                {busy === a.id ? '…' : t('verifyAnchor')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AuditPage() {
  const { t } = useLang();
  const { dataTick } = useAppData();
  const toastApi = useToast();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [verifyRes, setVerifyRes] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await auditService.listAudit({ limit: 200 });
      setEntries(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'You do not have access to the audit log.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const verify = async () => {
    setVerifying(true);
    try {
      const res = await auditService.verifyChain();
      setVerifyRes(res);
      toastApi.toast(res?.message || `Audit chain verified · ${res?.checked ?? 0} entries`, res?.valid === false ? 'error' : 'success');
    } catch (err) {
      toastApi.toast(err?.message || 'Could not verify audit chain.', 'error');
    } finally {
      setVerifying(false);
    }
  };

  const filtered = entries.filter((e) => {
    if (!q.trim()) return true;
    const needle = q.trim().toLowerCase();
    return [e.label, e.action, e.actorName, e.hash, e.entityType].some((v) => String(v || '').toLowerCase().includes(needle));
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('auditLog')}</h1>
          <p className="mt-1 text-xs text-muted">{txt('Append-only audit log linked by SHA-256 hashes')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusChip label="Tamper-evident" tone="info" />
          <button type="button" className="btn-primary text-xs" onClick={verify} disabled={verifying}>
            <ShieldCheck size={16} /> {verifying ? 'Verifying…' : t('verifyChain')}
          </button>
        </div>
      </div>

      {verifyRes && (
        <div className={`rounded-xl p-4 text-sm font-semibold ${verifyRes.valid !== false ? 'bg-[#E8F5EE] text-[#1F7A4D]' : 'bg-[#FBE7E6] text-[#B3261E]'}`} data-testid="audit-verify-result">
          <p>{verifyRes.message || (verifyRes.valid !== false ? `Audit chain verified · ${verifyRes.checked} entries` : 'Audit chain mismatch')}</p>
          {verifyRes.shortHeadHash && <p className="mt-1 font-mono text-xs">Head hash: {verifyRes.shortHeadHash}</p>}
        </div>
      )}

      <AuditAnchorsCard />

      <div className="card p-4">
        <label htmlFor="audit-search" className="label">{t('search')}</label>
        <input id="audit-search" className="input" placeholder={txt('Action, person, hash...')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {error && <ErrorState message={error} />}
      {loading ? (
        <Skeleton lines={4} />
      ) : !filtered.length ? (
        <EmptyState title={txt('No audit entries match')} />
      ) : (
        <>
          <div className="card hidden overflow-hidden lg:block">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFBFC] font-semibold text-muted">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-3 py-3">{t('timeCol')}</th>
                  <th className="px-3 py-3">{t('actionCol')}</th>
                  <th className="px-3 py-3">{txt('Actor')}</th>
                  <th className="px-4 py-3">{txt('Hash')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4F6]">
                {filtered.slice(0, 120).map((e) => (
                  <tr key={e.id} className="hover:bg-[#FAFCFC]">
                    <td className="px-4 py-3 text-muted">{e.sequence}</td>
                    <td className="whitespace-nowrap px-3 py-3">{formatDateTime(e.timestamp || e.time)}</td>
                    <td className="px-3 py-3 font-medium text-[#16212B]">{e.label || e.action}</td>
                    <td className="px-3 py-3">{e.actorName || e.actor || 'System'}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-muted">{e.shortHash || `${String(e.hash || '').slice(0, 8)}...${String(e.hash || '').slice(-4)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-2 lg:hidden">
            {filtered.slice(0, 60).map((e) => (
              <div key={e.id} className="card p-3.5 text-xs">
                <p className="font-semibold text-[#16212B]">{e.label || e.action}</p>
                <p className="mt-1 text-muted">{e.actorName || 'System'} · {formatDateTime(e.timestamp || e.time)}</p>
                <p className="mt-1 break-all font-mono text-[10px] text-muted">{e.shortHash || String(e.hash || '').slice(0, 16)}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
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
        <Link to={user?.role === 'Worker' ? '/worker' : '/tasks'} className="btn-primary">{t('backToTasks')}</Link>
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
              <p className="text-xs font-medium text-muted">{txt('Total time')}</p>
              <p className="mt-1 text-xl font-bold text-[#16212B] sm:text-2xl">{formatDurationDays(Number(closure.assignedToClosedMs) || 0)}</p>
            </div>
            <div className="card p-4 sm:p-5">
              <p className="text-xs font-medium text-muted">{txt('Evidence files')}</p>
              <p className="mt-1 text-xl font-bold text-[#16212B] sm:text-2xl">{closure.evidenceCount ?? (bundle?.evidence || []).length}</p>
            </div>
            <div className="card p-4 sm:p-5">
              <p className="text-xs font-medium text-muted">{t('issues')}</p>
              <p className="mt-1 text-xl font-bold text-[#16212B] sm:text-2xl">{closure.issuesCount ?? (bundle?.issues || []).length}</p>
            </div>
            <div className="card p-4 sm:p-5">
              <p className="text-xs font-medium text-muted">{txt('SLA breaches')}</p>
              <p className={`mt-1 text-xl font-bold sm:text-2xl ${(closure.slaBreaches ?? task.slaBreaches ?? 0) > 0 ? 'text-[#B3261E]' : 'text-[#16212B]'}`}>{closure.slaBreaches ?? task.slaBreaches ?? 0}</p>
            </div>
          </div>

          <div className="card p-4 sm:p-5">
            <p className="text-xs font-bold text-[#16212B]">{t('closingRemark')}</p>
            <p className="mt-1 text-sm text-[#16212B]">{closure.closingRemark || task.closingRemark}</p>
            <p className="mt-2 text-xs text-muted">{txt('SLA breach history is kept permanently and is not erased by verified correction.')}</p>
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-[#EEF1F3] px-4 py-3.5 sm:px-5">
              <h2 className="text-base font-bold text-[#16212B]">{txt('Audit timeline')}</h2>
            </div>

            <div className="hidden md:block">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFBFC] font-semibold text-muted">
                  <tr>
                    <th className="px-5 py-3">{t('timeCol')}</th>
                    <th className="px-3 py-3">{t('whoCol')}</th>
                    <th className="px-3 py-3">{t('actionCol')}</th>
                    <th className="px-5 py-3">{t('hashCol')}</th>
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
          <p className="text-base font-semibold text-[#16212B]">{txt('This task is not closed yet.')}</p>
          <p className="mt-1 text-xs text-muted">Current stage: {task.stageLabel}. The closure record becomes read-only once the Officer closes the task.</p>
          <Link to={backToTaskPath} className="btn-primary mt-4">Back to task {task.code}</Link>
        </div>
      )}
    </div>
  );
}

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

export function NotFoundPage() {
  const { user } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const home = LANDING_BY_ROLE[user?.role] || '/login';

  return (
    <div className="card mx-auto max-w-xl p-8 text-center">
      <p className="text-5xl font-extrabold text-[#0F5E59]">404</p>
      <h1 className="mt-3 text-xl font-bold text-[#16212B]">{t('notFoundTitle')}</h1>
      <p className="mt-2 text-sm text-muted">{txt('The page you requested does not exist in KarmaSetu. Check the link or return to your home screen.')}</p>
      <button type="button" className="btn-primary mt-6" onClick={() => navigate(home)}>
        {t('backToHome')}
      </button>
    </div>
  );
}

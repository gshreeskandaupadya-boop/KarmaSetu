import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { reportService } from '../services/reportService';
import { VILLAGES } from '../../../A/frontend/services/shared/constants';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import { useToast } from '../../../A/frontend/contexts/ToastContext';
import { StatusChip, Skeleton, EmptyState, ErrorState } from '../../../A/frontend/components/ui';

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
      toastApi.toast('Report CSV downloaded.', 'success');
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
      toastApi.toast('Report PDF downloaded.', 'success');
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
          <label htmlFor="rep-scheme" className="label">Scheme</label>
          <select id="rep-scheme" className="input" value={filters.schemeId} onChange={(e) => setFilters((f) => ({ ...f, schemeId: e.target.value }))}>
            <option value="all">All schemes</option>
            {schemesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code === 'VBGRAMG' || !s.simulated ? s.name : `${s.name} (simulated)`}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rep-village" className="label">Village</label>
          <select id="rep-village" className="input" value={filters.village} onChange={(e) => setFilters((f) => ({ ...f, village: e.target.value }))}>
            <option value="all">All villages</option>
            {VILLAGES.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="rep-status" className="label">Status</label>
          <select id="rep-status" className="input" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="all">All</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="overdue">Overdue</option>
            <option value="escalated">Escalated</option>
          </select>
        </div>
        <div>
          <label htmlFor="rep-from" className="label">From date</label>
          <input id="rep-from" type="date" className="input min-w-0" value={filters.dateFrom} onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))} />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="rep-to" className="label">To date</label>
          <input id="rep-to" type="date" className="input min-w-0" value={filters.dateTo} onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))} />
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">Closed</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#1F7A4D] sm:text-3xl">{cards.closed ?? 0}</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">Open issues</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#9A5B00] sm:text-3xl">{cards.openIssues ?? 0}</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">Escalated</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#B3261E] sm:text-3xl">{cards.escalated ?? 0}</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-xs font-medium text-muted sm:text-sm">Closure rate</p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#16212B] sm:text-3xl">{cards.closureRate ?? 0}%</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-[#EEF1F3] px-4 py-3.5 sm:px-5">
          <h2 className="text-base font-bold text-[#16212B]">Villages</h2>
        </div>
        {loading ? (
          <div className="p-5"><Skeleton lines={2} /></div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#FAFBFC] text-xs font-semibold text-muted">
                  <tr>
                    <th className="px-5 py-3">Village</th>
                    <th className="px-3 py-3">Tasks</th>
                    <th className="px-3 py-3">Closed</th>
                    <th className="px-3 py-3">Overdue</th>
                    <th className="px-5 py-3">Open issues</th>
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
            aria-label="Filter report tasks"
            className="input sm:w-72"
            placeholder="Filter by code or title..."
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
          {!visibleTasks.length && <li className="py-4 text-xs text-muted">No tasks match these filters.</li>}
        </ul>
      </div>
    </div>
  );
}

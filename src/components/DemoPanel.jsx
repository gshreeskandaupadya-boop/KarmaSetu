import React, { useState } from 'react';
import { FlaskConical, ChevronDown, ChevronUp, Wifi, WifiOff, Clock, AlertTriangle, RotateCcw } from 'lucide-react';
import { DEMO_TOOLS_ENABLED } from '../config';
import { authService } from '../services/authService';
import { taskService } from '../services/taskService';
import { useAppData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { ConfirmDialog } from './ui';
import { txt } from '../i18nPages';

export function DemoPanel() {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const { demoOffline, demoState, refresh, isOffline } = useAppData();
  const toastApi = useToast();

  if (!DEMO_TOOLS_ENABLED || !authService.isMockMode()) return null;

  const handleOfflineToggle = async () => {
    setBusy('offline');
    try {
      const res = await taskService.setSimulatedOffline(!demoOffline);
      toastApi.toast(res?.demoOffline ? 'Demo network offline — work still saves to this phone.' : 'Demo network back online.', res?.demoOffline ? 'warning' : 'success');
      refresh();
    } catch (err) {
      toastApi.toast(err?.message || 'Could not change demo network state.', 'error');
    } finally {
      setBusy('');
    }
  };

  const handleAdvance = async () => {
    setBusy('advance');
    try {
      const res = await taskService.advanceTime(24);
      const n = res?.escalatedCount || 0;
      toastApi.toast(n ? `Clock advanced 24 h · ${n} task(s) escalated` : 'Clock advanced 24 h (no new escalations)', 'info');
      refresh();
    } catch (err) {
      toastApi.toast(err?.message || 'Could not advance demo clock.', 'error');
    } finally {
      setBusy('');
    }
  };

  const handleFailNext = async () => {
    setBusy('fail');
    try {
      await taskService.setFailNextUpload(true);
      toastApi.toast(txt("Next upload will fail once with \"Network lost\"."), 'info');
      refresh();
    } catch (err) {
      toastApi.toast(err?.message || 'Could not set upload failure.', 'error');
    } finally {
      setBusy('');
    }
  };

  const handleReset = async () => {
    setBusy('reset');
    try {
      await taskService.resetDemoData();
      setConfirmReset(false);
      toastApi.toast(txt('Demo data reset to original seed.'), 'success');
      refresh();
    } catch (err) {
      toastApi.toast(err?.message || 'Could not reset demo data.', 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="mt-6 flex w-full justify-center">
        {expanded ? (
          <div className="w-full max-w-[290px] rounded-xl border border-[#CBD5DC] bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-[#16212B]">
                <FlaskConical size={15} className="text-[#0F5E59]" />
                {txt('Demo controls')}
                <span className="rounded bg-[#EEF1F3] px-1.5 py-0.5 text-[10px] font-medium text-muted">{isOffline ? 'Offline' : 'Online'}</span>
              </span>
              <button
                type="button"
                aria-label={txt('Collapse demo panel')}
                onClick={() => setExpanded(false)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-[#F5F7F8]"
              >
                <ChevronDown size={16} />
              </button>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                className={`btn w-full text-xs ${demoOffline ? 'btn-primary' : 'btn-outline'}`}
                onClick={handleOfflineToggle}
                disabled={Boolean(busy)}
              >
                {demoOffline ? <Wifi size={15} /> : <WifiOff size={15} />}
                {demoOffline ? 'Go online' : 'Go offline'}
              </button>
              <button type="button" className="btn-secondary btn w-full text-xs" onClick={handleAdvance} disabled={Boolean(busy)}>
                <Clock size={15} />
                {busy === 'advance' ? 'Advancing…' : 'Advance 24h'}
              </button>
              <button type="button" className="btn-secondary btn w-full text-xs" onClick={handleFailNext} disabled={Boolean(busy)}>
                <AlertTriangle size={15} />
                {demoState?.failNextUpload ? 'Fail armed (once)' : 'Force next upload to fail'}
              </button>
              <button type="button" className="btn-danger-outline btn w-full text-xs" onClick={() => setConfirmReset(true)} disabled={Boolean(busy)}>
                <RotateCcw size={15} />
                {txt('Reset demo data')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="flex items-center gap-1.5 rounded-full border border-[#B9C7D0] bg-white/95 px-3 py-2 text-xs font-semibold text-[#16212B] shadow-md hover:bg-white"
          >
            <FlaskConical size={14} className="text-[#0F5E59]" />
            {txt('Demo tools')}
            <ChevronUp size={13} className="text-muted" />
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmReset}
        title={txt('Reset demo data?')}
        message="This reseeds sample users, tasks, evidence and notifications in IndexedDB. Any accounts or tasks you created during this session will be removed."
        confirmText="Reset demo data"
        danger
        loading={busy === 'reset'}
        onClose={() => setConfirmReset(false)}
        onConfirm={handleReset}
      />
    </>
  );
}

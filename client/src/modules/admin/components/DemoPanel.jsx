import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios';
import { useToast } from '../../../components/Toast';

/**
 * Admin-only demo switches (contract §9). The server answers 404 when demo tools are off
 * (production or DEMO_TOOLS=false), and this panel then renders nothing.
 */
export default function DemoPanel() {
  const { success, error: toastError } = useToast();
  const [state, setState] = useState({ loading: true, error: '', demo: null, hidden: false });
  const [busy, setBusy] = useState('');
  const [lastResult, setLastResult] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const { data } = await api.get('/demo/state');
      setState({ loading: false, error: '', demo: data.data, hidden: false });
    } catch (err) {
      if (err.status === 404) setState({ loading: false, error: '', demo: null, hidden: true });
      else setState({ loading: false, error: err.message || 'Could not load demo state', demo: null, hidden: false });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (state.hidden) return null;

  const run = async (key, request, message) => {
    setBusy(key);
    try {
      const { data } = await request();
      setState((prev) => ({ ...prev, demo: data.data }));
      setLastResult(data.message || message);
      success(data.message || message);
      return data.data;
    } catch (err) {
      toastError(err.message || 'The demo action failed');
      return null;
    } finally {
      setBusy('');
    }
  };

  const demo = state.demo;
  const online = demo ? !demo.offline : true;

  return (
    <section className="card mt-6" aria-labelledby="demo-heading">
      <div className="card-header">
        <div>
          <h2 id="demo-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-500">Demo tools</h2>
          <p className="mt-1 text-xs text-slate-500">Switches for the demo walkthrough. Hidden in production.</p>
        </div>
        {demo && <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${online ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{online ? 'Network online' : 'Network offline'}</span>}
      </div>

      {state.loading && <p className="p-5 text-sm text-slate-500">Loading demo state…</p>}
      {state.error && (
        <div role="alert" className="m-5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {state.error} <button type="button" className="ml-2 underline" onClick={load}>Retry</button>
        </div>
      )}

      {demo && (
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-800">Simulated network</p>
            <p className="mt-1 text-xs text-slate-500">While offline, uploads and syncs fail as if the connection dropped.</p>
            <button type="button" className="btn-secondary mt-3 min-h-[48px] w-full" disabled={busy !== ''}
              onClick={() => run('offline', () => api.post('/demo/offline', { offline: online }), online ? 'Network set to offline' : 'Network set to online')}>
              {busy === 'offline' ? 'Saving…' : online ? 'Go offline' : 'Go online'}
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-800">Clock</p>
            <p className="mt-1 text-xs text-slate-500">Offset {demo.offsetHours || 0} h. Advancing runs the SLA check, so overdue items escalate now.</p>
            <button type="button" className="btn-secondary mt-3 min-h-[48px] w-full" disabled={busy !== ''}
              onClick={() => run('time', () => api.post('/demo/advance-time', { hours: 24 }), 'Clock advanced by 24 hours')}>
              {busy === 'time' ? 'Advancing…' : 'Advance 24 hours'}
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-800">Next upload</p>
            <p className="mt-1 text-xs text-slate-500">{demo.failNextUpload ? 'The next upload will fail once.' : 'The next upload will succeed.'}</p>
            <button type="button" className="btn-secondary mt-3 min-h-[48px] w-full" disabled={busy !== ''}
              onClick={() => run('fail', () => api.post('/demo/fail-next-upload', { fail: !demo.failNextUpload }), demo.failNextUpload ? 'Failure cleared' : 'The next upload will fail once')}>
              {busy === 'fail' ? 'Saving…' : demo.failNextUpload ? 'Clear failure' : 'Fail next upload'}
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-800">Reset runtime data</p>
            <p className="mt-1 text-xs text-slate-500">Clears queued uploads, local drafts and workflow drafts, and resets the switches. Tasks and accounts are kept.</p>
            {!confirmReset ? (
              <button type="button" className="btn-secondary mt-3 min-h-[48px] w-full" disabled={busy !== ''} onClick={() => setConfirmReset(true)}>Reset demo data…</button>
            ) : (
              <div className="mt-3 flex gap-2">
                <button type="button" className="btn-secondary min-h-[48px] flex-1" onClick={() => setConfirmReset(false)} disabled={busy !== ''}>Cancel</button>
                <button type="button" className="btn-primary min-h-[48px] flex-1" disabled={busy !== ''}
                  onClick={async () => { const result = await run('reset', () => api.post('/demo/reset', {}), 'Demo runtime data reset'); if (result) setConfirmReset(false); }}>
                  {busy === 'reset' ? 'Resetting…' : 'Confirm reset'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {lastResult && <p role="status" className="px-5 pb-4 text-xs text-slate-600">{lastResult}</p>}
    </section>
  );
}

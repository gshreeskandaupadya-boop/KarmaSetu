import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, CheckCircle2, XCircle, KeyRound } from 'lucide-react';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { workerRequestService } from '../services/workerRequestService';
import { StatusChip } from './ui';

const STATUS_LABEL = {
  requested: 'Waiting for Officer',
  accepted: 'Accepted · waiting for Admin',
  rejected: 'Rejected by Officer',
  issued: 'Account created',
};
const STATUS_TONE = { requested: 'warning', accepted: 'info', rejected: 'danger', issued: 'success' };

function fieldErr(err) {
  return err?.fieldErrors || err?.details?.fieldErrors || {};
}

/**
 * Add-worker request flow (mock/demo mode):
 * Supervisor requests "worker number x" -> Officer accepts -> Admin creates the
 * worker account and hands the credentials to the Officer.
 */
export function WorkerRequestPanel({ role }) {
  const { tx } = useLang();
  const toastApi = useToast();
  const { dataTick } = useAppData();
  const [items, setItems] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ workerNumber: '', name: '' });
  const [errors, setErrors] = useState({});
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      setLoadError('');
      setItems(await workerRequestService.list());
    } catch (err) {
      setLoadError(err?.message || 'Could not load worker requests.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const run = async (id, fn, okMessage) => {
    setBusyId(id);
    try {
      await fn();
      toastApi.toast(okMessage, 'success');
      await load();
    } catch (err) {
      toastApi.toast(err?.message || 'Something went wrong. Please try again.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const submitRequest = async (e) => {
    e.preventDefault();
    setErrors({});
    setBusyId('new');
    try {
      await workerRequestService.requestAddition({ workerNumber: form.workerNumber, name: form.name });
      setForm({ workerNumber: '', name: '' });
      toastApi.toast(tx('Request sent to your Officer.'), 'success');
      await load();
    } catch (err) {
      setErrors(fieldErr(err));
      if (!Object.keys(fieldErr(err)).length) toastApi.toast(err?.message || 'Could not send the request.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const credentialBlock = (item) => (
    <div className="mt-3 rounded-lg border border-[#B9D8D5] bg-[#F0FAF8] p-3 text-sm">
      <p className="flex items-center gap-1.5 font-semibold text-[#0F5E59]"><KeyRound size={15} /> {tx('Worker credentials')}</p>
      <p className="mt-1.5 text-[#16212B]">{tx('Username')}: <span className="font-mono font-semibold">{item.credentials.username}</span></p>
      <p className="text-[#16212B]">{tx('Temporary password')}: <span className="font-mono font-semibold">{item.credentials.temporaryPassword}</span></p>
      <p className="mt-1.5 text-xs text-muted">{tx('The worker must change this password at first sign-in.')}</p>
    </div>
  );

  const mine = items;

  return (
    <section className="card p-4 sm:p-5" aria-label={tx('Add worker requests')}>
      <div className="mb-3 flex items-center gap-2">
        <UserPlus size={18} className="text-[#0F5E59]" />
        <h2 className="text-base font-bold text-[#16212B]">{tx('Add worker requests')}</h2>
      </div>

      {role === 'Supervisor' && (
        <form onSubmit={submitRequest} className="mb-4 grid gap-3 sm:grid-cols-[160px_1fr_auto] sm:items-end" noValidate>
          <div>
            <label htmlFor="wr-number" className="label">{tx('Worker number')}</label>
            <input
              id="wr-number"
              type="number"
              min="1"
              max="999"
              inputMode="numeric"
              value={form.workerNumber}
              onChange={(e) => setForm((f) => ({ ...f, workerNumber: e.target.value }))}
              placeholder="e.g. 6"
              className="input"
              aria-invalid={Boolean(errors.workerNumber)}
            />
            {errors.workerNumber && <p className="mt-1 text-xs text-[#B3261E]">{tx(errors.workerNumber)}</p>}
            {form.workerNumber && <p className="mt-1 text-xs text-muted">{tx('Username will be')} worker{form.workerNumber}.demo</p>}
          </div>
          <div>
            <label htmlFor="wr-name" className="label">{tx('Worker full name')}</label>
            <input
              id="wr-name"
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={tx('Full name')}
              className="input"
              aria-invalid={Boolean(errors.name)}
            />
            {errors.name && <p className="mt-1 text-xs text-[#B3261E]">{tx(errors.name)}</p>}
          </div>
          <button type="submit" className="btn-primary" disabled={busyId === 'new'}>
            {busyId === 'new' ? tx('Sending…') : tx('Request worker')}
          </button>
        </form>
      )}

      {loadError && <p role="alert" className="mb-3 text-sm text-[#B3261E]">{tx(loadError)}</p>}

      {mine.length === 0 ? (
        <p className="text-sm text-muted">{tx('No worker requests yet.')}</p>
      ) : (
        <ul className="space-y-3">
          {mine.map((item) => (
            <li key={item.id} className="rounded-lg border border-[#E1E6EA] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-[#16212B]">{item.name} <span className="font-mono text-xs text-muted">· {item.username}</span></p>
                  <p className="text-xs text-muted">
                    {tx('Requested by')} {item.requestedByName} · {tx('Officer')}: {item.officerName}
                  </p>
                </div>
                <StatusChip label={tx(STATUS_LABEL[item.status] || item.status)} tone={STATUS_TONE[item.status] || 'muted'} />
              </div>

              {role === 'Officer' && item.status === 'requested' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-primary min-h-[44px]"
                    disabled={busyId === item.id}
                    onClick={() => run(item.id, () => workerRequestService.accept(item.id), tx('Request accepted. Admin will create the account.'))}
                  >
                    <CheckCircle2 size={16} /> {tx('Accept')}
                  </button>
                  <button
                    type="button"
                    className="btn-danger-outline min-h-[44px]"
                    disabled={busyId === item.id}
                    onClick={() => run(item.id, () => workerRequestService.reject(item.id), tx('Request rejected.'))}
                  >
                    <XCircle size={16} /> {tx('Reject')}
                  </button>
                </div>
              )}

              {role === 'Admin' && item.status === 'accepted' && (
                <div className="mt-3">
                  <button
                    type="button"
                    className="btn-primary min-h-[44px]"
                    disabled={busyId === item.id}
                    onClick={() => run(item.id, () => workerRequestService.provision(item.id), tx('Worker account created. Credentials handed to the Officer.'))}
                  >
                    {tx('Create account & hand credentials to Officer')}
                  </button>
                </div>
              )}

              {item.status === 'issued' && item.credentials && (role === 'Officer' || role === 'Admin') && credentialBlock(item)}
              {item.status === 'issued' && role === 'Supervisor' && (
                <p className="mt-2 text-xs text-muted">{tx('Account created. Your Officer has the sign-in details.')}</p>
              )}
              {item.status === 'rejected' && item.decisionNote && (
                <p className="mt-2 text-xs text-[#B3261E]">{tx('Reason')}: {item.decisionNote}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default WorkerRequestPanel;

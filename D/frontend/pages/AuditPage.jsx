import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { auditService } from '../services/auditService';
import { formatDateTime } from '../../../A/frontend/services/shared/format';
import { useLang } from '../../../A/frontend/contexts/LangContext';
import { useAppData } from '../../../A/frontend/contexts/DataContext';
import { useToast } from '../../../A/frontend/contexts/ToastContext';
import { StatusChip, Skeleton, EmptyState, ErrorState } from '../../../A/frontend/components/ui';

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
      toastApi.toast('Audit chain anchored.', 'success');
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
          <p className="mt-0.5 text-xs text-muted">Snapshots of the chain head — later history rewrites stay detectable.</p>
        </div>
        <button type="button" className="btn-primary text-xs" onClick={create} disabled={busy === 'create'}>
          {busy === 'create' ? 'Anchoring…' : t('createAnchor')}
        </button>
      </div>
      {anchors.length === 0 ? (
        <p className="mt-3 text-xs text-muted">No anchors yet. The first anchor is created automatically within a day, or anchor now.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#EEF1F3]">
          {anchors.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
              <span className="font-semibold text-[#16212B]">#{a.sequence}</span>
              <span className="font-mono text-muted">{String(a.hash || '').slice(0, 12)}…</span>
              <span className="text-muted">{formatDateTime(a.createdAt)}</span>
              {a.auto && <span className="rounded bg-[#EEF1F3] px-1.5 py-0.5 text-[10px] font-semibold text-muted">auto</span>}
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
          <p className="mt-1 text-xs text-muted">Append-only audit log linked by SHA-256 hashes</p>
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
        <label htmlFor="audit-search" className="label">Search</label>
        <input id="audit-search" className="input" placeholder="Action, person, hash..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {error && <ErrorState message={error} />}
      {loading ? (
        <Skeleton lines={4} />
      ) : !filtered.length ? (
        <EmptyState title="No audit entries match" />
      ) : (
        <>
          <div className="card hidden overflow-hidden lg:block">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFBFC] font-semibold text-muted">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-3 py-3">Time</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Actor</th>
                  <th className="px-4 py-3">Hash</th>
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

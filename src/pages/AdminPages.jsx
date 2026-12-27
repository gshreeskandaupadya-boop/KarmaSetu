import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus,
  ChevronRight,
  Search,
  Copy,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Users as UsersIcon,
} from 'lucide-react';
import { userService } from '../services/userService';
import { workflowService } from '../services/workflowService';
import { reportService } from '../services/reportService';
import { auditService } from '../services/auditService';
import { useAppData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useToast } from '../contexts/ToastContext';
import {
  StatusChip,
  Timeline,
  Skeleton,
  EmptyState,
  ErrorState,
  ConfirmDialog,
  Modal,
} from '../components/ui';
import { ROLES, VILLAGES, STAGE_LABELS, PRIORITIES } from '../services/shared/constants';
import { formatTime, normalizeStageKey } from '../services/shared/format';
import { WorkerRequestPanel } from '../components/WorkerRequestPanel';
import { txt } from '../i18nPages';

export function AdminOverviewPage() {
  const { schemes } = useAppData();
  const { dataTick } = useAppData();
  const { t, tScheme, tRelTime, tMsg } = useLang();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [verifyInfo, setVerifyInfo] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const summary = await reportService.getOverviewSummary();
      setData(summary);
      if (summary?.auditCheck) setVerifyInfo(summary.auditCheck);
    } catch (err) {
      setError(err?.message || t('couldNotLoadData'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  const runCheck = async () => {
    setVerifying(true);
    try {
      const res = await auditService.verifyChain();
      setVerifyInfo(res);
    } catch (err) {
      setVerifyInfo({ valid: false, message: err?.message || t('checkFailedMsg') });
    } finally {
      setVerifying(false);
    }
  };

  const cards = data?.cards || {};
  const countByScheme = (s) => {
    const row = (data?.tasksByScheme || []).find(
      (r) => r.schemeId === s.id || r.code === s.code || r.name === s.name
    );
    if (!row) return 0;
    if (typeof row.count === 'number') return row.count;
    if (typeof row.tasks === 'number') return row.tasks;
    return Array.isArray(row.tasks) ? row.tasks.length : 0;
  };
  const displaySchemes = schemes.length ? schemes : [{ id: 'sch-vbgramg', name: 'VB-G RAM G', code: 'VBGRAMG' }];
  const maxBar = Math.max(1, ...displaySchemes.map(countByScheme));

  const statCards = [
    { key: 'users', label: t('activeUsersCard'), value: cards.activeUsers ?? '—', sub: t('rolesCountSub', { count: cards.rolesCount ?? 4 }), color: 'text-[#16212B]' },
    { key: 'schemes', label: t('schemes'), value: cards.schemes ?? displaySchemes.length, sub: t('schemesSub', { primary: cards.primaryCount ?? 1, simulated: cards.simulatedCount ?? 2 }), color: 'text-[#16212B]' },
    { key: 'open', label: t('openTasks'), value: cards.openTasks ?? '—', sub: t('acrossVillagesSub', { count: cards.villages ?? 3 }), color: 'text-[#1F5FA8]' },
    { key: 'escalated', label: t('escalated'), value: cards.escalated ?? 0, sub: t('pastSla'), color: 'text-[#B3261E]' },
  ];

  const verifyDisplayMessage = verifyInfo?.valid
    ? verifyInfo.message
      ? tMsg(verifyInfo.message)
      : verifyInfo.checked
        ? t('noMismatchChecked', { count: verifyInfo.checked })
        : t('noMismatchOnly')
    : verifyInfo?.message
      ? tMsg(verifyInfo.message)
      : t('noMismatchDefault');

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="sr-only md:not-sr-only md:text-2xl md:font-bold md:text-[#16212B]">{t('platformOverview')}</h1>
          <p className="hidden text-sm text-muted md:block">{t('allSchemesThisMonth')}</p>
        </div>
        <div className="hidden shrink-0 gap-2.5 md:flex">
          <Link to="/admin/users" className="btn-outline">{t('addUser')}</Link>
          <Link to="/workflows" className="btn-primary">{t('newWorkflow')}</Link>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {loading && !data ? (
        <>
          <Skeleton cards={4} />
          <Skeleton lines={2} />
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
            {statCards.map((c) => (
              <div key={c.key} className="card p-4 sm:p-5">
                <p className="text-xs font-medium text-muted sm:text-sm">{c.label}</p>
                <p className={`mt-1 text-2xl font-extrabold sm:text-3xl ${c.color}`}>{c.value}</p>
                <p className="mt-1 text-[11px] text-muted sm:text-xs">{c.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="card p-5">
              <h2 className="mb-4 text-base font-bold text-[#16212B]">{t('tasksByScheme')}</h2>
              <div className="space-y-4">
                {displaySchemes.map((s) => {
                  const count = countByScheme(s);
                  const pct = Math.round((count / maxBar) * 100);
                  const schemeLabel = tScheme(s.name, s.name);
                  return (
                    <div key={s.id}>
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-[#16212B]">
                          {s.simulated ? t('schemeSimulatedFull', { name: schemeLabel }) : schemeLabel}
                        </span>
                        <span className="font-bold text-[#16212B]">{count}</span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EEF1F3]">
                        <div className="h-full rounded-full bg-[#0F5E59]" style={{ width: `${Math.max(count > 0 ? 6 : 0, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-5 text-xs text-muted">{t('tasksPinnedNote')}</p>
            </div>

            <div className="card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-bold text-[#16212B]">{t('recentActivity')}</h2>
                <Link to="/audit" className="text-xs font-semibold text-[#0F5E59] hover:underline">{t('viewAuditLog')}</Link>
              </div>
              <Timeline
                items={(data?.recentActivity || []).map((item) => ({
                  id: item.id,
                  title: item.label,
                  actorName: item.actorName,
                  meta: tRelTime(item.timeText),
                  context: '',
                }))}
              />
              {!(data?.recentActivity || []).length && <p className="text-xs text-muted">{t('noRecentActivity')}</p>}
            </div>
          </div>

          <div className="card flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#16212B]">{t('auditChainCheck')}</h2>
                <StatusChip label={t('tamperEvident')} tone="success" />
              </div>
              <p className="mt-1.5 text-sm text-muted">
                {verifyDisplayMessage}
              </p>
              {verifyInfo?.headHash && (
                <p className="mt-1 truncate font-mono text-[11px] text-muted">{t('headShortLabel', { hash: verifyInfo.headHash.slice(0, 28) })}</p>
              )}
            </div>
            <button type="button" className="btn-primary shrink-0" onClick={runCheck} disabled={verifying}>
              <ShieldCheck size={17} /> {verifying ? t('checking') : t('verifyChain')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function UsersPage() {
  const { t, tRole, tVillage, tScope, tStatus, tMsg } = useLang();
  const toastApi = useToast();
  const { dataTick } = useAppData();

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const emptyForm = { name: '', username: '', role: 'Worker', scope: 'Rampur', reportsTo: '', temporaryPassword: '' };
  const [form, setForm] = useState(emptyForm);
  const [formErrors, setFormErrors] = useState({});
  const [creating, setCreating] = useState(false);
  const [createdInfo, setCreatedInfo] = useState(null);

  const [mobileAddOpen, setMobileAddOpen] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', role: 'Worker', scope: 'Rampur', reportsTo: '' });
  const [editErrors, setEditErrors] = useState({});
  const [editSaving, setEditSaving] = useState(false);

  const [confirmAction, setConfirmAction] = useState(null); // { type: 'deactivate'|'activate', user }
  const [actionBusy, setActionBusy] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      setLoadError('');
      const list = await userService.listUsers({ all: true });
      setUsers(Array.isArray(list) ? list : []);
    } catch (err) {
      setLoadError(err?.message || 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers, dataTick]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all') {
        if (statusFilter === 'inactive' && u.isActive !== false) return false;
        if (statusFilter === 'active' && (u.isActive === false || u.status === 'locked')) return false;
        if (statusFilter === 'locked' && u.status !== 'locked') return false;
      }
      if (!needle) return true;
      return [u.name, u.username, u.employeeId, u.role, u.scopeLabel, u.reportsToName]
        .some((v) => String(v || '').toLowerCase().includes(needle));
    });
  }, [users, q, roleFilter, statusFilter]);

  const buildPayloadFromForm = (f) => {
    const base = { name: f.name.trim(), username: f.username.trim(), role: f.role };
    if (f.reportsTo) base.reportsTo = f.reportsTo;
    if (f.role === 'Worker') {
      base.villages = [f.scope];
      base.scope = f.scope;
    } else if (f.role === 'Supervisor') {
      base.villages = f.scope === 'all' ? [...VILLAGES] : [f.scope];
      base.scope = f.scope === 'all' ? '3 villages' : f.scope;
    } else if (f.role === 'Officer') {
      base.villages = [...VILLAGES];
      base.scopeLabel = 'Block A';
    } else {
      base.villages = [];
      base.scopeLabel = 'All schemes';
    }
    if (f.temporaryPassword && f.temporaryPassword.trim()) base.temporaryPassword = f.temporaryPassword.trim();
    return base;
  };

  const handleCreate = async (e) => {
    e?.preventDefault?.();
    setFormErrors({});
    setCreating(true);
    try {
      const res = await userService.createUser(buildPayloadFromForm(form));
      setCreatedInfo(res);
      setForm({ ...emptyForm, role: form.role });
      setMobileAddOpen(false);
      toastApi.toast(t('userCreatedToast', { username: res?.user?.username || '' }), 'success');
      loadUsers();
    } catch (err) {
      if (err?.fieldErrors) setFormErrors(err.fieldErrors);
      else if (err?.details?.fieldErrors) setFormErrors(err.details.fieldErrors);
      toastApi.toast(tMsg(err?.message) || t('couldNotLoadData'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (u) => {
    setEditUser(u);
    setEditForm({
      name: u.name || '',
      role: u.role || 'Worker',
      scope: (u.villages && u.villages[0]) || 'Rampur',
      reportsTo: u.reportsTo || '',
    });
    setEditErrors({});
  };

  const handleEditSave = async (e) => {
    e.preventDefault();
    if (!editUser) return;
    setEditSaving(true);
    setEditErrors({});
    try {
      const patch = { name: editForm.name, role: editForm.role };
      if (editForm.reportsTo !== undefined) patch.reportsTo = editForm.reportsTo;
      if (editForm.role === 'Worker') patch.villages = [editForm.scope];
      else if (editForm.role === 'Supervisor') patch.villages = editForm.scope === 'all' ? [...VILLAGES] : [editForm.scope];
      else if (editForm.role === 'Officer') patch.villages = [...VILLAGES];
      else patch.villages = [];
      await userService.updateUser(editUser.id, patch);
      setEditUser(null);
      toastApi.toast(t('userUpdatedToast'), 'success');
      loadUsers();
    } catch (err) {
      if (err?.fieldErrors) setEditErrors(err.fieldErrors);
      toastApi.toast(tMsg(err?.message) || t('couldNotLoadData'), 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const handleUnlock = async (u) => {
    try {
      await userService.unlockUser(u.id);
      toastApi.toast(t('userUnlockedToast', { name: u.name }), 'success');
      loadUsers();
    } catch (err) {
      toastApi.toast(tMsg(err?.message) || t('couldNotLoadData'), 'error');
    }
  };

  const runStatusChange = async () => {
    if (!confirmAction?.user) return;
    setActionBusy(true);
    try {
      if (confirmAction.type === 'anonymize') {
        await userService.anonymizeUser(confirmAction.user.id);
        toastApi.toast(t('userAnonymizedToast'), 'success');
      } else {
        await userService.setUserActive(confirmAction.user.id, confirmAction.type === 'activate');
        toastApi.toast(confirmAction.type === 'activate' ? t('userActivatedToast') : t('userDeactivatedToast'), 'success');
      }
      setConfirmAction(null);
      loadUsers();
    } catch (err) {
      toastApi.toast(tMsg(err?.message) || t('couldNotLoadData'), 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const statusTone = (u) => (u.status === 'locked' ? 'danger' : u.isActive === false ? 'muted' : 'success');

  const renderAddForm = (idPrefix) => (
    <form onSubmit={handleCreate} className="space-y-3" noValidate>
      <div>
        <label htmlFor={`${idPrefix}-name`} className="label">{t('fullNameLabel')}</label>
        <input
          id={`${idPrefix}-name`}
          className={`input ${formErrors.name ? 'input-error' : ''}`}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder={txt('Kavita Singh')}
        />
        {formErrors.name && <p className="field-error">{tMsg(formErrors.name)}</p>}
      </div>
      <div>
        <label htmlFor={`${idPrefix}-username`} className="label">{t('employeeIdUsername')}</label>
        <input
          id={`${idPrefix}-username`}
          className={`input ${formErrors.username ? 'input-error' : ''}`}
          value={form.username}
          onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
          placeholder={txt('worker4.demo')}
        />
        {formErrors.username && <p className="field-error">{tMsg(formErrors.username)}</p>}
      </div>
      <div>
        <label htmlFor={`${idPrefix}-role`} className="label">{t('role')}</label>
        <select
          id={`${idPrefix}-role`}
          className="input"
          value={form.role}
          onChange={(e) => {
            const r = e.target.value;
            setForm((f) => ({ ...f, role: r, reportsTo: '', scope: r === 'Worker' || r === 'Supervisor' ? (f.scope === 'all' ? 'Rampur' : f.scope) : 'Rampur' }));
          }}
        >
          {ROLES.map((r) => <option key={r} value={r}>{tRole(r, r)}</option>)}
        </select>
      </div>
      {form.role !== 'Admin' && (
        <div>
          <label htmlFor={`${idPrefix}-reportsTo`} className="label">
            {form.role === 'Worker'
              ? 'Reports to (Supervisor)'
              : form.role === 'Supervisor'
                ? 'Reports to (Officer)'
                : 'Reports to (Admin)'}
          </label>
          <select
            id={`${idPrefix}-reportsTo`}
            className={`input ${formErrors.reportsTo ? 'input-error' : ''}`}
            value={form.reportsTo}
            onChange={(e) => setForm((f) => ({ ...f, reportsTo: e.target.value }))}
          >
            <option value="">{form.role === 'Officer' ? 'Auto-assign Admin' : 'Select manager...'}</option>
            {users
              .filter((u) => {
                if (form.role === 'Worker') return u.role === 'Supervisor' && u.isActive !== false;
                if (form.role === 'Supervisor') return u.role === 'Officer' && u.isActive !== false;
                if (form.role === 'Officer') return u.role === 'Admin' && u.isActive !== false;
                return false;
              })
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role})
                </option>
              ))}
          </select>
          {formErrors.reportsTo && <p className="field-error">{tMsg(formErrors.reportsTo)}</p>}
        </div>
      )}
      {(form.role === 'Worker' || form.role === 'Supervisor') && (
        <div>
          <label htmlFor={`${idPrefix}-scope`} className="label">{form.role === 'Worker' ? t('villageScopeWorker') : t('villageScopeGeneric')}</label>
          <select
            id={`${idPrefix}-scope`}
            className={`input ${formErrors.scope ? 'input-error' : ''}`}
            value={form.scope}
            onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value }))}
          >
            {form.role === 'Supervisor' && <option value="all">{t('threeVillages')}</option>}
            {VILLAGES.map((v) => <option key={v} value={v}>{tVillage(v, v)}</option>)}
          </select>
          {formErrors.scope && <p className="field-error">{tMsg(formErrors.scope)}</p>}
        </div>
      )}
      <div>
        <label htmlFor={`${idPrefix}-temphint`} className="label">{t('tempPasswordOptional')}</label>
        <input
          id={`${idPrefix}-temphint`}
          className="input"
          value={form.temporaryPassword}
          onChange={(e) => setForm((f) => ({ ...f, temporaryPassword: e.target.value }))}
          placeholder={t('autoGeneratedBlank')}
        />
        {formErrors.temporaryPassword && <p className="field-error">{tMsg(formErrors.temporaryPassword)}</p>}
      </div>
      <p className="rounded-lg bg-[#F5F7F8] p-2.5 text-xs text-muted">
        {t('tempPasswordHint')}
      </p>
      <button type="submit" className="btn-primary w-full" disabled={creating}>
        {creating ? t('creating') : idPrefix === 'side' ? t('createUser') : t('addUser')}
      </button>
    </form>
  );

  return (
    <div className="space-y-4">
      <WorkerRequestPanel role="Admin" />
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] lg:text-2xl">{t('usersAndRoles')}</h1>
          <p className="mt-0.5 text-sm text-muted">{t('createAccountsControlAccess')}</p>
        </div>
        <p className="hidden text-sm text-muted lg:block">{t('activeUsersAcrossVillages', { count: users.filter((u) => u.isActive).length, villages: VILLAGES.length })}</p>
        <button type="button" className="btn-primary ml-auto" onClick={() => setMobileAddOpen(true)}>
          <Plus size={17} /> {t('addUser')}
        </button>
      </div>

      {createdInfo?.temporaryPassword && (
        <div className="rounded-xl border border-[#B7DFC8] bg-[#E8F5EE] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-[#1F7A4D]">{t('accountCreatedBanner', { name: createdInfo.user?.name, username: createdInfo.user?.username })}</p>
            <button type="button" className="text-xs font-semibold text-muted hover:underline" onClick={() => setCreatedInfo(null)}>{t('dismiss')}</button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-[#16212B]">{t('tempPasswordColon')}</span>
            <code data-testid="temporary-password" className="rounded-md bg-white px-3 py-1.5 font-mono text-base font-bold text-[#0F5E59]">
              {createdInfo.temporaryPassword}
            </code>
            <button
              type="button"
              className="btn-outline min-h-[36px] px-2.5 py-1 text-xs"
              onClick={() => {
                try {
                  navigator.clipboard?.writeText(createdInfo.temporaryPassword);
                  toastApi.toast(t('tempPasswordCopied'), 'success');
                } catch {
                  toastApi.toast(t('copyUnavailableSelect'), 'info');
                }
              }}
            >
              <Copy size={14} /> {t('copy')}
            </button>
          </div>
          <p className="mt-2 text-xs text-[#1F7A4D]">{t('shownOnceNote')}</p>
        </div>
      )}

      {loadError && <ErrorState message={loadError} onRetry={loadUsers} />}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="card grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="user-search" className="label">{t('search')}</label>
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  id="user-search"
                  className="input pl-8"
                  placeholder={t('nameOrIdPlaceholder')}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label htmlFor="user-role-filter" className="label">{t('role')}</label>
              <select id="user-role-filter" className="input" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                <option value="all">{t('allRoles')}</option>
                {ROLES.map((r) => <option key={r} value={r}>{tRole(r, r)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="user-status-filter" className="label">{t('status')}</label>
              <select id="user-status-filter" className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">{t('allStatuses')}</option>
                <option value="active">{t('active')}</option>
                <option value="locked">{t('locked')}</option>
                <option value="inactive">{t('deactivated')}</option>
              </select>
            </div>
          </div>

          {loading ? (
            <Skeleton lines={5} />
          ) : filtered.length === 0 ? (
            <EmptyState title={t('noUsersMatch')} description={t('noUsersMatchDesc')} icon={UsersIcon} />
          ) : (
            <>
              <div className="card hidden overflow-hidden lg:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#EEF1F3] bg-[#FAFBFC] text-xs font-semibold text-muted">
                    <tr>
                      <th className="px-4 py-3">{t('userCol')}</th>
                      <th className="px-3 py-3">{t('role')}</th>
                      <th className="px-3 py-3">{t('scopeCol')}</th>
                      <th className="px-3 py-3">{t('status')}</th>
                      <th className="px-4 py-3 text-right">{t('actionsCol')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F4F6]">
                    {filtered.map((u) => {
                      const rawScope = u.scopeLabel || (u.villages || []).join(', ') || '—';
                      const rawStatus = u.statusLabel || (u.isActive ? 'Active' : 'Deactivated');
                      return (
                        <tr key={u.id}>
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-[#16212B]">{u.name}</p>
                            <p className="text-xs text-muted">{u.username}</p>
                            {u.reportsToName && (
                              <p className="text-[11px] text-[#0F5E59]">Reports to: {u.reportsToName}</p>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-[#16212B]">{tRole(u.role, u.role)}</td>
                          <td className="px-3 py-3.5 text-muted">{tScope(rawScope, rawScope)}</td>
                          <td className="px-3 py-3.5">
                            <StatusChip label={tStatus(rawStatus, rawStatus)} tone={statusTone(u)} />
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <button type="button" className="btn-secondary btn min-h-[36px] px-2.5 py-1 text-xs" onClick={() => openEdit(u)}>{t('edit')}</button>
                              {u.status === 'locked' && (
                                <button type="button" className="btn-outline min-h-[36px] px-2.5 py-1 text-xs" onClick={() => handleUnlock(u)}>{t('unlock')}</button>
                              )}
                              {!String(u.email || '').startsWith('anonymized-') && (
                                <button type="button" className="btn-danger-outline min-h-[36px] px-2.5 py-1 text-xs" onClick={() => setConfirmAction({ type: 'anonymize', user: u })}>{t('anonymizeUser')}</button>
                              )}
                              {u.isActive ? (
                                <button type="button" className="btn-danger-outline min-h-[36px] px-2.5 py-1 text-xs" onClick={() => setConfirmAction({ type: 'deactivate', user: u })}>{t('deactivate')}</button>
                              ) : (
                                <button type="button" className="btn-outline min-h-[36px] px-2.5 py-1 text-xs" onClick={() => setConfirmAction({ type: 'activate', user: u })}>{t('activate')}</button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2.5 lg:hidden">
                {filtered.map((u) => {
                  const rawScope = u.scopeLabel || (u.villages || []).join(', ');
                  const rawStatus = u.statusLabel || (u.isActive ? 'Active' : 'Deactivated');
                  return (
                    <div key={u.id} className="card p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-base font-bold text-[#16212B]">{u.name}</p>
                          <p className="mt-0.5 text-xs text-muted">{tRole(u.role, u.role)} · {tScope(rawScope, rawScope)}</p>
                          <p className="mt-0.5 text-xs text-muted">{u.username}</p>
                          {u.reportsToName && (
                            <p className="mt-0.5 text-xs font-medium text-[#0F5E59]">Reports to: {u.reportsToName}</p>
                          )}
                        </div>
                        <StatusChip label={tStatus(rawStatus, rawStatus)} tone={statusTone(u)} />
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className="btn-secondary min-h-[44px] px-3 text-xs" onClick={() => openEdit(u)}>{t('edit')}</button>
                        {u.status === 'locked' && (
                          <button type="button" className="btn-outline min-h-[44px] px-3 text-xs" onClick={() => handleUnlock(u)}>{t('unlock')}</button>
                        )}
                        {!String(u.email || '').startsWith('anonymized-') && (
                          <button type="button" className="btn-danger-outline min-h-[44px] px-3 text-xs" onClick={() => setConfirmAction({ type: 'anonymize', user: u })}>{t('anonymizeUser')}</button>
                        )}
                        {u.isActive ? (
                          <button type="button" className="btn-danger-outline min-h-[44px] px-3 text-xs" onClick={() => setConfirmAction({ type: 'deactivate', user: u })}>{t('deactivate')}</button>
                        ) : (
                          <button type="button" className="btn-outline min-h-[44px] px-3 text-xs" onClick={() => setConfirmAction({ type: 'activate', user: u })}>{t('activate')}</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

        </div>

        <div className="hidden lg:block">
          <div className="card sticky top-24 p-5">
            <h2 className="mb-3 text-lg font-bold text-[#16212B]">{t('addUser')}</h2>
            {renderAddForm('side')}
          </div>
        </div>
      </div>

      <Modal open={mobileAddOpen} onClose={() => setMobileAddOpen(false)} variant="sheet">
        <div className="max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 md:rounded-2xl md:max-w-[480px]" role="dialog" aria-modal="true" aria-label={t('addUser')}>
          <h2 className="mb-4 text-lg font-bold text-[#16212B]">{t('addUser')}</h2>
          {renderAddForm('add-user')}
          <button type="button" className="btn-secondary mt-2 w-full" onClick={() => setMobileAddOpen(false)}>{t('cancel')}</button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(editUser)}
        title={t('editUser')}
        onClose={() => setEditUser(null)}
        onConfirm={handleEditSave}
        confirmText={t('saveChanges')}
        loading={editSaving}
      >
        <form onSubmit={handleEditSave} className="space-y-3" onClick={(e) => e.stopPropagation()}>
          <div>
            <label htmlFor="edit-user-name" className="label">{t('fullNameLabel')}</label>
            <input id="edit-user-name" className="input" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="edit-user-role" className="label">{t('role')}</label>
            <select id="edit-user-role" className="input" value={editForm.role} onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value }))}>
              {ROLES.map((r) => <option key={r} value={r}>{tRole(r, r)}</option>)}
            </select>
          </div>
          {(editForm.role === 'Worker' || editForm.role === 'Supervisor') && (
            <div>
              <label htmlFor="edit-user-scope" className="label">{t('scopeCol')}</label>
              <select id="edit-user-scope" className="input" value={editForm.scope} onChange={(e) => setEditForm((f) => ({ ...f, scope: e.target.value }))}>
                {editForm.role === 'Supervisor' && <option value="all">{t('threeVillages')}</option>}
                {VILLAGES.map((v) => <option key={v} value={v}>{tVillage(v, v)}</option>)}
              </select>
            </div>
          )}
          {editForm.role !== 'Admin' && (
            <div>
              <label htmlFor="edit-user-reportsTo" className="label">
                {editForm.role === 'Worker'
                  ? 'Reports to (Supervisor)'
                  : editForm.role === 'Supervisor'
                    ? 'Reports to (Officer)'
                    : 'Reports to (Admin)'}
              </label>
              <select
                id="edit-user-reportsTo"
                className="input"
                value={editForm.reportsTo || ''}
                onChange={(e) => setEditForm((f) => ({ ...f, reportsTo: e.target.value }))}
              >
                <option value="">{editForm.role === 'Officer' ? 'Auto-assign Admin' : 'None'}</option>
                {users
                  .filter((u) => {
                    if (u.id === editUser?.id) return false;
                    if (editForm.role === 'Worker') return u.role === 'Supervisor' && u.isActive !== false;
                    if (editForm.role === 'Supervisor') return u.role === 'Officer' && u.isActive !== false;
                    if (editForm.role === 'Officer') return u.role === 'Admin' && u.isActive !== false;
                    return false;
                  })
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
              </select>
            </div>
          )}
          {editErrors.name && <p className="field-error">{tMsg(editErrors.name)}</p>}
          {editErrors.role && <p className="field-error">{tMsg(editErrors.role)}</p>}
          <button type="submit" className="hidden">{t('saveChanges')}</button>
        </form>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'anonymize'
            ? t('anonymizeQuestion', { name: confirmAction?.user?.name })
            : confirmAction?.type === 'deactivate'
              ? t('deactivateQuestion', { name: confirmAction?.user?.name })
              : t('activateQuestion', { name: confirmAction?.user?.name })
        }
        message={
          confirmAction?.type === 'anonymize'
            ? t('anonymizeConfirmMsg')
            : confirmAction?.type === 'deactivate'
              ? t('deactivateConfirmMsg')
              : t('activateConfirmMsg')
        }
        confirmText={confirmAction?.type === 'anonymize' ? t('anonymizeUser') : confirmAction?.type === 'deactivate' ? t('deactivate') : t('activate')}
        danger={confirmAction?.type === 'deactivate' || confirmAction?.type === 'anonymize'}
        loading={actionBusy}
        onClose={() => setConfirmAction(null)}
        onConfirm={runStatusChange}
      />
    </div>
  );
}

export function SchemesPage() {
  const { user } = useAuth();
  const { t, tScheme, tWorkflow, tMsg } = useLang();
  const toastApi = useToast();
  const { dataTick } = useAppData();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editScheme, setEditScheme] = useState(null);
  const [desc, setDesc] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await workflowService.listSchemes();
      const detailed = await Promise.all(
        (list || []).map(async (s) => {
          try {
            const d = await workflowService.getScheme(s.id);
            return { ...s, liveWorkflow: d.liveWorkflow, taskCount: d.taskCount, openTaskCount: d.openTaskCount, versionsCount: (d.workflows || []).length };
          } catch {
            return { ...s };
          }
        })
      );
      setRows(detailed);
    } catch (err) {
      setError(err?.message || t('couldNotLoadData'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#16212B]">{t('schemes')}</h1>
        <p className="mt-1 text-sm text-muted">{t('schemesSubtitle')}</p>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={3} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => (
            <div key={s.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">{s.code}</p>
                  <h2 className="mt-0.5 text-lg font-bold text-[#16212B]">{tScheme(s.name, s.name)}</h2>
                </div>
                <StatusChip label={s.isPrimary ? t('primary') : t('simulated')} tone={s.isPrimary ? 'primary' : 'muted'} />
              </div>
              <p className="mt-3 line-clamp-3 text-sm text-muted">{s.description || t('schemeConfigDefault')}</p>
              <div className="mt-4 space-y-1.5 rounded-lg bg-[#F5F7F8] p-3 text-xs">
                <p className="text-muted">{t('liveWorkflowLabel')} <span className="font-semibold text-[#16212B]">{s.liveWorkflow ? `${tWorkflow(s.liveWorkflow.name, s.liveWorkflow.name)} · v${s.liveWorkflow.version}` : '—'}</span></p>
                <p className="text-muted">{t('tasksCol')}: <span className="font-semibold text-[#16212B]">{t('tasksCountSummary', { total: s.taskCount ?? 0, open: s.openTaskCount ?? 0 })}</span></p>
                <p className="text-muted">{t('publishedVersionsLabel')} <span className="font-semibold text-[#16212B]">{s.versionsCount ?? 0}</span></p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 pt-1">
                <Link to={`/workflows?scheme=${encodeURIComponent(s.id)}`} className="btn-outline flex-1 text-xs">
                  {t('openWorkflowBuilder')}
                </Link>
                {user?.role === 'Admin' && (
                  <button type="button" className="btn-secondary min-h-[42px] px-3 text-xs" onClick={() => { setEditScheme(s); setDesc(s.description || ''); }}>
                    {t('edit')}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(editScheme)}
        title={t('editSchemeTitle', { name: editScheme?.name ? tScheme(editScheme.name, editScheme.name) : t('scheme').toLowerCase() })}
        onClose={() => setEditScheme(null)}
        onConfirm={async () => {
          try {
            await workflowService.updateScheme(editScheme.id, { description: desc });
            toastApi.toast(t('schemeUpdatedToast'), 'success');
            setEditScheme(null);
            load();
          } catch (err) {
            toastApi.toast(tMsg(err?.message) || t('couldNotLoadData'), 'error');
          }
        }}
        confirmText={t('saveChanges')}
        cancelText={t('cancel')}
      >
        <label htmlFor="scheme-desc" className="label">{t('description')}</label>
        <textarea id="scheme-desc" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} />
      </ConfirmDialog>
    </div>
  );
}

const BUILDER_STAGE_OPTIONS = [
  { key: 'in_progress', label: 'In progress' },
  { key: 'submitted', label: 'Evidence submitted' },
  { key: 'review', label: 'Review' },
  { key: 'correction', label: 'Correction' },
  { key: 'verification', label: 'Verification' },
  { key: 'closed', label: 'Closed' },
];

export function WorkflowBuilderPage() {
  const { t, tScheme, tWorkflow, tStage, tRole, tMsg } = useLang();
  const { user } = useAuth();
  const { schemes, selectedSchemeId, setSelectedSchemeId, dataTick } = useAppData();
  const toastApi = useToast();
  const [searchParams] = useSearchParams();

  const queryScheme = searchParams.get('scheme') || selectedSchemeId || 'sch-vbgramg';
  const [builder, setBuilder] = useState(null);
  const [localStages, setLocalStages] = useState([]);
  const [evRules, setEvRules] = useState({ minPhotos: 2, requireLocation: true, requireRemark: true });
  const [checklistText, setChecklistText] = useState('');
  const [selectedKey, setSelectedKey] = useState('review');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [validationResult, setValidationResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  const canEdit = user?.role === 'Admin';
  const currentSchemeId = builder?.schemeId || queryScheme;
  const currentSchemeList = schemes.length ? schemes : [{ id: 'sch-vbgramg', name: 'VB-G RAM G' }];

  useEffect(() => {
    if (queryScheme && queryScheme !== selectedSchemeId && schemes.some((s) => s.id === queryScheme)) {
      setSelectedSchemeId(queryScheme);
    }
  }, [queryScheme, selectedSchemeId, schemes, setSelectedSchemeId]);

  const loadBuilder = useCallback(async (schemeKey) => {
    try {
      setError('');
      const b = await workflowService.getBuilderState({ schemeId: schemeKey || queryScheme });
      setBuilder(b);
      const stagesFromWf = (b?.stages || b?.workflow?.stages || []).map((s) => ({ ...s }));
      setLocalStages(stagesFromWf);
      setEvRules({ ...(b?.workflow?.evidenceRules || { minPhotos: 2, requireLocation: true, requireRemark: true }) });
      setChecklistText((b?.workflow?.reviewChecklist || []).join('\n'));
      setDirty(false);
    } catch (err) {
      setError(err?.message || 'Could not load workflow builder.');
    } finally {
      setLoading(false);
    }
  }, [queryScheme]);

  useEffect(() => {
    setLoading(true);
    loadBuilder(queryScheme);
  }, [queryScheme, loadBuilder]);

  const liveVersion = builder?.liveVersion ?? builder?.liveWorkflow?.version ?? 3;
  const draftVersion = builder?.workflow?.version || builder?.nextVersion || liveVersion + 1;
  const wfName = builder?.workflow?.name || 'Village road';
  const schemeLabelName = builder?.scheme?.name || builder?.schemeName || 'VB-G RAM G';

  const selectStage = (st) => {
    setSelectedKey(st.key || st.id);
    setMobileEditorOpen(true);
  };

  const updateStageByKey = (key, patch) => {
    setLocalStages((list) => list.map((s) => ((s.key || s.id) === key ? { ...s, ...patch } : s)));
    setDirty(true);
  };

  const handleAddStage = () => {
    const newKey = `extra_${Date.now().toString(36)}`;
    const extra = {
      key: newKey,
      id: newKey,
      label: t('additionalFieldCheck'),
      responsibleRole: 'Worker',
      slaHours: 24,
      approveTo: 'review',
      rejectTo: 'correction',
      escalationTarget: 'Officer',
      evidenceSummary: '2 photos',
      requiredEvidence: '2 photos',
      isExtra: true,
    };
    setLocalStages((list) => {
      // Insert before Verification (or append near end).
      const idx = list.findIndex((s) => s.key === 'verification');
      const next = [...list];
      if (idx >= 0) next.splice(idx, 0, extra);
      else next.push(extra);
      return next;
    });
    setSelectedKey(newKey);
    setDirty(true);
    setMobileEditorOpen(true);
  };

  const selectedStage =
    localStages.find((s) => (s.key || s.id) === selectedKey) || localStages[0] || null;
  const selectedStageIndex = localStages.findIndex(
    (s) => (s.key || s.id) === (selectedStage?.key || selectedStage?.id)
  );
  const selectedStageHeading =
    selectedStageIndex >= 0
      ? t('stageHeading', { num: selectedStageIndex + 1, label: tStage(selectedStage.key, selectedStage.label || STAGE_LABELS[selectedStage.key] || selectedStage.key || 'Stage') })
      : t('stageSettings');

  const payloadForService = () => {
    // Canonical 7 stage payloads for mock/http workflow engine; extra custom stages are preserved in review checklist notes.
    const effectiveStages = localStages.length ? localStages : (builder?.stages || builder?.workflow?.stages || []);
    const canonicalKeys = ['assigned', 'in_progress', 'submitted', 'review', 'correction', 'verification', 'closed'];
    const canonicalStages = canonicalKeys
      .map((k) => effectiveStages.find((s) => s.key === k))
      .filter(Boolean)
      .map((s) => ({
        key: s.key,
        label: s.label,
        responsibleRole: s.responsibleRole || s.role,
        slaHours: s.key === 'closed' ? null : Number(s.slaHours),
        approveTo: s.approveTo,
        rejectTo: s.rejectTo,
        escalationTarget: s.escalationTarget,
      }));
    const extraLabels = effectiveStages
      .filter((s) => !canonicalKeys.includes(s.key))
      .map((s) => `Extra check: ${s.label}`);

    const fallbackChecklist = builder?.workflow?.reviewChecklist || [];
    const rawChecklist = checklistText.trim() ? checklistText.split('\n') : fallbackChecklist;
    const baseChecklist = rawChecklist.map((x) => String(x || '').trim()).filter(Boolean).filter((x) => !x.startsWith('Extra check:'));
    return {
      schemeId: currentSchemeId,
      name: wfName,
      stages: canonicalStages,
      evidenceRules: {
        minPhotos: Number(evRules.minPhotos) || 2,
        requireLocation: Boolean(evRules.requireLocation),
        requireRemark: Boolean(evRules.requireRemark),
      },
      reviewChecklist: [...baseChecklist, ...extraLabels],
    };
  };

  const handleValidate = async () => {
    if (loading) return;
    setBusy('validate');
    setValidationResult(null);
    try {
      const res = await workflowService.validateWorkflow(payloadForService());
      setValidationResult(res);
      if (res?.valid) toastApi.toast(t('validationPassedToast'), 'success');
      else toastApi.toast(t('validationFixToast'), 'warning');
    } catch (err) {
      setValidationResult({ valid: false, errors: [err?.message || t('workflowNeedsAttention')] });
    } finally {
      setBusy('');
    }
  };

  const handleSaveDraft = async () => {
    setBusy('save');
    try {
      const saved = await workflowService.saveWorkflowDraft(payloadForService());
      toastApi.toast(t('draftVersionSavedToast', { version: saved.version }), 'success');
      await loadBuilder(currentSchemeId);
    } catch (err) {
      toastApi.toast(tMsg(err?.message) || t('couldNotLoadData'), 'error');
    } finally {
      setBusy('');
    }
  };

  const handlePublish = async () => {
    if (!canEdit) return;
    setBusy('publish');
    try {
      const saved = await workflowService.saveWorkflowDraft(payloadForService());
      const pub = await workflowService.publishWorkflow({ id: saved.id, schemeId: saved.schemeId });
      toastApi.toast(t('workflowPublishedToast', { version: pub.version }), 'success');
      setValidationResult({ valid: true, errors: [] });
      await loadBuilder(currentSchemeId);
    } catch (err) {
      const errs = err?.details?.errors || (err?.message ? [err.message] : [t('workflowNeedsAttention')]);
      setValidationResult({ valid: false, errors: errs });
      toastApi.toast(tMsg(err?.message) || t('couldNotLoadData'), 'error');
    } finally {
      setBusy('');
    }
  };

  const renderEditorFields = (prefix) => {
    if (!selectedStage) return null;
    const k = selectedStage.key;
    const isClosed = k === 'closed';
    const isFixed = ['assigned', 'in_progress', 'submitted'].includes(k);
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold text-[#16212B]">{tStage(k, selectedStage.label || STAGE_LABELS[k])}</p>
          {selectedStage.isExtra && canEdit && (
            <button
              type="button"
              className="text-xs font-semibold text-[#B3261E] hover:underline"
              onClick={() => {
                setLocalStages((list) => list.filter((s) => s.key !== k));
                setSelectedKey('review');
                setDirty(true);
              }}
            >
              {t('removeStage')}
            </button>
          )}
        </div>

        <div>
          <label htmlFor={`${prefix}-role`} className="label">{t('responsibleRole')}</label>
          <select
            id={`${prefix}-role`}
            className="input"
            disabled={!canEdit}
            value={selectedStage.responsibleRole || selectedStage.role || 'Worker'}
            onChange={(e) => updateStageByKey(k, { responsibleRole: e.target.value, role: e.target.value })}
          >
            {['Officer', 'Worker', 'Supervisor', 'Admin'].map((r) => <option key={r} value={r}>{tRole(r, r)}</option>)}
          </select>
        </div>

        {!isClosed && (
          <div>
            <label htmlFor={`${prefix}-sla`} className="label">{t('timeLimitSla')}</label>
            <div className="relative">
              <input
                id={`${prefix}-sla`}
                type="number"
                min="1"
                max="720"
                className="input pr-14"
                disabled={!canEdit}
                value={selectedStage.slaHours ?? ''}
                onChange={(e) => updateStageByKey(k, { slaHours: e.target.value })}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">{t('hoursUnit')}</span>
            </div>
          </div>
        )}

        <div>
          <span className="label">{t('requiredEvidence')}</span>
          <div className="rounded-lg bg-[#F5F7F8] p-3 text-xs text-muted">
            {k === 'assigned' || isClosed
              ? t('noPhotoNeededStep')
              : t('evidenceSpecLine', {
                  min: Number(evRules.minPhotos) || 0,
                  loc: evRules.requireLocation ? ` · ${t('deviceReported')} ${t('location').toLowerCase()}` : '',
                  rem: evRules.requireRemark ? ` · ${t('remark')}` : '',
                })}
          </div>
        </div>

        {!isFixed && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            {!isClosed && (
              <div>
                <label htmlFor={`${prefix}-approve`} className="label">{t('ifApprovedGoTo')}</label>
                <select
                  id={`${prefix}-approve`}
                  className="input"
                  disabled={!canEdit}
                  value={selectedStage.approveTo || 'verification'}
                  onChange={(e) => updateStageByKey(k, { approveTo: e.target.value })}
                >
                  {BUILDER_STAGE_OPTIONS.map((o) => <option key={o.key} value={o.key}>{tStage(o.key, o.label)}</option>)}
                </select>
              </div>
            )}
            {!isClosed && (
              <div>
                <label htmlFor={`${prefix}-reject`} className="label">{t('ifRejectedGoTo')}</label>
                <select
                  id={`${prefix}-reject`}
                  className="input"
                  disabled={!canEdit}
                  value={selectedStage.rejectTo || 'correction'}
                  onChange={(e) => updateStageByKey(k, { rejectTo: e.target.value })}
                >
                  {BUILDER_STAGE_OPTIONS.map((o) => <option key={o.key} value={o.key}>{tStage(o.key, o.label)}</option>)}
                </select>
              </div>
            )}
          </div>
        )}

        {!isClosed && (
          <div>
            <label htmlFor={`${prefix}-esc`} className="label">{t('ifTimeMissed')}</label>
            <select
              id={`${prefix}-esc`}
              className="input"
              disabled={!canEdit}
              value={selectedStage.escalationTarget || 'Officer'}
              onChange={(e) => updateStageByKey(k, { escalationTarget: e.target.value })}
            >
              <option value="Supervisor">{t('escalateToRole', { role: tRole('Supervisor', 'Supervisor') })}</option>
              <option value="Officer">{t('escalateToRole', { role: tRole('Officer', 'Officer') })}</option>
              <option value="Admin">{t('escalateToRole', { role: tRole('Admin', 'Admin') })}</option>
            </select>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {currentSchemeList.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              setLoading(true);
              setSelectedSchemeId(s.id);
              const url = new URL(window.location.href);
              url.searchParams.set('scheme', s.id);
              window.history.replaceState({}, '', url.toString());
              loadBuilder(s.id).finally(() => setLoading(false));
            }}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${currentSchemeId === s.id ? 'bg-[#0F5E59] text-white' : 'bg-white text-[#16212B] border border-[#D4DCE2]'}`}
          >
            {tScheme(s.name, s.name)}
          </button>
        ))}
      </div>

      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div>
          <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('workflowTitleSuffix', { name: tWorkflow(wfName, wfName) })}</h1>
          <p className="mt-1 text-sm font-semibold text-[#0F5E59]">
            {tScheme(schemeLabelName, schemeLabelName)} · <span data-testid="draft-version-label">{t('draftVersionLabel', { draft: draftVersion, live: liveVersion })}</span>
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <button type="button" className="btn-outline" onClick={handleValidate} disabled={Boolean(busy) || loading || !localStages.length}>
            {t('validate')}
          </button>
          <button type="button" className="btn-secondary" onClick={handleSaveDraft} disabled={Boolean(busy) || loading || !localStages.length || !canEdit}>
            {t('saveDraft')}
          </button>
          <button type="button" className="btn-primary col-span-2 sm:col-span-1" onClick={handlePublish} disabled={Boolean(busy) || loading || !localStages.length || !canEdit}>
            {t('publishVersionBtn', { version: draftVersion })}
          </button>
        </div>
      </div>

      {!canEdit && (
        <p className="rounded-lg bg-[#FEF3DC] px-3 py-2 text-xs font-medium text-[#9A5B00]">{t('onlyAdminWorkflowNote')}</p>
      )}

      {error && <ErrorState message={error} onRetry={() => loadBuilder(currentSchemeId)} />}
      {validationResult && (
        <div className={`rounded-xl border p-4 ${validationResult.valid ? 'border-[#B7DFC8] bg-[#E8F5EE]' : 'border-[#E8C3C1] bg-[#FBE7E6]'}`}>
          <div className="flex items-start gap-2">
            {validationResult.valid ? <CheckCircle2 size={18} className="mt-0.5 text-[#1F7A4D]" /> : <XCircle size={18} className="mt-0.5 text-[#B3261E]" />}
            <div className="min-w-0">
              <p className={`text-sm font-bold ${validationResult.valid ? 'text-[#1F7A4D]' : 'text-[#B3261E]'}`}>
                {validationResult.valid ? t('validationPassed') : t('workflowNeedsAttention')}
              </p>
              {!validationResult.valid && (
                <ul className="mt-1 list-inside list-disc text-xs text-[#B3261E]">
                  {(validationResult.errors || []).map((m, i) => <li key={i}>{tMsg(m)}</li>)}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <Skeleton lines={4} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {localStages.map((st, idx) => {
              const active = selectedStage && (selectedStage.key || selectedStage.id) === (st.key || st.id);
              const roleVal = st.responsibleRole || st.role;
              return (
                <button
                  key={st.key || st.id || idx}
                  type="button"
                  onClick={() => {
                    setSelectedKey(st.key || st.id);
                    if (window.innerWidth < 1024) setMobileEditorOpen(true);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl border bg-white p-4 text-left transition-colors ${
                    active ? 'border-[#0F5E59] ring-1 ring-[#0F5E59]' : 'border-[#E1E6EA] hover:border-[#B9CCC9]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-[#16212B]">{idx + 1}. {tStage(st.key, st.label || STAGE_LABELS[st.key] || st.key)}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {tRole(roleVal, roleVal)}
                      {st.key !== 'closed' && st.slaHours ? ` · ${st.slaHours} ${t('hoursUnit')}` : ''}
                      {st.key === 'review' || st.key === 'correction' || st.key === 'verification' ? ` · ${tRole(st.escalationTarget || 'Officer', st.escalationTarget || 'Officer')}` : ''}
                    </p>
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-muted" />
                </button>
              );
            })}

            {canEdit && (
              <button type="button" className="btn-outline w-full border-dashed" onClick={handleAddStage}>
                <Plus size={16} /> {t('addStage')}
              </button>
            )}

            <div className="card mt-4 p-5">
              <h2 className="text-base font-bold text-[#16212B]">{t('workflowRulesHeading')}</h2>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="wf-min-photos" className="label">{t('minimumPhotos')}</label>
                  <input
                    id="wf-min-photos"
                    type="number"
                    min="1"
                    max="10"
                    className="input"
                    disabled={!canEdit}
                    value={evRules.minPhotos}
                    onChange={(e) => { setEvRules((r) => ({ ...r, minPhotos: e.target.value })); setDirty(true); }}
                  />
                </div>
                <label className="flex min-h-[48px] items-center gap-2 pt-5 text-sm font-medium text-[#16212B]">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[#0F5E59]"
                    disabled={!canEdit}
                    checked={Boolean(evRules.requireLocation)}
                    onChange={(e) => { setEvRules((r) => ({ ...r, requireLocation: e.target.checked })); setDirty(true); }}
                  />
                  {t('requireLocation')}
                </label>
                <label className="flex min-h-[48px] items-center gap-2 pt-5 text-sm font-medium text-[#16212B]">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[#0F5E59]"
                    disabled={!canEdit}
                    checked={Boolean(evRules.requireRemark)}
                    onChange={(e) => { setEvRules((r) => ({ ...r, requireRemark: e.target.checked })); setDirty(true); }}
                  />
                  {t('requireRemark')}
                </label>
              </div>
              <div className="mt-3">
                <label htmlFor="wf-checklist" className="label">{t('reviewChecklistLabel')}</label>
                <textarea
                  id="wf-checklist"
                  className="input"
                  rows={4}
                  disabled={!canEdit}
                  value={checklistText}
                  onChange={(e) => { setChecklistText(e.target.value); setDirty(true); }}
                />
              </div>
            </div>
          </div>

          <div className="hidden lg:block">
            <div className="card sticky top-24 space-y-4 p-5">
              <h2 className="text-lg font-bold text-[#16212B]">{selectedStageHeading}</h2>
              {renderEditorFields('stage-desk')}
              <div className="border-t border-[#EEF1F3] pt-3">
                <p className="text-xs font-medium text-muted">{t('runningTasksPinned')}</p>
                <p className="mt-1 text-[11px] text-muted">{t('publishedImmutableNote', { live: liveVersion, draft: draftVersion })}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {builder?.publishedVersions?.length > 0 && (
        <div className="card p-5">
          <h2 className="mb-3 text-base font-bold text-[#16212B]">{t('publishedVersionsImmutable')}</h2>
          <div className="flex flex-wrap gap-2">
            {builder.publishedVersions.map((v) => (
              <span key={v.id} className="rounded-lg border border-[#E1E6EA] bg-[#F8FAFB] px-3 py-2 text-xs font-medium text-[#16212B]">
                v{v.version} · {v.isLive ? t('liveNow') : t('archived')}
              </span>
            ))}
          </div>
        </div>
      )}

      <Modal open={mobileEditorOpen} onClose={() => setMobileEditorOpen(false)} variant="sheet">
        <div className="max-h-[90dvh] w-full max-w-full overflow-y-auto rounded-t-2xl bg-white p-5 lg:hidden" role="dialog" aria-modal="true" aria-label={t('stageSettings')}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#16212B]">{selectedStageHeading}</h2>
            <button type="button" onClick={() => setMobileEditorOpen(false)} className="text-xs font-semibold text-[#0F5E59]">{t('done')}</button>
          </div>
          {renderEditorFields('stage-mob')}
          <p className="mt-4 text-xs text-muted">{t('runningTasksPinned')}</p>
          <button type="button" onClick={() => setMobileEditorOpen(false)} className="btn-primary mt-4 w-full">{t('done')}</button>
        </div>
      </Modal>
      {dirty && !loading && <span className="sr-only">{t('unsavedChanges')}</span>}
    </div>
  );
}

void normalizeStageKey;
void formatTime;
void PRIORITIES;

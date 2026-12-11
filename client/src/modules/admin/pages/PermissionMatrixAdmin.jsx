import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';

const roles = ['Admin', 'Officer', 'Supervisor', 'Worker'];
const actions = ['read', 'create', 'update', 'delete'];
const resources = ['admin', 'audit', 'auth', 'correctiveActions', 'dashboard', 'evidence', 'issues', 'notifications', 'permissions', 'reports', 'schemes', 'tasks', 'users', 'workflows'];
const label = (value) => value.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`).replace(/^./, (letter) => letter.toUpperCase());

export default function PermissionMatrixAdmin() {
  const [permissions, setPermissions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { success, error: toastError } = useToast();
  const load = useCallback(async () => {
    setLoading(true);
    try { const { data } = await api.get('/permissions'); setPermissions(data.data.permissions); }
    catch (err) { toastError(err.message); }
    finally { setLoading(false); }
  }, [toastError]);
  useEffect(() => { load(); }, [load]);

  const toggle = (role, resource, action) => {
    if (role === 'Admin' && resource === 'permissions') return;
    setPermissions((current) => ({ ...current, [role]: { ...current[role], [resource]: { ...current[role][resource], [action]: !current[role][resource][action] } } }));
  };
  const save = async () => {
    setBusy(true);
    try { const { data } = await api.put('/permissions', { permissions }); setPermissions(data.data.permissions); success('Permission matrix saved and audited. Existing route roles and record scopes remain enforced.'); }
    catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  if (loading || !permissions) return <Loader label="Loading permission matrix…" />;
  return <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <header className="mb-6"><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Administration</p><h1 className="mt-1 text-2xl font-bold">Role permission matrix</h1><p className="mt-2 max-w-3xl text-sm text-slate-600">Configure resource-level permissions for each role. Explicit route-role checks and scheme, jurisdiction, and assigned-record authorization remain enforced after this matrix; permissions cannot bypass those checks. On endpoints without an explicit route-role list, this matrix is the role-level policy. Admin access to this page is protected from removal.</p></header>
    <section className="card mb-5"><div className="card-body flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-700">Changes are persisted on the server and recorded in the audit trail. Existing sessions use the updated matrix on their next API request.</p><div className="flex gap-2"><button type="button" className="btn-secondary" disabled={busy} onClick={load}>Reload</button><button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save matrix'}</button></div></div></section>
    <div className="space-y-4">{resources.map((resource) => <section className="card overflow-hidden" key={resource}><div className="card-header"><h2 className="font-semibold">{label(resource)}</h2></div><div className="overflow-x-auto"><table className="table-base min-w-[760px]"><thead><tr><th>Role</th>{actions.map((action) => <th className="capitalize" key={action}>{action}</th>)}</tr></thead><tbody>{roles.map((role) => <tr key={role}><th scope="row">{role}</th>{actions.map((action) => { const fixed = role === 'Admin' && resource === 'permissions'; return <td key={action}><label className="inline-flex items-center gap-2"><input type="checkbox" aria-label={`${role} ${action} ${resource}`} checked={Boolean(permissions[role]?.[resource]?.[action])} disabled={busy || fixed} onChange={() => toggle(role, resource, action)} /><span className="sr-only">{permissions[role]?.[resource]?.[action] ? 'Allowed' : 'Denied'}</span></label></td>; })}</tr>)}</tbody></table></div></section>)}</div>
  </main>;
}

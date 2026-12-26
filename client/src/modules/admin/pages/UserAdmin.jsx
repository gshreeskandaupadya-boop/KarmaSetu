import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../context/AuthContext';
import { useNavigate } from 'react-router-dom';

const blank = { name: '', email: '', password: '', role: 'Officer', schemes: [], district: '', block: '', gramPanchayat: '' };

export default function UserAdmin() {
  const [users, setUsers] = useState([]);
  const [schemes, setSchemes] = useState([]);
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [resetPasswords, setResetPasswords] = useState({});
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const { success, error: toastError } = useToast();
  const { user: currentUser, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [usersResponse, schemesResponse] = await Promise.all([api.get('/users', { params: { page, limit: 50 } }), api.get('/schemes')]);
      setUsers(usersResponse.data.data?.items || []);
      setPagination(usersResponse.data.data?.pagination || { page, limit: 50, total: 0, pages: 0 });
      setSchemes(schemesResponse.data.data || []);
      setLoadError('');
    } catch (err) { setLoadError(err.message); }
    finally { setLoading(false); }
  }, [page, toastError]);
  useEffect(() => { load(); }, [load]);

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/users', { name: draft.name, email: draft.email, password: draft.password, role: draft.role, schemes: draft.schemes, jurisdiction: { district: draft.district, block: draft.block, gramPanchayat: draft.gramPanchayat } });
      setDraft(blank); success('User created. Share initial credentials through an approved secure channel.'); await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };
  const beginEdit = (user) => {
    setEditing(user);
    setEditDraft({
      name: user.name || '', email: user.email || '', role: user.role,
      schemes: (user.schemeIds || []).map(String),
      district: user.jurisdiction?.district || '', block: user.jurisdiction?.block || '',
      gramPanchayat: user.jurisdiction?.gramPanchayat || '',
    });
  };
  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editing || !editDraft) return;
    setBusy(true);
    try {
      const { data } = await api.patch(`/users/${editing.id}`, {
        name: editDraft.name, email: editDraft.email, role: editDraft.role,
        schemes: editDraft.schemes,
        jurisdiction: { district: editDraft.district, block: editDraft.block, gramPanchayat: editDraft.gramPanchayat },
      });
      setEditing(null);
      setEditDraft(null);
      success(data.message || 'User updated');
      if (String(currentUser?.id || currentUser?._id) === String(editing.id)) {
        if (data.message?.includes('sessions were revoked')) {
          await logout();
          navigate('/login', { replace: true });
          return;
        }
        await refreshUser();
      }
      await load();
    } catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  const setActive = async (user, isActive) => {
    if (!isActive && !window.confirm(`Deactivate ${user.name}? They will be signed out and cannot sign in. The account and its history are kept; accounts are never deleted.`)) return;
    setBusy(true);
    try { await api.patch(`/users/${user.id}/status`, { isActive }); success(isActive ? 'Account activated' : 'Account deactivated'); await load(); }
    catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };
  const unlock = async (user) => {
    setBusy(true);
    try { await api.post(`/users/${user.id}/unlock`); success(`${user.name} is unlocked`); await load(); }
    catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };
  const reset = async (user) => {
    const newPassword = resetPasswords[user.id] || '';
    if (!newPassword) return toastError('Enter a new initial password first');
    setBusy(true);
    try { await api.patch(`/users/${user.id}/password`, { newPassword }); setResetPasswords((prev) => ({ ...prev, [user.id]: '' })); success('Password reset; share it securely.'); }
    catch (err) { toastError(err.message); }
    finally { setBusy(false); }
  };

  if (loading) return <Loader label="Loading user administration…" />;
  if (loadError && !users.length) return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><div role="alert" className="card p-6 text-sm text-rose-800"><p>Users could not be loaded: {loadError}</p><button className="btn-primary mt-4" onClick={load}>Retry</button></div></div>;
  return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><header className="mb-6"><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Administration</p><h1 className="mt-1 text-2xl font-bold">User & access administration</h1><p className="mt-1 text-sm text-slate-600">Role, scheme, and jurisdiction assignments are validated by the server. Passwords are hashed, and all account actions are audited.</p></header>
    <section className="card mb-6"><div className="card-header"><h2 className="font-semibold">Create user</h2></div><form className="card-body grid gap-3 md:grid-cols-2" onSubmit={create}>
      <label className="text-xs font-semibold">Full name<input className="input mt-1" required maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label className="text-xs font-semibold">Email<input className="input mt-1" type="email" required value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></label>
      <label className="text-xs font-semibold">Initial password (12+ characters)<input className="input mt-1" type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} /></label>
      <label className="text-xs font-semibold">Role<select className="input mt-1" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value, ...(e.target.value === 'Admin' ? { schemes: [], district: '', block: '', gramPanchayat: '' } : {}) })}>{['Officer', 'Supervisor', 'Worker', 'Admin'].map((role) => <option key={role}>{role}</option>)}</select></label>
      <fieldset className="md:col-span-2"><legend className="mb-2 text-xs font-semibold">{draft.role === 'Admin' ? 'Scheme access (optional; Admin accounts have system-wide access)' : 'Scheme access (choose at least one)'}</legend><div className="flex flex-wrap gap-3">{draft.role === 'Admin' ? <p className="text-xs text-slate-500">No scheme assignment is needed for an administrator.</p> : schemes.map((scheme) => <label className="flex items-center gap-2 text-xs" key={scheme._id}><input type="checkbox" checked={draft.schemes.includes(scheme._id)} onChange={(e) => setDraft({ ...draft, schemes: e.target.checked ? [...draft.schemes, scheme._id] : draft.schemes.filter((id) => id !== scheme._id) })} />{scheme.code}</label>)}</div></fieldset>
      <label className="text-xs font-semibold">District<input className="input mt-1" value={draft.district} onChange={(e) => setDraft({ ...draft, district: e.target.value })} /></label><label className="text-xs font-semibold">Block<input className="input mt-1" value={draft.block} onChange={(e) => setDraft({ ...draft, block: e.target.value })} /></label><label className="text-xs font-semibold">Gram Panchayat<input className="input mt-1" value={draft.gramPanchayat} onChange={(e) => setDraft({ ...draft, gramPanchayat: e.target.value })} /></label><div className="flex items-end"><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create account'}</button></div>
    </form></section>
    {editing && editDraft && <section className="card mb-6"><div className="card-header"><h2 className="font-semibold">Edit {editing.name}</h2><button type="button" className="btn-secondary" onClick={() => { setEditing(null); setEditDraft(null); }}>Cancel</button></div><form className="card-body grid gap-3 md:grid-cols-2" onSubmit={saveEdit}>
      <label className="text-xs font-semibold">Full name<input className="input mt-1" required maxLength={120} value={editDraft.name} onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })} /></label>
      <label className="text-xs font-semibold">Login email<input className="input mt-1" type="email" required value={editDraft.email} onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })} /></label>
      <label className="text-xs font-semibold">Role<select className="input mt-1" value={editDraft.role} onChange={(e) => setEditDraft({ ...editDraft, role: e.target.value })}>{['Officer', 'Supervisor', 'Worker', 'Admin'].map((role) => <option key={role}>{role}</option>)}</select></label>
      <fieldset className="md:col-span-2"><legend className="mb-2 text-xs font-semibold">Scheme access {editDraft.role === 'Admin' ? '(administrators have system-wide access)' : '(at least one required)'}</legend><div className="flex flex-wrap gap-3">{schemes.map((scheme) => <label className="flex items-center gap-2 text-xs" key={scheme._id}><input type="checkbox" checked={editDraft.schemes.includes(String(scheme._id))} onChange={(e) => setEditDraft({ ...editDraft, schemes: e.target.checked ? [...editDraft.schemes, String(scheme._id)] : editDraft.schemes.filter((id) => id !== String(scheme._id)) })} />{scheme.code}</label>)}</div></fieldset>
      <label className="text-xs font-semibold">District<input className="input mt-1" value={editDraft.district} disabled={editDraft.role === 'Admin'} onChange={(e) => setEditDraft({ ...editDraft, district: e.target.value })} /></label>
      <label className="text-xs font-semibold">Block<input className="input mt-1" value={editDraft.block} disabled={editDraft.role === 'Admin'} onChange={(e) => setEditDraft({ ...editDraft, block: e.target.value })} /></label>
      <label className="text-xs font-semibold">Gram Panchayat<input className="input mt-1" value={editDraft.gramPanchayat} disabled={editDraft.role === 'Admin'} onChange={(e) => setEditDraft({ ...editDraft, gramPanchayat: e.target.value })} /></label>
      <div className="flex items-end gap-2"><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save user changes'}</button><button type="button" className="btn-secondary" disabled={busy} onClick={() => { setEditing(null); setEditDraft(null); }}>Cancel</button></div>
    </form></section>}
    <section className="card overflow-hidden"><div className="card-header"><h2 className="font-semibold">Accounts</h2><button className="btn-secondary" onClick={load}>Refresh</button></div><div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Name / email</th><th>Role</th><th>Jurisdiction</th><th>Scheme access</th><th>Status</th><th>Account actions</th></tr></thead><tbody>{users.length ? users.map((user) => <tr key={user.id}><td><p className="font-semibold">{user.name}</p><p className="text-xs text-slate-500">{user.email}</p></td><td>{user.role}</td><td className="text-xs">{[user.jurisdiction?.district, user.jurisdiction?.block, user.jurisdiction?.gramPanchayat].filter(Boolean).join(' / ') || 'All'}</td><td className="text-xs">{(user.schemeIds || []).length} scheme(s)</td><td><div className="flex flex-wrap gap-1"><span className={`rounded-full px-2 py-1 text-xs font-bold ${user.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{user.isActive ? 'Active' : 'Inactive'}</span>{user.locked && <span className="rounded-full bg-rose-100 px-2 py-1 text-xs font-bold text-rose-800">Locked</span>}</div></td><td><div className="flex min-w-64 flex-wrap gap-2"><button className="btn-secondary" disabled={busy} onClick={() => beginEdit(user)}>Edit</button><button className="btn-secondary" disabled={busy} onClick={() => unlock(user)}>Unlock</button><button className="btn-secondary" disabled={busy} onClick={() => setActive(user, !user.isActive)}>{user.isActive ? 'Deactivate' : 'Activate'}</button><input className="input min-w-40" type="password" minLength={12} placeholder="New password" aria-label={`New password for ${user.name}`} value={resetPasswords[user.id] || ''} onChange={(e) => setResetPasswords((prev) => ({ ...prev, [user.id]: e.target.value }))} /><button className="btn-secondary" disabled={busy} onClick={() => reset(user)}>Reset</button></div></td></tr>) : <tr><td colSpan="6" className="py-8 text-center text-slate-500">No accounts found.</td></tr>}</tbody></table></div><div className="flex items-center justify-between gap-3 border-t border-slate-100 p-3 text-xs text-slate-600"><span>Showing {users.length ? (pagination.page - 1) * pagination.limit + 1 : 0}–{(pagination.page - 1) * pagination.limit + users.length} of {pagination.total} accounts · Page {pagination.page} of {Math.max(pagination.pages, 1)}</span><div className="flex gap-2"><button type="button" className="btn-secondary" disabled={loading || busy || page <= 1} onClick={() => setPage((current) => Math.max(current - 1, 1))}>Previous</button><button type="button" className="btn-secondary" disabled={loading || busy || page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Next</button></div></div></section>
  </div>;
}

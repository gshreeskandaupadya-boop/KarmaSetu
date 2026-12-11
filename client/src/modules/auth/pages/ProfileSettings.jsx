import { useEffect, useState } from 'react';
import api from '../../../api/axios';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/Toast';

export default function ProfileSettings() {
  const { user, refreshUser } = useAuth();
  const { success, error: toastError } = useToast();
  const [name, setName] = useState(user?.name || '');
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState('');

  useEffect(() => setName(user?.name || ''), [user?.name]);

  const save = async (event) => {
    event.preventDefault();
    const normalized = name.trim();
    if (!normalized || normalized.length > 120) {
      setFieldError('Name must contain 1–120 characters.');
      return;
    }
    setBusy(true);
    setFieldError('');
    try {
      await api.patch('/users/me/profile', { name: normalized });
      await refreshUser();
      success('Profile updated');
    } catch (err) {
      toastError(err.message || 'Could not update profile.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <header className="mb-5">
        <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Account</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">My profile</h1>
        <p className="mt-2 text-sm text-slate-600">Update your display name. Login email, role, scheme access and jurisdiction are managed through controlled account administration.</p>
      </header>
      <form className="card space-y-4 p-5 sm:p-6" onSubmit={save}>
        <label className="block text-sm font-medium text-slate-700">
          Display name
          <input className="input mt-1" autoComplete="name" maxLength={120} required value={name} onChange={(event) => { setName(event.target.value); setFieldError(''); }} />
        </label>
        <dl className="grid gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Login email</dt><dd className="break-all text-slate-800">{user?.email}</dd></div>
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Role</dt><dd className="text-slate-800">{user?.role}</dd></div>
        </dl>
        {fieldError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{fieldError}</p>}
        <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
      </form>
    </div>
  );
}

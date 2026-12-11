import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../../api/axios';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../context/AuthContext';

export default function PasswordSettings() {
  const { logout } = useAuth();
  const { success, error: toastError } = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState('');

  const update = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setFieldError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    setFieldError('');
    if (form.newPassword.length < 12 || form.newPassword.length > 128) {
      setFieldError('New password must be 12–128 characters.');
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setFieldError('New password and confirmation do not match.');
      return;
    }
    if (form.newPassword === form.currentPassword) {
      setFieldError('Choose a new password different from the current password.');
      return;
    }

    setBusy(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      success('Password changed. Sign in again with your new password.');
      // The backend revokes all active sessions; clear the now-invalid bearer token and offline cache.
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      toastError(err.message || 'Unable to change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <header className="mb-5">
        <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Account security</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Change password</h1>
        <p className="mt-2 text-sm text-slate-600">Changing your password signs out all active sessions. Use at least 12 characters.</p>
      </header>
      <form className="card space-y-4 p-5 sm:p-6" onSubmit={submit}>
        <label className="block text-sm font-medium text-slate-700">
          Current password
          <input className="input mt-1" type="password" autoComplete="current-password" required value={form.currentPassword} onChange={update('currentPassword')} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          New password
          <input className="input mt-1" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={form.newPassword} onChange={update('newPassword')} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Confirm new password
          <input className="input mt-1" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={form.confirmPassword} onChange={update('confirmPassword')} />
        </label>
        {fieldError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{fieldError}</p>}
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Changing password…' : 'Change password and sign out'}
        </button>
      </form>
    </div>
  );
}

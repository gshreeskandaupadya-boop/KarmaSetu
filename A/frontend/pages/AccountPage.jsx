import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Circle,
  LogOut,
  Phone,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { accountService } from '../services/accountService';
import { evidenceService } from '../../../B/frontend/services/evidenceService';
import { issueService } from '../../../C/frontend/services/issueService';
import { passwordRules } from '../../../C/frontend/services/shared/evidenceRules';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { ConfirmDialog, ErrorState, Skeleton, StatusChip } from '../components/ui';

/**
 * Shared Account page (`/account`) for all four roles.
 *
 * Reuses what the Worker "Me" tab already had (identity card, open-task
 * count, grievances, change-password and sign-out) and adds the same
 * self-service profile for every role:
 *  - read-only: name, employee ID, role, village/block scope, account status
 *  - editable: phone number and language (EN/HI) via PATCH /me
 *  - change password (POST /me/password, app-wide password rules)
 *  - Worker only: online status and pending (unsynced) uploads
 *
 * Role / scope / identity / status are never editable here — only an Admin
 * can change them, via user management. Logging out never deletes the
 * offline upload queue or saved drafts; Workers with unsynced uploads get a
 * warning first.
 */
function ReadOnlyRow({ label, value, note }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-[#EEF1F3] py-3 last:border-b-0 last:pb-0">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-right text-sm font-semibold text-[#16212B]">
        {value || '—'}
        {note && <span className="block text-[11px] font-medium text-muted">{note}</span>}
      </dd>
    </div>
  );
}

export function AccountPage() {
  const { user: authUser, setUser, logout } = useAuth();
  const { t, lang, setLang } = useLang();
  const { isOffline, dataTick } = useAppData();
  const toastApi = useToast();
  const navigate = useNavigate();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLanguage] = useState('en');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const downloadMyData = async () => {
    setExporting(true);
    setExportError('');
    try {
      const data = await accountService.exportMyData();
      const blob = data instanceof Blob ? data : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'karmasetu-my-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err?.message || 'Could not prepare your data export.');
    } finally {
      setExporting(false);
    }
  };
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const [queue, setQueue] = useState([]);
  const [grievances, setGrievances] = useState([]);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordFieldErrors, setPasswordFieldErrors] = useState({});

  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const role = profile?.role || authUser?.role || '';
  const isWorker = role === 'Worker';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const me = await accountService.getMe();
      setProfile(me);
      setPhone(me?.phone || '');
      setLanguage(me?.language === 'hi' || me?.language === 'kn' ? me?.language : 'en');
    } catch (err) {
      setError(err?.message || 'Could not load your account.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Worker-only extras, reused from the old Me tab.
  useEffect(() => {
    if (!isWorker) return undefined;
    let cancelled = false;
    evidenceService
      .getQueue()
      .then((list) => {
        if (!cancelled) setQueue(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    issueService
      .listGrievances()
      .then((list) => {
        if (!cancelled) setGrievances(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isWorker, dataTick, isOffline]);

  const pendingUploads = useMemo(
    () => (isWorker ? queue.filter((i) => i.status === 'queued' || i.status === 'uploading' || i.status === 'failed') : []),
    [queue, isWorker]
  );
  const syncedCount = useMemo(() => (isWorker ? queue.filter((i) => i.status === 'synced').length : 0), [queue, isWorker]);

  const profileDirty =
    profile &&
    (phone !== (profile.phone || '') || language !== (profile.language === 'hi' || profile.language === 'kn' ? profile.language : 'en'));

  const handleSaveProfile = async (e) => {
    e?.preventDefault?.();
    setSaveError('');
    setFieldErrors({});
    setSaving(true);
    try {
      const updated = await accountService.updateMe({ phone: phone.trim(), language });
      setProfile(updated);
      setPhone(updated?.phone || '');
      setLanguage(updated?.language === 'hi' || updated?.language === 'kn' ? updated?.language : 'en');
      if (updated) setUser(updated);
      if (updated?.language && updated.language !== lang) setLang(updated.language);
      toastApi.toast('Account details saved.', 'success');
    } catch (err) {
      setSaveError(err?.message || 'Could not save your account details.');
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
    } finally {
      setSaving(false);
    }
  };

  const rules = passwordRules(newPassword);

  const handleChangePassword = async (e) => {
    e?.preventDefault?.();
    setPasswordError('');
    const localErrors = {};
    if (!currentPassword) localErrors.currentPassword = 'Enter your current password';
    if (!rules.allOk) localErrors.newPassword = 'Include 10+ characters, a number and a symbol';
    if (newPassword && newPassword === currentPassword) localErrors.newPassword = 'New password must be different from your current password';
    if (newPassword !== confirmPassword) localErrors.confirmPassword = 'Passwords do not match';
    if (Object.keys(localErrors).length) {
      setPasswordFieldErrors(localErrors);
      setPasswordError('Please check your password details.');
      return;
    }
    setPasswordFieldErrors({});
    setPasswordBusy(true);
    try {
      const res = await accountService.changeMyPassword({ currentPassword, newPassword, confirmPassword });
      if (res?.user) setUser(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toastApi.toast('Password updated.', 'success');
    } catch (err) {
      setPasswordError(err?.message || 'Could not update password.');
      if (err?.fieldErrors) setPasswordFieldErrors(err.fieldErrors);
    } finally {
      setPasswordBusy(false);
    }
  };

  const doLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login');
    } finally {
      setLoggingOut(false);
    }
  };

  const requestLogout = () => {
    // Warn Workers with unsynced uploads — logging out never deletes the
    // queue or drafts; they stay on this phone and sync when online.
    if (isWorker && pendingUploads.length > 0) setLogoutConfirmOpen(true);
    else doLogout();
  };

  if (loading) return <Skeleton lines={4} />;
  if (error && !profile) return <ErrorState message={error} onRetry={load} />;

  const display = profile || authUser || {};
  const statusTone = display.status === 'active' ? 'success' : display.status === 'locked' ? 'danger' : 'muted';
  const scopeText = display.scopeLabel || (display.villages || []).join(', ') || '—';

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4" data-testid="account-page">
      <h1 className="text-xl font-bold text-[#16212B]">{t('myAccount') || 'My account'}</h1>

      {/* Identity — reused from the Worker Me tab */}
      <div className="card p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#E8F4F3] text-base font-bold text-[#0F5E59]">
            {display.initials || 'KS'}
          </span>
          <div className="min-w-0">
            <p className="truncate text-lg font-bold text-[#16212B]">{display.name}</p>
            <p className="truncate text-xs text-muted">
              {display.employeeId || display.username} · {display.role}
            </p>
          </div>
          <span className="ml-auto shrink-0">
            <StatusChip label={display.statusLabel || (display.isActive ? 'Active' : 'Deactivated')} tone={statusTone} />
          </span>
        </div>
        {isWorker && (
          <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-[#F5F7F8] p-3">
              <p className="text-muted">Open tasks</p>
              <p className="mt-0.5 text-lg font-bold text-[#16212B]">{display.openTaskCount ?? 0}</p>
            </div>
            <div className="rounded-lg bg-[#F5F7F8] p-3">
              <p className="text-muted">Village</p>
              <p className="mt-0.5 font-bold text-[#16212B]">{(display.villages || [])[0] || scopeText}</p>
            </div>
          </div>
        )}
      </div>

      {/* Read-only details */}
      <section className="card p-4 sm:p-5" aria-label="Account details">
        <h2 className="mb-1 text-sm font-bold text-[#16212B]">Account details</h2>
        <dl>
          <ReadOnlyRow label={t('fullName') || 'Full name'} value={display.name} />
          <ReadOnlyRow label={t('employeeId') || 'Employee ID'} value={display.employeeId || display.username} />
          <ReadOnlyRow label={t('role') || 'Role'} value={display.role} note="Only an Admin can change your role." />
          <ReadOnlyRow label={t('scope') || 'Village / block scope'} value={scopeText} note="Only an Admin can change your scope." />
          <ReadOnlyRow label={t('accountStatus') || 'Account status'} value={display.statusLabel || (display.isActive ? 'Active' : 'Deactivated')} />
        </dl>
        <p className="mt-3 text-xs text-muted">
          Your name, employee ID, role, scope and status are read-only here. Ask an Admin to change them in Users &amp; roles.
        </p>
      </section>

      {/* Editable: phone + language */}
      <section className="card p-4 sm:p-5" aria-label="Edit account details">
        <h2 className="mb-3 text-sm font-bold text-[#16212B]">Edit my details</h2>
        <form onSubmit={handleSaveProfile} noValidate>
          <div className="mb-4">
            <label htmlFor="account-phone" className="label">
              <Phone size={14} className="mr-1 inline-block align-[-2px]" /> {t('phoneNumber') || 'Phone number'}
            </label>
            <input
              id="account-phone"
              data-testid="account-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98765 43210"
              className={`input ${fieldErrors.phone ? 'input-error' : ''}`}
            />
            <p className="mt-1 text-xs text-muted">10-digit mobile number, e.g. 98765 43210. Leave blank to clear it.</p>
            {fieldErrors.phone && <p className="field-error">{fieldErrors.phone}</p>}
          </div>

          <fieldset className="mb-4">
            <legend className="label">{t('language') || 'Language'}</legend>
            <div className="inline-flex items-center rounded-lg border border-[#C7D0D8] p-1" role="radiogroup" aria-label="Language">
              {[
                { value: 'en', label: 'English (EN)' },
                { value: 'kn', label: 'ಕನ್ನಡ (KN)' },
                { value: 'hi', label: 'हिंदी (HI)' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={language === opt.value}
                  data-testid={`account-language-${opt.value}`}
                  onClick={() => setLanguage(opt.value)}
                  className={`min-h-[44px] rounded-md px-4 text-sm font-semibold ${
                    language === opt.value ? 'bg-[#E8F4F3] text-[#0F5E59]' : 'text-muted hover:text-[#16212B]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {fieldErrors.language && <p className="field-error">{fieldErrors.language}</p>}
          </fieldset>

          {saveError && (
            <div role="alert" className="mb-4 rounded-lg bg-[#FBE7E6] px-3 py-2.5 text-sm font-semibold text-[#B3261E]">
              {saveError}
            </div>
          )}
          <button type="submit" data-testid="account-save" className="btn-primary w-full sm:w-auto" disabled={saving || !profileDirty}>
            {saving ? 'Saving…' : t('save')}
          </button>
        </form>
      </section>

      <section className="card p-4 sm:p-5" aria-label="Your data">
        <h2 className="mb-1 text-sm font-bold text-[#16212B]">Your data &amp; privacy</h2>
        <p className="text-xs leading-relaxed text-muted">
          Download everything KarmaSetu holds about you. For how your data is used and erased, see the{' '}
          <Link to="/privacy" className="font-semibold text-[#0F5E59] hover:underline">privacy notice</Link>.
        </p>
        <button type="button" className="btn-outline mt-3" onClick={downloadMyData} disabled={exporting}>
          {exporting ? 'Preparing…' : t('downloadMyData')}
        </button>
        {exportError && <p className="mt-2 text-xs font-semibold text-[#B3261E]">{exportError}</p>}
      </section>

      {/* Worker only: online status + pending uploads */}
      {isWorker && (
        <section className="card p-4 sm:p-5" aria-label="Sync status">
          <h2 className="mb-3 text-sm font-bold text-[#16212B]">Connection &amp; uploads</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                isOffline ? 'bg-[#FEF3DC] text-[#9A5B00]' : 'bg-[#E8F5EE] text-[#1F7A4D]'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isOffline ? 'bg-[#9A5B00]' : 'bg-[#1F7A4D]'}`} />
              {isOffline ? <WifiOff size={13} /> : <Wifi size={13} />}
              {isOffline ? t('offline') : t('online')}
            </span>
            <span className="text-xs font-medium text-muted">
              {pendingUploads.length > 0
                ? `${pendingUploads.length} upload${pendingUploads.length === 1 ? '' : 's'} not synced yet`
                : 'All uploads synced'}
            </span>
          </div>

          <div className="mt-3" data-testid="pending-uploads">
            {pendingUploads.length === 0 ? (
              <p className="text-xs font-medium text-[#1F7A4D]">
                ✓ {syncedCount > 0 ? `${syncedCount} item${syncedCount === 1 ? '' : 's'} synced.` : 'Nothing waiting to upload.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {pendingUploads.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FEF3DC] px-3 py-2">
                    <span className="text-xs font-semibold text-[#16212B]">
                      {item.taskCode || 'Evidence upload'} · {item.photoCount ?? 0} photos
                    </span>
                    <StatusChip
                      label={item.status === 'uploading' ? `Uploading ${item.progress ?? 0}%` : item.status === 'failed' ? 'Failed' : 'Queued'}
                      tone={item.status === 'failed' ? 'danger' : 'warning'}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link to="/worker/sync" className="btn-outline mt-4 w-full text-xs">
            <RefreshCw size={15} /> {t('syncQueue') || 'Sync queue'}
          </Link>
          <p className="mt-2 text-xs text-muted">Uploads stay safely on this phone until they sync — they are never deleted on sign-out.</p>
        </section>
      )}

      {/* Worker grievances — reused from the old Me tab */}
      {isWorker && (
        <section className="card space-y-2 p-4 sm:p-5" aria-label="My grievances">
          <h2 className="text-sm font-bold text-[#16212B]">My grievances</h2>
          {grievances.length === 0 ? (
            <p className="text-xs text-muted">You have not raised any grievances.</p>
          ) : (
            grievances.map((g) => (
              <Link
                key={g.id}
                to={`/issues/${encodeURIComponent(g.reference || g.id)}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFB] p-3"
              >
                <span className="text-xs font-semibold text-[#16212B]">
                  {g.reference} · {g.category}
                </span>
                <StatusChip label={g.status === 'resolved' ? 'Resolved' : 'Open'} tone={g.status === 'resolved' ? 'success' : 'warning'} />
              </Link>
            ))
          )}
        </section>
      )}

      {/* Change password */}
      <section className="card p-4 sm:p-5" aria-label="Change password">
        <h2 className="mb-3 text-sm font-bold text-[#16212B]">{t('changePassword') || 'Change password'}</h2>
        <form onSubmit={handleChangePassword} noValidate>
          <div className="mb-4">
            <label htmlFor="account-current-password" className="label">{t('currentPassword') || 'Current password'}</label>
            <input
              id="account-current-password"
              data-testid="account-current-password"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={`input ${passwordFieldErrors.currentPassword ? 'input-error' : ''}`}
            />
            {passwordFieldErrors.currentPassword && <p className="field-error">{passwordFieldErrors.currentPassword}</p>}
          </div>

          <div className="mb-3">
            <label htmlFor="account-new-password" className="label">{t('newPassword')}</label>
            <div className="relative">
              <input
                id="account-new-password"
                data-testid="account-new-password"
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={`input pr-16 ${passwordFieldErrors.newPassword ? 'input-error' : ''}`}
              />
              <button
                type="button"
                onClick={() => setShowPasswords((s) => !s)}
                className="absolute right-2 top-1/2 flex min-h-[40px] -translate-y-1/2 items-center rounded-md px-2 text-xs font-semibold text-[#16212B] hover:bg-[#F5F7F8]"
              >
                {showPasswords ? t('hide') : t('show')}
              </button>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F3]">
              <div className="h-full rounded-full bg-[#0F5E59] transition-all" style={{ width: `${rules.percent}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-muted">Strength: {rules.label}</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs sm:text-sm">
              <span className={`inline-flex items-center gap-1 ${rules.lengthOk ? 'text-[#1F7A4D]' : 'text-muted'}`}>
                {rules.lengthOk ? <CheckCircle2 size={15} /> : <Circle size={13} />} 10+ characters
              </span>
              <span className={`inline-flex items-center gap-1 ${rules.numberOk ? 'text-[#1F7A4D]' : 'text-muted'}`}>
                {rules.numberOk ? <CheckCircle2 size={15} /> : <Circle size={13} />} a number
              </span>
              <span className={`inline-flex items-center gap-1 ${rules.symbolOk ? 'text-[#1F7A4D]' : 'text-muted'}`}>
                {rules.symbolOk ? <CheckCircle2 size={15} /> : <Circle size={13} />} a symbol
              </span>
            </div>
            {passwordFieldErrors.newPassword && <p className="field-error">{passwordFieldErrors.newPassword}</p>}
          </div>

          <div className="mb-4">
            <label htmlFor="account-confirm-password" className="label">{t('confirmPassword')}</label>
            <input
              id="account-confirm-password"
              data-testid="account-confirm-password"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={`input ${passwordFieldErrors.confirmPassword ? 'input-error' : ''}`}
            />
            {passwordFieldErrors.confirmPassword && <p className="field-error">{passwordFieldErrors.confirmPassword}</p>}
          </div>

          {passwordError && (
            <div role="alert" className="mb-4 rounded-lg bg-[#FBE7E6] px-3 py-2.5 text-sm font-semibold text-[#B3261E]">
              {passwordError}
            </div>
          )}
          <button type="submit" data-testid="change-password-submit" className="btn-primary w-full sm:w-auto" disabled={passwordBusy}>
            {passwordBusy ? 'Saving…' : t('save')}
          </button>
        </form>
      </section>

      {/* Log out */}
      <button
        type="button"
        data-testid="logout-button"
        onClick={requestLogout}
        disabled={loggingOut}
        className="btn-secondary w-full"
      >
        <LogOut size={17} /> {loggingOut ? 'Signing out…' : t('signOut')}
      </button>

      <ConfirmDialog
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          doLogout();
        }}
        title="Sign out with uploads not synced?"
        confirmText="Log out anyway"
        danger
        loading={loggingOut}
      >
        <p className="text-sm text-muted">
          You have {pendingUploads.length} upload{pendingUploads.length === 1 ? '' : 's'} that {pendingUploads.length === 1 ? 'has' : 'have'} not
          synced yet. They stay safely on this phone and will upload when you are online — signing out will not delete them.
        </p>
      </ConfirmDialog>
    </div>
  );
}

export default AccountPage;

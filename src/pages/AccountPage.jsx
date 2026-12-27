import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Circle, LogOut, Phone, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { accountService } from '../services/accountService';
import { evidenceService } from '../services/evidenceService';
import { issueService } from '../services/issueService';
import { passwordRules } from '../services/shared/evidenceRules';
import { validateProfilePhoto } from '../services/shared/accountRules';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { ConfirmDialog, ErrorState, Skeleton, StatusChip } from '../components/ui';
import { AuthenticatedImage } from '../components/AuthenticatedImage';

function ReadOnlyRow({ label, value, note }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-[#EEF1F3] py-3 last:border-b-0 last:pb-0">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-right text-sm font-semibold text-[#16212B]">
        {value || '—'}{note && <span className="block text-[11px] font-medium text-muted">{note}</span>}
      </dd>
    </div>
  );
}

const languageOptions = [
  { value: 'en', label: 'English (EN)' },
  { value: 'kn', label: 'ಕನ್ನಡ (KN)' },
  { value: 'hi', label: 'हिंदी (HI)' },
];

export function AccountPage() {
  const { user: authUser, setUser, logout } = useAuth();
  const { t, tFixed, lang, setLang } = useLang();
  const { isOffline, dataTick } = useAppData();
  const toastApi = useToast();
  const navigate = useNavigate();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', phone: '', language: 'en' });
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [queue, setQueue] = useState([]);
  const [grievances, setGrievances] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordFieldErrors, setPasswordFieldErrors] = useState({});
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const display = profile || authUser || {};
  const role = display.role || '';
  const pendingUploads = useMemo(() => queue.filter((item) => ['queued', 'uploading', 'failed'].includes(item.status)), [queue]);
  const scopeText = display.scopeLabel || (display.villages || []).join(', ') || '—';

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const me = await accountService.getMe();
      setProfile(me);
      setForm({ name: me?.name || '', email: me?.email || '', phone: me?.phone || '', language: ['en', 'kn', 'hi'].includes(me?.language) ? me.language : 'en' });
      setPhotoPreview(me?.photo || me?.avatarUrl || '');
    } catch (err) { setError(err?.message || t('couldNotLoadData')); }
    finally { setLoading(false); }
  }, [t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let cancelled = false;
    evidenceService.getQueue().then((list) => { if (!cancelled) setQueue(Array.isArray(list) ? list : []); }).catch(() => {});
    issueService.listGrievances().then((list) => { if (!cancelled) setGrievances(Array.isArray(list) ? list : []); }).catch(() => {});
    return () => { cancelled = true; };
  }, [dataTick, isOffline]);
  useEffect(() => () => { if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  const updateForm = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const profileDirty = Boolean(
    photoFile || photoRemoved ||
    form.name !== (profile?.name || '') || form.email !== (profile?.email || '') ||
    form.phone !== (profile?.phone || '') || form.language !== (profile?.language || 'en')
  );

  const choosePhoto = (event) => {
    const file = event.target.files?.[0];
    setPhotoError(''); setPhotoRemoved(false);
    if (!file) return;
    const check = validateProfilePhoto(file);
    if (!check.ok) { setPhotoError(check.error); event.target.value = ''; setPhotoFile(null); return; }
    setPhotoFile(file); setPhotoPreview(URL.createObjectURL(file));
  };

  const handleSaveProfile = async (event) => {
    event?.preventDefault?.();
    setSaveError(''); setFieldErrors({});
    const localErrors = {};
    if (form.name.trim().length < 2) localErrors.name = t('fullNameRequired');
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) localErrors.email = t('invalidEmail');
    if (photoFile) {
      const check = validateProfilePhoto(photoFile);
      if (!check.ok) localErrors.photo = check.error;
    }
    if (Object.keys(localErrors).length) { setFieldErrors(localErrors); return; }
    setSaving(true);
    try {
      let updated = profile;
      if (photoFile) updated = await accountService.updateProfilePhoto(photoFile);
      const patch = { name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), language: form.language };
      if (photoRemoved && !photoFile) patch.photo = '';
      updated = await accountService.updateMe(patch);
      setProfile(updated); setUser(updated);
      setForm({ name: updated?.name || '', email: updated?.email || '', phone: updated?.phone || '', language: updated?.language || 'en' });
      setPhotoPreview(updated?.photo || updated?.avatarUrl || ''); setPhotoFile(null); setPhotoRemoved(false);
      if (updated?.language && updated.language !== lang) setLang(updated.language, { persist: false });
      toastApi.toast(t('accountDetailsSaved'), 'success');
    } catch (err) {
      setSaveError(err?.message || t('couldNotSaveAccount'));
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
    } finally { setSaving(false); }
  };

  const downloadMyData = async () => {
    setExporting(true); setExportError('');
    try {
      const data = await accountService.exportMyData();
      const blob = data instanceof Blob ? data : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a');
      a.href = url; a.download = 'karmasetu-my-data.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (err) { setExportError(err?.message || t('couldNotPrepareExport')); }
    finally { setExporting(false); }
  };

  const rules = passwordRules(newPassword);
  const handleChangePassword = async (event) => {
    event?.preventDefault?.(); setPasswordError('');
    const localErrors = {};
    if (!currentPassword) localErrors.currentPassword = t('currentPasswordRequired');
    if (!rules.allOk) localErrors.newPassword = t('passwordRulesHint');
    if (newPassword && newPassword === currentPassword) localErrors.newPassword = t('passwordDifferent');
    if (newPassword !== confirmPassword) localErrors.confirmPassword = t('passwordsDoNotMatch');
    if (Object.keys(localErrors).length) { setPasswordFieldErrors(localErrors); setPasswordError(t('checkPasswordDetails')); return; }
    setPasswordFieldErrors({}); setPasswordBusy(true);
    try {
      const res = await accountService.changeMyPassword({ currentPassword, newPassword, confirmPassword });
      if (res?.user) setUser(res.user);
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); toastApi.toast(t('passwordUpdated'), 'success');
    } catch (err) { setPasswordError(err?.message || t('couldNotUpdatePassword')); if (err?.fieldErrors) setPasswordFieldErrors(err.fieldErrors); }
    finally { setPasswordBusy(false); }
  };

  const doLogout = async () => {
    setLoggingOut(true);
    try { await logout(); navigate('/login'); } finally { setLoggingOut(false); }
  };
  const requestLogout = () => { if (pendingUploads.length) setLogoutConfirmOpen(true); else void doLogout(); };

  if (loading) return <Skeleton lines={4} />;
  if (error && !profile) return <ErrorState message={error} onRetry={load} />;
  const statusTone = display.status === 'active' ? 'success' : display.status === 'locked' ? 'danger' : 'muted';

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4" data-testid="account-page">
      <h1 className="text-xl font-bold text-[#16212B]">{t('myAccount')}</h1>
      <div className="card p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#E8F4F3] text-base font-bold text-[#0F5E59]">
            {photoPreview ? <AuthenticatedImage src={photoPreview} alt={t('profilePhoto')} className="h-full w-full object-cover" fallback={display.initials || 'KS'} /> : (display.initials || 'KS')}
          </span>
          <div className="min-w-0"><p className="truncate text-lg font-bold">{display.name}</p><p className="truncate text-xs text-muted">{display.employeeId || display.username} · {tFixed(display.role, display.role)}</p></div>
          <span className="ml-auto shrink-0"><StatusChip label={tFixed(display.statusLabel || (display.isActive ? 'Active' : 'Deactivated'), display.statusLabel)} tone={statusTone} /></span>
        </div>
      </div>

      <section className="card p-4 sm:p-5" aria-label={t('accountDetails')}>
        <h2 className="mb-1 text-sm font-bold">{t('accountDetails')}</h2>
        <dl>
          <ReadOnlyRow label={t('employeeId')} value={display.employeeId || display.username} />
          <ReadOnlyRow label={t('role')} value={tFixed(display.role, display.role)} note={t('roleReadOnly')} />
          <ReadOnlyRow label={t('scope')} value={scopeText} note={t('scopeReadOnly')} />
          <ReadOnlyRow label={t('reportsTo')} value={display.reportsToName || display.reportsTo || '—'} note={t('reportsToReadOnly')} />
          <ReadOnlyRow label={t('accountStatus')} value={tFixed(display.statusLabel || (display.isActive ? 'Active' : 'Deactivated'), display.statusLabel)} />
        </dl>
        <p className="mt-3 text-xs text-muted">{t('identityReadOnlyNote')}</p>
      </section>

      <section className="card p-4 sm:p-5" aria-label={t('editMyDetails')}>
        <h2 className="mb-3 text-sm font-bold">{t('editMyDetails')}</h2>
        <form onSubmit={handleSaveProfile} noValidate>
          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="account-name" className="label">{t('fullName')}</label><input id="account-name" data-testid="account-name" className={`input ${fieldErrors.name ? 'input-error' : ''}`} value={form.name} onChange={(e) => updateForm('name', e.target.value)} />{fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}</div>
            <div><label htmlFor="account-email" className="label">{t('email')}</label><input id="account-email" data-testid="account-email" type="email" className={`input ${fieldErrors.email ? 'input-error' : ''}`} value={form.email} onChange={(e) => updateForm('email', e.target.value)} />{fieldErrors.email && <p className="field-error">{fieldErrors.email}</p>}</div>
          </div>
          <div className="mb-4"><label htmlFor="account-phone" className="label"><Phone size={14} className="mr-1 inline-block" />{t('phoneNumber')}</label><input id="account-phone" data-testid="account-phone" type="tel" inputMode="tel" value={form.phone} onChange={(e) => updateForm('phone', e.target.value)} placeholder="98765 43210" className={`input ${fieldErrors.phone ? 'input-error' : ''}`} />{fieldErrors.phone && <p className="field-error">{fieldErrors.phone}</p>}</div>
          <div className="mb-4">
            <label htmlFor="account-photo" className="label">{t('profilePhoto')}</label>
            <div className="flex flex-wrap items-center gap-3"><input id="account-photo" data-testid="account-photo" type="file" accept="image/jpeg,image/png" onChange={choosePhoto} className="max-w-full text-xs" />{photoPreview && <button type="button" className="btn-outline min-h-[40px]" onClick={() => { setPhotoFile(null); setPhotoRemoved(true); setPhotoPreview(''); }}> {t('remove')} </button>}</div>
            <p className="mt-1 text-xs text-muted">{t('photoRequirements')}</p>{photoError && <p className="field-error">{photoError}</p>}{fieldErrors.photo && <p className="field-error">{fieldErrors.photo}</p>}
          </div>
          <fieldset className="mb-4"><legend className="label">{t('language')}</legend><div className="inline-flex max-w-full flex-wrap rounded-lg border border-[#C7D0D8] p-1" role="radiogroup" aria-label={t('language')}>{languageOptions.map((opt) => <button key={opt.value} type="button" role="radio" aria-checked={form.language === opt.value} data-testid={`account-language-${opt.value}`} onClick={() => updateForm('language', opt.value)} className={`min-h-[44px] rounded-md px-3 text-sm font-semibold ${form.language === opt.value ? 'bg-[#E8F4F3] text-[#0F5E59]' : 'text-muted'}`}>{opt.label}</button>)}</div>{fieldErrors.language && <p className="field-error">{fieldErrors.language}</p>}</fieldset>
          {saveError && <div role="alert" className="mb-4 rounded-lg bg-[#FBE7E6] px-3 py-2.5 text-sm font-semibold text-[#B3261E]">{saveError}</div>}
          <button type="submit" data-testid="account-save" className="btn-primary w-full sm:w-auto" disabled={saving || !profileDirty}>{saving ? t('saving') : t('save')}</button>
        </form>
      </section>

      <section className="card p-4 sm:p-5" aria-label={t('yourData')}><h2 className="mb-1 text-sm font-bold">{t('yourData')}</h2><p className="text-xs leading-relaxed text-muted">{t('dataExportNote')} <Link to="/privacy" className="font-semibold text-[#0F5E59] hover:underline">{t('privacy')}</Link>.</p><button type="button" className="btn-outline mt-3" onClick={downloadMyData} disabled={exporting}>{exporting ? t('preparing') : t('downloadMyData')}</button>{exportError && <p className="mt-2 text-xs font-semibold text-[#B3261E]">{exportError}</p>}</section>

      <section className="card p-4 sm:p-5" aria-label={t('connectionUploads')}><h2 className="mb-3 text-sm font-bold">{t('connectionUploads')}</h2><div className="flex flex-wrap items-center gap-2"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${isOffline ? 'bg-[#FEF3DC] text-[#9A5B00]' : 'bg-[#E8F5EE] text-[#1F7A4D]'}`}>{isOffline ? <WifiOff size={13} /> : <Wifi size={13} />}{isOffline ? t('offline') : t('online')}</span><span className="text-xs text-muted">{pendingUploads.length ? t('uploadsNotSynced', { count: pendingUploads.length }) : t('allUploadsSynced')}</span></div><div className="mt-3" data-testid="pending-uploads">{pendingUploads.length === 0 ? <p className="text-xs text-[#1F7A4D]">{t('noUploadsPending')}</p> : <ul className="space-y-2">{pendingUploads.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FEF3DC] px-3 py-2"><span className="text-xs font-semibold">{item.taskCode || t('evidenceUpload')} · {item.photoCount ?? 0} {t('photos')}</span><StatusChip label={tFixed(item.status, item.status)} tone={item.status === 'failed' ? 'danger' : 'warning'} /></li>)}</ul>}</div><Link to={role === 'Worker' ? '/worker/sync' : '/notifications'} className="btn-outline mt-4 w-full text-xs"><RefreshCw size={15} /> {t('syncQueue')}</Link><p className="mt-2 text-xs text-muted">{t('uploadsStaySafe')}</p></section>

      {role === 'Worker' && <section className="card space-y-2 p-4 sm:p-5" aria-label={t('myGrievances')}><h2 className="text-sm font-bold">{t('myGrievances')}</h2>{grievances.length === 0 ? <p className="text-xs text-muted">{t('noGrievances')}</p> : grievances.map((g) => <Link key={g.id} to={`/issues/${encodeURIComponent(g.reference || g.id)}`} className="flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFB] p-3"><span className="text-xs font-semibold">{g.reference} · {tFixed(g.category, g.category)}</span><StatusChip label={tFixed(g.status, g.status)} tone={g.status === 'resolved' ? 'success' : 'warning'} /></Link>)}</section>}

      <section className="card p-4 sm:p-5" aria-label={t('changePassword')}><h2 className="mb-3 text-sm font-bold">{t('changePassword')}</h2><form onSubmit={handleChangePassword} noValidate>
        <div className="mb-4"><label htmlFor="account-current-password" className="label">{t('currentPassword')}</label><input id="account-current-password" data-testid="account-current-password" type={showPasswords ? 'text' : 'password'} autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={`input ${passwordFieldErrors.currentPassword ? 'input-error' : ''}`} />{passwordFieldErrors.currentPassword && <p className="field-error">{passwordFieldErrors.currentPassword}</p>}</div>
        <div className="mb-3"><label htmlFor="account-new-password" className="label">{t('newPassword')}</label><div className="relative"><input id="account-new-password" data-testid="account-new-password" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={`input pr-16 ${passwordFieldErrors.newPassword ? 'input-error' : ''}`} /><button type="button" onClick={() => setShowPasswords((s) => !s)} className="absolute right-2 top-1/2 min-h-[40px] -translate-y-1/2 px-2 text-xs font-semibold">{showPasswords ? t('hide') : t('show')}</button></div><div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F3]"><div className="h-full rounded-full bg-[#0F5E59]" style={{ width: `${rules.percent}%` }} /></div><p className="mt-1.5 text-xs text-muted">{t('strength')}: {rules.label}</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">{[[rules.lengthOk, t('passwordLength')], [rules.numberOk, t('passwordNumber')], [rules.symbolOk, t('passwordSymbol')]].map(([ok, label]) => <span key={label} className={`inline-flex items-center gap-1 ${ok ? 'text-[#1F7A4D]' : 'text-muted'}`}>{ok ? <CheckCircle2 size={15} /> : <Circle size={13} />}{label}</span>)}</div>{passwordFieldErrors.newPassword && <p className="field-error">{passwordFieldErrors.newPassword}</p>}</div>
        <div className="mb-4"><label htmlFor="account-confirm-password" className="label">{t('confirmPassword')}</label><input id="account-confirm-password" data-testid="account-confirm-password" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={`input ${passwordFieldErrors.confirmPassword ? 'input-error' : ''}`} />{passwordFieldErrors.confirmPassword && <p className="field-error">{passwordFieldErrors.confirmPassword}</p>}</div>
        {passwordError && <div role="alert" className="mb-4 rounded-lg bg-[#FBE7E6] px-3 py-2.5 text-sm font-semibold text-[#B3261E]">{passwordError}</div>}<button type="submit" data-testid="change-password-submit" className="btn-primary w-full sm:w-auto" disabled={passwordBusy}>{passwordBusy ? t('saving') : t('save')}</button>
      </form></section>

      <button type="button" data-testid="logout-button" onClick={requestLogout} disabled={loggingOut} className="btn-secondary w-full"><LogOut size={17} /> {loggingOut ? t('signingOut') : t('signOut')}</button>
      <ConfirmDialog open={logoutConfirmOpen} onClose={() => setLogoutConfirmOpen(false)} onConfirm={() => { setLogoutConfirmOpen(false); void doLogout(); }} title={t('signOutWithUploads')} confirmText={t('signOut')} cancelText={t('cancel')} danger loading={loggingOut}><p className="text-sm text-muted">{t('signOutWarning', { count: pendingUploads.length })}</p><p className="mt-2 text-xs text-muted">{t('uploadsStaySafe')}</p></ConfirmDialog>
    </div>
  );
}

export default AccountPage;

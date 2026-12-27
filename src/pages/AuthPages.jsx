import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Circle, Lock } from 'lucide-react';
import { DEMO_TOOLS_ENABLED } from '../config';
import { authService } from '../services/authService';
import { accountService } from '../services/accountService';
import { passwordRules } from '../services/shared/evidenceRules';
import { LANDING_BY_ROLE, DEMO_DISCLAIMER } from '../services/shared/constants';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';

function LangSwitcherInline() {
  const { lang, setLang } = useLang();
  return (
    <div className="flex items-center text-sm font-medium">
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`min-h-[44px] px-1.5 ${lang === 'en' ? 'font-bold text-[#16212B] underline decoration-[#0F5E59] decoration-2 underline-offset-4' : 'text-muted'}`}
      >
        EN
      </button>
      <span className="text-[#BCC6CF]">|</span>
      <button
        type="button"
        onClick={() => setLang('kn')}
        aria-pressed={lang === 'kn'}
        className={`min-h-[44px] px-1.5 ${lang === 'kn' ? 'font-bold text-[#16212B] underline decoration-[#0F5E59] decoration-2 underline-offset-4' : 'text-muted'}`}
      >
        KN
      </button>
      <span className="text-[#BCC6CF]">|</span>
      <button
        type="button"
        onClick={() => setLang('hi')}
        aria-pressed={lang === 'hi'}
        className={`min-h-[44px] px-1.5 ${lang === 'hi' ? 'font-bold text-[#16212B] underline decoration-[#0F5E59] decoration-2 underline-offset-4' : 'text-muted'}`}
      >
        HI
      </button>
    </div>
  );
}

export function LoginPage() {
  const { t } = useLang();
  const { user, loading: authLoading, login } = useAuth();
  const { isOffline } = useAppData();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lockSeconds, setLockSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && user && !user.mustChangePassword && user.name) {
      navigate(LANDING_BY_ROLE[user.role] || '/', { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (lockSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setLockSeconds((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockSeconds > 0]);

  const handleSuccess = (res) => {
    const u = res?.user;
    if (!u) return;
    if (u.mustChangePassword || !u.name) {
      try {
        sessionStorage.setItem('karmasetu_temp_pw', password);
      } catch {
        // ignore
      }
      navigate('/set-password', { replace: true });
    } else {
      navigate(LANDING_BY_ROLE[u.role] || '/', { replace: true });
    }
  };

  const doLogin = async (uUser, uPass) => {
    if (lockSeconds > 0 || submitting) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await authService.login({ username: uUser, password: uPass });
      handleSuccess(res);
      void login;
    } catch (err) {
      setErrorMsg(err?.message || 'Incorrect ID or password.');
      if (err?.code === 'LOGIN_LOCKED' || err?.status === 423 || err?.details?.locked) {
        setLockSeconds(Number(err?.details?.retryAfterSeconds) || 900);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    doLogin(username.trim(), password);
  };

  const demoAccounts = [
    { role: 'Admin', username: 'admin.demo' },
    { role: 'Officer', username: 'officer.demo' },
    { role: 'Supervisor', username: 'supervisor.demo' },
    { role: 'Worker', username: 'worker.demo' },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-[#F5F7F8] lg:flex-row">
      <div className="flex flex-col bg-[#0B3F3C] px-6 py-7 text-white sm:px-10 lg:min-h-dvh lg:w-[44%] lg:px-14 lg:py-16">
        <div className="lg:mt-10">
          <p className="text-3xl font-bold tracking-tight text-white lg:text-4xl">KarmaSetu</p>
          <p className="mt-2 text-sm text-[#CFE4E2] lg:hidden">{t('tagline')}</p>
          <h1 className="mt-10 hidden text-4xl font-bold leading-[1.15] text-white xl:text-[44px] lg:block">
            {t('loginHeroTitleA')}
            <br />
            {t('loginHeroTitleB')}
          </h1>
          <ul className="mt-10 hidden space-y-4 lg:block">
            {[t('loginBullet1'), t('loginBullet2'), t('loginBullet3')].map((text, i) => (
              <li key={i} className="flex items-start gap-3 text-[15px] text-[#E4F1EF]">
                <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-[#5CC8B8]" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-auto hidden pt-16 text-xs text-[#B9D8D5] lg:block">{DEMO_DISCLAIMER}</p>
      </div>

      <div className="flex flex-1 flex-col items-center justify-start px-4 pb-20 pt-6 sm:px-8 lg:justify-center lg:py-12">
        <div className="card w-full max-w-[510px] rounded-2xl p-5 sm:p-10">
          <div className="mb-5 flex items-center justify-between gap-2">
            <h2 className="text-2xl font-bold text-[#16212B] sm:text-[28px]">{t('signIn')}</h2>
            <LangSwitcherInline />
          </div>

          <form onSubmit={onSubmit} noValidate>

            <div className="mb-4">
              <label htmlFor="login-username" className="label">{t('usernameLabel')}</label>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="officer.demo"
                className="input"
              />
            </div>

            <div className="mb-4">
              <label htmlFor="login-password" className="label">{t('passwordLabel')}</label>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="input pr-16 md:h-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-2 top-1/2 flex min-h-[40px] -translate-y-1/2 items-center rounded-md px-2 text-xs font-semibold text-[#16212B] hover:bg-[#F5F7F8]"
                >
                  {showPassword ? t('hide') : t('show')}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div role="alert" className="mb-4 rounded-lg bg-[#FBE7E6] px-3 py-2.5 text-sm font-semibold text-[#B3261E]">
                {errorMsg}
              </div>
            )}

            {lockSeconds > 0 && (
              <div role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-[#B3261E]/30 bg-[#FBE7E6] px-3 py-2.5 text-sm font-bold text-[#B3261E]">
                <Lock size={16} />
                <span>Locked for {lockSeconds} s</span>
              </div>
            )}

            <button type="submit" className="btn-primary w-full text-base" disabled={submitting || lockSeconds > 0}>
              {submitting ? 'Signing in…' : t('signIn')}
            </button>

            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-xs text-muted sm:text-sm">{t('forgotPassword')}</p>
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                  isOffline ? 'bg-[#FEF3DC] text-[#9A5B00]' : 'bg-[#E8F5EE] text-[#1F7A4D]'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isOffline ? 'bg-[#9A5B00]' : 'bg-[#1F7A4D]'}`} />
                {isOffline ? t('offline') : t('online')}
              </span>
            </div>
          </form>


        </div>
        <p className="mt-5 pb-4 text-center text-xs text-muted lg:hidden">College project demo · sample data</p>
      </div>

    </div>
  );
}

export function SetPasswordPage() {
  const { t } = useLang();
  const { user, setUser, refreshUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [tempPassword, setTempPassword] = useState(() => {
    try {
      return sessionStorage.getItem('karmasetu_temp_pw') || '';
    } catch {
      return '';
    }
  });
  const [fullName, setFullName] = useState(user?.name || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const rules = passwordRules(newPassword);

  const onSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const localErrors = {};
    if (!user?.name && fullName.trim().length < 2) {
      localErrors.name = 'Full name must be at least 2 characters';
    }
    if (!rules.allOk) localErrors.newPassword = 'Include 10+ characters, a number and a symbol';
    if (newPassword !== confirmPassword) localErrors.confirmPassword = 'Passwords do not match';
    if (Object.keys(localErrors).length) {
      setFieldErrors(localErrors);
      setErrorMsg('Please check your details.');
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const res = await authService.setNewPassword({
        temporaryPassword: tempPassword,
        currentPassword: tempPassword,
        newPassword,
      });
      if (fullName.trim() && fullName.trim() !== user?.name) {
        try {
          const updated = await accountService.updateMe({ name: fullName.trim() });
          if (updated) setUser(updated);
        } catch {
          // ignore
        }
      }
      if (res?.user) setUser(res.user);
      try {
        sessionStorage.removeItem('karmasetu_temp_pw');
      } catch {
        // ignore
      }
      await refreshUser();
      navigate(LANDING_BY_ROLE[(res?.user || user)?.role] || '/', { replace: true });
    } catch (err) {
      setErrorMsg(err?.message || 'Could not update password.');
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F5F7F8] px-4 pb-20 pt-8 sm:px-6 lg:flex lg:items-center lg:justify-center lg:py-12">
      <div className="mx-auto w-full max-w-[510px]">
        <p className="mb-4 hidden text-center text-2xl font-bold text-[#0B3F3C] lg:block">KarmaSetu</p>
        <div className="rounded-t-2xl bg-[#0B3F3C] px-5 py-5 text-white sm:px-8">
          <p className="text-2xl font-bold">KarmaSetu</p>
          <p className="mt-1 text-sm text-[#CFE4E2]">{t('tagline')}</p>
        </div>
        <div className="rounded-b-2xl border border-t-0 border-[#E1E6EA] bg-white p-5 shadow-sm sm:p-8">
          <div className="mb-5 flex items-center justify-between gap-2">
            <h1 className="text-xl font-bold text-[#16212B] sm:text-2xl">{t('setNewPassword')}</h1>
            <LangSwitcherInline />
          </div>

          {!user && (
            <div className="mb-4 rounded-lg bg-[#FEF3DC] px-3 py-2.5 text-xs font-medium text-[#9A5B00]">
              {t('signInTempFirst')}{' '}
              <Link to="/login" className="font-bold underline">{t('goToSignIn')}</Link>
            </div>
          )}

          <form onSubmit={onSubmit} noValidate>
            {!user?.name && (
              <div className="mb-4">
                <label htmlFor="set-full-name" className="label">{t('fullName') || 'Full name'}</label>
                <input
                  id="set-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Priya Sharma"
                  className={`input ${fieldErrors.name ? 'input-error' : ''}`}
                />
                {fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}
              </div>
            )}
            <div className="mb-4">
              <label htmlFor="temp-password" className="label">{t('tempPassword')}</label>
              <input
                id="temp-password"
                type="password"
                autoComplete="current-password"
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                className="input"
              />
              {fieldErrors.temporaryPassword && <p className="field-error">{fieldErrors.temporaryPassword}</p>}
            </div>

            <div className="mb-3">
              <label htmlFor="new-password" className="label">{t('newPassword')}</label>
              <div className="relative">
                <input
                  id="new-password"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={`input pr-16 ${fieldErrors.newPassword ? 'input-error' : ''}`}
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-2 top-1/2 flex min-h-[40px] -translate-y-1/2 items-center rounded-md px-2 text-xs font-semibold text-[#16212B] hover:bg-[#F5F7F8]"
                >
                  {show ? t('hide') : t('show')}
                </button>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F3]">
                <div className="h-full rounded-full bg-[#0F5E59] transition-all" style={{ width: `${rules.percent}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted">Strength: {rules.label}</p>
              {fieldErrors.newPassword && <p className="field-error">{fieldErrors.newPassword}</p>}
            </div>

            <div className="mb-5">
              <label htmlFor="confirm-password" className="label">{t('confirmPassword')}</label>
              <input
                id="confirm-password"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={`input ${fieldErrors.confirmPassword ? 'input-error' : ''}`}
              />
              {fieldErrors.confirmPassword && <p className="field-error">{fieldErrors.confirmPassword}</p>}
            </div>

            <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs sm:text-sm">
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

            {errorMsg && (
              <div role="alert" className="mb-4 rounded-lg bg-[#FBE7E6] px-3 py-2.5 text-sm font-semibold text-[#B3261E]">
                {errorMsg}
              </div>
            )}

            <button type="submit" className="btn-primary w-full text-base" disabled={saving}>
              {saving ? 'Saving…' : t('saveContinue')}
            </button>

            {user && !user.mustChangePassword && (
              <button
                type="button"
                className="btn mt-2 w-full bg-transparent text-xs text-muted hover:bg-[#F5F7F8]"
                onClick={() => navigate(LANDING_BY_ROLE[user.role] || '/')}
              >
                Cancel and return
              </button>
            )}
          </form>
          <p className="mt-5 text-center text-xs text-muted">{DEMO_DISCLAIMER}</p>
        </div>
      </div>
    </div>
  );
}

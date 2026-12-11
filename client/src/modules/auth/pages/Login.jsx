import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/Toast';
import Loader from '../../../components/Loader';

export const LANDING_BY_ROLE = {
  Admin: '/admin/tasks',
  Officer: '/officer',
  Supervisor: '/supervisor',
};

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@karmasetu.dev' },
  { label: 'Officer · Ramanagar', email: 'officer.ramanagar@karmasetu.dev' },
  { label: 'Officer · Mysuru', email: 'officer.mysuru@karmasetu.dev' },
  { label: 'Supervisor · Ramanagar', email: 'supervisor.ramanagar@karmasetu.dev' },
  { label: 'Supervisor · Mysuru', email: 'supervisor.mysuru@karmasetu.dev' },
  { label: 'Supervisor · Belagavi', email: 'supervisor.belagavi@karmasetu.dev' },
];

const DEMO_PASSWORD = 'Test@1234';

export default function Login() {
  const { user, loading, login } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [form, setForm] = useState({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  if (loading) return <Loader label="Checking your session…" />;
  if (user) {
    const target = location.state?.from || LANDING_BY_ROLE[user.role] || '/';
    return <Navigate to={target} replace />;
  }

  const validate = () => {
    const errors = {};
    if (!form.email.trim()) errors.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Enter a valid email';
    if (!form.password) errors.password = 'Password is required';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    try {
      const loggedIn = await login(form.email.trim(), form.password);
      success(`Welcome back, ${loggedIn.name.split(' ')[0]}`);
      const target = location.state?.from || LANDING_BY_ROLE[loggedIn.role] || '/';
      navigate(target, { replace: true });
    } catch (err) {
      error(err.message || 'Unable to log in');
      setFieldErrors({ form: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (email) => {
    setForm({ email, password: DEMO_PASSWORD });
    setFieldErrors({});
  };

  return (
    <div className="grid min-h-screen bg-slate-50 lg:grid-cols-[1.1fr_1fr]">
      {/* Left: product story */}
      <section className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-brand-900 via-brand-800 to-teal-700 p-10 text-white lg:flex">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-xl font-black">क</span>
            <div>
              <p className="text-xl font-bold tracking-tight">KarmaSetu</p>
              <p className="text-xs uppercase tracking-[0.2em] text-brand-100">Phase I · demo</p>
            </div>
          </div>

          <h1 className="mt-16 max-w-md text-3xl font-bold leading-tight">
            A configurable workflow and accountability layer for rural development programmes.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-brand-100">
            KarmaSetu sits above NMMS, e-Shram and scheme MIS. It connects assignment, evidence,
            validation, escalation, corrective action and audit — without replacing any government
            system.
          </p>

          <ol className="mt-10 grid max-w-md gap-3 text-sm">
            {['Assignment', 'Evidence', 'Validation', 'Issue detection', 'Escalation', 'Corrective action', 'Verification', 'Closure', 'Audit'].map(
              (step, index) => (
                <li key={step} className="flex items-center gap-3">
                  <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-white/15 text-[11px] font-bold">
                    {index + 1}
                  </span>
                  <span className="text-brand-50">{step}</span>
                </li>
              )
            )}
          </ol>
        </div>

        <div className="rounded-xl border border-white/15 bg-white/10 p-4 text-xs text-brand-50">
          <p className="font-semibold uppercase tracking-wide text-white">KarmaSetu development build</p>
          <p className="mt-1 leading-relaxed">
            Configurable workflow, task assignment, evidence review, issue lifecycle and audit features.
            Database-backed workflows require MongoDB to be available.
          </p>
        </div>
      </section>

      {/* Right: form */}
      <section className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-6 lg:hidden">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-700 text-lg font-black text-white">क</span>
              <span className="text-lg font-bold text-slate-900">KarmaSetu</span>
            </div>
          </div>

          <div className="card p-6 sm:p-8">
            <h2 className="text-2xl font-bold text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">
              Use a demo account below or your own credentials.
            </p>

            <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
              <div>
                <label className="label" htmlFor="email">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  className="input"
                  placeholder="officer.ramanagar@karmasetu.dev"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  aria-invalid={Boolean(fieldErrors.email)}
                />
                {fieldErrors.email && <p className="field-error">{fieldErrors.email}</p>}
              </div>

              <div>
                <label className="label" htmlFor="password">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    className="input pr-16"
                    placeholder="••••••••"
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                    aria-invalid={Boolean(fieldErrors.password)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-2 my-auto h-7 rounded px-2 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                {fieldErrors.password && <p className="field-error">{fieldErrors.password}</p>}
              </div>

              {fieldErrors.form && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {fieldErrors.form}
                </p>
              )}

              <button type="submit" className="btn-primary w-full" disabled={submitting}>
                {submitting ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>

          <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Demo accounts · password Test@1234
            </p>
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => fillDemo(account.email)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs text-slate-600 transition hover:border-brand-300 hover:bg-brand-50"
                  title={account.email}
                >
                  <span className="block font-semibold text-slate-800">{account.label}</span>
                  <span className="block truncate">{account.email}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

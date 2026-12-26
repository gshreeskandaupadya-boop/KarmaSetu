import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import { useToast } from '../../../components/Toast';

const EMPTY_FORM = {
  title: '',
  description: '',
  scheme: '',
  worksiteName: '',
  lat: '',
  lng: '',
  assignedTo: '',
  priority: 'medium',
  deadline: '',
  nmmsRef: '',
  eShramRef: '',
};

// Server field names (contract 422 errors) mapped to this form's input keys.
const SERVER_FIELD_KEYS = {
  title: 'title',
  description: 'description',
  scheme: 'scheme',
  'worksite.name': 'worksiteName',
  'worksite.lat': 'lat',
  'worksite.lng': 'lng',
  assignedTo: 'assignedTo',
  priority: 'priority',
  deadline: 'deadline',
};

export default function CreateTask() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const detailBase = user?.role === 'Admin' ? '/admin/tasks' : '/officer/tasks';
  const listPath = user?.role === 'Admin' ? '/admin/tasks' : '/officer';
  const { success, error: toastError } = useToast();

  const [options, setOptions] = useState({ schemes: [], supervisors: [] });
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);

  const loadOptions = useCallback(async () => {
    setLoadingOptions(true);
    setOptionsError('');
    try {
      const { data } = await api.get('/tasks/meta/options');
      setOptions(data.data);
    } catch (err) {
      setOptionsError(err.message || 'Could not load schemes and supervisors');
    } finally {
      setLoadingOptions(false);
    }
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const supervisors = options.supervisors.filter(
    (assignee) => !form.scheme || assignee.schemeIds.includes(form.scheme)
  );

  const update = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => ({ ...prev, [key]: undefined, form: undefined }));
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      toastError('This browser does not expose geolocation; enter coordinates manually.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        setLocating(false);
        success('Worksite coordinates filled from browser');
      },
      () => {
        setLocating(false);
        toastError('Could not read location. Enter latitude and longitude manually.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const validate = () => {
    const errors = {};
    if (!form.title.trim()) errors.title = 'Title is required';
    if (form.title.trim().length > 120) errors.title = 'Keep the title under 120 characters';
    if (!form.scheme) errors.scheme = 'Select a scheme';
    if (!form.worksiteName.trim()) errors.worksiteName = 'Worksite name is required';

    const lat = Number(form.lat);
    const lng = Number(form.lng);
    if (form.lat === '' || Number.isNaN(lat)) errors.lat = 'Latitude is required';
    else if (lat < -90 || lat > 90) errors.lat = 'Latitude must be between -90 and 90';
    if (form.lng === '' || Number.isNaN(lng)) errors.lng = 'Longitude is required';
    else if (lng < -180 || lng > 180) errors.lng = 'Longitude must be between -180 and 180';

    if (!form.assignedTo) errors.assignedTo = 'Select a supervisor';
    if (form.deadline && new Date(form.deadline) < new Date(new Date().toDateString())) {
      errors.deadline = 'Deadline cannot be in the past';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    try {
      const { data } = await api.post('/tasks', {
        title: form.title.trim(),
        description: form.description.trim(),
        scheme: form.scheme,
        worksite: { name: form.worksiteName.trim(), lat: Number(form.lat), lng: Number(form.lng) },
        assignedTo: form.assignedTo,
        priority: form.priority,
        deadline: form.deadline || undefined,
        externalRefs: { nmmsRef: form.nmmsRef.trim(), eShramRef: form.eShramRef.trim() },
      });
      success(`Task created at stage “${data.data.currentStage?.label || 'Assignment'}”`);
      navigate(`${detailBase}/${data.data._id}`);
    } catch (err) {
      const mapped = Array.isArray(err.errors)
        ? err.errors.reduce((acc, item) => {
            const key = SERVER_FIELD_KEYS[item.field];
            if (key) acc[key] = item.message;
            return acc;
          }, {})
        : {};
      // Field errors show beside their inputs; anything else (403, 409, unknown field) shows inline and as a toast.
      if (Object.keys(mapped).length === 0) mapped.form = err.message || 'Could not create the task';
      setFieldErrors(mapped);
      toastError(err.message || 'Could not create the task');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingOptions) return <Loader label="Loading schemes and supervisors…" />;

  if (optionsError) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>Schemes and supervisors could not be loaded: {optionsError}</span>
          <button type="button" className="btn-secondary" onClick={loadOptions}>Retry</button>
        </div>
        <Link to={listPath} className="mt-4 inline-block text-sm font-semibold text-brand-700 hover:underline">
          Back to {user?.role === 'Admin' ? 'all tasks' : 'the officer dashboard'}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-center gap-2 text-xs text-slate-500">
        <Link to={listPath} className="font-semibold text-brand-700 hover:underline">
          {user?.role === 'Admin' ? 'All tasks' : 'Officer dashboard'}
        </Link>
        <span aria-hidden="true">/</span>
        <span>Create task</span>
      </div>

      <header>
        <h1 className="text-2xl font-bold text-slate-900">Assign a new task</h1>
        <p className="mt-1 text-sm text-slate-600">
          The task starts at the first stage of the selected scheme’s configured workflow.
        </p>
      </header>

      <form className="mt-5 space-y-5" onSubmit={handleSubmit} noValidate>
        <section className="card">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Task details</h2>
          </div>
          <div className="card-body grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="title">
                Title
              </label>
              <input
                id="title"
                className="input"
                placeholder="e.g. Verify soak pit construction — Ward 4"
                value={form.title}
                onChange={(e) => update('title', e.target.value)}
              />
              {fieldErrors.title && <p className="field-error">{fieldErrors.title}</p>}
            </div>

            <div className="sm:col-span-2">
              <label className="label" htmlFor="description">
                Description
              </label>
              <textarea
                id="description"
                className="input min-h-[90px]"
                placeholder="What needs to be verified, which asset, any known issues…"
                value={form.description}
                onChange={(e) => update('description', e.target.value)}
              />
            </div>

            <div>
              <label className="label" htmlFor="scheme">
                Scheme
              </label>
              <select
                id="scheme"
                className="input"
                value={form.scheme}
                onChange={(e) => update('scheme', e.target.value)}
              >
                <option value="">Select scheme</option>
                {options.schemes.map((scheme) => (
                  <option key={scheme.id} value={scheme.id}>
                    {scheme.code} — {scheme.name}
                  </option>
                ))}
              </select>
              {fieldErrors.scheme && <p className="field-error">{fieldErrors.scheme}</p>}
              {!options.schemes.length && (
                <p className="mt-2 text-xs text-amber-700">No active schemes are open to your account. Ask an administrator to enable one.</p>
              )}
            </div>

            <div>
              <label className="label" htmlFor="priority">
                Priority
              </label>
              <select
                id="priority"
                className="input"
                value={form.priority}
                onChange={(e) => update('priority', e.target.value)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Worksite</h2>
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={useMyLocation} disabled={locating}>
              {locating ? 'Locating…' : '📍 Use my current location'}
            </button>
          </div>
          <div className="card-body grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <label className="label" htmlFor="worksiteName">
                Worksite name
              </label>
              <input
                id="worksiteName"
                className="input"
                placeholder="e.g. Anganwadi compound, Keregodu GP"
                value={form.worksiteName}
                onChange={(e) => update('worksiteName', e.target.value)}
              />
              {fieldErrors.worksiteName && <p className="field-error">{fieldErrors.worksiteName}</p>}
            </div>
            <div>
              <label className="label" htmlFor="lat">
                Latitude
              </label>
              <input
                id="lat"
                className="input"
                inputMode="decimal"
                placeholder="12.720865"
                value={form.lat}
                onChange={(e) => update('lat', e.target.value)}
              />
              {fieldErrors.lat && <p className="field-error">{fieldErrors.lat}</p>}
            </div>
            <div>
              <label className="label" htmlFor="lng">
                Longitude
              </label>
              <input
                id="lng"
                className="input"
                inputMode="decimal"
                placeholder="77.131210"
                value={form.lng}
                onChange={(e) => update('lng', e.target.value)}
              />
              {fieldErrors.lng && <p className="field-error">{fieldErrors.lng}</p>}
            </div>
            <div>
              <label className="label" htmlFor="deadline">
                Deadline
              </label>
              <input
                id="deadline"
                type="date"
                className="input"
                value={form.deadline}
                onChange={(e) => update('deadline', e.target.value)}
              />
              {fieldErrors.deadline && <p className="field-error">{fieldErrors.deadline}</p>}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Assignment</h2>
          </div>
          <div className="card-body">
            <label className="label" htmlFor="assignedTo">
              Assign to supervisor or worker
            </label>
            <select
              id="assignedTo"
              className="input"
              value={form.assignedTo}
              onChange={(e) => update('assignedTo', e.target.value)}
            >
              <option value="">Select a supervisor or worker</option>
              {supervisors.map((supervisor) => (
                <option key={supervisor.id} value={supervisor.id}>
                  {supervisor.name} · {supervisor.role}
                  {supervisor.jurisdiction?.gramPanchayat ? ` — ${supervisor.jurisdiction.gramPanchayat}` : ''}
                </option>
              ))}
            </select>
            {fieldErrors.assignedTo && <p className="field-error">{fieldErrors.assignedTo}</p>}
            {!supervisors.length && (
              <p className="mt-2 text-xs text-amber-700">
                No eligible supervisors or workers in your jurisdiction for this scheme. Ask an administrator to map one.
              </p>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Cross-scheme references
            </h2>
            <span className="badge-phase2">Simulated</span>
          </div>
          <div className="card-body grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="nmmsRef">
                NMMS reference
              </label>
              <input
                id="nmmsRef"
                className="input"
                placeholder="NMMS/2025/KA/00123"
                value={form.nmmsRef}
                onChange={(e) => update('nmmsRef', e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="eShramRef">
                e-Shram reference
              </label>
              <input
                id="eShramRef"
                className="input"
                placeholder="ESHRAM-KA-4471"
                value={form.eShramRef}
                onChange={(e) => update('eShramRef', e.target.value)}
              />
            </div>
            <p className="text-xs text-slate-500 sm:col-span-2">
              Reference numbers are stored on the task for traceability only. Phase I performs no live
              NMMS or e-Shram integration.
            </p>
          </div>
        </section>

        {fieldErrors.form && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {fieldErrors.form}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Creating…' : 'Create task'}
          </button>
          <Link to={listPath} className="btn-secondary">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

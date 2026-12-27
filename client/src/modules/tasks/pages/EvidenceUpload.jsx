import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../../../api/axios';
import Loader from '../../../components/Loader';
import StatusBadge from '../../../components/StatusBadge';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../context/AuthContext';
import { formatDay } from '../utils/format';
import { getCachedTaskBundle, queueEvidence, getQueuedEvidence } from '../offlineEvidenceStore';
import { syncQueuedEvidence } from '../offlineEvidenceSync';

const MAX_MB = 5;
const ACCEPTED = ['image/jpeg', 'image/png'];

export default function EvidenceUpload() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { success, error: toastError } = useToast();
  const { user } = useAuth();
  const basePath = user?.role === 'Worker' ? '/worker/tasks' : '/supervisor';
  const portalPath = user?.role === 'Worker' ? '/worker' : '/supervisor';

  const [task, setTask] = useState(null);
  const [workflow, setWorkflow] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [offlineMode, setOfflineMode] = useState(!navigator.onLine);
  const [queuedCount, setQueuedCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [coords, setCoords] = useState({ lat: '', lng: '' });
  const [geoSource, setGeoSource] = useState('manual');
  const [locating, setLocating] = useState(false);
  const [capturedAt, setCapturedAt] = useState(new Date().toISOString());
  const [remarks, setRemarks] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const rules = workflow?.evidenceRequirements || { photo: true, geoTag: true, timestamp: true, remarks: false };

  const refreshQueueCounts = () => getQueuedEvidence()
    .then((rows) => {
      const mine = rows.filter((entry) => entry.taskId === id);
      setQueuedCount(mine.length);
      setFailedCount(mine.filter((entry) => entry.status === 'failed' || entry.status === 'conflict').length);
    })
    .catch(() => {});

  const syncQueue = async () => {
    if (!navigator.onLine || syncing) return;
    setSyncing(true);
    try {
      const result = await syncQueuedEvidence();
      await refreshQueueCounts();
      if (result.synced) success(`${result.synced} locally queued item(s) synchronized`);
      if (result.failed) toastError(`${result.failed} item(s) failed to upload. Retry when the connection is back.`);
      if (result.conflicts) toastError(`${result.conflicts} item(s) were refused by the server and kept for review.`);
    } catch (err) { toastError(err.message || 'Could not synchronize queued evidence'); }
    finally { setSyncing(false); }
  };

  useEffect(() => {
    const update = () => setOfflineMode(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    refreshQueueCounts();
    window.addEventListener('karmasetu:offline-sync-complete', refreshQueueCounts);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); window.removeEventListener('karmasetu:offline-sync-complete', refreshQueueCounts); };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get(`/tasks/${id}`);
        if (cancelled) return;
        setTask(data.data.task);
        setWorkflow(data.data.workflow);
        setCoords({
          lat: data.data.task.worksite?.lat?.toFixed(6) || '',
          lng: data.data.task.worksite?.lng?.toFixed(6) || '',
        });
        if (data.data.evidence?.length) {
          setLoadError('Evidence has already been submitted for this task. Open the task to view it.');
        }
      } catch (err) {
        if (!cancelled) {
          try {
            const cached = await getCachedTaskBundle(id);
            if (cached?.task) {
              setTask(cached.task);
              setWorkflow(cached.workflow || null);
              setCoords({ lat: cached.task.worksite?.lat?.toFixed(6) || '', lng: cached.task.worksite?.lng?.toFixed(6) || '' });
              setOfflineMode(true);
            } else setLoadError(err.message);
          } catch { setLoadError(err.message); }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Object URL for the local preview, revoked on change/unmount.
  useEffect(() => {
    if (!file) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const limits = useMemo(
    () => ({ maxMb: rules.maxPhotoMb || MAX_MB }),
    [rules.maxPhotoMb]
  );

  const handleFile = (event) => {
    const selected = event.target.files?.[0];
    setFieldErrors((prev) => ({ ...prev, photo: undefined }));
    if (!selected) {
      setFile(null);
      return;
    }
    if (!ACCEPTED.includes(selected.type)) {
      setFieldErrors((prev) => ({ ...prev, photo: 'Only JPG or PNG images are accepted' }));
      setFile(null);
      return;
    }
    if (selected.size > limits.maxMb * 1024 * 1024) {
      setFieldErrors((prev) => ({ ...prev, photo: `Photo must be ${limits.maxMb} MB or smaller` }));
      setFile(null);
      return;
    }
    setFile(selected);
    setCapturedAt(new Date().toISOString());
  };

  const captureLocation = () => {
    if (!navigator.geolocation) {
      toastError('Geolocation is unavailable in this browser. Type the coordinates instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        });
        setGeoSource('browser');
        setCapturedAt(new Date().toISOString());
        setLocating(false);
        success('Location captured from this device');
      },
      (err) => {
        setLocating(false);
        toastError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Enter coordinates manually.'
            : 'Could not get a location fix. Enter coordinates manually.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const validate = () => {
    const errors = {};
    if (rules.photo && !file) errors.photo = 'A site photo is required';

    const lat = Number(coords.lat);
    const lng = Number(coords.lng);
    const geoOk = coords.lat !== '' && coords.lng !== '' && !Number.isNaN(lat) && !Number.isNaN(lng);
    if (rules.geoTag && !geoOk) errors.geo = 'Coordinates are required for this scheme';
    if (geoOk && (lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
      errors.geo = 'Coordinates must be within valid latitude/longitude ranges';
    }
    if (rules.remarks && !remarks.trim()) errors.remarks = 'Remarks are required for this scheme';

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    if (!navigator.onLine || offlineMode) {
      try {
        const queued = await queueEvidence({ taskId: id, photo: file || null, lat: coords.lat, lng: coords.lng, capturedAt, remarks: remarks.trim(), geoSource });
        await refreshQueueCounts();
        success('Saved on this device only; not yet accepted by the server');
        setFieldErrors({});
        setSubmitting(false);
        setOfflineMode(true);
        return queued;
      } catch (err) {
        toastError(err.message || 'Could not save evidence offline');
        setSubmitting(false);
        return null;
      }
    }
    try {
      // Contract POST /tasks/:ref/evidence: photos, remark, location (JSON), phase.
      const formData = new FormData();
      if (file) formData.append('photo', file);
      formData.append('remark', remarks.trim());
      formData.append('location', JSON.stringify({ lat: Number(coords.lat), lng: Number(coords.lng) }));
      formData.append('phase', 'initial');
      formData.append('capturedAt', capturedAt);
      formData.append('geoSource', geoSource);

      await api.post(`/tasks/${id}/evidence`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 30000,
      });

      success('Evidence submitted — the officer can now review it');
      navigate(`${basePath}/${id}`);
    } catch (err) {
      const networkLoss = !navigator.onLine || !err.status || err.status === 503;
      if (networkLoss) {
        try {
          await queueEvidence({ taskId: id, photo: file, lat: coords.lat, lng: coords.lng, capturedAt, remarks: remarks.trim(), geoSource });
          await refreshQueueCounts();
          setOfflineMode(true);
          success('Upload failed on the connection. Evidence saved locally; it has not reached the server yet.');
          return;
        } catch (queueError) { toastError(queueError.message); }
      }
      toastError(err.message);
      if (Array.isArray(err.errors)) {
        setFieldErrors(
          err.errors.reduce((acc, item) => ({ ...acc, [String(item.field)]: item.message }), {})
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Loader label="Preparing evidence form…" />;
  if (loadError && !task) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="card border-rose-200 p-6 text-sm text-rose-700">{loadError}</div>
      </div>
    );
  }

  const alreadySubmitted = task?.status === 'evidence_submitted';
  const notStarted = task?.status === 'assigned';

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-center gap-2 text-xs text-slate-500">
        <Link to={portalPath} className="font-semibold text-brand-700 hover:underline">
          My tasks
        </Link>
        <span aria-hidden="true">/</span>
        <Link to={`${basePath}/${id}`} className="font-semibold text-brand-700 hover:underline">
          {task?.title}
        </Link>
        <span aria-hidden="true">/</span>
        <span>Evidence</span>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Submit site evidence</h1>
          <p className="mt-1 text-sm text-slate-600">
            {task?.title} · {task?.scheme?.code} · deadline {formatDay(task?.deadline)}
          </p>
        </div>
        {task && <StatusBadge value={task.status} />}
      </header>

      {notStarted && (
        <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          This task has not been started yet. Go back to the task and press <strong>Start work</strong> before
          submitting evidence.
        </div>
      )}

      {alreadySubmitted && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Evidence has already been submitted for this task. Evidence is immutable in KarmaSetu, so the form
          is closed. <Link to={`/supervisor/${id}`} className="font-semibold underline">View the task</Link>.
        </div>
      )}

      <div className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">This scheme requires:</span>{' '}
        {[
          rules.photo && 'photo',
          rules.geoTag && 'geo-tag',
          rules.timestamp && 'timestamp',
          rules.remarks && 'remarks',
        ]
          .filter(Boolean)
          .join(' · ') || 'no mandatory items'}
        {' · '}max {limits.maxMb} MB
      </div>

      {(offlineMode || queuedCount > 0) && <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"><div><strong>{failedCount > 0 ? 'Upload failed, saved on this device' : offlineMode ? 'Offline capture mode' : 'Pending synchronization'}</strong><p className="text-xs">{queuedCount} item(s) stored on this device{failedCount > 0 ? `, ${failedCount} need a retry` : ''}. Locally queued evidence is not server-accepted until sync succeeds.</p></div>{queuedCount > 0 && <button type="button" className="btn-secondary min-h-[48px]" disabled={syncing || !navigator.onLine} onClick={syncQueue}>{syncing ? 'Syncing…' : failedCount > 0 ? 'Retry upload' : 'Synchronize now'}</button>}</div>}

      <form className="mt-5 space-y-5" onSubmit={handleSubmit} noValidate>
        <section className="card">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Site photo</h2>
            <span className="text-xs text-slate-400">JPG / PNG · max {limits.maxMb} MB</span>
          </div>
          <div className="card-body">
            <input
              id="photo"
              type="file"
              accept="image/jpeg,image/png"
              className="block w-full cursor-pointer rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-brand-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-800"
              onChange={handleFile}
              disabled={alreadySubmitted}
            />
            {fieldErrors.photo && <p className="field-error">{fieldErrors.photo}</p>}

            {preview && (
              <div className="mt-4">
                <img
                  src={preview}
                  alt="Selected evidence preview"
                  className="max-h-72 w-full rounded-lg border border-slate-200 object-contain bg-slate-50"
                />
                <p className="mt-1 text-xs text-slate-500">
                  {file?.name} · {(file?.size / 1024).toFixed(0)} KB
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Location</h2>
            <button
              type="button"
              className="btn-secondary px-3 py-1.5 text-xs"
              onClick={captureLocation}
              disabled={locating || alreadySubmitted}
            >
              {locating ? 'Locating…' : '📍 Capture current location'}
            </button>
          </div>
          <div className="card-body grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="lat">
                Latitude
              </label>
              <input
                id="lat"
                className="input"
                inputMode="decimal"
                value={coords.lat}
                onChange={(e) => {
                  setCoords((prev) => ({ ...prev, lat: e.target.value }));
                  setGeoSource('manual');
                }}
                disabled={alreadySubmitted}
              />
            </div>
            <div>
              <label className="label" htmlFor="lng">
                Longitude
              </label>
              <input
                id="lng"
                className="input"
                inputMode="decimal"
                value={coords.lng}
                onChange={(e) => {
                  setCoords((prev) => ({ ...prev, lng: e.target.value }));
                  setGeoSource('manual');
                }}
                disabled={alreadySubmitted}
              />
            </div>
            {fieldErrors.geo && (
              <p className="field-error sm:col-span-2">{fieldErrors.geo}</p>
            )}
            <p className="text-xs text-slate-500 sm:col-span-2">
              Captured via {geoSource === 'browser' ? 'the browser Geolocation API' : 'manual entry'}. If
              GPS is unavailable, type the coordinates read from the worksite record.
            </p>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Timestamp &amp; remarks</h2>
            <span className="text-xs text-slate-400">Auto-recorded</span>
          </div>
          <div className="card-body space-y-4">
            <div>
              <p className="label">Captured at</p>
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                {new Date(capturedAt).toLocaleString('en-IN')}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                The server also records its own receipt time — neither value can be edited later.
              </p>
            </div>
            <div>
              <label className="label" htmlFor="remarks">
                Remarks {rules.remarks ? '(required)' : '(optional)'}
              </label>
              <textarea
                id="remarks"
                className="input min-h-[90px]"
                placeholder="e.g. Soak pit completed with twin chambers; lid curing in progress."
                maxLength={500}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                disabled={alreadySubmitted}
              />
              <p className="mt-1 text-right text-[11px] text-slate-400">{remarks.length}/500</p>
              {fieldErrors.remarks && <p className="field-error">{fieldErrors.remarks}</p>}
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="btn-primary"
            disabled={submitting || alreadySubmitted || notStarted}
          >
            {submitting ? 'Submitting evidence…' : 'Submit evidence'}
          </button>
          <Link to={`/supervisor/${id}`} className="btn-secondary">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

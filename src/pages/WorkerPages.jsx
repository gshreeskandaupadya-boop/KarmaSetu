import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Camera,
  ImagePlus,
  MapPin,
  Plus,
  RefreshCw,
  WifiOff,
  ClipboardList,
} from 'lucide-react';
import { taskService } from '../services/taskService';
import { evidenceService } from '../services/evidenceService';
import { issueService } from '../services/issueService';
import { notificationService } from '../services/notificationService';
import { notificationTargetPath } from '../services/shared/notificationLink';
import { checkEvidenceSubmission } from '../services/shared/evidenceRules';
import { formatDateNoYear, formatTime, relativeTime } from '../services/shared/format';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';
import { useAppData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import {
  StatusChip,
  SlaChip,
  StageStepper,
  EvidenceCard,
  EvidenceGallery,
  Skeleton,
  EmptyState,
  ErrorState,
} from '../components/ui';
import { ReportProblemModal, GrievanceModal } from '../components/WorkerModals';
import { txt } from '../i18nPages';

function workerChipProps(tk) {
  if (tk.stage === 'assigned') return { label: 'New', tone: 'info' };
  if (tk.stage === 'in_progress') return { label: 'In progress', tone: 'primary' };
  if (tk.stage === 'correction') return { label: 'Correction', tone: 'danger' };
  if (tk.stage === 'submitted') return { label: 'Submitted', tone: 'info' };
  if (tk.stage === 'review') return { label: 'Review', tone: 'warning' };
  if (tk.stage === 'verification') return { label: tk.verificationPassed ? 'Verified' : 'Verification', tone: tk.verificationPassed ? 'success' : 'info' };
  if (tk.stage === 'closed') return { label: 'Closed', tone: 'success' };
  return { label: tk.stageLabel || tk.stage, tone: 'muted' };
}

export function WorkerHomePage() {
  const { t } = useLang();
  const { dataTick, isOffline } = useAppData();
  const toastApi = useToast();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [problemTask, setProblemTask] = useState(null);
  const [startingId, setStartingId] = useState('');
  const [queueItems, setQueueItems] = useState([]);

  const load = useCallback(async () => {
    try {
      setError('');
      const [list, qList] = await Promise.all([
        taskService.listTasks({ mine: true }),
        evidenceService.getQueue().catch(() => []),
      ]);
      setTasks(Array.isArray(list) ? list : []);
      setQueueItems(Array.isArray(qList) ? qList : []);
    } catch (err) {
      setError(err?.message || 'Could not load your tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const queueStatusByTask = useMemo(() => {
    const map = {};
    for (const item of queueItems) {
      if (!item?.taskCode) continue;
      if (item.status === 'failed') map[item.taskCode] = 'failed';
      else if ((item.status === 'queued' || item.status === 'uploading') && map[item.taskCode] !== 'failed') {
        map[item.taskCode] = 'queued';
      }
    }
    return map;
  }, [queueItems]);

  const upcomingTasks = tasks.filter((tk) => tk.stage === 'assigned');
  const ongoingTasks = tasks.filter((tk) => tk.stage === 'in_progress' || tk.stage === 'correction');

  const startWork = async (tk) => {
    setStartingId(tk.id);
    try {
      await taskService.startWork(tk.code);
      toastApi.toast(`Started ${tk.code}`, 'success');
      load();
    } catch (err) {
      toastApi.toast(err?.message || 'Could not start work.', 'error');
    } finally {
      setStartingId('');
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="sr-only">{t('workerHome')}</h1>
      {isOffline && (
        <div className="flex items-center gap-2 rounded-xl bg-[#FEF3DC] px-3 py-2.5 text-xs font-semibold text-[#9A5B00]">
          <WifiOff size={16} /> {txt('No internet. Your work is saved on this phone.')}
        </div>
      )}

      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={3} />
      ) : (
        <div className="space-y-6">
          {/* Upcoming Section */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#16212B]">{t('upcomingTasks')}</h2>
              <span className="rounded-full bg-[#EEF1F3] px-2 py-0.5 text-xs font-semibold text-muted">{upcomingTasks.length}</span>
            </div>
            {upcomingTasks.length === 0 ? (
              <div className="card p-4 text-center text-xs text-muted">{t('noUpcomingTasks')}</div>
            ) : (
              <div className="space-y-3">
                {upcomingTasks.map((tk) => {
                  const chip = workerChipProps(tk);
                  return (
                    <div key={tk.id} className="card p-4">
                      <Link to={`/worker/tasks/${encodeURIComponent(tk.code)}`} className="block">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-muted">{tk.code}</span>
                          <StatusChip label={chip.label} tone={chip.tone} />
                        </div>
                        <p className="mt-1.5 text-base font-bold text-[#16212B]">{tk.title}</p>
                        <p className="mt-1 text-xs text-muted">{tk.village} · {t('due')} {formatDateNoYear(tk.dueDate)} · {tk.priority}</p>
                      </Link>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className="btn-primary flex-1 text-xs"
                          disabled={startingId === tk.id}
                          onClick={() => startWork(tk)}
                        >
                          {startingId === tk.id ? 'Starting…' : t('startWork')}
                        </button>
                        <button type="button" className="btn-outline flex-1 text-xs" onClick={() => setProblemTask(tk)}>
                          {t('reportProblem')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Ongoing Section */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#16212B]">{t('ongoingTasks')}</h2>
              <span className="rounded-full bg-[#EEF1F3] px-2 py-0.5 text-xs font-semibold text-muted">{ongoingTasks.length}</span>
            </div>
            {ongoingTasks.length === 0 ? (
              <div className="card p-4 text-center text-xs text-muted">{t('noOngoingTasks')}</div>
            ) : (
              <div className="space-y-3">
                {ongoingTasks.map((tk) => {
                  const chip = workerChipProps(tk);
                  return (
                    <div key={tk.id} className={`card p-4 ${tk.stage === 'correction' ? 'border-[#E9C6C4]' : ''}`}>
                      <Link to={`/worker/tasks/${encodeURIComponent(tk.code)}`} className="block">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-muted">{tk.code}</span>
                          <StatusChip label={chip.label} tone={chip.tone} />
                        </div>
                        <p className="mt-1.5 text-base font-bold text-[#16212B]">{tk.title}</p>
                        <p className="mt-1 text-xs text-muted">{tk.village} · {t('due')} {formatDateNoYear(tk.dueDate)} · {tk.priority}</p>
                      </Link>
                      {tk.stage === 'correction' && (
                        <p className="mt-2.5 rounded-lg bg-[#FBE7E6] px-2.5 py-2 text-xs font-medium text-[#B3261E]">
                          {tk.lastRejection?.reason || 'Correction requested.'}
                        </p>
                      )}
                      <div className="mt-3 flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EEF1F3]">
                          <div className="h-full bg-[#0F5E59]" style={{ width: `${tk.progress || (tk.stage === 'correction' ? 60 : 20)}%` }} />
                        </div>
                        <span className="text-[11px] font-semibold text-muted">{tk.progress || 0}%</span>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Link to={`/worker/tasks/${encodeURIComponent(tk.code)}/evidence`} className="btn-primary flex-1 text-xs">
                          {tk.stage === 'correction' ? t('addNewEvidence') : t('addEvidence')}
                        </Link>
                        <button type="button" className="btn-outline flex-1 text-xs" onClick={() => setProblemTask(tk)}>
                          {t('reportProblem')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <ReportProblemModal open={Boolean(problemTask)} task={problemTask} onClose={() => setProblemTask(null)} onReported={load} />
    </div>
  );
}

export function WorkerYourTasksPage() {
  const { t } = useLang();
  const { dataTick, isOffline } = useAppData();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [problemTask, setProblemTask] = useState(null);

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await taskService.listTasks({ mine: true });
      setTasks(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'Could not load your tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, dataTick]);

  const ongoingTasks = tasks.filter((tk) => tk.stage === 'in_progress' || tk.stage === 'correction');

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between px-1">
        <h1 className="text-lg font-bold text-[#16212B]">{t('yourTasks')}</h1>
        <span className="text-xs font-semibold text-muted">{ongoingTasks.length} task(s)</span>
      </div>

      {isOffline && (
        <div className="flex items-center gap-2 rounded-xl bg-[#FEF3DC] px-3 py-2.5 text-xs font-semibold text-[#9A5B00]">
          <WifiOff size={16} /> {txt('Offline mode.')}
        </div>
      )}

      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? (
        <Skeleton lines={3} />
      ) : ongoingTasks.length === 0 ? (
        <EmptyState icon={ClipboardList} title={txt('No ongoing tasks')} description="Tasks currently in progress or requiring correction will appear here." />
      ) : (
        <div className="space-y-3">
          {ongoingTasks.map((tk) => {
            const chip = workerChipProps(tk);
            return (
              <div key={tk.id} className={`card p-4 ${tk.stage === 'correction' ? 'border-[#E9C6C4]' : ''}`}>
                <Link to={`/worker/tasks/${encodeURIComponent(tk.code)}`} className="block">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted">{tk.code}</span>
                    <StatusChip label={chip.label} tone={chip.tone} />
                  </div>
                  <p className="mt-1.5 text-base font-bold text-[#16212B]">{tk.title}</p>
                  <p className="mt-1 text-xs text-muted">{tk.village} · {t('due')} {formatDateNoYear(tk.dueDate)} · {tk.priority}</p>
                </Link>

                {tk.stage === 'correction' && (
                  <p className="mt-2.5 rounded-lg bg-[#FBE7E6] px-2.5 py-2 text-xs font-medium text-[#B3261E]">
                    {tk.lastRejection?.reason || 'Correction requested by supervisor.'}
                  </p>
                )}

                <div className="mt-3 flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EEF1F3]">
                    <div className="h-full bg-[#0F5E59]" style={{ width: `${tk.progress || 60}%` }} />
                  </div>
                  <span className="text-[11px] font-semibold text-muted">{tk.progress || 0}%</span>
                </div>

                <div className="mt-3 flex gap-2">
                  <Link to={`/worker/tasks/${encodeURIComponent(tk.code)}/evidence`} className="btn-primary flex-1 text-xs">
                    {tk.stage === 'correction' ? t('addNewEvidence') : t('addEvidence')}
                  </Link>
                  <button type="button" className="btn-outline flex-1 text-xs" onClick={() => setProblemTask(tk)}>
                    {t('reportProblem')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ReportProblemModal open={Boolean(problemTask)} task={problemTask} onClose={() => setProblemTask(null)} onReported={load} />
    </div>
  );
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(txt('Could not read file.')));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

async function resizeImageBeforeUpload(file) {
  // IMPORTANT: only call this AFTER type (JPG/PNG) and size (<=5 MiB) checks pass!
  const originalDataUrl = await readFileAsDataUrl(file);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1200;
        let w = img.naturalWidth || img.width || 1200;
        let h = img.naturalHeight || img.height || 900;
        if (w > maxDim || h > maxDim) {
          const ratio = maxDim / Math.max(w, h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(originalDataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        resolve(canvas.toDataURL(outMime, 0.85));
      } catch {
        resolve(originalDataUrl);
      }
    };
    img.onerror = () => resolve(originalDataUrl);
    img.src = originalDataUrl;
  });
}

export function EvidenceSubmissionPanel({ task, onSubmitted }) {
  const { t } = useLang();
  const { isOffline } = useAppData();
  const toastApi = useToast();
  const navigate = useNavigate();

  const rules = task?.evidenceRules || task?.workflowSnapshot?.evidenceRules || { minPhotos: 2, requireLocation: true, requireRemark: true, maxSizeMb: 5 };
  const maxSizeMb = rules.maxSizeMb || 5;
  const maxBytes = maxSizeMb * 1024 * 1024;
  const isCorrection = task?.stage === 'correction';
  const draftKey = `work:${task?.id || task?.code}:${isCorrection ? 'correction' : 'initial'}`;

  const [photos, setPhotos] = useState([]);
  const [remark, setRemark] = useState('');
  const [location, setLocation] = useState({
    lat: Number(task?.latitude) || 26.8467,
    lng: Number(task?.longitude) || 80.9462,
    accuracyM: 18,
    label: 'Device-reported',
  });
  const [locTime, setLocTime] = useState(() => new Date().toISOString());
  const [photoError, setPhotoError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [notice, setNotice] = useState('');

  const draftLoadedRef = useRef('');
  const idempotencyRef = useRef('');
  const formSectionRef = useRef(null);

  useEffect(() => {
    setLocation({ lat: Number(task?.latitude) || 26.8467, lng: Number(task?.longitude) || 80.9462, accuracyM: 18, label: 'Device-reported' });
  }, [task?.id, task?.latitude, task?.longitude]);

  useEffect(() => {
    const key = draftKey;
    if (draftLoadedRef.current === key) return;
    draftLoadedRef.current = key;
    let cancelled = false;
    idempotencyRef.current = `idem_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    evidenceService
      .getDraft(key)
      .then((rec) => {
        if (cancelled || !rec) return;
        if (Array.isArray(rec.photos) && rec.photos.length) setPhotos(rec.photos);
        if (rec.remark) setRemark(rec.remark);
        if (rec.location) setLocation(rec.location);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [draftKey]);

  const handleFilesSelected = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    setPhotoError('');
    const acceptedObjects = [];
    for (const file of files) {
      const mime = String(file.type || '').toLowerCase();
      const name = String(file.name || '').toLowerCase();
      const typeOk = (mime === 'image/jpeg' || mime === 'image/png') && /\.(jpe?g|png)$/.test(name);
      if (!typeOk) {
        setPhotoError(`"${file.name}" rejected: JPG or PNG only. No photo was uploaded.`);
        continue;
      }
      // Size check BEFORE any canvas resize!
      if (file.size > maxBytes) {
        setPhotoError(`"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB — photo must be ${maxSizeMb} MB (${maxSizeMb} MiB) or smaller.`);
        continue;
      }
      try {
        const dataUrl = await resizeImageBeforeUpload(file);
        acceptedObjects.push({
          id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          type: mime,
          size: Math.min(file.size, Math.round(dataUrl.length * 0.75)),
          dataUrl,
          localUrl: dataUrl,
          isSample: false,
        });
      } catch {
        setPhotoError(`Could not process "${file.name}". Please pick another JPG/PNG photo.`);
      }
    }

    if (acceptedObjects.length) {
      setProcessingFiles(true);
      setPhotos((prev) => [...prev, ...acceptedObjects].slice(0, 10));
      setProcessingFiles(false);
    }
  };

  const addDemoSamplePhoto = () => {
    setPhotoError('');
    const kind = task?.schemeCode === 'JJM' ? 'tap' : task?.schemeCode === 'SBMG' ? 'soakpit' : (photos.length === 0 && !isCorrection ? 'road-clean' : 'road-clean');
    const samples = evidenceService.buildSamplePhotos(1, kind) || [];
    if (samples.length) {
      const item = samples[0];
      setPhotos((prev) => [
        ...prev.slice(0, 9),
        {
          ...item,
          id: `${item.id || 'sample'}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          localUrl: item.dataUrl,
          isSample: true,
        },
      ]);
    }
  };

  const saveDraftNow = async (silent = false) => {
    if (!silent) setSavingDraft(true);
    try {
      await evidenceService.saveDraft(draftKey, {
        taskId: task?.id,
        taskCode: task?.code,
        phase: isCorrection ? 'correction' : 'initial',
        photos: photos.map((p) => ({ name: p.name, type: p.type, size: p.size, dataUrl: p.dataUrl || p.localUrl, isSample: p.isSample })),
        remark,
        location,
      });
      if (!silent) toastApi.toast(txt('Draft saved on this phone.'), 'success');
    } catch (err) {
      if (!silent) toastApi.toast(err?.message || 'Could not save draft.', 'error');
    } finally {
      if (!silent) setSavingDraft(false);
    }
  };

  const refreshLocation = () => {
    if (!navigator.geolocation) {
      setNotice(txt('Using task location (device-reported).'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (pos?.coords && typeof pos.coords.latitude === 'number') {
          setLocation({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: Math.round(pos.coords.accuracy || 18),
            label: 'Device-reported',
          });
          setLocTime(new Date().toISOString());
        }
      },
      () => {
        setLocation((loc) => ({ ...loc }));
        setLocTime(new Date().toISOString());
      },
      { timeout: 3500, maximumAge: 60000, enableHighAccuracy: false }
    );
  };

  const handleSubmit = async () => {
    setFieldErrors({});
    setNotice('');
    if (task?.stage === 'assigned') {
      try {
        await taskService.startWork(task.code);
      } catch (err) {
        toastApi.toast(err?.message || 'Start work first.', 'error');
        return;
      }
    }

    const cleanPhotos = photos.map((p) => ({ ...p, dataUrl: p.dataUrl || p.localUrl, url: p.dataUrl || p.localUrl }));
    const check = checkEvidenceSubmission(
      { photos: cleanPhotos, remark, location },
      { ...rules, requireLocation: rules.requireLocation !== false, requireRemark: rules.requireRemark !== false }
    );
    if (!check.valid) {
      setFieldErrors(check.errors || {});
      return;
    }

    setSubmitting(true);
    try {
      const res = await evidenceService.submitEvidence({
        taskId: task.code,
        taskCode: task.code,
        photos: cleanPhotos,
        remark: remark.trim(),
        location,
        phase: isCorrection ? 'correction' : 'initial',
        draftKey,
        idempotencyKey: idempotencyRef.current || undefined,
      });

      setPhotos([]);
      setRemark('');
      idempotencyRef.current = `idem_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

      if (res?.queued || isOffline) {
        toastApi.toast(res?.message || 'Saved to queue. Will upload when you are online.', 'success');
        if (onSubmitted) onSubmitted(res);
        navigate('/worker/sync');
      } else {
        toastApi.toast(isCorrection ? 'Correction submitted for verification.' : 'Evidence submitted for review.', 'success');
        if (onSubmitted) onSubmitted(res);
        else navigate(`/worker/tasks/${encodeURIComponent(task.code)}`);
        navigate(`/worker/tasks/${encodeURIComponent(task.code)}`);
      }
    } catch (err) {
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
      toastApi.toast(err?.message || 'Could not submit evidence.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const latVal = Number(location?.lat ?? 26.8467).toFixed(4);
  const lngVal = Number(location?.lng ?? 80.9462).toFixed(4);
  const accVal = Number(location?.accuracyM ?? location?.accuracy ?? 18);

  return (
    <div ref={formSectionRef} className="space-y-3.5" data-testid="evidence-panel">
      {isOffline && (
        <div className="rounded-xl bg-[#FEF3DC] px-4 py-3 text-sm font-semibold text-[#9A5B00]" data-testid="offline-save-banner">
          {txt('No internet. Your work is saved on this phone.')}
        </div>
      )}

      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#16212B]">{t('addEvidence')}</h3>
          <span className={`text-xs font-semibold ${photos.length >= (rules.minPhotos || 0) ? 'text-[#1F7A4D]' : 'text-muted'}`}>
            {photos.length} of {rules.minPhotos || 0} photos added
          </span>
        </div>
        <p className="text-xs text-muted">{t('jpgPngOnly')}</p>

        <div className="grid grid-cols-2 gap-2.5">
          <label htmlFor="evidence-camera-input" className="btn-secondary cursor-pointer border border-[#C7D0D8] bg-white text-[#16212B]">
            <Camera size={17} /> {txt('Take photo')}
          </label>
          <input
            id="evidence-camera-input"
            type="file"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            capture="environment"
            className="sr-only"
            aria-label={txt('Take photo with camera')}
            onChange={handleFilesSelected}
          />
          <label htmlFor="evidence-gallery-input" className="btn-secondary cursor-pointer border border-[#C7D0D8] bg-white text-[#16212B]">
            <ImagePlus size={17} /> {txt('Choose photo')}
          </label>
          <input
            id="evidence-gallery-input"
            type="file"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            multiple
            className="sr-only"
            aria-label={txt('Choose photos from gallery')}
            onChange={handleFilesSelected}
          />
        </div>

        <button type="button" className="btn-outline w-full text-xs" onClick={addDemoSamplePhoto}>
          <Plus size={15} /> {t('addDemoPhoto')}
        </button>

        {processingFiles && <p className="text-xs text-muted">{txt('Processing photo…')}</p>}
        {photoError && (
          <p role="alert" className="rounded-lg bg-[#FBE7E6] px-3 py-2 text-xs font-semibold text-[#B3261E]">
            {photoError}
          </p>
        )}
        {fieldErrors.photos && <p className="field-error">{fieldErrors.photos}</p>}
        {fieldErrors.photosCount && <p className="field-error">{fieldErrors.photosCount}</p>}

        {photos.length > 0 && (
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            {photos.map((p, idx) => (
              <EvidenceCard
                key={p.id || idx}
                evidence={p}
                compact
                caption={p.isSample ? undefined : p.name}
                onRemove={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
              />
            ))}
          </div>
        )}
      </div>

      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[#16212B]">{t('location')}</span>
          <StatusChip label={t('deviceReported')} tone="warning" />
        </div>
        <p className="mt-2 text-xs font-medium text-[#16212B]">
          {latVal}, {lngVal} · ±{accVal} m · {formatTime(locTime)}
        </p>
        <button type="button" className="btn mt-2 min-h-[40px] bg-transparent px-0 text-xs text-[#0F5E59] hover:bg-transparent hover:underline" onClick={refreshLocation}>
          <MapPin size={14} /> {txt('Update device location')}
        </button>
        {fieldErrors.location && <p className="field-error">{fieldErrors.location}</p>}
      </div>

      <div className="card p-4">
        <label htmlFor={`remark-${task?.id || 'work'}`} className="label">{t('remark')}</label>
        <textarea
          id={`remark-${task?.id || 'work'}`}
          className={`input ${fieldErrors.remark ? 'input-error' : ''}`}
          rows={3}
          value={remark}
          onChange={(e) => setRemark(e.target.value)}
          placeholder={txt('Describe the work done...')}
        />
        {fieldErrors.remark && <p className="field-error">{fieldErrors.remark}</p>}

        <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium">
          <span className={photos.length >= (rules.minPhotos || 0) ? 'text-[#1F7A4D]' : 'text-muted'}>
            ✓ {rules.minPhotos} photos
          </span>
          <span className={location?.lat !== undefined ? 'text-[#1F7A4D]' : 'text-muted'}>{txt('✓ Location')}</span>
          <span className={String(remark).trim() ? 'text-[#1F7A4D]' : 'text-muted'}>{txt('✓ Remark')}</span>
        </div>
      </div>

      {notice && <p className="text-xs text-muted">{notice}</p>}

      <div className="space-y-2 pt-1">
        {isOffline ? (
          <button type="button" className="btn-primary w-full text-base" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Saving…' : t('saveToQueue')}
          </button>
        ) : (
          <button type="button" className="btn-primary w-full text-base" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Submitting…' : t('submitEvidence')}
          </button>
        )}
        <button type="button" className="btn-outline w-full text-xs" onClick={() => saveDraftNow(false)} disabled={savingDraft}>
          {savingDraft ? 'Saving…' : 'Save draft on this phone'}
        </button>
      </div>
    </div>
  );
}

export function WorkerTaskDetailPage({ evidenceOnly = false }) {
  const params = useParams();
  const ref = decodeURIComponent(params.taskId || params.code || params.ref || '');
  const { t } = useLang();
  const { dataTick } = useAppData();
  const toastApi = useToast();

  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(0);
  const [problemOpen, setProblemOpen] = useState(false);
  const [grievanceOpen, setGrievanceOpen] = useState(false);
  const progressTimer = useRef(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const b = await taskService.getTask(ref);
      setBundle(b);
      if (typeof b?.task?.progress === 'number') {
        setProgress((prev) => (prev !== b.task.progress && prev === 0 ? b.task.progress : prev));
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [ref]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, dataTick]);

  useEffect(() => () => {
    if (progressTimer.current) clearTimeout(progressTimer.current);
  }, []);

  const handleProgress = (val) => {
    setProgress(val);
    if (!bundle?.task) return;
    if (progressTimer.current) clearTimeout(progressTimer.current);
    const taskCode = bundle.task.code;
    const stageKey = bundle.task.stage;
    progressTimer.current = setTimeout(() => {
      evidenceService.saveDraft(`progress:${taskCode}:${stageKey}`, { progress: val, taskCode }).catch(() => {});
    }, 350);
  };

  if (loading) return <Skeleton lines={3} />;
  if (error) {
    return <ErrorState message={error?.message || 'Could not open this task.'} onRetry={load} />;
  }

  const task = bundle?.task || {};
  const canSubmit = task.stage === 'in_progress' || task.stage === 'correction';
  const rules = task.evidenceRules || { minPhotos: 2, requireLocation: true, requireRemark: true };
  const rejectedPhotos = (bundle?.evidence || []).filter((e) => e.status === 'rejected');
  const activeCA = (bundle?.correctiveActions || []).filter((c) => c.status !== 'verified').slice(-1)[0] || null;

  const startWork = async () => {
    try {
      await taskService.startWork(task.code);
      toastApi.toast(`Started work on ${task.code}`, 'success');
      load();
    } catch (err) {
      toastApi.toast(err?.message || 'Could not start work.', 'error');
    }
  };

  if (evidenceOnly) {
    return (
      <div className="space-y-4">
        <div className="card p-4">
          <p className="text-xs font-semibold text-muted">{task.code}</p>
          <h1 className="mt-0.5 text-lg font-bold text-[#16212B]">{task.title}</h1>
          <p className="mt-1 text-xs text-muted">{task.village} · {task.stage === 'correction' ? 'Correction evidence' : task.stageLabel}</p>
        </div>
        {task.stage === 'correction' && task.lastRejection && (
          <div className="rounded-xl bg-[#FBE7E6] px-3.5 py-3 text-xs font-semibold text-[#B3261E]">
            Rejected by {task.lastRejection.byName || 'Supervisor'}: {task.lastRejection.reason}
          </div>
        )}
        {canSubmit || task.stage === 'assigned' ? (
          <EvidenceSubmissionPanel key={task.id} task={task} onSubmitted={() => {}} />
        ) : (
          <div className="card p-5 text-center">
            <p className="text-sm font-semibold text-[#16212B]">
              {task.stage === 'submitted' || task.stage === 'review'
                ? 'Evidence is submitted and waiting for review.'
                : task.stage === 'closed'
                  ? 'This task is closed.'
                  : `Evidence cannot be submitted at ${task.stageLabel} stage right now.`}
            </p>
            {task.stage === 'verification' && task.verificationPassed && (
              <p className="mt-1 text-xs text-[#1F7A4D]">{txt('Your correction has been verified by the supervisor.')}</p>
            )}
            <Link to={`/worker/tasks/${encodeURIComponent(task.code)}`} className="btn-outline mt-4 w-full">{txt('View task')}</Link>
          </div>
        )}
        {(bundle?.evidence || []).length > 0 && (
          <div className="card p-4">
            <h2 className="mb-3 text-sm font-bold text-[#16212B]">{txt('Previously submitted photos')}</h2>
            <EvidenceGallery items={bundle.evidence} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {task.stage === 'correction' ? (
        <div className="rounded-xl bg-[#FBE7E6] p-3.5 text-sm font-semibold text-[#B3261E]" data-testid="rejection-banner">
          Rejected by {task.lastRejection?.byName || task.supervisorName || 'Ravi Kumar'}:{' '}
          {task.lastRejection?.reason || 'Please correct the work and send new photos.'}
        </div>
      ) : null}

      <div className="card p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted">{task.code}</p>
          <StatusChip {...workerChipProps(task)} />
        </div>
        <h1 className="mt-1 text-xl font-bold text-[#16212B]">{task.title}</h1>
        <p className="mt-1 text-xs text-muted">{task.village} · Due {formatDateNoYear(task.dueDate)} · {task.priority}</p>
      </div>

      <div className="card p-4">
        <StageStepper stage={task.stage} verificationPassed={task.verificationPassed} />
      </div>

      {task.stage === 'correction' && (
        <>
          {rejectedPhotos.length > 0 && (
            <EvidenceGallery items={rejectedPhotos.slice(0, 2)} compact captionFor={(ev) => ev.remark || 'Rejected photo'} />
          )}
          <div className="card flex items-center justify-between px-4 py-3">
            <span className="text-sm font-bold text-[#16212B]">{txt('Time left')}</span>
            <SlaChip task={task} />
          </div>
          <div className="card p-4">
            <h3 className="text-sm font-bold text-[#16212B]">{txt('Do this')}</h3>
            <p className="mt-1 text-sm text-[#16212B]">
              {activeCA?.instruction || task.lastRejection?.reason || 'Finish the last 20 m and send 2 new photos.'}
            </p>
          </div>
          <div className="grid gap-2.5">
            <a href="#evidence-form" onClick={(e) => { e.preventDefault(); document.getElementById('evidence-panel-anchor')?.scrollIntoView({ block: 'start' }); }} className="btn-primary w-full">
              {t('addNewEvidence')}
            </a>
            <button type="button" className="btn-outline w-full" onClick={() => setGrievanceOpen(true)}>
              {t('cannotDoThis')}
            </button>
          </div>
        </>
      )}

      {task.stage !== 'correction' && (
        <>
          <div className="card p-4">
            <h2 className="text-sm font-bold text-[#16212B]">{txt('What to submit')}</h2>
            <div className="mt-2 space-y-1.5 text-sm text-[#1F7A4D]">
              <p className="font-medium">✓ {rules.minPhotos ?? 2} photos</p>
              {rules.requireLocation !== false && <p className="font-medium">{txt('✓ Location')}</p>}
              {rules.requireRemark !== false && <p className="font-medium">{txt('✓ Remark')}</p>}
            </div>
            <p className="mt-3 text-xs text-muted">{task.description}</p>
          </div>

          <div className="card p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#16212B]">{t('progress')}</span>
              <span className="text-sm font-bold text-[#0F5E59]">{progress}%</span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#EEF1F3]">
              <div className="h-full rounded-full bg-[#0F5E59]" style={{ width: `${progress}%` }} />
            </div>
          </div>

          {task.stage === 'assigned' && (
            <button type="button" className="btn-primary w-full" onClick={startWork}>{t('startWork')}</button>
          )}
          {task.stage === 'in_progress' && (
            <Link to={`/worker/tasks/${encodeURIComponent(task.code)}/evidence`} className="btn-primary w-full">
              <Camera size={17} /> {t('addEvidence')}
            </Link>
          )}

          {(task.stage === 'submitted' || task.stage === 'review') && (
            <div className="rounded-xl bg-[#E8F1FB] px-4 py-3 text-xs font-semibold text-[#1F5FA8]">
              Submitted {task.submittedAt ? `on ${formatDateNoYear(task.submittedAt)}` : ''} — waiting for supervisor review.
            </div>
          )}
          {task.stage === 'verification' && task.verificationPassed && (
            <div className="rounded-xl bg-[#E8F5EE] px-4 py-3 text-xs font-semibold text-[#1F7A4D]">
              {txt('✓ Evidence verified — awaiting officer closure.')}
            </div>
          )}
          {task.stage === 'closed' && (
            <div className="rounded-xl bg-[#E8F5EE] p-4">
              <p className="text-sm font-semibold text-[#1F7A4D]">{txt('✓ Task closed — read-only.')}</p>
              <Link to={`/tasks/${encodeURIComponent(task.code)}/closure`} className="btn-outline mt-2 w-full">{t('viewClosureRecord')}</Link>
            </div>
          )}
        </>
      )}

      <div id="evidence-panel-anchor" />
      {canSubmit && <EvidenceSubmissionPanel task={task} onSubmitted={() => load()} />}

      {(bundle?.evidence || []).length > 0 && (
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-[#16212B]">{txt('Submitted evidence')}</h2>
          <EvidenceGallery items={bundle.evidence} />
        </div>
      )}

      <button type="button" className="btn-outline w-full" onClick={() => setProblemOpen(true)}>
        {t('reportProblem')}
      </button>

      <ReportProblemModal open={problemOpen} onClose={() => setProblemOpen(false)} task={task} onReported={() => load()} />
      <GrievanceModal open={grievanceOpen} onClose={() => setGrievanceOpen(false)} task={task} onSubmitted={() => load()} />
    </div>
  );
}

export function SyncQueuePage() {
  const { t } = useLang();
  const { dataTick, isOffline, refresh } = useAppData();
  const toastApi = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [retryingId, setRetryingId] = useState('');

  const fetchQueue = useCallback(async (initial = false) => {
    try {
      if (initial) setLoading(true);
      const list = await evidenceService.getQueue();
      setItems(Array.isArray(list) ? list : []);
      setError('');
    } catch (err) {
      setError(err?.message || 'Could not read sync queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchQueue(true);
  }, [fetchQueue, dataTick, isOffline]);

  useEffect(() => {
    const id = setInterval(() => fetchQueue(false), 450);
    return () => clearInterval(id);
  }, [fetchQueue]);

  const syncable = items.filter((i) => i.status === 'queued' || i.status === 'failed').length;

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await evidenceService.syncNow();
      if (res?.offline) toastApi.toast(txt('You are offline. Queued items stay on this phone.'), 'warning');
      else if (res?.failed) toastApi.toast(txt('An upload failed. Tap Retry on the failed item.'), 'warning');
      else toastApi.toast(res?.synced ? `${res.synced} item(s) synced.` : 'Sync queue checked.', 'success');
      await fetchQueue(false);
      refresh();
    } catch (err) {
      toastApi.toast(err?.message || 'Sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleRetry = async (item) => {
    setRetryingId(item.id);
    try {
      const updated = await evidenceService.retryQueueItem(item.id);
      if (updated?.status === 'synced') toastApi.toast(`${updated.taskCode || 'Item'} synced.`, 'success');
      else if (updated?.status === 'failed') toastApi.toast(`${updated.error || 'Network lost'} — tap Retry again when online.`, 'warning');
      await fetchQueue(false);
      refresh();
    } catch (err) {
      toastApi.toast(err?.message || 'Retry failed.', 'error');
      fetchQueue(false);
    } finally {
      setRetryingId('');
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between px-1">
        <h1 className="text-lg font-bold text-[#16212B]">{t('syncQueue')}</h1>
        <span className="text-xs font-medium text-muted">{items.length} item(s)</span>
      </div>

      {isOffline && (
        <div className="rounded-xl bg-[#FEF3DC] px-4 py-3 text-xs font-semibold text-[#9A5B00]">
          {txt('Offline · Items will sync automatically when you go online.')}
        </div>
      )}

      {error && <ErrorState message={error} onRetry={() => fetchQueue(true)} />}
      {loading ? (
        <Skeleton lines={2} />
      ) : items.length === 0 ? (
        <EmptyState title={txt('Sync queue is empty')} description="Photos and evidence you save offline appear here." />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="card p-4" data-testid={`queue-item-${item.status}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#16212B]">{item.taskCode} · {item.photoCount ?? 0} photos</span>
                {item.status === 'queued' && <StatusChip label="Queued" tone="warning" />}
                {item.status === 'uploading' && <StatusChip label={`Uploading ${item.progress ?? 0}%`} tone="info" />}
                {item.status === 'failed' && <StatusChip label="Failed" tone="danger" />}
                {item.status === 'synced' && <StatusChip label="Synced" tone="success" />}
              </div>

              {item.status === 'uploading' && (
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F3]">
                  <div className="h-full rounded-full bg-[#1F5FA8] transition-all" style={{ width: `${item.progress || 0}%` }} />
                </div>
              )}

              <p className="mt-2 text-sm font-bold text-[#16212B]">{item.taskTitle || item.label || 'Evidence upload'}</p>
              <p className="mt-0.5 text-xs text-muted">Saved {formatTime(item.createdAt)}</p>

              {item.status === 'failed' && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FBE7E6] px-3 py-2">
                  <span className="text-xs font-semibold text-[#B3261E]">{item.error || 'Network lost'}</span>
                  <button type="button" className="btn-danger-outline min-h-[40px] px-3 py-1 text-xs" onClick={() => handleRetry(item)} disabled={retryingId === item.id || syncing}>
                    {retryingId === item.id ? 'Retrying…' : t('retry')}
                  </button>
                </div>
              )}

              {item.status === 'queued' && (
                <p className="mt-2 text-xs font-medium text-[#9A5B00]">{txt('Waiting to upload')}</p>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="pt-2 text-center text-xs text-muted">{txt('Do not clear browser data while items are waiting.')}</p>
      <button
        type="button"
        className="btn-primary w-full text-base"
        disabled={isOffline || syncing || syncable === 0}
        onClick={handleSyncNow}
      >
        <RefreshCw size={17} className={syncing ? 'animate-spin' : ''} />
        {syncing ? 'Syncing…' : t('syncNow')}
      </button>
    </div>
  );
}

export function WorkerAlertsPage() {
  const { t } = useLang();
  const { dataTick, refreshUnread } = useAppData();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    notificationService.listNotifications({}).then((list) => {
      if (!cancelled) {
        setItems(Array.isArray(list) ? list : []);
        setLoading(false);
      }
    }).catch(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [dataTick]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h1 className="text-base font-bold text-[#16212B]">{t('notifications')}</h1>
        <button
          type="button"
          className="min-h-[40px] text-xs font-semibold text-[#0F5E59] hover:underline"
          onClick={async () => {
            await notificationService.markAllRead();
            setItems((prev) => prev.map((n) => ({ ...n, read: true, isRead: true })));
            refreshUnread();
          }}
        >
          {t('markAllRead')}
        </button>
      </div>
      {loading ? (
        <Skeleton lines={3} />
      ) : items.length === 0 ? (
        <EmptyState title={txt('No alerts yet')} />
      ) : (
        items.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={async () => {
              if (!n.read && !n.isRead) await notificationService.markRead(n.id).catch(() => {});
              refreshUnread();
              navigate(notificationTargetPath(n, 'Worker'));
            }}
            className="card block w-full p-4 text-left"
          >
            <p className={`text-sm ${!n.read && !n.isRead ? 'font-bold' : 'font-medium'} text-[#16212B]`}>{n.title}</p>
            {n.message && <p className="mt-0.5 text-xs text-muted">{n.message}</p>}
            <p className="mt-1 text-[11px] text-muted">{n.timeText || relativeTime(n.createdAt)}</p>
          </button>
        ))
      )}
    </div>
  );
}


import {
  appendAuditInternal,
  consumeFailNextUpload,
  emitDataChange,
  emitNetworkChange,
  getDb,
  getDemoFlags,
  isOfflineSync,
  mockDelay,
  nowIso,
  nowMs,
  persistFlags,
  setDemoOfflineState,
  setFailNextUploadFlag,
  sleep,
  uid,
  withMutex,
} from './db';
import { requireActor } from './session';
import { computePerceptualHash, findClosestDuplicate } from '../shared/perceptualHash';
import {
  assertRole,
  assertTaskScope,
  canAccessMockTask,
  enrichTask,
  getAllMaps,
  openCountForWorker,
  pushHistory,
  publicUser,
  sendNotifications,
} from './engine';
import { ApiError, conflictError, forbiddenError, notFoundError, validationError } from '../errors';
import {
  ALLOWED_EXT,
  ALLOWED_MIME,
  checkEvidenceSubmission,
  normalizeEvidenceRules,
} from '../shared/evidenceRules';
import { evidenceSummaryText } from '../shared/evidenceRules';
import { makeSamplePhotoObjects } from './placeholders';
import { normalizeStageKey } from '../shared/format';

const QUEUE_STATUS_LABELS = {
  queued: 'Queued',
  uploading: 'Uploading',
  failed: 'Failed',
  synced: 'Synced',
};

let listenersAttached = false;
let lastEffectiveOffline = false;
let syncPromise = null;
let offlineUserIntent = false;

export function getEffectiveOffline() {
  return isOfflineSync() || offlineUserIntent;
}

export function isSimulatedOffline() {
  return getDemoFlags().demoOffline;
}

function normalizeLocationObject(raw, fallbackTask) {
  let lat;
  let lng;
  let accuracy = raw?.accuracy || 18;

  if (raw && typeof raw === 'object') {
    if (typeof raw.lat === 'number') lat = raw.lat;
    else if (typeof raw.latitude === 'number') lat = raw.latitude;
    if (typeof raw.lng === 'number') lng = raw.lng;
    else if (typeof raw.longitude === 'number') lng = raw.longitude;
    if (typeof raw.accuracy === 'number') accuracy = raw.accuracy;
  }
  if (typeof lat !== 'number' && fallbackTask) {
    lat = typeof fallbackTask.latitude === 'number' ? fallbackTask.latitude : undefined;
    lng = typeof fallbackTask.longitude === 'number' ? fallbackTask.longitude : undefined;
  }
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;

  return {
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
    latitude: Math.round(lat * 100000) / 100000,
    longitude: Math.round(lng * 100000) / 100000,
    accuracyM: accuracy,
    label: 'Device-reported',
  };
}

export function validateEvidenceInput({ photos = [], remark = '', location }, rulesInput) {
  const rules = normalizeEvidenceRules(rulesInput);
  const list = Array.isArray(photos) ? photos : [];
  const fieldErrors = {};

  for (let i = 0; i < list.length; i += 1) {
    const p = list[i] || {};
    const name = String(p.name || `photo-${i + 1}.jpg`).toLowerCase();
    const mime = String(p.type || p.mimeType || '').toLowerCase();
    const mimeOk = !mime || ALLOWED_MIME.includes(mime);
    const extOk = ALLOWED_EXT.some((ext) => name.endsWith(ext)) || Boolean(p.isSample);
    if (!mimeOk || !extOk) {
      fieldErrors.photos = `Photo ${i + 1} is not a JPG or PNG image`;
      break;
    }
    if (!p.dataUrl && !p.url) {
      fieldErrors.photos = `Photo ${i + 1} has no image data`;
      break;
    }
    const bytes = Number(p.size || 0);
    if (bytes > rules.maxSizeMb * 1024 * 1024) {
      fieldErrors.photos = `Photo ${i + 1} is larger than ${rules.maxSizeMb} MB`;
      break;
    }
  }

  const baseCheck = checkEvidenceSubmission(
    {
      photos: list,
      remark: String(remark ?? '').trim(),
      location: rules.requireLocation ? (location?.lat !== undefined ? location : undefined) : location || { lat: 0, lng: 0 },
    },
    rules
  );

  const mergedErrors = { ...baseCheck.errors, ...fieldErrors };
  const messages = Object.values(mergedErrors);
  return {
    valid: Object.keys(mergedErrors).length === 0,
    fieldErrors: mergedErrors,
    errors: messages,
    messages,
    rules,
    summary: evidenceSummaryText(rules),
    checks: {
      minPhotos: list.length >= rules.minPhotos,
      location: !rules.requireLocation || Boolean(location && typeof location.lat === 'number'),
      remark: !rules.requireRemark || Boolean(String(remark || '').trim()),
      typeAndSize: !mergedErrors.photos,
    },
  };
}

function taskRules(task) {
  const snap = task?.workflowSnapshot || {};
  return normalizeEvidenceRules(snap.evidenceRules || snap.requiredEvidence || task?.evidenceRules || {});
}

async function assertWorkerCanSubmit(db, taskRef, phaseHint, actor) {
  const refStr = String(taskRef ?? '');
  let task = await db.get('tasks', refStr);
  if (!task) {
    const lower = refStr.toLowerCase();
    const all = await db.getAll('tasks');
    task = all.find((t) => t.code?.toLowerCase() === lower) || null;
  }
  if (!task) throw notFoundError(`Task ${refStr} was not found.`);
  await assertTaskScope(task, actor);

  const phase =
    phaseHint === 'correction' || (!phaseHint && task.stage === 'correction') ? 'correction' : 'initial';

  if (task.workerId !== actor.id) {
    let allowedByAssignment = false;
    if (phase === 'correction') {
      const allCas = (await db.getAll('correctiveActions')).filter((c) => c.taskId === task.id && c.status !== 'verified');
      if (allCas.some((c) => c.assigneeId === actor.id)) allowedByAssignment = true;
    }
    if (!allowedByAssignment) {
      throw forbiddenError('Only the worker assigned to this task can submit its evidence.');
    }
  }

  if (phase === 'correction') {
    if (task.stage !== 'correction') {
      throw conflictError(
        `This task is at ${task.stage.replace('_', ' ')} stage, not Correction. Correction evidence can only be submitted for tasks in Correction.`,
        'INVALID_TRANSITION'
      );
    }
  } else if (task.stage !== 'in_progress') {
    if (task.stage === 'assigned') {
      throw conflictError('Tap Start work before submitting evidence.', 'START_WORK_REQUIRED');
    }
    if (task.stage === 'submitted' || task.stage === 'review') {
      throw conflictError('Evidence is already submitted and waiting for review.', 'ALREADY_SUBMITTED');
    }
    if (task.stage === 'verification') {
      throw conflictError('This task is already in Verification.', 'ALREADY_IN_VERIFICATION');
    }
    if (task.stage === 'closed') {
      throw conflictError('This task is closed and cannot accept new evidence.', 'TASK_CLOSED');
    }
    throw conflictError(`Evidence cannot be submitted at ${task.stage} stage.`, 'INVALID_TRANSITION');
  }

  return { task, phase };
}

async function persistPhotosToDb(db, photos) {
  const ids = [];
  const hydrated = [];
  for (let i = 0; i < photos.length; i += 1) {
    const p = photos[i];
    const pid = p.photoId || p.storedPhotoId || uid('ph');
    const dataUrl = p.dataUrl || p.url || '';
    const name = p.name || `photo-${i + 1}.${p.type === 'image/png' ? 'png' : 'jpg'}`;
    const type = p.type || p.mimeType || (name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
    const size = Number(p.size || Math.round(dataUrl.length * 0.75));
    const perceptualHash = dataUrl ? await computePerceptualHash(dataUrl) : '';
    const photoRow = {
      id: pid,
      name,
      type,
      size,
      dataUrl,
      isSample: Boolean(p.isSample),
      perceptualHash,
    };
    await db.put('photos', photoRow);
    ids.push(pid);
    hydrated.push({ ...photoRow, url: dataUrl, photoId: pid });
  }
  return { ids, hydrated };
}

export async function applySubmissionInternal({
  db,
  task,
  actor,
  phase,
  photos,
  remark,
  location,
  idempotencyKey,
}) {
  await assertTaskScope(task, actor);
  // Idempotency check: already applied?
  const metaKey = `processedSubmissions`;
  const metaRec = (await db.get('meta', metaKey)) || { key: metaKey, map: {} };
  const map = metaRec.map || {};

  if (idempotencyKey && map[idempotencyKey]) {
    const saved = map[idempotencyKey];
    const evidence = await loadHydratedEvidenceByIds(db, saved.evidenceIds || []);
    const freshTask = await db.get('tasks', task.id);
    return {
      queued: false,
      duplicatePrevented: true,
      task: freshTask,
      evidence,
      result: saved,
    };
  }

  const { ids: photoIds } = await persistPhotosToDb(db, photos);
  const at = nowIso();
  const submissionId = idempotencyKey ? `batch_${hashToken(idempotencyKey)}` : `batch_${uid('b')}`;
  const evidenceIds = [];
  // Duplicate-photo detection: hashes of earlier evidence on this task
  // plus photos already processed in this batch.
  const priorEvidenceHashes = (await db.getAll('evidence'))
    .filter((e) => e.taskId === task.id && e.perceptualHash)
    .map((e) => ({ id: e.id, hash: e.perceptualHash }));
  const batchSeenHashes = [];

  for (let i = 0; i < photoIds.length; i += 1) {
    const eid = uid('ev');
    evidenceIds.push(eid);
    const prevRow = await db.get('photos', photoIds[i]);
    const photoHash = prevRow?.perceptualHash || '';
    let possibleDuplicateOf = null;
    let duplicateDistance = null;
    if (photoHash) {
      const match = findClosestDuplicate(photoHash, [...priorEvidenceHashes, ...batchSeenHashes]);
      if (match) {
        possibleDuplicateOf = match.id;
        duplicateDistance = match.distance;
      }
      batchSeenHashes.push({ id: photoIds[i], hash: photoHash });
    }
    const ev = {
      id: eid,
      taskId: task.id,
      taskCode: task.code,
      photoId: photoIds[i],
      batchId: submissionId,
      submissionBatchId: submissionId,
      idempotencyKey: idempotencyKey || '',
      name: prevRow?.name || `photo-${i + 1}.jpg`,
      type: prevRow?.type || 'image/jpeg',
      size: prevRow?.size || 0,
      dataUrl: prevRow?.dataUrl || '', // cached directly so hydration also works even if photo row pruned
      isSample: Boolean(prevRow?.isSample),
      remark: String(remark || '').trim(),
      location: location ? { ...location, label: 'Device-reported' } : null,
      locationLabel: location ? 'Device-reported' : null,
      capturedAt: at,
      submittedAt: at,
      createdAt: at,
      submittedById: actor.id,
      submittedByName: actor.name,
      status: 'submitted',
      round: phase === 'correction' ? 'correction' : 'initial',
      isCorrection: phase === 'correction',
      perceptualHash: photoHash,
      possibleDuplicateOf,
      duplicateDistance,
    };
    await db.put('evidence', ev);
  }

  const fromStage = task.stage;
  let issue = null;
  let ca = null;

  if (phase === 'correction') {
    const cas = (await db.getAll('correctiveActions'))
      .filter((x) => x.taskId === task.id)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    ca =
      cas.find((x) => x.id === task.activeCorrectiveActionId && x.status !== 'verified') ||
      cas.find((x) => x.status !== 'verified') ||
      null;

    const issues = (await db.getAll('issues')).filter((x) => x.type !== 'grievance' && x.taskId === task.id);
    issue = issues.find((x) => x.status !== 'resolved') || (ca ? issues.find((x) => x.id === ca.issueId) : null) || null;

    if (ca) {
      ca.status = 'submitted';
      ca.afterEvidenceIds = [...evidenceIds];
      ca.submittedBy = actor.id;
      ca.submittedByName = actor.name;
      ca.submittedAt = at;
      ca.updatedAt = at;
      ca.beforeEvidenceIds = Array.isArray(ca.beforeEvidenceIds) ? ca.beforeEvidenceIds : [];
      await db.put('correctiveActions', ca);
    }

    if (issue) {
      issue.status = 'verification';
      issue.updatedAt = at;
      pushHistory(issue, {
        title: 'Correction evidence submitted',
        actorName: actor.name,
        detail: `${photos.length} new photo(s)`,
        context: `${photos.length} new photos`,
        at,
      });
      await db.put('issues', issue);
    }

    const wf = task.workflowSnapshot || {};
    const vStage = (wf.stages || []).find((s) => s.key === 'verification');
    const verifySla = Number(vStage?.slaHours || 48);

    task.previousStage = fromStage;
    task.stage = 'verification';
    task.status = 'verification';
    task.stageLabel = 'Verification';
    task.stageEnteredAt = at;
    task.updatedAt = at;
    task.submittedAt = at;
    task.verificationPassed = false;
    task.evidenceApproved = false;
    task.progress = Math.max(Number(task.progress || 0), 90);
    task.lastSubmittedById = actor.id;
    task.lastSubmittedByName = actor.name;
    task.lastCorrectionSubmittedById = actor.id;
    task.lastCorrectionSubmittedByName = actor.name;
    task.stageDueAt = new Date(nowMs() + verifySla * 3600000).toISOString();
    task.activeCorrectiveActionId = ca?.id || task.activeCorrectiveActionId || null;
    await db.put('tasks', task);

    await appendAuditInternal({
      action: 'task.correction_submitted',
      label: 'Submitted correction evidence',
      entityType: 'Task',
      entityId: task.id,
      actorId: actor.id,
      actorName: actor.name,
      timestamp: at,
      payload: {
        taskId: task.id,
        taskCode: task.code,
        from: fromStage,
        to: 'verification',
        issueId: issue?.id || '',
        issueReference: issue?.reference || '',
        correctiveActionId: ca?.id || '',
        caCode: ca?.code || '',
        photoCount: photos.length,
        remark: String(remark || '').trim(),
        idempotencyKey: idempotencyKey || '',
      },
    });

    const recipients = [task.supervisorId, task.createdById].filter(Boolean);
    await sendNotifications(db, {
      recipientIds: recipients,
      targetRole: task.supervisorId ? null : 'Supervisor',
      title: `${task.code} correction submitted`,
      message: `${actor.name} submitted ${photos.length} new photo(s)${ca ? ` for ${ca.code}` : ''}`,
      type: 'info',
      entityType: 'Task',
      entityId: task.id,
      taskId: task.id,
      taskCode: task.code || '',
      issueReference: issue?.reference || '',
      kind: 'correction_submitted',
      timestamp: at,
    });
  } else {
    const wf = task.workflowSnapshot || {};
    const reviewStage = (wf.stages || []).find((s) => s.key === 'review');
    const reviewSla = Number(reviewStage?.slaHours || 48);

    task.previousStage = fromStage;
    task.stage = 'submitted';
    task.status = 'submitted';
    task.stageLabel = 'Submitted';
    task.stageEnteredAt = at;
    task.submittedAt = at;
    task.updatedAt = at;
    task.progress = 100;
    task.lastSubmittedById = actor.id;
    task.lastSubmittedByName = actor.name;
    task.stageDueAt = new Date(nowMs() + reviewSla * 3600000).toISOString();
    await db.put('tasks', task);

    await appendAuditInternal({
      action: 'task.submitted',
      label: 'Submitted evidence',
      entityType: 'Task',
      entityId: task.id,
      actorId: actor.id,
      actorName: actor.name,
      timestamp: at,
      payload: {
        taskId: task.id,
        taskCode: task.code,
        from: fromStage,
        to: 'submitted',
        photoCount: photos.length,
        remark: String(remark || '').trim(),
        idempotencyKey: idempotencyKey || '',
      },
    });

    await sendNotifications(db, {
      recipientIds: [task.supervisorId].filter(Boolean),
      targetRole: task.supervisorId ? null : 'Supervisor',
      title: `${task.code} submitted for review`,
      message: `${actor.name} submitted evidence for ${task.title}`,
      type: 'info',
      entityType: 'Task',
      entityId: task.id,
      taskId: task.id,
      taskCode: task.code || '',
      issueReference: '',
      kind: 'review',
      timestamp: at,
    });
  }

  const resultPayload = {
    taskId: task.id,
    stage: task.stage,
    evidenceIds,
    submittedAt: at,
  };
  if (idempotencyKey) {
    map[idempotencyKey] = resultPayload;
    await db.put('meta', { key: metaKey, map });
  }

  const hydrated = await loadHydratedEvidenceByIds(db, evidenceIds);
  return {
    queued: false,
    task,
    evidence: hydrated,
    issue,
    correctiveAction: ca,
  };
}

export async function loadHydratedEvidenceByIds(db, ids) {
  const out = [];
  for (const id of ids || []) {
    const ev = await db.get('evidence', id);
    if (!ev) continue;
    out.push(await hydrateEvidenceRow(db, ev));
  }
  return out;
}

export async function hydrateEvidenceRow(db, ev) {
  let dataUrl = ev.dataUrl || '';
  let size = ev.size || 0;
  if (!dataUrl && ev.photoId) {
    const ph = await db.get('photos', ev.photoId);
    if (ph) {
      dataUrl = ph.dataUrl || '';
      size = ph.size || size;
    }
  }
  return {
    ...ev,
    dataUrl,
    url: dataUrl,
    size,
    locationText: ev.location
      ? `${Number(ev.location.lat || ev.location.latitude || 0).toFixed(4)}, ${Number(ev.location.lng || ev.location.longitude || 0).toFixed(4)}`
      : '',
  };
}

async function listEvidenceForTask(db, taskId) {
  const all = await db.getAll('evidence');
  return all
    .filter((e) => e.taskId === taskId)
    .sort((a, b) => String(a.createdAt || a.capturedAt).localeCompare(String(b.createdAt || b.capturedAt)))
    .reduce(async (accPromise, row) => {
      const acc = await accPromise;
      acc.push(await hydrateEvidenceRow(db, row));
      return acc;
    }, Promise.resolve([]));
}

export { listEvidenceForTask };

export async function submitEvidenceCore(payload = {}) {
  await mockDelay();
  const actor = await requireActor();
  assertRole(actor, ['Worker'], 'Only an assigned Worker can submit task evidence.');

  const taskRef = payload.taskId || payload.taskCode || payload.task || payload.ref;
  if (!taskRef) throw validationError('Task reference is required.', { taskId: 'Choose a task' });

  const db = await getDb();

  // Pre-check inside mutex-free read, then apply guarded by mutex.
  const { task, phase } = await assertWorkerCanSubmit(db, taskRef, payload.phase || payload.type, actor);
  const remark = String(payload.remark ?? payload.remarkText ?? '').trim();

  const offline = isOfflineSync();
  const loc = normalizeLocationObject(payload.location, task);

  if (offline) {
    // Offline branch — validate first so invalid data does not pile into the queue silently unless user explicitly saves draft.
    const validation = validateEvidenceInput({ photos: payload.photos || [], remark, location: loc }, taskRules(task));
    if (!validation.valid) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: validation.messages[0],
        fieldErrors: validation.fieldErrors,
      });
    }

    // Return existing pending queue item for same task+phase+draftKey if already queued offline (no duplicates on double-tap).
    const existingQ = (await db.getAll('queue')).find(
      (q) =>
        q.ownerUserId === actor.id &&
        q.taskId === task.id &&
        q.phase === phase &&
        ['queued', 'uploading'].includes(q.status) &&
        (payload.draftKey ? q.draftKey === payload.draftKey : true)
    );

    const rawPhotos = Array.isArray(payload.photos) ? payload.photos : [];
    let queueItem;
    await withMutex(async () => {
      const { ids } = await persistPhotosToDb(db, rawPhotos);
      if (existingQ) {
        queueItem = await db.get('queue', existingQ.id);
        queueItem.photoIds = ids;
        queueItem.remark = remark;
        queueItem.location = loc;
        queueItem.updatedAt = nowIso();
        await db.put('queue', queueItem);
        return;
      }
      const idem = payload.idempotencyKey || `idem_${uid('q')}_${Math.random().toString(36).slice(2, 10)}`;
      queueItem = {
        id: uid('q'),
        idempotencyKey: idem,
        ownerUserId: actor.id,
        ownerName: actor.name,
        taskId: task.id,
        taskCode: task.code,
        taskTitle: task.title,
        taskRef: task.code,
        type: phase,
        phase,
        label: phase === 'correction' ? 'Correction evidence' : 'Work evidence',
        status: 'queued',
        statusLabel: 'Queued',
        progress: 0,
        attempts: 0,
        error: '',
        photoIds: ids,
        remark,
        location: loc,
        draftKey: payload.draftKey || `work:${task.id}:${actor.id}:${phase}`,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        syncedAt: null,
      };
      await db.put('queue', queueItem);
      // Remove matching local form draft once safely queued.
      if (queueItem.draftKey) await db.delete('drafts', queueItem.draftKey);
    });
    emitDataChange('queue-saved');
    return {
      queued: true,
      message: 'Saved to queue. Will upload when you are online.',
      item: await hydrateQueueItem(db, queueItem),
      taskId: task.id,
      taskCode: task.code,
    };
  }

  const validation = validateEvidenceInput({ photos: payload.photos || [], remark, location: loc }, taskRules(task));
  if (!validation.valid) {
    throw new ApiError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: validation.messages[0],
      fieldErrors: validation.fieldErrors,
    });
  }

  const idempotencyKey = payload.idempotencyKey || uid('sub');
  const result = await withMutex(async () => {
    const freshDb = await getDb();
    const freshTask = await freshDb.get('tasks', task.id);
    // Re-verify state unless already processed under this idempotency key.
    const metaRec = (await freshDb.get('meta', 'processedSubmissions')) || { map: {} };
    if (!metaRec.map?.[idempotencyKey]) {
      if (freshTask.stage !== (phase === 'correction' ? 'correction' : 'in_progress')) {
        throw conflictError('Task stage changed before your upload finished. Please reload the task.', 'STALE_STAGE');
      }
    }
    return applySubmissionInternal({
      db: freshDb,
      task: freshTask,
      actor,
      phase,
      photos: payload.photos || [],
      remark,
      location: loc,
      idempotencyKey,
    });
  });

  // Mark any matching queue record synced too if it existed.
  const queueMatches = (await db.getAll('queue')).filter((q) => q.idempotencyKey === idempotencyKey);
  for (const qm of queueMatches) {
    qm.status = 'synced';
    qm.statusLabel = 'Synced';
    qm.progress = 100;
    qm.syncedAt = nowIso();
    qm.updatedAt = nowIso();
    await db.put('queue', qm);
  }

  emitDataChange('evidence-submitted');
  const maps = await getAllMaps(db);
  return {
    ...result,
    task: enrichTask(result.task || task, maps),
  };
}

function hashToken(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

async function hydrateQueueItem(db, item) {
  const photoCount = Array.isArray(item.photoIds) ? item.photoIds.length : 0;
  const thumbs = [];
  for (const pid of (item.photoIds || []).slice(0, 3)) {
    const ph = await db.get('photos', pid);
    if (ph?.dataUrl) thumbs.push(ph.dataUrl);
  }
  const task = await db.get('tasks', item.taskId);
  return {
    ...item,
    photoCount,
    thumbnails: thumbs,
    statusLabel: QUEUE_STATUS_LABELS[item.status] || item.status,
    taskTitle: item.taskTitle || task?.title || '',
    taskCode: item.taskCode || task?.code || '',
  };
}

export async function listQueueCore(params = {}) {
  const actor = await requireActor();
  const db = await getDb();
  const [all, users, schemes] = await Promise.all([db.getAll('queue'), db.getAll('users'), db.getAll('schemes')]);
  const rank = { uploading: 0, failed: 1, queued: 2, synced: 3 };
  const out = [];
  for (const row of all) {
    const mine = params.all ? actor.role === 'Admin' || actor.role === 'Officer' : row.ownerUserId === actor.id;
    if (!mine) continue;
    if (actor.role !== 'Admin') {
      const task = await db.get('tasks', row.taskId);
      if (!task || !canAccessMockTask(task, actor, users, schemes)) continue;
    }
    if (params.status && row.status !== params.status) continue;
    out.push(await hydrateQueueItem(db, row));
  }
  out.sort((a, b) => {
    const r = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    if (r !== 0) return r;
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });
  return out;
}

/** Process queued items. Singleton-promise protected so simultaneous triggers never duplicate. */
export function runSyncQueueCore(options = {}) {
  if (syncPromise) return syncPromise;

  syncPromise = (async () => {
    const actor = await requireActor();
    if (isOfflineSync()) {
      return { offline: true, synced: 0, failed: 0, items: await listQueueCore() };
    }

    const db = await getDb();
    const [all, users, schemes] = await Promise.all([db.getAll('queue'), db.getAll('users'), db.getAll('schemes')]);
    const scopedCandidates = [];
    for (const q of all) {
      if (!(options.all ? actor.role === 'Admin' || actor.role === 'Officer' : q.ownerUserId === actor.id)) continue;
      if (actor.role !== 'Admin') {
        const task = await db.get('tasks', q.taskId);
        if (!task || !canAccessMockTask(task, actor, users, schemes)) continue;
      }
      scopedCandidates.push(q);
    }
    let candidates = scopedCandidates.filter((q) => q.status === 'queued' || q.status === 'failed');
    if (Array.isArray(options.ids) && options.ids.length) {
      const idSet = new Set(options.ids);
      candidates = candidates.filter((q) => idSet.has(q.id));
    }
    candidates.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

    let syncedCount = 0;
    let failedCount = 0;

    for (const candidate of candidates) {
      // Check again per item so we stop cleanly if user goes offline.
      const fresh = await db.get('queue', candidate.id);
      if (!fresh || fresh.status === 'synced' || fresh.status === 'uploading') continue;
      if (isOfflineSync()) break;

      fresh.status = 'uploading';
      fresh.statusLabel = 'Uploading';
      fresh.progress = 12;
      fresh.error = '';
      fresh.updatedAt = nowIso();
      await db.put('queue', fresh);
      emitDataChange('queue-uploading');

      await sleep(240);
      fresh.progress = 48;
      await db.put('queue', fresh);
      emitDataChange('queue-uploading');
      await sleep(240);
      fresh.progress = 78;
      await db.put('queue', fresh);
      emitDataChange('queue-uploading');
      await sleep(220);

      // Consume "fail next upload" once, or fail if connection dropped.
      const shouldFailOnce = await consumeFailNextUpload();
      if (shouldFailOnce || isOfflineSync()) {
        const row = (await db.get('queue', candidate.id)) || fresh;
        row.status = 'failed';
        row.statusLabel = 'Failed';
        row.progress = 0;
        row.error = 'Network lost';
        row.attempts = (Number(row.attempts) || 0) + 1;
        row.updatedAt = nowIso();
        await db.put('queue', row);
        failedCount += 1;
        emitDataChange('queue-failed');
        continue;
      }

      // Load photos for submission
      const photoObjs = [];
      for (const pid of fresh.photoIds || []) {
        const ph = await db.get('photos', pid);
        if (ph) photoObjs.push({ ...ph, photoId: ph.id });
      }

      try {
        const applyRes = await withMutex(async () => {
          const freshDb = await getDb();
          const t = await freshDb.get('tasks', fresh.taskId);
          return applySubmissionInternal({
            db: freshDb,
            task: t,
            actor: await db.get('users', fresh.ownerUserId) || actor,
            phase: fresh.phase || fresh.type || 'initial',
            photos: photoObjs,
            remark: fresh.remark,
            location: fresh.location,
            idempotencyKey: fresh.idempotencyKey,
          });
        });

        const doneRow = await db.get('queue', candidate.id);
        doneRow.status = 'synced';
        doneRow.statusLabel = 'Synced';
        doneRow.progress = 100;
        doneRow.error = '';
        doneRow.syncedAt = nowIso();
        doneRow.updatedAt = doneRow.syncedAt;
        doneRow.resultEvidenceIds = applyRes.evidence.map((e) => e.id);
        await db.put('queue', doneRow);
        if (!applyRes.duplicatePrevented) syncedCount += 1;
        emitDataChange('queue-synced');
      } catch (err) {
        const row = await db.get('queue', candidate.id);
        row.status = 'failed';
        row.statusLabel = 'Failed';
        row.progress = 0;
        row.error = err?.message || 'Upload failed';
        row.attempts = (Number(row.attempts) || 0) + 1;
        row.updatedAt = nowIso();
        await db.put('queue', row);
        failedCount += 1;
        emitDataChange('queue-failed');
      }
    }

    return {
      offline: false,
      synced: syncedCount,
      failed: failedCount,
      items: await listQueueCore(),
    };
  })().finally(() => {
    syncPromise = null;
  });

  return syncPromise;
}

export async function retryQueueItemCore(idOrKey) {
  await mockDelay(120, 200);
  const actor = await requireActor();
  const db = await getDb();
  const all = await db.getAll('queue');
  const row = all.find((q) => q.id === idOrKey || q.idempotencyKey === idOrKey);
  if (!row) throw notFoundError('Queued item not found.');
  if (row.ownerUserId !== actor.id && actor.role !== 'Admin') {
    throw forbiddenError('You can only retry your own queued items.');
  }
  if (actor.role !== 'Admin') {
    const task = await db.get('tasks', row.taskId);
    await assertTaskScope(task, actor);
  }
  if (isOfflineSync()) {
    throw new ApiError({
      status: 409,
      code: 'OFFLINE',
      message: 'You are offline. Go online before retrying the upload.',
    });
  }
  row.status = 'queued';
  row.statusLabel = 'Queued';
  row.error = '';
  row.progress = 0;
  row.updatedAt = nowIso();
  await db.put('queue', row);
  emitDataChange('queue-retry');

  await runSyncQueueCore({ ids: [row.id] });
  const updated = await db.get('queue', row.id);
  return hydrateQueueItem(db, updated);
}

export function attachQueueNetworkListeners() {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;
  lastEffectiveOffline = isOfflineSync();

  window.addEventListener('online', () => {
    emitNetworkChange('browser-online');
    setTimeout(() => {
      lastEffectiveOffline = isOfflineSync();
      if (!isOfflineSync()) runSyncQueueCore().catch(() => {});
    }, 250);
  });

  window.addEventListener('offline', () => {
    lastEffectiveOffline = true;
    emitNetworkChange('browser-offline');
  });

  window.addEventListener('karmasetu:network-change', () => {
    const nowOffline = isOfflineSync();
    const wasOffline = lastEffectiveOffline;
    lastEffectiveOffline = nowOffline;
    if (wasOffline && !nowOffline) {
      // Reconnected (demo flag off or browser online) -> auto-sync.
      setTimeout(() => {
        if (!isOfflineSync()) runSyncQueueCore().catch(() => {});
      }, 180);
    }
  });
}

export async function saveDraftCore(key, data) {
  // Drafts save locally even offline — very short delay or none, always succeeds.
  const actor = await requireActor();
  const db = await getDb();
  const id = String(key || data?.id || `draft:${actor.id}`);
  const record = { ...data, id, ownerUserId: actor.id, updatedAt: nowIso() };
  await db.put('drafts', record);
  emitDataChange('draft-saved');
  return record;
}

export async function getDraftCore(key) {
  const actor = await requireActor();
  const db = await getDb();
  const rec = await db.get('drafts', String(key));
  if (!rec) return null;
  if (rec.ownerUserId && rec.ownerUserId !== actor.id && !key.startsWith('taskDraft:')) return null;
  return rec;
}

export async function deleteDraftCore(key) {
  await requireActor();
  const db = await getDb();
  await db.delete('drafts', String(key));
  emitDataChange('draft-deleted');
  return { ok: true };
}

export function buildDemoSamplePhotos(count = 2, kind = 'road-clean') {
  return makeSamplePhotoObjects(kind, count, Math.floor(Math.random() * 5000) + 20);
}

export { publicUser, openCountForWorker, normalizeStageKey, setDemoOfflineState, setFailNextUploadFlag, persistFlags };

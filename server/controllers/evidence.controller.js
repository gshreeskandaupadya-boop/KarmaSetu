const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const Scheme = require('../models/Scheme');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const { canAccessTask, schemeIds } = require('../middleware/scope');
const { notifyUser } = require('../services/notificationService');
const { normalizeHash, findClosestDuplicate } = require('../utils/perceptualHash');
const { savePhoto, deletePhoto, loadPhoto } = require('../services/photoStore');

// Only used to read evidence written before photos moved to GridFS.
const LEGACY_UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

/** True when the buffer starts with the JPEG or PNG signature that matches the declared type. */
async function hasValidImageSignature(file) {
  const buffer = file?.buffer ? file.buffer.subarray(0, 8) : null;
  if (!buffer) return false;
  const jpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const png = buffer.length >= 8 && buffer.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return (file.mimetype === 'image/jpeg' && jpg) || (file.mimetype === 'image/png' && png);
}

/** Pinned workflow for a task, or the active one when the task predates pinning. */
async function workflowForTask(task) {
  return task.workflow
    ? WorkflowDefinition.findById(task.workflow).lean()
    : WorkflowDefinition.findOne({ scheme: task.scheme?._id || task.scheme, isActive: true }).sort({ version: -1 }).lean();
}

/**
 * Checks one evidence submission against the scheme's configured rules.
 * Pure: no writes. Used by both the submit and the validate routes so they
 * can never disagree.
 */
function checkEvidenceRules(rules, { photoCount, lat, lng, remarks, capturedAt, now = new Date() }) {
  const errors = [];
  const minPhotos = typeof rules.minPhotos === 'number' ? rules.minPhotos : (rules.photo ? 1 : 0);
  if (photoCount < minPhotos) {
    errors.push({ field: 'photo', message: minPhotos === 1 ? 'A site photo is required for this scheme' : `At least ${minPhotos} site photos are required for this scheme` });
  }

  const latNum = lat === undefined || lat === '' ? NaN : Number(lat);
  const lngNum = lng === undefined || lng === '' ? NaN : Number(lng);
  const hasGeo = Number.isFinite(latNum) && Number.isFinite(lngNum) && latNum >= -90 && latNum <= 90 && lngNum >= -180 && lngNum <= 180;
  if (rules.geoTag && !hasGeo) errors.push({ field: 'geo', message: 'Geo-tagged coordinates are required for this scheme' });
  if (!rules.geoTag && (lat || lng) && !hasGeo) errors.push({ field: 'geo', message: 'Coordinates must be valid numbers within the coordinate range' });

  // Server time is authoritative; capturedAt is only the device value.
  let captured = now;
  if (capturedAt) {
    const parsed = new Date(capturedAt);
    if (!Number.isNaN(parsed.getTime())) captured = parsed;
  }
  if (rules.remarks && !String(remarks || '').trim()) errors.push({ field: 'remarks', message: 'Remarks are required for this scheme' });

  return { errors, hasGeo, latNum, lngNum, captured };
}

/** Loads the task and runs the scope, assignment and state checks shared by submit and validate. */
async function evidenceTaskProblems(task, user) {
  if (!canAccessTask(user, task)) return { status: 403, message: 'This task is outside your scope' };
  if (String(task.assignedTo) !== String(user._id)) return { status: 403, message: 'Only the assigned supervisor can submit evidence' };
  if (task.status === 'evidence_submitted') return { status: 409, message: 'Evidence has already been submitted for this task' };
  if (task.status !== 'in_progress') {
    return {
      status: 409,
      message: task.status === 'assigned' ? 'Start the task before submitting evidence' : 'Evidence cannot be submitted in the current task state',
      errors: [{ field: 'taskId', message: 'Task must be in progress' }],
    };
  }
  return null;
}

/**
 * POST /api/evidence  (multipart/form-data)
 * fields: taskId, lat, lng, capturedAt, remarks, geoSource, photo=<file> or photos=<file>...
 *
 * Validates the uploaded evidence against the SCHEME's configured
 * evidenceRequirements — nothing about the rules is hard-coded per scheme.
 */
const submitEvidence = asyncHandler(async (req, res) => {
  const { taskId, lat, lng, capturedAt, remarks = '', geoSource = 'browser', perceptualHash = '' } = req.body || {};
  const photos = req.photoFiles || [];

  for (const file of photos) {
    if (!(await hasValidImageSignature(file))) return fail(res, 422, 'Photo content does not match a supported JPG or PNG image');
  }
  if (!taskId) return fail(res, 422, 'Task is required', [{ field: 'taskId', message: 'Task is required' }]);

  const task = await Task.findById(taskId).populate('scheme', 'code name');
  if (!task) return fail(res, 404, 'Task not found');
  const rawIdempotencyKey = String(req.get?.('Idempotency-Key') || req.body?.idempotencyKey || '').trim().slice(0, 128);
  if (rawIdempotencyKey) {
    const existing = await Evidence.findOne({ task: task._id, submittedBy: req.user._id, idempotencyKey: rawIdempotencyKey }).lean();
    if (existing) {
      return ok(res, { evidence: existing, task, deduplicated: true }, 'Evidence already uploaded (idempotent retry)');
    }
  }
  const problem = await evidenceTaskProblems(task, req.user);
  if (problem) return fail(res, problem.status, problem.message, problem.errors);

  const workflow = await workflowForTask(task);
  if (!workflow || Number(workflow.version) !== Number(task.workflowVersion || workflow.version)) {
    return fail(res, 409, 'The workflow version pinned to this task is unavailable');
  }
  const rules = workflow.evidenceRequirements;
  const check = checkEvidenceRules(rules, { photoCount: photos.length, lat, lng, remarks, capturedAt });
  if (check.errors.length) return fail(res, 422, 'Evidence does not meet this scheme’s requirements', check.errors);
  const { hasGeo, latNum, lngNum, captured } = check;

  // Duplicate-photo signal: compare the client-computed perceptual hash
  // against earlier evidence on this task. Advisory only.
  const normalizedHash = normalizeHash(perceptualHash);
  let possibleDuplicateOf = null;
  let duplicateDistance = null;
  if (normalizedHash) {
    const prior = await Evidence.find({ task: task._id, perceptualHash: { $ne: '' } }).select('perceptualHash').limit(50).lean();
    const match = findClosestDuplicate(normalizedHash, prior.map((row) => ({ id: row._id, hash: row.perceptualHash })));
    if (match) { possibleDuplicateOf = match.id; duplicateDistance = match.distance; }
  }

  const evidenceId = new mongoose.Types.ObjectId();
  const stored = [];
  let evidence;
  try {
    for (const file of photos) {
      stored.push(await savePhoto(file.buffer, { filename: file.originalname, contentType: file.mimetype }));
    }
    evidence = await Evidence.create({
      _id: evidenceId,
      task: task._id,
      submittedBy: req.user._id,
      ...(rawIdempotencyKey ? { idempotencyKey: rawIdempotencyKey } : {}),
      photoPath: stored.length ? `/api/evidence/file/${evidenceId}` : '',
      storageKey: stored[0] ? String(stored[0]) : '',
      extraPhotoKeys: stored.slice(1).map(String),
      originalName: photos[0]?.originalname || '',
      mimeType: photos[0]?.mimetype || '',
      sizeBytes: photos[0]?.size || 0,
      lat: hasGeo ? latNum : task.worksite?.lat,
      lng: hasGeo ? lngNum : task.worksite?.lng,
      capturedAt: captured,
      remarks: String(remarks).trim(),
      geoSource: geoSource === 'manual' ? 'manual' : hasGeo ? 'browser' : 'worksite',
      perceptualHash: normalizedHash,
      possibleDuplicateOf,
      duplicateDistance,
    });
  } catch (err) {
    await Promise.all(stored.map(deletePhoto));
    if (err.code === 11000) return fail(res, 409, 'Evidence has already been submitted for this task');
    throw err;
  }

  // Evidence immutable: only the submission route creates it. No update route
  // exists; the task link is recorded once and evidence rows are never edited.
  task.status = 'evidence_submitted';
  task.currentStage = { key: task.currentStage?.key || 'evidence', label: task.currentStage?.label || workflow?.stages?.find((stage) => stage.key === task.currentStage?.key)?.label || 'Evidence submitted' };
  task.statusHistory.push({
    status: 'evidence_submitted',
    stageKey: task.currentStage.key,
    by: req.user._id,
    note: 'Evidence submitted',
  });
  await task.save();

  await logAudit('evidence.submit', 'Evidence', evidence._id, {
    task: String(task._id),
    scheme: task.scheme?.code,
    hasPhoto: photos.length > 0,
    photoCount: photos.length,
    geoSource: evidence.geoSource,
  }, req.user);
  await notifyUser(task.assignedBy, {
    type: 'evidence_submitted', title: 'Evidence submitted for review', message: task.title,
    entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`,
    dedupeKey: `evidence:${evidence._id}`,
  });

  return created(res, evidence, 'Evidence submitted');
});

/**
 * POST /api/evidence/validate  (multipart/form-data, same fields as submit)
 * Pre-checks the payload against the task's pinned rules. Writes nothing.
 * Always 200 for a well-formed request: { valid, errors[] }. Unknown or
 * out-of-scope tasks are still refused with 404/403.
 */
const validateEvidence = asyncHandler(async (req, res) => {
  const { taskId, lat, lng, capturedAt, remarks = '' } = req.body || {};
  const photos = req.photoFiles || [];
  if (!taskId) return fail(res, 422, 'Task is required', [{ field: 'taskId', message: 'Task is required' }]);
  const task = await Task.findById(taskId).populate('scheme', 'code name');
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');

  const errors = [];
  for (const file of photos) {
    if (!(await hasValidImageSignature(file))) errors.push({ field: 'photo', message: 'Photo content does not match a supported JPG or PNG image' });
  }
  const problem = await evidenceTaskProblems(task, req.user);
  if (problem) errors.push(...(problem.errors || [{ field: 'task', message: problem.message }]));

  const workflow = await workflowForTask(task);
  if (!workflow) return fail(res, 409, 'The workflow version pinned to this task is unavailable');
  const check = checkEvidenceRules(workflow.evidenceRequirements || {}, { photoCount: photos.length, lat, lng, remarks, capturedAt });
  errors.push(...check.errors);
  return ok(res, { valid: errors.length === 0, errors, photoCount: photos.length }, errors.length ? 'Evidence has problems' : 'Evidence is valid');
});

/** GET /api/evidence/task/:taskId — read-only evidence for a task. */
const listEvidenceForTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.taskId).lean();
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');

  const evidence = await Evidence.find({ task: task._id })
    .populate('submittedBy', 'name role')
    .populate('reviewHistory.by', 'name role')
    .populate('discrepancyFlag.flaggedBy', 'name role')
    .populate('discrepancyFlag.resolvedBy', 'name role')
    .sort({ createdAt: -1 })
    .lean();

  return ok(res, evidence, 'Task evidence');
});

/**
 * GET /api/evidence/requirements/:scheme — used by the upload form to render
 * exactly the required fields for the selected scheme.
 */
const getRequirements = asyncHandler(async (req, res) => {
  const { scheme } = req.params;
  const isObjectId = /^[a-f\d]{24}$/i.test(scheme);

  // Accept either a scheme id or a scheme code (VBGRAMG / JJM / SBMG).
  const schemeDoc = isObjectId
    ? await Scheme.findById(scheme).lean()
    : await Scheme.findOne({ code: String(scheme).toUpperCase() }).lean();
  if (!schemeDoc) return fail(res, 404, 'Scheme not found');
  if (req.user.role !== 'Admin' && !schemeIds(req.user).map(String).includes(String(schemeDoc._id))) {
    return fail(res, 403, 'You are not assigned to this scheme');
  }

  const workflow = await WorkflowDefinition.findOne({ scheme: schemeDoc._id, isActive: true })
    .sort({ version: -1 })
    .lean();
  if (!workflow) return fail(res, 404, 'No workflow configured for this scheme');

  return ok(
    res,
    { scheme: { id: schemeDoc._id, code: schemeDoc.code, name: schemeDoc.name }, ...workflow.evidenceRequirements },
    'Evidence requirements'
  );
});

/** GET /api/evidence/file/:id — the evidence photo, scope-checked. GridFS first, legacy disk for older rows. */
const getEvidenceFile = asyncHandler(async (req, res) => {
  const evidence = await Evidence.findById(req.params.id).select('+storageKey').lean();
  if (!evidence || !evidence.storageKey) return fail(res, 404, 'Evidence file not found');
  const task = await Task.findById(evidence.task).lean();
  if (!task) return fail(res, 404, 'Evidence task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This evidence is outside your scope');
  if (!['image/jpeg', 'image/png'].includes(evidence.mimeType)) return fail(res, 404, 'Evidence file is unavailable');

  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  if (mongoose.isValidObjectId(evidence.storageKey)) {
    const photo = await loadPhoto(evidence.storageKey);
    if (!photo) return fail(res, 404, 'Evidence file is unavailable');
    return res.type(photo.contentType).send(photo.buffer);
  }
  const filePath = path.join(LEGACY_UPLOAD_DIR, path.basename(evidence.storageKey));
  if (!fs.existsSync(filePath)) return fail(res, 404, 'Evidence file is unavailable');
  return res.type(evidence.mimeType).sendFile(filePath);
});

module.exports = { submitEvidence, validateEvidence, listEvidenceForTask, getRequirements, getEvidenceFile, hasValidImageSignature, checkEvidenceRules };

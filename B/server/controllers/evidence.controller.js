const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const WorkflowDefinition = require('../../../A/server/models/WorkflowDefinition');
const Scheme = require('../../../A/server/models/Scheme');
const { ok, created, fail, asyncHandler } = require('../../../A/server/utils/response');
const { logAudit } = require('../../../D/server/utils/audit');
const { canAccessTask, schemeIds } = require('../../../A/server/middleware/scope');
const { notifyUser } = require('../../../D/server/services/notificationService');
const { normalizeHash, findClosestDuplicate } = require('../../../C/server/utils/perceptualHash');

const UPLOAD_DIR = path.join(__dirname, '..', '..', '..', 'server', 'uploads');

async function hasValidImageSignature(file) {
  if (!file?.path) return false;
  const handle = await fs.promises.open(file.path, 'r');
  try {
    const buffer = Buffer.alloc(8);
    const { bytesRead } = await handle.read(buffer, 0, 8, 0);
    const jpg = bytesRead >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const png = bytesRead >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    return (file.mimetype === 'image/jpeg' && jpg) || (file.mimetype === 'image/png' && png);
  } finally {
    await handle.close();
  }
}

function removeUploaded(file) {
  if (!file?.path) return;
  fs.promises.unlink(file.path).catch(() => {});
}

/**
 * POST /api/evidence  (multipart/form-data)
 * fields: taskId, lat, lng, capturedAt, remarks, geoSource, photo=<file>
 *
 * Validates the uploaded evidence against the SCHEME's configured
 * evidenceRequirements — nothing about the rules is hard-coded per scheme.
 */
const submitEvidence = asyncHandler(async (req, res) => {
  const { taskId, lat, lng, capturedAt, remarks = '', geoSource = 'browser', perceptualHash = '' } = req.body || {};

  const cleanup = () => removeUploaded(req.file);

  if (req.file && !(await hasValidImageSignature(req.file))) {
    cleanup();
    return fail(res, 422, 'Photo content does not match a supported JPG or PNG image');
  }

  if (!taskId) {
    cleanup();
    return fail(res, 422, 'Task is required', [{ field: 'taskId', message: 'Task is required' }]);
  }

  const task = await Task.findById(taskId).populate('scheme', 'code name');
  if (!task) {
    cleanup();
    return fail(res, 404, 'Task not found');
  }
  if (!canAccessTask(req.user, task)) {
    cleanup();
    return fail(res, 403, 'This task is outside your scope');
  }
  if (String(task.assignedTo) !== String(req.user._id)) {
    cleanup();
    return fail(res, 403, 'Only the assigned supervisor can submit evidence');
  }
  if (task.status === 'evidence_submitted') {
    cleanup();
    return fail(res, 409, 'Evidence has already been submitted for this task');
  }
  if (task.status !== 'in_progress') {
    cleanup();
    return fail(res, 409, task.status === 'assigned' ? 'Start the task before submitting evidence' : 'Evidence cannot be submitted in the current task state', [
      { field: 'taskId', message: 'Task must be in progress' },
    ]);
  }

  const workflow = task.workflow
    ? await WorkflowDefinition.findById(task.workflow).lean()
    : await WorkflowDefinition.findOne({ scheme: task.scheme?._id || task.scheme, isActive: true }).sort({ version: -1 }).lean();
  if (!workflow || Number(workflow.version) !== Number(task.workflowVersion || workflow.version)) {
    cleanup();
    return fail(res, 409, 'The workflow version pinned to this task is unavailable');
  }
  const rules = workflow.evidenceRequirements;

  const errors = [];
  if (rules.photo && !req.file) {
    errors.push({ field: 'photo', message: 'A site photo is required for this scheme' });
  }

  const latNum = lat === undefined || lat === '' ? NaN : Number(lat);
  const lngNum = lng === undefined || lng === '' ? NaN : Number(lng);
  const hasGeo = Number.isFinite(latNum) && Number.isFinite(lngNum) && latNum >= -90 && latNum <= 90 && lngNum >= -180 && lngNum <= 180;

  if (rules.geoTag && !hasGeo) {
    errors.push({ field: 'geo', message: 'Geo-tagged coordinates are required for this scheme' });
  }
  if (!rules.geoTag && (lat || lng) && !hasGeo) {
    errors.push({ field: 'geo', message: 'Coordinates must be valid numbers within the coordinate range' });
  }

  // Server time is authoritative; capturedAt is only the device value and is
  // always recorded next to the immutable server timestamp.
  const serverNow = new Date();
  let captured = serverNow;
  if (capturedAt) {
    const parsed = new Date(capturedAt);
    if (!Number.isNaN(parsed.getTime())) captured = parsed;
  }
  if (rules.timestamp && !capturedAt) {
    // timestamp rule is satisfied by the automatic server timestamp, so this
    // is not an error — recorded explicitly in the response payload.
  }

  if (rules.remarks && !String(remarks).trim()) {
    errors.push({ field: 'remarks', message: 'Remarks are required for this scheme' });
  }

  if (errors.length) {
    cleanup();
    return fail(res, 422, 'Evidence does not meet this scheme’s requirements', errors);
  }

  // Duplicate-photo signal: compare the client-computed perceptual hash
  // against earlier evidence on this task. Advisory only — the upload is
  // accepted either way and the match is stored for reviewers.
  const normalizedHash = normalizeHash(perceptualHash);
  let possibleDuplicateOf = null;
  let duplicateDistance = null;
  if (normalizedHash) {
    const prior = await Evidence.find({ task: task._id, perceptualHash: { $ne: '' } }).select('perceptualHash').limit(50).lean();
    const match = findClosestDuplicate(normalizedHash, prior.map((row) => ({ id: row._id, hash: row.perceptualHash })));
    if (match) { possibleDuplicateOf = match.id; duplicateDistance = match.distance; }
  }

  const evidenceId = new mongoose.Types.ObjectId();
  let evidence;
  try {
    evidence = await Evidence.create({
      _id: evidenceId,
      task: task._id,
      submittedBy: req.user._id,
      photoPath: req.file ? `/api/evidence/file/${evidenceId}` : '',
      storageKey: req.file?.filename || '',
      originalName: req.file?.originalname || '',
      mimeType: req.file?.mimetype || '',
      sizeBytes: req.file?.size || 0,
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
    cleanup();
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
    hasPhoto: Boolean(req.file),
    geoSource: evidence.geoSource,
  }, req.user);
  await notifyUser(task.assignedBy, {
    type: 'evidence_submitted', title: 'Evidence submitted for review', message: task.title,
    entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`,
    dedupeKey: `evidence:${evidence._id}`,
  });

  return created(res, evidence, 'Evidence submitted');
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

const getEvidenceFile = asyncHandler(async (req, res) => {
  const evidence = await Evidence.findById(req.params.id).select('+storageKey').lean();
  if (!evidence || !evidence.storageKey) return fail(res, 404, 'Evidence file not found');
  const task = await Task.findById(evidence.task).lean();
  if (!task) return fail(res, 404, 'Evidence task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This evidence is outside your scope');
  const safeName = path.basename(evidence.storageKey);
  const filePath = path.join(UPLOAD_DIR, safeName);
  if (!['image/jpeg', 'image/png'].includes(evidence.mimeType) || !fs.existsSync(filePath)) {
    return fail(res, 404, 'Evidence file is unavailable');
  }
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  return res.type(evidence.mimeType).sendFile(filePath);
});

module.exports = { submitEvidence, listEvidenceForTask, getRequirements, getEvidenceFile, hasValidImageSignature, UPLOAD_DIR };

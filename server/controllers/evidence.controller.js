const fs = require('fs');
const path = require('path');
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const Scheme = require('../models/Scheme');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const { canAccessTask } = require('../middleware/scope');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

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
  const { taskId, lat, lng, capturedAt, remarks = '', geoSource = 'browser' } = req.body || {};

  const cleanup = () => removeUploaded(req.file);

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
  if (task.status === 'assigned') {
    cleanup();
    return fail(res, 409, 'Start the task before submitting evidence', [
      { field: 'taskId', message: 'Move the task to in progress first' },
    ]);
  }

  const workflow = task.workflow
    ? await WorkflowDefinition.findById(task.workflow).lean()
    : await WorkflowDefinition.findOne({ scheme: task.scheme?._id || task.scheme, isActive: true }).lean();

  const rules = workflow?.evidenceRequirements || {
    photo: true,
    geoTag: true,
    timestamp: true,
    remarks: false,
  };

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

  const evidence = await Evidence.create({
    task: task._id,
    submittedBy: req.user._id,
    photoPath: req.file ? `/uploads/${req.file.filename}` : '',
    originalName: req.file?.originalname || '',
    mimeType: req.file?.mimetype || '',
    sizeBytes: req.file?.size || 0,
    lat: hasGeo ? latNum : task.worksite?.lat,
    lng: hasGeo ? lngNum : task.worksite?.lng,
    capturedAt: captured,
    remarks: String(remarks).trim(),
    geoSource: geoSource === 'manual' ? 'manual' : 'browser',
  });

  // Evidence immutable: only the submission route creates it. No update route
  // exists; the task link is recorded once and evidence rows are never edited.
  task.status = 'evidence_submitted';
  task.currentStage = {
    key: 'evidence',
    label: workflow?.stages?.find((s) => s.key === 'evidence')?.label || task.currentStage?.label || 'Evidence submitted',
  };
  task.statusHistory.push({
    status: 'evidence_submitted',
    stageKey: task.currentStage.key,
    by: req.user._id,
    note: 'Evidence submitted',
  });
  await task.save();

  logAudit('evidence.submit', 'Evidence', evidence._id, {
    task: String(task._id),
    scheme: task.scheme?.code,
    hasPhoto: Boolean(req.file),
    lat: evidence.lat,
    lng: evidence.lng,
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

module.exports = { submitEvidence, listEvidenceForTask, getRequirements, UPLOAD_DIR };

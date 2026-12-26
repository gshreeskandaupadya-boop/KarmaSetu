const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const CorrectiveAction = require('../models/CorrectiveAction');
const Task = require('../../../B/server/models/Task');
const Issue = require('../models/Issue');
const Evidence = require('../../../B/server/models/Evidence');
const { canAccessTask } = require('../../../A/server/middleware/scope');
const { ok, created, fail, asyncHandler } = require('../../../A/server/utils/response');
const { logAudit } = require('../../../D/server/utils/audit');
const { UPLOAD_DIR, hasValidImageSignature } = require('../../../B/server/controllers/evidence.controller');
const { normalizeHash, findClosestDuplicate } = require('../utils/perceptualHash');

const removeUploaded = (file) => { if (file?.path) fs.promises.unlink(file.path).catch(() => {}); };

const uploadCorrectiveEvidence = asyncHandler(async (req, res) => {
  const cleanup = () => removeUploaded(req.file);
  if (!mongoose.isValidObjectId(req.params.actionId)) { cleanup(); return fail(res, 404, 'Corrective action not found'); }
  const action = await CorrectiveAction.findById(req.params.actionId);
  if (!action) { cleanup(); return fail(res, 404, 'Corrective action not found'); }
  if (String(action.assignedTo) !== String(req.user._id) && req.user.role !== 'Admin') { cleanup(); return fail(res, 403, 'Only the assigned user may attach corrective evidence'); }
  // Evidence is mutable only while the action is awaiting work or has been
  // returned for rework. Once submitted or verified, preserve the submitted
  // evidence snapshot and require a rework decision before another upload.
  if (!['pending', 'rejected'].includes(action.status)) {
    cleanup();
    return fail(res, 409, 'Corrective-action evidence can only be changed before submission or after rework');
  }
  if (req.file && !(await hasValidImageSignature(req.file))) { cleanup(); return fail(res, 422, 'Photo content does not match JPG or PNG'); }
  if (!req.file) return fail(res, 422, 'A corrective-action photo is required');
  const lat = Number(req.body?.lat); const lng = Number(req.body?.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) { cleanup(); return fail(res, 422, 'Valid latitude and longitude are required'); }
  const task = await Task.findById(action.issue ? (await Issue.findById(action.issue).select('task').lean())?.task : null);
  if (!task || !canAccessTask(req.user, task)) { cleanup(); return fail(res, 403, 'Corrective evidence is outside your permitted scope'); }
  const issue = await Issue.findById(action.issue).select('_id').lean();
  const capturedAt = req.body?.capturedAt ? new Date(req.body.capturedAt) : new Date();
  if (Number.isNaN(capturedAt.getTime())) { cleanup(); return fail(res, 422, 'Invalid capture timestamp'); }
  const normalizedHash = normalizeHash(req.body?.perceptualHash);
  let possibleDuplicateOf = null;
  let duplicateDistance = null;
  if (normalizedHash) {
    const prior = await Evidence.find({ task: task._id, perceptualHash: { $ne: '' } }).select('perceptualHash').limit(50).lean();
    const match = findClosestDuplicate(normalizedHash, prior.map((row) => ({ id: row._id, hash: row.perceptualHash })));
    if (match) { possibleDuplicateOf = match.id; duplicateDistance = match.distance; }
  }
  const evidenceId = new mongoose.Types.ObjectId();
  try {
    const evidence = await Evidence.create({ _id: evidenceId, task: task._id, submittedBy: req.user._id, photoPath: `/api/evidence/file/${evidenceId}`, storageKey: req.file.filename, originalName: req.file.originalname, mimeType: req.file.mimetype, sizeBytes: req.file.size, lat, lng, capturedAt, remarks: String(req.body?.remarks || '').trim().slice(0, 1000), geoSource: req.body?.geoSource === 'browser' ? 'browser' : 'manual', purpose: 'corrective', issue: issue._id, perceptualHash: normalizedHash, possibleDuplicateOf, duplicateDistance });
    action.evidence = evidence._id;
    action.history.push({ status: action.status, by: req.user._id, note: 'Corrective evidence attached' });
    await action.save();
    await logAudit('corrective_action.evidence.attach', 'Evidence', evidence._id, { issue: String(issue._id), action: String(action._id), geoSource: evidence.geoSource }, req.user);
    return created(res, evidence, 'Corrective evidence attached');
  } catch (err) { cleanup(); throw err; }
});

module.exports = { uploadCorrectiveEvidence };

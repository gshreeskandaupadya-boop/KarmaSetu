'use strict';

const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { findTaskByRef } = require('../services/taskLifecycle');
const { startReview, approveReview, rejectReview, submitCorrection, evidenceRulesFor, canReviewTask, canViewTask, verificationView, verifyCorrection, rejectVerification } = require('../services/taskReview');
const { submitEvidence } = require('./evidence.controller');
const { closeConditions, closeTask, buildClosureRecord, recordCsv, recordPdf } = require('../services/taskClosure');


/** Runs a service call and maps its status-carrying errors to HTTP answers. */
async function runService(res, work, message, status = 200) {
  try {
    const result = await work();
    return status === 201 ? created(res, result, message) : ok(res, result, message);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    throw err;
  }
}

async function loadTaskView(id) {
  return Task.findById(id).populate('scheme', 'code name').populate('assignedTo', 'name role').populate('assignedBy', 'name role').lean();
}

/** Resolves :ref and applies reviewer scope. Returns the task or sends the answer. */
async function resolveReviewTask(req, res) {
  const task = await findTaskByRef(req.params.id);
  if (!task) { fail(res, 404, 'Task not found'); return null; }
  if (!canReviewTask(req.user, task)) { fail(res, 403, 'This task is outside your scope'); return null; }
  return task;
}

/** Resolves :ref for reads (reviewers and the assigned user). */
async function resolveViewTask(req, res) {
  const task = await findTaskByRef(req.params.id);
  if (!task) { fail(res, 404, 'Task not found'); return null; }
  if (!canViewTask(req.user, task)) { fail(res, 403, 'This task is outside your scope'); return null; }
  return task;
}

/** POST /api/tasks/:id/review/start (Officer, Supervisor). */
const reviewStartByRef = asyncHandler(async (req, res) => {
  const task = await resolveReviewTask(req, res);
  if (!task) return undefined;
  return runService(res, async () => {
    await startReview(task, req.user);
    return loadTaskView(task._id);
  }, 'Review started');
});

/** POST /api/tasks/:id/review/approve (Supervisor, not the submitter). */
const reviewApproveByRef = asyncHandler(async (req, res) => {
  const task = await resolveReviewTask(req, res);
  if (!task) return undefined;
  return runService(res, async () => {
    await approveReview(task, req.user, req.body || {});
    return loadTaskView(task._id);
  }, 'Review approved');
});

/** POST /api/tasks/:id/review/reject (Supervisor, not the submitter). */
const reviewRejectByRef = asyncHandler(async (req, res) => {
  const task = await resolveReviewTask(req, res);
  if (!task) return undefined;
  return runService(res, async () => {
    const { issue, correctiveAction } = await rejectReview(task, req.user, req.body || {});
    const view = await loadTaskView(task._id);
    return { ...view, issue, correctiveAction };
  }, 'Evidence returned for correction');
});

/**
 * Maps the contract body { remark, location: { lat, lng, accuracyM } } onto the fields the
 * evidence handler reads (remarks, lat, lng). Multipart clients send location as a JSON string.
 * Flat lat/lng/remarks still work. Returns an error message for a malformed location.
 */
function normaliseContractEvidenceBody(body = {}) {
  const out = { ...body };
  if (out.remark !== undefined && out.remarks === undefined) out.remarks = out.remark;
  let location = out.location;
  if (typeof location === 'string' && location.trim()) {
    try { location = JSON.parse(location); } catch { return { error: 'location must be a JSON object with lat and lng' }; }
  }
  if (location !== undefined && location !== null && location !== '') {
    if (typeof location !== 'object' || Array.isArray(location)) return { error: 'location must be a JSON object with lat and lng' };
    if (out.lat === undefined) out.lat = location.lat;
    if (out.lng === undefined) out.lng = location.lng;
  }
  return { body: out };
}

/**
 * POST /api/tasks/:id/evidence (Supervisor, Worker). `phase` is `initial`
 * (first capture, existing evidence rules) or `correction` (rework photo for the
 * open corrective action). Photo is `photo` (multipart).
 */
const submitTaskEvidence = asyncHandler(async (req, res) => {
  const task = await findTaskByRef(req.params.id);
  if (!task) { return fail(res, 404, 'Task not found'); }
  if (!canViewTask(req.user, task)) { return fail(res, 403, 'This task is outside your scope'); }
  const normalised = normaliseContractEvidenceBody(req.body);
  if (normalised.error) return fail(res, 422, normalised.error, [{ field: 'location', message: normalised.error }]);
  req.body = normalised.body;
  const phase = req.body?.phase === undefined || req.body?.phase === '' ? 'initial' : req.body.phase;
  if (!['initial', 'correction'].includes(phase)) { return fail(res, 422, 'phase must be initial or correction'); }
  if (phase === 'initial') {
    req.body.taskId = String(task._id);
    req.params.taskId = String(task._id);
    return submitEvidence(req, res);
  }
  try {
    const { evidence, correctiveAction, issue } = await submitCorrection(task, req.user, req.file, req.body || {});
    const view = await loadTaskView(task._id);
    return created(res, { ...view, evidence, correctiveAction, issue }, 'Correction evidence submitted for verification');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    throw err;
  }
});

/** GET /api/tasks/:id/evidence — evidence items with their phase. */
const listTaskEvidence = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  const rows = await Evidence.find({ task: task._id }).sort({ createdAt: 1 }).lean();
  return ok(res, rows.map((row) => ({ ...row, phase: row.purpose === 'corrective' ? 'correction' : 'initial' })), 'Evidence for task');
});

/** GET /api/tasks/:id/evidence-rules — rules from the task's pinned workflow version. */
const getTaskEvidenceRules = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  return runService(res, () => evidenceRulesFor(task), 'Evidence rules');
});

/** GET /api/tasks/:id/verification — what the verification screen needs, including why verify is blocked. */
const getVerification = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  return runService(res, () => verificationView(task, req.user), 'Verification');
});

/** POST /api/tasks/:id/verification/verify (Supervisor, not the submitter). */
const verifyByRef = asyncHandler(async (req, res) => {
  const task = await resolveReviewTask(req, res);
  if (!task) return undefined;
  return runService(res, async () => {
    const { issue, correctiveAction } = await verifyCorrection(task, req.user, req.body || {});
    return { ...(await loadTaskView(task._id)), issue, correctiveAction };
  }, 'Correction verified');
});

/** POST /api/tasks/:id/verification/reject (Supervisor, not the submitter). */
const verificationRejectByRef = asyncHandler(async (req, res) => {
  const task = await resolveReviewTask(req, res);
  if (!task) return undefined;
  return runService(res, async () => {
    const { issue, correctiveAction } = await rejectVerification(task, req.user, req.body || {});
    return { ...(await loadTaskView(task._id)), issue, correctiveAction };
  }, 'Correction returned for rework');
});

/** GET /api/tasks/:id/close-checklist (Officer, Admin). */
const getCloseChecklist = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  return runService(res, () => closeConditions(task), 'Close checklist');
});

/** POST /api/tasks/:id/close (Officer). Refused with CLOSE_BLOCKED until the checklist is met. */
const closeByRef = asyncHandler(async (req, res) => {
  const task = await resolveReviewTask(req, res);
  if (!task) return undefined;
  try {
    await closeTask(task, req.user, req.body || {});
    return ok(res, await loadTaskView(task._id), 'Task closed');
  } catch (err) {
    if (err.code === 'CLOSE_BLOCKED') return fail(res, err.status, err.message, [{ code: 'CLOSE_BLOCKED', conditions: err.conditions }]);
    if (err.status) return fail(res, err.status, err.message);
    throw err;
  }
});

/** GET /api/tasks/:id/closure-record (Officer, Admin, Supervisor in scope). */
const getClosureRecord = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  const record = await buildClosureRecord(await Task.findById(task._id).populate('scheme', 'code name').lean());
  return ok(res, record, 'Closure record');
});

/** GET /api/tasks/:id/closure-record.csv — blob download. */
const getClosureRecordCsv = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  const record = await buildClosureRecord(await Task.findById(task._id).populate('scheme', 'code name').lean());
  res.attachment(`${record.task.code}-closure-record.csv`);
  res.type('text/csv; charset=utf-8');
  return res.send(recordCsv(record));
});

/** GET /api/tasks/:id/closure-record.pdf — blob download. */
const getClosureRecordPdf = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  const record = await buildClosureRecord(await Task.findById(task._id).populate('scheme', 'code name').lean());
  res.attachment(`${record.task.code}-closure-record.pdf`);
  res.type('application/pdf');
  return res.send(recordPdf(record));
});

module.exports = {
  getCloseChecklist, closeByRef, getClosureRecord, getClosureRecordCsv, getClosureRecordPdf,
  getVerification, verifyByRef, verificationRejectByRef,
  reviewStartByRef, reviewApproveByRef, reviewRejectByRef, submitTaskEvidence, listTaskEvidence, getTaskEvidenceRules,
  loadTaskView, resolveReviewTask, resolveViewTask, runService,
};

'use strict';

const Task = require('../models/Task');
const { ok, fail, asyncHandler } = require('../utils/response');
const { findTaskByRef } = require('../services/taskLifecycle');
const { startReview, approveReview, rejectReview, canReviewTask } = require('../services/taskReview');

/** Runs a service call and maps its status-carrying errors to HTTP answers. */
async function runService(res, work, message) {
  try {
    const result = await work();
    return ok(res, result, message);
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

module.exports = { reviewStartByRef, reviewApproveByRef, reviewRejectByRef, loadTaskView, resolveReviewTask, runService };

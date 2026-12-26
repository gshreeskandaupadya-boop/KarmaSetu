'use strict';

/**
 * Contract §4 review, correction, verification and closure.
 *
 * Task `status` stays coarse (assigned, in_progress, evidence_submitted,
 * validated, closed). The workflow stage key says where the task is:
 *   evidence    capture and correction work (status in_progress)
 *   validation  review and verification (status evidence_submitted / validated)
 *   complete    closed (status closed)
 * These keys exist in every seeded scheme workflow, so the contract routes
 * work with each pinned workflow version without new configuration.
 *
 * Reviewer scope: a reviewer must not be the person who submitted the evidence,
 * and the evidence can only come from the assigned user. So reviewers are
 * matched by scheme and jurisdiction (Supervisor) rather than by assignment.
 * Read scope for other routes is unchanged.
 */
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const { logAudit } = require('../utils/audit');
const { getPinnedWorkflow } = require('./workflowEngine');
const { TaskLifecycleError } = require('./taskLifecycle');
const { canAccessTask, sameJurisdiction, schemeIds } = require('../middleware/scope');

const STAGES = { evidence: 'evidence', validation: 'validation', complete: 'complete' };

/** Reviewer scope: Admin all; Supervisor by scheme and jurisdiction; others by standard scope. */
function canReviewTask(user, task) {
  if (!user || !task) return false;
  if (user.role === 'Admin') return true;
  if (user.role !== 'Supervisor') return canAccessTask(user, task);
  const granted = schemeIds(user).map(String);
  return granted.includes(String(task.scheme?._id || task.scheme || '')) && sameJurisdiction(user, task.jurisdiction || {});
}

async function stageFor(task, key) {
  const workflow = await getPinnedWorkflow(task);
  const stage = (workflow.stages || []).find((item) => item.key === key);
  if (!stage) throw new TaskLifecycleError(`The pinned workflow has no "${key}" stage`, 409);
  return { workflow, stage };
}

function moveTask(task, { status, stage, actor, note = '' }) {
  task.status = status;
  task.currentStage = { key: stage.key, label: stage.label };
  task.statusHistory.push({ status, stageKey: stage.key, by: actor._id, note: String(note || '').trim().slice(0, 300) });
}

function assertNotSelf(actor, evidence) {
  if (evidence && String(evidence.submittedBy) === String(actor._id)) {
    throw new TaskLifecycleError('You cannot review evidence that you submitted', 403);
  }
}

async function latestEvidence(task) {
  return Evidence.findOne({ task: task._id }).sort({ createdAt: -1 }).lean();
}

/** POST /tasks/:ref/review/start — the reviewer opens review of submitted evidence. */
async function startReview(task, actor) {
  if (task.status !== 'evidence_submitted') throw new TaskLifecycleError('Review can only start after evidence is submitted', 409);
  if (task.currentStage?.key === STAGES.validation) throw new TaskLifecycleError('Review has already started', 409);
  if (!canReviewTask(actor, task)) throw new TaskLifecycleError('This task is outside your review scope', 403);
  const { stage } = await stageFor(task, STAGES.validation);
  moveTask(task, { status: 'evidence_submitted', stage, actor, note: 'Review started' });
  await task.save();
  await logAudit('task.review.start', 'Task', task._id, { code: task.code, stage: stage.key }, actor);
  return task;
}

/**
 * Checks arrive as an array or a map of booleans. Every item must be true, and
 * there must be at least one item, so an empty confirmation never passes.
 */
function allChecksConfirmed(checks) {
  let values;
  if (Array.isArray(checks)) values = checks;
  else if (checks && typeof checks === 'object') values = Object.values(checks);
  else throw new TaskLifecycleError('checks must confirm each review item', 422);
  if (!values.length) throw new TaskLifecycleError('checks must confirm each review item', 422);
  return values.every((value) => value === true);
}

/** POST /tasks/:ref/review/approve — a non-self Supervisor confirms the submitted evidence. */
async function approveReview(task, actor, { checks, note = '' } = {}) {
  if (task.status !== 'evidence_submitted' || task.currentStage?.key !== STAGES.validation) {
    throw new TaskLifecycleError('Start the review before approving it', 409);
  }
  if (!canReviewTask(actor, task)) throw new TaskLifecycleError('This task is outside your review scope', 403);
  const evidence = await latestEvidence(task);
  if (!evidence) throw new TaskLifecycleError('There is no evidence to review', 409);
  assertNotSelf(actor, evidence);
  if (!allChecksConfirmed(checks)) throw new TaskLifecycleError('Every review check must be confirmed before approval', 422);
  const trimmedNote = String(note || '').trim().slice(0, 1000);

  const reviewAt = new Date();
  const reviewed = await Evidence.findOneAndUpdate(
    { _id: evidence._id, status: 'submitted' },
    { $set: { status: 'validated', verifiedBy: actor._id, verifiedAt: reviewAt }, $push: { reviewHistory: { action: 'validated', by: actor._id, at: reviewAt, reason: trimmedNote } } },
    { new: true }
  );
  if (!reviewed) throw new TaskLifecycleError('This evidence has already been reviewed', 409);

  const { stage } = await stageFor(task, STAGES.validation);
  moveTask(task, { status: 'validated', stage, actor, note: trimmedNote ? `Review approved: ${trimmedNote}` : 'Review approved' });
  task.verificationPassed = true;
  await task.save();
  await logAudit('task.review.approve', 'Task', task._id, { code: task.code, evidence: String(evidence._id) }, actor);
  return task;
}

module.exports = { STAGES, canReviewTask, stageFor, moveTask, assertNotSelf, latestEvidence, startReview, allChecksConfirmed, approveReview };

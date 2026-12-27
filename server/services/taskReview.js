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
 * Reviewer scope follows the same reporting chain as task reads. A reviewer
 * must not be the person who submitted the evidence, and evidence can only
 * come from the assigned user. Jurisdiction alone never grants review access.
 */
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const Issue = require('../models/Issue');
const CorrectiveAction = require('../models/CorrectiveAction');
const Counter = require('../models/Counter');
const { correctiveActionCode } = require('./referenceCodes');
const User = require('../models/User');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const mongoose = require('mongoose');
const { notifyUser, notifyRoleInScope } = require('./notificationService');
const { normalizeHash, findClosestDuplicate } = require('../utils/perceptualHash');
const { logAudit } = require('../utils/audit');
const { getPinnedWorkflow } = require('./workflowEngine');
const { TaskLifecycleError } = require('./taskLifecycle');
const { canAccessTask, sameJurisdiction } = require('../middleware/scope');
const { canAssignUser } = require('../utils/hierarchy');
const { hasValidImageSignature } = require('../controllers/evidence.controller');
const { savePhoto, deletePhoto } = require('./photoStore');

const CORRECTION_HOURS_DEFAULT = 72;
const CORRECTION_HOURS_MAX = 720;
const ISSUE_CODE_BASE = 1000;
const CORRECTION_ASSIGNEE_ROLES = ['Worker', 'Supervisor'];

const STAGES = { evidence: 'evidence', validation: 'validation', complete: 'complete' };

/** Reviewer scope is the reporting-chain scope, never village-wide access. */
function canReviewTask(user, task) {
  return canAccessTask(user, task);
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

/** Assignee for correction: active Worker or Supervisor in the task scheme and jurisdiction. */
async function resolveCorrectionAssignee(task, assigneeId, actor) {
  if (!assigneeId) {
    const current = await User.findById(task.assignedTo);
    return current || null;
  }
  if (!mongoose.isValidObjectId(assigneeId)) throw new TaskLifecycleError('assigneeId must be a valid user id', 422);
  const user = await User.findById(assigneeId);
  if (!user || !user.isActive || !CORRECTION_ASSIGNEE_ROLES.includes(user.role)) {
    throw new TaskLifecycleError('Correction must be assigned to an active Worker or Supervisor', 422);
  }
  if (!user.schemes?.some((id) => String(id) === String(task.scheme))) throw new TaskLifecycleError('Assignee is not enabled for this task scheme', 422);
  if (!sameJurisdiction(user, task.jurisdiction || {})) throw new TaskLifecycleError('Assignee must cover the task jurisdiction', 422);
  if (actor && assigneeId) {
    const allUsers = await User.find({}).select('name role reportsTo reportsToName reportsToRole employeeId schemes jurisdiction isActive').lean();
    if (!canAssignUser(actor, user, allUsers)) throw new TaskLifecycleError('Correction assignee is outside your reporting team', 403);
  }
  return user;
}

/**
 * POST /tasks/:ref/review/reject — the reviewer returns evidence for correction.
 * Creates an issue (ISS-####) and a corrective action (assigned, with deadline),
 * marks the original evidence rejected, and moves the task to correction.
 */
async function rejectReview(task, actor, body = {}) {
  if (task.status !== 'evidence_submitted' || task.currentStage?.key !== STAGES.validation) {
    throw new TaskLifecycleError('Start the review before rejecting it', 409);
  }
  if (!canReviewTask(actor, task)) throw new TaskLifecycleError('This task is outside your review scope', 403);
  const evidence = await latestEvidence(task);
  if (!evidence) throw new TaskLifecycleError('There is no evidence to review', 409);
  assertNotSelf(actor, evidence);

  const reason = String(body.reason || '').trim().slice(0, 2000);
  if (reason.replace(/\s/g, '').length < 3) throw new TaskLifecycleError('A rejection reason of at least 3 characters is required', 422);
  const severity = body.severity === undefined ? 'medium' : body.severity;
  if (!Issue.ISSUE_SEVERITIES.includes(severity)) throw new TaskLifecycleError('Unknown issue severity', 422);
  if (body.category !== undefined && body.category !== null && body.category !== '' && !Issue.ISSUE_TYPES.includes(body.category)) {
    throw new TaskLifecycleError('Unknown issue category', 422);
  }
  const type = body.category ? body.category : 'validation_failed';
  const hours = body.hours === undefined ? CORRECTION_HOURS_DEFAULT : Number(body.hours);
  if (!Number.isFinite(hours) || hours < 1 || hours > CORRECTION_HOURS_MAX) throw new TaskLifecycleError(`hours must be between 1 and ${CORRECTION_HOURS_MAX}`, 422);
  const assignee = await resolveCorrectionAssignee(task, body.assigneeId, actor);
  if (!assignee) throw new TaskLifecycleError('The correction assignee was not found', 422);

  const { workflow, stage } = await stageFor(task, STAGES.evidence);
  assertIssueTransition(workflow, 'new', 'open');
  assertIssueTransition(workflow, 'open', 'corrective_action');
  const reviewAt = new Date();
  const rejected = await Evidence.findOneAndUpdate(
    { _id: evidence._id, status: 'submitted' },
    { $set: { status: 'rejected', rejectionReason: reason, verifiedBy: actor._id, verifiedAt: reviewAt }, $push: { reviewHistory: { action: 'rejected', by: actor._id, at: reviewAt, reason } } },
    { new: true }
  );
  if (!rejected) throw new TaskLifecycleError('This evidence has already been reviewed', 409);

  const counter = await Counter.next('issue-code');
  const issue = await Issue.create({
    task: task._id,
    workflow: workflow._id,
    workflowVersion: workflow.version,
    raisedBy: actor._id,
    referenceNumber: `ISS-${ISSUE_CODE_BASE + counter}`,
    type,
    severity,
    description: reason,
    status: 'corrective_action',
    timeline: [
      { status: 'open', by: actor._id, note: 'Raised on review rejection' },
      { status: 'corrective_action', by: actor._id, note: reason },
    ],
  });
  const correctiveAction = await CorrectiveAction.create({
    code: await correctiveActionCode(),
    issue: issue._id,
    assignedTo: assignee._id,
    assignedBy: actor._id,
    description: reason,
    deadline: new Date(Date.now() + hours * 3600000),
    status: 'assigned',
    history: [{ status: 'assigned', by: actor._id, note: 'Correction requested on review' }],
  });

  // The correction assignee takes the task, so the normal assignee rules govern their evidence.
  if (String(assignee._id) !== String(task.assignedTo)) {
    task.assignedTo = assignee._id;
    task.assignedBy = actor._id;
    task.assignmentHistory.push({ assignedTo: assignee._id, assignedBy: actor._id, note: `Correction: ${reason}`.slice(0, 500) });
    task.markModified('assignmentHistory');
  }
  task.verificationPassed = false;
  moveTask(task, { status: 'in_progress', stage, actor, note: `Review rejected: ${reason}` });
  await task.save();
  await logAudit('task.review.reject', 'Task', task._id, { code: task.code, issue: issue.referenceNumber, correctiveAction: String(correctiveAction._id), assignedTo: String(assignee._id), deadline: correctiveAction.deadline }, actor);
  await notifyUser(assignee._id, { type: 'corrective_action', title: 'Correction required', message: reason.slice(0, 180), entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `correction:${correctiveAction._id}` });
  return { task, issue, correctiveAction };
}

/**
 * Contract routes move issues through the same states as the legacy routes, but
 * they check that the edge is configured in the task's pinned workflow version.
 * Role rules come from the route gate, not from issueTransitions, because the
 * contract gives these steps to supervisors.
 */
function assertIssueTransition(workflow, from, to) {
  const edge = (workflow.issueTransitions || []).find((item) => item.from === from && item.to === to);
  if (!edge) throw new TaskLifecycleError(`Issue transition ${from} → ${to} is not configured in workflow version ${workflow.version}`, 409);
  return edge;
}

/** Latest corrective action on the task that is still waiting for evidence. */
async function openCorrectiveAction(task) {
  const issueIds = await Issue.find({ task: task._id, status: 'corrective_action' }).distinct('_id');
  if (!issueIds.length) return null;
  return CorrectiveAction.findOne({ issue: { $in: issueIds }, status: { $in: ['assigned', 'rejected'] } }).sort({ createdAt: -1 });
}

/** Parse a coordinate pair; both must be valid numbers inside the coordinate range. */
function parseCoordinates(lat, lng) {
  if (lat === undefined || lat === '' || lng === undefined || lng === '') return null;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum) || latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) return null;
  return { lat: latNum, lng: lngNum };
}

/**
 * POST /tasks/:ref/evidence with phase=correction. The assigned user attaches the
 * photo to the open corrective action. The action is submitted, the issue moves to
 * verification, and the task returns to review. The photo is removed if the request fails.
 */
async function submitCorrection(task, actor, file, body = {}) {
  let stored = false;
  let photoId = null;
  try {
    if (String(task.assignedTo) !== String(actor._id)) throw new TaskLifecycleError('Only the assigned user can submit correction evidence', 403);
    if (task.status !== 'in_progress' || task.currentStage?.key !== STAGES.evidence) {
      throw new TaskLifecycleError('No correction is waiting for evidence on this task', 409);
    }
    const action = await openCorrectiveAction(task);
    if (!action) throw new TaskLifecycleError('No corrective action is waiting for evidence', 409);
    if (!file) throw new TaskLifecycleError('A correction photo is required', 422);
    if (!(await hasValidImageSignature(file))) throw new TaskLifecycleError('Photo content does not match a supported JPG or PNG image', 422);

    const workflow = await getPinnedWorkflow(task);
    assertIssueTransition(workflow, 'corrective_action', 'verification');
    const rules = workflow.evidenceRequirements || {};
    const location = parseCoordinates(body.lat, body.lng);
    if (rules.geoTag && !location) throw new TaskLifecycleError('Valid latitude and longitude are required for correction evidence', 422);
    const remark = String(body.remarks ?? body.remark ?? '').trim().slice(0, 1000);
    if (rules.remarks && !remark) throw new TaskLifecycleError('Remarks are required for correction evidence', 422);
    const capturedAt = body.capturedAt ? new Date(body.capturedAt) : new Date();
    if (Number.isNaN(capturedAt.getTime())) throw new TaskLifecycleError('Invalid capture timestamp', 422);

    const normalizedHash = normalizeHash(body.perceptualHash);
    let possibleDuplicateOf = null;
    let duplicateDistance = null;
    if (normalizedHash) {
      const prior = await Evidence.find({ task: task._id, perceptualHash: { $ne: '' } }).select('perceptualHash').limit(50).lean();
      const match = findClosestDuplicate(normalizedHash, prior.map((row) => ({ id: row._id, hash: row.perceptualHash })));
      if (match) { possibleDuplicateOf = match.id; duplicateDistance = match.distance; }
    }

    const evidenceId = new mongoose.Types.ObjectId();
    photoId = await savePhoto(file.buffer, { filename: file.originalname, contentType: file.mimetype });
    const evidence = await Evidence.create({
      _id: evidenceId,
      task: task._id,
      submittedBy: actor._id,
      photoPath: `/api/evidence/file/${evidenceId}`,
      storageKey: String(photoId),
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      lat: location ? location.lat : task.worksite.lat,
      lng: location ? location.lng : task.worksite.lng,
      capturedAt,
      remarks: remark,
      geoSource: location ? 'browser' : 'worksite',
      purpose: 'corrective',
      issue: action.issue,
      perceptualHash: normalizedHash,
      possibleDuplicateOf,
      duplicateDistance,
    });
    stored = true;
    const submittedAt = new Date();
    const submitted = await CorrectiveAction.findOneAndUpdate(
      { _id: action._id, status: { $in: ['assigned', 'rejected'] } },
      { $set: { status: 'submitted', evidence: evidence._id, progressNote: remark, submittedAt }, $push: { history: { status: 'submitted', by: actor._id, note: remark || 'Correction evidence submitted', at: submittedAt } } },
      { new: true }
    );
    if (!submitted) {
      await Evidence.deleteOne({ _id: evidence._id });
      await deletePhoto(photoId);
      throw new TaskLifecycleError('This corrective action has already been submitted', 409);
    }
    const issue = await Issue.findById(action.issue);
    issue.status = 'verification';
    issue.timeline.push({ status: 'verification', by: actor._id, note: 'Correction submitted for verification' });
    await issue.save();

    const { stage } = await stageFor(task, STAGES.validation);
    moveTask(task, { status: 'evidence_submitted', stage, actor, note: 'Correction submitted' });
    await task.save();
    await logAudit('task.correction.submit', 'Task', task._id, { code: task.code, issue: issue.referenceNumber, correctiveAction: String(action._id), evidence: String(evidence._id) }, actor);
    await notifyRoleInScope({ role: 'Supervisor', schemes: [task.scheme], jurisdiction: task.jurisdiction, task, notification: { type: 'verification', title: 'Correction ready for verification', message: issue.referenceNumber, entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `verification:${action._id}:${submittedAt.getTime()}` } });
    return { evidence, correctiveAction: submitted, issue };
  } catch (err) {
    if (!stored && photoId) await deletePhoto(photoId);
    throw err;
  }
}

/** The evidence rules a worker sees, read from the task's pinned workflow version. */
async function evidenceRulesFor(task) {
  const workflow = await getPinnedWorkflow(task);
  const rules = workflow.evidenceRequirements || {};
  return {
    minPhotos: typeof rules.minPhotos === 'number' ? rules.minPhotos : (rules.photo ? 1 : 0),
    requireLocation: Boolean(rules.geoTag),
    requireRemark: Boolean(rules.remarks),
    maxSizeMb: Number(rules.maxPhotoMb) || 5,
    allowedFormats: rules.allowedFormats?.length ? rules.allowedFormats : ['jpg', 'jpeg', 'png'],
  };
}

/** Viewing scope: anyone who can review the task, or who is assigned to it. */
function canViewTask(user, task) {
  return canReviewTask(user, task) || canAccessTask(user, task);
}

/** The correction under verification: the latest corrective action on the task, with its issue and evidence. */
async function correctionUnderReview(task) {
  const issueIds = await Issue.find({ task: task._id }).distinct('_id');
  if (!issueIds.length) return { action: null, issue: null };
  const action = await CorrectiveAction.findOne({ issue: { $in: issueIds } }).sort({ createdAt: -1 });
  if (!action) return { action: null, issue: null };
  const issue = await Issue.findById(action.issue);
  return { action, issue };
}

async function countOtherOpenIssues(task, excludeIssueId) {
  const filter = { task: task._id, status: { $ne: 'closed' } };
  if (excludeIssueId) filter._id = { $ne: excludeIssueId };
  return Issue.countDocuments(filter);
}

/**
 * GET /tasks/:ref/verification. Read view for the verification screen; it reports
 * what blocks verification instead of failing, so the screen can explain it.
 */
async function verificationView(task, actor) {
  const { action, issue } = await correctionUnderReview(task);
  const beforeEvidence = await Evidence.findOne({ task: task._id, purpose: 'original' }).lean();
  const afterEvidence = action?.evidence ? await Evidence.findById(action.evidence).lean() : null;
  const otherOpenIssues = await countOtherOpenIssues(task, issue?._id);
  const isSelf = Boolean(afterEvidence && String(afterEvidence.submittedBy) === String(actor._id));
  let blockedReason = null;
  if (!action) blockedReason = 'No correction has been submitted for this task';
  else if (action.status !== 'submitted') blockedReason = 'The correction has not been submitted for verification';
  else if (task.status !== 'evidence_submitted' || task.currentStage?.key !== STAGES.validation) blockedReason = 'The task is not awaiting verification';
  else if (actor.role !== 'Supervisor') blockedReason = 'Only a supervisor can verify a correction';
  else if (!canReviewTask(actor, task)) blockedReason = 'This task is outside your review scope';
  else if (isSelf) blockedReason = 'You submitted this correction, so another supervisor must verify it';
  else if (otherOpenIssues > 0) blockedReason = 'Another open issue exists on this task';
  return {
    task: task.toObject ? task.toObject() : task,
    correctiveAction: action,
    issue,
    beforeEvidence,
    afterEvidence,
    otherOpenIssues,
    isSelf,
    canVerify: blockedReason === null,
    blockedReason,
    evidenceRules: await evidenceRulesFor(task),
  };
}

/** Shared guards for verify and reject: a non-self supervisor, with a submitted correction. */
async function verificationGuards(task, actor) {
  if (!canReviewTask(actor, task)) throw new TaskLifecycleError('This task is outside your review scope', 403);
  if (task.status !== 'evidence_submitted' || task.currentStage?.key !== STAGES.validation) {
    throw new TaskLifecycleError('The task is not awaiting verification', 409);
  }
  const { action, issue } = await correctionUnderReview(task);
  if (!action || action.status !== 'submitted' || !issue) throw new TaskLifecycleError('The correction has not been submitted for verification', 409);
  const evidence = action.evidence ? await Evidence.findById(action.evidence).lean() : null;
  assertNotSelf(actor, evidence);
  return { action, issue, evidence };
}

/**
 * POST /tasks/:ref/verification/verify. All three checks must be confirmed and no
 * other issue may be open. The corrective action is verified, the issue closes, and
 * the task keeps verificationPassed for the officer's closure.
 */
async function verifyCorrection(task, actor, { checks, note = '' } = {}) {
  const { action, issue, evidence } = await verificationGuards(task, actor);
  if (!checks || typeof checks !== 'object' || Array.isArray(checks)) throw new TaskLifecycleError('checks must confirm defectFixed, evidencePresent and noOtherOpenIssue', 422);
  const required = ['defectFixed', 'evidencePresent', 'noOtherOpenIssue'];
  if (!required.every((key) => checks[key] === true)) throw new TaskLifecycleError('Every verification check must be confirmed', 422);
  const otherOpen = await countOtherOpenIssues(task, issue._id);
  if (otherOpen > 0) throw new TaskLifecycleError('Another open issue exists on this task, so the correction cannot be verified', 422);
  assertIssueTransition(await getPinnedWorkflow(task), 'verification', 'closed');
  const trimmedNote = String(note || '').trim().slice(0, 1000);
  const verifiedAt = new Date();

  const verified = await CorrectiveAction.findOneAndUpdate(
    { _id: action._id, status: 'submitted' },
    { $set: { status: 'verified', verifiedBy: actor._id, verifiedAt, verificationNote: trimmedNote }, $push: { history: { status: 'verified', by: actor._id, note: trimmedNote || 'Correction verified', at: verifiedAt } } },
    { new: true }
  );
  if (!verified) throw new TaskLifecycleError('This correction has already been decided', 409);
  if (evidence) {
    await Evidence.updateOne({ _id: evidence._id, status: 'submitted' }, { $set: { status: 'validated', verifiedBy: actor._id, verifiedAt }, $push: { reviewHistory: { action: 'validated', by: actor._id, at: verifiedAt, reason: trimmedNote } } });
  }
  issue.status = 'closed';
  issue.closedAt = verifiedAt;
  issue.closedBy = actor._id;
  issue.verificationNote = trimmedNote;
  issue.timeline.push({ status: 'closed', by: actor._id, note: trimmedNote || 'Correction verified' });
  await issue.save();

  const { stage } = await stageFor(task, STAGES.validation);
  moveTask(task, { status: 'validated', stage, actor, note: trimmedNote ? `Correction verified: ${trimmedNote}` : 'Correction verified' });
  task.verificationPassed = true;
  await task.save();
  await logAudit('task.verification.verify', 'Task', task._id, { code: task.code, issue: issue.referenceNumber, correctiveAction: String(action._id) }, actor);
  await notifyUser(action.assignedTo, { type: 'closure', title: 'Correction verified', message: issue.referenceNumber, entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `verified:${action._id}` });
  return { task, issue, correctiveAction: verified };
}

/**
 * POST /tasks/:ref/verification/reject. The correction goes back to the assignee:
 * the action is reopened, the issue returns to corrective action, and the task returns to correction.
 */
async function rejectVerification(task, actor, body = {}) {
  const { action, issue, evidence } = await verificationGuards(task, actor);
  const reason = String(body.reason || '').trim().slice(0, 2000);
  if (reason.replace(/\s/g, '').length < 3) throw new TaskLifecycleError('A rejection reason of at least 3 characters is required', 422);
  assertIssueTransition(await getPinnedWorkflow(task), 'verification', 'corrective_action');
  const rejectedAt = new Date();

  const reopened = await CorrectiveAction.findOneAndUpdate(
    { _id: action._id, status: 'submitted' },
    { $set: { status: 'assigned', verificationNote: reason }, $push: { history: { status: 'assigned', by: actor._id, note: `Verification rejected: ${reason}`, at: rejectedAt } } },
    { new: true }
  );
  if (!reopened) throw new TaskLifecycleError('This correction has already been decided', 409);
  if (evidence) {
    await Evidence.updateOne({ _id: evidence._id, status: 'submitted' }, { $set: { status: 'rejected', rejectionReason: reason, verifiedBy: actor._id, verifiedAt: rejectedAt }, $push: { reviewHistory: { action: 'rejected', by: actor._id, at: rejectedAt, reason } } });
  }
  issue.status = 'corrective_action';
  issue.timeline.push({ status: 'corrective_action', by: actor._id, note: `Verification rejected: ${reason}` });
  await issue.save();

  const { stage } = await stageFor(task, STAGES.evidence);
  moveTask(task, { status: 'in_progress', stage, actor, note: `Verification rejected: ${reason}` });
  task.verificationPassed = false;
  await task.save();
  await logAudit('task.verification.reject', 'Task', task._id, { code: task.code, issue: issue.referenceNumber, correctiveAction: String(action._id) }, actor);
  await notifyUser(action.assignedTo, { type: 'corrective_action', title: 'Correction returned', message: reason.slice(0, 180), entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `verification-rejected:${action._id}:${rejectedAt.getTime()}` });
  return { task, issue, correctiveAction: reopened };
}

module.exports = { verificationView, verifyCorrection, rejectVerification, correctionUnderReview, submitCorrection, evidenceRulesFor, canViewTask, openCorrectiveAction, parseCoordinates, STAGES, canReviewTask, stageFor, moveTask, assertNotSelf, latestEvidence, startReview, allChecksConfirmed, approveReview, rejectReview, resolveCorrectionAssignee };

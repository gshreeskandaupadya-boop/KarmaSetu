const mongoose = require('mongoose');
const Issue = require('../models/Issue');
const Task = require('../models/Task');
const User = require('../models/User');
const Evidence = require('../models/Evidence');
const CorrectiveAction = require('../models/CorrectiveAction');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { canAccessTask, taskScopeFilter, sameJurisdiction, schemeIds } = require('../middleware/scope');
const { logAudit } = require('../utils/audit');
const { notifyUser, notifyRoleInScope } = require('../services/notificationService');
const { resolveNextTransition, resolveIssueTransition } = require('../services/workflowEngine');
const { issueReference, correctiveActionCode } = require('../services/referenceCodes');

function scopedTaskQuery(user) {
  return taskScopeFilter(user);
}

/** Issue by contract reference (ISS-…, GR-…, or the legacy KS-…) or by record id. */
async function findIssueByRef(ref) {
  const value = String(ref || '').trim();
  if (/^[a-f\d]{24}$/i.test(value)) return Issue.findById(value);
  if (!value || value.length > 64) return null;
  return Issue.findOne({ referenceNumber: value });
}

function parseFutureDeadline(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return null;
  return date;
}

async function loadScopedIssue(ref, user) {
  const issue = await findIssueByRef(ref);
  if (!issue) return { error: [404, 'Issue not found'] };
  const task = await Task.findById(issue.task);
  if (!task) return { error: [404, 'Issue task not found'] };
  if (!canAccessTask(user, task)) return { error: [403, 'This issue is outside your scope'] };
  return { issue, task };
}

function isEligibleIssueAssignee(user, task, actor, users = []) {
  if (!user?.isActive || !['Officer', 'Admin'].includes(user.role)) return false;
  if (user.role === 'Admin') return actor?.role === 'Admin';
  return canAccessTask(user, task, users);
}

async function transitionIssue(issue, task, status, actor, note = '') {
  const workflowId = issue.workflow || task.workflow;
  const version = issue.workflowVersion || task.workflowVersion;
  const workflow = workflowId ? await WorkflowDefinition.findById(workflowId).lean() : null;
  if (!workflow || Number(workflow.version) !== Number(version)) {
    const error = new Error('The workflow version pinned to this issue is unavailable'); error.status = 409; throw error;
  }
  resolveIssueTransition(workflow, { from: issue.status || 'new', to: status, role: actor.role, note });
  issue.status = status;
  issue.timeline.push({ status, by: actor._id, note: String(note || '').slice(0, 1000) });
}

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const listIssues = asyncHandler(async (req, res) => {
  const taskFilter = scopedTaskQuery(req.user);
  const taskIds = await Task.find(taskFilter).distinct('_id');
  const filter = { task: { $in: taskIds } };
  if (req.query.status) {
    if (!Issue.ISSUE_STATUS.includes(req.query.status)) return fail(res, 422, 'Unknown issue status');
    filter.status = req.query.status;
  }
  if (req.query.severity) {
    if (!Issue.ISSUE_SEVERITIES.includes(req.query.severity)) return fail(res, 422, 'Unknown issue severity');
    filter.severity = req.query.severity;
  }
  if (req.query.type === 'issue') {
    filter.type = { $ne: 'grievance' };
  } else if (req.query.type) {
    if (!Issue.ISSUE_TYPES.includes(req.query.type)) return fail(res, 422, 'Unknown issue category');
    filter.type = req.query.type;
  }

  const query = String(req.query.q || '').trim().slice(0, 100);
  if (query) {
    const pattern = new RegExp(escapeRegex(query), 'i');
    const matchingTaskIds = await Task.find({ ...taskFilter, title: pattern }).distinct('_id');
    filter.$or = [
      { referenceNumber: pattern },
      { description: pattern },
      { type: pattern },
      { task: { $in: matchingTaskIds } },
    ];
  }

  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 100000);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  const [items, total] = await Promise.all([
    Issue.find(filter).populate({ path: 'task', select: 'title scheme worksite jurisdiction assignedTo status', populate: [{ path: 'scheme', select: 'code name' }, { path: 'assignedTo', select: 'name role' }] }).populate('raisedBy', 'name role').populate('routedTo', 'name role').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Issue.countDocuments(filter),
  ]);
  return ok(res, { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }, 'Issues');
});

const getIssue = asyncHandler(async (req, res) => {
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  const [task, actions, issue] = await Promise.all([
    Task.findById(found.task._id).populate('scheme', 'code name').populate('assignedTo', 'name role jurisdiction').lean(),
    CorrectiveAction.find({ issue: found.issue._id }).populate('assignedTo', 'name role').sort({ createdAt: -1 }).lean(),
    Issue.findById(found.issue._id).populate('routedTo', 'name role').populate('raisedBy', 'name role').lean(),
  ]);
  const latest = actions[0] || null;
  const [beforeEvidence, afterEvidence] = await Promise.all([
    Evidence.findOne({ task: found.task._id, purpose: 'original' }).sort({ createdAt: 1 }).lean(),
    latest?.evidence ? Evidence.findById(latest.evidence).lean() : null,
  ]);
  const comments = (issue.timeline || [])
    .filter((entry) => String(entry.note || '').startsWith('Comment: '))
    .map((entry) => ({ at: entry.at || null, by: entry.by || null, text: String(entry.note).slice('Comment: '.length) }));
  return ok(res, {
    issue, task, correctiveActions: actions, correctiveAction: latest, beforeEvidence, afterEvidence, comments,
    canManage: ['Officer', 'Admin'].includes(req.user.role),
  }, 'Issue detail');
});

const getIssueAssignees = asyncHandler(async (req, res) => {
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  if (!['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'Only an officer or administrator may assign issues');
  const [candidates, allUsers] = await Promise.all([
    User.find({ isActive: true, role: { $in: ['Officer', 'Admin'] } })
      .select('name role isActive schemes jurisdiction reportsTo reportsToName reportsToRole')
      .sort({ name: 1 }).limit(500).lean(),
    User.find({}).select('name role isActive schemes jurisdiction reportsTo reportsToName reportsToRole employeeId').lean(),
  ]);
  const eligible = candidates.filter((user) => isEligibleIssueAssignee(user, found.task, req.user, allUsers))
    .map(({ _id, name, role }) => ({ _id, name, role }));
  return ok(res, eligible, 'Eligible issue assignees');
});

async function applyIssueAssignment(req, res, { deadline = null, note = '' } = {}) {
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  if (!['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'Only an officer or administrator may assign issues');
  if (found.issue.status === 'closed') return fail(res, 409, 'Closed issues cannot be reassigned');
  const recipientId = String(req.body?.assigneeId || '');
  if (!mongoose.isValidObjectId(recipientId)) return fail(res, 422, 'A valid assigneeId is required');
  const recipient = await User.findById(recipientId).select('name role isActive schemes jurisdiction reportsTo reportsToName reportsToRole');
  const allUsers = await User.find({}).select('name role isActive schemes jurisdiction reportsTo reportsToName reportsToRole employeeId').lean();
  if (!isEligibleIssueAssignee(recipient, found.task, req.user, allUsers)) return fail(res, 422, 'Assignee must be active and authorized for the issue reporting chain');
  const previousRecipient = found.issue.routedTo;
  if (String(previousRecipient || '') === String(recipient._id)) return fail(res, 409, 'Issue is already assigned to this user');
  found.issue.routedTo = recipient._id;
  found.issue.routedToRole = recipient.role;
  if (deadline) found.issue.slaDueAt = deadline;
  const assignNote = `Assigned to ${recipient.name}${deadline ? ` (due ${deadline.toISOString()})` : ''}${note ? `: ${note}` : ''}`;
  found.issue.timeline.push({ status: found.issue.status, by: req.user._id, note: assignNote.slice(0, 1000) });
  await found.issue.save();
  await logAudit('issue.assign', 'Issue', found.issue._id, { from: previousRecipient ? String(previousRecipient) : '', to: String(recipient._id), role: recipient.role }, req.user);
  const assignmentKey = `issue-assignment:${found.issue._id}:${found.issue.updatedAt?.getTime() || Date.now()}`;
  await notifyUser(recipient._id, { type: 'issue', title: 'Issue assigned to you', message: found.issue.referenceNumber || found.issue.description, entityType: 'Issue', entityId: found.issue._id, link: `/issues/${found.issue._id}`, dedupeKey: assignmentKey });
  if (previousRecipient && String(previousRecipient) !== String(recipient._id)) {
    await notifyUser(previousRecipient, { type: 'issue', title: 'Issue reassigned', message: found.issue.referenceNumber || found.issue.description, entityType: 'Issue', entityId: found.issue._id, link: `/issues/${found.issue._id}`, dedupeKey: `${assignmentKey}:previous` });
  }
  return ok(res, { issue: found.issue, assignee: { _id: recipient._id, name: recipient.name, role: recipient.role } }, 'Issue assigned');
}

const assignIssue = asyncHandler((req, res) => applyIssueAssignment(req, res));

/** POST /api/issues/:ref/reassign — assignee and a required future deadline (sets the issue SLA due date). */
const reassignIssue = asyncHandler(async (req, res) => {
  const deadline = parseFutureDeadline(req.body?.deadlineAt);
  if (!deadline) return fail(res, 422, 'deadlineAt must be a valid future ISO timestamp');
  const note = String(req.body?.note || '').trim().slice(0, 500);
  return applyIssueAssignment(req, res, { deadline, note });
});

const createIssue = asyncHandler(async (req, res) => {
  // Contract shape: { taskId, reason, category?, severity? }. The older { description, type } shape is still accepted.
  const { taskId, evidenceId, grievance = false } = req.body || {};
  const type = req.body?.category || req.body?.type || 'other';
  const severity = req.body?.severity || 'medium';
  const description = req.body?.reason ?? req.body?.description;
  if (!mongoose.isValidObjectId(taskId)) return fail(res, 422, 'A valid taskId is required');
  if (!Issue.ISSUE_TYPES.includes(grievance ? 'grievance' : type)) return fail(res, 422, 'Unknown issue category');
  if (!Issue.ISSUE_SEVERITIES.includes(severity)) return fail(res, 422, 'Unknown severity');
  if (!String(description || '').trim()) return fail(res, 422, 'Reason is required');
  const task = await Task.findById(taskId);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  if (evidenceId && !mongoose.isValidObjectId(evidenceId)) return fail(res, 422, 'Invalid evidenceId');
  if (evidenceId && !(await Evidence.exists({ _id: evidenceId, task: task._id }))) return fail(res, 404, 'Evidence record not found for this task');
  const workflow = task.workflow ? await WorkflowDefinition.findById(task.workflow).lean() : null;
  if (!workflow || Number(workflow.version) !== Number(task.workflowVersion)) return fail(res, 409, 'The task workflow version is unavailable');
  try { resolveIssueTransition(workflow, { from: 'new', to: 'open', role: req.user.role }); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); throw err; }
  const rule = workflow.escalationRules?.find((item) => item.severity === severity);
  const referenceNumber = await issueReference({ grievance: Boolean(grievance) });
  const issue = await Issue.create({
    task: task._id, workflow: workflow._id, workflowVersion: workflow.version, raisedBy: req.user._id, referenceNumber,
    type: grievance ? 'grievance' : type, severity,
    description: String(description).trim().slice(0, 4000),
    status: 'open', routedToRole: rule?.toRole || '',
    slaDueAt: rule ? new Date(Date.now() + Number(rule.afterHours) * 3600000) : undefined,
    timeline: [{ status: 'open', by: req.user._id, note: 'Issue registered' }],
  });
  await logAudit('issue.create', 'Issue', issue._id, { task: String(task._id), type: issue.type, severity, referenceNumber }, req.user);
  if (rule?.toRole) {
    await notifyRoleInScope({ role: rule.toRole, schemes: [task.scheme], jurisdiction: task.jurisdiction, task, notification: { type: 'escalation', title: 'New issue requires attention', message: issue.description, entityType: 'Issue', entityId: issue._id, dedupeKey: `issue-route:${issue._id}` } });
  }
  return created(res, issue, grievance ? 'Grievance registered' : 'Issue created');
});

const decideEvidence = asyncHandler(async (req, res) => {
  const { decision, reason = '' } = req.body || {};
  if (!['validated', 'rejected'].includes(decision)) return fail(res, 422, 'Decision must be validated or rejected');
  if (decision === 'rejected' && !String(reason).trim()) return fail(res, 422, 'A rejection reason is required');
  const evidence = await Evidence.findById(req.params.evidenceId);
  if (!evidence) return fail(res, 404, 'Evidence not found');
  const task = await Task.findById(evidence.task);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task) || !['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'You are not authorized to review this evidence');
  if (evidence.status !== 'submitted') return fail(res, 409, 'Evidence has already been reviewed');
  let destinationStage = null;
  if (decision === 'validated') {
    try {
      const workflowResult = await resolveNextTransition(task, { role: req.user.role, hasEvidence: true, note: reason });
      destinationStage = workflowResult.stage;
    } catch (err) { if (err.status) return fail(res, err.status, err.message); throw err; }
  }
  const reviewAt = new Date();
  const reviewSet = { status: decision, verifiedBy: req.user._id, verifiedAt: reviewAt, rejectionReason: decision === 'rejected' ? String(reason).trim().slice(0, 1000) : '' };
  if (evidence.discrepancyFlag?.active) {
    reviewSet['discrepancyFlag.active'] = false;
    reviewSet['discrepancyFlag.resolvedBy'] = req.user._id;
    reviewSet['discrepancyFlag.resolvedAt'] = reviewAt;
    reviewSet['discrepancyFlag.resolutionNote'] = String(reason || `Evidence ${decision}`).trim().slice(0, 1000);
  }
  const reviewedEvidence = await Evidence.findOneAndUpdate(
    { _id: evidence._id, status: 'submitted' },
    { $set: reviewSet, $push: { reviewHistory: { action: decision, by: req.user._id, at: reviewAt, reason: String(reason || '').trim().slice(0, 1000) } } },
    { new: true, runValidators: true }
  );
  if (!reviewedEvidence) return fail(res, 409, 'Evidence has already been reviewed');

  if (decision === 'validated') {
    const previousStatus = task.status;
    task.status = 'validated';
    task.currentStage = { key: destinationStage.key, label: destinationStage.label };
    task.statusHistory.push({ status: 'validated', stageKey: destinationStage.key, by: req.user._id, note: 'Evidence validated' });
    await task.save();
    await logAudit('task.evidence.validated', 'Task', task._id, { from: previousStatus, stage: destinationStage.key }, req.user);
  }
  await logAudit(`evidence.${decision}`, 'Evidence', evidence._id, { task: String(task._id), reason: reviewedEvidence.rejectionReason }, req.user);
  if (decision === 'rejected') {
    const issueReq = { body: { taskId: task._id, evidenceId: evidence._id, type: 'validation_failed', severity: req.body.severity || 'medium', description: reviewedEvidence.rejectionReason }, user: req.user };
    // Use the same lifecycle creation service contract without a nested HTTP request.
    const issue = await createIssueRecord(issueReq);
    await notifyUser(task.assignedTo, { type: 'validation', title: 'Evidence needs correction', message: reviewedEvidence.rejectionReason, entityType: 'Issue', entityId: issue._id, link: `/issues/${issue._id}`, dedupeKey: `evidence-rejected:${evidence._id}` });
  }
  return ok(res, reviewedEvidence, decision === 'validated' ? 'Evidence validated' : 'Evidence rejected and issue created');
});

const flagEvidenceDiscrepancy = asyncHandler(async (req, res) => {
  const reason = String(req.body?.reason || '').trim();
  if (!reason || reason.length > 1000) return fail(res, 422, 'A discrepancy reason of 1–1000 characters is required');
  const evidence = await Evidence.findById(req.params.evidenceId);
  if (!evidence) return fail(res, 404, 'Evidence not found');
  const task = await Task.findById(evidence.task);
  if (!task) return fail(res, 404, 'Evidence task not found');
  if (!canAccessTask(req.user, task) || !['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'You are not authorized to flag this evidence');
  if (evidence.status !== 'submitted') return fail(res, 409, 'Only submitted evidence may be flagged');
  if (evidence.discrepancyFlag?.active) return fail(res, 409, 'Evidence already has an active discrepancy flag');

  const flaggedAt = new Date();
  const flagged = await Evidence.findOneAndUpdate(
    { _id: evidence._id, status: 'submitted', 'discrepancyFlag.active': { $ne: true } },
    {
      $set: { 'discrepancyFlag.active': true, 'discrepancyFlag.reason': reason, 'discrepancyFlag.flaggedBy': req.user._id, 'discrepancyFlag.flaggedAt': flaggedAt, 'discrepancyFlag.resolvedBy': null, 'discrepancyFlag.resolvedAt': null, 'discrepancyFlag.resolutionNote': '' },
      $push: { reviewHistory: { action: 'flagged', by: req.user._id, at: flaggedAt, reason } },
    },
    { new: true, runValidators: true }
  );
  if (!flagged) return fail(res, 409, 'Evidence was already reviewed or flagged');
  await logAudit('evidence.discrepancy.flag', 'Evidence', flagged._id, { task: String(task._id), reason }, req.user);
  await notifyUser(flagged.submittedBy, { type: 'validation', title: 'Evidence discrepancy flagged', message: reason, entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `evidence-flag:${flagged._id}:${flaggedAt.getTime()}` });
  return ok(res, flagged, 'Evidence discrepancy flagged');
});

async function createIssueRecord({ body, user }) {
  const task = await Task.findById(body.taskId);
  const workflow = task.workflow ? await WorkflowDefinition.findById(task.workflow).lean() : null;
  if (!workflow || Number(workflow.version) !== Number(task.workflowVersion)) throw Object.assign(new Error('The task workflow version is unavailable'), { status: 409 });
  resolveIssueTransition(workflow, { from: 'new', to: 'open', role: user.role });
  const rule = workflow.escalationRules?.find((item) => item.severity === body.severity);
  const issue = await Issue.create({ task: task._id, workflow: workflow._id, workflowVersion: workflow.version, raisedBy: user._id, referenceNumber: await issueReference({ grievance: body.type === 'grievance' }), type: body.type, severity: body.severity, description: body.description, status: 'open', routedToRole: rule?.toRole || '', slaDueAt: rule ? new Date(Date.now() + Number(rule.afterHours) * 3600000) : undefined, timeline: [{ status: 'open', by: user._id, note: 'Created from evidence rejection' }] });
  await logAudit('issue.create', 'Issue', issue._id, { task: String(task._id), type: issue.type, severity: issue.severity, evidence: String(body.evidenceId) }, user);
  return issue;
}

const escalateIssue = asyncHandler(async (req, res) => {
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  if (!['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'Only an officer or administrator may escalate an issue');
  if (found.issue.status === 'closed') return fail(res, 409, 'Closed issues cannot be escalated');
  const workflow = found.task.workflow ? await WorkflowDefinition.findById(found.task.workflow).lean() : null;
  const rule = workflow?.escalationRules?.find((item) => item.severity === found.issue.severity);
  const targetRole = rule?.toRole || 'Officer';
  found.issue.routedToRole = targetRole;
  if (req.body?.routedTo) {
    if (!mongoose.isValidObjectId(req.body.routedTo)) return fail(res, 422, 'Invalid escalation recipient');
    const recipient = await User.findById(req.body.routedTo);
    const allUsers = await User.find({}).select('name role isActive schemes jurisdiction reportsTo reportsToName reportsToRole employeeId').lean();
    if (!recipient || !recipient.isActive || recipient.role !== targetRole || !canAccessTask(recipient, found.task, allUsers)) return fail(res, 422, 'Recipient must be active, have the configured role, and belong to the task reporting chain');
    found.issue.routedTo = recipient._id;
  } else {
    found.issue.routedTo = undefined;
  }
  found.issue.escalatedAt = new Date();
  if (rule && !found.issue.slaDueAt) found.issue.slaDueAt = new Date(Date.now() + Number(rule.afterHours) * 3600000);
  const escalationNote = String(req.body?.note || '').trim();
  try { await transitionIssue(found.issue, found.task, 'escalated', req.user, escalationNote); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); throw err; }
  await found.issue.save();
  await logAudit('issue.escalate', 'Issue', found.issue._id, { targetRole, routedTo: found.issue.routedTo ? String(found.issue.routedTo) : '' }, req.user);
  await notifyRoleInScope({ role: targetRole, schemes: [found.task.scheme], jurisdiction: found.task.jurisdiction, task: found.task, notification: { type: 'escalation', title: 'Issue escalated', message: found.issue.description, entityType: 'Issue', entityId: found.issue._id, dedupeKey: `escalation:${found.issue._id}:${found.issue.updatedAt?.getTime() || Date.now()}` } });
  return ok(res, found.issue, 'Issue escalated');
});

const createCorrectiveAction = asyncHandler(async (req, res) => {
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  if (!['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'Only an officer or administrator may assign corrective action');
  if (!['open', 'escalated'].includes(found.issue.status)) return fail(res, 409, 'Issue is not accepting a new corrective action');
  const assignedTo = req.body?.assignedTo || found.task.assignedTo;
  const assignee = await User.findById(assignedTo);
  if (!assignee || !assignee.isActive) return fail(res, 404, 'Active corrective-action assignee not found');
  const allUsers = await User.find({}).select('name role isActive schemes jurisdiction reportsTo reportsToName reportsToRole employeeId').lean();
  if (!canAccessTask(assignee, found.task, allUsers)) return fail(res, 403, 'Assignee is outside the task reporting chain');
  if (!String(req.body?.description || '').trim()) return fail(res, 422, 'Corrective action description is required');
  const deadline = req.body.deadline ? new Date(req.body.deadline) : null;
  if (deadline && Number.isNaN(deadline.getTime())) return fail(res, 422, 'Invalid corrective-action deadline');
  try { await transitionIssue(found.issue, found.task, 'corrective_action', req.user, 'Corrective action assigned'); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); throw err; }
  const action = await CorrectiveAction.create({ code: await correctiveActionCode(), issue: found.issue._id, assignedTo: assignee._id, assignedBy: req.user._id, description: String(req.body.description).trim().slice(0, 2000), deadline, history: [{ status: 'assigned', by: req.user._id, note: 'Corrective action assigned' }] });
  await found.issue.save();
  await logAudit('corrective_action.assign', 'CorrectiveAction', action._id, { issue: String(found.issue._id), assignedTo: String(assignee._id) }, req.user);
  await notifyUser(assignee._id, { type: 'corrective_action', title: 'Corrective action assigned', message: action.description, entityType: 'Issue', entityId: found.issue._id, link: `/issues/${found.issue._id}`, dedupeKey: `corrective-action:${action._id}` });
  return created(res, action, 'Corrective action assigned');
});

const submitCorrectiveAction = asyncHandler(async (req, res) => {
  const action = await CorrectiveAction.findById(req.params.actionId);
  if (!action) return fail(res, 404, 'Corrective action not found');
  if (String(action.assignedTo) !== String(req.user._id) && req.user.role !== 'Admin') return fail(res, 403, 'Only the assigned user may submit progress');
  if (!['assigned', 'rejected'].includes(action.status)) return fail(res, 409, 'Corrective action is not accepting a submission');
  const found = await loadScopedIssue(action.issue, req.user);
  if (found.error) return fail(res, ...found.error);
  action.progressNote = String(req.body?.progressNote || '').trim().slice(0, 2000);
  if (req.body?.evidenceId) action.evidence = req.body.evidenceId;
  if (!action.evidence) return fail(res, 422, 'Attach corrective-action evidence before submitting for verification');
  const correctiveEvidence = await Evidence.findOne({ _id: action.evidence, issue: action.issue, task: found.task._id, purpose: 'corrective' });
  if (!correctiveEvidence) return fail(res, 422, 'Attached evidence is not corrective evidence for this issue');
  try { await transitionIssue(found.issue, found.task, 'verification', req.user, 'Corrective action submitted for verification'); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); throw err; }
  const submittedAt = new Date();
  const updatedAction = await CorrectiveAction.findOneAndUpdate(
    { _id: action._id, status: { $in: ['assigned', 'rejected'] } },
    { $set: { status: 'submitted', progressNote: action.progressNote, evidence: action.evidence, submittedAt }, $push: { history: { status: 'submitted', by: req.user._id, note: action.progressNote, at: submittedAt } } },
    { new: true, runValidators: true }
  );
  if (!updatedAction) return fail(res, 409, 'Corrective action has already been submitted');
  await found.issue.save();
  await logAudit('corrective_action.submit', 'CorrectiveAction', action._id, { issue: String(action.issue), evidence: action.evidence ? String(action.evidence) : '' }, req.user);
  await notifyRoleInScope({ role: 'Officer', schemes: [found.task.scheme], jurisdiction: found.task.jurisdiction, task: found.task, notification: { type: 'verification', title: 'Corrective action ready for verification', message: found.issue.referenceNumber, entityType: 'Issue', entityId: found.issue._id, dedupeKey: `verification:${action._id}` } });
  return ok(res, updatedAction, 'Corrective action submitted for verification');
});

const verifyCorrectiveAction = asyncHandler(async (req, res) => {
  const action = await CorrectiveAction.findById(req.params.actionId);
  if (!action) return fail(res, 404, 'Corrective action not found');
  const found = await loadScopedIssue(action.issue, req.user);
  if (found.error) return fail(res, ...found.error);
  if (!['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'Only an officer or administrator may verify corrective action');
  if (action.status !== 'submitted' || found.issue.status !== 'verification') return fail(res, 409, 'Corrective action is not awaiting verification');
  const { decision, note = '' } = req.body || {};
  if (!['verified', 'rework'].includes(decision)) return fail(res, 422, 'Decision must be verified or rework');
  if (decision === 'rework' && !String(note).trim()) return fail(res, 422, 'A reason is required when requesting rework');
  if (decision === 'verified' && found.task.status === 'closed') return fail(res, 409, 'The task is already closed');
  const pinnedWorkflow = decision === 'verified' && found.task.workflow
    ? await WorkflowDefinition.findOne({ _id: found.task.workflow, version: found.task.workflowVersion }).lean()
    : null;
  const finalStage = pinnedWorkflow?.stages?.slice().sort((a, b) => a.order - b.order).at(-1);
  if (decision === 'verified' && !pinnedWorkflow) return fail(res, 409, 'The task workflow version is unavailable');
  if (decision === 'verified' && !finalStage) return fail(res, 409, 'The task workflow has no final stage');
  const actionStatus = decision === 'verified' ? 'verified' : 'rejected';
  const verificationNote = String(note).trim().slice(0, 2000);
  try {
    await transitionIssue(found.issue, found.task, decision === 'verified' ? 'closed' : 'corrective_action', req.user, verificationNote);
  } catch (err) { if (err.status) return fail(res, err.status, err.message); throw err; }
  if (decision === 'verified') {
    found.issue.closedAt = new Date();
    found.issue.closedBy = req.user._id;
    found.issue.verificationNote = verificationNote;
  }
  const updatedAction = await CorrectiveAction.findOneAndUpdate(
    { _id: action._id, status: 'submitted' },
    { $set: { status: actionStatus, verifiedBy: req.user._id, verifiedAt: new Date(), verificationNote }, $push: { history: { status: actionStatus, by: req.user._id, note: verificationNote } } },
    { new: true, runValidators: true }
  );
  if (!updatedAction) return fail(res, 409, 'Corrective action has already been decided');
  await found.issue.save();
  if (decision === 'verified') {
    const previousStatus = found.task.status;
    found.task.status = 'closed';
    found.task.currentStage = { key: finalStage.key, label: finalStage.label };
    found.task.statusHistory.push({ status: 'closed', stageKey: finalStage.key, by: req.user._id, note: `Closed after corrective action ${decision}` });
    await found.task.save();
    await logAudit('task.close.corrective_action', 'Task', found.task._id, { from: previousStatus, to: 'closed', issue: String(found.issue._id), correctiveAction: String(action._id), stage: finalStage.key }, req.user);
  }
  await logAudit(decision === 'verified' ? 'issue.close' : 'corrective_action.rework', 'Issue', found.issue._id, { correctiveAction: String(action._id), note: verificationNote, closedBy: decision === 'verified' ? String(req.user._id) : '' }, req.user);
  if (decision === 'verified') await notifyUser(found.issue.raisedBy, { type: 'closure', title: 'Issue closed after verification', message: found.issue.referenceNumber, entityType: 'Issue', entityId: found.issue._id, dedupeKey: `issue-closed:${found.issue._id}` });
  else await notifyUser(action.assignedTo, { type: 'corrective_action', title: 'Rework requested', message: verificationNote, entityType: 'Issue', entityId: found.issue._id, dedupeKey: `rework:${action._id}:${updatedAction.updatedAt.getTime()}` });
  return ok(res, { issue: found.issue, correctiveAction: updatedAction }, decision === 'verified' ? 'Issue closed after successful verification' : 'Rework requested');
});

const getIssueSummary = asyncHandler(async (req, res) => {
  const taskIds = await Task.find(scopedTaskQuery(req.user)).distinct('_id');
  const rows = await Issue.aggregate([
    { $match: { task: { $in: taskIds } } },
    { $group: { _id: { status: '$status', severity: '$severity' }, count: { $sum: 1 } } },
  ]);
  return ok(res, rows, 'Issue summary');
});

/**
 * POST /api/issues/:id/comments — append a discussion comment to the issue
 * timeline (status unchanged). The frontend comment box maps to this; the
 * timeline entry keeps the current status so history stays coherent.
 */
const addIssueComment = asyncHandler(async (req, res) => {
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  const text = String(req.body?.text || req.body?.comment || req.body?.note || '').trim();
  if (!text || text.length > 2000) return fail(res, 422, 'Comment must contain 1–2000 characters');
  found.issue.timeline.push({ status: found.issue.status, by: req.user._id, note: `Comment: ${text}` });
  await found.issue.save();
  await logAudit('issue.comment', 'Issue', found.issue._id, { task: String(found.task._id) }, req.user);
  const recipients = new Set([String(found.issue.raisedBy || ''), String(found.issue.routedTo || ''), String(found.task.assignedTo || '')]);
  recipients.delete('');
  recipients.delete(String(req.user._id));
  await Promise.all([...recipients].map((uid) => notifyUser(uid, {
    type: 'issue', title: 'New comment on issue', message: text.slice(0, 180),
    entityType: 'Issue', entityId: found.issue._id, link: `/issues/${found.issue._id}`,
    dedupeKey: `issue-comment:${found.issue._id}:${found.issue.updatedAt?.getTime() || Date.now()}`,
  })));
  const populated = await Issue.findById(found.issue._id).populate('routedTo', 'name role').populate('raisedBy', 'name role').lean();
  return created(res, populated, 'Comment added');
});

/**
 * POST /api/issues/:id/resolve — close an issue once its corrective actions
 * are verified (or when it never needed one, e.g. grievances). From the
 * `verification` state this uses the configured workflow edge; simpler
 * states close directly. Officer/Admin only; always audit-logged.
 */
const resolveIssue = asyncHandler(async (req, res) => {
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  if (!['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'Only an officer or administrator may resolve an issue');
  if (found.issue.status === 'closed') return fail(res, 409, 'Issue is already closed');
  // Grievances are resolved directly by an officer; work defects need their corrective actions verified first.
  const openActions = found.issue.type === 'grievance' ? 0 : await CorrectiveAction.countDocuments({ issue: found.issue._id, status: { $nin: ['verified'] } });
  if (openActions) return res.status(422).json({ success: false, code: 'CA_NOT_VERIFIED', message: 'Linked corrective actions must be verified before the issue can be resolved' });
  const note = String(req.body?.note || '').trim().slice(0, 1000);
  if (found.issue.status === 'verification') {
    try { await transitionIssue(found.issue, found.task, 'closed', req.user, note); }
    catch (err) { if (err.status) return fail(res, err.status, err.message); throw err; }
  } else {
    found.issue.status = 'closed';
    found.issue.timeline.push({ status: 'closed', by: req.user._id, note: note || 'Issue resolved' });
  }
  found.issue.closedAt = new Date();
  found.issue.closedBy = req.user._id;
  found.issue.verificationNote = note;
  await found.issue.save();
  await logAudit('issue.resolve', 'Issue', found.issue._id, { task: String(found.task._id), note }, req.user);
  await notifyUser(found.issue.raisedBy, {
    type: 'closure', title: 'Issue resolved', message: found.issue.referenceNumber || found.issue.description,
    entityType: 'Issue', entityId: found.issue._id, link: `/issues/${found.issue._id}`,
    dedupeKey: `issue-resolved:${found.issue._id}`,
  });
  const populated = await Issue.findById(found.issue._id).populate('routedTo', 'name role').populate('raisedBy', 'name role').lean();
  return ok(res, populated, 'Issue resolved');
});

/** GET /api/issues/corrective-actions — scoped list across visible tasks. */
const listCorrectiveActions = asyncHandler(async (req, res) => {
  const taskIds = await Task.find(scopedTaskQuery(req.user)).distinct('_id');
  const issueIds = taskIds.length ? await Issue.find({ task: { $in: taskIds } }).distinct('_id') : [];
  const filter = { issue: { $in: issueIds } };
  if (req.query.status) {
    if (!CorrectiveAction.ACTION_STATUS.includes(req.query.status)) return fail(res, 422, 'Unknown corrective action status');
    filter.status = req.query.status;
  }
  const issueFilter = req.query.issue || req.query.issueId;
  if (issueFilter) {
    if (!mongoose.isValidObjectId(issueFilter)) return fail(res, 422, 'Invalid issue id');
    // Out-of-scope issues simply yield no rows (no existence leak).
    if (!issueIds.map(String).includes(String(issueFilter))) return ok(res, [], 'Corrective actions');
    filter.issue = issueFilter;
  }
  if (req.query.assignedTo && mongoose.isValidObjectId(req.query.assignedTo)) filter.assignedTo = req.query.assignedTo;
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 200);
  const rows = await CorrectiveAction.find(filter)
    .populate('assignedTo', 'name role')
    .populate('assignedBy', 'name role')
    .populate('verifiedBy', 'name role')
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();
  return ok(res, rows, 'Corrective actions');
});

/** GET /api/issues/corrective-actions/:actionId — one scoped action. */
const getCorrectiveAction = asyncHandler(async (req, res) => {
  const ref = String(req.params.ref || req.params.actionId || '').trim();
  const query = /^[a-f\d]{24}$/i.test(ref) ? { _id: ref } : { code: ref };
  const action = await CorrectiveAction.findOne(query)
    .populate('assignedTo', 'name role')
    .populate('assignedBy', 'name role')
    .populate('verifiedBy', 'name role')
    .lean();
  if (!action) return fail(res, 404, 'Corrective action not found');
  const found = await loadScopedIssue(action.issue, req.user);
  if (found.error) return fail(res, ...found.error);
  return ok(res, action, 'Corrective action');
});

/** POST /api/grievances — { taskId, category?, reason }. Routes into the issue flow as a grievance (GR-…). */
const createGrievance = asyncHandler(async (req, res, next) => {
  const { taskId, category = '', reason = '' } = req.body || {};
  const text = String(reason || '').trim();
  if (text.length < 3) return fail(res, 422, 'A grievance reason of at least 3 characters is required');
  const label = String(category || '').trim().slice(0, 80);
  req.body = { taskId, type: 'grievance', grievance: true, severity: 'medium', description: label ? `${label}: ${text}` : text };
  return createIssue(req, res, next);
});

module.exports = { loadScopedIssue, listIssues, getIssue, getIssueSummary, getIssueAssignees, assignIssue, reassignIssue, createGrievance, createIssue, decideEvidence, flagEvidenceDiscrepancy, escalateIssue, createCorrectiveAction, submitCorrectiveAction, verifyCorrectiveAction, addIssueComment, resolveIssue, listCorrectiveActions, getCorrectiveAction };

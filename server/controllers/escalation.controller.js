const mongoose = require('mongoose');
const Issue = require('../models/Issue');
const Task = require('../models/Task');
const { ok, fail, asyncHandler } = require('../utils/response');
const { taskScopeFilter } = require('../middleware/scope');
const { logAudit } = require('../utils/audit');
const { loadScopedIssue } = require('./issue.controller');

const STATUSES = ['open', 'resolved', 'all'];

/**
 * An escalation is an issue that was escalated (by an officer or by the SLA
 * monitor) and has not yet been resolved. Closed issues are not listed as open.
 */
function escalationFilter(status) {
  const escalated = { escalatedAt: { $ne: null } };
  if (status === 'resolved') return { ...escalated, 'escalationResolution.resolvedAt': { $ne: null } };
  if (status === 'all') return escalated;
  return { ...escalated, 'escalationResolution.resolvedAt': null, status: { $ne: 'closed' } };
}

/** GET /api/escalations?status=open|resolved|all — escalations inside the caller's scope. */
const listEscalations = asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'open');
  if (!STATUSES.includes(status)) return fail(res, 422, 'status must be open, resolved or all');
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 100000);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  const taskIds = await Task.find(taskScopeFilter(req.user)).distinct('_id');
  const filter = { ...escalationFilter(status), task: { $in: taskIds } };
  const [rows, total] = await Promise.all([
    Issue.find(filter)
      .sort({ escalatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('task', 'title code scheme jurisdiction')
      .populate('routedTo', 'name role')
      .populate('escalationResolution.resolvedBy', 'name role')
      .lean(),
    Issue.countDocuments(filter),
  ]);
  return ok(res, { items: rows, total, page, limit }, 'Escalations');
});

/** POST /api/escalations/:id/resolve — records the resolution on the issue; the issue itself stays as it is. */
const resolveEscalation = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Escalation not found');
  const found = await loadScopedIssue(req.params.id, req.user);
  if (found.error) return fail(res, ...found.error);
  if (!found.issue.escalatedAt) return fail(res, 409, 'This issue has not been escalated');
  if (found.issue.escalationResolution?.resolvedAt) return fail(res, 409, 'This escalation is already resolved');
  const note = String(req.body?.note ?? '').trim();
  if (note.length > 1000) return fail(res, 422, 'Note must be at most 1000 characters');

  const resolvedAt = new Date();
  found.issue.escalationResolution = { resolvedAt, resolvedBy: req.user._id, note };
  found.issue.timeline.push({ status: found.issue.status, at: resolvedAt, by: req.user._id, note: `Escalation resolved${note ? `: ${note}` : ''}`.slice(0, 1000) });
  await found.issue.save();
  await logAudit('escalation.resolve', 'Issue', found.issue._id, { task: String(found.task._id), note }, req.user);
  const populated = await Issue.findById(found.issue._id)
    .populate('task', 'title code scheme jurisdiction')
    .populate('routedTo', 'name role')
    .populate('escalationResolution.resolvedBy', 'name role')
    .lean();
  return ok(res, populated, 'Escalation resolved');
});

module.exports = { listEscalations, resolveEscalation, escalationFilter };

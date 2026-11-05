const Issue = require('../models/Issue');
const Task = require('../models/Task');
const { ok, fail, asyncHandler } = require('../utils/response');
const { canAccessTask } = require('../middleware/scope');

/**
 * READ-ONLY Phase I endpoint.
 *
 * The escalation / corrective-action / verification engine is Phase II; this
 * controller intentionally exposes no create/update route. Screens render
 * these rows when seeded data exists and fall back to labelled dummy data.
 *
 * Scoping:
 *   Admin      -> every issue
 *   Officer    -> issues whose task is in their scheme + jurisdiction
 *   Supervisor -> issues on tasks assigned to them
 */
const listIssues = asyncHandler(async (req, res) => {
  const { status, severity, type } = req.query;

  const taskFilter = {};
  if (req.user.role === 'Supervisor') taskFilter.assignedTo = req.user._id;
  if (req.user.role === 'Officer') {
    const ids = (req.user.schemes || []).map((s) => s._id || s);
    if (ids.length) taskFilter.scheme = { $in: ids };
    const own = req.user.jurisdiction || {};
    if (own.district) taskFilter['jurisdiction.district'] = own.district;
    if (own.block) taskFilter['jurisdiction.block'] = own.block;
    if (own.gramPanchayat) taskFilter['jurisdiction.gramPanchayat'] = own.gramPanchayat;
  }

  let allowedTaskIds = null;
  if (!(req.user.role === 'Admin')) {
    const tasks = await Task.find(taskFilter).select('_id').lean();
    allowedTaskIds = tasks.map((t) => t._id);
  }

  const filter = {};
  if (allowedTaskIds) filter.task = { $in: allowedTaskIds };
  if (status) filter.status = status;
  if (severity) filter.severity = severity;
  if (type) filter.type = type;

  const issues = await Issue.find(filter)
    .populate({
      path: 'task',
      select: 'title scheme worksite jurisdiction assignedTo status currentStage',
      populate: [{ path: 'scheme', select: 'code name' }, { path: 'assignedTo', select: 'name' }],
    })
    .populate('raisedBy', 'name role')
    .populate('routedTo', 'name role')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  return ok(res, issues, 'Issues (read-only in Phase I)');
});

/** GET /api/issues/:id — same scoping, used by the static detail drawer later. */
const getIssue = asyncHandler(async (req, res) => {
  const issue = await Issue.findById(req.params.id)
    .populate({
      path: 'task',
      select: 'title scheme worksite jurisdiction assignedTo status currentStage',
      populate: [{ path: 'scheme', select: 'code name' }, { path: 'assignedTo', select: 'name' }],
    })
    .populate('raisedBy', 'name role')
    .populate('routedTo', 'name role')
    .lean();

  if (!issue) return fail(res, 404, 'Issue not found');
  if (!canAccessTask(req.user, issue.task || {})) return fail(res, 403, 'This issue is outside your scope');

  return ok(res, issue, 'Issue detail');
});

/**
 * GET /api/issues/meta/summary — counts used by the static dashboard.
 * Read-only aggregate; no lifecycle transitions are performed.
 */
const getIssueSummary = asyncHandler(async (req, res) => {
  const rows = await Issue.aggregate([
    { $group: { _id: { status: '$status', severity: '$severity' }, count: { $sum: 1 } } },
  ]);
  return ok(res, rows, 'Issue summary');
});

module.exports = { listIssues, getIssue, getIssueSummary };

const Task = require('../models/Task');
const Issue = require('../models/Issue');
const User = require('../models/User');
const Scheme = require('../models/Scheme');
const { taskScopeFilter } = require('../middleware/scope');
const { ok, asyncHandler } = require('../utils/response');

const summary = asyncHandler(async (req, res) => {
  const taskFilter = taskScopeFilter(req.user);
  const [taskRows, taskIds, schemes] = await Promise.all([
    Task.aggregate([{ $match: taskFilter }, { $group: { _id: { scheme: '$scheme', status: '$status' }, count: { $sum: 1 } } }]),
    Task.find(taskFilter).distinct('_id'),
    Scheme.find({ isActive: true }).select('_id code name').lean(),
  ]);
  const issueRows = taskIds.length ? await Issue.aggregate([
    { $match: { task: { $in: taskIds } } },
    { $group: { _id: { status: '$status', severity: '$severity' }, count: { $sum: 1 } } },
  ]) : [];
  const byScheme = schemes.map((scheme) => {
    const counts = {};
    for (const row of taskRows) if (String(row._id.scheme) === String(scheme._id)) counts[row._id.status] = row.count;
    return { code: scheme.code, name: scheme.name, taskCounts: counts, total: Object.values(counts).reduce((sum, count) => sum + count, 0) };
  }).filter((row) => req.user.role === 'Admin' || row.total > 0);
  const taskCounts = taskRows.reduce((counts, row) => {
    counts[row._id.status] = (counts[row._id.status] || 0) + row.count;
    return counts;
  }, {});
  const issueCounts = issueRows.reduce((counts, row) => {
    counts[row._id.status] = (counts[row._id.status] || 0) + row.count;
    counts[`severity_${row._id.severity}`] = (counts[`severity_${row._id.severity}`] || 0) + row.count;
    return counts;
  }, {});
  const overdueTasks = await Task.countDocuments({ ...taskFilter, deadline: { $lt: new Date() }, status: { $nin: ['closed', 'validated'] } });
  const overdueIssues = await Issue.countDocuments({ task: { $in: taskIds }, status: { $ne: 'closed' }, slaDueAt: { $lt: new Date() } });
  const totalTasks = Object.values(taskCounts).reduce((sum, count) => sum + count, 0);
  const totalIssues = ['open', 'escalated', 'corrective_action', 'verification', 'closed'].reduce((sum, status) => sum + (issueCounts[status] || 0), 0);
  const closedIssues = issueCounts.closed || 0;
  const result = {
    role: req.user.role,
    generatedAt: new Date().toISOString(),
    totals: { tasks: totalTasks, openIssues: (issueCounts.open || 0) + (issueCounts.escalated || 0) + (issueCounts.corrective_action || 0) + (issueCounts.verification || 0), issues: totalIssues, escalatedIssues: issueCounts.escalated || 0, correctiveActions: issueCounts.corrective_action || 0, closedIssues, closureRate: totalIssues ? Math.round((closedIssues / totalIssues) * 100) : 0, overdueTasks, overdueIssues },
    taskCounts,
    issueCounts,
    byScheme,
  };
  result.totals.openTasks = Math.max(0, totalTasks - (taskCounts.closed || 0) - (taskCounts.validated || 0));
  if (req.user.role === 'Admin') {
    result.totalUsers = await User.countDocuments({ isActive: true });
    result.totalSchemes = schemes.length;
  }
  return ok(res, result, 'Dashboard summary');
});

module.exports = { summary };

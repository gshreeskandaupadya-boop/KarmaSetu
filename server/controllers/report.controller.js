const { reportRows, toCsv, pdfBuffer, columnsFor, dateFilter } = require('../services/reportService');
const { asyncHandler, ok, fail } = require('../utils/response');
const Task = require('../models/Task');
const Issue = require('../models/Issue');
const AuditLog = require('../models/AuditLog');
const { taskScopeFilter, schemeIds } = require('../middleware/scope');
const { verifyAuditChain } = require('../services/auditChain');

const exportReport = (format) => asyncHandler(async (req, res) => {
  const type = String(req.params.type || '').toLowerCase();
  const rows = await reportRows(type, req);
  const columns = columnsFor(type);
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const output = toCsv(rows, columns);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="karmasetu-${type}-${stamp}.csv"`, 'X-Content-Type-Options': 'nosniff' });
    return res.status(200).send(`\uFEFF${output}`);
  }
  const displayRows = rows.map((row) => columns.map((column) => `${column.label}: ${column.value(row) ?? ''}`).join(' | '));
  const output = pdfBuffer(`KarmaSetu ${type.toUpperCase()} report`, displayRows);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="karmasetu-${type}-${stamp}.pdf"`, 'X-Content-Type-Options': 'nosniff' });
  return res.status(200).send(output);
});

/**
 * Summary cards and breakdowns for the given task filter. Issues and escalations
 * are counted only for the tasks in that filter.
 */
async function summaryFor(taskFilter) {
  const tasks = await Task.find(taskFilter).select('status jurisdiction scheme').populate('scheme', 'code name').lean();
  const taskIds = tasks.map((task) => task._id);
  const issueScope = { task: { $in: taskIds } };
  const [openIssues, escalated] = await Promise.all([
    Issue.countDocuments({ ...issueScope, status: { $ne: 'closed' } }),
    Issue.countDocuments({ ...issueScope, escalatedAt: { $ne: null }, 'escalationResolution.resolvedAt': null, status: { $ne: 'closed' } }),
  ]);
  const closed = tasks.filter((task) => task.status === 'closed').length;
  const villages = new Map();
  const schemes = new Map();
  for (const task of tasks) {
    // Tasks carry no separate village field: the gram panchayat is the village-level unit.
    const village = task.jurisdiction?.gramPanchayat || 'Unassigned';
    const row = villages.get(village) || { village, tasks: 0, closed: 0, open: 0 };
    row.tasks += 1; if (task.status === 'closed') row.closed += 1; else row.open += 1;
    villages.set(village, row);
    const code = task.scheme?.code || 'UNKNOWN';
    const srow = schemes.get(code) || { scheme: code, name: task.scheme?.name || code, tasks: 0, closed: 0 };
    srow.tasks += 1; if (task.status === 'closed') srow.closed += 1;
    schemes.set(code, srow);
  }
  return {
    cards: {
      tasks: tasks.length,
      closed,
      openIssues,
      escalated,
      closureRate: tasks.length ? Math.round((closed / tasks.length) * 1000) / 10 : 0,
    },
    villageRows: [...villages.values()].sort((a, b) => a.village.localeCompare(b.village)),
    schemes: [...schemes.values()],
    tasks: tasks.length,
  };
}

/** GET /api/reports/summary?schemeId&village&status&dateFrom&dateTo — scoped to the caller. */
const getReportSummary = asyncHandler(async (req, res) => {
  const filter = { ...taskScopeFilter(req.user) };
  if (req.query.schemeId) {
    if (req.user.role !== 'Admin' && !schemeIds(req.user).map(String).includes(String(req.query.schemeId))) return fail(res, 403, 'You are not assigned to this scheme');
    filter.scheme = String(req.query.schemeId);
  }
  if (req.query.village) {
    const village = String(req.query.village).slice(0, 120);
    const ownVillage = req.user.jurisdiction?.gramPanchayat;
    if (req.user.role !== 'Admin' && ownVillage && ownVillage !== village) {
      return fail(res, 403, 'You are not assigned to this village');
    }
    // A query parameter must narrow, never replace, the scope predicate.
    filter.$and = [
      ...(filter.$and || []),
      { 'jurisdiction.gramPanchayat': village },
    ];
  }
  if (req.query.status) {
    if (!Task.TASK_STATUS.includes(String(req.query.status))) return fail(res, 422, 'Unknown task status filter');
    filter.status = String(req.query.status);
  }
  try {
    const dates = dateFilter({ from: req.query.dateFrom, to: req.query.dateTo });
    if (dates) filter.createdAt = dates;
  } catch (err) {
    return fail(res, err.status || 422, err.message);
  }
  return ok(res, await summaryFor(filter), 'Report summary');
});

/** GET /api/reports/admin-overview — Admin KPIs plus the audit-chain check. */
const getAdminOverview = asyncHandler(async (req, res) => {
  const summary = await summaryFor({});
  const chain = await verifyAuditChain();
  const auditCheck = {
    valid: chain.valid,
    checked: chain.checked,
    message: chain.valid ? `Tamper-evident: ${chain.checked} audit entries checked, hash chain intact` : `Chain check failed at sequence ${chain.firstInvalidSequence} (${chain.reason})`,
    entries: await AuditLog.estimatedDocumentCount(),
  };
  return ok(res, { ...summary, auditCheck }, 'Admin overview');
});

/** GET /api/reports/export.csv?type=… — the query-string form of /reports/:type.csv (default type: tasks). */
const exportCsvByQuery = (req, res, next) => { req.params.type = String(req.query.type || 'tasks'); return exportCsv(req, res, next); };
const exportPdfByQuery = (req, res, next) => { req.params.type = String(req.query.type || 'tasks'); return exportPdf(req, res, next); };

const exportCsv = exportReport('csv');
const exportPdf = exportReport('pdf');

module.exports = { exportCsv, exportPdf, getReportSummary, getAdminOverview, exportCsvByQuery, exportPdfByQuery };

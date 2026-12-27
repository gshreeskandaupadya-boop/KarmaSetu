const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');
const AuditAnchor = require('../models/AuditAnchor');
const { verifyAuditChain, createAnchor, verifyAnchor } = require('../services/auditChain');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const Task = require('../models/Task');
const Issue = require('../models/Issue');
const Evidence = require('../models/Evidence');
const CorrectiveAction = require('../models/CorrectiveAction');
const { taskScopeFilter } = require('../middleware/scope');
const { resolveViewTask } = require('./taskReview.controller');

function boundedInt(value, fallback, maximum) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

/**
 * Officers see only the audit entries about their own task scope (tasks, issues,
 * evidence, corrective actions, and anything that names a visible task). Admins see all.
 */
async function officerScopeFilter(user) {
  const taskIds = (await Task.find(taskScopeFilter(user)).distinct('_id')).map(String);
  const issueIds = (await Issue.find({ task: { $in: taskIds } }).distinct('_id')).map(String);
  const evidenceIds = (await Evidence.find({ task: { $in: taskIds } }).distinct('_id')).map(String);
  const actionIds = (await CorrectiveAction.find({ issue: { $in: issueIds } }).distinct('_id')).map(String);
  return {
    $or: [
      { entityType: 'Task', entityId: { $in: taskIds } },
      { entityType: 'Issue', entityId: { $in: issueIds } },
      { entityType: 'Evidence', entityId: { $in: evidenceIds } },
      { entityType: 'CorrectiveAction', entityId: { $in: actionIds } },
      { 'payload.task': { $in: taskIds } },
    ],
  };
}

const listAudit = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role !== 'Admin') Object.assign(filter, await officerScopeFilter(req.user));
  if (req.query.entityType) filter.entityType = String(req.query.entityType).slice(0, 80);
  if (req.query.entityId) filter.entityId = String(req.query.entityId).slice(0, 120);
  if (req.query.action) filter.action = String(req.query.action).slice(0, 100);
  if (req.query.from || req.query.to) {
    filter.timestamp = {};
    if (req.query.from && !Number.isNaN(Date.parse(req.query.from))) filter.timestamp.$gte = new Date(req.query.from);
    if (req.query.to && !Number.isNaN(Date.parse(req.query.to))) filter.timestamp.$lte = new Date(req.query.to);
    if (!Object.keys(filter.timestamp).length) return fail(res, 422, 'Invalid date range');
  }
  const limit = boundedInt(req.query.limit, 100, 500);
  const page = boundedInt(req.query.page, 1, 1000000);
  const [entries, total] = await Promise.all([
    AuditLog.find(filter).populate('actor', 'name role').sort({ sequence: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return ok(res, { entries: entries.map((entry) => ({ ...entry, actorName: entry.actor?.name || entry.actorName || 'System' })), pagination: { page, limit, total, pages: Math.ceil(total / limit) } }, 'Audit entries');
});

/** GET /api/audit/verify — whole-chain check. Wording is "tamper-evident", never "tamper-proof". */
const verifyChainHandler = asyncHandler(async (req, res) => {
  const result = await verifyAuditChain();
  const message = result.valid
    ? `Tamper-evident: ${result.checked} audit entries checked, hash chain intact`
    : `Chain check failed at sequence ${result.firstInvalidSequence} (${result.reason})`;
  return ok(res, { valid: result.valid, checked: result.checked, message, ...(result.valid ? {} : { firstInvalidSequence: result.firstInvalidSequence, reason: result.reason }) }, message);
});

/** GET /api/tasks/:id/audit — audit entries for one task and its issues, evidence and corrective actions. */
const getTaskAudit = asyncHandler(async (req, res) => {
  const task = await resolveViewTask(req, res);
  if (!task) return undefined;
  const taskId = String(task._id);
  const issueIds = (await Issue.find({ task: task._id }).distinct('_id')).map(String);
  const evidenceIds = (await Evidence.find({ task: task._id }).distinct('_id')).map(String);
  const actionIds = (await CorrectiveAction.find({ issue: { $in: issueIds } }).distinct('_id')).map(String);
  const entries = await AuditLog.find({
    $or: [
      { entityType: 'Task', entityId: taskId },
      { entityType: 'Issue', entityId: { $in: issueIds } },
      { entityType: 'Evidence', entityId: { $in: evidenceIds } },
      { entityType: 'CorrectiveAction', entityId: { $in: actionIds } },
      { 'payload.task': taskId },
    ],
  }).sort({ sequence: -1 }).limit(300).populate('actor', 'name role').lean();
  return ok(res, {
    task: { _id: task._id, code: task.code, title: task.title },
    entries: entries.map((entry) => ({ ...entry, actorName: entry.actor?.name || entry.actorName || 'System' })),
  }, 'Task audit');
});

const getChain = asyncHandler(async (req, res) => {
  const fromSequence = boundedInt(req.query.fromSequence, 1, Number.MAX_SAFE_INTEGER);
  const limit = boundedInt(req.query.limit, 10000, 50000);
  const [result, total] = await Promise.all([
    verifyAuditChain({ fromSequence, limit }),
    AuditLog.countDocuments({}),
  ]);
  const partial = fromSequence > 1 || result.checked < total;
  const message = !result.valid
    ? 'Audit chain integrity failure'
    : partial
      ? `Partial audit check: ${result.checked} of ${total} entries verified`
      : 'Audit chain verified';
  return ok(res, { ...result, total, partial }, message);
});

const getAuditDetail = asyncHandler(async (req, res) => {
  const entry = await AuditLog.findOne({ sequence: Number(req.params.sequence) }).populate('actor', 'name role').lean();
  if (!entry) return fail(res, 404, 'Audit entry not found');
  const integrity = await verifyAuditChain({ fromSequence: entry.sequence, limit: 1 });
  return ok(res, { ...entry, integrity }, 'Audit entry');
});

const listAnchors = asyncHandler(async (req, res) => {
  const limit = boundedInt(req.query.limit, 50, 200);
  const anchors = await AuditAnchor.find({}).sort({ createdAt: -1 }).limit(limit).lean();
  return ok(res, { anchors }, 'Audit anchors');
});

const createAnchorHandler = asyncHandler(async (req, res) => {
  const note = String(req.body?.note || '').slice(0, 500);
  const anchor = await createAnchor({ anchoredBy: req.user, auto: false, note });
  return created(res, anchor.toObject(), 'Audit chain anchored');
});

const verifyAnchorHandler = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Audit anchor not found');
  const anchor = await AuditAnchor.findById(req.params.id).lean();
  if (!anchor) return fail(res, 404, 'Audit anchor not found');
  const result = await verifyAnchor(anchor);
  return ok(res, result, result.valid ? 'Anchor verified against the audit chain' : 'Anchor verification failed');
});

module.exports = { listAudit, verifyChainHandler, getTaskAudit, getChain, getAuditDetail, listAnchors, createAnchorHandler, verifyAnchorHandler };

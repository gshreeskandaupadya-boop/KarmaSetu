const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');
const AuditAnchor = require('../models/AuditAnchor');
const { verifyAuditChain, createAnchor, verifyAnchor } = require('../services/auditChain');
const { ok, created, fail, asyncHandler } = require('../../../A/server/utils/response');

function boundedInt(value, fallback, maximum) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

const listAudit = asyncHandler(async (req, res) => {
  const filter = {};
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

const getChain = asyncHandler(async (req, res) => {
  const result = await verifyAuditChain({ fromSequence: boundedInt(req.query.fromSequence, 1, Number.MAX_SAFE_INTEGER), limit: boundedInt(req.query.limit, 10000, 50000) });
  return ok(res, result, result.valid ? 'Audit chain verified' : 'Audit chain integrity failure');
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

module.exports = { listAudit, getChain, getAuditDetail, listAnchors, createAnchorHandler, verifyAnchorHandler };

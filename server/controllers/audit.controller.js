const crypto = require('crypto');
const AuditLog = require('../models/AuditLog');
const { ok, asyncHandler } = require('../utils/response');

/**
 * GET /api/audit — read-only Phase I endpoint.
 *
 * Returns the chain newest-first for the table plus a `chain` array in
 * insertion order so the UI can draw linked blocks. The `verified` flag is
 * computed here for display only; the interactive "Verify chain" control is
 * deliberately disabled in this phase (Member D owns the Phase II verifier).
 */
const listAudit = asyncHandler(async (req, res) => {
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 200;

  const entries = await AuditLog.find({})
    .populate('actor', 'name role')
    .sort({ timestamp: 1 })
    .limit(limit)
    .lean();

  const chain = entries.map((entry) => ({
    ...entry,
    actorName: entry.actor?.name || entry.actorName || 'System',
  }));

  return ok(res, chain.slice().reverse(), 'Audit log (read-only in Phase I)');
});

/** GET /api/audit/chain — ordered blocks for the visual chain view. */
const getChain = asyncHandler(async (req, res) => {
  const entries = await AuditLog.find({})
    .populate('actor', 'name role')
    .sort({ timestamp: 1 })
    .limit(500)
    .lean();

  let previous = '';
  const blocks = entries.map((entry) => {
    const expected = crypto
      .createHash('sha256')
      .update(previous + JSON.stringify(entry.payload) + new Date(entry.timestamp).toISOString())
      .digest('hex');

    const block = {
      id: entry._id,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      actorName: entry.actor?.name || entry.actorName || 'System',
      timestamp: entry.timestamp,
      prevHash: entry.prevHash,
      hash: entry.hash,
      linkOk: String(entry.prevHash || '') === String(previous || ''),
      hashOk: expected === entry.hash,
    };

    previous = entry.hash;
    return block;
  });

  return ok(
    res,
    {
      blocks,
      // Informational only — the interactive verifier is Phase II.
      structurallyLinked: blocks.every((block) => block.linkOk),
      note: 'Preview check computed server-side. Interactive verification ships in Phase II.',
    },
    'Audit chain (preview)'
  );
});

module.exports = { listAudit, getChain };

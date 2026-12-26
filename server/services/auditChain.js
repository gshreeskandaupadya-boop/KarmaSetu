const crypto = require('crypto');
const AuditLog = require('../models/AuditLog');

// Process-local FIFO protects the legacy standalone Mongo development setup
// from concurrent request interleaving. For horizontally scaled production,
// run MongoDB as a replica set and use the transaction-backed deployment
// adapter described in docs/security-audit.md; a local mutex is not a
// distributed lock. We fail closed on write errors rather than silently
// claiming an event was audited.
let writeQueue = Promise.resolve();

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Canonical form of a payload, applied on write AND on verify. It drops what the database cannot keep
 * as written: `undefined` values, and empty objects (Mongoose's default `minimize` removes `{}` on save,
 * so an audit row with `jurisdiction: {}` came back without that key and failed verification). Arrays
 * keep their length; `undefined` items become null, as BSON stores them. Dates, ids and null are kept.
 */
function canonicalValue(value) {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : canonicalValue(item)));
  if (!isPlainObject(value)) return value;
  const result = {};
  for (const key of Object.keys(value).sort()) {
    const item = canonicalValue(value[key]);
    if (item === undefined) continue;
    if (isPlainObject(item) && Object.keys(item).length === 0) continue;
    result[key] = item;
  }
  return result;
}

function canonicalPayload(payload) {
  if (payload === undefined || payload === null) return {};
  const canonical = canonicalValue(payload);
  return canonical === undefined ? {} : canonical;
}

function computeHash({ sequence, prevHash, action, entityType, entityId, payload, timestamp, actor }) {
  // Stable serialization and explicit field delimiters prevent ambiguous
  // concatenation. Exact algorithm is shared by verifier and documented.
  const material = JSON.stringify({
    sequence: Number(sequence || 0),
    prevHash: prevHash || '',
    action,
    entityType,
    entityId: String(entityId || ''),
    actor: actor ? String(actor) : '',
    timestamp: new Date(timestamp).toISOString(),
    payload: canonicalPayload(payload),
  });
  return crypto.createHash('sha256').update(material, 'utf8').digest('hex');
}

function appendAudit(event) {
  const operation = writeQueue.then(async () => {
    const timestamp = event.timestamp ? new Date(event.timestamp) : new Date();
    const last = await AuditLog.findOne({}).sort({ sequence: -1 }).select('sequence hash').lean();
    const prevHash = last?.hash || '';
    const sequence = (last?.sequence || 0) + 1;
    const payload = canonicalPayload(event.payload || {});
    const fields = {
      sequence,
      actor: event.actor || undefined,
      actorName: event.actorName || '',
      action: String(event.action),
      entityType: String(event.entityType),
      entityId: String(event.entityId || ''),
      payload,
      prevHash,
      timestamp,
    };
    fields.hash = computeHash({ ...fields, actor: fields.actor });
    return AuditLog.create(fields);
  });
  // Keep the queue usable after a rejected append; the caller still receives
  // the rejection and critical operations can abort.
  writeQueue = operation.catch(() => undefined);
  return operation;
}

async function verifyAuditChain({ fromSequence = 1, limit = 10000 } = {}) {
  const entries = await AuditLog.find({ sequence: { $gte: fromSequence } })
    .sort({ sequence: 1 })
    .limit(Math.min(Math.max(Number(limit) || 10000, 1), 50000))
    .lean();

  // If verification starts after genesis, retrieve the immediate predecessor
  // to validate the first row's link.
  let previous = '';
  if (fromSequence > 1) {
    const predecessor = await AuditLog.findOne({ sequence: fromSequence - 1 }).select('hash').lean();
    if (!predecessor) return { valid: false, checked: 0, firstInvalidSequence: fromSequence, reason: 'missing-predecessor' };
    previous = predecessor.hash;
  }

  let expectedSequence = fromSequence;
  for (const entry of entries) {
    if (entry.sequence !== expectedSequence) {
      return { valid: false, checked: expectedSequence - fromSequence, firstInvalidSequence: expectedSequence, reason: 'sequence-gap' };
    }
    if ((entry.prevHash || '') !== previous) {
      return { valid: false, checked: expectedSequence - fromSequence, firstInvalidSequence: entry.sequence, reason: 'previous-hash-mismatch' };
    }
    const expectedHash = computeHash(entry);
    if (expectedHash !== entry.hash) {
      return { valid: false, checked: expectedSequence - fromSequence, firstInvalidSequence: entry.sequence, reason: 'hash-mismatch' };
    }
    previous = entry.hash;
    expectedSequence += 1;
  }
  return { valid: true, checked: entries.length, firstSequence: entries[0]?.sequence || null, lastSequence: entries.at(-1)?.sequence || null, headHash: previous };
}

const AuditAnchor = require('../models/AuditAnchor');

// Snapshot the current chain head as a new anchor, then record the fact in
// the chain itself. The anchor covers entries [1..sequence]; the audit
// entry appended afterwards does not invalidate it.
async function createAnchor({ anchoredBy = null, auto = false, note = '' } = {}) {
  const head = await AuditLog.findOne({}).sort({ sequence: -1 }).select('sequence hash').lean();
  if (!head) throw new Error('Cannot anchor an empty audit chain');
  const actorId = anchoredBy ? String(anchoredBy._id || anchoredBy) : null;
  const anchor = await AuditAnchor.create({
    sequence: head.sequence,
    hash: head.hash,
    anchoredBy: actorId,
    auto: Boolean(auto),
    note: String(note || '').slice(0, 500),
  });
  await appendAudit({
    action: 'audit.anchor.created',
    entityType: 'AuditAnchor',
    entityId: String(anchor._id),
    actor: actorId || undefined,
    payload: { sequence: anchor.sequence, hash: anchor.hash, auto: Boolean(auto) },
  });
  return anchor;
}

// Create an automatic anchor when the newest one is older than maxAgeMs
// (used by the lease-holding SLA monitor instance, at most once a day).
async function createAnchorIfStale(maxAgeMs = 24 * 60 * 60 * 1000) {
  const latest = await AuditAnchor.findOne({}).sort({ createdAt: -1 }).select('createdAt').lean();
  if (latest && Date.now() - new Date(latest.createdAt).getTime() < maxAgeMs) return null;
  return createAnchor({ auto: true, note: 'Automatic daily anchor from SLA monitor' });
}

// Re-verify the chain prefix [1..anchor.sequence] and compare its head
// with the anchor snapshot. Any later rewrite of history breaks this.
async function verifyAnchor(anchor) {
  if (!anchor) return { valid: false, reason: 'anchor-not-found' };
  const result = await verifyAuditChain({ fromSequence: 1, limit: Number(anchor.sequence) || 1 });
  const valid = result.valid && result.lastSequence === anchor.sequence && result.headHash === anchor.hash;
  return {
    valid,
    sequence: anchor.sequence,
    anchoredHash: anchor.hash,
    recomputedHeadHash: result.headHash || null,
    checked: result.checked,
    ...(valid ? {} : { reason: result.reason || 'head-hash-mismatch' }),
  };
}

module.exports = { appendAudit, verifyAuditChain, computeHash, canonicalPayload, createAnchor, createAnchorIfStale, verifyAnchor };

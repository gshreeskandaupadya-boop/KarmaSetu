const crypto = require('crypto');
const AuditLog = require('../models/AuditLog');

// Process-local FIFO protects the legacy standalone Mongo development setup
// from concurrent request interleaving. For horizontally scaled production,
// run MongoDB as a replica set and use the transaction-backed deployment
// adapter described in docs/security-audit.md; a local mutex is not a
// distributed lock. We fail closed on write errors rather than silently
// claiming an event was audited.
let writeQueue = Promise.resolve();

function canonicalPayload(payload) {
  if (payload === undefined || payload === null) return {};
  if (Array.isArray(payload)) return payload.map(canonicalPayload);
  if (typeof payload !== 'object' || payload instanceof Date) return payload;
  return Object.keys(payload).sort().reduce((result, key) => {
    result[key] = canonicalPayload(payload[key]);
    return result;
  }, {});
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

module.exports = { appendAudit, verifyAuditChain, computeHash, canonicalPayload };

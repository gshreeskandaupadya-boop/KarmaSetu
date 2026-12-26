const mongoose = require('mongoose');

const { Schema } = mongoose;

/**
 * Append-only SHA-256 hash chain (Module 11):
 *   hash = SHA256(JSON.stringify({ sequence, prevHash, action, entityType,
 *     entityId, actor, timestamp, payload }))
 *
 * Threat model (honest): a hash chain detects *post-hoc modification* of
 * stored rows when an independent copy of the head hash exists. It does
 * NOT prevent a database administrator from rewriting the whole chain.
 * Production hardening therefore also requires: restricted DB permissions,
 * read-only audit role, and periodic anchoring of the head hash outside
 * the database (see docs/security-audit.md). The chain is never described
 * as mathematically tamper-proof.
 *
 * Immutability is enforced at model level: updates and deletes throw.
 * Writes go through services/auditChain.js which serialises appends.
 */
const auditLogSchema = new Schema(
  {
    sequence: { type: Number, required: true, unique: true, index: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorName: { type: String, default: '' },
    action: { type: String, required: true, trim: true, index: true },
    entityType: { type: String, required: true, trim: true, index: true },
    entityId: { type: String, default: '' },
    payload: { type: Schema.Types.Mixed, default: {} },
    prevHash: { type: String, default: '' },
    hash: { type: String, default: '', index: true },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, timestamp: 1 });

function immutableError() {
  const err = new Error('Audit records are append-only and cannot be modified or deleted');
  err.status = 403;
  return err;
}

auditLogSchema.pre('save', function rejectExistingAuditMutation() {
  if (!this.isNew) throw immutableError();
});

auditLogSchema.pre('updateOne', function throwOnUpdate() {
  throw immutableError();
});
auditLogSchema.pre('updateMany', function throwOnUpdateMany() {
  throw immutableError();
});
auditLogSchema.pre('findOneAndUpdate', function throwOnFindOneAndUpdate() {
  throw immutableError();
});
auditLogSchema.pre('deleteOne', function throwOnDelete() {
  throw immutableError();
});
auditLogSchema.pre('deleteMany', function throwOnDeleteMany() {
  throw immutableError();
});

module.exports = mongoose.model('AuditLog', auditLogSchema);

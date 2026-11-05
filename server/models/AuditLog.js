const mongoose = require('mongoose');

const { Schema } = mongoose;

/**
 * Append-only hash chain:
 *   hash = SHA256(prevHash + JSON.stringify(payload) + timestamp)
 * Phase I keeps the model and a stub writer only; real chaining and
 * verification are Phase II (Member D) work.
 */
const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorName: { type: String, default: '' },
    action: { type: String, required: true, trim: true, index: true },
    entityType: { type: String, required: true, trim: true },
    entityId: { type: String, default: '' },
    payload: { type: Schema.Types.Mixed, default: {} },
    prevHash: { type: String, default: '' },
    hash: { type: String, default: '', index: true },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

auditLogSchema.index({ timestamp: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);

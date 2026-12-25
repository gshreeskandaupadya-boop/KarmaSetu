const mongoose = require('mongoose');

const { Schema } = mongoose;

// An anchor for the audit hash chain: a snapshot of the chain head
// (sequence + hash) at a point in time. Anchoring does not replace the
// chain — it gives an independent party something to compare against
// later, so history rewriting after the anchor point stays detectable
// even to someone who never sees the live database.
const auditAnchorSchema = new Schema(
  {
    sequence: { type: Number, required: true, index: true },
    hash: { type: String, required: true, trim: true },
    anchoredBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    auto: { type: Boolean, default: false },
    note: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AuditAnchor', auditAnchorSchema);

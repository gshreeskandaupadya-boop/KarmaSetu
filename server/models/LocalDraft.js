const mongoose = require('mongoose');
const { Schema } = mongoose;

// A private, per-user saved form (contract §5). Keyed by the client's draft key.
const localDraftSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  key: { type: String, required: true, trim: true, maxlength: 120 },
  data: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });

localDraftSchema.index({ owner: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('LocalDraft', localDraftSchema);

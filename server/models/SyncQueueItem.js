const mongoose = require('mongoose');
const { Schema } = mongoose;

const SYNC_STATUSES = ['queued', 'uploading', 'failed', 'synced'];

// One offline evidence submission waiting to be applied (contract §5). Photos are stored in GridFS
// when the item is queued, and removed once the evidence record has been created from them.
const syncQueueItemSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  clientId: { type: String, required: true, trim: true, maxlength: 80 },
  kind: { type: String, enum: ['evidence'], default: 'evidence' },
  task: { type: Schema.Types.ObjectId, ref: 'Task', required: true },
  payload: { type: Schema.Types.Mixed, default: {} },
  photoKeys: { type: [String], default: [] },
  status: { type: String, enum: SYNC_STATUSES, default: 'queued', index: true },
  attempts: { type: Number, default: 0, min: 0 },
  lastError: { type: String, default: '' },
  evidence: { type: Schema.Types.ObjectId, ref: 'Evidence', default: null },
}, { timestamps: true });

syncQueueItemSchema.index({ owner: 1, clientId: 1 }, { unique: true });
syncQueueItemSchema.statics.STATUSES = SYNC_STATUSES;

module.exports = mongoose.model('SyncQueueItem', syncQueueItemSchema);

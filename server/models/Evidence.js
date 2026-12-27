const mongoose = require('mongoose');
const { translationPlugin } = require('../services/translationService');

const { Schema } = mongoose;

const EVIDENCE_STATUS = ['submitted', 'validated', 'rejected'];

/**
 * Evidence is append-only for its *original* capture fields (photo, coords,
 * timestamps, remarks): the controller never edits them and no update route
 * exists for them. Verification metadata (status / verifiedBy / reason) is
 * the only mutable part and is itself audited — the original record is
 * always preserved (Module 5/11).
 */
const reviewHistorySchema = new Schema({
  action: { type: String, enum: ['flagged', 'validated', 'rejected'], required: true },
  by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  at: { type: Date, default: Date.now },
  reason: { type: String, trim: true, maxlength: 1000, default: '' },
}, { _id: false });

const discrepancyFlagSchema = new Schema({
  active: { type: Boolean, default: false },
  reason: { type: String, trim: true, maxlength: 1000, default: '' },
  flaggedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  flaggedAt: { type: Date, default: null },
  resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  resolvedAt: { type: Date, default: null },
  resolutionNote: { type: String, trim: true, maxlength: 1000, default: '' },
}, { _id: false });

const evidenceSchema = new Schema(
  {
    task: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // photoPath is an authenticated API route, never a public static URL.
    photoPath: { type: String, default: '' },
    // GridFS id of the first photo (see services/photoStore.js). Legacy rows may hold a disk filename.
    storageKey: { type: String, default: '', select: false },
    // GridFS ids of additional photos submitted with the same evidence.
    extraPhotoKeys: { type: [String], default: [], select: false },
    originalName: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    sizeBytes: { type: Number, default: 0 },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    capturedAt: { type: Date, required: true },
    remarks: { type: String, trim: true, default: '' },
    geoSource: { type: String, enum: ['browser', 'manual', 'worksite'], default: 'browser' },
    // Verification (Module 6). Never presented as GPS-verified when manual.
    status: { type: String, enum: EVIDENCE_STATUS, default: 'submitted', index: true },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, default: '' },
    discrepancyFlag: { type: discrepancyFlagSchema, default: () => ({}) },
    reviewHistory: { type: [reviewHistorySchema], default: [] },
    // Corrective-action supporting evidence links back to its issue (M5/M8).
    purpose: { type: String, enum: ['original', 'corrective'], default: 'original' },
    issue: { type: Schema.Types.ObjectId, ref: 'Issue', default: null },
    // Client-computed 64-bit perceptual hash (dHash hex) of the photo and
    // the closest earlier look-alike found at upload time, if any. Advisory
    // only — flagged for reviewers, never auto-rejected.
    perceptualHash: { type: String, trim: true, default: '' },
    possibleDuplicateOf: { type: Schema.Types.ObjectId, ref: 'Evidence', default: null },
    duplicateDistance: { type: Number, default: null },
    idempotencyKey: { type: String, trim: true, maxlength: 128, default: undefined },
  },
  { timestamps: true }
);

evidenceSchema.index({ task: 1, createdAt: -1 });
evidenceSchema.index({ task: 1, purpose: 1 }, { unique: true, partialFilterExpression: { purpose: 'original' } });
evidenceSchema.index({ issue: 1 });
evidenceSchema.index(
  { task: 1, submittedBy: 1, idempotencyKey: 1 },
  // MongoDB partial indexes do not support $ne. A string greater than the
  // empty string preserves the idempotency contract while excluding missing
  // and blank keys from this unique index.
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } }
);

evidenceSchema.statics.EVIDENCE_STATUS = EVIDENCE_STATUS;


evidenceSchema.plugin(translationPlugin);

module.exports = mongoose.model('Evidence', evidenceSchema);

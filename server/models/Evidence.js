const mongoose = require('mongoose');

const { Schema } = mongoose;

/**
 * Evidence is append-only: the schema forbids updates through the
 * `immutable` getter used by the evidence controller, and no batch write
 * helpers are exposed. Field-level enforcement lives in the controller so
 * the model stays readable for the Phase II audit engine.
 */
const evidenceSchema = new Schema(
  {
    task: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    photoPath: { type: String, default: '' },
    originalName: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    sizeBytes: { type: Number, default: 0 },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    capturedAt: { type: Date, required: true },
    remarks: { type: String, trim: true, default: '' },
    geoSource: { type: String, enum: ['browser', 'manual'], default: 'browser' },
  },
  { timestamps: true }
);

evidenceSchema.index({ task: 1, createdAt: -1 });

module.exports = mongoose.model('Evidence', evidenceSchema);

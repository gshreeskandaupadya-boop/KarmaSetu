const mongoose = require('mongoose');
const { translationPlugin } = require('../services/translationService');

const { Schema } = mongoose;

// `assigned` = work outstanding (contract §4 vocabulary); `rejected` = returned after
// the old issue-level verification; `submitted` = evidence attached, awaiting verification.
const ACTION_STATUS = ['assigned', 'submitted', 'verified', 'rejected'];

/**
 * Corrective action (Module 8). One issue may have several actions over
 * time (rework after failed verification creates a new action; history is
 * preserved, never overwritten).
 */
const correctiveActionSchema = new Schema(
  {
    issue: { type: Schema.Types.ObjectId, ref: 'Issue', required: true, index: true },
    // Contract reference CA-#### (services/referenceCodes.js). Unset on records created before this field.
    code: { type: String, trim: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    description: { type: String, required: true, trim: true },
    deadline: { type: Date, default: null },
    status: { type: String, enum: ACTION_STATUS, default: 'assigned', index: true },
    progressNote: { type: String, trim: true, default: '' },
    evidence: { type: Schema.Types.ObjectId, ref: 'Evidence', default: null },
    submittedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    verificationNote: { type: String, trim: true, default: '' },
    history: {
      type: [
        new Schema(
          {
            status: { type: String, enum: ACTION_STATUS },
            at: { type: Date, default: Date.now },
            by: { type: Schema.Types.ObjectId, ref: 'User' },
            note: { type: String, default: '' },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

correctiveActionSchema.index({ issue: 1, createdAt: -1 });
correctiveActionSchema.index({ assignedTo: 1, status: 1 });
correctiveActionSchema.index({ code: 1 }, { unique: true, sparse: true });

correctiveActionSchema.statics.ACTION_STATUS = ACTION_STATUS;

// Translation middleware adds per-field original/EN/KN/HI metadata.
correctiveActionSchema.plugin(translationPlugin);

module.exports = mongoose.model('CorrectiveAction', correctiveActionSchema);

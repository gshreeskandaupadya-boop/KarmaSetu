const mongoose = require('mongoose');
const { translationPlugin } = require('../services/translationService');

const { Schema } = mongoose;

const ISSUE_TYPES = ['validation_failed', 'sla_breach', 'grievance', 'quality', 'other'];
const ISSUE_SEVERITIES = ['low', 'medium', 'high', 'critical'];
const ISSUE_STATUS = ['open', 'escalated', 'corrective_action', 'verification', 'closed'];

/**
 * Issue lifecycle (Modules 6–9):
 *   open → escalated → corrective_action → verification → closed
 * Verification failure returns the issue to `corrective_action` (rework).
 * Closure is only reachable from `verification` after an authorized
 * successful verification (enforced in the issue service, never the UI).
 * Every transition appends to `timeline` and writes an audit entry.
 */
const issueSchema = new Schema(
  {
    task: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    workflow: { type: Schema.Types.ObjectId, ref: 'WorkflowDefinition' },
    workflowVersion: { type: Number, default: 1 },
    raisedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Human-readable grievance/issue reference, e.g. KS-2026-0007 (M7).
    referenceNumber: { type: String, trim: true, default: '', index: true },
    type: { type: String, enum: ISSUE_TYPES, default: 'other', index: true },
    severity: { type: String, enum: ISSUE_SEVERITIES, default: 'medium', index: true },
    description: { type: String, required: true, trim: true },
    status: { type: String, enum: ISSUE_STATUS, default: 'open', index: true },
    // Seeded demo rows only; cleared by the seeder. Live rows never set it.
    isSynthetic: { type: Boolean, default: false, index: true },
    routedTo: { type: Schema.Types.ObjectId, ref: 'User' },
    routedToRole: { type: String, trim: true, default: '' },
    slaDueAt: { type: Date },
    escalatedAt: { type: Date, default: null },
    overdueNotifiedAt: { type: Date, default: null, index: true },
    closedAt: { type: Date, default: null },
    closedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verificationNote: { type: String, trim: true, default: '' },
    // An escalation is open while escalatedAt is set and escalationResolution is empty (module 4).
    escalationResolution: {
      type: new Schema({
        resolvedAt: { type: Date, required: true },
        resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        note: { type: String, trim: true, maxlength: 1000, default: '' },
      }, { _id: false }),
      default: null,
    },
    timeline: {
      type: [
        new Schema(
          {
            status: { type: String, enum: ISSUE_STATUS },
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

issueSchema.index({ status: 1, severity: 1 });
issueSchema.index({ slaDueAt: 1 });

issueSchema.statics.ISSUE_TYPES = ISSUE_TYPES;
issueSchema.statics.ISSUE_SEVERITIES = ISSUE_SEVERITIES;
issueSchema.statics.ISSUE_STATUS = ISSUE_STATUS;


issueSchema.plugin(translationPlugin);

module.exports = mongoose.model('Issue', issueSchema);

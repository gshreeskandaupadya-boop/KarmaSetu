const mongoose = require('mongoose');

const { Schema } = mongoose;

const ISSUE_TYPES = ['validation_failed', 'sla_breach', 'grievance', 'quality', 'other'];
const ISSUE_SEVERITIES = ['low', 'medium', 'high', 'critical'];
const ISSUE_STATUS = ['open', 'escalated', 'corrective_action', 'verification', 'closed'];

/**
 * Phase I stores the issue shape only. The escalation / corrective action /
 * verification workflow is intentionally NOT executed yet, so the status
 * enum and `timeline` placeholder are kept for Phase II.
 */
const issueSchema = new Schema(
  {
    task: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    raisedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ISSUE_TYPES, default: 'other', index: true },
    severity: { type: String, enum: ISSUE_SEVERITIES, default: 'medium', index: true },
    description: { type: String, required: true, trim: true },
    status: { type: String, enum: ISSUE_STATUS, default: 'open', index: true },
    // Simulation flag: Phase I has no escalation job, so seeded demo issues
    // are marked `synthetic` and only those records are cleared by the seeder.
    isSynthetic: { type: Boolean, default: false, index: true },
    routedTo: { type: Schema.Types.ObjectId, ref: 'User' },
    slaDueAt: { type: Date },
    timeline: { type: [new Schema({}, { _id: false, strict: false })], default: [] },
  },
  { timestamps: true }
);

issueSchema.statics.ISSUE_TYPES = ISSUE_TYPES;
issueSchema.statics.ISSUE_SEVERITIES = ISSUE_SEVERITIES;
issueSchema.statics.ISSUE_STATUS = ISSUE_STATUS;

module.exports = mongoose.model('Issue', issueSchema);

const mongoose = require('mongoose');
const { Schema } = mongoose;

const draftStageSchema = new Schema({
  key: { type: String, required: true, trim: true },
  label: { type: String, required: true, trim: true, maxlength: 100 },
  slaHours: { type: Number, required: true, min: 0, max: 2000 },
}, { _id: false });

const draftEvidenceRulesSchema = new Schema({
  minPhotos: { type: Number, min: 0, max: 10, default: 1 },
  requireLocation: { type: Boolean, default: true },
  requireRemark: { type: Boolean, default: false },
  maxSizeMb: { type: Number, min: 1, max: 5, default: 5 },
  allowedFormats: { type: [String], default: ['jpg', 'jpeg', 'png'] },
}, { _id: false });

// One editable draft per scheme. Saving a draft never changes the live published version.
const workflowDraftSchema = new Schema({
  scheme: { type: Schema.Types.ObjectId, ref: 'Scheme', required: true, unique: true, index: true },
  name: { type: String, trim: true, default: '', maxlength: 120 },
  stages: { type: [draftStageSchema], default: [] },
  evidenceRules: { type: draftEvidenceRulesSchema, default: () => ({}) },
  reviewChecklist: { type: [String], default: [] },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('WorkflowDraft', workflowDraftSchema);

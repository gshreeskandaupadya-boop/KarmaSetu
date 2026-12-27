const mongoose = require('mongoose');
const { Schema } = mongoose;
const { APP_ROLES } = require('./User');

const stageSchema = new Schema({
  key: { type: String, required: true, trim: true, match: /^[a-zA-Z0-9_-]+$/ },
  label: { type: String, required: true, trim: true, maxlength: 100 },
  order: { type: Number, required: true, min: 0 },
  permittedRoles: { type: [{ type: String, enum: APP_ROLES }], default: [] },
  slaHours: { type: Number, min: 0 },
  requiredEvidence: { type: [String], default: [] },
}, { _id: false });

const evidenceRequirementsSchema = new Schema({
  photo: { type: Boolean, default: true },
  // Builder-managed minimum photo count. When absent, `photo` decides (1 or 0).
  minPhotos: { type: Number, min: 0, max: 10 },
  geoTag: { type: Boolean, default: true },
  timestamp: { type: Boolean, default: true },
  remarks: { type: Boolean, default: false },
  maxPhotoMb: { type: Number, default: 5, min: 1, max: 5 },
  allowedFormats: { type: [String], default: undefined },
  allowedMimeTypes: { type: [String], default: ['image/jpeg', 'image/png'] },
}, { _id: false });

// Workflow builder configuration (contract §3). Stored with each published version so the
// builder screen can show what is live. The task state machine still uses `stages`/`transitions`.
const builderStageSchema = new Schema({
  key: { type: String, required: true, trim: true },
  label: { type: String, required: true, trim: true, maxlength: 100 },
  slaHours: { type: Number, required: true, min: 0, max: 2000 },
}, { _id: false });

const builderSchema = new Schema({
  stages: { type: [builderStageSchema], default: [] },
  reviewChecklist: { type: [String], default: [] },
}, { _id: false });

const escalationRuleSchema = new Schema({
  key: { type: String, trim: true },
  label: { type: String, trim: true },
  afterHours: { type: Number, min: 0 },
  toRole: { type: String, enum: APP_ROLES, default: 'Officer' },
  severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
}, { _id: false });

const issueTransitionSchema = new Schema({
  from: { type: String, required: true, trim: true },
  to: { type: String, required: true, trim: true },
  permittedRoles: { type: [{ type: String, enum: APP_ROLES }], default: [] },
  requiresNote: { type: Boolean, default: false },
}, { _id: false });

const transitionSchema = new Schema({
  from: { type: String, required: true, trim: true },
  to: { type: String, required: true, trim: true },
  permittedRoles: { type: [{ type: String, enum: APP_ROLES }], default: [] },
  requiresEvidence: { type: Boolean, default: false },
  requiresNote: { type: Boolean, default: false },
}, { _id: false });

const workflowDefinitionSchema = new Schema({
  scheme: { type: Schema.Types.ObjectId, ref: 'Scheme', required: true, index: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
  version: { type: Number, default: 1, min: 1 },
  stages: { type: [stageSchema], default: [] },
  transitions: { type: [transitionSchema], default: [] },
  issueTransitions: { type: [issueTransitionSchema], default: [] },
  evidenceRequirements: { type: evidenceRequirementsSchema, default: () => ({}) },
  escalationRules: { type: [escalationRuleSchema], default: [] },
  builder: { type: builderSchema, default: null },
  isActive: { type: Boolean, default: true, index: true },
  activatedAt: { type: Date, default: Date.now },
  deactivatedAt: { type: Date, default: null },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  changeSummary: { type: String, trim: true, default: '' },
}, { timestamps: true });

workflowDefinitionSchema.index({ scheme: 1, version: 1 }, { unique: true });
workflowDefinitionSchema.index({ scheme: 1, version: -1 });
workflowDefinitionSchema.index({ scheme: 1, isActive: 1 });

workflowDefinitionSchema.statics.validateDefinition = function validateDefinition(definition) {
  const errors = [];
  const stages = definition.stages || [];
  if (stages.length < 2) errors.push('A workflow must contain at least two stages');
  const keys = new Set();
  stages.forEach((stage, index) => {
    if (!stage.key || keys.has(stage.key)) errors.push(`Stage ${index + 1} must have a unique key`);
    keys.add(stage.key);
    if (!stage.label) errors.push(`Stage ${index + 1} must have a label`);
  });
  const orders = stages.map((stage) => Number(stage.order));
  if (new Set(orders).size !== orders.length) errors.push('Stage order values must be unique');
  const known = new Set(stages.map((stage) => stage.key));
  for (const transition of definition.transitions || []) {
    if (!known.has(transition.from) || !known.has(transition.to)) errors.push(`Transition ${transition.from} → ${transition.to} references an unknown stage`);
    if (transition.from === transition.to) errors.push(`Transition ${transition.from} → ${transition.to} cannot be a self transition`);
  }
  if (definition.evidenceRequirements?.maxPhotoMb > 5) errors.push('Photo limit cannot exceed 5 MB');
  return errors;
};

module.exports = mongoose.model('WorkflowDefinition', workflowDefinitionSchema);

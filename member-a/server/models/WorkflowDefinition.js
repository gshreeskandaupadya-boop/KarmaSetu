const mongoose = require('mongoose');

const { Schema } = mongoose;

const stageSchema = new Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
    permittedRoles: {
      type: [{ type: String, enum: ['Supervisor', 'Officer', 'Admin'] }],
      default: [],
    },
    slaHours: { type: Number, min: 0 },
  },
  { _id: false }
);

const evidenceRequirementsSchema = new Schema(
  {
    photo: { type: Boolean, default: true },
    geoTag: { type: Boolean, default: true },
    timestamp: { type: Boolean, default: true },
    remarks: { type: Boolean, default: false },
    maxPhotoMb: { type: Number, default: 5 },
  },
  { _id: false }
);

const escalationRuleSchema = new Schema(
  {
    key: { type: String, trim: true },
    label: { type: String, trim: true },
    afterHours: { type: Number, min: 0 },
    toRole: { type: String, enum: ['Supervisor', 'Officer', 'Admin'], default: 'Officer' },
    severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
  },
  { _id: false }
);

const workflowDefinitionSchema = new Schema(
  {
    scheme: { type: Schema.Types.ObjectId, ref: 'Scheme', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    version: { type: Number, default: 1 },
    stages: { type: [stageSchema], default: [] },
    evidenceRequirements: { type: evidenceRequirementsSchema, default: () => ({}) },
    escalationRules: { type: [escalationRuleSchema], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

workflowDefinitionSchema.index({ scheme: 1, version: -1 });

module.exports = mongoose.model('WorkflowDefinition', workflowDefinitionSchema);

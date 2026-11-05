const mongoose = require('mongoose');

const { Schema } = mongoose;

const TASK_STATUS = ['assigned', 'in_progress', 'evidence_submitted'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

const worksiteSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
  },
  { _id: false }
);

const taskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    scheme: { type: Schema.Types.ObjectId, ref: 'Scheme', required: true, index: true },
    worksite: { type: worksiteSchema, required: true },
    jurisdiction: {
      type: new Schema(
        {
          district: { type: String, trim: true, default: '' },
          block: { type: String, trim: true, default: '' },
          gramPanchayat: { type: String, trim: true, default: '' },
        },
        { _id: false }
      ),
      default: () => ({}),
    },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    priority: { type: String, enum: PRIORITIES, default: 'medium' },
    deadline: { type: Date },
    status: { type: String, enum: TASK_STATUS, default: 'assigned', index: true },
    currentStage: {
      key: { type: String, trim: true, default: '' },
      label: { type: String, trim: true, default: '' },
    },
    workflow: { type: Schema.Types.ObjectId, ref: 'WorkflowDefinition' },
    // Simulated cross-scheme references only — no live NMMS / e-Shram calls.
    externalRefs: {
      nmmsRef: { type: String, trim: true, default: '' },
      eShramRef: { type: String, trim: true, default: '' },
    },
    statusHistory: {
      type: [
        new Schema(
          {
            status: { type: String, enum: TASK_STATUS },
            stageKey: { type: String, default: '' },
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

taskSchema.index({ scheme: 1, status: 1 });
taskSchema.index({ 'jurisdiction.block': 1, 'jurisdiction.gramPanchayat': 1 });

taskSchema.statics.TASK_STATUS = TASK_STATUS;
taskSchema.statics.PRIORITIES = PRIORITIES;

module.exports = mongoose.model('Task', taskSchema);

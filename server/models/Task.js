const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { translationPlugin } = require('../services/translationService');

const { Schema } = mongoose;
const Counter = require('./Counter');

/** Human task reference used by the contract (`:ref`), e.g. KS-1042. */
const TASK_CODE_BASE = 1000;

/**
 * Task lifecycle statuses. The first three preserve Phase I behaviour;
 * `validated` and `closed` complete the lifecycle (Modules 6/9):
 *   assigned → in_progress → evidence_submitted → validated → closed
 * The workflow *stage* (currentStage) is the fine-grained position driven
 * by the workflow engine; `status` is the coarse operational state.
 */
const TASK_STATUS = ['assigned', 'in_progress', 'evidence_submitted', 'validated', 'closed'];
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
    code: { type: String, trim: true, unique: true, sparse: true, index: true },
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
    // Pinned at creation: the workflow version that governs this task.
    // Later workflow edits never retroactively change in-flight tasks (M3).
    workflow: { type: Schema.Types.ObjectId, ref: 'WorkflowDefinition' },
    workflowVersion: { type: Number, default: 1 },
    // Unguessable per-task token for the public QR status page
    // (/track/:token). View-only; exposes no personal data. Sparse so any
    // pre-existing rows simply have no public link until backfilled.
    publicToken: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
      index: true,
      default: () => crypto.randomBytes(18).toString('hex'),
    },
    // Simulated cross-scheme references only — no live NMMS / e-Shram calls.
    externalRefs: {
      nmmsRef: { type: String, trim: true, default: '' },
      eShramRef: { type: String, trim: true, default: '' },
      misRef: { type: String, trim: true, default: '' },
    },
    // Set by review approval or by a verified correction; required before closure.
    verificationPassed: { type: Boolean, default: false },
    closure: {
      remark: { type: String, trim: true, maxlength: 1000, default: '' },
      closedAt: { type: Date, default: null },
      closedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    },
    assignmentHistory: {
      type: [
        new Schema(
          {
            assignedTo: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            at: { type: Date, default: Date.now },
            note: { type: String, trim: true, maxlength: 500, default: '' },
          },
          { _id: false }
        ),
      ],
      default: [],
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
taskSchema.index({ assignedTo: 1, status: 1 });
taskSchema.index({ 'externalRefs.nmmsRef': 1 });
taskSchema.index({ 'externalRefs.eShramRef': 1 });
taskSchema.index({ 'externalRefs.misRef': 1 });

// Assign the next KS-#### code atomically when a task is first saved.
taskSchema.pre('validate', async function assignTaskCode() {
  if (this.isNew && !this.code) this.code = `KS-${TASK_CODE_BASE + (await Counter.next('task-code'))}`;
});

taskSchema.statics.TASK_STATUS = TASK_STATUS;
taskSchema.statics.PRIORITIES = PRIORITIES;
taskSchema.statics.TASK_CODE_BASE = TASK_CODE_BASE;


taskSchema.plugin(translationPlugin);

module.exports = mongoose.model('Task', taskSchema);

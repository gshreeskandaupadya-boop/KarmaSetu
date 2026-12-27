const mongoose = require('mongoose');
const { translationPlugin } = require('../services/translationService');

const { Schema } = mongoose;

/** Task comments / clarifications (Module 4). Append-only. */
const taskCommentSchema = new Schema(
  {
    task: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

taskCommentSchema.index({ task: 1, createdAt: 1 });

// Translation middleware adds per-field original/EN/KN/HI metadata.
taskCommentSchema.plugin(translationPlugin);

module.exports = mongoose.model('TaskComment', taskCommentSchema);

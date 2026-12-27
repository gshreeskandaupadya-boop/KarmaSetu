const mongoose = require('mongoose');
const { translationPlugin } = require('../services/translationService');

const { Schema } = mongoose;

const NOTIFICATION_TYPES = [
  'assignment',
  'evidence_submitted',
  'validation',
  'escalation',
  'sla_overdue',
  'corrective_action',
  'verification',
  'closure',
  'comment',
  'system',
];

/**
 * In-app notifications (Module 14). Email delivery is optional and only
 * claimed when a provider is configured — see notificationService.
 */
const notificationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: NOTIFICATION_TYPES, default: 'system', index: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, trim: true, default: '' },
    entityType: { type: String, trim: true, default: '' },
    entityId: { type: String, trim: true, default: '' },
    link: { type: String, trim: true, default: '' },
    dedupeKey: { type: String, trim: true, default: undefined },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ user: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });

notificationSchema.statics.NOTIFICATION_TYPES = NOTIFICATION_TYPES;


notificationSchema.plugin(translationPlugin);

module.exports = mongoose.model('Notification', notificationSchema);

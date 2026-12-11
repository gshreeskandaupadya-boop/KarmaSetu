const mongoose = require('mongoose');
const { Schema } = mongoose;

/** Shared fixed-window login failure counters; key is a keyed hash of client IP. */
const loginAttemptBucketSchema = new Schema({
  key: { type: String, required: true },
  window: { type: Number, required: true },
  failures: { type: Number, required: true, min: 0, default: 0 },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

loginAttemptBucketSchema.index({ key: 1, window: 1 }, { unique: true });
loginAttemptBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('LoginAttemptBucket', loginAttemptBucketSchema);

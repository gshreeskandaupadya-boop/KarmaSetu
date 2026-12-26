const mongoose = require('mongoose');
const { Schema } = mongoose;

/** Shared fixed-window login-attempt counters; successful credential checks release their atomic reservation. */
const loginAttemptBucketSchema = new Schema({
  key: { type: String, required: true },
  window: { type: Number, required: true },
  failures: { type: Number, required: true, min: 0, default: 0 },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

loginAttemptBucketSchema.index({ key: 1, window: 1 }, { unique: true });
loginAttemptBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('LoginAttemptBucket', loginAttemptBucketSchema);

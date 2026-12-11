const mongoose = require('mongoose');

const { Schema } = mongoose;

/**
 * Application roles. Worker was added in the full build (Module 1/15);
 * the three Phase I roles are unchanged so existing accounts keep working.
 * Additional roles can be introduced by extending this list + the
 * permission matrix in middleware/scope.js (controlled configuration).
 */
const APP_ROLES = ['Supervisor', 'Officer', 'Admin', 'Worker'];

const jurisdictionSchema = new Schema(
  {
    district: { type: String, trim: true, default: '' },
    block: { type: String, trim: true, default: '' },
    gramPanchayat: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: APP_ROLES, required: true, index: true },
    schemes: [{ type: Schema.Types.ObjectId, ref: 'Scheme', index: true }],
    jurisdiction: { type: jurisdictionSchema, default: () => ({}) },
    isActive: { type: Boolean, default: true },
    // Password-reset workflow (Module 1). Only the hash is stored; the raw
    // token is never persisted. Email delivery is optional (see auth
    // controller) — without a provider the token is logged in dev only.
    passwordResetTokenHash: { type: String, default: '', select: false },
    passwordResetExpiresAt: { type: Date, default: null, select: false },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    name: this.name,
    email: this.email,
    role: this.role,
    schemes: this.schemes,
    jurisdiction: this.jurisdiction,
    isActive: this.isActive,
  };
};

userSchema.statics.APP_ROLES = APP_ROLES;

module.exports = mongoose.model('User', userSchema);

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
    district: { type: String, trim: true, maxlength: 120, default: '' },
    block: { type: String, trim: true, maxlength: 120, default: '' },
    gramPanchayat: { type: String, trim: true, maxlength: 120, default: '' },
  },
  { _id: false }
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
      index: true,
    },
    passwordHash: { type: String, required: true, minlength: 60, maxlength: 60, match: /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, select: false },
    role: { type: String, enum: APP_ROLES, required: true, index: true },
    schemes: [{ type: Schema.Types.ObjectId, ref: 'Scheme', index: true }],
    jurisdiction: { type: jurisdictionSchema, default: () => ({}) },
    // Self-service profile fields (GET/PATCH /api/me). Role and scope
    // (jurisdiction) are Admin-managed and are never writable via /api/me.
    employeeId: { type: String, trim: true, maxlength: 50, default: '' },
    phone: { type: String, trim: true, maxlength: 20, default: '' },
    language: { type: String, enum: ['en', 'kn', 'hi'], default: 'en' },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    // Per-account sign-in lockout (config/lockout.js). Reset on success and on unlock.
    failedLoginCount: { type: Number, default: 0, min: 0 },
    lockedUntil: { type: Date, default: null },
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
    mustChangePassword: Boolean(this.mustChangePassword),
  };
};

userSchema.statics.APP_ROLES = APP_ROLES;

module.exports = mongoose.model('User', userSchema);

const mongoose = require('mongoose');

const { Schema } = mongoose;

const APP_ROLES = ['Supervisor', 'Officer', 'Admin'];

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
  };
};

userSchema.statics.APP_ROLES = APP_ROLES;

module.exports = mongoose.model('User', userSchema);

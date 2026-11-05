const mongoose = require('mongoose');

const { Schema } = mongoose;

const SCHEME_CODES = ['VBGRAMG', 'JJM', 'SBMG'];

const schemeSchema = new Schema(
  {
    code: { type: String, enum: SCHEME_CODES, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

schemeSchema.statics.SCHEME_CODES = SCHEME_CODES;

module.exports = mongoose.model('Scheme', schemeSchema);

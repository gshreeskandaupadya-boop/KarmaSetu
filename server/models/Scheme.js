const mongoose = require('mongoose');

const { Schema } = mongoose;

const SCHEME_CODES = ['VBGRAMG', 'JJM', 'SBMG'];

const schemeSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, index: true, uppercase: true, trim: true, match: /^[A-Z0-9_-]{2,20}$/ },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

schemeSchema.statics.SCHEME_CODES = SCHEME_CODES;

module.exports = mongoose.model('Scheme', schemeSchema);

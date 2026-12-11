const mongoose = require('mongoose');
const { Schema } = mongoose;

const sessionSchema = new Schema({
  tokenId: { type: String, required: true, unique: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null, index: true },
  userAgent: { type: String, default: '', maxlength: 300 },
  createdIp: { type: String, default: '', maxlength: 64 },
}, { timestamps: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('Session', sessionSchema);

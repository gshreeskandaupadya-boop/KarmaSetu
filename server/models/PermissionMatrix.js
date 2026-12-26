const mongoose = require('mongoose');
const permissionMatrixSchema = new mongoose.Schema({
  _id: { type: String, default: 'global' },
  permissions: { type: mongoose.Schema.Types.Mixed, required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true, versionKey: false });
permissionMatrixSchema.statics.GLOBAL_ID = 'global';
module.exports = mongoose.model('PermissionMatrix', permissionMatrixSchema);

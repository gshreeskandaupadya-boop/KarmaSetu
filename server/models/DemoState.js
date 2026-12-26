const mongoose = require('mongoose');
const { Schema } = mongoose;

// Singleton (key 'global') holding the demo switches (contract §9). Stored in MongoDB so every API
// instance sees the same simulated network state and clock.
const demoStateSchema = new Schema({
  key: { type: String, required: true, unique: true, default: 'global' },
  offline: { type: Boolean, default: false },
  offsetHours: { type: Number, default: 0, min: 0 },
  failNextUpload: { type: Boolean, default: false },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('DemoState', demoStateSchema);

'use strict';

const mongoose = require('mongoose');

const villageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120, unique: true },
    block: { type: String, trim: true, maxlength: 120, default: '' },
    district: { type: String, trim: true, maxlength: 120, default: '' },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Village', villageSchema);

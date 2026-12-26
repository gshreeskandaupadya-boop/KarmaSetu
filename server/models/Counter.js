'use strict';

const mongoose = require('mongoose');

/** Atomic named sequences (e.g. task codes). One document per sequence name. */
const counterSchema = new mongoose.Schema(
  { _id: { type: String, required: true }, seq: { type: Number, default: 0, min: 0 } },
  { versionKey: false }
);

/** Atomically increments and returns the next value of a named sequence. */
counterSchema.statics.next = async function next(name) {
  const doc = await this.findByIdAndUpdate(
    name,
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', projection: { seq: 1 } }
  ).lean();
  return doc.seq;
};

module.exports = mongoose.model('Counter', counterSchema);

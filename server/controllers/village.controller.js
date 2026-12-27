'use strict';

const mongoose = require('mongoose');
const Village = require('../models/Village');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const { ALLOWED_VILLAGES } = require('../config/villages');

/** GET /api/villages — returns DB-managed active villages (falls back to config list if collection is empty). */
const listVillages = asyncHandler(async (req, res) => {
  // The fixed contract list is also the safe offline/demo fallback. Avoid
  // buffering a Mongoose query when no database connection exists.
  if (mongoose.connection.readyState !== 1) return ok(res, [...ALLOWED_VILLAGES], 'Villages');
  const rows = await Village.find({ isActive: true }).sort({ name: 1 }).lean();
  if (rows.length > 0) {
    if (req.query.detailed === 'true') return ok(res, rows, 'Villages');
    return ok(res, rows.map((r) => r.name), 'Villages');
  }
  return ok(res, [...ALLOWED_VILLAGES], 'Villages');
});

/** POST /api/villages — Admin creates a village entry. */
const createVillage = asyncHandler(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const block = String(req.body?.block || '').trim().slice(0, 120);
  const district = String(req.body?.district || '').trim().slice(0, 120);
  if (!name || name.length > 120) return fail(res, 422, 'Village name must be 1–120 characters');
  const existing = await Village.findOne({ name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } });
  if (existing) {
    if (existing.isActive) return fail(res, 409, 'Village already exists');
    existing.isActive = true;
    existing.block = block || existing.block;
    existing.district = district || existing.district;
    await existing.save();
    await logAudit('village.reactivate', 'Village', existing._id, { name: existing.name }, req.user);
    return ok(res, existing, 'Village reactivated');
  }
  const doc = await Village.create({ name, block, district, isActive: true });
  await logAudit('village.create', 'Village', doc._id, { name: doc.name, block: doc.block, district: doc.district }, req.user);
  return created(res, doc, 'Village created');
});

/** PATCH /api/villages/:id — Admin updates or deactivates a village entry. */
const updateVillage = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Village not found');
  const doc = await Village.findById(req.params.id);
  if (!doc) return fail(res, 404, 'Village not found');
  if (req.body?.name !== undefined) {
    const name = String(req.body.name || '').trim();
    if (!name || name.length > 120) return fail(res, 422, 'Village name must be 1–120 characters');
    doc.name = name;
  }
  if (req.body?.block !== undefined) doc.block = String(req.body.block || '').trim().slice(0, 120);
  if (req.body?.district !== undefined) doc.district = String(req.body.district || '').trim().slice(0, 120);
  if (req.body?.isActive !== undefined) {
    if (typeof req.body.isActive !== 'boolean') return fail(res, 422, 'isActive must be a boolean');
    doc.isActive = req.body.isActive;
  }
  await doc.save();
  await logAudit('village.update', 'Village', doc._id, { name: doc.name, isActive: doc.isActive }, req.user);
  return ok(res, doc, 'Village updated');
});

module.exports = { listVillages, createVillage, updateVillage };

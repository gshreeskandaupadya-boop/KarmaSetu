const mongoose = require('mongoose');
const Scheme = require('../models/Scheme');
const Task = require('../models/Task');
const Issue = require('../models/Issue');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');

/**
 * GET /api/schemes
 * Everyone can read the catalogue (forms need it). Non-admin users only get
 * the schemes assigned to them; Admins get all active schemes.
 */
const listSchemes = asyncHandler(async (req, res) => {
  const filter = { isActive: true };
  if (req.user.role !== 'Admin') {
    const ids = (req.user.schemes || []).map((s) => s._id || s);
    filter._id = { $in: ids };
  }

  const schemes = await Scheme.find(filter)
    .select('code name description')
    .sort({ code: 1 })
    .lean();

  // Form dropdowns pair the id with the code; expose it directly so callers
  // never need a second lookup.
  return ok(res, schemes, 'Schemes');
});

const listAllSchemes = asyncHandler(async (req, res) => {
  const schemes = await Scheme.find({}).select('code name description isActive createdAt updatedAt').sort({ code: 1 }).lean();
  return ok(res, schemes, 'Scheme catalogue');
});

const updateScheme = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Scheme not found');
  const allowed = new Set(['name', 'description', 'isActive']);
  const unknown = Object.keys(req.body || {}).filter((key) => !allowed.has(key));
  if (unknown.length) return fail(res, 422, `Unsupported scheme fields: ${unknown.join(', ')}`);
  if (!Object.keys(req.body || {}).length) return fail(res, 422, 'At least one scheme field must be provided');

  const scheme = await Scheme.findById(req.params.id);
  if (!scheme) return fail(res, 404, 'Scheme not found');
  const before = { name: scheme.name, description: scheme.description, isActive: scheme.isActive };

  if (req.body.name !== undefined) {
    const name = String(req.body.name).trim();
    if (!name || name.length > 160) return fail(res, 422, 'Scheme name must contain 1–160 characters');
    scheme.name = name;
  }
  if (req.body.description !== undefined) {
    const description = String(req.body.description).trim();
    if (description.length > 1000) return fail(res, 422, 'Scheme description cannot exceed 1000 characters');
    scheme.description = description;
  }
  if (req.body.isActive !== undefined) {
    if (typeof req.body.isActive !== 'boolean') return fail(res, 422, 'isActive must be a boolean');
    if (scheme.isActive && !req.body.isActive) {
      const [activeWorkflow, openTaskCount] = await Promise.all([
        WorkflowDefinition.exists({ scheme: scheme._id, isActive: true }),
        Task.countDocuments({ scheme: scheme._id, status: { $ne: 'closed' } }),
      ]);
      if (activeWorkflow) return fail(res, 409, 'Deactivate the active workflow before deactivating this scheme');
      if (openTaskCount) return fail(res, 409, 'Resolve or close all assigned tasks before deactivating this scheme');
      const taskIds = await Task.find({ scheme: scheme._id }).distinct('_id');
      if (await Issue.exists({ task: { $in: taskIds }, status: { $ne: 'closed' } })) {
        return fail(res, 409, 'Resolve all open issues before deactivating this scheme');
      }
    }
    scheme.isActive = req.body.isActive;
  }

  await scheme.save();
  const changes = {};
  for (const key of ['name', 'description', 'isActive']) {
    if (before[key] !== scheme[key]) changes[key] = { from: before[key], to: scheme[key] };
  }
  if (Object.keys(changes).length) await logAudit('scheme.update', 'Scheme', scheme._id, { changes }, req.user);
  return ok(res, scheme, 'Scheme updated');
});

const getSchemeByIdOrCode = asyncHandler(async (req, res) => {
  const key = String(req.params.idOrCode || '').trim();
  const query = mongoose.isValidObjectId(key)
    ? { _id: key }
    : { code: key.toUpperCase() };
  const scheme = await Scheme.findOne(query).select('code name description isActive createdAt updatedAt').lean();
  if (!scheme) return fail(res, 404, 'Scheme not found');
  if (req.user.role !== 'Admin') {
    const allowed = (req.user.schemes || []).map((s) => String(s._id || s));
    if (!allowed.includes(String(scheme._id))) return fail(res, 403, 'You are not assigned to this scheme');
  }
  return ok(res, scheme, 'Scheme');
});

const createScheme = asyncHandler(async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  if (!code || !/^[A-Z0-9_-]{2,20}$/.test(code)) return fail(res, 422, 'Scheme code must be 2–20 uppercase letters, digits, _ or -');
  if (!name || name.length > 160) return fail(res, 422, 'Scheme name must contain 1–160 characters');
  if (description.length > 1000) return fail(res, 422, 'Scheme description cannot exceed 1000 characters');
  if (await Scheme.exists({ code })) return fail(res, 409, 'A scheme with this code already exists');
  const scheme = await Scheme.create({ code, name, description, isActive: true });
  await logAudit('scheme.create', 'Scheme', scheme._id, { code, name }, req.user);
  return created(res, scheme, 'Scheme created');
});

module.exports = { listSchemes, listAllSchemes, getSchemeByIdOrCode, createScheme, updateScheme };

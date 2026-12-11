const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const User = require('../models/User');
const Task = require('../models/Task');
const Scheme = require('../models/Scheme');
const Session = require('../models/Session');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { scopeFilter, sameJurisdiction, taskScopeFilter, schemeIds } = require('../middleware/scope');
const { logAudit } = require('../utils/audit');

const ROLE_QUERY = { supervisor: 'Supervisor', officer: 'Officer', admin: 'Admin', worker: 'Worker' };
const publicShape = (user, includeEmail = false) => ({ id: user._id, name: user.name, ...(includeEmail ? { email: user.email } : {}), role: user.role, jurisdiction: user.jurisdiction || {}, schemeIds: (user.schemes || []).map((item) => String(item._id || item)), isActive: user.isActive });

const listUsers = asyncHandler(async (req, res) => {
  const { role, scheme, q } = req.query;
  const filter = {};
  if (role) {
    const normalized = ROLE_QUERY[String(role).toLowerCase()] || String(role);
    if (!User.APP_ROLES.includes(normalized)) return fail(res, 422, 'Unknown role filter');
    filter.role = normalized;
  }
  if (req.query.active === 'true') filter.isActive = true;
  if (req.query.active === 'false') filter.isActive = false;
  if (q) filter.name = { $regex: String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (req.user.role !== 'Admin') {
    const scope = scopeFilter(req.user);
    filter.schemes = { $in: schemeIds(req.user) };
    for (const [key, value] of Object.entries(scope)) if (key.startsWith('jurisdiction.')) filter[key] = value;
  }
  if (scheme) {
    if (req.user.role !== 'Admin' && !schemeIds(req.user).map(String).includes(String(scheme))) return fail(res, 403, 'You are not assigned to this scheme');
    filter.schemes = scheme;
  }
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 100000);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  const [users, total] = await Promise.all([
    User.find(filter).select('name email role jurisdiction schemes isActive createdAt').populate('schemes', 'code name').sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  return ok(res, { items: users.map((user) => publicShape(user, req.user.role === 'Admin')), pagination: { page, limit, total, pages: Math.ceil(total / limit) } }, 'Users');
});

const getUserById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'User not found');
  const user = await User.findById(req.params.id).populate('schemes', 'code name').lean();
  if (!user) return fail(res, 404, 'User not found');
  if (req.user.role !== 'Admin') {
    if (!sameJurisdiction(req.user, user.jurisdiction || {})) return fail(res, 403, 'This user is outside your jurisdiction');
    const allowed = schemeIds(req.user).map(String);
    if (!(user.schemes || []).some((scheme) => allowed.includes(String(scheme._id || scheme)))) return fail(res, 403, 'This user is outside your scheme access');
  }
  return ok(res, publicShape(user, req.user.role === 'Admin'), 'User');
});

const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, role, schemes, jurisdiction = {} } = req.body || {};
  if (!String(name || '').trim() || !String(email || '').trim() || !String(password || '')) return fail(res, 422, 'Name, email, and an initial password are required');
  if (!User.APP_ROLES.includes(role)) return fail(res, 422, 'Unknown role');
  if (String(password).length < 12 || String(password).length > 128) return fail(res, 422, 'Initial password must be 12–128 characters');
  const normalizedEmail = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return fail(res, 422, 'A valid email address is required');
  const schemeList = Array.isArray(schemes) ? schemes : [];
  if (!schemeList.length) return fail(res, 422, 'Assign at least one scheme');
  if (schemeList.some((id) => !mongoose.isValidObjectId(id))) return fail(res, 422, 'Invalid scheme assignment');
  const activeSchemes = await Scheme.find({ _id: { $in: schemeList }, isActive: true }).select('_id').lean();
  if (activeSchemes.length !== new Set(schemeList.map(String)).size) return fail(res, 422, 'One or more selected schemes are invalid or inactive');
  if (role !== 'Admin' && !jurisdiction.district) return fail(res, 422, 'District jurisdiction is required for non-administrator accounts');
  for (const field of ['district', 'block', 'gramPanchayat']) if (jurisdiction[field] && typeof jurisdiction[field] !== 'string') return fail(res, 422, `jurisdiction.${field} must be text`);
  const doc = await User.create({ name: String(name).trim().slice(0, 120), email: normalizedEmail, passwordHash: await bcrypt.hash(password, 12), role, schemes: activeSchemes.map((item) => item._id), jurisdiction: role === 'Admin' ? {} : jurisdiction, isActive: true });
  await logAudit('user.create', 'User', doc._id, { role, schemes: activeSchemes.map((item) => String(item._id)), jurisdiction: doc.jurisdiction }, req.user);
  return created(res, publicShape(doc, true), 'User created');
});

const setUserStatus = asyncHandler(async (req, res) => {
  const { isActive } = req.body || {};
  if (typeof isActive !== 'boolean') return fail(res, 422, 'isActive must be a boolean');
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 404, 'User not found');
  if (String(user._id) === String(req.user._id) && !isActive) return fail(res, 409, 'You cannot deactivate your own account');
  if (!isActive && user.role === 'Admin' && user.isActive) {
    const remaining = await User.countDocuments({ role: 'Admin', isActive: true, _id: { $ne: user._id } });
    if (!remaining) return fail(res, 409, 'The last active administrator cannot be deactivated');
  }
  const previous = user.isActive;
  user.isActive = isActive;
  await user.save();
  if (!isActive) await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await logAudit(isActive ? 'user.activate' : 'user.deactivate', 'User', user._id, { from: previous, to: isActive }, req.user);
  return ok(res, publicShape(user, true), isActive ? 'User activated' : 'User deactivated');
});

const resetUserPassword = asyncHandler(async (req, res) => {
  const password = String(req.body?.newPassword || '');
  if (password.length < 12 || password.length > 128) return fail(res, 422, 'New password must be 12–128 characters');
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 404, 'User not found');
  user.passwordHash = await bcrypt.hash(password, 12);
  await user.save();
  await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await logAudit('user.password.reset_by_admin', 'User', user._id, {}, req.user);
  return ok(res, null, 'Password reset. Share the initial password with the user through an approved secure channel.');
});

const getMySummary = asyncHandler(async (req, res) => {
  const counted = await Task.aggregate([{ $match: taskScopeFilter(req.user) }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
  const byStatus = counted.reduce((acc, row) => ({ ...acc, [row._id]: row.count }), {});
  return ok(res, { byStatus, total: counted.reduce((sum, row) => sum + row.count, 0) });
});

module.exports = { listUsers, getUserById, getMySummary, createUser, setUserStatus, resetUserPassword };

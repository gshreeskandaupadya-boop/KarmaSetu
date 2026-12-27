const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const User = require('../models/User');
const Task = require('../models/Task');
const Scheme = require('../models/Scheme');
const Session = require('../models/Session');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { scopeFilter, sameJurisdiction, taskScopeFilter, schemeIds } = require('../middleware/scope');
const { logAudit } = require('../utils/audit');
const { isLocked } = require('../config/lockout');

const ROLE_QUERY = { supervisor: 'Supervisor', officer: 'Officer', admin: 'Admin', worker: 'Worker' };
const publicShape = (user, includeEmail = false, visibleSchemeIds = null) => {
  const userSchemeIds = (user.schemes || []).map((item) => String(item._id || item));
  const schemeList = visibleSchemeIds ? userSchemeIds.filter((id) => visibleSchemeIds.includes(id)) : userSchemeIds;
  return { id: user._id, name: user.name, ...(includeEmail ? { email: user.email } : {}), role: user.role, jurisdiction: user.jurisdiction || {}, schemeIds: schemeList, isActive: user.isActive, mustChangePassword: Boolean(user.mustChangePassword), locked: isLocked(user), lockedUntil: user.lockedUntil || null };
};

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
    User.find(filter).select('name email role jurisdiction schemes isActive createdAt lockedUntil').populate('schemes', 'code name').sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const visibleSchemeIds = req.user.role === 'Admin' ? null : schemeIds(req.user).map(String);
  return ok(res, { items: users.map((user) => publicShape(user, req.user.role === 'Admin', visibleSchemeIds)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } }, 'Users');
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
  const visibleSchemeIds = req.user.role === 'Admin' ? null : schemeIds(req.user).map(String);
  return ok(res, publicShape(user, req.user.role === 'Admin', visibleSchemeIds), 'User');
});

const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, role, schemes } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) return fail(res, 422, 'Name, email, and an initial password are required');
  if (name.trim().length > 120) return fail(res, 422, 'Name must contain 1–120 characters');
  if (!User.APP_ROLES.includes(role)) return fail(res, 422, 'Unknown role');
  if (password.length < 12 || password.length > 128) return fail(res, 422, 'Initial password must be 12–128 characters');
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return fail(res, 422, 'A valid email address is required');
  if (schemes !== undefined && !Array.isArray(schemes)) return fail(res, 422, 'schemes must be an array');
  const schemeList = Array.isArray(schemes) ? schemes : [];
  if (role !== 'Admin' && !schemeList.length) return fail(res, 422, 'Assign at least one scheme to non-administrator accounts');
  if (schemeList.some((id) => !mongoose.isValidObjectId(id))) return fail(res, 422, 'Invalid scheme assignment');
  const activeSchemes = await Scheme.find({ _id: { $in: schemeList }, isActive: true }).select('_id').lean();
  if (activeSchemes.length !== new Set(schemeList.map(String)).size) return fail(res, 422, 'One or more selected schemes are invalid or inactive');

  const jurisdiction = req.body?.jurisdiction === undefined ? {} : req.body.jurisdiction;
  if (!jurisdiction || typeof jurisdiction !== 'object' || Array.isArray(jurisdiction)) return fail(res, 422, 'jurisdiction must be an object');
  const allowedJurisdiction = new Set(['district', 'block', 'gramPanchayat']);
  if (Object.keys(jurisdiction).some((key) => !allowedJurisdiction.has(key))) return fail(res, 422, 'Unknown jurisdiction field');
  const normalizedJurisdiction = {};
  for (const field of allowedJurisdiction) {
    const value = jurisdiction[field] === undefined ? '' : jurisdiction[field];
    if (typeof value !== 'string' || value.trim().length > 120) return fail(res, 422, `jurisdiction.${field} must be text up to 120 characters`);
    normalizedJurisdiction[field] = value.trim();
  }
  if (role !== 'Admin' && !normalizedJurisdiction.district) return fail(res, 422, 'District jurisdiction is required for non-administrator accounts');
  const doc = await User.create({ name: name.trim(), email: normalizedEmail, passwordHash: await bcrypt.hash(password, 12), role, schemes: activeSchemes.map((item) => item._id), jurisdiction: role === 'Admin' ? {} : normalizedJurisdiction, isActive: true, mustChangePassword: true });
  // Audit a plain-data projection. A Mongoose nested subdocument carries
  // parent/document references and is not safe to recurse as a JSON payload.
  await logAudit('user.create', 'User', doc._id, { role, schemes: activeSchemes.map((item) => String(item._id)), jurisdiction: role === 'Admin' ? {} : normalizedJurisdiction }, req.user);
  return created(res, publicShape(doc, true), 'User created');
});

const updateOwnProfile = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const unknown = Object.keys(body).filter((key) => key !== 'name');
  if (unknown.length) return fail(res, 422, `Profile fields cannot be changed here: ${unknown.join(', ')}`);
  const name = String(body.name || '').trim();
  if (!name || name.length > 120) return fail(res, 422, 'Name must contain 1–120 characters');
  const user = await User.findById(req.user._id);
  if (!user || !user.isActive) return fail(res, 404, 'Active user not found');
  if (user.name === name) return fail(res, 422, 'Profile has no changes');
  const previousName = user.name;
  user.name = name;
  await user.save();
  await logAudit('user.profile.update', 'User', user._id, { changedFields: ['name'], fromName: previousName, toName: name }, req.user);
  return ok(res, user.toSafeJSON(), 'Profile updated');
});

const updateAdminUser = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'User not found');
  const body = req.body || {};
  const allowed = new Set(['name', 'email', 'role', 'schemes', 'jurisdiction']);
  const unknown = Object.keys(body).filter((key) => !allowed.has(key));
  if (unknown.length) return fail(res, 422, `Fields cannot be edited: ${unknown.join(', ')}`);
  if (!Object.keys(body).length) return fail(res, 422, 'At least one user field must be provided');
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 404, 'User not found');

  const changes = [];
  if (body.name !== undefined) {
    const name = String(body.name || '').trim();
    if (!name || name.length > 120) return fail(res, 422, 'Name must contain 1–120 characters');
    if (name !== user.name) { user.name = name; changes.push('name'); }
  }
  if (body.email !== undefined) {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 422, 'A valid email address is required');
    if (email !== user.email) {
      if (await User.exists({ email, _id: { $ne: user._id } })) return fail(res, 409, 'Email address is already in use');
      user.email = email;
      changes.push('email');
    }
  }

  const role = body.role === undefined ? user.role : body.role;
  if (!User.APP_ROLES.includes(role)) return fail(res, 422, 'Unknown role');
  if (role !== user.role) {
    if (user.role === 'Admin' && user.isActive && role !== 'Admin') {
      const remaining = await User.countDocuments({ role: 'Admin', isActive: true, _id: { $ne: user._id } });
      if (!remaining) return fail(res, 409, 'The last active administrator cannot be demoted');
    }
    user.role = role;
    changes.push('role');
  }

  if (body.schemes !== undefined) {
    if (!Array.isArray(body.schemes)) return fail(res, 422, 'schemes must be an array');
    if (body.schemes.some((id) => !mongoose.isValidObjectId(id))) return fail(res, 422, 'Invalid scheme assignment');
    const uniqueIds = [...new Set(body.schemes.map(String))];
    const activeSchemes = uniqueIds.length ? await Scheme.find({ _id: { $in: uniqueIds }, isActive: true }).select('_id').lean() : [];
    if (activeSchemes.length !== uniqueIds.length) return fail(res, 422, 'One or more selected schemes are invalid or inactive');
    if (role !== 'Admin' && !activeSchemes.length) return fail(res, 422, 'Non-administrator accounts require at least one scheme');
    const schemeChange = uniqueIds.slice().sort().join(',') !== user.schemes.map(String).sort().join(',');
    if (schemeChange) { user.schemes = activeSchemes.map((item) => item._id); changes.push('schemes'); }
  }

  if (body.jurisdiction !== undefined) {
    if (!body.jurisdiction || typeof body.jurisdiction !== 'object' || Array.isArray(body.jurisdiction)) return fail(res, 422, 'jurisdiction must be an object');
    const allowedJurisdiction = new Set(['district', 'block', 'gramPanchayat']);
    if (Object.keys(body.jurisdiction).some((key) => !allowedJurisdiction.has(key))) return fail(res, 422, 'Unknown jurisdiction field');
    const normalized = {};
    for (const key of allowedJurisdiction) {
      const value = body.jurisdiction[key] === undefined ? user.jurisdiction?.[key] || '' : body.jurisdiction[key];
      if (typeof value !== 'string' || value.trim().length > 120) return fail(res, 422, `jurisdiction.${key} must be text up to 120 characters`);
      normalized[key] = value.trim();
    }
    if (role !== 'Admin' && !normalized.district) return fail(res, 422, 'District jurisdiction is required for non-administrator accounts');
    if (JSON.stringify(normalized) !== JSON.stringify({ district: user.jurisdiction?.district || '', block: user.jurisdiction?.block || '', gramPanchayat: user.jurisdiction?.gramPanchayat || '' })) {
      user.jurisdiction = role === 'Admin' ? {} : normalized;
      changes.push('jurisdiction');
    }
  }

  if (role === 'Admin') {
    if (user.jurisdiction?.district || user.jurisdiction?.block || user.jurisdiction?.gramPanchayat) {
      user.jurisdiction = {};
      if (!changes.includes('jurisdiction')) changes.push('jurisdiction');
    }
  } else if (!user.jurisdiction?.district) {
    return fail(res, 422, 'District jurisdiction is required for non-administrator accounts');
  } else if (!user.schemes.length) {
    return fail(res, 422, 'Non-administrator accounts require at least one scheme');
  }

  if (!changes.length) return fail(res, 422, 'User has no changes');
  try { await user.save(); }
  catch (err) { if (err.code === 11000) return fail(res, 409, 'Email address is already in use'); throw err; }
  const accessChanged = changes.some((field) => ['email', 'role', 'schemes', 'jurisdiction'].includes(field));
  if (accessChanged) await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await logAudit('user.admin.update', 'User', user._id, { changedFields: changes, role: user.role, sessionsRevoked: accessChanged }, req.user);
  const populated = await User.findById(user._id).populate('schemes', 'code name').lean();
  return ok(res, publicShape(populated, true), accessChanged ? 'User updated; active sessions were revoked' : 'User updated');
});

const setUserStatus = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'User not found');
  const body = req.body || {};
  if (Object.keys(body).some((key) => key !== 'isActive')) return fail(res, 422, 'Only isActive may be changed by this endpoint');
  const { isActive } = body;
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
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'User not found');
  const body = req.body || {};
  if (Object.keys(body).some((key) => key !== 'newPassword')) return fail(res, 422, 'Only newPassword may be changed by this endpoint');
  const password = String(body.newPassword || '');
  if (password.length < 12 || password.length > 128) return fail(res, 422, 'New password must be 12–128 characters');
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 404, 'User not found');
  user.passwordHash = await bcrypt.hash(password, 12);
  user.mustChangePassword = true;
  await user.save();
  await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await logAudit('user.password.reset_by_admin', 'User', user._id, {}, req.user);
  return ok(res, null, 'Password reset. Share the initial password with the user through an approved secure channel.');
});

const anonymizeUser = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'User not found');
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 404, 'User not found');
  if (String(user._id) === String(req.user._id)) return fail(res, 409, 'You cannot anonymize your own account');
  if (String(user.email || '').startsWith('anonymized-')) return fail(res, 409, 'This account has already been anonymized');
  if (user.role === 'Admin' && user.isActive) {
    const remaining = await User.countDocuments({ role: 'Admin', isActive: true, _id: { $ne: user._id } });
    if (!remaining) return fail(res, 409, 'The last active administrator cannot be anonymized');
  }
  const previousRole = user.role;
  user.name = 'Anonymized user';
  user.email = `anonymized-${user._id}@invalid.local`;
  user.phone = '';
  user.employeeId = '';
  user.jurisdiction = {};
  user.isActive = false;
  user.passwordHash = await bcrypt.hash(`anonymized:${user._id}:${Date.now()}:${Math.random()}`, 12);
  await user.save();
  await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  // Historical audit entries keep actor ids (the chain hashes them); only
  // the live profile's personal data is erased here.
  await logAudit('user.anonymized', 'User', user._id, { previousRole }, req.user);
  return ok(res, publicShape(user, true), 'User anonymized — personal data erased and account deactivated');
});

const getMySummary = asyncHandler(async (req, res) => {
  const counted = await Task.aggregate([{ $match: taskScopeFilter(req.user) }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
  const byStatus = counted.reduce((acc, row) => ({ ...acc, [row._id]: row.count }), {});
  return ok(res, { byStatus, total: counted.reduce((sum, row) => sum + row.count, 0) });
});

/** POST /api/users/:id/unlock — Admin clears a sign-in lock and the failed-attempt count. */
const unlockUser = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'User not found');
  const user = await User.findById(req.params.id);
  if (!user) return fail(res, 404, 'User not found');
  const wasLocked = isLocked(user);
  const previousFailures = user.failedLoginCount || 0;
  user.failedLoginCount = 0;
  user.lockedUntil = null;
  await user.save();
  await logAudit('user.unlock', 'User', user._id, { wasLocked, previousFailedLoginCount: previousFailures }, req.user);
  return ok(res, publicShape(user, true), 'User unlocked');
});

module.exports = { listUsers, getUserById, getMySummary, createUser, updateOwnProfile, updateAdminUser, setUserStatus, resetUserPassword, anonymizeUser, unlockUser };

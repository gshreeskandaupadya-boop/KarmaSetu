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
const crypto = require('node:crypto');
const { visibleUsers, canViewUser, findUser, sameRef, managerFor, reportingLineProblems } = require('../utils/hierarchy');

const ROLE_QUERY = { supervisor: 'Supervisor', officer: 'Officer', admin: 'Admin', worker: 'Worker' };

function userId(user) {
  return user?._id || user?.id || user?.username || user?.employeeId || '';
}

/** Validate only the records affected by a role/status/reporting-line edit. */
function userChangeProblems(users, target) {
  const plain = typeof target.toObject === 'function' ? target.toObject() : { ...target };
  const targetId = userId(plain);
  const snapshot = users.map((item) => sameRef(userId(item), targetId) ? { ...item, ...plain } : item);
  const affected = new Set([String(targetId)]);
  for (const item of users) {
    if (sameRef(item.reportsTo, targetId)) affected.add(String(userId(item)));
  }
  return reportingLineProblems(snapshot).filter((problem) => affected.has(problem.id));
}


const publicShape = (user, includeEmail = false, visibleSchemeIds = null) => {
  const userSchemeIds = (user.schemes || []).map((item) => String(item._id || item));
  const schemeList = visibleSchemeIds ? userSchemeIds.filter((id) => visibleSchemeIds.includes(id)) : userSchemeIds;
  return { id: user._id, name: user.name || '', username: user.employeeId || '', employeeId: user.employeeId || '', ...(includeEmail ? { email: user.email } : {}), role: user.role, jurisdiction: user.jurisdiction || {}, villages: user.villages || [], scopeLabel: user.role === 'Admin' ? 'All schemes' : (user.villages?.length ? user.villages.join(', ') : (user.jurisdiction?.block || user.jurisdiction?.district || '')), schemeIds: schemeList, phone: user.phone || '', language: user.language || 'en', photo: user.photo || user.avatarUrl || '', avatarUrl: user.avatarUrl || user.photo || '', reportsTo: String(user.reportsTo?._id || user.reportsTo || ''), reportsToName: user.reportsToName || '', reportsToRole: user.reportsToRole || '', isActive: user.isActive, mustChangePassword: Boolean(user.mustChangePassword), locked: isLocked(user), lockedUntil: user.lockedUntil || null };
};

const listUsers = asyncHandler(async (req, res) => {
  const { role, scheme, q } = req.query;
  const normalizedRole = role ? (ROLE_QUERY[String(role).toLowerCase()] || String(role)) : '';
  if (normalizedRole && !User.APP_ROLES.includes(normalizedRole)) return fail(res, 422, 'Unknown role filter');
  // Fetch the reporting relations before applying visibility. Filtering only
  // the returned rows would hide the very managers needed to evaluate scope.
  // Keep pagination stable and match the administration table's name ordering.
  const allUsers = await User.find({}).select('name email employeeId role jurisdiction villages schemes isActive createdAt lockedUntil reportsTo reportsToName reportsToRole phone language photo avatarUrl').sort({ name: 1, _id: 1 }).lean();
  const visible = req.user.role === 'Admin' ? allUsers : visibleUsers(req.user, allUsers);
  const visibleIds = new Set(visible.map((user) => String(user._id)));
  const needle = String(q || '').trim().toLowerCase();
  let rows = visible.filter((user) => {
    if (normalizedRole && user.role !== normalizedRole) return false;
    if (req.query.active === 'true' && user.isActive !== true) return false;
    if (req.query.active === 'false' && user.isActive !== false) return false;
    if (scheme && !(user.schemes || []).some((item) => String(item._id || item) === String(scheme))) return false;
    if (needle && ![user.name, user.employeeId, user.role, user.jurisdiction?.block, ...(user.villages || [])].some((value) => String(value || '').toLowerCase().includes(needle))) return false;
    return true;
  });
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 100000);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  const total = rows.length;
  rows = rows.slice((page - 1) * limit, page * limit);
  const visibleSchemeIds = req.user.role === 'Admin' ? null : schemeIds(req.user).map(String);
  return ok(res, { items: rows.map((user) => publicShape(user, req.user.role === 'Admin' || String(user._id) === String(req.user._id), visibleSchemeIds)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } }, 'Users');
});

const getUserById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'User not found');
  const allUsers = await User.find({}).select('name email employeeId role jurisdiction villages schemes isActive createdAt lockedUntil reportsTo reportsToName reportsToRole phone language photo avatarUrl').lean();
  const user = allUsers.find((item) => String(item._id) === String(req.params.id));
  if (!user) return fail(res, 404, 'User not found');
  if (!canViewUser(req.user, user, allUsers)) return fail(res, 403, 'This user is outside your reporting team');
  const visibleSchemeIds = req.user.role === 'Admin' ? null : schemeIds(req.user).map(String);
  return ok(res, publicShape(user, req.user.role === 'Admin' || String(user._id) === String(req.user._id), visibleSchemeIds), 'User');
});

const createUser = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || body.fullName || '').trim();
  const role = String(body.role || '').trim();
  let username = String(body.employeeId || body.username || '').trim();
  let email = String(body.email || '').trim().toLowerCase();
  if (!name || name.length < 2) return fail(res, 422, 'Full name is required', [{ field: 'name', message: 'Full name is required' }]);
  if (name.length > 120) return fail(res, 422, 'Name must contain 2–120 characters');
  if (!User.APP_ROLES.includes(role)) return fail(res, 422, 'Unknown role');
  if (!username && email) username = email.split('@')[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 50);
  if (!username || !/^[A-Za-z0-9._-]{3,50}$/.test(username)) return fail(res, 422, 'A valid Employee ID is required', [{ field: 'username', message: 'Employee ID is required' }]);
  if (!email) email = `${username}@karmasetu.local`;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 422, 'A valid email address is required');
  if (await User.exists({ $or: [{ email }, { employeeId: username }] })) return fail(res, 409, 'Employee ID or email address is already in use');
  let password = String(body.password || body.temporaryPassword || '');
  if (!password) password = `Temp${crypto.randomBytes(4).toString('hex')}@${crypto.randomInt(1, 10)}`;
  if (password.length < 10 || password.length > 128 || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) return fail(res, 422, 'Temporary password must be 10–128 characters with a number and symbol');
  const requestedSchemes = body.schemes !== undefined ? body.schemes : body.schemeIds;
  if (requestedSchemes !== undefined && !Array.isArray(requestedSchemes)) return fail(res, 422, 'schemes must be an array');
  const schemeList = Array.isArray(requestedSchemes) ? requestedSchemes : [];
  if (role !== 'Admin' && !schemeList.length) return fail(res, 422, 'Non-administrator accounts require at least one scheme');
  if (schemeList.some((id) => !mongoose.isValidObjectId(id))) return fail(res, 422, 'Invalid scheme assignment');
  const activeSchemes = schemeList.length ? await Scheme.find({ _id: { $in: schemeList }, isActive: true }).select('_id').lean() : [];
  if (schemeList.length && activeSchemes.length !== new Set(schemeList.map(String)).size) return fail(res, 422, 'One or more selected schemes are invalid or inactive');
  const villages = Array.isArray(body.villages) ? body.villages.map((v) => String(v).trim()).filter(Boolean) : [];
  if (body.jurisdiction !== undefined && (!body.jurisdiction || typeof body.jurisdiction !== 'object' || Array.isArray(body.jurisdiction))) {
    return fail(res, 422, 'jurisdiction must be an object');
  }
  const jurisdiction = body.jurisdiction || {};
  const allowedJurisdiction = new Set(['district', 'block', 'gramPanchayat']);
  if (Object.keys(jurisdiction).some((key) => !allowedJurisdiction.has(key))) return fail(res, 422, 'Unknown jurisdiction field');
  const normalizedJurisdiction = {
    district: String(jurisdiction.district || '').trim(),
    block: String(jurisdiction.block || '').trim(),
    gramPanchayat: String(jurisdiction.gramPanchayat || villages[0] || '').trim(),
  };
  if (role !== 'Admin' && !normalizedJurisdiction.district) return fail(res, 422, 'District jurisdiction is required for non-administrator accounts');
  const allUsers = await User.find({}).lean();
  let reportsTo = null; let reportsToName = ''; let reportsToRole = '';
  if (role !== 'Admin') {
    const expectedRole = managerFor(role);
    const requestedManager = body.reportsTo ? findUser(allUsers, body.reportsTo) : null;
    if (body.reportsTo && (!requestedManager || requestedManager.role !== expectedRole || requestedManager.isActive === false)) return fail(res, 422, `Reports to must be an active ${expectedRole}`, [{ field: 'reportsTo', message: `Choose an ${expectedRole}` }]);
    const manager = requestedManager || allUsers.find((user) => user.role === expectedRole && user.isActive !== false);
    if (!manager) return fail(res, 422, `No active ${expectedRole} is available`);
    reportsTo = manager._id; reportsToName = manager.name; reportsToRole = manager.role;
  }
  const doc = await User.create({
    name, email, employeeId: username, passwordHash: await bcrypt.hash(password, 12), role,
    schemes: role === 'Admin' ? [] : activeSchemes.map((item) => item._id),
    jurisdiction: role === 'Admin' ? {} : normalizedJurisdiction,
    villages: role === 'Admin' ? [] : villages,
    reportsTo, reportsToName, reportsToRole,
    phone: String(body.phone || '').trim(), language: ['en', 'kn', 'hi'].includes(body.language) ? body.language : 'en',
    isActive: true, mustChangePassword: true,
  });
  await logAudit('user.create', 'User', doc._id, { role, employeeId: username, reportsTo: String(reportsTo || '') }, req.user);
  const createdUser = publicShape(doc, true);
  // Keep the nested form used by the browser adapter while also exposing the
  // flat public projection used by API clients and integration contracts.
  return created(res, { ...createdUser, user: createdUser, temporaryPassword: password }, 'User created');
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
  const allowed = new Set(['name', 'email', 'role', 'schemes', 'jurisdiction', 'reportsTo', 'villages', 'scope', 'scopeLabel', 'employeeId', 'username']);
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

  const originalRole = user.role;
  const allUsers = await User.find({}).lean();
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

  if (body.villages !== undefined || body.scope !== undefined || body.scopeLabel !== undefined) {
    const villages = Array.isArray(body.villages) ? body.villages.map((v) => String(v).trim()).filter(Boolean) : (body.scope && body.scope !== 'All schemes' && body.scope !== '3 villages' && body.scope !== 'Block A' ? [String(body.scope)] : user.villages || []);
    user.villages = role === 'Admin' ? [] : villages;
    if (body.scopeLabel) user.jurisdiction = { ...(user.jurisdiction || {}), block: role === 'Officer' ? String(body.scopeLabel) : user.jurisdiction?.block || '' };
    changes.push('villages');
  }
  if (body.employeeId !== undefined || body.username !== undefined) {
    const employeeId = String(body.employeeId || body.username || '').trim();
    if (!/^[A-Za-z0-9._-]{3,50}$/.test(employeeId)) return fail(res, 422, 'Invalid Employee ID');
    if (await User.exists({ employeeId, _id: { $ne: user._id } })) return fail(res, 409, 'Employee ID is already in use');
    user.employeeId = employeeId; changes.push('employeeId');
  }
  if (body.reportsTo !== undefined || role !== originalRole) {
    const expectedRole = managerFor(role);
    if (role === 'Admin') {
      user.reportsTo = null; user.reportsToName = ''; user.reportsToRole = '';
    } else {
      const requested = body.reportsTo ? findUser(allUsers, body.reportsTo) : findUser(allUsers, user.reportsTo);
      const requestedIsValid = requested && requested.role === expectedRole && requested.isActive !== false && !sameRef(requested, user);
      const manager = requestedIsValid
        ? requested
        : (!body.reportsTo ? allUsers.find((candidate) => candidate.role === expectedRole && candidate.isActive !== false && !sameRef(candidate, user)) : null);
      if (!manager || (body.reportsTo && !sameRef(manager._id, body.reportsTo))) return fail(res, 422, `Reports to must be an active ${expectedRole}`);
      user.reportsTo = manager._id; user.reportsToName = manager.name; user.reportsToRole = manager.role;
    }
    changes.push('reportsTo');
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
  const changeProblems = userChangeProblems(allUsers, user);
  if (changeProblems.length) {
    return fail(res, 409, 'This change would invalidate the reporting chain; reassign active reports first', changeProblems.map((problem) => ({ field: 'reportsTo', message: problem.reason })));
  }
  try { await user.save(); }
  catch (err) { if (err.code === 11000) return fail(res, 409, 'Email address is already in use'); throw err; }
  const accessChanged = changes.some((field) => ['email', 'role', 'schemes', 'jurisdiction', 'reportsTo', 'villages', 'employeeId'].includes(field));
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
  const allUsers = await User.find({}).lean();
  user.isActive = isActive;
  const changeProblems = userChangeProblems(allUsers, user);
  if (changeProblems.length) {
    return fail(res, 409, 'This status change would invalidate the reporting chain; reassign active reports first', changeProblems.map((problem) => ({ field: 'isActive', message: problem.reason })));
  }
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
  const allUsers = await User.find({}).lean();
  user.name = 'Anonymized user';
  user.email = `anonymized-${user._id}@invalid.local`;
  user.phone = '';
  user.employeeId = '';
  user.jurisdiction = {};
  user.isActive = false;
  const changeProblems = userChangeProblems(allUsers, user);
  if (changeProblems.length) {
    return fail(res, 409, 'This account has active reports; reassign them before anonymizing', changeProblems.map((problem) => ({ field: 'isActive', message: problem.reason })));
  }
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

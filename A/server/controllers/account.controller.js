const bcrypt = require('bcrypt');
const User = require('../models/User');
const Session = require('../models/Session');
const Task = require('../../../B/server/models/Task');
const Notification = require('../../../D/server/models/Notification');
const AuditLog = require('../../../D/server/models/AuditLog');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../../../D/server/utils/audit');
const {
  validateAccountPatch,
  validatePasswordChange,
  accountShape,
} = require('../utils/account');

/**
 * Self-service account endpoints (GET /api/me, PATCH /api/me,
 * POST /api/me/password). Every handler acts only on `req.user` — there is
 * no `:id` variant here. Role, village/block scope (jurisdiction), name,
 * employee ID and status are Admin-only: PATCH /api/me rejects attempts to
 * change them with 403 (Admin changes go through PATCH /api/users/:id).
 * Password changes use the app-wide rules (>= 10 characters, a number and a
 * symbol, different from the current password) and keep the caller's own
 * session alive while revoking any other active sessions.
 */

const getMe = asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return ok(res, accountShape(req.user), 'Current user');
});

const updateMe = asyncHandler(async (req, res) => {
  const { clean, fieldErrors, privileged } = validateAccountPatch(req.body || {});
  if (privileged.length) {
    return fail(
      res,
      403,
      'Only an Admin can change your role or scope. Your role, village/block scope, name, employee ID and account status cannot be changed here.',
      privileged.map((field) => ({ field, message: 'Admin-only field' }))
    );
  }
  if (Object.keys(fieldErrors).length) {
    return fail(
      res,
      422,
      'Please check your account details.',
      Object.entries(fieldErrors).map(([field, message]) => ({ field, message }))
    );
  }

  const user = await User.findById(req.user._id);
  if (!user || !user.isActive) return fail(res, 404, 'Active user not found');

  const changedFields = [];
  if ('phone' in clean && clean.phone !== user.phone) {
    user.phone = clean.phone;
    changedFields.push('phone');
  }
  if ('language' in clean && clean.language !== user.language) {
    user.language = clean.language;
    changedFields.push('language');
  }
  await user.save();
  await logAudit('account.updated', 'User', user._id, { changedFields }, req.user);
  res.setHeader('Cache-Control', 'no-store');
  return ok(res, accountShape(user), 'Account updated');
});

const changeMyPassword = asyncHandler(async (req, res) => {
  const { fieldErrors } = validatePasswordChange(req.body || {});
  if (Object.keys(fieldErrors).length) {
    return fail(
      res,
      422,
      'Please check your password details.',
      Object.entries(fieldErrors).map(([field, message]) => ({ field, message }))
    );
  }

  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user || !(await bcrypt.compare(String(req.body.currentPassword), user.passwordHash))) {
    return fail(res, 422, 'Current password is incorrect', [
      { field: 'currentPassword', message: 'Current password is incorrect' },
    ]);
  }

  user.passwordHash = await bcrypt.hash(String(req.body.newPassword), 12);
  await user.save();
  // Keep the current session; revoke every other active session for safety.
  await Session.updateMany(
    { user: user._id, revokedAt: null, tokenId: { $ne: req.tokenId } },
    { $set: { revokedAt: new Date() } }
  );
  await logAudit('account.password.change', 'User', user._id, {}, req.user);
  res.setHeader('Cache-Control', 'no-store');
  return ok(res, accountShape(user), 'Password changed');
});

/**
 * GET /api/me/export — the caller's own personal data as a JSON download
 * (access right). Deliberately excludes password hashes, photo files and
 * any other user's personal data; task/notification/audit rows are
 * limited to records involving the caller.
 */
const exportMyData = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).lean();
  if (!user) return fail(res, 404, 'Active user not found');
  const [assignedToMe, assignedByMe, notifications, auditEntries] = await Promise.all([
    Task.find({ assignedTo: user._id }).select('title status scheme deadline createdAt updatedAt').sort({ createdAt: -1 }).limit(1000).lean(),
    Task.find({ assignedBy: user._id }).select('title status scheme deadline createdAt updatedAt').sort({ createdAt: -1 }).limit(1000).lean(),
    Notification.find({ user: user._id }).select('type title message entityType entityId createdAt readAt').sort({ createdAt: -1 }).limit(500).lean(),
    AuditLog.find({ actor: user._id }).select('action entityType entityId timestamp').sort({ timestamp: -1 }).limit(1000).lean(),
  ]);
  const payload = {
    exportedAt: new Date().toISOString(),
    profile: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      employeeId: user.employeeId || '',
      phone: user.phone || '',
      language: user.language,
      jurisdiction: user.jurisdiction || {},
      schemes: (user.schemes || []).map(String),
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
    tasksAssignedToMe: assignedToMe,
    tasksAssignedByMe: assignedByMe,
    notifications,
    auditEntries,
    note: 'Export of personal data held in KarmaSetu. Password hashes, photo files and other users\u2019 personal data are not included.',
  };
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', 'attachment; filename="karmasetu-my-data.json"');
  return res.json(payload);
});

module.exports = { getMe, updateMe, changeMyPassword, exportMyData };

const bcrypt = require('bcrypt');
const User = require('../models/User');
const Session = require('../models/Session');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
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

module.exports = { getMe, updateMe, changeMyPassword };

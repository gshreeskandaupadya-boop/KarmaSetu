const bcrypt = require('bcrypt');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { signToken, registerSession, sessionCookie, clearedSessionCookie } = require('../middleware/auth');
const Session = require('../models/Session');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../../../D/server/utils/audit');
const { recordSuccessfulLogin } = require('../middleware/loginRateLimit');

function normalizeLoginEmail(value) {
  // Keep the account identifier semantics consistent with Admin provisioning:
  // email addresses are trimmed and lower-cased, not rewritten using provider-
  // specific Gmail dot/plus rules that could target a different stored account.
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

const loginRules = [
  body('email').customSanitizer(normalizeLoginEmail).isEmail().withMessage('A valid email is required'),
  body('password').isString().isLength({ min: 1 }).withMessage('Password is required'),
];

const login = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return fail(res, 422, 'Validation failed', errors.array().map((e) => ({ field: e.path, message: e.msg })));
  }

  const { email, password } = req.body;
  const user = await User.findOne({ email: String(email).toLowerCase() })
    .select('+passwordHash')
    .populate('schemes', 'code name');

  // Same message for unknown email and wrong password (no account enumeration).
  if (!user || !user.isActive) return fail(res, 401, 'Invalid email or password');

  const matches = await bcrypt.compare(password, user.passwordHash);
  if (!matches) return fail(res, 401, 'Invalid email or password');

  try { await recordSuccessfulLogin(req); }
  catch { return fail(res, 503, 'Login service is temporarily unavailable'); }

  const token = signToken(user);
  await registerSession(token, user, req);
  user.lastLoginAt = new Date();
  await user.save();
  await logAudit('auth.login', 'User', user._id, { role: user.role }, user);

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie', sessionCookie(token));
  return ok(res, { user: user.toSafeJSON() }, 'Logged in');
});

const me = asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return ok(res, req.user.toSafeJSON(), 'Current user');
});

const logout = asyncHandler(async (req, res) => {
  await Session.updateOne({ tokenId: req.tokenId, user: req.user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await logAudit('auth.logout', 'User', req.user._id, {}, req.user);
  res.setHeader('Cache-Control', 'no-store');
  if (req.authViaCookie) res.setHeader('Set-Cookie', clearedSessionCookie());
  return ok(res, null, 'Logged out');
});

const changePasswordRules = [
  body('currentPassword').isString().notEmpty(),
  body('newPassword').isString().isLength({ min: 12, max: 128 }).withMessage('New password must be 12–128 characters'),
];

const changePassword = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return fail(res, 422, 'Validation failed', errors.array().map((item) => ({ field: item.path, message: item.msg })));
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user || !(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) return fail(res, 401, 'Current password is incorrect');
  if (req.body.currentPassword === req.body.newPassword) return fail(res, 422, 'New password must differ from the current password');
  user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
  await user.save();
  await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  res.setHeader('Cache-Control', 'no-store');
  if (req.authViaCookie) res.setHeader('Set-Cookie', clearedSessionCookie());
  await logAudit('auth.password.change', 'User', user._id, {}, req.user);
  return ok(res, null, 'Password changed. Please log in again.');
});

module.exports = { login, me, logout, changePassword, loginRules, changePasswordRules, normalizeLoginEmail };

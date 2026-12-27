const bcrypt = require('bcrypt');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { signToken, registerSession, sessionCookie, clearedSessionCookie } = require('../middleware/auth');
const Session = require('../models/Session');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const { recordSuccessfulLogin } = require('../middleware/loginRateLimit');
const { LOCKOUT, isLocked } = require('../config/lockout');

const LOCKED_MESSAGE = 'This account is locked after too many failed sign-in attempts. Ask an administrator to unlock it.';
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('karmasetu-timing-pad-not-a-real-password', 12);

/** Atomically counts one failed password attempt and locks the account at the threshold. */
async function recordFailedLogin(user, now) {
  const updated = await User.findOneAndUpdate(
    { _id: user._id },
    { $inc: { failedLoginCount: 1 } },
    { returnDocument: 'after', projection: { failedLoginCount: 1 } },
  ).lean();
  if (updated && updated.failedLoginCount >= LOCKOUT.maxFailedLogins) {
    // The lockedUntil:null guard means a concurrent failure cannot extend an active lock.
    const result = await User.updateOne(
      { _id: user._id, lockedUntil: null },
      { $set: { lockedUntil: new Date(now.getTime() + LOCKOUT.lockMinutes * 60 * 1000) } },
    );
    if (result.modifiedCount === 1) {
      await logAudit('auth.lockout', 'User', user._id, { failedLoginCount: updated.failedLoginCount, lockMinutes: LOCKOUT.lockMinutes }, user);
    }
  }
}

function normalizeLoginEmail(value) {
  // Keep the account identifier semantics consistent with Admin provisioning:
  // email addresses are trimmed and lower-cased, not rewritten using provider-
  // specific Gmail dot/plus rules that could target a different stored account.
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

const loginRules = [
  body('email').optional({ values: 'falsy' }).customSanitizer(normalizeLoginEmail).isString().isLength({ min: 1, max: 254 }).withMessage('A valid email or username is required'),
  body('username').optional({ values: 'falsy' }).customSanitizer(normalizeLoginEmail).isString().isLength({ min: 1, max: 254 }).withMessage('A valid email or username is required'),
  body('password').isString().isLength({ min: 1 }).withMessage('Password is required'),
];

const login = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return fail(res, 422, 'Validation failed', errors.array().map((e) => ({ field: e.path, message: e.msg })));
  }

  const rawIdentifier = normalizeLoginEmail(req.body.email || req.body.username || '');
  if (!rawIdentifier) {
    return fail(res, 422, 'Validation failed', [{ field: 'email', message: 'A valid email or username is required' }]);
  }
  const { password } = req.body;
  const query = rawIdentifier.includes('@')
    ? { email: rawIdentifier }
    : { $or: [{ employeeId: rawIdentifier }, { email: `${rawIdentifier}@karmasetu.dev` }, { email: `${rawIdentifier}@karmasetu.local` }] };
  const user = await User.findOne(query)
    .select('+passwordHash')
    .populate('schemes', 'code name');

  // Same message and bcrypt work for unknown account and wrong password (no enumeration/timing leak).
  if (!user || !user.isActive) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    return fail(res, 401, 'Invalid email or password');
  }
  if (isLocked(user, now)) return fail(res, 423, LOCKED_MESSAGE);

  const now = new Date();
  // An expired lock starts a fresh count of failed attempts.
  if (user.lockedUntil && new Date(user.lockedUntil).getTime() <= now.getTime()) {
    await User.updateOne({ _id: user._id, lockedUntil: { $lte: now } }, { $set: { failedLoginCount: 0, lockedUntil: null } });
    user.failedLoginCount = 0;
    user.lockedUntil = null;
  }
  if (isLocked(user, now)) {
    const retryAfterSeconds = Math.max(1, Math.ceil((new Date(user.lockedUntil).getTime() - now.getTime()) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(423).json({
      success: false,
      code: 'LOGIN_LOCKED',
      message: LOCKED_MESSAGE,
      details: { locked: true, retryAfterSeconds },
    });
  }

  const matches = await bcrypt.compare(password, user.passwordHash);
  if (!matches) {
    await recordFailedLogin(user, now);
    return fail(res, 401, 'Invalid email or password');
  }

  try { await recordSuccessfulLogin(req); }
  catch { return fail(res, 503, 'Login service is temporarily unavailable'); }

  const token = signToken(user);
  await registerSession(token, user, req);
  user.lastLoginAt = new Date();
  user.failedLoginCount = 0;
  user.lockedUntil = null;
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
  user.mustChangePassword = false;
  await user.save();
  await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  res.setHeader('Cache-Control', 'no-store');
  if (req.authViaCookie) res.setHeader('Set-Cookie', clearedSessionCookie());
  await logAudit('auth.password.change', 'User', user._id, {}, req.user);
  return ok(res, null, 'Password changed. Please log in again.');
});

module.exports = { login, me, logout, changePassword, loginRules, changePasswordRules, normalizeLoginEmail };

const bcrypt = require('bcrypt');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { signToken } = require('../middleware/auth');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');

const loginRules = [
  body('email').isEmail().withMessage('A valid email is required').normalizeEmail(),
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

  const token = signToken(user);
  logAudit('auth.login', 'User', user._id, { email: user.email, role: user.role });

  return ok(res, { token, user: user.toSafeJSON() }, 'Logged in');
});

const me = asyncHandler(async (req, res) => ok(res, req.user.toSafeJSON(), 'Current user'));

module.exports = { login, me, loginRules };

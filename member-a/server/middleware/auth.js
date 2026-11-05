const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { fail } = require('../utils/response');

function signToken(user) {
  return jwt.sign(
    { sub: String(user._id), role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
}

/** Verifies the Bearer token and attaches the live user document. */
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      return fail(res, 401, 'Authentication required');
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return fail(res, 401, err.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Invalid token');
    }

    const user = await User.findById(decoded.sub).populate('schemes', 'code name');
    if (!user || !user.isActive) {
      return fail(res, 401, 'Account not found or inactive');
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { authenticate, signToken };

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const Session = require('../models/Session');
const { fail } = require('../utils/response');

function signToken(user) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
  const tokenId = crypto.randomBytes(24).toString('hex');
  return jwt.sign(
    { sub: String(user._id), role: user.role, jti: tokenId },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h', issuer: 'karmasetu', audience: 'karmasetu-client' }
  );
}

/** Verifies the Bearer token and attaches the live user document. */
async function authenticate(req, res, next) {
  // The application-level permission gate may already have validated this
  // request's live user/session. Reuse that verified context in router gates.
  if (req.user && req.tokenId) return next();
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      return fail(res, 401, 'Authentication required');
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'karmasetu', audience: 'karmasetu-client' });
    } catch (err) {
      return fail(res, 401, err.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Invalid token');
    }

    const user = await User.findById(decoded.sub).populate('schemes', 'code name');
    if (!user || !user.isActive) {
      return fail(res, 401, 'Account not found or inactive');
    }
    const session = await Session.exists({ tokenId: decoded.jti, user: user._id, revokedAt: null, expiresAt: { $gt: new Date() } });
    if (!session) return fail(res, 401, 'Session is no longer valid');

    req.user = user;
    req.tokenId = decoded.jti;
    return next();
  } catch (err) {
    return next(err);
  }
}

async function registerSession(token, user, request) {
  const decoded = jwt.decode(token);
  if (!decoded?.jti || !decoded?.exp) throw new Error('Unable to initialize session');
  await Session.create({ tokenId: decoded.jti, user: user._id, expiresAt: new Date(decoded.exp * 1000), userAgent: String(request.get('user-agent') || '').slice(0, 300), createdIp: String(request.ip || '').slice(0, 64) });
}

module.exports = { authenticate, signToken, registerSession };

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const Session = require('../models/Session');
const { fail } = require('../utils/response');
const { migrateReportingLines } = require('../services/reportingMigration');

const SESSION_COOKIE = 'karmasetu_session';

function signToken(user) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
  const tokenId = crypto.randomBytes(24).toString('hex');
  return jwt.sign(
    { sub: String(user._id), role: user.role, jti: tokenId },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h', issuer: 'karmasetu', audience: 'karmasetu-client' }
  );
}

function tokenFromRequest(req) {
  const cookieHeader = req.headers.cookie || '';
  const cookie = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (cookie) return cookie.slice(SESSION_COOKIE.length + 1);

  // Keep Authorization bearer support for non-browser API clients and existing
  // integrations. The browser client uses only the HttpOnly cookie.
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  return scheme === 'Bearer' && token ? token : null;
}

/** Verifies the HttpOnly browser cookie or an explicit API Bearer token. */
async function authenticate(req, res, next) {
  // The application-level permission gate may already have validated this
  // request's live user/session. Reuse that verified context in router gates.
  if (req.user && req.tokenId) return next();
  try {
    const cookieAuth = (req.headers.cookie || '').split(';').some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`));
    const token = tokenFromRequest(req);
    if (!token) return fail(res, 401, 'Authentication required');
    req.authViaCookie = cookieAuth;

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'karmasetu', audience: 'karmasetu-client' });
    } catch (err) {
      if (cookieAuth) res.setHeader('Set-Cookie', clearedSessionCookie());
      return fail(res, 401, err.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Invalid token');
    }

    let user = await User.findById(decoded.sub).populate('schemes', 'code name');
    if (!user || !user.isActive) {
      if (cookieAuth) res.setHeader('Set-Cookie', clearedSessionCookie());
      return fail(res, 401, 'Account not found or inactive');
    }
    const session = await Session.exists({ tokenId: decoded.jti, user: user._id, revokedAt: null, expiresAt: { $gt: new Date() } });
    if (!session) {
      if (cookieAuth) res.setHeader('Set-Cookie', clearedSessionCookie());
      return fail(res, 401, 'Session is no longer valid');
    }

    req.user = user;
    if (user.role !== 'Admin') {
      // Production servers normally backfill this at startup. Tests and other
      // embedding applications construct `app` directly, so perform the same
      // deterministic backfill here when a legacy account has no manager
      // reference. Invalid existing chains are left untouched and fail closed.
      // The migration never grants access by itself: it only attaches an
      // existing active manager, and all scope checks remain fail-closed.
      if (!user.reportsTo) await migrateReportingLines(User, { missingOnly: true });
      user = await User.findById(decoded.sub).populate('schemes', 'code name');
      // A read-only snapshot lets synchronous scope helpers enforce the
      // reporting chain consistently across all task/issue controllers. Do
      // not fall back to a broad jurisdiction scan if this read fails: the
      // outer error handler will fail the request closed instead.
      req.user.scopeUsers = await User.find({}).select('name role reportsTo reportsToName reportsToRole employeeId schemes jurisdiction isActive').lean();
    }
    req.tokenId = decoded.jti;
    req.authViaCookie = Boolean((req.headers.cookie || '').split(';').some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`)));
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

function sessionCookie(token, now = Date.now()) {
  const decoded = jwt.decode(token);
  if (!decoded?.exp) throw new Error('Unable to set session cookie without an expiry');
  const maxAge = Math.max(0, decoded.exp * 1000 - now);
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Max-Age=${Math.floor(maxAge / 1000)}; Expires=${new Date(decoded.exp * 1000).toUTCString()}; Path=/api; HttpOnly; SameSite=Lax${secure}`;
}

function clearedSessionCookie() {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/api; HttpOnly; SameSite=Lax${secure}`;
}

module.exports = { authenticate, signToken, registerSession, SESSION_COOKIE, sessionCookie, clearedSessionCookie };

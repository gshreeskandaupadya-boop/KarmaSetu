const { isAllowedCorsOrigin } = require('../config/corsPolicy');
const { SESSION_COOKIE } = require('./auth');
const { fail } = require('../utils/response');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hasSessionCookie(cookieHeader = '') {
  return String(cookieHeader).split(';').some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`));
}

/**
 * Cookie-authenticated unsafe methods require an exact allowed browser Origin.
 * SameSite=Lax is an additional browser control, not the sole CSRF defense.
 * Explicit Bearer API clients may omit Origin; any supplied untrusted Origin
 * is rejected for unsafe methods regardless of the credential type.
 */
function protectCookieRequests(req, res, next) {
  if (SAFE_METHODS.has(String(req.method || 'GET').toUpperCase())) return next();
  const origin = req.get('origin');
  const validOrigin = Boolean(origin && origin !== 'null' && isAllowedCorsOrigin(origin, process.env));

  if (origin && !validOrigin) return fail(res, 403, 'Request origin is not allowed');
  if (hasSessionCookie(req.headers.cookie) && !validOrigin) {
    return fail(res, 403, 'A valid Origin header is required for cookie-authenticated changes');
  }
  return next();
}

module.exports = { protectCookieRequests, hasSessionCookie };

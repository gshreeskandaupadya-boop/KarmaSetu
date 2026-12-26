const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { SESSION_COOKIE, sessionCookie, clearedSessionCookie } = require('../../../../A/server/middleware/auth');
const { protectCookieRequests, hasSessionCookie } = require('../../../../A/server/middleware/csrf');

function invoke(request) {
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  protectCookieRequests({
    method: request.method || 'POST',
    headers: { cookie: request.cookie || '' },
    get(name) { return name.toLowerCase() === 'origin' ? request.origin : undefined; },
  }, response, () => { nextCalled = true; });
  return { response, nextCalled };
}

test('browser session cookie is HttpOnly, SameSite=Lax, path-scoped, expiring, and Secure in production', () => {
  const originalMode = process.env.NODE_ENV;
  const now = Date.now();
  const token = jwt.sign({ sub: 'user-id', jti: 'cookie-test' }, 'cookie-test-secret-with-at-least-32-chars', {
    expiresIn: 3600, issuer: 'karmasetu', audience: 'karmasetu-client',
  });
  try {
    process.env.NODE_ENV = 'production';
    const cookie = sessionCookie(token, now);
    assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=`));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\/api/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /Max-Age=\d+/);
    assert.match(cookie, /Expires=/);
    assert.match(clearedSessionCookie(), /Max-Age=0/);
    assert.match(clearedSessionCookie(), /Expires=Thu, 01 Jan 1970 00:00:00 GMT/);
    assert.match(clearedSessionCookie(), /Secure/);
  } finally {
    if (originalMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalMode;
  }
});

test('CSRF guard requires an allowed Origin for cookie changes and rejects hostile origins', () => {
  const cookie = `${SESSION_COOKIE}=opaque`;
  assert.equal(hasSessionCookie(cookie), true);
  assert.equal(invoke({ cookie }).response.statusCode, 403);
  const allowedOrigin = process.env.CLIENT_ORIGIN?.split(',')[0] || 'http://localhost:5173';
  const allowed = invoke({ cookie, origin: allowedOrigin });
  assert.equal(allowed.nextCalled, true);
  const hostile = invoke({ cookie, origin: 'https://attacker.invalid' });
  assert.equal(hostile.response.statusCode, 403);
  const hostileBearer = invoke({ origin: 'https://attacker.invalid' });
  assert.equal(hostileBearer.response.statusCode, 403);
  assert.equal(invoke({ method: 'GET', cookie }).nextCalled, true);
  assert.equal(invoke({ method: 'POST' }).nextCalled, true, 'non-cookie API clients may omit Origin');
});

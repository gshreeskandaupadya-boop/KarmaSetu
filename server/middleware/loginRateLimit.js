const crypto = require('crypto');
const LoginAttemptBucket = require('../models/LoginAttemptBucket');

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;
let indexesReady;

async function ensureIndexes() {
  if (!indexesReady) {
    indexesReady = LoginAttemptBucket.createIndexes().catch((err) => {
      indexesReady = null;
      throw err;
    });
  }
  return indexesReady;
}

function bucketIdentity(req, now = Date.now()) {
  const secret = process.env.RATE_LIMIT_HMAC_SECRET || process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('A 32-character JWT_SECRET or RATE_LIMIT_HMAC_SECRET is required for login throttling');
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const key = crypto.createHmac('sha256', secret).update(ip).digest('hex');
  return { key, window: Math.floor(now / WINDOW_MS) };
}

function rateLimited(res) {
  const retryAfter = WINDOW_MS - (Date.now() % WINDOW_MS);
  res.set('Retry-After', String(Math.ceil(retryAfter / 1000)));
  return res.status(429).json({ success: false, message: 'Too many failed login attempts. Try again later.' });
}

async function reserveLoginAttempt(identity) {
  const expiresAt = new Date((identity.window + 2) * WINDOW_MS);
  // Reserve a slot atomically before doing password work. A read-then-increment
  // counter lets concurrent requests all pass while the bucket is below limit.
  for (let retry = 0; retry < 5; retry += 1) {
    try {
      const bucket = await LoginAttemptBucket.findOneAndUpdate(
        { ...identity, failures: { $lt: MAX_FAILURES } },
        { $inc: { failures: 1 }, $setOnInsert: { expiresAt } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true },
      ).select('failures').lean();
      if (bucket?.failures <= MAX_FAILURES) return true;
    } catch (err) {
      if (err.code !== 11000) throw err;
      // A concurrent upsert may have won the unique identity key. Re-read
      // atomically on the next loop; a saturated bucket is a normal denial.
      const current = await LoginAttemptBucket.findOne(identity).select('failures').lean();
      if (current?.failures >= MAX_FAILURES) return false;
    }
  }
  throw new Error('Could not reserve a login attempt after concurrent writes');
}

async function loginRateLimit(req, res, next) {
  try {
    const identity = bucketIdentity(req);
    await ensureIndexes();
    if (!(await reserveLoginAttempt(identity))) return rateLimited(res);
    req.loginThrottleIdentity = identity;
    req.loginAttemptReserved = true;
    return next();
  } catch (err) {
    // Fail closed: a shared throttle store outage must not silently disable the guard.
    return res.status(503).json({ success: false, message: 'Login service is temporarily unavailable' });
  }
}

async function recordSuccessfulLogin(req) {
  if (!req.loginAttemptReserved || !req.loginThrottleIdentity) return;
  const result = await LoginAttemptBucket.updateOne(
    { ...req.loginThrottleIdentity, failures: { $gt: 0 } },
    { $inc: { failures: -1 } },
  );
  if (result.modifiedCount !== 1) throw new Error('Unable to release reserved login throttle slot');
  req.loginAttemptReserved = false;
}

module.exports = { loginRateLimit, recordSuccessfulLogin, bucketIdentity, MAX_FAILURES, WINDOW_MS };

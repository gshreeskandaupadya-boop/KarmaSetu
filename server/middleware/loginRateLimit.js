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

async function loginRateLimit(req, res, next) {
  let identity;
  try {
    identity = bucketIdentity(req);
    await ensureIndexes();
    const bucket = await LoginAttemptBucket.findOne(identity).select('failures').lean();
    if (bucket?.failures >= MAX_FAILURES) {
      const retryAfter = WINDOW_MS - (Date.now() % WINDOW_MS);
      res.set('Retry-After', String(Math.ceil(retryAfter / 1000)));
      return res.status(429).json({ success: false, message: 'Too many failed login attempts. Try again later.' });
    }
    req.loginThrottleIdentity = identity;
    return next();
  } catch (err) {
    // Fail closed: a shared throttle store outage must not silently disable the guard.
    return res.status(503).json({ success: false, message: 'Login service is temporarily unavailable' });
  }
}

async function recordFailedLogin(req) {
  const identity = req.loginThrottleIdentity || bucketIdentity(req);
  const expiresAt = new Date((identity.window + 2) * WINDOW_MS);
  try {
    await LoginAttemptBucket.findOneAndUpdate(
      identity,
      { $inc: { failures: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (err) {
    // Concurrent first writes can race on the unique identity index; retry atomically.
    if (err.code !== 11000) throw err;
    await LoginAttemptBucket.updateOne(identity, { $inc: { failures: 1 } });
  }
}

module.exports = { loginRateLimit, recordFailedLogin, bucketIdentity, MAX_FAILURES, WINDOW_MS };

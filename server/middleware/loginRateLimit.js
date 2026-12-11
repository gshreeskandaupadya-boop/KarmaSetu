const buckets = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;

/** Process-local brute-force guard. Use gateway/Redis throttling when scaled. */
function loginRateLimit(req, res, next) {
  const now = Date.now();
  const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) bucket = { failures: 0, resetAt: now + WINDOW_MS };
  if (bucket.failures >= MAX_FAILURES) {
    res.set('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    return res.status(429).json({ success: false, message: 'Too many failed login attempts. Try again later.' });
  }
  res.once('finish', () => {
    const current = buckets.get(key) || bucket;
    if (res.statusCode === 401) current.failures += 1;
    else if (res.statusCode < 400) current.failures = 0;
    buckets.set(key, current);
    if (buckets.size > 10000) {
      for (const [candidate, value] of buckets) if (value.resetAt <= Date.now()) buckets.delete(candidate);
    }
  });
  return next();
}

module.exports = { loginRateLimit, MAX_FAILURES, WINDOW_MS };

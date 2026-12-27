require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { isAllowedCorsOrigin } = require('./config/corsPolicy');

const app = express();
const { parseTrustProxySetting } = require('./config/trustProxy');
const trustedProxySetting = parseTrustProxySetting(process.env.TRUST_PROXY);
if (trustedProxySetting !== false) app.set('trust proxy', trustedProxySetting);

/* -------------------------------------------------------------------------- */
/* Core middleware                                                            */
/* -------------------------------------------------------------------------- */
app.use(
  cors({
    origin(origin, callback) {
      // Exact configured origins always apply. Broad localhost/preview
      // allowances exist only outside production; production fails closed.
      return callback(null, isAllowedCorsOrigin(origin, process.env));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
// Translation persistence is handled by the Mongoose translation plugin on
// user-authored models; request bodies must remain free of storage metadata.
app.disable('x-powered-by');
app.use((req, res, next) => {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    'Cross-Origin-Resource-Policy': 'same-site',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
  };
  if (process.env.NODE_ENV === 'production') {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  res.set(headers);
  next();
});
app.use(require('./middleware/csrf').protectCookieRequests);

// Lightweight per-IP general API rate limiter (zero external dependencies).
const apiRateBuckets = new Map();
const API_RATE_WINDOW_MS = 60_000;
const API_RATE_MAX = Number(process.env.API_RATE_LIMIT_MAX || 300);
app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  const now = Date.now();
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  let bucket = apiRateBuckets.get(ip);
  if (!bucket || now - bucket.start >= API_RATE_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    apiRateBuckets.set(ip, bucket);
    if (apiRateBuckets.size > 5000) {
      for (const [k, v] of apiRateBuckets) {
        if (now - v.start >= API_RATE_WINDOW_MS) apiRateBuckets.delete(k);
      }
    }
  }
  bucket.count += 1;
  if (bucket.count > API_RATE_MAX) {
    res.set('Retry-After', String(Math.ceil((API_RATE_WINDOW_MS - (now - bucket.start)) / 1000)));
    return res.status(429).json({ success: false, message: 'Too many requests. Please slow down and try again.' });
  }
  return next();
});

/* -------------------------------------------------------------------------- */
/* Uploads: photos are kept in GridFS and served only through the authenticated, scope-checked API. */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/* Auto-mounted routers: every routes/*.routes.js exports { router, basePath }*/
/* -------------------------------------------------------------------------- */
const routesDir = path.join(__dirname, 'routes');
const mounted = [];

// Public QR status router: mounted WITHOUT authentication or the
// permission matrix (see routes/public.routes.js). It is skipped by the
// auto-mount loop below and documented as the single public exemption in
// test/unit/route-permission-matrix.test.js.
app.use('/api/public', require('./routes/public.routes').router);
mounted.push('/api/public');

fs.readdirSync(routesDir)
  .filter((file) => file.endsWith('.routes.js') && file !== 'public.routes.js')
  .sort()
  .forEach((file) => {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const mod = require(path.join(routesDir, file));
    const router = mod.router || mod.default || mod;
    const basePath = mod.basePath || `/${file.replace('.routes.js', '')}`;
    if (typeof router !== 'function') {
      // eslint-disable-next-line no-console
      console.warn(`[karmasetu] skipped ${file}: no Express router exported`);
      return;
    }
    const { enforcePermissionMatrix } = require('./middleware/permissionMatrix');
    app.use(`/api${basePath}`, enforcePermissionMatrix, router);
    mounted.push(`/api${basePath}`);
  });

app.get('/api/health', async (req, res) => {
  const readyState = mongoose.connection.readyState;
  let dbStatus = readyState === 1 ? 'connected' : readyState === 2 ? 'connecting' : 'disconnected';
  if (readyState === 1 && mongoose.connection.db) {
    try {
      await mongoose.connection.db.admin().ping();
    } catch {
      dbStatus = 'unreachable';
    }
  }
  const healthy = dbStatus === 'connected';
  const statusCode = healthy ? 200 : 503;
  return res.status(statusCode).json({
    success: healthy,
    message: healthy ? 'KarmaSetu API is running' : 'Database unavailable',
    data: { db: dbStatus, mounted },
  });
});

/* -------------------------------------------------------------------------- */
/* 404 + central error handler (shared response envelope)                     */
/* -------------------------------------------------------------------------- */
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  const isServerError = status >= 500;

  if (isServerError) {
    // eslint-disable-next-line no-console
    console.error('[karmasetu] unhandled error:', err);
  }

  const body = {
    success: false,
    message: isServerError ? 'Something went wrong on the server' : err.message || 'Request failed',
  };
  if (err.errors) body.errors = err.errors;
  if (err.code === 'LIMIT_FILE_SIZE') {
    body.message = 'File is too large';
  }
  if (err.name === 'ValidationError') {
    body.message = 'Validation failed';
    body.errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  }
  if (err.name === 'CastError') {
    body.message = `Invalid ${err.path}`;
  }
  if (err.code === 11000) {
    body.message = `Duplicate value for ${Object.keys(err.keyValue || {}).join(', ')}`;
  }

  res.status(isServerError && err.name === 'ValidationError' ? 422 : status).json(body);
});

module.exports = app;

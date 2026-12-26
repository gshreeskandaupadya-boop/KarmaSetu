require('./register-paths');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { isAllowedCorsOrigin } = require('../A/server/config/corsPolicy');

const app = express();
const { parseTrustProxySetting } = require('../A/server/config/trustProxy');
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
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    'Cross-Origin-Resource-Policy': 'same-site',
  });
  next();
});
app.use(require('../A/server/middleware/csrf').protectCookieRequests);

/* -------------------------------------------------------------------------- */
/* Static uploads (Multer writes here)                                        */
/* -------------------------------------------------------------------------- */
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
// Uploaded evidence is served only through the authenticated, scope-checked API.

/* -------------------------------------------------------------------------- */
/* Auto-mounted routers: every route file in the member folders               */
/* (A/server, B/server, C/server, D/server .routes/*.routes.js) exports       */
/* { router, basePath }.                                                      */
/* -------------------------------------------------------------------------- */
const repoRoot = path.resolve(__dirname, '..');
const MEMBER_FOLDERS = ['A', 'B', 'C', 'D'];
const mounted = [];

// Public QR status router: mounted WITHOUT authentication or the
// permission matrix (see D/server/routes/public.routes.js). It is skipped by
// the auto-mount loop below and documented as the single public exemption in
// D/server/test/unit/route-permission-matrix.test.js.
app.use('/api/public', require('../D/server/routes/public.routes').router);
mounted.push('/api/public');

MEMBER_FOLDERS.flatMap((owner) => {
  const routesDir = path.join(repoRoot, owner, 'server', 'routes');
  if (!fs.existsSync(routesDir)) return [];
  return fs
    .readdirSync(routesDir)
    .filter((file) => file.endsWith('.routes.js') && file !== 'public.routes.js')
    .map((file) => ({ owner, file, routesDir }));
})
  .sort((a, b) => `${a.owner}/${a.file}`.localeCompare(`${b.owner}/${b.file}`))
  .forEach(({ owner, file, routesDir }) => {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const mod = require(path.join(routesDir, file));
    const router = mod.router || mod.default || mod;
    const basePath = mod.basePath || `/${file.replace('.routes.js', '')}`;
    if (typeof router !== 'function') {
      // eslint-disable-next-line no-console
      console.warn(`[karmasetu] skipped ${owner}/${file}: no Express router exported`);
      return;
    }
    const { enforcePermissionMatrix } = require('../A/server/middleware/permissionMatrix');
    app.use(`/api${basePath}`, enforcePermissionMatrix, router);
    mounted.push(`/api${basePath}`);
  });

app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'KarmaSetu API is running', data: { mounted } });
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

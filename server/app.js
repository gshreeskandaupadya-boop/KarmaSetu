require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');

const app = express();
const trustedProxyHops = String(process.env.TRUST_PROXY || '').trim();
if (trustedProxyHops && trustedProxyHops !== 'false') {
  if (trustedProxyHops === 'true' || trustedProxyHops.includes('*')) {
    throw new Error('TRUST_PROXY must be an explicit hop count or trusted proxy IP/CIDR list; wildcard trust is unsafe');
  }
  app.set('trust proxy', /^\\d+$/.test(trustedProxyHops)
    ? Number(trustedProxyHops)
    : trustedProxyHops.split(',').map((value) => value.trim()).filter(Boolean));
}

/* -------------------------------------------------------------------------- */
/* Core middleware                                                            */
/* -------------------------------------------------------------------------- */
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin / server-to-server requests have no Origin header.
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      // Preview + LAN hosts: allow any *.e2b.app host and localhost/127.0.0.1
      // on any port so the Vite proxy and hosted preview both work in dev.
      if (/^https?:\/\/[a-z0-9-]+\.e2b\.app$/i.test(origin)) return callback(null, true);
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return callback(null, true);
      return callback(null, false);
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

/* -------------------------------------------------------------------------- */
/* Static uploads (Multer writes here)                                        */
/* -------------------------------------------------------------------------- */
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
// Uploaded evidence is served only through the authenticated, scope-checked API.

/* -------------------------------------------------------------------------- */
/* Auto-mounted routers: every routes/*.routes.js exports { router, basePath }*/
/* -------------------------------------------------------------------------- */
const routesDir = path.join(__dirname, 'routes');
const mounted = [];

fs.readdirSync(routesDir)
  .filter((file) => file.endsWith('.routes.js'))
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

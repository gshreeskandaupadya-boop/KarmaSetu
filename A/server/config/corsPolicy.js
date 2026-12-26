const LOCAL_ORIGIN_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
const PREVIEW_ORIGIN_PATTERN = /^https?:\/\/[a-z0-9-]+\.e2b\.app$/i;

function configuredOrigins(env = process.env) {
  const configured = String(env.CLIENT_ORIGIN || '').split(',').map((origin) => origin.trim()).filter(Boolean);
  if (configured.length) return configured;
  // A missing allowlist is a closed policy in production. Local development
  // retains its documented Vite default, but deployment must configure its host.
  return env.NODE_ENV === 'production' ? [] : ['http://localhost:5173'];
}

function isAllowedCorsOrigin(origin, env = process.env) {
  // Server-to-server and same-origin requests may omit Origin.
  if (!origin) return true;
  if (configuredOrigins(env).includes(origin)) return true;
  if (env.NODE_ENV === 'production') return false;
  return LOCAL_ORIGIN_PATTERN.test(origin) || PREVIEW_ORIGIN_PATTERN.test(origin);
}

module.exports = { configuredOrigins, isAllowedCorsOrigin };

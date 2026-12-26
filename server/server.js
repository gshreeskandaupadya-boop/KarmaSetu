require('./register-paths');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const app = require('./app');
const connectDB = require('../A/server/config/db');
const { startSlaMonitor, stopSlaMonitor } = require('../C/server/services/slaMonitor');
const { validateSecurityConfig } = require('../A/server/config/security');

const PORT = process.env.PORT || 5000;

async function start() {
  validateSecurityConfig(process.env);
  await connectDB();
  startSlaMonitor();
  const server = app.listen(PORT, '0.0.0.0', () => {
    // eslint-disable-next-line no-console
    console.log(`[karmasetu] API listening on http://localhost:${PORT}/api`);
  });

  const shutdown = (signal) => {
    // eslint-disable-next-line no-console
    console.log(`[karmasetu] ${signal} received, closing server`);
    stopSlaMonitor();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[karmasetu] failed to start:', err.message);
  process.exit(1);
});

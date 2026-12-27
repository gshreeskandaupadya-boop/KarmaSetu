require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const app = require('./app');
const connectDB = require('./config/db');
const { startSlaMonitor, stopSlaMonitor } = require('./services/slaMonitor');
const { validateSecurityConfig } = require('./config/security');
const { migrateReportingLines } = require('./services/reportingMigration');

const PORT = process.env.PORT || 5000;

async function start() {
  validateSecurityConfig(process.env);
  await connectDB();
  try {
    const migration = await migrateReportingLines();
    if (migration.updated) console.log(`[karmasetu] reporting-line migration updated ${migration.updated} users`);
    if (migration.unresolved.length) console.warn(`[karmasetu] ${migration.unresolved.length} users have no active reporting manager`);
  } catch (error) {
    // Startup remains available, but authenticated hierarchy reads fail closed
    // if their snapshot cannot be loaded.
    console.warn(`[karmasetu] reporting-line migration skipped: ${error.message}`);
  }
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

#!/usr/bin/env node
/** Backfill Officer -> Admin, Supervisor -> Officer, Worker -> Supervisor. */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { migrateReportingLines } = require('../services/reportingMigration');

async function main() {
  await connectDB();
  const result = await migrateReportingLines(undefined, { dryRun: process.argv.includes('--dry-run') });
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ checked: result.checked, updated: result.updated, unresolved: result.unresolved, dryRun: process.argv.includes('--dry-run') }, null, 2));
  if (result.unresolved.length) process.exitCode = 2;
  await mongoose.disconnect();
}

main().catch(async (error) => {
  // eslint-disable-next-line no-console
  console.error(error.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});

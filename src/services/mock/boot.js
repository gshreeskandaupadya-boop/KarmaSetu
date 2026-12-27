import { configureReadyInitializer, ensureReady, withMutex, getDb } from './db';
import { migrateMockReportingLines } from './reportingMigration';
import { seedDatabase } from './seed';
import { runSlaMonitorInternal } from './engine';
import { attachQueueNetworkListeners } from './submissionEngine';

let configured = false;
let bootExtrasDone = false;

if (!configured) {
  configured = true;
  configureReadyInitializer(async () => {
    await seedDatabase();
    await migrateMockReportingLines(await getDb());
  });
}

export async function ensureMockReady() {
  await ensureReady();
  if (!bootExtrasDone) {
    bootExtrasDone = true;
    attachQueueNetworkListeners();
    try {
      await withMutex(async () => runSlaMonitorInternal());
    } catch {
      // Never fail a read because of a background SLA scan.
    }
  }
  return true;
}

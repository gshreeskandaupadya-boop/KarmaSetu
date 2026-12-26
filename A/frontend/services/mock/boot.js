import { configureReadyInitializer, ensureReady, withMutex } from './db';
import { seedDatabase } from '../../../../D/frontend/services/mock/seed';
import { runSlaMonitorInternal } from './engine';
import { attachQueueNetworkListeners } from '../../../../B/frontend/services/mock/submissionEngine';

let configured = false;
let bootExtrasDone = false;

if (!configured) {
  configured = true;
  configureReadyInitializer(async () => {
    await seedDatabase();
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

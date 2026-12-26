import {
  DEFAULT_ANCHOR_MS,
  SEED_VERSION,
  advanceClockBy,
  clearAllStores,
  emitDataChange,
  emitNetworkChange,
  getClockState,
  getDb,
  getDemoFlags,
  isOfflineSync,
  nowIso,
  nowMs,
  setClockFromSeed,
  setDemoOfflineState,
  setFailNextUploadFlag,
  uid,
  withMutex,
} from '../../../../A/frontend/services/mock/db';
import { clearStoredSession, storeSession } from '../../../../A/frontend/services/mock/session';
import { runSlaMonitorInternal } from '../../../../A/frontend/services/mock/engine';
import { seedDatabase } from './seed';
import { requireActor } from '../../../../A/frontend/services/mock/session';

export function readDemoStateSync() {
  const clockState = getClockState();
  const flags = getDemoFlags();
  return {
    mock: true,
    simulatedOffline: flags.demoOffline,
    demoOffline: flags.demoOffline,
    browserOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    offline: isOfflineSync(),
    effectiveOffline: isOfflineSync(),
    failNextUpload: flags.failNextUpload,
    clockOffsetMs: clockState.offsetMs,
    offsetMs: clockState.offsetMs,
    offsetHours: Math.round(clockState.offsetMs / 3600000),
    nowIso: clockState.nowIso,
    serverTime: clockState.nowIso,
  };
}

export const demoMock = {
  async getDemoState() {
    return readDemoStateSync();
  },

  async setSimulatedOffline(value) {
    await requireActor();
    await setDemoOfflineState(Boolean(value));
    return readDemoStateSync();
  },

  async setOffline(value) {
    return demoMock.setSimulatedOffline(value);
  },

  async setFailNextUpload(value = true) {
    await requireActor();
    await setFailNextUploadFlag(Boolean(value));
    return readDemoStateSync();
  },

  async advanceTime(hours = 24) {
    await requireActor();
    const h = Number(hours || 24) > 0 ? Number(hours || 24) : 24;
    // Run clock advance (uses its own lock), THEN escalation scan (sequential locks — no nested withMutex).
    await advanceClockBy(h);
    const res = await withMutex(async () => runSlaMonitorInternal());
    emitDataChange('clock-advanced');
    return {
      ...readDemoStateSync(),
      hours: h,
      escalatedCount: res?.newCount || 0,
      newCount: res?.newCount || 0,
      escalated: res?.newCount || 0,
    };
  },

  async runEscalationCheck() {
    await requireActor();
    const res = await withMutex(async () => runSlaMonitorInternal());
    emitDataChange('escalation-scan');
    return {
      escalatedCount: res?.newCount || 0,
      newCount: res?.newCount || 0,
    };
  },

  async resetDemoData() {
    const actor = await requireActor();
    const username = actor.username;

    await clearAllStores();
    await seedDatabase();
    await dbFinishReseed();

    // Restore session for the demo account if it still exists in the seed; otherwise require sign-in.
    const db = await getDb();
    const allUsers = await db.getAll('users');
    const match = allUsers.find((u) => u.usernameLower === username.toLowerCase());

    clearStoredSession();
    let signedInAs = null;
    if (match) {
      const token = `mockjwt.${uid('tok')}.${Math.random().toString(36).slice(2, 14)}`;
      await db.put('sessions', { token, userId: match.id, createdAt: nowIso() });
      storeSession(token, match);
      signedInAs = match.username;
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('karmasetu:auth-changed'));
      window.dispatchEvent(new CustomEvent('karmasetu:demo-reset'));
    }
    emitDataChange('demo-reset');
    emitNetworkChange('demo-reset-online');

    return {
      ok: true,
      signedInAs,
      mustSignInAgain: !signedInAs,
      nowIso: nowIso(),
      nowMs: nowMs(),
    };
  },
};

async function dbFinishReseed() {
  setClockFromSeed(DEFAULT_ANCHOR_MS);
  const db = await getDb();
  await db.put('meta', { key: 'clock', baseMs: DEFAULT_ANCHOR_MS, offsetMs: 0 });
  await db.put('meta', { key: 'flags', demoOffline: false, failNextUpload: false });
  await db.put('meta', { key: 'seedVersion', version: SEED_VERSION });
  try {
    localStorage.removeItem('karmasetu_demo_offline');
  } catch {
    // ignore
  }
}

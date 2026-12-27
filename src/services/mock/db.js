import { openDB } from 'idb';
import { computeChainHash } from './sha256';
import { wrapPhotoEncryption } from './photoCrypto';

export const DB_NAME = 'karmasetu-mock-db';
export const DB_VERSION = 2;
export const SEED_VERSION = 'karmasetu-seed-v2';

export const STORE_NAMES = [
  'users',
  'sessions',
  'schemes',
  'workflows',
  'tasks',
  'evidence',
  'photos',
  'issues',
  'correctiveActions',
  'escalations',
  'workerRequests',
  'notifications',
  'audit',
  'queue',
  'drafts',
  'meta',
];

/** Local noon on 22 Dec 2026 (system date in task brief) -> greeting "Good afternoon", clean dates. */
export const DEFAULT_ANCHOR_MS = new Date(2026, 11, 22, 12, 0, 0, 0).getTime();

let dbPromise = null;
let readyPromise = null;

const clock = {
  baseMs: DEFAULT_ANCHOR_MS,
  realStartMs: Date.now(),
  offsetMs: 0,
};

const flags = {
  demoOffline: typeof localStorage !== 'undefined' && localStorage.getItem('karmasetu_demo_offline') === '1',
  failNextUpload: false,
};

let changeTimer = null;
let suppressChangeDepth = 0;

export function emitDataChange(reason = 'update') {
  if (typeof window === 'undefined') return;
  if (changeTimer) return;
  changeTimer = window.setTimeout(() => {
    changeTimer = null;
    window.dispatchEvent(new CustomEvent('karmasetu:data-change', { detail: { reason } }));
  }, 25);
}

export function emitNetworkChange(reason = 'network') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('karmasetu:network-change', { detail: { reason } }));
  emitDataChange(reason);
}

export function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const ensureStore = (name, options, indexes = []) => {
          if (!db.objectStoreNames.contains(name)) {
            const store = db.createObjectStore(name, options);
            for (const [indexName, keyPath, indexOpts] of indexes) {
              store.createIndex(indexName, keyPath, indexOpts);
            }
          }
        };
        ensureStore('users', { keyPath: 'id' }, [
          ['usernameLower', 'usernameLower', { unique: true }],
        ]);
        ensureStore('sessions', { keyPath: 'token' }, [['userId', 'userId']]);
        ensureStore('schemes', { keyPath: 'id' }, [['code', 'code', { unique: true }]]);
        ensureStore('workflows', { keyPath: 'id' }, [['schemeId', 'schemeId']]);
        ensureStore('tasks', { keyPath: 'id' }, [
          ['code', 'code', { unique: true }],
          ['stage', 'stage'],
          ['workerId', 'workerId'],
          ['supervisorId', 'supervisorId'],
          ['schemeId', 'schemeId'],
          ['village', 'village'],
        ]);
        ensureStore('evidence', { keyPath: 'id' }, [
          ['taskId', 'taskId'],
          ['batchId', 'batchId'],
        ]);
        ensureStore('photos', { keyPath: 'id' });
        ensureStore('issues', { keyPath: 'id' }, [
          ['reference', 'reference', { unique: true }],
          ['taskId', 'taskId'],
        ]);
        ensureStore('correctiveActions', { keyPath: 'id' }, [
          ['issueId', 'issueId'],
          ['taskId', 'taskId'],
        ]);
        ensureStore('escalations', { keyPath: 'id' }, [
          ['taskId', 'taskId'],
          ['issueId', 'issueId'],
        ]);
        ensureStore('workerRequests', { keyPath: 'id' }, [['officerId', 'officerId'], ['requestedById', 'requestedById']]);
        ensureStore('notifications', { keyPath: 'id' }, [
          ['userId', 'userId'],
          ['dedupeKey', 'dedupeKey'],
        ]);
        ensureStore('audit', { keyPath: 'id' }, [['sequence', 'sequence', { unique: true }]]);
        ensureStore('queue', { keyPath: 'id' }, [
          ['ownerUserId', 'ownerUserId'],
          ['idempotencyKey', 'idempotencyKey', { unique: true }],
        ]);
        ensureStore('drafts', { keyPath: 'id' });
        ensureStore('meta', { keyPath: 'key' });
      },
      blocking() {
        // Never block other tabs indefinitely; version is fixed at 1.
      },
    }).then((db) => wrapPhotoEncryption(db));
  }
  return dbPromise;
}

export function uid(prefix = 'id') {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

export function mockDelay(minMs = 200, maxMs = 400) {
  const ms = minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// FIFO promise mutex (single-process serialization concept reused from auditChain.js).
let mutexTail = Promise.resolve();
export function withMutex(fn) {
  const run = mutexTail.then(fn, fn);
  mutexTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function nowMs() {
  return clock.baseMs + clock.offsetMs + (Date.now() - clock.realStartMs);
}

export function nowIso() {
  return new Date(nowMs()).toISOString();
}

export function getClockState() {
  return {
    nowIso: nowIso(),
    baseMs: clock.baseMs,
    offsetMs: clock.offsetMs,
  };
}

export async function setClockOffset(offsetMs) {
  const db = await getDb();
  clock.offsetMs = Number(offsetMs || 0);
  await db.put('meta', {
    key: 'clock',
    baseMs: clock.baseMs,
    offsetMs: clock.offsetMs,
  });
}

export async function advanceClockBy(hours) {
  return withMutex(async () => {
    await setClockOffset(clock.offsetMs + Number(hours || 24) * 3600000);
    return nowIso();
  });
}

export function getDemoFlags() {
  return { ...flags };
}

export function isOfflineSync() {
  const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return flags.demoOffline || browserOffline;
}

export async function persistFlags() {
  const db = await getDb();
  await db.put('meta', {
    key: 'flags',
    demoOffline: flags.demoOffline,
    failNextUpload: flags.failNextUpload,
  });
  try {
    localStorage.setItem('karmasetu_demo_offline', flags.demoOffline ? '1' : '0');
  } catch {
    // localStorage optional
  }
}

export async function setDemoOfflineState(offline) {
  flags.demoOffline = Boolean(offline);
  await persistFlags();
  emitNetworkChange(flags.demoOffline ? 'demo-offline' : 'demo-online');
  return { ...flags, effectiveOffline: isOfflineSync() };
}

export async function setFailNextUploadFlag(value) {
  flags.failNextUpload = Boolean(value);
  await persistFlags();
  emitDataChange('fail-next-upload');
  return { ...flags };
}

export async function consumeFailNextUpload() {
  if (!flags.failNextUpload) return false;
  flags.failNextUpload = false;
  await persistFlags();
  return true;
}

export function setClockFromSeed(baseMs) {
  clock.baseMs = baseMs;
  clock.realStartMs = Date.now();
  clock.offsetMs = 0;
}

export async function getMeta(key) {
  const db = await getDb();
  return db.get('meta', key);
}

export async function putMeta(key, value) {
  const db = await getDb();
  return db.put('meta', { key, ...value });
}

/** Append a hash-linked audit record inside caller's operation. */
export async function appendAuditInternal(entry) {
  const db = await getDb();
  const all = await db.getAll('audit');
  let maxSeq = 0;
  let lastHash = '';
  let lastEntry = null;
  for (const item of all) {
    if (item.sequence > maxSeq) {
      maxSeq = item.sequence;
      lastEntry = item;
    }
  }
  if (lastEntry) lastHash = lastEntry.hash || '';

  const timestamp = entry.timestamp ? new Date(entry.timestamp).toISOString() : nowIso();
  const record = {
    id: entry.id || uid('aud'),
    sequence: maxSeq + 1,
    prevHash: lastHash,
    action: entry.action || 'event.record',
    label: entry.label || entry.action || 'Event recorded',
    entityType: entry.entityType || 'System',
    entityId: String(entry.entityId || ''),
    actorId: entry.actorId ?? null,
    actorName: entry.actorName || 'System',
    timestamp,
    payload: entry.payload || {},
  };
  record.hash = computeChainHash(record);
  await db.put('audit', record);
  return record;
}

export async function verifyAuditChainInternal() {
  const db = await getDb();
  const entries = (await db.getAll('audit')).sort((a, b) => a.sequence - b.sequence);
  let previous = '';
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const expectedSeq = i + 1;
    if (entry.sequence !== expectedSeq) {
      return { valid: false, checked: i, firstInvalidSequence: expectedSeq, reason: 'sequence-gap', headHash: previous };
    }
    if ((entry.prevHash || '') !== previous) {
      return { valid: false, checked: i, firstInvalidSequence: entry.sequence, reason: 'previous-hash-mismatch', headHash: previous };
    }
    const expectedHash = computeChainHash(entry);
    if (expectedHash !== entry.hash) {
      return { valid: false, checked: i, firstInvalidSequence: entry.sequence, reason: 'hash-mismatch', headHash: previous };
    }
    previous = entry.hash;
  }
  return {
    valid: true,
    checked: entries.length,
    firstSequence: entries[0]?.sequence || null,
    lastSequence: entries[entries.length - 1]?.sequence || null,
    headHash: previous,
  };
}

export async function clearAllStores() {
  const db = await getDb();
  await Promise.all(STORE_NAMES.map((storeName) => db.clear(storeName)));
}

// Registered at module load so IndexedDB opens immediately once browser environment exists.
export function configureReadyInitializer(initializer) {
  if (!readyPromise) {
    readyPromise = (async () => {
      const db = await getDb();
      const metaSeed = await db.get('meta', 'seedVersion');
      const metaClock = await db.get('meta', 'clock');
      const metaFlags = await db.get('meta', 'flags');
      if (metaClock) {
        clock.baseMs = Number(metaClock.baseMs || DEFAULT_ANCHOR_MS);
        clock.offsetMs = Number(metaClock.offsetMs || 0);
        clock.realStartMs = Date.now();
      }
      if (metaFlags) {
        flags.demoOffline = Boolean(metaFlags.demoOffline);
        flags.failNextUpload = Boolean(metaFlags.failNextUpload);
      }
      // Check offline demo flag mirrored in localStorage (kept fresh across reloads).
      try {
        const lsOffline = localStorage.getItem('karmasetu_demo_offline');
        if (lsOffline === '0') flags.demoOffline = false;
      } catch {
        // ignore
      }
      if (!metaSeed || metaSeed.version !== SEED_VERSION) {
        await initializer();
        const freshClock = await db.get('meta', 'clock');
        if (freshClock) {
          clock.baseMs = freshClock.baseMs;
          clock.offsetMs = freshClock.offsetMs || 0;
          clock.realStartMs = Date.now();
        }
        flags.demoOffline = false;
        flags.failNextUpload = false;
        await db.put('meta', { key: 'flags', demoOffline: false, failNextUpload: false });
        await db.put('meta', { key: 'seedVersion', version: SEED_VERSION });
      }
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

export function ensureReady() {
  if (!readyPromise) {
    throw new Error('Mock database initializer has not been configured');
  }
  return readyPromise;
}

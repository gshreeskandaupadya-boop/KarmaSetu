const DB_NAME = 'karmasetu-offline';
const DB_VERSION = 2;
const TASKS = 'tasks';
const QUEUE = 'evidenceQueue';

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('Offline storage is unavailable in this browser'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TASKS)) db.createObjectStore(TASKS, { keyPath: '_id' });
      if (!db.objectStoreNames.contains(QUEUE)) {
        const store = db.createObjectStore(QUEUE, { keyPath: 'id' });
        store.createIndex('taskId', 'taskId', { unique: false });
      } else {
        // v1 had a unique taskId index, which allowed only one queued capture per task.
        const store = request.transaction.objectStore(QUEUE);
        if (store.indexNames.contains('taskId')) store.deleteIndex('taskId');
        store.createIndex('taskId', 'taskId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open offline storage'));
  });
}

async function transact(storeName, mode, operation) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try { result = operation(store); }
    catch (error) { db.close(); reject(error); return; }
    tx.oncomplete = () => { db.close(); resolve(result?.result); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Offline storage operation failed')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Offline storage transaction aborted')); };
  });
}

export async function cacheTaskBundles(bundles) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(TASKS, 'readwrite');
    const store = tx.objectStore(TASKS);
    bundles.forEach((bundle) => store.put({ ...bundle, cachedAt: new Date().toISOString() }));
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
  db.close();
}

export async function getCachedTasks() {
  const db = await openDb();
  const rows = await new Promise((resolve, reject) => {
    const request = db.transaction(TASKS, 'readonly').objectStore(TASKS).getAll();
    request.onsuccess = () => resolve(request.result || []); request.onerror = () => reject(request.error);
  });
  db.close();
  return rows;
}

export async function getCachedTaskBundle(taskId) {
  const db = await openDb();
  const row = await new Promise((resolve, reject) => {
    const request = db.transaction(TASKS, 'readonly').objectStore(TASKS).get(taskId);
    request.onsuccess = () => resolve(request.result || null); request.onerror = () => reject(request.error);
  });
  db.close();
  return row;
}

export async function queueEvidence(entry) {
  const randomId = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const id = `local-${randomId}`;
  const row = { ...entry, id, status: 'queued', attempts: 0, queuedAt: new Date().toISOString(), lastError: '' };
  await transact(QUEUE, 'readwrite', (store) => store.add(row));
  return row;
}

export async function getQueuedEvidence() {
  const db = await openDb();
  const rows = await new Promise((resolve, reject) => {
    const request = db.transaction(QUEUE, 'readonly').objectStore(QUEUE).getAll();
    request.onsuccess = () => resolve(request.result || []); request.onerror = () => reject(request.error);
  });
  db.close();
  return rows.sort((a, b) => String(a.queuedAt).localeCompare(String(b.queuedAt)));
}

export async function updateQueueEntry(row) {
  await transact(QUEUE, 'readwrite', (store) => store.put(row));
}

export async function removeQueueEntry(id) {
  await transact(QUEUE, 'readwrite', (store) => store.delete(id));
}

export async function clearOfflineData() {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction([TASKS, QUEUE], 'readwrite');
      tx.objectStore(TASKS).clear(); tx.objectStore(QUEUE).clear();
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch { /* Browser may not support IndexedDB; session still clears. */ }
}

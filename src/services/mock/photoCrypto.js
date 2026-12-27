// At-rest encryption for mock/offline-mode photo blobs: the `photos`
// store and the dataUrl cached on `evidence` rows, via AES-GCM (WebCrypto).
//
// Honest threat model: the per-browser-profile key is generated on device
// and stored in localStorage as a JWK, separate from IndexedDB. This
// protects photo contents against bulk exfiltration of the IndexedDB
// database alone (database exports, backups, stray copies) — it does NOT
// protect against an attacker who already controls the device/profile,
// and it is not a substitute for OS disk encryption or for server-side
// encrypted volume storage in http mode. Values are stored as
// `enc:v1:<base64 iv>:<base64 ciphertext>` in the existing dataUrl field;
// plaintext values (older rows, browsers without WebCrypto) pass through
// unchanged in both directions, so this is backwards compatible.

import { translateRecordForSave, USER_TEXT_FIELDS } from '../shared/i18nCore.js';

const KEY_STORAGE = 'karmasetu_mock_photo_key_v1';
const ENC_PREFIX = 'enc:v1:';
const ENCRYPTED_STORES = new Set(['photos', 'evidence']);
const TRANSLATED_STORES = new Set(['tasks', 'issues', 'evidence', 'correctiveActions', 'escalations', 'notifications', 'schemes', 'workflows']);

let keyPromise = null;

function hasSubtle() {
  return typeof globalThis.crypto !== 'undefined' && !!globalThis.crypto.subtle;
}

async function loadKey() {
  if (!keyPromise) {
    keyPromise = (async () => {
      try {
        const stored = localStorage.getItem(KEY_STORAGE);
        if (stored) {
          return await crypto.subtle.importKey('jwk', JSON.parse(stored), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
        }
      } catch {
        // fall through and generate a fresh key
      }
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      try {
        const jwk = await crypto.subtle.exportKey('jwk', key);
        localStorage.setItem(KEY_STORAGE, JSON.stringify(jwk));
      } catch {
        // key stays memory-only for this session if storage is unavailable
      }
      return key;
    })();
  }
  return keyPromise;
}

function bytesToB64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function b64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function encryptPhotoValue(value) {
  if (!hasSubtle() || typeof value !== 'string' || !value || value.startsWith(ENC_PREFIX)) return value;
  try {
    const key = await loadKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(value)
    );
    return `${ENC_PREFIX}${bytesToB64(iv)}:${bytesToB64(new Uint8Array(ciphertext))}`;
  } catch {
    return value;
  }
}

export async function decryptPhotoValue(value) {
  if (!hasSubtle() || typeof value !== 'string' || !value.startsWith(ENC_PREFIX)) return value;
  try {
    const parts = value.split(':');
    if (parts.length !== 4) return value;
    const key = await loadKey();
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(parts[2]) },
      key,
      b64ToBytes(parts[3])
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    return value;
  }
}

async function mapRecord(storeName, record, fn) {
  if (!ENCRYPTED_STORES.has(storeName) || !record || typeof record !== 'object') return record;
  if (typeof record.dataUrl !== 'string' || !record.dataUrl) return record;
  const mapped = await fn(record.dataUrl);
  return mapped === record.dataUrl ? record : { ...record, dataUrl: mapped };
}

// Wrap the idb handle so every put/get/getAll on the photo-bearing stores
// encrypts/decrypts transparently. Calls inside an explicit transaction
// skip encryption on write (awaiting WebCrypto could let the transaction
// auto-commit); reads always decrypt the resolved value.
export function wrapPhotoEncryption(db) {
  const origPut = db.put.bind(db);
  const origGet = db.get.bind(db);
  const origGetAll = db.getAll.bind(db);

  db.put = async (storeName, value, key, tx) => {
    let next = tx ? value : await mapRecord(storeName, value, encryptPhotoValue);
    if (!tx && TRANSLATED_STORES.has(storeName) && next && typeof next === 'object' && !Array.isArray(next)) {
      // Keep the original and all three language versions. Existing bundles
      // are reused when the source has not changed; mock mode uses its small
      // deterministic dictionary and never needs a provider key.
      const fields = USER_TEXT_FIELDS.some((field) =>
        typeof next[field] === 'string' && next[field].trim() &&
        (!next[`${field}Original`] || next[field] !== next[`${field}Original`])
      ) || Object.values(next).some((value) => value && typeof value === 'object');
      if (fields) next = await translateRecordForSave(next, { mock: true });
    }
    return origPut(storeName, next, key, tx);
  };
  db.get = async (storeName, query, tx) => {
    const value = await origGet(storeName, query, tx);
    return mapRecord(storeName, value, decryptPhotoValue);
  };
  db.getAll = async (storeName, query, tx) => {
    const rows = await origGetAll(storeName, query, tx);
    if (!Array.isArray(rows)) return rows;
    return Promise.all(rows.map((row) => mapRecord(storeName, row, decryptPhotoValue)));
  };
  return db;
}

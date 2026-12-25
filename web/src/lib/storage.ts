import { KeyRing, unwrapKeyRing, wrapKeyRing } from './crypto';
import {
  isNative,
  nativeKeyringDelete,
  nativeKeyringGet,
  nativeKeyringSet,
  nativeSecretDelete,
  nativeSecretGet,
  nativeSecretSet,
} from './native';

const DB_NAME = 'hearth-local';
const STORE_NAME = 'keyring';
const DB_VERSION = 1;
const RECORD_KEY = 'current';
const SESSION_WRAP_KEY = 'hearth.unlock';

let nativeWrapKey: string | null = null;
let nativeEnvelope: string | null = null;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local storage'));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve((request.result as T) ?? null);
    request.onerror = () => reject(request.error || new Error('Could not read local storage'));
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not write local storage'));
    };
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not clear local storage'));
    };
  });
}

export async function persistUnlockedKeyRing(keyRing: KeyRing, wrapKey: string): Promise<void> {
  try {
    const envelope = wrapKeyRing(keyRing, wrapKey);
    if (isNative) {
      nativeWrapKey = wrapKey;
      nativeEnvelope = envelope;
      await Promise.all([nativeKeyringSet(envelope), nativeSecretSet(wrapKey)]);
      return;
    }
    await idbSet(RECORD_KEY, { envelope, savedAt: Date.now() });
    sessionStorage.setItem(SESSION_WRAP_KEY, wrapKey);
  } catch (error) {
    console.warn('Could not persist local key cache:', error instanceof Error ? error.message : error);
  }
}

export async function loadUnlockedKeyRing(): Promise<KeyRing | null> {
  try {
    if (isNative) {
      if (!nativeWrapKey) nativeWrapKey = await nativeSecretGet();
      if (!nativeWrapKey) return null;
      if (!nativeEnvelope) nativeEnvelope = await nativeKeyringGet();
      if (!nativeEnvelope) return null;
      return unwrapKeyRing(nativeEnvelope, nativeWrapKey);
    }
    const wrapKey = sessionStorage.getItem(SESSION_WRAP_KEY);
    if (!wrapKey) return null;
    const record = await idbGet<{ envelope?: string }>(RECORD_KEY);
    if (!record?.envelope) return null;
    return unwrapKeyRing(record.envelope, wrapKey);
  } catch {
    return null;
  }
}

export async function clearPersistedKeyRing(): Promise<void> {
  try {
    if (isNative) {
      nativeWrapKey = null;
      nativeEnvelope = null;
      await Promise.all([nativeKeyringDelete(), nativeSecretDelete()]);
      return;
    }
    sessionStorage.removeItem(SESSION_WRAP_KEY);
  } catch {
    void 0;
  }
  if (!isNative) {
    try {
      await idbDelete(RECORD_KEY);
    } catch {
      void 0;
    }
  }
}

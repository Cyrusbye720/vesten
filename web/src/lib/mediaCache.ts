const DB_NAME = 'vesten-media-cache';
const STORE_NAME = 'blobs';
const DB_VERSION = 1;
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 180;

type CachedBlobEntry = {
  id: string;
  mime: string;
  bytes: ArrayBuffer;
  savedAt: number;
};

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open media cache'));
  });
}

export async function readCachedMedia(id: string): Promise<Blob | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const entry = req.result as CachedBlobEntry | undefined;
        if (!entry) {
          resolve(null);
          return;
        }
        if (Date.now() - entry.savedAt > TTL_MS) {
          store.delete(id);
          resolve(null);
          return;
        }
        resolve(new Blob([entry.bytes], { type: entry.mime || 'application/octet-stream' }));
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function writeCachedMedia(id: string, blob: Blob, mime: string): Promise<void> {
  if (blob.size > 12 * 1024 * 1024) return;
  try {
    const bytes = await blob.arrayBuffer();
    const db = await openMediaDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({ id, mime: mime || blob.type || 'application/octet-stream', bytes, savedAt: Date.now() } satisfies CachedBlobEntry);
      const countReq = store.getAllKeys();
      countReq.onsuccess = () => {
        const keys = countReq.result;
        if (keys.length > MAX_ENTRIES) {
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const entries = (allReq.result as CachedBlobEntry[]).sort((a, b) => a.savedAt - b.savedAt);
            const drop = entries.slice(0, entries.length - MAX_ENTRIES);
            for (const item of drop) store.delete(item.id);
          };
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    void 0;
  }
}

export async function clearMediaCache(): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    void 0;
  }
}

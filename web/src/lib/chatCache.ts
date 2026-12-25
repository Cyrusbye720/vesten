import type { RawConversation, RawMessage } from '../types';

export type CachedMessagesPage = {
  messages: RawMessage[];
  nextPageToken: string | null;
};

const DB_NAME = 'vesten-chat-cache';
const STORE_NAME = 'entries';
const DB_VERSION = 1;
const MAX_MESSAGES_PER_THREAD = 80;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open chat cache'));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

async function idbPut(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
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

function convKey(userId: string): string {
  return `u:${userId}:conversations`;
}

function msgKey(userId: string, conversationId: string): string {
  return `u:${userId}:messages:${conversationId}`;
}

export async function loadCachedConversations(userId: string): Promise<RawConversation[] | null> {
  if (!userId) return null;
  const cached = await idbGet<RawConversation[]>(convKey(userId));
  return Array.isArray(cached) ? cached : null;
}

export async function saveCachedConversations(userId: string, conversations: RawConversation[]): Promise<void> {
  if (!userId) return;
  await idbPut(convKey(userId), conversations);
}

export async function loadCachedMessages(
  userId: string,
  conversationId: string,
): Promise<CachedMessagesPage | null> {
  if (!userId || !conversationId) return null;
  const cached = await idbGet<CachedMessagesPage>(msgKey(userId, conversationId));
  if (!cached || !Array.isArray(cached.messages)) return null;
  return cached;
}

export async function saveCachedMessages(
  userId: string,
  conversationId: string,
  page: CachedMessagesPage,
): Promise<void> {
  if (!userId || !conversationId) return;
  const trimmed = page.messages
    .filter((item) => !item.pending)
    .slice(-MAX_MESSAGES_PER_THREAD);
  await idbPut(msgKey(userId, conversationId), {
    messages: trimmed,
    nextPageToken: page.nextPageToken,
  });
}

export async function clearChatCache(userId?: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (!userId) {
        store.clear();
      } else {
        const prefix = `u:${userId}:`;
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
            cursor.delete();
          }
          cursor.continue();
        };
      }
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

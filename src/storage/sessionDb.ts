import type { RecordedSession } from '../types/violin';

const DB_NAME = 'violin_motion_db';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';

let memoryFallback: RecordedSession[] = [];

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function saveSession(session: RecordedSession): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryFallback = [session, ...memoryFallback.filter((s) => s.id !== session.id)];
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(session);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listSessions(): Promise<RecordedSession[]> {
  const db = await openDb();
  if (!db) {
    return [...memoryFallback].sort((a, b) => b.createdAt - a.createdAt);
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const rows = (req.result as RecordedSession[]) ?? [];
      rows.sort((a, b) => b.createdAt - a.createdAt);
      resolve(rows);
    };
    req.onerror = () => resolve([]);
  });
}

export async function getSession(id: string): Promise<RecordedSession | null> {
  const db = await openDb();
  if (!db) {
    return memoryFallback.find((s) => s.id === id) ?? null;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as RecordedSession) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function deleteSession(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryFallback = memoryFallback.filter((s) => s.id !== id);
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

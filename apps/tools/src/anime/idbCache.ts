// A store of large kept answers in IndexedDB (no size cap of a few MB as localStorage has): one object store, each
// answer under its own key as { at, data }. Every call resolves — to null when the store cannot be opened or read
// (private mode, no IndexedDB): the caller then keeps the answer in memory only.
const DB_NAME = 'kt-blob-cache';
const DB_VERSION = 1;
const STORE = 'entries';

export type IdbCacheEntry = { at: number; data: unknown };

let dbPromise: Promise<IDBDatabase | null> | null = null;
// (An opening refused — another window held it, the device was short of room — is not the last word: tried again by the
// next call after a few seconds.)
const AGAIN_MS = 5000; let refusedAt = -1e12;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  if (Date.now() - refusedAt < AGAIN_MS) return Promise.resolve(null);
  const mine: Promise<IDBDatabase | null> = dbPromise = new Promise((resolve) => {
    let request: IDBOpenDBRequest; const no = () => { refusedAt = Date.now(); if (dbPromise === mine) dbPromise = null; resolve(null); };
    try { request = indexedDB.open(DB_NAME, DB_VERSION); } catch { queueMicrotask(no); return; }
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
    request.onsuccess = () => { const db = request.result; const gone = () => { dbPromise = null; }; db.onclose = gone; db.onversionchange = () => { gone(); db.close(); }; dbPromise = Promise.resolve(db); resolve(db); };
    request.onerror = no;
    request.onblocked = no;
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T | null> {
  return openDb().then((db) => new Promise<T | null>((resolve) => {
    if (!db) { resolve(null); return; }
    let request: IDBRequest;
    // (A store out of room ends the whole transaction, not only the request.)
    try { const tx = db.transaction(STORE, mode); tx.onabort = () => resolve(null); request = work(tx.objectStore(STORE)); } catch { resolve(null); return; }
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => resolve(null);
  }));
}

/** Every entry, by key (null: the store could not be read). */
export function idbCacheAll(): Promise<Map<string, IdbCacheEntry> | null> {
  return openDb().then((db) => new Promise((resolve) => {
    if (!db) { resolve(null); return; }
    try {
      const out = new Map<string, IdbCacheEntry>(); const tx = db.transaction(STORE, 'readonly'); tx.onabort = () => resolve(null); const req = tx.objectStore(STORE).openCursor();
      req.onsuccess = () => { const cursor = req.result; if (!cursor) { resolve(out); return; } out.set(String(cursor.key), cursor.value as IdbCacheEntry); cursor.continue(); };
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  }));
}

export function idbCacheSet(key: string, entry: IdbCacheEntry): Promise<void> {
  return run('readwrite', (store) => store.put(entry, key)).then(() => undefined);
}

export function idbCacheDelete(key: string): Promise<void> {
  return run('readwrite', (store) => store.delete(key)).then(() => undefined);
}

export function idbCacheClear(): Promise<void> {
  return run('readwrite', (store) => store.clear()).then(() => undefined);
}

export function evictLocalPrefix(prefix: string, keep?: (key: string) => boolean): number {
  let dropped = 0;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) { const key = localStorage.key(i); if (key && key.startsWith(prefix) && !keep?.(key)) doomed.push(key); }
    for (const key of doomed) { localStorage.removeItem(key); dropped += 1; }
  } catch { /* none */ }
  return dropped;
}

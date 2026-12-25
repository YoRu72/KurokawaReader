// A small IndexedDB: the app's metadata (add-on manifests, history) and files kept by add-ons.
import { OWN, STAMPS, touched } from './storage/keys';

const NAME = 'kurokawa-tools';
let dbp: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta'); if (!d.objectStoreNames.contains('files')) d.createObjectStore('files'); if (!d.objectStoreNames.contains('history')) d.createObjectStore('history', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | IDBRequest): Promise<T> {
  return openDb().then((d) => new Promise<T>((res, rej) => { const t = d.transaction(store, mode); const q = fn(t.objectStore(store)); q.onsuccess = () => res(q.result as T); q.onerror = () => rej(q.error); }));
}
// (Entries fetched or made again when missing — thumbnails, scans, translations, list data — are kept with the time they were written, so storage/metaTrim.ts can let the oldest go past its cap; read back as they were given. What the manga section keeps to be
// quicker is counted in bytes instead: storage/bounds.ts.)
export const STAMPED = new RegExp(`^(?:${STAMPS.join('|')})(?!index$)`);
// (Not appicon:: an icon the user chose for an app — views/filesApps.ts — is theirs, never a cache.)
const unwrap = (x: unknown): unknown => (x && typeof x === 'object' && (x as { __ktAt?: number }).__ktAt !== undefined ? (x as { v?: unknown }).v : x);
const COUNTED = /^mg[aci:]|^mcv:/; const bounds = (): Promise<typeof import('./storage/bounds')> => import('./storage/bounds');
let stampedWrites = 0;
export const openMeta = openDb;
export const db = {
  getMeta<T>(key: string): Promise<T | undefined> { if (COUNTED.test(key)) void bounds().then((m) => m.used(key)).catch(() => undefined); return tx<T | undefined>('meta', 'readonly', (s) => s.get(key)).then((x) => unwrap(x) as T | undefined); },
  setMeta<T>(key: string, value: T): Promise<void> {
    const st = STAMPED.test(key);
    return tx('meta', 'readwrite', (s) => s.put(st ? { __ktAt: Date.now(), v: value } : value, key)).then(() => { if (st && stampedWrites++ % 100 === 0) void import('./storage/metaTrim').then((m) => m.trimMeta()).catch(() => undefined); if (COUNTED.test(key)) void bounds().then((m) => m.wrote(key, value)).catch(() => undefined); if (OWN.test(key)) touched.add(key); });
  },
  /** Many in one go (none of them counted by storage/bounds.ts). */
  deleteMetas(keys: readonly string[]): Promise<void> { return openMeta().then((d) => new Promise<void>((res, rej) => { const t = d.transaction('meta', 'readwrite'), s = t.objectStore('meta'); for (const k of keys) s.delete(k); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); })); },
  deleteMeta(key: string): Promise<void> { return tx('meta', 'readwrite', (s) => s.delete(key)).then(() => { if (COUNTED.test(key)) void bounds().then((m) => m.gone(key)).catch(() => undefined); }); },
  /** The names of all entries that begin so. */
  metaKeys(pre: string): Promise<string[]> { return tx<IDBValidKey[]>('meta', 'readonly', (s) => s.getAllKeys(IDBKeyRange.bound(pre, `${pre}\uffff`))).then((l) => l.map(String)); },
  getFile(key: string): Promise<Blob | undefined> { return tx<Blob | undefined>('files', 'readonly', (s) => s.get(key)); },
  putFile(key: string, blob: Blob): Promise<void> { return tx('files', 'readwrite', (s) => s.put(blob, key)).then(() => undefined); },
  deleteFile(key: string): Promise<void> { return tx('files', 'readwrite', (s) => s.delete(key)).then(() => undefined); },
};
export const uid = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

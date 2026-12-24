// What was read of each episode's subtitles, and the small pictures of the scenes found, kept in IndexedDB: an episode is
// read once (its path and size say it is the same file). Those of files gone are let go when the list is read whole.
import { type SceneTrack } from './text';
const DB = 'kt-scenes'; const MAX_PICS = 600;
export interface KeptEp { id: string; size: number; at: number; tracks: SceneTrack[]; /** Subtitle files that stood beside it then. */ side?: number }
interface Pic { id: string; at: number; blob: Blob }
let dbp: Promise<IDBDatabase> | null = null;
const db = (): Promise<IDBDatabase> => (dbp ??= new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => { r.result.createObjectStore('ep', { keyPath: 'id' }); r.result.createObjectStore('pic', { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); }; }));
async function tx<T>(store: 'ep' | 'pic', mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db(); return new Promise((res, rej) => { const x = d.transaction(store, mode); const q = f(x.objectStore(store)); x.oncomplete = () => res(q ? q.result : undefined); x.onerror = () => rej(x.error); x.onabort = () => rej(x.error); });
}
export const allEps = async (): Promise<KeptEp[]> => (await tx<KeptEp[]>('ep', 'readonly', (s) => s.getAll() as IDBRequest<KeptEp[]>).catch(() => [])) ?? [];
export const putEp = (e: KeptEp): Promise<unknown> => tx('ep', 'readwrite', (s) => { s.put(e); }).catch(() => undefined);
export const dropEps = (ids: string[]): Promise<unknown> => (ids.length ? tx('ep', 'readwrite', (s) => { for (const id of ids) s.delete(id); }).catch(() => undefined) : Promise.resolve());
export const getPic = async (id: string): Promise<Blob | undefined> => (await tx<Pic>('pic', 'readonly', (s) => s.get(id) as IDBRequest<Pic>).catch(() => undefined))?.blob;
export async function putPic(id: string, blob: Blob): Promise<void> {
  try {
    await tx('pic', 'readwrite', (s) => { s.put({ id, at: Date.now(), blob }); });
    const n = (await tx<number>('pic', 'readonly', (s) => s.count())) ?? 0; if (n <= MAX_PICS + 60) return;
    const all = ((await tx<Pic[]>('pic', 'readonly', (s) => s.getAll() as IDBRequest<Pic[]>)) ?? []).sort((a, b) => a.at - b.at);
    await tx('pic', 'readwrite', (s) => { for (const p of all.slice(0, all.length - MAX_PICS)) s.delete(p.id); });
  } catch { /* not kept */ }
}
/** All of it let go (Settings' caches, tests). */
export async function clearScenes(): Promise<void> { await tx('ep', 'readwrite', (s) => { s.clear(); }); await tx('pic', 'readwrite', (s) => { s.clear(); }); }

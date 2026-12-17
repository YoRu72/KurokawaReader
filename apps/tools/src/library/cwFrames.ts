// The frame where a video was left (saved by the player as it closes, a small JPEG in IndexedDB), shown as the picture of
// its «Continue watching» card in place of the series' cover. Kept the days chosen in Settings (30 by default; «Off»
// saves none and lets go of those kept), 80 frames at most, the oldest let go first.
import { keyFor, activeProfile } from './profiles';

const DB = 'kt-cw-frames'; const STORE = 'f'; const DAYS_KEY = 'kt.cw.frameDays';
export const FRAME_DAYS = [0, 7, 30, 90] as const;
const MAX = 80; const WIDTH = 320; const QUALITY = 0.65;
interface Frame { id: string; at: number; url: string }

export function frameDays(): number { try { const n = Number(localStorage.getItem(DAYS_KEY)); return localStorage.getItem(DAYS_KEY) !== null && FRAME_DAYS.includes(n as 30) ? n : 30; } catch { return 30; } }
export function setFrameDays(n: number): void { try { localStorage.setItem(DAYS_KEY, String(n)); } catch { /* full */ } if (n === 0) void clearFrames(); else void prune(); }
/** A video's frame key: the profile's own (another profile's memory is its own). */
const idOf = (key: string): string => keyFor(`kt.f.${key}`, activeProfile().id);

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); }; });
  return dbp;
}
const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
  const d = await db(); return new Promise((res, rej) => { const x = d.transaction(STORE, mode); const s = x.objectStore(STORE); const q = f(s); x.oncomplete = () => res(q ? q.result : undefined); x.onerror = () => rej(x.error); x.onabort = () => rej(x.error); });
};
const all = async (): Promise<Frame[]> => ((await tx<Frame[]>('readonly', (s) => s.getAll() as IDBRequest<Frame[]>)) ?? []);

/** Expired frames let go, then the oldest past 80. */
export async function prune(now = Date.now()): Promise<void> {
  const days = frameDays(); const list = (await all()).sort((a, b) => b.at - a.at);
  const drop = list.filter((f, i) => days === 0 || now - f.at > days * 864e5 || i >= MAX);
  if (drop.length) await tx('readwrite', (s) => { for (const f of drop) s.delete(f.id); });
}
export async function clearFrames(): Promise<number> { const n = (await all()).length; await tx('readwrite', (s) => { s.clear(); }); return n; }
export async function frameCount(): Promise<number> { return (await all()).length; }
export async function saveFrame(key: string, url: string, now = Date.now()): Promise<void> {
  if (!frameDays() || !url) return; await tx('readwrite', (s) => { s.put({ id: idOf(key), at: now, url }); }); await prune(now);
}
/** The frames of these videos (by their memory keys), those still within the days kept. */
export async function framesFor(keys: string[], now = Date.now()): Promise<Map<string, string>> {
  const out = new Map<string, string>(); const days = frameDays(); if (!days || !keys.length) return out;
  try {
    const want = new Map(keys.map((k) => [idOf(k), k])); for (const f of await all()) { const k = want.get(f.id); if (k && now - f.at <= days * 864e5) out.set(k, f.url); }
  } catch { /* no IndexedDB here: the covers stay */ }
  return out;
}

/** A video element's frame now, made small (320 wide JPEG); null when it cannot be read (no frame yet, another site's). */
export function grabVideo(v: HTMLVideoElement): string | null {
  if (!v.videoWidth || !v.videoHeight) return null;
  try { const c = document.createElement('canvas'); c.width = WIDTH; c.height = Math.round(v.videoHeight * (WIDTH / v.videoWidth)); c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', QUALITY); } catch { return null; }
}
/** A picture (the mpv frame's data or file URL) made small the same way. */
export function shrink(url: string): Promise<string | null> {
  return new Promise((res) => { const im = new Image(); im.onload = () => { try { if (!im.naturalWidth) { res(null); return; } const w = Math.min(WIDTH, im.naturalWidth); const c = document.createElement('canvas'); c.width = w; c.height = Math.round(im.naturalHeight * (w / im.naturalWidth)); c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', QUALITY)); } catch { res(null); } }; im.onerror = () => res(null); im.src = url; });
}

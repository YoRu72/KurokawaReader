// Posters kept small and on the disk: a card's picture is fetched once through the app's own request path, scaled down
// to the width a card needs (600 px — a poster card is never wider than about 200 px at 3× on a phone), and kept in
// the web view's IndexedDB, so a grid drawn again — the next visit, the next launch — reads small files instead of
// fetching every full-size poster again. Kept 30 days at most, 256 MB and 1000 pictures at most, the oldest let go
// first. Memory first (blob addresses of the session), then the disk, then the site. Anything that fails — no
// request path, a broken picture, a full disk — leaves the card's picture to load from the site as before. Ported from
// Harbor's src-tauri/src/thumb_cache.rs and http_fetch.rs thumb_or_original (MIT), on IndexedDB instead of a folder.
import { request } from '../http';
import { nativePlatform } from '../native';

export const POSTER = { width: 600, maxAgeMs: 30 * 86400e3, maxBytes: 256 * 1048576, maxFiles: 1000 };
const DB = 'kt-posters', META = 'meta', BLOBS = 'blobs';
export const POSTER_KEY = 'kt.posterCache';

/** Whether posters go through the cache: on by default where the app has its own request path (the desktop, the
 *  phones); the web's fetch cannot read most picture servers. */
export const posterCacheOn = (): boolean => { try { return localStorage.getItem(POSTER_KEY) !== '0' && nativePlatform() !== 'web'; } catch { return false; } };
export const setPosterCache = (on: boolean): void => { try { if (on) localStorage.removeItem(POSTER_KEY); else localStorage.setItem(POSTER_KEY, '0'); } catch { /* full */ } };

interface Meta { k: string; at: number; size: number }
let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore(META, { keyPath: 'k' }).createIndex('at', 'at'); d.createObjectStore(BLOBS); };
    r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); };
  });
  return dbp;
}
const done = (t: IDBTransaction): Promise<void> => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });
const req = <T>(q: IDBRequest<T>): Promise<T> => new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });

/** The key of one picture at one width (one source can be kept at several sizes). */
export const keyOf = (url: string, width: number): string => `${width}\n${url}`;

async function readDisk(k: string, now = Date.now()): Promise<Blob | null> {
  const d = await open(); const t = d.transaction([META, BLOBS], 'readonly');
  const [m, b] = await Promise.all([req<Meta | undefined>(t.objectStore(META).get(k)), req<Blob | undefined>(t.objectStore(BLOBS).get(k))]);
  if (!m || !b || !b.size) return null;
  if (now - m.at > POSTER.maxAgeMs) { void remove([k]); return null; }
  return b;
}
async function remove(keys: string[]): Promise<void> {
  if (!keys.length) return; const d = await open(); const t = d.transaction([META, BLOBS], 'readwrite');
  for (const k of keys) { t.objectStore(META).delete(k); t.objectStore(BLOBS).delete(k); }
  await done(t);
}
let writes = 0;
async function writeDisk(k: string, b: Blob, now = Date.now()): Promise<void> {
  const d = await open(); const t = d.transaction([META, BLOBS], 'readwrite');
  t.objectStore(META).put({ k, at: now, size: b.size } satisfies Meta); t.objectStore(BLOBS).put(b, k);
  await done(t);
  // (The limits looked at every so often, not on each write: a grid writes twenty at once.)
  if (++writes % 20 === 1) await enforceCaps(now);
}
/** Which kept pictures go so the rest fit: those past their age, then the oldest until under both limits. Pure. */
export function overCaps(all: Meta[], now: number, caps = POSTER): string[] {
  const out: string[] = []; const keep: Meta[] = [];
  for (const m of all) { if (now - m.at > caps.maxAgeMs) out.push(m.k); else keep.push(m); }
  let bytes = keep.reduce((a, m) => a + m.size, 0); let n = keep.length;
  for (const m of keep.sort((a, b) => a.at - b.at)) { if (n <= caps.maxFiles && bytes <= caps.maxBytes) break; out.push(m.k); bytes -= m.size; n--; }
  return out;
}
async function allMeta(): Promise<Meta[]> { const d = await open(); return req<Meta[]>(d.transaction(META, 'readonly').objectStore(META).getAll()); }
export async function enforceCaps(now = Date.now()): Promise<void> { await remove(overCaps(await allMeta(), now)); }

/** What the kept posters take: bytes and how many. */
export async function posterCacheSize(): Promise<{ bytes: number; files: number }> {
  try { const all = await allMeta(); return { bytes: all.reduce((a, m) => a + m.size, 0), files: all.length }; } catch { return { bytes: 0, files: 0 }; }
}
/** «Clear»: every kept poster let go, from memory and from the disk. */
export async function clearPosterCache(): Promise<void> {
  for (const u of mem.values()) URL.revokeObjectURL(u); mem.clear();
  const d = await open(); const t = d.transaction([META, BLOBS], 'readwrite'); t.objectStore(META).clear(); t.objectStore(BLOBS).clear(); await done(t);
}

/** `bytes` scaled down to `width` px wide (a picture already that small kept as it is); null — not a picture. */
export async function shrink(b: Blob, width: number): Promise<Blob | null> {
  let bmp: ImageBitmap; try { bmp = await createImageBitmap(b); } catch { return null; }
  try {
    if (bmp.width <= width * 1.1) return b;
    const w = width, hgt = Math.max(1, Math.round((bmp.height * width) / bmp.width));
    const c = document.createElement('canvas'); c.width = w; c.height = hgt;
    const g = c.getContext('2d'); if (!g) return b; g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, hgt);
    const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.82));
    // (A web view that cannot write WebP hands back a PNG — larger than the source: JPEG then.)
    if (out && out.type === 'image/webp') return out;
    return (await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.85))) ?? b;
  } finally { bmp.close(); }
}

const mem = new Map<string, string>(); const inflight = new Map<string, Promise<string | null>>(); const dead = new Set<string>();
async function fetchBlob(url: string): Promise<Blob | null> {
  const r = await request(url, { binary: true, timeoutMs: 30000 });
  if (r.status < 200 || r.status >= 300 || !r.body) return null;
  const type = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? 'image/jpeg';
  if (!/^image\//i.test(type)) return null;
  const bin = atob(r.body); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
/** The picture at `url`, `width` px wide, as an address for an <img>: from memory, the disk, or fetched and kept;
 *  null — it could not be had this way (the caller loads it from the site). */
export function posterUrl(url: string, width = POSTER.width): Promise<string | null> {
  const k = keyOf(url, width); const had = mem.get(k); if (had) return Promise.resolve(had);
  if (dead.has(url)) return Promise.resolve(null);
  const going = inflight.get(k); if (going) return going;
  const p = (async () => {
    try {
      let b = await readDisk(k).catch(() => null);
      if (!b) {
        const src = await fetchBlob(url); if (!src) { dead.add(url); return null; }
        b = await shrink(src, width); if (!b) { dead.add(url); return null; }
        void writeDisk(k, b).catch(() => undefined);
      }
      const u = URL.createObjectURL(b); mem.set(k, u);
      while (mem.size > 400) { const [ok, ou] = mem.entries().next().value as [string, string]; mem.delete(ok); URL.revokeObjectURL(ou); }
      return u;
    } catch { return null; } finally { inflight.delete(k); }
  })();
  inflight.set(k, p); return p;
}
// (Asked for only when a card comes near the screen, a few at a time, as the lists' small pictures are: thumbs.ts.)
const AT_ONCE = 4; let running = 0; const waiting: (() => Promise<void>)[] = [];
let io: IntersectionObserver | null = null; const jobs = new WeakMap<Element, () => Promise<void>>();
function pump(): void { while (running < AT_ONCE && waiting.length) { const j = waiting.shift()!; running++; void j().finally(() => { running--; pump(); }); } }
/** A card's <img> (made without its address): filled from the cache when it nears the screen, from the site when the
 *  cache cannot have it (so the card's own error and fade handlers run as before). */
export function fillPoster(img: HTMLImageElement, url: string): void {
  img.dataset.ktPoster = url;
  const had = mem.get(keyOf(url, POSTER.width)); if (had) { img.src = had; return; }
  const job = async () => { if (!img.isConnected || img.getAttribute('src')) return; const u = await posterUrl(url); if (!img.getAttribute('src')) img.src = u ?? url; };
  if (typeof IntersectionObserver !== 'function') { void job(); return; }
  io ??= new IntersectionObserver((es) => { for (const e of es) { if (!e.isIntersecting) continue; const j = jobs.get(e.target); io!.unobserve(e.target); jobs.delete(e.target); if (j) { waiting.push(j); pump(); } } }, { rootMargin: '320px 320px' });
  jobs.set(img, job); requestAnimationFrame(() => { if (jobs.get(img) === job) io!.observe(img); });
}

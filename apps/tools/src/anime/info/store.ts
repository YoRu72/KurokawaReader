// Where the records live: the app's IndexedDB, one entry a show («ainfo:<AniList id>»), with a limit of its own in bytes
// — a long show's record is a megabyte, so a count would say nothing, and these must neither push out the other kept
// things nor be pushed out by them. Past the limit the shows opened longest ago go first. What is held beside them
// («ainfo:index») is each record's size and when it was last used; one the index does not know is measured and added.
// Without a database (a private window) the records live as long as the app is open.
import { db, openMeta } from '../../db';
import type { Part, Rec, SourceId } from './types';

export const PREFIX = 'ainfo:'; const INDEX = `${PREFIX}index`;
/** About ten of the longest shows, or several hundred ordinary ones. */
export const LIMIT = 12 * 1024 * 1024;
type Index = Record<string, [bytes: number, used: number]>;
const mem = new Map<number, Rec>(); const MEM = 16;
let index: Promise<Index> | null = null; let chain: Promise<unknown> = Promise.resolve(); let noted = 0;
const size = (r: Rec): number => { try { return JSON.stringify(r).length; } catch { return 0; } };
const isRec = (r: unknown): r is Rec => !!r && typeof r === 'object' && (r as Rec).v === 1 && !!(r as Rec).by;
const hold = (r: Rec): Rec => { mem.delete(r.id); mem.set(r.id, r); if (mem.size > MEM) mem.delete(mem.keys().next().value!); return r; };
const inLine = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn, fn); chain = p.catch(() => undefined); return p; };

const keys = (): Promise<string[]> => openMeta().then((d) => new Promise<string[]>((ok, no) => { const q = d.transaction('meta', 'readonly').objectStore('meta').getAllKeys(IDBKeyRange.bound(PREFIX, `${PREFIX}\uffff`)); q.onsuccess = () => ok(q.result.map(String).filter((k) => k !== INDEX)); q.onerror = () => no(q.error); }));
function loadIndex(): Promise<Index> {
  return index ??= (async () => {
    const kept = await db.getMeta<Index>(INDEX).catch(() => undefined); const had = kept && typeof kept === 'object' ? kept : {}; const out: Index = {};
    for (const k of await keys()) { const id = k.slice(PREFIX.length); if (had[id]) out[id] = had[id]; else { const r = await db.getMeta<Rec>(k).catch(() => undefined); if (r) out[id] = [size(r), 0]; } }
    return out;
  })().catch(() => ({}));
}
const saveIndex = async (): Promise<void> => { const ix = await loadIndex(); await db.setMeta(INDEX, ix).catch(() => undefined); };
async function trim(ix: Index, keep: number, limit: number): Promise<void> {
  let sum = 0; for (const [b] of Object.values(ix)) sum += b; if (sum <= limit) return;
  for (const [id, [b]] of Object.entries(ix).sort((a, c) => a[1][1] - c[1][1])) { if (sum <= limit * 0.9) break; if (Number(id) === keep) continue; delete ix[id]; mem.delete(Number(id)); sum -= b; await db.deleteMeta(PREFIX + id).catch(() => undefined); }
}

export const peek = (id: number): Rec | undefined => mem.get(id);
const touch = (id: number): void => { const used = Date.now(); void inLine(async () => { const ix = await loadIndex(); if (ix[id]) { ix[id][1] = Math.max(ix[id][1], used); if (Date.now() - noted > 60000) { noted = Date.now(); await saveIndex(); } } }); };
export async function read(id: number): Promise<Rec | undefined> {
  const m = mem.get(id); if (m) { touch(id); return hold(m); }
  // (A database that does not answer must not hold the page: without the record the service is simply asked.)
  const r = await Promise.race([db.getMeta<Rec>(PREFIX + id).catch(() => undefined), new Promise<undefined>((ok) => setTimeout(ok, 1500))]);
  const now = mem.get(id); if (now) return now; if (!isRec(r)) return undefined;
  touch(id); return hold(r);
}
/** One service's answer put into the show's record (the others' stay as they are). Given back at once: keeping it on the
 *  device goes on behind (`stored`), so a slow or silent database holds neither a page nor a search for a stream. */
export async function write(id: number, src: SourceId, part: Part, limit = LIMIT): Promise<Rec> {
  const old = await read(id); const rec = hold({ v: 1, id, by: { ...(mem.get(id) ?? old)?.by, [src]: part } }); const used = Date.now();
  void inLine(async () => {
    const ix = await loadIndex(); try { const now = mem.get(id) ?? rec; await db.setMeta(PREFIX + id, now); ix[id] = [size(now), used]; await trim(ix, id, limit); await saveIndex(); } catch { /* no room or no database: held in memory */ }
  });
  return rec;
}
/** All that was written so far is on the device (or could not be kept). */
export const stored = (): Promise<unknown> => chain;
/** What was held in memory let go too (the Storage card cleared the records). */
export async function forgetAll(): Promise<void> { await inLine(async () => { mem.clear(); index = null; for (const k of await keys().catch(() => [])) await db.deleteMeta(k).catch(() => undefined); await db.deleteMeta(INDEX).catch(() => undefined); mem.clear(); }); }
export async function usage(): Promise<{ n: number; bytes: number }> { await chain; const ix = Object.values(await loadIndex()); return { n: ix.length, bytes: ix.reduce((a, [b]) => a + b, 0) }; }

/** The episode titles and pictures of the versions before 0.28 (one localStorage entry that held forty shows), taken
 *  over once: shown at once, also offline, and asked for again when the show is opened. Nothing there is fine too — the
 *  start-up clean-up may already have let it go. */
const OLD = 'kt.anime.epart';
type OldEp = { image?: string; title?: string; overview?: string; runtime?: number; absolute?: number; airdate?: string };
export async function takeOld(): Promise<number> {
  let raw: string | null = null; try { raw = localStorage.getItem(OLD); } catch { return 0; } if (raw === null) return 0;
  let all: Record<string, { at?: number; eps?: Record<string, OldEp> }> = {}; try { all = JSON.parse(raw) ?? {}; } catch { /* damaged: dropped */ }
  let n = 0;
  for (const [k, x] of Object.entries(all && typeof all === 'object' ? all : {})) {
    const id = Number(k); if (!(id > 0) || !x?.eps || !Object.keys(x.eps).length || (await read(id))?.by.anizip) continue;
    const eps = Object.fromEntries(Object.entries(x.eps).map(([i, e]) => [i, { ...(e.title ? { t: { en: e.title } } : {}), ...(e.image ? { img: e.image } : {}), ...(e.overview ? { ov: e.overview } : {}), ...(e.runtime ? { rt: e.runtime } : {}), ...(e.absolute ? { abs: e.absolute } : {}), ...(e.airdate ? { air: e.airdate } : {}) }]));
    await write(id, 'anizip', { at: Number(x.at) || 0, stale: true, eps }); n++;
  }
  await stored(); try { localStorage.removeItem(OLD); } catch { /* none */ }
  return n;
}

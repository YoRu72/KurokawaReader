// What the manga section keeps on the device, held together: everything of a library's work stays for as long as the work
// is in a library of any profile; everything else is only there to be quicker and has its bound (storage/bounds.ts,
// covers.ts). Once a day, at a quiet moment, what belongs to nobody any more is taken away: the cover, the facts and the
// chapter lists of a work taken out while the app was being closed, a picture chosen once and changed since, notes on the
// covers of works only passed by, records of an older version. Nothing the reader made — marks, notes, history — is touched.
// (After Mihon's CoverCache.kt: covers of the library in a place of their own that no eviction reaches, deleted with the
// work; everything else in one bounded cache.)
import { db, openMeta } from '../db';
import { registry } from '../library/profiles';
import { bounded } from '../storage/bounds';
import { lowBytes, lowOf } from './coverLook';
import './listStore';
import { clearPictures, picturesSize, settlePictures } from './covers';
import type { WorkInfo } from './known';
import { keep } from './keep';
import { ownRoom } from './ownRoom';
import { engineRoom, setEngineRoom, setRoom, shares, type Room } from './room';
import { leaving, libraryOf } from './library';
import { keysOf as entriesOf } from './works';

const LIB = 'mgl:', DAY = 864e5, NOTES = 3000, NOTE_DAYS = 30; const AT = 'kt.tmp.mangaTidy';
const tx = <T>(run: (s: IDBObjectStore) => IDBRequest<T>, store = 'meta'): Promise<T> => openMeta().then((d) => new Promise<T>((res, rej) => { const q = run(d.transaction(store, 'readonly').objectStore(store)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
const keysOf = async (pre: string, store = 'meta'): Promise<string[]> => (await tx((s) => s.getAllKeys(IDBKeyRange.bound(pre, `${pre}\uffff`)), store)).map(String);
const drop = (keys: readonly string[]): Promise<void> => (!keys.length ? Promise.resolve() : openMeta().then((d) => new Promise<void>((res, rej) => { const t = d.transaction('meta', 'readwrite'), s = t.objectStore('meta'); for (const k of keys) s.delete(k); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); })));

/** The works of every profile's library, by profile; null: one of them cannot be read, and then nothing is known to be
 *  nobody's. */
function shelves(): Map<string, Set<string>> | null {
  const out = new Map<string, Set<string>>(); const ids = registry().list.map((p) => p.id); if (!ids.length) return null;
  try { for (let i = 0; i < localStorage.length; i++) if (/kt\.manga\.lib.*\.broken$/.test(localStorage.key(i) ?? '')) return null; for (const id of ids) out.set(id, new Set(libraryOf(id).all().map((e) => e.workKey))); } catch { return null; } return out;
}
/** Every entry of these works, with the cards that have it: what is written down of a cover may stand under any of them. */
function entries(ids: Iterable<string>): Map<string, string[]> { const out = new Map<string, string[]>(); for (const id of ids) for (const e of libraryOf(id).all()) for (const k of new Set([e.workKey, ...entriesOf(e.work)])) { const l = out.get(k); if (l) l.push(e.workKey); else out.set(k, [e.workKey]); } return out; }
let had: { at: number; all: Set<string> | null } | null = null;
/** Whose chapter lists stay: in a library, or taken out of one only a moment ago. */
export function oursNow(): (key: string) => boolean { if (!had || Date.now() - had.at > 5000) { const s = shelves(); had = { at: Date.now(), all: s && new Set([...s.values()].flatMap((x) => [...x])) }; } const all = had.all; return (k) => !all || all.has(k.slice(4)) || leaving.has(k.slice(4)); }
/** What is in the libraries was written over from outside. */
export const mineAgain = (): void => { had = null; };
if (typeof window !== 'undefined') window.addEventListener('kt-manga-lib', () => { had = null; });

export interface Tidied { gone: number; small: number }
/** Once over all of it. */
export async function tidyManga(now = Date.now()): Promise<Tidied> {
  const by = shelves(), out: Tidied = { gone: 0, small: 0 };
  if (by) {
    const mine = new Set([...leaving, ...[...by.values()].flatMap((x) => [...x])]), chosen = new Set<string>(); const gone: string[] = [], notes: string[] = [], pages: string[] = [], covers: string[] = [];
    const all = await keysOf(LIB), here = new Set(all), at = entries(by.keys());
    for (const k of all) {
      // (A copy that came in with a card that was joined to another one is that one's, as long as it has none under its own key.)
      const m = /^mgl:(work|note|page|own):(.*)$/s.exec(k); if (!m) { (mine.has(k.slice(LIB.length)) || at.get(k.slice(LIB.length))?.some((c) => !here.has(LIB + c)) ? covers : gone).push(k); continue; }
      if (m[1] === 'page') pages.push(k); else if (mine.has(m[2]) || (m[1] === 'note' && at.has(m[2]))) continue; else if (m[1] === 'note') notes.push(k); else gone.push(k);
    }
    // (A page cut out for a cover is a picture of his own: only one that no work shows any more goes, and not on its first day.)
    if (pages.length) { for (const id of by.keys()) for (const i of (await keep(id).many<WorkInfo>('info:')).values()) if (i?.cover) chosen.add(LIB + i.cover); gone.push(...pages.filter((k) => !chosen.has(k) && now - Number(k.slice(k.lastIndexOf(':') + 1)) > DAY)); }
    // (Notes on covers of works he only passed by: small, but one for every card ever shown.)
    if (notes.length) { const at = new Map<string, number>(); for (let i = 0; i < notes.length; i += 200) { const part = notes.slice(i, i + 200), d = await openMeta(); await new Promise<void>((res, rej) => { const t = d.transaction('meta', 'readonly'), s = t.objectStore('meta'); for (const k of part) { const q = s.get(k); q.onsuccess = () => at.set(k, Number((q.result as { at?: number } | undefined)?.at) || 0); } t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); } const old = [...at].sort((a, b) => b[1] - a[1]); gone.push(...old.filter(([, t], i) => i >= NOTES || now - t > NOTE_DAYS * DAY).map(([k]) => k)); }
    for (const [id, set] of by) for (const k of await keep(id).keys('fill:')) if (!set.has(k) && !leaving.has(k)) gone.push(`manga.lib:${id}:fill:${k}`);
    await drop(gone); out.gone += gone.length; out.gone += await files(); out.small = await smaller(covers);
  }
  for (const b of bounded()) out.gone += await b.settle().catch(() => 0); out.gone += await settlePictures().catch(() => 0);
  // (What each record takes, measured now that nobody waits for it; and every day another part of them again, whatever is written down.)
  await room((k) => part(k) === Math.floor(now / DAY) % 30).catch(() => undefined); return out;
}
/** The bytes of a chosen cover, when the work shows another one now. */
async function files(): Promise<number> {
  let all: Record<string, { kept?: boolean }>; try { all = JSON.parse(localStorage.getItem('kt.manga.covers') ?? '{}') as typeof all; } catch { return 0; } const pre = 'mcover:';
  const gone = (await keysOf(pre, 'files')).filter((k) => !all[k.slice(pre.length)]?.kept); for (const k of gone) await db.deleteFile(k); return gone.length;
}
/** Covers an older version kept larger than a card needs, made small: so many at a time, a breath between them. */
async function smaller(keys: readonly string[], most = 150): Promise<number> {
  let n = 0; if (typeof createImageBitmap === 'undefined') return n; const over = lowBytes() * 1.15;
  for (const k of keys) {
    if (n >= most) break; const b = await db.getMeta<Blob>(k).catch(() => undefined); if (!(b instanceof Blob) || b.size <= over) continue;
    try { const { look, small, wide } = await lowOf(b); n++; if (!look.fault && small.size < b.size * 0.9) { const now = await db.getMeta<Blob>(k); if (now instanceof Blob && now.size === b.size) { await db.setMeta(k, small); const at = `mgl:note:${k.slice(LIB.length)}`, note = await db.getMeta<{ c?: number }>(at); if (note) await db.setMeta(at, { ...note, c: wide }); } } } catch { /* it stays as it is */ } await new Promise((r) => setTimeout(r, 60));
  }
  return n;
}
/** Once a day, when nothing else is going on. */
export function tidySoon(wait = 45_000): void {
  let at = 0; try { at = Number(localStorage.getItem(AT)) || 0; } catch { /* no storage */ } if (at <= Date.now() && Date.now() - at < DAY) return;
  setTimeout(() => { const go = (): void => { if (document.visibilityState === 'hidden') return; try { localStorage.setItem(AT, String(Date.now())); } catch { /* full */ } void tidyManga().catch(() => undefined); }; if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 10_000 }); else go(); }, wait);
}

/* ---------- how much there is, and room made (Settings) ---------- */
/** The library's own, never cleared here: details and chapters, and covers. */
export interface Kinds { library: number; covers: number }
const NOTE = 'mgl:note:', LISTS = 'mgc:'; const part = (k: string): number => { let x = 0; for (let i = 0; i < k.length; i++) x = (x * 31 + k.charCodeAt(i)) >>> 0; return x % 30; };
const every = (): Set<string> => { const by = shelves(); return new Set(by ? [...by.values()].flatMap((x) => [...x]) : []); };
/** How many works stand in the libraries. */
export const worksKept = (): number => every().size;
const room = (anew?: (key: string) => boolean, mine = every()): Promise<Map<string, number>> => ownRoom([LIB, LISTS, 'manga.lib:'], (k) => !k.startsWith(LISTS) || mine.has(k.slice(LISTS.length)), anew);
/** Only what is there to be quicker (the accounts of bounds.ts, and notes on covers of works he passed by). */
export async function quickSize(mine: { has(k: string): boolean } = entries(shelves()?.keys() ?? [])): Promise<number> { let n = 0; for (const b of bounded()) n += (await b.size()).bytes; for (const [k, x] of await ownRoom([NOTE])) if (!mine.has(k.slice(NOTE.length))) n += x; return n; }
export async function mangaSizes(): Promise<Kinds> {
  const mine = every(), out: Kinds = { library: 0, covers: 0 };
  for (const [k, n] of await room(undefined, mine)) if (k.startsWith(NOTE) && !mine.has(k.slice(NOTE.length))) continue; else if (k.startsWith(LIB) && !/^mgl:(?:work|note):/.test(k)) out.covers += n; else out.library += n; return out;
}
/** Answers, lists and notes that are only there to be quicker: gone. The library's own stay. */
export async function clearQuick(): Promise<void> {
  for (const b of bounded()) await b.clear(); const by = shelves(); if (!by) return; const mine = entries(by.keys()); await drop((await keysOf(NOTE)).filter((k) => !leaving.has(k.slice(9)) && !mine.has(k.slice(9))));
}

/* ---------- all of it, in the one number he chose (room.ts) ---------- */
/** What the engine's copies take, or what they took when it was asked last: it is not always there (the section put away, its
 *  files not here), nor waited for longer than five seconds. `clear`: they go first; `less`: it is told a smaller number, also when
 *  the section is put away. */
async function engineSays(clear = false, less = false): Promise<number> {
  const [{ mangaEngine }, { getSettings }] = await Promise.all([import('./engine'), import('../settings')]), e = getSettings().addons.includes('manga') || ((clear || less) && engineRoom()) ? mangaEngine() : null;
  if (e?.read) await Promise.race([e.read(clear).then(setEngineRoom, () => undefined), new Promise((r) => { setTimeout(r, 5000); })]); return engineRoom();
}
/** The bytes of everything that is only there to be quicker, the page's and the engine's: never more than that number. */
export function mangaRoom(): Promise<number> { const p = (counting ??= Promise.all([picturesSize(), quickSize(), engineSays()]).then(([x, q, e]) => x.bytes + q + e)), over = (): void => { if (counting === p) counting = null; }; p.then(over, over); return p; }
/** (Settings has it in two places, drawn together: counted once for both.) */
let counting: Promise<number> | null = null;
/** … gone. (The library's own, marks and downloads are none of it.) */
export async function clearRoom(): Promise<void> { await Promise.all([clearPictures(), clearQuick(), engineSays(true)]); counting = null; }
/** Another number: what is too much for it goes at once, the engine's too. */
export async function chooseRoom(r: Room): Promise<void> { setRoom(r); const { pages, lists, covers, web, repos } = shares(); await Promise.all([settlePictures().catch(() => 0), engineRoom() > pages + lists + covers + web + repos ? engineSays(false, true) : 0]); counting = null; }

// The chapter lists of a work as every extension gave them last, kept on the device: packed, for a long series in five
// extensions is half a megabyte of words and a library has a thousand works. Those of the library's works stay (tidy.ts,
// storage/bounds.ts count only the others); what an older version of the app kept unpacked is read as well.
import { db } from '../db';
import { canPack, pack, unpack } from '../storage/gz';
import { stays } from '../storage/bounds';
import { toldOf } from './chapterAddress';
import type { Outline } from './chapters';
import type { EngineChapter, EngineSource } from './engine';
import type { EditionId, SourceRef } from './types';

export type Slim = Pick<EngineSource, 'id' | 'name' | 'lang' | 'home' | 'repo' | 'pkg' | 'version' | 'warning' | 'ownServer' | 'supported' | 'filters' | 'prefs' | 'latest'> & { icon?: string };
/** One entry's list; `p`: which part of the work it is; `w`: looked at alone (samePlace.ts), and 1 proven to be this work, 2 not. */
export interface List { s: Slim; u: string; t?: string; e: EditionId; p?: number; w?: 1 | 2; at: number; c: EngineChapter[]; /** Since when its extension has not been there (switched off, not in the list of extensions now, for adults and they are switched off): kept, and nowhere to be seen. */ gone?: number }
export interface KeptLists { v: 1; at: number; /** Every address in it says of which work it is (chapterAddress.ts). */ own?: 1; lists: List[]; /** Entries that turned out to be another work's («extension|address»). */ not?: string[]; /** When an extension was last looked through for more parts; -1: one of them did not answer. */ looked?: Record<string, number>; /** Asked and without it, when. */ none: Record<string, number>; /** Which chapters stand in which volume, as MangaDex has it, and when it said so (it may have said that it knows none). */ o?: Outline; oa?: number }
interface Packed { v: 2; at: number; z: Uint8Array<ArrayBuffer> }

export const LISTS = 'mgc:';
// (Those of a library's works are not counted, and never go.)
stays.lists = () => import('./tidy').then((m) => m.oursNow());
const owned = (v: KeptLists): KeptLists => (v.own || !Array.isArray(v.lists) ? v : { ...v, own: 1, lists: v.lists.map((l) => (l?.u && Array.isArray(l.c) ? { ...l, c: toldOf(l.c, l.u, true) } : l)) });
/** The last few as they were unpacked: a work is opened, its chapter read and the work opened again, and what was found out
 *  about each chapter (chapters.ts) hangs on these very objects. The row says whether it is still the same one. */
const recent = new Map<string, { at: number; n: number; v: KeptLists }>(), remember = (key: string, p: Packed, v: KeptLists): void => { recent.set(key, { at: p.at, n: p.z.length, v }); if (recent.size > 3) recent.delete(recent.keys().next().value!); };
export async function readLists(key: string): Promise<KeptLists | null> {
  const v = await db.getMeta<KeptLists | Packed>(LISTS + key).catch(() => undefined); if (!v || typeof v !== 'object') { recent.delete(key); return null; }
  const had = recent.get(key), x = v.v !== 2 ? owned(v) : had?.at === v.at && had.n === v.z.length ? had.v : await unpack(v.z).then((t) => owned(JSON.parse(t) as KeptLists)).catch(() => null);
  if (x && v.v === 2) { recent.delete(key); remember(key, v, x); }
  return x?.v === 1 && Array.isArray(x.lists) ? { ...x, none: { ...x.none }, ...(x.looked ? { looked: { ...x.looked } } : {}), lists: x.lists.flatMap((l) => (l?.s?.id && Array.isArray(l.c) ? [{ ...l }] : [])) } : null;
}
const firstOf = async (keys: readonly string[]): Promise<KeptLists | null> => { for (const k of keys) { const v = await readLists(k); if (v) return k === keys[0] ? v : { ...v, lists: v.lists.map(({ w: _, ...l }) => l) }; } return null; };
/** The first of these keys that something is kept under, without what is out of sight. (Whether an entry is the work was
 *  found out for the first of them alone.) */
export async function firstLists(keys: readonly string[]): Promise<KeptLists | null> { const v = await firstOf(keys); return v && (v.lists.some((l) => l.gone) ? { ...v, lists: v.lists.filter((l) => !l.gone) } : v); }
/** A chapter as its extension's list had it: goes with the question for its pages, for an engine started since then knows only
 *  its address, and some extensions read more of it. `keys`: the names of its work. */
export async function rowKept(keys: readonly string[], sourceId: string, url: string): Promise<EngineChapter | undefined> { const v = await firstLists(keys).catch(() => null); for (const l of v?.lists ?? []) { const c = l.s.id === sourceId && l.c.find((x) => x.url === url); if (c) return c; } return undefined; }
/** The lists that are out of sight, of extensions that are `here` again: as good as they were. */
export async function listsBack(keys: readonly string[], here: { has: (id: string) => boolean }): Promise<List[]> { return ((await firstOf(keys))?.lists ?? []).filter((l) => l.gone && here.has(l.s.id)).map(({ gone: _, ...l }) => l); }
/** How long a list waits for its extension. */
const WAITS = 90 * 864e5;
/** What was kept of an extension of which `l` says nothing at all — no list, nor that it has none — stays, out of sight: it
 *  was not there to be asked, and may be tomorrow. What was found to be another work's goes. */
function withGone(l: KeptLists, was: KeptLists | null, now = Date.now()): KeptLists {
  const told = new Set([...l.lists.map((x) => x.s.id), ...Object.keys(l.none)]), stay = (was?.lists ?? []).filter((x) => !told.has(x.s.id) && !l.not?.includes(`${x.s.id}|${x.u}`) && now - (x.gone ?? now) < WAITS); return stay.length ? { ...l, lists: [...l.lists, ...stay.map((x) => ({ ...x, gone: x.gone ?? now }))] } : l;
}
export async function writeLists(key: string, l: KeptLists): Promise<void> {
  const v = owned(withGone(l, await readLists(key))), w: KeptLists | Packed = canPack ? { v: 2, at: v.at, z: await pack(JSON.stringify(v)) } : v; await db.setMeta(LISTS + key, w);
  recent.delete(key); if (w.v === 2) remember(key, w, { ...v, lists: v.lists.map((x) => ({ ...x })) });
}
/** What a check for new chapters has just read of some entries, put in the place of what was kept of them: the work's page
 *  shows it then without asking again. `slim`: who the extension is, for an entry not listed before. */
export async function hearLists(key: string, heard: readonly { ref: SourceRef; chapters: readonly EngineChapter[] }[], who: (id: string) => Slim | undefined, at = Date.now()): Promise<void> {
  const v = (await readLists(key)) ?? { v: 1 as const, at, lists: [], none: {} }; let news = false;
  for (const { ref, chapters } of heard) {
    if (!chapters.length || v.not?.includes(`${ref.sourceId}|${ref.url}`)) continue; const l = v.lists.find((x) => x.s.id === ref.sourceId && x.u === ref.url), s = l?.s ?? who(ref.sourceId); if (!s || (l && l.at > at)) continue; news = true; const c = chapters.map(small);
    if (l) { l.c = c; l.at = at; delete l.gone; } else { v.lists.push({ s, u: ref.url, ...(ref.title ? { t: ref.title } : {}), e: ref.edition, ...(ref.part ? { p: ref.part } : {}), at, c }); delete v.none[ref.sourceId]; }
  }
  if (news) await writeLists(key, v);
}
export const small = (c: EngineChapter): EngineChapter => ({ url: c.url, name: c.name, ...(c.number !== undefined ? { number: c.number } : {}), ...(c.volume ? { volume: c.volume } : {}), ...(c.scanlator ? { scanlator: c.scanlator } : {}), ...(c.at ? { at: c.at } : {}), ...(c.lang ? { lang: c.lang } : {}), ...(c.access && c.access !== 'open' ? { access: c.access } : {}), ...(c.pages ? { pages: c.pages } : {}), ...(c.note && c.note.length <= NOTE ? { note: c.note } : {}) }), NOTE = 400;
export const slim = (s: EngineSource & { icon?: string }): Slim => ({ id: s.id, name: s.name, lang: s.lang, home: s.home, repo: s.repo, pkg: s.pkg, version: s.version, warning: s.warning, ownServer: s.ownServer, supported: s.supported, filters: s.filters, prefs: s.prefs, latest: s.latest, ...(s.icon ? { icon: s.icon } : {}) });
export const dropLists = (key: string): Promise<void> => db.deleteMeta(LISTS + key).catch(() => undefined);

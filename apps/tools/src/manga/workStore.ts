// What the reader set on the page of one work: which extensions are used for it and which come first, and how its list of
// chapters is shown (order, filters, title or number). Each profile's own; small, so it lies in the app's storage and
// travels with the backup. A work's key gets better with time: it is looked up under every key it has.
import { pk } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import type { ChapterRow, EditionId, Lang, Work } from './types';
import { homeAfter, type Reading } from './releaseOrder';
import { keysOf } from './works';

export type Tri = 1 | -1; // only these | not these
export const FILTERS = ['unread', 'downloaded', 'marked'] as const;
export type FilterId = typeof FILTERS[number];
export const ORDERS = ['number', 'source', 'date'] as const;
export interface ListView {
  by: typeof ORDERS[number];
  /** Oldest first. */
  up: boolean;
  /** «12. Its name», or only «Chapter 12». */
  names: boolean;
  filter: Partial<Record<FilterId, Tri>>;
}
export interface WorkSets {
  /** Extensions not used for this work, and those asked and taken first (the last one said is the first). */
  off?: string[]; first?: string[];
  view?: ListView;
  /** A tapped chapter opens at once, without asking for the release. Unset: as soon as he has read something here. */
  auto?: boolean;
  /** What the chapter before was read in; and what he reads this work in, which a stand-in for one chapter does not change. */
  last?: { lang: Lang; groups: string[]; source: string }; home?: { lang: Lang; groups: string[]; source: string };
  /** … which he took by hand, so that it goes before the groups he starred for every work. */
  homeByHand?: boolean;
  /** The extension he chose by hand where nobody names a group; a group chosen later takes its place. */
  hand?: string;
  /** The languages the list shows; none: all of them. */
  lang?: Lang;
  /** In the language it first came out in too; unset: as for every work (raw.ts). */
  raw?: boolean;
  /** Coloured or not, when there is a choice; unset: as it was first published. */
  edition?: EditionId;
}
interface Store { d?: ListView; /** Uncensored first. */ u?: boolean; w?: Record<string, WorkSets & { at?: number }> }
const EDITIONS: readonly EditionId[] = ['main', 'colour', 'fan-colour', 'other']; const KEY = 'kt.manga.work' as const; const MOST = 1500;

export const plainView = (): ListView => ({ by: 'number', up: false, names: true, filter: {} });
const texts = (x: unknown): string[] | undefined => { const l = Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && !!s))].slice(0, 400) : []; return l.length ? l : undefined; };
export function cleanView(x: unknown): ListView {
  const v = (x && typeof x === 'object' ? x : {}) as Partial<ListView>, f = (v.filter && typeof v.filter === 'object' ? v.filter : {}) as Record<string, unknown>, out = plainView();
  if (ORDERS.includes(v.by as 'number')) out.by = v.by!; out.up = v.up === true; out.names = v.names !== false;
  for (const k of FILTERS) if (f[k] === 1 || f[k] === -1) out.filter[k] = f[k] as Tri; return out;
}
function read(): Store { try { const v = JSON.parse(localStorage.getItem(pk(KEY)) ?? '{}') as Store; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
function write(s: Store): void {
  const w = s.w ?? {}, keys = Object.keys(w); if (keys.length > MOST) for (const k of keys.sort((a, b) => (w[a].at ?? 0) - (w[b].at ?? 0)).slice(0, keys.length - MOST)) delete w[k];
  setItemWithRecovery(pk(KEY), JSON.stringify(s));
}
type Known = Pick<Work, 'key' | 'ids' | 'sourceRefs'>;
const reading = (x: WorkSets['last']): WorkSets['last'] => (x && typeof x.lang === 'string' && typeof x.source === 'string' ? { lang: x.lang, groups: texts(x.groups) ?? [], source: x.source } : undefined);
export function setsOf(w: Known): WorkSets {
  const all = read().w ?? {}; const k = keysOf(w).find((x) => all[x]); if (!k) return {}; const v = all[k], l = reading(v.last), home = reading(v.home) ?? l;
  return { ...(texts(v.off) ? { off: texts(v.off) } : {}), ...(texts(v.first) ? { first: texts(v.first) } : {}), ...(v.view ? { view: cleanView(v.view) } : {}), ...(typeof v.auto === 'boolean' ? { auto: v.auto } : {}), ...(typeof v.raw === 'boolean' ? { raw: v.raw } : {}), ...(typeof v.lang === 'string' && v.lang ? { lang: v.lang } : {}), ...(EDITIONS.includes(v.edition as EditionId) ? { edition: v.edition } : {}), ...(l ? { last: l } : {}), ...(home ? { home } : {}), ...(home && v.homeByHand === true ? { homeByHand: true } : {}), ...(typeof v.hand === 'string' && v.hand ? { hand: v.hand } : {}) };
}
export function editSets(w: Known, patch: Partial<WorkSets>): WorkSets {
  const s = read(); const all = (s.w ??= {}); const old = setsOf(w); for (const k of keysOf(w)) delete all[k];
  const next: WorkSets & { at?: number } = { ...old, ...patch }; for (const k of Object.keys(next) as (keyof WorkSets)[]) { const v = next[k]; if (v === undefined || (Array.isArray(v) && !v.length)) delete next[k]; }
  if (Object.keys(next).length) all[w.key] = { ...next, at: Date.now() }; write(s); delete next.at; return next;
}
/** A chapter was read in this: kept as the one before the next, and as what he reads the work in when he chose it himself,
 *  when it is the first, or when the usual had none of the last three chapters (`lately`). */
export function sawRead(w: Known, r: { lang: Lang; groups: readonly string[]; source: string }, o: { byHand?: boolean; lately?: readonly ChapterRow[] } = {}): WorkSets {
  const now = { lang: r.lang, groups: [...r.groups], source: r.source }, was = setsOf(w), home: Reading = homeAfter(was.home, now, o); return editSets(w, { last: now, homeByHand: o.byHand || (was.homeByHand && home === was.home) || undefined, home: { lang: home.lang ?? r.lang, groups: [...home.groups], source: home.source ?? '' } });
}
/** How the list is shown: as set for this work, else as set for every work. */
export const viewOf = (w: Known): ListView => setsOf(w).view ?? cleanView(read().d);
export const defaultView = (): ListView => cleanView(read().d);
/** From now on every work without its own setting is shown this way. */
export function setDefaultView(v: ListView): void { const s = read(); s.d = cleanView(v); write(s); }
/** «Prefer uncensored», for every work. (Asked only while 18+ is on.) */
export const prefersUncensored = (): boolean => read().u === true;
export function preferUncensored(on: boolean): void { const s = read(); if (on) s.u = true; else delete s.u; write(s); }
const put = (list: string[] | undefined, id: string, on: boolean): string[] => (on ? [id, ...(list ?? []).filter((x) => x !== id)] : (list ?? []).filter((x) => x !== id));
/** An extension used for this work or not; one switched off is no longer the first either. */
export const useSource = (w: Known, id: string, on: boolean): WorkSets => { const s = setsOf(w); return editSets(w, { off: put(s.off, id, !on), ...(on ? {} : { first: put(s.first, id, false) }) }); };
export const preferSource = (w: Known, id: string, on: boolean): WorkSets => { const s = setsOf(w); return editSets(w, { first: put(s.first, id, on), ...(on ? { off: put(s.off, id, false) } : {}) }); };

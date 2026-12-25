// Reading that leaves no trace: everything (the app's own switch), a source, or a work. Asked before anything of reading
// is noted — the place, the marks, the history, the time, AniList's progress. What the reader marks by hand still is.
import { getSettings } from '../settings';
import { activeId, keyFor } from '../library/profiles';
import { choice, obj, strings } from './keep';
import type { Work } from './types';
import { keysOf } from './works';

/** `also`: what else a work in `works` goes by — what its source calls it, above all — with the key it was set so under. A
 *  source's list knows no other name of it. Taken off, they go together. */
export interface PrivatePrefs { sources: string[]; works: string[]; also?: Record<string, string> }
const names = (x: unknown): { also?: Record<string, string> } => { const l = Object.entries(obj(x)).filter((e): e is [string, string] => typeof e[1] === 'string').slice(-100_000); return l.length ? { also: Object.fromEntries(l) } : {}; };
export const privatePrefs = choice<PrivatePrefs>('kt.manga.private', (x) => ({ sources: strings(obj(x).sources), works: strings(obj(x).works, 50_000, 3000), ...names(obj(x).also) }));
// (What there was no room to write down: private all the same until the app closes.)
const unsaved = new Map<string, PrivatePrefs>(); const none: PrivatePrefs = { sources: [], works: [] };
interface Now extends PrivatePrefs { also: Record<string, string>; all: ReadonlySet<string> }
/** (Asked for every item of every answer to a search: read anew only when something else stands there.) */
let last: { id: string; raw: string | null; u?: PrivatePrefs; v: Now } | null = null;
function now(id = activeId()): Now {
  let raw: string | null = null; try { raw = localStorage.getItem(keyFor('kt.manga.private', id)); } catch { /* nothing to read */ } const u = unsaved.get(id); if (last && last.id === id && last.raw === raw && last.u === u) return last.v;
  const p = privatePrefs.get(id), also = { ...p.also, ...u?.also }, works = [...new Set([...p.works, ...(u?.works ?? [])])], v: Now = { sources: [...p.sources, ...(u?.sources ?? [])], works, also, all: new Set([...works, ...Object.keys(also)]) }; last = { id, raw, u, v }; return v;
}
/** What a profile reads in private, for whoever writes much at once (backupBring.ts). */
export const privateOf = (id: string): { sources: readonly string[]; works: ReadonlySet<string> } => { const p = now(id); return { sources: p.sources, works: p.all }; };
/** `release`: the release read (its id begins with its source), or a source's id. */
export function isPrivate(w?: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, release?: string): boolean {
  if (getSettings().incognito === true) return true; const p = now();
  return (!!release && p.sources.includes(release.split('|', 1)[0])) || (!!w && p.all.size > 0 && keysOf(w).some((k) => p.all.has(k)));
}
/** Set so for this work itself, by any of its keys, whatever the app's own switch says. */
export const workPrivate = (w: Pick<Work, 'ids'> & Partial<Pick<Work, 'key' | 'sourceRefs'>>): boolean => { const p = now(); return p.all.size > 0 && keysOf({ key: '', sourceRefs: [], ...w }).some((k) => p.all.has(k)); };
/** What a catalogue answers of it is not to be written down (catalogue.ts kept): by the word of whoever asks, or the work's own. */
export const quietFor = (w: Parameters<typeof workPrivate>[0], net?: { quiet?: () => boolean }): (() => boolean) => () => !!net?.quiet?.() || workPrivate(w);
const put = (l: readonly string[], keys: readonly string[], on: boolean): string[] => (on ? [...new Set([...l, ...keys])] : l.filter((x) => !keys.includes(x)));
function change(on: boolean, to: (p: PrivatePrefs, on: boolean) => PrivatePrefs): boolean {
  const stored = privatePrefs.set(to(privatePrefs.get(), on)), left = to(unsaved.get(activeId()) ?? none, on && !stored);
  if (left.sources.length || left.works.length || Object.keys(left.also ?? {}).length) unsaved.set(activeId(), left); else unsaved.delete(activeId()); return stored;
}
const mainsOf = (p: Now, keys: readonly string[]): Set<string> => new Set(keys.flatMap((k) => (p.works.includes(k) ? [k] : p.also[k] ? [p.also[k]] : [])));
const parted = choice<[string, string][]>('kt.manga.links', (x) => (Array.isArray(obj(x).apart) ? (obj(x).apart as unknown[]).filter((y): y is [string, string] => Array.isArray(y) && typeof y[0] === 'string' && typeof y[1] === 'string') : []));
/** This work and all it goes by, under the key that it had when it was set so. (What was set so as one work and parted by
 *  hand since stays so, each for itself: taken off one, the other keeps it.) */
const withWork = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>) => (p: PrivatePrefs, on: boolean): PrivatePrefs => {
  const keys = keysOf(w), mine = new Set(keys), all = now(), mains = mainsOf(all, keys), also = p.also ?? {};
  if (on) { const main = [...mains][0] ?? w.key; return { ...p, works: [...new Set([...p.works.filter((k) => !mains.has(k)), main])], also: { ...Object.fromEntries(Object.entries(also).filter(([k]) => k !== main).map(([k, x]) => [k, mains.has(x) ? main : x])), ...Object.fromEntries([...mains, ...keys].filter((k) => k !== main).map((k) => [k, main])) } }; }
  const away = new Set(parted.get().flatMap(([a, b]) => (mine.has(a) ? [b] : mine.has(b) ? [a] : []))), others = new Set([...all.works, ...Object.keys(all.also)].filter((k) => away.has(k) && !mine.has(k)).map((k) => all.also[k] ?? k));
  const goes = (k: string): boolean => { const x = also[k] ?? k; return mine.has(k) || (mains.has(x) && !others.has(x)); }, works = p.works.filter((k) => !goes(k)), left: Record<string, string> = {}, heir = new Map<string, string>();
  for (const [k, x] of Object.entries(also)) if (!goes(k)) { if (!goes(x)) left[k] = x; else if (heir.has(x)) left[k] = heir.get(x)!; else { heir.set(x, k); works.push(k); } }
  return { ...p, works, also: left };
};
/** False: there was no room, so it holds until the app closes (taken off: until there is room). */
export function setPrivateSource(ids: string | readonly string[], on: boolean): boolean { const l = typeof ids === 'string' ? [ids] : ids, done = change(on, (p, x) => ({ ...p, sources: put(p.sources, l, x) })); if (on) forgotten((m) => m.forgetAnswered(l)); return done; }
/** (What the device had kept of it only to be quicker goes with the mark.) */
const forgotten = (f: (m: typeof import('./forgetWork')) => Promise<void>): void => { void import('./forgetWork').then(f).catch(() => undefined); };
/** Set so for these sources themselves, whatever the app's own switch says. */
export const sourcesPrivate = (ids: readonly string[]): boolean => { const s = now().sources; return ids.length > 0 && ids.every((x) => s.includes(x)); };
/** A work that he has set so turned out to be the one that something was kept of. */
export const leaveNone = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>): void => forgotten((m) => m.forgetWork(w));
export const setPrivateWork = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, on: boolean): boolean => { const done = change(on, withWork(w)); if (on) leaveNone(w); return done; };
/** More is known by now of what a work that he has set so goes by. True: some of it is new. */
export const moreOfPrivate = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>): boolean => { const p = now(), keys = keysOf(w), mains = mainsOf(p, keys); if (!mains.size || (mains.size < 2 && keys.every((k) => p.all.has(k)))) return false; change(true, withWork(w)); return true; };

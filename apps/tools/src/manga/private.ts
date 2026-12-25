// Reading that leaves no trace: everything (the app's own switch), a source, or a work. Asked before anything of reading
// is noted — the place, the marks, the history, the time, AniList's progress. What the reader marks by hand still is.
import { getSettings } from '../settings';
import { activeId } from '../library/profiles';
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
const now = (): PrivatePrefs => { const p = privatePrefs.get(), u = unsaved.get(activeId()); return u ? { sources: [...p.sources, ...u.sources], works: [...p.works, ...u.works], also: { ...p.also, ...u.also } } : p; };
const has = (p: PrivatePrefs, k: string): boolean => p.works.includes(k) || Object.hasOwn(p.also ?? {}, k);
/** `release`: the release read (its id begins with its source), or a source's id. */
export function isPrivate(w?: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, release?: string): boolean {
  if (getSettings().incognito === true) return true; const p = now();
  return (!!release && p.sources.includes(release.split('|', 1)[0])) || (!!w && p.works.length > 0 && keysOf(w).some((k) => has(p, k)));
}
/** Set so for this work itself, by any of its keys, whatever the app's own switch says. */
export const workPrivate = (w: Pick<Work, 'ids'> & Partial<Pick<Work, 'key' | 'sourceRefs'>>): boolean => { const p = now(); return p.works.length > 0 && keysOf({ key: '', sourceRefs: [], ...w }).some((k) => has(p, k)); };
/** What a catalogue answers of it is not to be written down (catalogue.ts kept): by the word of whoever asks, or the work's own. */
export const quietFor = (w: Parameters<typeof workPrivate>[0], net?: { quiet?: () => boolean }): (() => boolean) => () => !!net?.quiet?.() || workPrivate(w);
const put = (l: readonly string[], keys: readonly string[], on: boolean): string[] => (on ? [...new Set([...l, ...keys])] : l.filter((x) => !keys.includes(x)));
function change(on: boolean, to: (p: PrivatePrefs, on: boolean) => PrivatePrefs): boolean {
  const stored = privatePrefs.set(to(privatePrefs.get(), on)), left = to(unsaved.get(activeId()) ?? none, on && !stored);
  if (left.sources.length || left.works.length || Object.keys(left.also ?? {}).length) unsaved.set(activeId(), left); else unsaved.delete(activeId()); return stored;
}
/** This work and all it goes by, under the key that it had when it was set so. */
const withWork = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>) => (p: PrivatePrefs, on: boolean): PrivatePrefs => {
  const keys = keysOf(w), all = now(), under = new Set(keys.flatMap((k) => (all.works.includes(k) ? [k] : all.also?.[k] ? [all.also[k]] : [])));
  if (!on) { const also = Object.entries(p.also ?? {}).filter(([k, x]) => !under.has(x) && !keys.includes(k)); return { ...p, works: p.works.filter((k) => !under.has(k) && !keys.includes(k)), also: Object.fromEntries(also) }; }
  const main = [...under][0] ?? w.key; return { ...p, works: put(p.works, [main], true), also: { ...p.also, ...Object.fromEntries(keys.filter((k) => k !== main && !p.works.includes(k)).map((k) => [k, main])) } };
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
export const moreOfPrivate = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>): boolean => { const p = now(); if (!workPrivate(w) || keysOf(w).every((k) => has(p, k))) return false; change(true, withWork(w)); return true; };

// Reading that leaves no trace: everything (the app's own switch), a source, or a work. Asked before anything of reading
// is noted — the place, the marks, the history, the time, AniList's progress. What the reader marks by hand still is.
import { getSettings } from '../settings';
import { activeId } from '../library/profiles';
import { choice, obj, strings } from './keep';
import type { Work } from './types';
import { keysOf } from './works';

export interface PrivatePrefs { sources: string[]; works: string[] }
export const privatePrefs = choice<PrivatePrefs>('kt.manga.private', (x) => ({ sources: strings(obj(x).sources), works: strings(obj(x).works, 50_000, 3000) }));
// (What there was no room to write down: private all the same until the app closes.)
const unsaved = new Map<string, PrivatePrefs>(); const none: PrivatePrefs = { sources: [], works: [] };
const now = (): PrivatePrefs => { const p = privatePrefs.get(), u = unsaved.get(activeId()); return u ? { sources: [...p.sources, ...u.sources], works: [...p.works, ...u.works] } : p; };
/** `release`: the release read (its id begins with its source), or a source's id. */
export function isPrivate(w?: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, release?: string): boolean {
  if (getSettings().incognito === true) return true; const p = now();
  return (!!release && p.sources.includes(release.split('|', 1)[0])) || (!!w && p.works.length > 0 && keysOf(w).some((k) => p.works.includes(k)));
}
const put = (l: readonly string[], keys: readonly string[], on: boolean): string[] => (on ? [...new Set([...l, ...keys])] : l.filter((x) => !keys.includes(x)));
function change(f: 'sources' | 'works', keys: readonly string[], on: boolean): boolean {
  const p = privatePrefs.get(), stored = privatePrefs.set({ ...p, [f]: put(p[f], keys, on) }), u = unsaved.get(activeId()) ?? none; const left = { ...u, [f]: put(u[f], keys, on && !stored) };
  if (left.sources.length || left.works.length) unsaved.set(activeId(), left); else unsaved.delete(activeId()); return stored;
}
/** False: there was no room, so it holds until the app closes (taken off: until there is room). */
export const setPrivateSource = (ids: string | readonly string[], on: boolean): boolean => change('sources', typeof ids === 'string' ? [ids] : ids, on);
/** Set so for these sources themselves, whatever the app's own switch says. */
export const sourcesPrivate = (ids: readonly string[]): boolean => { const s = now().sources; return ids.length > 0 && ids.every((x) => s.includes(x)); };
export const setPrivateWork = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, on: boolean): boolean => change('works', on ? [w.key] : keysOf(w), on);

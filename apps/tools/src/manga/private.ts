// Reading that leaves no trace: everything (the app's own switch), a source, or a work. Asked before anything of reading
// is noted — the place, the marks, the history, the time, AniList's progress. What the reader marks by hand still is.
import { getSettings } from '../settings';
import { choice, obj, strings } from './keep';
import type { Work } from './types';
import { keysOf } from './works';

export interface PrivatePrefs { sources: string[]; works: string[] }
export const privatePrefs = choice<PrivatePrefs>('kt.manga.private', (x) => ({ sources: strings(obj(x).sources), works: strings(obj(x).works, 2000) }));
/** `release`: the release read (its id begins with its source), or a source's id. */
export function isPrivate(w?: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, release?: string): boolean {
  if (getSettings().incognito === true) return true; const p = privatePrefs.get();
  return (!!release && p.sources.includes(release.split('|', 1)[0])) || (!!w && p.works.length > 0 && keysOf(w).some((k) => p.works.includes(k)));
}
const put = (l: readonly string[], keys: readonly string[], on: boolean): string[] => (on ? [...new Set([...l, ...keys])] : l.filter((x) => !keys.includes(x)));
export const setPrivateSource = (id: string, on: boolean): void => { privatePrefs.edit((p) => ({ ...p, sources: put(p.sources, [id], on) })); };
export const setPrivateWork = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, on: boolean): void => { privatePrefs.edit((p) => ({ ...p, works: put(p.works, on ? [w.key] : keysOf(w), on) })); };

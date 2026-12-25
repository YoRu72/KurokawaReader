// The favourite releases: the groups the reader starred, one list for the whole app, its order the order they are taken in.
// A name starred in Manga counts there, one starred in Anime counts in Anime and in series; starred in both it is one line
// that counts in both. Where they are put ahead is each section's own rule (manga/releaseOrder.ts, anime/providers.ts rank,
// streams/score.ts): only among what is right already, and after what was chosen by hand for that one work. Each profile's
// own, in the app's storage, so it goes with the backup. Until a profile has a list, the groups typed in «Download a
// season» before there was one stand in for it (settings.seasonGroups): nothing typed there is lost.
import { pk } from '../library/profiles';
import { getSettings } from '../settings';
import { setItemWithRecovery } from '../storage/recovery';
import { groupsIn, placeIn, sameGroup, type Place } from './groups';

export type Shelf = 'manga' | 'anime';
export interface Favourite { name: string; /** It counts only there; without it, in both. */ only?: Shelf }
/** (More than anybody stars; it bounds what is read and kept.) */
export const MOST = 200;
const KEY = 'kt.favGroups' as const, EVENT = 'kt-favourites';
const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 80).trim() : '');
const inShelf = (f: Favourite, shelf: Shelf): boolean => !f.only || f.only === shelf;

interface Kept { from: string; list: readonly Favourite[]; manga: readonly string[]; anime: readonly string[] }
let kept: Kept | null = null;
function read(): Kept {
  let raw: string | null = null, old: readonly string[] = []; try { raw = localStorage.getItem(pk(KEY)); if (raw === null) old = getSettings().seasonGroups ?? []; } catch { /* no storage: none */ }
  const from = raw ?? `typed:${JSON.stringify(old)}`; if (kept?.from === from) return kept;
  let got: unknown = []; try { got = raw === null ? old.map((name) => ({ name, only: 'anime' })) : JSON.parse(raw); } catch { /* not readable: none */ }
  const list: Favourite[] = []; for (const x of Array.isArray(got) ? got : []) { const f = x as Partial<Favourite> | null, name = clean(f?.name); if (name && list.length < MOST && !list.some((y) => sameGroup(y.name, name))) list.push({ name, ...(f!.only === 'manga' || f!.only === 'anime' ? { only: f!.only } : {}) }); }
  const of = (shelf: Shelf): string[] => list.filter((f) => inShelf(f, shelf)).map((f) => f.name); return (kept = { from, list, manga: of('manga'), anime: of('anime') });
}
/** All of them, the first the one taken first. */
export const favourites = (): readonly Favourite[] => read().list;
/** The names that count in a section, in their order (the same array as long as nothing changed). */
export const favouriteNames = (shelf: Shelf): readonly string[] => read()[shelf];
/** Where a release's groups stand among a section's favourites; Infinity: nowhere. */
export const placeOf = (shelf: Shelf): Place => placeIn(favouriteNames(shelf));
export const isFavourite = (shelf: Shelf, groups: readonly string[]): boolean => placeOf(shelf)(groups) < Infinity;

/** False when it could not be kept (the storage is full): then nothing changed. */
export function setFavourites(list: readonly Favourite[]): boolean {
  const ok = setItemWithRecovery(pk(KEY), JSON.stringify(list.slice(0, MOST).map((f) => ({ name: f.name, ...(f.only ? { only: f.only } : {}) })))); try { window.dispatchEvent(new Event(EVENT)); } catch { /* no page */ } return ok;
}
/** Called whenever the list changed, by a star or in Settings; the answer ends it. */
export function onFavourites(run: () => void): () => void { window.addEventListener(EVENT, run); return () => window.removeEventListener(EVENT, run); }

/** One added at the end by its name (`only`: for one section); one that is there already counts for that section too. */
export function addFavourite(name: string, only?: Shelf): boolean {
  const n = clean(name), list = favourites(), at = list.findIndex((f) => sameGroup(f.name, n)); if (!n || !/[\p{L}\p{N}]/u.test(n)) return false;
  if (at < 0) { if (list.length >= MOST) return false; return setFavourites([...list, { name: n, ...(only ? { only } : {}) }]); }
  if (!list[at].only || list[at].only === only) return false; return setFavourites(list.map((f, i) => (i === at ? { name: f.name } : f)));
}
/** One taken out of a section by its place there; what counts in the other section too stays in that one. */
export const dropFavourite = (shelf: Shelf, name: string): boolean => { const other: Shelf = shelf === 'manga' ? 'anime' : 'manga'; return setFavourites(favourites().flatMap((f) => (f.name !== name ? [f] : f.only ? [] : [{ name, only: other }]))); };
/** The star of a release's groups in a section, on or off. Two groups together are two favourites; taken off, whichever of
 *  them it was goes. What counts in the other section too stays there. False: it could not be kept. */
export function star(shelf: Shelf, groups: readonly string[], on: boolean): boolean {
  if (on) { for (const g of groups.flatMap(groupsIn)) addFavourite(g, shelf); return isFavourite(shelf, groups); }
  const other: Shelf = shelf === 'manga' ? 'anime' : 'manga', list = favourites(), its = (f: Favourite): boolean => inShelf(f, shelf) && placeIn([f.name])(groups) < Infinity;
  return setFavourites(list.flatMap((f) => (!its(f) ? [f] : f.only ? [] : [{ name: f.name, only: other }])));
}

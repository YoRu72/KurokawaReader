// What the release calendar counts as «yours», for TV and for anime (the anime schedule's «Yours» too).
import { lastLibrary } from '../anime/library';
import { all } from '../anime/myLibrary';
import { watchlist, watchingIds, follows } from './library';
import { alerts } from './alerts';
import { listedMine } from './calendarCore';

/** The IMDb ids of the series that are «yours»: the watchlist's series, what you are watching, follow or have an alert on. */
export function mySeries(): string[] {
  const ids = [...follows().map((f) => f.id), ...alerts().filter((a) => a.kind === 'tv').map((a) => a.id), ...watchingIds(), ...watchlist().filter((w) => w.type === 'series').map((w) => w.id)];
  return [...new Set(ids)].filter((id) => /^tt\d+$/.test(id));
}
/** AniList ids that are «yours»: on your list (not dropped or finished), with an alert on, in your files, or in your library. */
export function myAnimeIds(): Set<number> {
  const s = new Set<number>(alerts().filter((a) => a.kind === 'anime').map((a) => Number(a.id)).filter((n) => n > 0));
  for (const sh of lastLibrary()?.shows ?? []) if (sh.anilistId) s.add(sh.anilistId);
  for (const e of all()) if (e.status === 'CURRENT' || e.status === 'PLANNING' || e.status === 'REPEATING') s.add(e.id);
  return s;
}
/** An airing show is yours when it is on your list (not dropped or finished) or among `ids` (myAnimeIds). */
export const isMyAnime = (ids: Set<number>, id: number, status?: string): boolean => listedMine(status) || ids.has(id);

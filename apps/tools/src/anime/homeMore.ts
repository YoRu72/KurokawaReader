// The Anime home's rows while «Hide what I have watched» is on (library/hideSeen.ts): its rows come in one request, some
// twenty shows each, so one left short has the next pages of its own list asked for — one row at a time, behind anything
// a screen asks, from AniList only —, added to the page's shows and kept with them, so the next opening has them at once.
import * as al from '../anilist';
import type { Anime, DiscoverData, SearchFilters } from '../anilist';
import { cached, fresh, keep } from './listCache';
import { baseTitle } from './franchise';
import { enough, hideSeenOn, MIN_LEFT } from '../library/hideSeen';

export type MoreKey = 'trending' | 'airing' | 'season' | 'top' | 'movies';
const KEYS: MoreKey[] = ['trending', 'airing', 'season', 'top', 'movies'];
/** Each row's list as the search asks for it (the page's own request: anilist.ts discover). */
export const listOf = (k: MoreKey): SearchFilters => (k === 'trending' ? { sort: 'TRENDING_DESC' } : k === 'airing' ? { status: 'RELEASING', sort: 'POPULARITY_DESC' } : k === 'season' ? { ...al.seasonOf(), sort: 'POPULARITY_DESC' } : k === 'top' ? { sort: 'SCORE_DESC' } : { formats: ['MOVIE'], sort: 'POPULARITY_DESC' });
/** (The best rated of the page are the well-known shows only: the same here. The search does not say which airing show
 *  follows another: its name does.) */
const fit = (k: MoreKey, xs: Anime[]): Anime[] => (k === 'top' ? xs.filter((a) => (a.popularity ?? 0) > 20000) : k === 'airing' ? xs.map((a) => ({ ...a, sequel: isSequel(a) })) : xs);
const isSequel = (a: Anime): boolean => { const n = (a.titleRomaji || a.title).split(/:\s/)[0]; return baseTitle(n) !== n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };

type More = Partial<Record<MoreKey, Anime[]>>;
export interface HomeMore { /** the page's shows with those fetched besides */ with: (d: DiscoverData) => DiscoverData; /** the rows left short asked for more, once each */ check: (d: DiscoverData) => void; /** whether a row is being asked for */ waits: (k: MoreKey) => boolean }
/** `left`: what a row shows of a list; `drawn`: more came (or none: a row stops waiting). */
export function homeMore(o: { adult: boolean; signal: AbortSignal; left: (k: MoreKey, xs: Anime[]) => Anime[]; drawn: () => void; ask?: (f: SearchFilters, page: number) => Promise<Anime[]> }): HomeMore {
  const key = `discover:more:${o.adult ? 1 : 0}:${al.user()?.id ?? 0}`;
  const ask = o.ask ?? ((f, page) => al.searchBy(f, page, { signal: o.signal, prio: 2, quick: true, have: true }).then((r) => r.media));
  const more: More = hideSeenOn() ? { ...cached<More>(key)?.v } : {}; const asked = new Set<MoreKey>(fresh(key) ? (Object.keys(more) as MoreKey[]) : []); const waiting = new Set<MoreKey>();
  let line: Promise<void> = Promise.resolve();
  const add = (k: MoreKey, xs: Anime[]): Anime[] => { if (!more[k]?.length) return xs; const had = new Set(xs.map((a) => a.id)); return [...xs, ...(more[k] ?? []).filter((a) => !had.has(a.id))]; };
  const run = async (k: MoreKey, first: Anime[]): Promise<void> => {
    if (o.signal.aborted) return;
    const all = await enough(first, (xs) => o.left(k, xs), async (n) => { if (o.signal.aborted) return []; return fit(k, await ask({ ...listOf(k), adult: o.adult }, n)); });
    if (o.signal.aborted) return; waiting.delete(k);
    if (all.length > first.length) { more[k] = all.slice(first.length); keep(key, more); }
    o.drawn();
  };
  return {
    with: (d) => ({ ...d, ...Object.fromEntries(KEYS.map((k) => [k, add(k, d[k])])) }),
    check: (d) => {
      if (!hideSeenOn()) return;
      // (Shows of the stand-in catalogue: AniList's own answer is still to come. A row with no shows at all has no list.)
      for (const k of KEYS) { if (asked.has(k) || !d[k].length || d[k].some((a) => a.mirror) || o.left(k, d[k]).length >= MIN_LEFT) continue; asked.add(k); waiting.add(k); line = line.then(() => run(k, d[k])).catch(() => { waiting.delete(k); }); }
    },
    waits: (k) => waiting.has(k),
  };
}

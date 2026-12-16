// The release calendar's sources, one month at a time: the schedule service's days (the US channels and the streaming
// services, as the week list asks), the user's own series looked up title by title on the catalogue (so a show the
// schedule service does not carry, or months ahead, still shows), AniList's airing schedule for the month, and the
// public English dub schedule. Each answer is kept half an hour.
import { request } from '../http';
import { getSettings } from '../settings';
import * as al from '../anilist';
import { titleOf } from '../views/anime';
import { coverOf } from '../anime/covers';
import { watchlist } from './library';
import { mySeries, myAnimeIds, isMyAnime } from './calendarMine';
import { meta } from './cinemeta';
export { mySeries } from './calendarMine';
import { fromMaze, fromSeries, fromAiring, fromDub, fromTmdbMovies, fromMovieMeta, mergeMovies, mapLimit, monthDays, monthSpan, type CalItem, type MazeEp, type DubEntry, type TmdbMovieRow } from './calendarCore';

const KEEP = 30 * 60_000;
const cache = new Map<string, { at: number; v: unknown }>();
const kept = <T>(k: string): T | undefined => { const c = cache.get(k); return c && Date.now() - c.at < KEEP ? (c.v as T) : undefined; };
const keep = <T>(k: string, v: T): T => { cache.set(k, { at: Date.now(), v }); return v; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A JSON answer; a «too many requests» waits and asks again (twice), as the schedule service asks callers to. */
async function json<T>(url: string): Promise<T> {
  const k = 'u:' + url; const c = kept<T>(k); if (c !== undefined) return c;
  for (let i = 0; ; i++) {
    const r = await request(url, { headers: { Accept: 'application/json' }, timeoutMs: 20_000 });
    if (r.status === 429 && i < 2) { await sleep(1500 * (i + 1)); continue; }
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    return keep(k, JSON.parse(r.body) as T);
  }
}

export type Progress = (done: number, total: number) => void;

/** The schedule service's whole month: two lists a day, three asked at a time; `part` is told as days come in. */
export async function tvMonth(y: number, m: number, part?: (items: CalItem[]) => void, count?: Progress): Promise<CalItem[]> {
  const mine = new Set([...mySeries(), ...watchlist().map((w) => w.id)]);
  const urls = monthDays(y, m).flatMap((d) => [`https://api.tvmaze.com/schedule/web?date=${d}`, `https://api.tvmaze.com/schedule?country=US&date=${d}`]);
  const got: MazeEp[][] = []; let done = 0, failed = 0; count?.(0, urls.length);
  await mapLimit(urls, 3, async (u, i) => { got[i] = await json<MazeEp[]>(u).catch(() => { failed++; return []; }); count?.(++done, urls.length); part?.(fromMaze(got.flat(), mine)); });
  if (failed === urls.length) throw new Error('TVmaze: nothing came back');
  return fromMaze(got.flat(), mine);
}

/** Your own series, each looked up on the catalogue (four at a time), their episodes in the month. */
export async function myTvMonth(y: number, m: number, part?: (items: CalItem[]) => void, count?: Progress): Promise<CalItem[]> {
  const ids = mySeries().slice(0, 80); const out: CalItem[][] = []; let done = 0; count?.(0, ids.length);
  await mapLimit(ids, 4, async (id, i) => { out[i] = await seriesMonth(id, y, m); count?.(++done, ids.length); part?.(out.flat()); });
  return out.flat();
}

/** One series' episodes in the month: the catalogue's list, or — when the catalogue has none for it — the schedule
 *  service's (looked up by its IMDb id), with yours as the mark. */
async function seriesMonth(id: string, y: number, m: number): Promise<CalItem[]> {
  const mm = await meta('series', id).catch(() => null);
  if (mm?.videos?.length) return fromSeries(mm, y, m);
  try {
    const show = await json<{ id: number; name: string; image?: { medium?: string } | null; network?: { name: string } | null; webChannel?: { name: string } | null }>(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(id)}`);
    const eps = await json<MazeEp[]>(`https://api.tvmaze.com/shows/${show.id}/episodes`);
    const { start, end } = monthSpan(y, m);
    return fromMaze(eps.filter((e) => { const at = Date.parse(e?.airstamp ?? ''); return at >= start && at <= end; }).map((e) => ({ ...e, show: { ...show, externals: { imdb: id } } })), new Set([id]));
  } catch { return mm ? fromSeries(mm, y, m) : []; }
}

/** AniList's airing schedule over the month (up to fifteen pages of fifty), adult titles only when allowed. */
export async function animeMonth(y: number, m: number): Promise<CalItem[]> {
  const adult = !!getSettings().animeAdult; const k = `anime:${y}-${m}:${adult ? 1 : 0}`;
  let items = kept<al.AiringItem[]>(k);
  if (!items) { const { start, end } = monthSpan(y, m); items = keep(k, (await al.airing(Math.floor(start / 1000), Math.floor(end / 1000), undefined, adult, 15)).filter((x) => adult || !x.media.isAdult)); }
  return fromAiring(items.map((x) => ({ ...x, media: { ...x.media, cover: coverOf(x.media) } })), ((ids) => (id: number, st?: string) => isMyAnime(ids, id, st))(myAnimeIds()), (mm) => titleOf(mm as al.Anime));
}

export const DUB_FEED = 'https://raw.githubusercontent.com/RockinChaos/AniSchedule/master/raw/dub-schedule.json';
/** The public English dub schedule (one file for every month it knows), the month's episodes. */
export async function dubMonth(y: number, m: number): Promise<CalItem[]> {
  const entries = await json<DubEntry[]>(DUB_FEED);
  const mine = myAnimeIds(); let listed = new Set<number>();
  // (Which dubbed shows are on your list: one short AniList question, only when linked.)
  if (al.user()) { try { listed = new Set((await al.myList()).map((a) => a.id)); } catch { /* not known */ } }
  return fromDub(entries, y, m, (id) => mine.has(id) || listed.has(id), !!getSettings().animeAdult);
}

/* ---------- films ---------- */
const TMDB = 'https://api.themoviedb.org/3';
/** The TMDB key the user entered in Settings (none is built in: without one, only your own films are shown). */
export const tmdbKey = (): string => (getSettings().pluginTmdbKey ?? '').trim();
const pad = (n: number) => String(n).padStart(2, '0');

/** Your watchlist's films whose release date falls in the month, each looked up on the catalogue (four at a time). */
export async function myMovieMonth(y: number, m: number): Promise<CalItem[]> {
  // (A film saved with a year two or more back has nothing left to come out: not asked about.)
  const old = new Date().getFullYear() - 1;
  const ids = watchlist().filter((w) => w.type === 'movie' && /^tt\d+$/.test(w.id) && !(Number(String(w.year ?? '').slice(0, 4)) > 0 && Number(String(w.year).slice(0, 4)) < old)).map((w) => w.id).slice(0, 80);
  const out = await mapLimit(ids, 4, (id) => meta('movie', id).then((mm) => fromMovieMeta(mm, y, m)).catch(() => [] as CalItem[]));
  return out.flat();
}

/** The month's films: TMDB's releases (two pages of the month by popularity, and the upcoming list's in the month) when
 *  a key is set, with your own films; without a key, your own films only. */
export async function movieMonth(y: number, m: number): Promise<CalItem[]> {
  const key = tmdbKey(); const mine = myMovieMonth(y, m);
  if (!key) return mine;
  const first = `${y}-${pad(m + 1)}-01`; const last = `${y}-${pad(m + 1)}-${pad(new Date(y, m + 1, 0).getDate())}`;
  const k = encodeURIComponent(key);
  const disc = (page: number) => `${TMDB}/discover/movie?api_key=${k}&primary_release_date.gte=${first}&primary_release_date.lte=${last}&sort_by=popularity.desc&include_adult=false&with_runtime.gte=30&page=${page}`;
  const pages = await Promise.all([disc(1), disc(2), `${TMDB}/movie/upcoming?api_key=${k}&page=1`].map((u) => json<{ results?: TmdbMovieRow[] }>(u).then((j) => j.results ?? [], () => null)));
  if (pages.every((p) => p === null)) throw new Error('TMDB: nothing came back');
  return mergeMovies(await mine, fromTmdbMovies(pages.flatMap((p) => p ?? []), y, m));
}

/** A TMDB film's IMDb id (its page here is the catalogue's), or null. */
export async function tmdbImdb(id: number): Promise<string | null> {
  const key = tmdbKey(); if (!key) return null;
  try { const j = await json<{ imdb_id?: string | null }>(`${TMDB}/movie/${id}/external_ids?api_key=${encodeURIComponent(key)}`); return j.imdb_id && /^tt\d+$/.test(j.imdb_id) ? j.imdb_id : null; } catch { return null; }
}

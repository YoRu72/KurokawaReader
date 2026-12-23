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
import { mazeDays } from './mazeDay';
import { scaled } from './tvCache';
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
    const r = await request(url, { headers: { Accept: 'application/json' }, timeoutMs: scaled(20_000) });
    if (r.status === 429 && i < 2) { await sleep(scaled(1500 * (i + 1))); continue; }
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    return keep(k, JSON.parse(r.body) as T);
  }
}

export type Progress = (done: number, total: number) => void;
/** What a month's source is asked with. */
export interface MonthOpts { /** The items so far. */ part?: (items: CalItem[]) => void; count?: Progress; /** Told once when some of it did not come (the rest is given). */ lacks?: (why: unknown) => void; /** The month still on screen: asked for no further once it is not. */ live?: () => boolean; signal?: AbortSignal }

/** The schedule service's whole month: two lists a day, three asked at a time; `part` is told as days come in. */
export async function tvMonth(y: number, m: number, o: MonthOpts = {}): Promise<CalItem[]> {
  const mine = new Set([...mySeries(), ...watchlist().map((w) => w.id)]);
  const d = await mazeDays(monthDays(y, m), { live: o.live, count: o.count, part: (x) => o.part?.(fromMaze(x.eps.flat(), mine)) });
  if (d.missing.length) o.lacks?.(d.why); return fromMaze(d.eps.flat(), mine);
}

/** Your own series, each looked up on the catalogue (four at a time), their episodes in the month. */
export async function myTvMonth(y: number, m: number, o: MonthOpts = {}): Promise<CalItem[]> {
  const ids = mySeries().slice(0, 80); const out: CalItem[][] = []; let done = 0; let bad = 0; let why: unknown; o.count?.(0, ids.length);
  await mapLimit(ids, 4, async (id, i) => { if (o.live && !o.live()) return; try { out[i] = await seriesMonth(id, y, m); } catch (e) { bad++; why ??= e; } o.count?.(++done, ids.length); o.part?.(out.flat()); });
  if (bad && bad === ids.length) throw why; if (bad) o.lacks?.(why); return out.flat();
}

/** One series' episodes in the month: the catalogue's list, or — when the catalogue has none for it — the schedule
 *  service's (looked up by its IMDb id), with yours as the mark. */
async function seriesMonth(id: string, y: number, m: number): Promise<CalItem[]> {
  let why: unknown; const mm = await meta('series', id, { keep: false }).catch((e) => { why = e; return null; });
  if (mm?.videos?.length) return fromSeries(mm, y, m);
  try {
    const show = await json<{ id: number; name: string; image?: { medium?: string } | null; network?: { name: string } | null; webChannel?: { name: string } | null }>(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(id)}`);
    const eps = await json<MazeEp[]>(`https://api.tvmaze.com/shows/${show.id}/episodes`);
    const { start, end } = monthSpan(y, m);
    return fromMaze(eps.filter((e) => { const at = Date.parse(e?.airstamp ?? ''); return at >= start && at <= end; }).map((e) => ({ ...e, show: { ...show, externals: { imdb: id } } })), new Set([id]));
  } catch (e) { if (mm) return fromSeries(mm, y, m); if ((e as Error)?.message === 'HTTP 404') return []; throw why ?? e; }
}

/** AniList's airing schedule over the month (up to fifteen pages of fifty), adult titles only when allowed. */
export async function animeMonth(y: number, m: number, o: MonthOpts = {}): Promise<CalItem[]> {
  const adult = !!getSettings().animeAdult; const k = `anime:${y}-${m}:${adult ? 1 : 0}`; const fit = (xs: al.AiringItem[]) => xs.filter((x) => adult || !x.media.isAdult);
  const out = (xs: al.AiringItem[]) => fromAiring(xs.map((x) => ({ ...x, media: { ...x.media, cover: coverOf(x.media) } })), ((ids) => (id: number, st?: string) => isMyAnime(ids, id, st))(myAnimeIds()), (mm) => titleOf(mm as al.Anime));
  let items = kept<al.AiringItem[]>(k);
  if (!items) { const { start, end } = monthSpan(y, m); items = keep(k, fit(await al.airing(Math.floor(start / 1000), Math.floor(end / 1000), { signal: o.signal, part: (xs: al.AiringItem[]) => o.part?.(out(fit(xs))) }, adult, 15))); }
  return out(items);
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
export async function myMovieMonth(y: number, m: number, o: MonthOpts = {}): Promise<CalItem[]> {
  // (A film saved with a year two or more back has nothing left to come out: not asked about.)
  const old = new Date().getFullYear() - 1;
  const ids = watchlist().filter((w) => w.type === 'movie' && /^tt\d+$/.test(w.id) && !(Number(String(w.year ?? '').slice(0, 4)) > 0 && Number(String(w.year).slice(0, 4)) < old)).map((w) => w.id).slice(0, 80);
  let bad = 0; let why: unknown;
  const out = await mapLimit(ids, 4, (id) => (o.live && !o.live() ? Promise.resolve([]) : meta('movie', id, { keep: false }).then((mm) => fromMovieMeta(mm, y, m)).catch((e) => { if ((e as Error)?.message !== 'not found') { bad++; why ??= e; } return [] as CalItem[]; })));
  if (bad && bad === ids.length) throw why; if (bad) o.lacks?.(why); return out.flat();
}

/** The month's films: TMDB's releases (two pages of the month by popularity, and the upcoming list's in the month) when
 *  a key is set, with your own films; without a key, your own films only. */
export async function movieMonth(y: number, m: number, o: MonthOpts = {}): Promise<CalItem[]> {
  const key = tmdbKey(); if (!key) return myMovieMonth(y, m, o);
  const mine = myMovieMonth(y, m, o).catch((e) => { o.lacks?.(e); return [] as CalItem[]; });
  const first = `${y}-${pad(m + 1)}-01`; const last = `${y}-${pad(m + 1)}-${pad(new Date(y, m + 1, 0).getDate())}`;
  const k = encodeURIComponent(key);
  const disc = (page: number) => `${TMDB}/discover/movie?api_key=${k}&primary_release_date.gte=${first}&primary_release_date.lte=${last}&sort_by=popularity.desc&include_adult=false&with_runtime.gte=30&page=${page}`;
  let why: unknown; const pages = await Promise.all([disc(1), disc(2), `${TMDB}/movie/upcoming?api_key=${k}&page=1`].map((u) => json<{ results?: TmdbMovieRow[] }>(u).then((j) => j.results ?? [], (e) => { why ??= e; return null; })));
  if (pages.every((p) => p === null)) { const own = await mine; if (!own.length) throw why; o.lacks?.(why); return own; }
  if (why !== undefined) o.lacks?.(why);
  return mergeMovies(await mine, fromTmdbMovies(pages.flatMap((p) => p ?? []), y, m));
}

/** A TMDB film's IMDb id (its page here is the catalogue's), or null. */
export async function tmdbImdb(id: number): Promise<string | null> {
  const key = tmdbKey(); if (!key) return null;
  try { const j = await json<{ imdb_id?: string | null }>(`${TMDB}/movie/${id}/external_ids?api_key=${encodeURIComponent(key)}`); return j.imdb_id && /^tt\d+$/.test(j.imdb_id) ? j.imdb_id : null; } catch { return null; }
}

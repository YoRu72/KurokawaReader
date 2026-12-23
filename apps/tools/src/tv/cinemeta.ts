// Films and series from the catalogue (the add-on protocol's catalogue, built on tt-id): what is popular, new and best rated —
// by genre or year —, searching, and a title's page (its seasons and episodes with their dates, pictures and
// summaries). Answers are kept a while (tv/tvCache.ts): they change slowly, and the same pages are opened again and again.
import { request } from '../http';
import { ask, peek, scaled } from './tvCache';

export type TvKind = 'movie' | 'series';
export interface TvMeta {
  id: string; type: TvKind; name: string; poster?: string; background?: string; logo?: string; description?: string; year?: string; releaseInfo?: string; /** the release date (ISO), when the catalogue gives it */ released?: string;
  imdbRating?: string; genres: string[]; runtime?: string; cast?: string[]; director?: string[]; country?: string; status?: string; tvdb?: number; tmdb?: number;
  trailer?: string; videos?: TvEpisode[];
  /** An age rating or advisory text, when the data has one; related titles an add-on gives with the title. */ advisory?: string; similar?: TvMeta[];
  /** A title that came from a manifest add-on: the add-on's id and its own type name (for its title data). */
  addon?: string; addonType?: string;
}
/** A title's page address (an add-on's title with its add-on and type, so its page can ask that add-on). */
export const titleHref = (m: { id: string; type: TvKind; addon?: string; addonType?: string }): string => `/tv/${m.type}/${encodeURIComponent(m.id)}${m.addon ? `?a=${encodeURIComponent(m.addon)}&t=${encodeURIComponent(m.addonType ?? m.type)}` : ''}`;
export interface TvEpisode { id: string; season: number; episode: number; name: string; released?: string; thumbnail?: string; overview?: string; /** the episode's own rating (0-10), when the data has it */ rating?: string }
const META = 'https://v3-cinemeta.strem.io'; const CAT = 'https://cinemeta-catalogs.strem.io';
export const GENRES: Record<TvKind, string[]> = {
  movie: ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western'],
  series: ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western', 'Reality-TV', 'Talk-Show', 'Game-Show'],
};
export type Catalog = 'top' | 'year' | 'imdbRating';

const WAIT_MS = 15000; const HALF_HOUR = 30 * 60000;
type Raw = { id?: string; imdb_id?: string; type?: string; name: string; poster?: string; background?: string; logo?: string; description?: string; year?: string | number; releaseInfo?: string; released?: string; imdbRating?: string; genres?: string[]; genre?: string[]; runtime?: string; cast?: string[]; director?: string[] | string; country?: string; status?: string; tvdb_id?: number | string; moviedb_id?: number; trailers?: { source: string; type: string }[]; videos?: { id: string; season: number; episode?: number; number?: number; name?: string; title?: string; released?: string; firstAired?: string; thumbnail?: string; overview?: string; description?: string; rating?: string | number }[]; certification?: string };
const toMeta = (m: Raw, type: TvKind): TvMeta => ({
  id: m.imdb_id || m.id || '', type: (m.type as TvKind) || type, name: m.name, poster: m.poster, background: m.background, logo: m.logo, description: m.description,
  year: m.year ? String(m.year) : undefined, releaseInfo: m.releaseInfo, released: m.released, imdbRating: m.imdbRating, genres: m.genres ?? m.genre ?? [], runtime: m.runtime, cast: m.cast?.slice(0, 12),
  director: Array.isArray(m.director) ? m.director : m.director ? [m.director] : undefined, country: m.country, status: m.status, tvdb: m.tvdb_id ? Number(m.tvdb_id) : undefined, tmdb: m.moviedb_id,
  ...(m.certification ? { advisory: m.certification } : {}),
  trailer: m.trailers?.find((x) => x.type === 'Trailer')?.source ?? m.trailers?.[0]?.source,
  videos: m.videos?.filter((v) => v.season !== undefined).map((v) => ({ id: v.id, season: v.season, episode: v.episode ?? v.number ?? 0, name: v.name ?? v.title ?? '', released: v.released ?? v.firstAired, thumbnail: v.thumbnail, overview: v.overview ?? v.description, ...(v.rating !== undefined && v.rating !== null && String(v.rating) ? { rating: String(v.rating) } : {}) })).sort((a, b) => a.season - b.season || a.episode - b.episode),
});
/** A catalogue page (100 a «skip»): popular, new (by year) or best rated, optionally of one genre or year. */
/*  `got`: how many the page held before what cannot be opened was left out — what the next `skip` counts by —, and `more`:
 *  whether to ask again (a short page is not the end; one with nothing in it is). */
export interface Page { metas: TvMeta[]; more: boolean; got: number }
const catUrl = (type: TvKind, cat: Catalog, genre?: string, skip = 0): string => { const extra = [genre ? `genre=${encodeURIComponent(genre)}` : '', skip ? `skip=${skip}` : ''].filter(Boolean).join('&'); return `${CAT}/${cat}/catalog/${type}/${cat}${extra ? `/${extra}` : ''}.json`; };
export async function catalog(type: TvKind, cat: Catalog, genre?: string, skip = 0): Promise<Page> {
  const read = (x: unknown): Page => { const j = x as { metas?: Raw[]; hasMore?: boolean }; return { metas: (j.metas ?? []).map((m) => toMeta(m, type)).filter((m) => m.id.startsWith('tt')), more: j.hasMore ?? !!j.metas?.length, got: j.metas?.length ?? 0 }; };
  const p = await ask(catUrl(type, cat, genre, skip), { ttl: HALF_HOUR, read, keep: !skip }); return { ...p, metas: p.metas.slice() };
}
/** The first page as it was last time, however long ago — to be painted while `catalog` asks —, or null. */
export async function keptCatalog(type: TvKind, cat: Catalog, genre?: string): Promise<TvMeta[] | null> { return (await peek<Page>(catUrl(type, cat, genre)))?.metas.slice() ?? null; }
/** `part`: painted with the films or the series alone when the other list keeps us waiting; after `LATE_MS` more the
 *  answer is what came. */
const LATE_MS = 5000;
export async function search(q: string, part?: (ms: TvMeta[]) => void): Promise<TvMeta[]> {
  const got: Partial<Record<TvKind, TvMeta[]>> = {};
  // (Films and series together, the better known first: the catalogue orders each list by popularity.)
  const mix = (): TvMeta[] => { const mv = got.movie ?? []; const sr = got.series ?? []; const out: TvMeta[] = []; for (let i = 0; i < Math.max(mv.length, sr.length); i++) { if (sr[i]) out.push(sr[i]); if (mv[i]) out.push(mv[i]); } return out.filter((m) => m.id.startsWith('tt')); };
  let late = 0; let show = 0; let enough: () => void = () => undefined; const waited = new Promise<void>((r) => { enough = r; });
  const both = (['movie', 'series'] as const).map((type) => ask(`${META}/catalog/${type}/top/search=${encodeURIComponent(q.trim())}.json`, { ttl: 10 * 60000, read: (j) => ((j as { metas?: Raw[] }).metas ?? []).map((m) => toMeta(m, type)) }).then((ms) => {
    got[type] = ms; if (!ms.length || late) return; late = window.setTimeout(enough, scaled(LATE_MS)); if (part) show = window.setTimeout(() => { const ms2 = mix(); if (ms2.length) part(ms2); }, scaled(400));
  }));
  await Promise.race([Promise.allSettled(both), waited]); window.clearTimeout(late); window.clearTimeout(show);
  // (One of the two is enough; neither: the reason, not «no results».)
  if (!got.movie && !got.series) await both[0]; return mix();
}
/** A title's page. `keep`: false for one only looked at in passing (a search's results filled in); `part`: painted at once
 *  with the page as it was last time, while it is asked for again. */
export async function meta(type: TvKind, id: string, o: { keep?: boolean; part?: (m: TvMeta) => void } = {}): Promise<TvMeta> {
  const own = (m: TvMeta): TvMeta => ({ ...m, ...(m.videos ? { videos: m.videos.map((v) => ({ ...v })) } : {}) }); const part = o.part;
  const read = (x: unknown): TvMeta => { const j = x as { meta?: Raw }; if (!j.meta) throw new Error('not found'); return toMeta(j.meta, type); };
  return own(await ask(`${META}/meta/${type}/${id}.json`, { ttl: 60 * 60000, read, keep: o.keep !== false, part: part && ((m) => part(own(m))) }));
}
/** A series' seasons (specials, season 0, last). */
export const seasonsOf = (m: TvMeta): number[] => { const s = [...new Set((m.videos ?? []).map((v) => v.season))]; return [...s.filter((x) => x > 0).sort((a, b) => a - b), ...s.filter((x) => x === 0)]; };
export const aired = (v: TvEpisode, now = Date.now()): boolean => !v.released || Date.parse(v.released) <= now;

/** What was typed, made into something the catalogue's title search finds: a tt link or id kept as it is; a file's
 *  name read as one (dots, brackets, quality, «S01E02» left out); a year taken aside (the search finds titles, not
 *  years); «season 2», «part 1» and the like dropped. */
export function cleanQuery(raw: string): { q: string; year?: number; imdb?: string; season?: number } {
  const s0 = raw.trim(); const imdb = /\b(tt\d{6,10})\b/.exec(s0)?.[1]; if (imdb) return { q: s0, imdb };
  let s = s0;
  if (/[._]/.test(s) && !/\s/.test(s)) s = s.replace(/[._]+/g, ' ');
  s = s.replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ').replace(/\b(2160|1080|720|480)p\b.*$/i, ' ').replace(/\b(web[- ]?dl|webrip|bluray|brrip|hdtv|x26[45]|hevc|10bit|remux)\b.*$/i, ' ');
  let season: number | undefined;
  const se = /\bS(\d{1,2})(?:E\d{1,3})?\b/i.exec(s); if (se) { season = Number(se[1]); s = s.slice(0, se.index); }
  const sn = /\b(?:season|series)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/i.exec(s); if (sn) { season = Number(sn[1] ?? sn[2]); s = s.replace(sn[0], ' '); }
  s = s.replace(/\b(?:part|vol(?:ume)?)\.?\s*\d+\b/gi, ' ');
  let year: number | undefined; const y = /[([]?\b(19[2-9]\d|20[0-4]\d)\b[)\]]?\s*$/.exec(s.trim()); if (y && s.trim().length > y[0].length + 1) { year = Number(y[1]); s = s.trim().slice(0, -y[0].length); }
  s = s.replace(/[:\-–—!?,"“”'’]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { q: s || s0, year, season };
}
/** A search that tries harder: the cleaned words first; then, when nothing comes, the words without what ends them
 *  (subtitles, the last word). Titles of the year asked for first. `used`: the words that found them. */
export interface Smart { metas: TvMeta[]; used: string; year?: number; imdb?: string }
export async function searchSmart(raw: string, part?: (r: Smart) => void): Promise<Smart> {
  const c = cleanQuery(raw);
  if (c.imdb) { for (const type of ['movie', 'series'] as const) { try { return { metas: [await meta(type, c.imdb)], used: c.imdb, imdb: c.imdb }; } catch { /* the other kind */ } } return { metas: [], used: c.imdb }; }
  const tries = [c.q]; const words = c.q.split(' ');
  if (words.length > 2) tries.push(words.slice(0, -1).join(' '));
  if (words.length > 3) tries.push(words.slice(0, 3).join(' '));
  for (const q of [...new Set(tries)]) {
    const told = (r: TvMeta[]): Smart => {
      if (c.year) { const y = String(c.year); const of = (m: TvMeta) => ((m.releaseInfo ?? m.year ?? '').startsWith(y) ? 1 : 0); r.sort((a, b) => of(b) - of(a)); }
      return { metas: r, used: q, year: c.year };
    };
    const r = await search(q, part && ((ms) => part(told(ms)))); if (r.length) return told(r);
  }
  return { metas: [], used: c.q, year: c.year };
}
/** The results filled in — genres, rating, year — from each title's page (kept an hour), a few at a time, so they
 *  can be filtered and ordered; `each` told as they come. */
export async function fillIn(ms: TvMeta[], each: (m: TvMeta, i: number) => void, limit = 40): Promise<void> {
  let next = 0; const n = Math.min(ms.length, limit);
  const worker = async () => { while (next < n) { const i = next++; try { const full = await meta(ms[i].type, ms[i].id, { keep: false }); const m = { ...ms[i], genres: full.genres, imdbRating: full.imdbRating ?? ms[i].imdbRating, year: full.year ?? ms[i].year, releaseInfo: ms[i].releaseInfo ?? full.releaseInfo, runtime: full.runtime }; ms[i] = m; each(m, i); } catch { /* left as it was */ } } };
  await Promise.all(Array.from({ length: 6 }, () => worker()));
}

/** The episodes the catalogue has no picture (or title) for filled from a schedule service — free, no key —, found by the tt id;
 *  true when anything was added. Asked once a session for each series — again when it could not be reached. */
type Still = { season: number; number: number | null; name?: string; image?: { medium?: string; original?: string } | null };
const stills = new Map<string, Promise<Still[] | null>>();
async function stillsOf(id: string): Promise<Still[] | null> {
  const get = async (path: string): Promise<unknown> => { const r = await request(`https://api.tvmaze.com/${path}`, { timeoutMs: scaled(WAIT_MS) }); if (r.status === 404) return null; if (r.status !== 200) throw new Error(`HTTP ${r.status}`); return JSON.parse(r.body); };
  const sid = (await get(`lookup/shows?imdb=${encodeURIComponent(id)}`) as { id?: number } | null)?.id; return sid ? await get(`shows/${sid}/episodes`) as Still[] | null : null;
}
export async function fillStills(m: TvMeta): Promise<boolean> {
  const vids = m.videos ?? []; if (m.type !== 'series' || !vids.some((v) => !v.thumbnail)) return false;
  if (!stills.has(m.id)) stills.set(m.id, stillsOf(m.id).catch(() => { stills.delete(m.id); return null; }));
  const eps = await stills.get(m.id)!; if (!eps) return false;
  const at = new Map(eps.filter((e) => e.number !== null).map((e) => [`${e.season}:${e.number}`, e])); let added = false;
  for (const v of vids) { const e = at.get(`${v.season}:${v.episode}`); if (!e) continue; if (!v.thumbnail && e.image) { v.thumbnail = e.image.medium ?? e.image.original; if (v.thumbnail) added = true; } if (!v.name && e.name) { v.name = e.name; added = true; } }
  return added;
}

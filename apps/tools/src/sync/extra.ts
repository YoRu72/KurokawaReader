// Trakt and Simkl beyond the sync: comments, the profile's own ratings, the home rows (recommendations, the calendar,
// the watchlist, trending, lists by status), the anticipated and premiere lists, the Simkl community score and the
// profile's Simkl numbers. Loaded only when a page asks (never at start). Every call goes through net.ts (the account,
// renewal, waits); the public ones need only the application's client id the user entered (no key in the app). Nothing
// here is written to a log. The readers are pure and exported for tests/trackextra.cjs.
import { request } from '../http';
import { call } from './net';
import { creds, tok, signedIn } from './store';
import { trakt } from './trakt';
import { simkl } from './simkl';
import { json, isImdb, type Answer, type Req } from './types';

export type Kind = 'movie' | 'series';
/** A title of a list or a row: by IMDb id where the service gives one; Simkl's anime by its MAL / AniList ids. */
export interface TItem { imdb?: string; type: Kind; name: string; year?: number; poster?: string; mal?: number; anilist?: number; simkl?: number; anime?: boolean; at?: string; season?: number; episode?: number; epTitle?: string; rating?: number; status?: SimklStatus; watched?: number; total?: number }
type Ids = { imdb?: string | null; tmdb?: number | string | null; simkl?: number; simkl_id?: number; mal?: number | string | null; anilist?: number | string | null; kitsu?: number | string | null };
type Node = { title?: string; year?: number | null; ids?: Ids; first_aired?: string; released?: string; poster?: string };

const num = (v: unknown): number | undefined => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined; };
const imdbOf = (ids?: Ids): string | undefined => (isImdb(ids?.imdb) ? ids!.imdb! : undefined);
/** A poster by IMDb id (the open catalogue's picture service); Simkl's own picture otherwise. */
export const posterOf = (imdb?: string, simklPoster?: string): string | undefined =>
  imdb ? `https://images.metahub.space/poster/medium/${imdb}/img` : simklPoster && /^[\w/.-]+$/.test(simklPoster) ? `https://simkl.in/posters/${simklPoster}_m.jpg` : undefined;
const item = (n: Node | undefined, type: Kind, extra: Partial<TItem> = {}): TItem | null => {
  if (!n?.title) return null; const imdb = imdbOf(n.ids); const mal = num(n.ids?.mal); const anilist = num(n.ids?.anilist);
  if (!imdb && !mal && !anilist && !extra.anime) return null;
  return { type, name: String(n.title).slice(0, 200), ...(n.year ? { year: n.year } : {}), ...(imdb ? { imdb } : {}), ...(mal ? { mal } : {}), ...(anilist ? { anilist } : {}), ...(num(n.ids?.simkl ?? n.ids?.simkl_id) ? { simkl: num(n.ids?.simkl ?? n.ids?.simkl_id) } : {}), poster: posterOf(imdb, n.poster), ...extra };
};
const pages = (a: Answer): number => Number(a.headers['x-pagination-page-count'] ?? 1) || 1;

/* ================================================================ Trakt ================================================================ */
export const traktReady = (): boolean => !!creds('trakt').id;
export const traktIn = (): boolean => traktReady() && signedIn('trakt');
const tGet = (path: string, query?: Record<string, string>, auth = false): Promise<Answer> => call(trakt, { method: 'GET', path, ...(query ? { query } : {}), auth });
const tSend = (method: Req['method'], path: string, body?: unknown): Promise<Answer> => call(trakt, { method, path, ...(body !== undefined ? { body } : {}), auth: true });
const tPath = (type: Kind): string => (type === 'movie' ? 'movies' : 'shows');

export interface Comment { id: number; text: string; spoiler: boolean; review: boolean; replies: number; likes: number; at: string; user: string; name: string; rating?: number }
type RawComment = { id?: number; comment?: string; spoiler?: boolean; review?: boolean; replies?: number; likes?: number; created_at?: string; user_stats?: { rating?: number | null }; user?: { username?: string; name?: string | null } };
export function readComments(a: Answer): Comment[] {
  const j = json(a); if (!Array.isArray(j)) return [];
  return (j as RawComment[]).filter((c) => Number.isInteger(c.id) && typeof c.comment === 'string').map((c) => ({
    id: c.id!, text: c.comment!.slice(0, 20000), spoiler: !!c.spoiler, review: !!c.review, replies: Math.max(0, Number(c.replies) || 0), likes: Math.max(0, Number(c.likes) || 0),
    at: String(c.created_at ?? ''), user: String(c.user?.username ?? ''), name: String(c.user?.name || c.user?.username || ''), ...(num(c.user_stats?.rating) ? { rating: num(c.user_stats?.rating) } : {}) }));
}
/** The comments of a film or a show (or one episode), a page of them: sorted «likes» (top) or «newest». */
export async function comments(type: Kind, imdb: string, sort: 'likes' | 'newest' | 'oldest' = 'likes', page = 1, ep?: { season: number; episode: number }): Promise<{ list: Comment[]; more: boolean }> {
  const base = ep ? `/shows/${imdb}/seasons/${ep.season}/episodes/${ep.episode}` : `/${tPath(type)}/${imdb}`;
  const a = await tGet(`${base}/comments/${sort}`, { page: String(page), limit: '10' });
  return { list: readComments(a), more: page < pages(a) };
}
export async function replies(id: number): Promise<Comment[]> { return readComments(await tGet(`/comments/${id}/replies`, { limit: '50' })); }
export async function likeComment(id: number, on: boolean): Promise<void> { await tSend(on ? 'POST' : 'DELETE', `/comments/${id}/like`); }
export async function deleteComment(id: number): Promise<void> { await tSend('DELETE', `/comments/${id}`); }
/** Trakt takes a comment of five words or more (a shorter one it refuses). */
export const words = (s: string): number => s.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export async function postComment(type: Kind, imdb: string, text: string, spoiler: boolean): Promise<Comment | null> {
  const a = await tSend('POST', '/comments', { comment: text, spoiler, [type === 'movie' ? 'movie' : 'show']: { ids: { imdb } } });
  const j = json(a); return readComments({ ...a, body: JSON.stringify(Array.isArray(j) ? j : [j]) })[0] ?? null;
}
export async function postReply(id: number, text: string, spoiler: boolean): Promise<Comment | null> {
  const a = await tSend('POST', `/comments/${id}/replies`, { comment: text, spoiler });
  const j = json(a); return readComments({ ...a, body: JSON.stringify(Array.isArray(j) ? j : [j]) })[0] ?? null;
}
export const myName = (): string => tok('trakt')?.name ?? '';

// The profile's ratings: the whole list of a kind read once (a few minutes kept), looked up by IMDb id.
const rated = new Map<string, { at: number; map: Promise<Map<string, number>> }>();
export function readRatings(a: Answer, type: Kind): Map<string, number> {
  const out = new Map<string, number>(); const j = json(a); if (!Array.isArray(j)) return out;
  for (const x of j as { rating?: number; movie?: Node; show?: Node }[]) { const id = imdbOf((type === 'movie' ? x.movie : x.show)?.ids); const r = num(x.rating); if (id && r && r <= 10) out.set(id, r); }
  return out;
}
export async function traktRating(type: Kind, imdb: string): Promise<number | null> {
  const k = tPath(type); let c = rated.get(k);
  if (!c || Date.now() - c.at > 5 * 60_000) { c = { at: Date.now(), map: tGet(`/sync/ratings/${k}`, undefined, true).then((a) => readRatings(a, type)) }; rated.set(k, c); c.map.catch(() => rated.delete(k)); }
  return (await c.map).get(imdb) ?? null;
}
/** A rating 1–10 given (or, with null, taken back). */
export async function traktRate(type: Kind, imdb: string, n: number | null): Promise<void> {
  const k = tPath(type);
  await tSend('POST', n === null ? '/sync/ratings/remove' : '/sync/ratings', { [k]: [{ ...(n === null ? {} : { rating: Math.max(1, Math.min(10, Math.round(n))) }), ids: { imdb } }] });
  const c = rated.get(k); if (c) void c.map.then((m) => { if (n === null) m.delete(imdb); else m.set(imdb, n); }).catch(() => undefined);
}

export function readTitles(a: Answer, type?: Kind): TItem[] {
  const j = json(a); if (!Array.isArray(j)) return [];
  const out: TItem[] = [];
  for (const x of j as (Node & { type?: string; movie?: Node; show?: Node; listed_at?: string })[]) {
    // (A recommendation is the title itself; a list's or the watchlist's entry holds it under «movie» / «show».)
    const k: Kind = x.movie || x.type === 'movie' ? 'movie' : x.show || x.type === 'show' ? 'series' : type ?? 'series';
    const it = item(x.movie ?? x.show ?? x, k, x.listed_at ? { at: x.listed_at } : {}); if (it?.imdb) out.push(it);
  }
  return out;
}
export async function recommendations(type: Kind): Promise<TItem[]> { return readTitles(await tGet(`/recommendations/${tPath(type)}`, { limit: '40', ignore_collected: 'true' }, true), type); }
export async function traktWatchlist(): Promise<TItem[]> {
  const [m, s] = await Promise.all([tGet('/sync/watchlist/movies', { sort: 'added' }, true), tGet('/sync/watchlist/shows', { sort: 'added' }, true)]);
  return [...readTitles(s, 'series'), ...readTitles(m, 'movie')].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
}
/** The profile's own coming episodes (the shows it watches or keeps on its list), `days` from `from` (YYYY-MM-DD). */
export function readCalendar(a: Answer): TItem[] {
  const j = json(a); if (!Array.isArray(j)) return [];
  const out: TItem[] = [];
  for (const x of j as { first_aired?: string; episode?: { season?: number; number?: number; title?: string }; show?: Node }[]) {
    if (!Number.isInteger(x.episode?.season) || !Number.isInteger(x.episode?.number) || !x.first_aired) continue;
    const it = item(x.show, 'series', { at: x.first_aired, season: x.episode!.season, episode: x.episode!.number, ...(x.episode?.title ? { epTitle: String(x.episode.title).slice(0, 200) } : {}) }); if (it?.imdb) out.push(it);
  }
  return out;
}
export async function myShowsCalendar(from: string, days: number): Promise<TItem[]> { return readCalendar(await tGet(`/calendars/my/shows/${from}/${days}`, undefined, true)); }
/** The most anticipated coming series and films (by how many lists hold them), with their first date. */
export function readAnticipated(a: Answer, type: Kind): TItem[] {
  const j = json(a); if (!Array.isArray(j)) return [];
  const out: TItem[] = [];
  for (const x of j as { movie?: Node; show?: Node }[]) {
    const n = type === 'movie' ? x.movie : x.show; const at = type === 'movie' ? n?.released : n?.first_aired; if (!at) continue;
    const it = item(n, type, { at }); if (it?.imdb) out.push(it);
  }
  return out;
}
export async function anticipated(type: Kind): Promise<TItem[]> { return readAnticipated(await tGet(`/${tPath(type)}/anticipated`, { extended: 'full', limit: '60' }), type); }
/** The profile's own lists on Trakt (not the watchlist). */
export interface TList { id: number; name: string; count: number }
export function readLists(a: Answer): TList[] {
  const j = json(a); if (!Array.isArray(j)) return [];
  return (j as { name?: string; item_count?: number; ids?: { trakt?: number } }[]).filter((l) => Number.isInteger(l.ids?.trakt) && l.name).map((l) => ({ id: l.ids!.trakt!, name: String(l.name).slice(0, 80), count: Number(l.item_count) || 0 }));
}
export async function traktLists(): Promise<TList[]> { return readLists(await tGet('/users/me/lists', undefined, true)); }
export async function traktListItems(id: number): Promise<TItem[]> { return readTitles(await tGet(`/users/me/lists/${id}/items`, undefined, true)); }

/* ================================================================ Simkl ================================================================ */
export type SimklStatus = 'watching' | 'plantowatch' | 'completed' | 'hold' | 'dropped';
export const STATUSES: SimklStatus[] = ['watching', 'plantowatch', 'completed', 'hold', 'dropped'];
export const simklReady = (): boolean => !!creds('simkl').id;
export const simklIn = (): boolean => simklReady() && signedIn('simkl');
const APP = 'kurokawa-tools';
const sGet = (path: string, query?: Record<string, string>, auth = false): Promise<Answer> => call(simkl, { method: 'GET', path, query: { ...(query ?? {}), client_id: creds('simkl').id, 'app-name': APP }, auth });
const sPost = (path: string, body: unknown): Promise<Answer> => call(simkl, { method: 'POST', path, body, auth: true });

/** The community score (0–10, and its votes) of a title by IMDb id, or of an anime by MAL id. */
export function readScore(a: Answer): { rating: number; votes: number } | null {
  const j = json(a) as { simkl?: { rating?: unknown; votes?: unknown } } | null; const r = j?.simkl?.rating;
  return typeof r === 'number' && Number.isFinite(r) && r > 0 ? { rating: Math.round(r * 10) / 10, votes: Math.max(0, Number(j?.simkl?.votes) || 0) } : null;
}
const scores = new Map<string, Promise<{ rating: number; votes: number } | null>>();
export function simklScore(by: { imdb?: string; mal?: number }): Promise<{ rating: number; votes: number } | null> {
  const k = by.imdb ? `imdb:${by.imdb}` : by.mal ? `mal:${by.mal}` : ''; if (!k) return Promise.resolve(null);
  let p = scores.get(k);
  if (!p) { p = sGet('/ratings', { ...(by.imdb ? { imdb: by.imdb } : { mal: String(by.mal) }), fields: 'simkl' }).then(readScore); scores.set(k, p); p.catch(() => scores.delete(k)); }
  return p;
}

/** Everything on the profile's Simkl lists: each title with its status, its rating, how far it is watched. */
export interface SimklAll { items: TItem[]; at: number }
type RawEntry = { status?: string; user_rating?: number | null; watched_episodes_count?: number; total_episodes_count?: number; last_watched_at?: string; added_to_watchlist_at?: string; anime_type?: string; movie?: Node; show?: Node };
export function readAll(a: Answer): TItem[] {
  const j = json(a) as { movies?: RawEntry[]; shows?: RawEntry[]; anime?: RawEntry[] } | null; const out: TItem[] = [];
  if (!j || typeof j !== 'object') return out;
  const one = (e: RawEntry, type: Kind, anime: boolean) => {
    const st = STATUSES.includes(e.status as SimklStatus) ? (e.status as SimklStatus) : undefined; if (!st) return;
    const it = item(type === 'movie' ? e.movie ?? e.show : e.show ?? e.movie, type, { status: st, anime, ...(num(e.user_rating) ? { rating: num(e.user_rating) } : {}), ...(num(e.watched_episodes_count) ? { watched: num(e.watched_episodes_count) } : {}), ...(num(e.total_episodes_count) ? { total: num(e.total_episodes_count) } : {}), at: e.last_watched_at ?? e.added_to_watchlist_at ?? '' });
    if (it) out.push(it);
  };
  for (const e of j.movies ?? []) one(e, 'movie', false);
  for (const e of j.shows ?? []) one(e, 'series', false);
  for (const e of j.anime ?? []) one(e, e.anime_type === 'movie' ? 'movie' : 'series', true);
  return out;
}
let all: { at: number; p: Promise<TItem[]> } | null = null;
export function simklAll(fresh = false): Promise<TItem[]> {
  if (!all || fresh || Date.now() - all.at > 5 * 60_000) { const p = sGet('/sync/all-items/', { extended: 'full' }, true).then(readAll); all = { at: Date.now(), p }; p.catch(() => { if (all?.p === p) all = null; }); }
  return all.p;
}
const same = (x: TItem, by: { imdb?: string; mal?: number; anilist?: number }): boolean => (!!by.imdb && x.imdb === by.imdb) || (!!by.mal && x.mal === by.mal) || (!!by.anilist && x.anilist === by.anilist);
export async function simklEntry(by: { imdb?: string; mal?: number; anilist?: number }): Promise<TItem | null> { return (await simklAll()).find((x) => same(x, by)) ?? null; }
const idsBody = (by: { imdb?: string; mal?: number; anilist?: number }) => ({ ...(by.imdb ? { imdb: by.imdb } : {}), ...(by.mal ? { mal: by.mal } : {}), ...(by.anilist ? { anilist: by.anilist } : {}) });
const bucket = (type: Kind, anime: boolean): string => (type === 'movie' ? 'movies' : anime ? 'anime' : 'shows');
/** The title put on a list (or, with null, taken off every list — its watched marks there too, as Simkl does it). */
export async function setSimklStatus(by: { imdb?: string; mal?: number; anilist?: number }, type: Kind, anime: boolean, status: SimklStatus | null): Promise<void> {
  // (Lists take an anime under «shows» by its own ids; only ratings and history have an «anime» bucket.)
  const b = type === 'movie' ? 'movies' : 'shows';
  await sPost(status ? '/sync/add-to-list' : '/sync/history/remove', { [b]: [{ ...(status ? { to: status } : {}), ids: idsBody(by) }] });
  void all?.p.then((l) => { const x = l.find((y) => same(y, by)); if (x && status) x.status = status; else if (x) l.splice(l.indexOf(x), 1); else if (status) l.push({ ...idsBody(by), type, name: '', status, anime }); }).catch(() => undefined);
}
export async function simklRate(by: { imdb?: string; mal?: number; anilist?: number }, type: Kind, anime: boolean, n: number | null): Promise<void> {
  const b = bucket(type, anime);
  await sPost(n === null ? '/sync/ratings/remove' : '/sync/ratings', { [b]: [{ ...(n === null ? {} : { rating: Math.max(1, Math.min(10, Math.round(n))) }), ids: idsBody(by) }] });
  void all?.p.then((l) => { const x = l.find((y) => same(y, by)); if (x) { if (n === null) delete x.rating; else x.rating = n; } }).catch(() => undefined);
}
/** An anime episode watched (from the anime section: by its MAL and AniList ids, no IMDb id needed). */
export async function simklAnimeWatched(by: { mal?: number; anilist?: number }, episode: number, at = Date.now()): Promise<void> {
  if (!by.mal && !by.anilist) return;
  // (Simkl places an anime by its own ids and the entry's own episode number — under «anime», with no season: a «shows»
  // entry with seasons is matched by TVDB numbering and misses.)
  await sPost('/sync/history', { anime: [{ ids: idsBody(by), episodes: [{ number: episode, watched_at: new Date(at).toISOString() }] }] });
}

/** The profile's numbers on Simkl, counted from its lists. */
export interface SimklStats { films: number; series: number; anime: number; episodes: number; byStatus: Record<SimklStatus, number> }
export function statsOf(l: TItem[]): SimklStats {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<SimklStatus, number>;
  let films = 0, series = 0, anime = 0, episodes = 0;
  for (const x of l) { if (x.status) byStatus[x.status]++; if (x.status !== 'completed' && x.status !== 'watching') continue; if (x.anime) anime++; else if (x.type === 'movie') films++; else series++; episodes += x.watched ?? 0; }
  return { films, series, anime, episodes, byStatus };
}

/** Anime titles grouped by franchise: the seasons, parts and «final» of one story under one name. */
export function franchiseKey(title: string): string {
  let s = title.trim().toLowerCase().replace(/\s+/g, ' ');
  const pats = [/\s*\((tv|movie|ova)\)$/, /\s*\[(tv|movie|ova)\]$/, /[.°'`:!?,_\-()[\]{}#]+$/, /\s+season\s*\d+$/, /\s+s\d+$/, /\s+\d+(st|nd|rd|th)\s+season$/, /\s+part\s*\d+$/, /\s+cour\s*\d+$/, /\s+(ii|iii|iv|v|vi|vii|viii|ix|x)$/, /\s+\d+(st|nd|rd|th)$/, /\s+\d{4}$/, /\s+final\s+season$/, /\s+the\s+final$/, /\s+final$/, /\s+season$/, /\s+tv$/];
  for (let changed = true; changed;) { changed = false; for (const p of pats) if (p.test(s)) { s = s.replace(p, '').trim(); changed = true; } }
  if (s.includes(':')) s = s.split(':')[0].trim();
  return s.replace(/[^\p{L}\p{N}]/gu, '') || title;
}
export function byFranchise(l: TItem[]): { key: string; name: string; items: TItem[] }[] {
  const m = new Map<string, TItem[]>(); for (const x of l) { const k = franchiseKey(x.name); (m.get(k) ?? m.set(k, []).get(k)!).push(x); }
  return [...m].map(([key, items]) => { items.sort((a, b) => (a.year ?? 0) - (b.year ?? 0)); return { key, name: [...items].sort((a, b) => a.name.length - b.name.length)[0].name, items }; });
}

// ---- Simkl's open data files (its CDN): trending today, and the airing calendar of TV and anime.
const cdn = new Map<string, { at: number; p: Promise<unknown> }>();
function cdnGet(path: string, ttl: number): Promise<unknown> {
  const c = cdn.get(path); if (c && Date.now() - c.at < ttl) return c.p;
  const q = new URLSearchParams({ client_id: creds('simkl').id, 'app-name': APP });
  const p = request(`https://data.simkl.in${path}?${q}`, { headers: { Accept: 'application/json' }, timeoutMs: 30000 }).then((r) => { if (r.status !== 200) throw new Error(`HTTP ${r.status}`); return JSON.parse(r.body) as unknown; });
  cdn.set(path, { at: Date.now(), p }); p.catch(() => cdn.delete(path)); return p;
}
type CdnNode = { title?: string; poster?: string; release_date?: string; anime_type?: string; ids?: Ids & { simkl_id?: number } };
export function readTrending(j: unknown): TItem[] {
  const d = (j && typeof j === 'object' ? j : {}) as { tv?: CdnNode[]; movies?: CdnNode[]; anime?: CdnNode[] };
  const tv = d.tv ?? [], mv = d.movies ?? [], an = d.anime ?? []; const out: TItem[] = [];
  const year = (x: CdnNode) => num(String(x.release_date ?? '').split(/[/-]/).find((p) => p.length === 4));
  const push = (x: CdnNode | undefined, type: Kind, anime = false) => { if (!x) return; const it = item({ title: x.title, year: year(x), ids: x.ids, poster: x.poster }, type, { anime }); if (it && (it.imdb || it.mal)) out.push(it); };
  // (Interleaved as Simkl's own page shows them: a series, a film, an anime.)
  for (let i = 0; i < Math.max(tv.length, mv.length, an.length); i++) { push(tv[i], 'series'); push(mv[i], 'movie'); push(an[i], an[i]?.anime_type === 'movie' ? 'movie' : 'series', true); }
  return out;
}
export async function simklTrending(): Promise<TItem[]> { return readTrending(await cdnGet('/discover/trending/today_100.json', 60 * 60_000)); }
/** Simkl's calendar (version 2: each airing joined to its title's data by Simkl id). */
export function readCdnCalendar(j: unknown, anime = false, type: Kind = 'series'): TItem[] {
  const d = (j && typeof j === 'object' ? j : {}) as { calendar?: { simkl_id?: number; date?: string; episode?: { season?: number; episode?: number } }[]; metadata?: Record<string, CdnNode> };
  if (!Array.isArray(d.calendar) || !d.metadata || typeof d.metadata !== 'object') return [];
  const out: TItem[] = [];
  for (const e of d.calendar) {
    const id = e?.simkl_id; if (!Number.isSafeInteger(id) || !id || id <= 0 || typeof e.date !== 'string' || !Number.isFinite(Date.parse(e.date))) continue;
    const m = d.metadata[String(id)]; if (!m?.title) continue;
    const it = item({ title: m.title, poster: m.poster, ids: { ...(m.ids ?? {}), simkl: id } }, type, { anime, at: e.date, ...(Number.isInteger(e.episode?.season) ? { season: e.episode!.season } : {}), ...(Number.isInteger(e.episode?.episode) ? { episode: e.episode!.episode } : {}) });
    if (it) out.push(it);
  }
  return out;
}
export async function simklCalendar(): Promise<TItem[]> {
  const [tv, an] = await Promise.all([cdnGet('/calendar/v2/tv.json', 30 * 60_000).then((j) => readCdnCalendar(j)).catch(() => []), cdnGet('/calendar/v2/anime.json', 30 * 60_000).then((j) => readCdnCalendar(j, true)).catch(() => [])]);
  return [...tv, ...an].sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!));
}
/** Simkl's coming film releases (its calendar's «movie_release» file). */
export async function simklFilmReleases(): Promise<TItem[]> { return readCdnCalendar(await cdnGet('/calendar/v2/movie_release.json', 30 * 60_000), false, 'movie'); }
/** The calendar's airings of the titles the profile watches or plans to watch on Simkl, from `from` to `to` (ms). */
export function mineOf(cal: TItem[], mine: TItem[], from: number, to: number): TItem[] {
  const want = mine.filter((x) => x.status === 'watching' || x.status === 'plantowatch');
  const ids = new Set(want.flatMap((x) => [x.imdb && `i${x.imdb}`, x.simkl && `s${x.simkl}`, x.mal && `m${x.mal}`].filter(Boolean) as string[]));
  return cal.filter((x) => { const at = Date.parse(x.at ?? ''); return at >= from && at <= to && ((x.imdb && ids.has(`i${x.imdb}`)) || (x.simkl && ids.has(`s${x.simkl}`)) || (x.mal && ids.has(`m${x.mal}`))); });
}

// The home rows made from the film and series database (with the reader's own key): the rows of the day — moods
// that turn with the hour, rows from the genres this profile likes —, each ordered by the profile's taste; the rows of
// titles first made in the languages chosen; and the discovery queue's votes (up or down) that teach that taste.
// Pure where it can be: the taste (affinity) is built from remembered events, weighed by kind and by age.

import { pk } from '../library/profiles';
import { tvKept } from '../library/tagsOut';

export const MOVIE_GENRES: Record<string, number> = { Action: 28, Adventure: 12, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99, Drama: 18, Family: 10751, Fantasy: 14, History: 36, Horror: 27, Mystery: 9648, Romance: 10749, 'Sci-Fi': 878, Thriller: 53, War: 10752, Western: 37 };
// (A series' genres are fewer: TMDB folds some film genres into one.)
const MOVIE_TO_TV: Record<number, number> = { 28: 10759, 12: 10759, 878: 10765, 14: 10765, 10752: 10768, 53: 9648, 27: 9648, 10749: 18, 36: 18, 37: 37 };
export const tvGenreOf = (g: number): number => MOVIE_TO_TV[g] ?? g;
/** A genre id's English name (both kinds), for the taste and the «Because you like» rows. */
export const GENRE_NAME: Record<number, string> = { ...Object.fromEntries(Object.entries(MOVIE_GENRES).map(([k, v]) => [v, k])), 10759: 'Action', 10765: 'Sci-Fi', 10768: 'War', 10762: 'Family', 10764: 'Reality', 10767: 'Talk' };
/** Those without a genre always left out (library/tagsOut.ts). */
export const genresKept = <C extends { genres: number[] }>(cs: C[]): C[] => { const ok = new Set(tvKept(cs.map((c) => ({ c, genres: c.genres.map((g) => GENRE_NAME[g]).filter(Boolean) }))).map((x) => x.c)); return ok.size === cs.length ? cs : cs.filter((c) => ok.has(c)); };

export interface Mood { id: string; genres: number[]; min: number; votes: number; sort: 'popularity.desc' | 'vote_average.desc' }
const G = MOVIE_GENRES;
export const MOODS: Mood[] = [
  { id: 'comfort', genres: [G.Family, G.Comedy, G.Animation], min: 7.2, votes: 1200, sort: 'popularity.desc' },
  { id: 'mindBenders', genres: [G['Sci-Fi'], G.Mystery, G.Thriller], min: 7.4, votes: 1500, sort: 'vote_average.desc' },
  { id: 'afterDark', genres: [G.Horror], min: 6.6, votes: 400, sort: 'popularity.desc' },
  { id: 'dateNight', genres: [G.Romance, G.Comedy], min: 7.0, votes: 700, sort: 'vote_average.desc' },
  { id: 'adrenaline', genres: [G.Action, G.Thriller], min: 6.9, votes: 1200, sort: 'popularity.desc' },
  { id: 'tearjerker', genres: [G.Drama, G.Romance], min: 7.6, votes: 1200, sort: 'vote_average.desc' },
  { id: 'feelGood', genres: [G.Comedy, G.Family], min: 7.0, votes: 1000, sort: 'popularity.desc' },
  { id: 'laugh', genres: [G.Comedy], min: 7.0, votes: 1500, sort: 'popularity.desc' },
  { id: 'heist', genres: [G.Crime, G.Thriller], min: 7.0, votes: 1000, sort: 'popularity.desc' },
  { id: 'space', genres: [G['Sci-Fi']], min: 7.0, votes: 1500, sort: 'vote_average.desc' },
  { id: 'fantasy', genres: [G.Fantasy, G.Adventure], min: 6.9, votes: 1000, sort: 'popularity.desc' },
  { id: 'trueCrime', genres: [G.Crime, G.Documentary], min: 7.0, votes: 100, sort: 'popularity.desc' },
  { id: 'slowBurn', genres: [G.Drama], min: 7.8, votes: 2000, sort: 'vote_average.desc' },
  { id: 'whodunit', genres: [G.Mystery, G.Thriller], min: 7.0, votes: 800, sort: 'popularity.desc' },
  { id: 'epic', genres: [G.Adventure, G.Action], min: 7.2, votes: 2000, sort: 'vote_average.desc' },
  { id: 'history', genres: [G.History, G.Drama], min: 7.2, votes: 600, sort: 'vote_average.desc' },
];
export type Bucket = 'morning' | 'afternoon' | 'evening' | 'late';
const TIME_PREFS: Record<Bucket, string[]> = {
  morning: ['feelGood', 'comfort', 'laugh'], afternoon: ['epic', 'fantasy', 'space', 'history'],
  evening: ['dateNight', 'heist', 'slowBurn', 'whodunit'], late: ['afterDark', 'mindBenders', 'trueCrime', 'adrenaline'],
};
export const bucketFor = (hour: number): Bucket => (hour >= 5 && hour < 12 ? 'morning' : hour < 17 && hour >= 12 ? 'afternoon' : hour >= 17 && hour < 22 ? 'evening' : 'late');
export const dailySeed = (d: Date): number => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const rotate = <T>(a: T[], by: number): T[] => { if (!a.length) return a; const k = ((by % a.length) + a.length) % a.length; return a.slice(k).concat(a.slice(0, k)); };
/** The day's moods: the hour's own first, then the rest of the pool, both turned by the day — the same all day, another tomorrow. */
export function pickMoods(now: Date, count = 3, skip?: string): { bucket: Bucket; moods: Mood[] } {
  const bucket = bucketFor(now.getHours()); const seed = dailySeed(now); const bi = ['morning', 'afternoon', 'evening', 'late'].indexOf(bucket);
  const order = [...rotate(TIME_PREFS[bucket], seed), ...rotate(MOODS.map((m) => m.id), seed + bi * 31)];
  // (A season's mood shown: its everyday kin is not.)
  const out: Mood[] = []; const used = new Set<string>(skip ? [skip] : []);
  for (const id of order) { if (out.length >= count) break; if (used.has(id)) continue; const m = MOODS.find((x) => x.id === id); if (!m) continue; used.add(id); out.push(m); }
  return { bucket, moods: out };
}
/** A season's own mood (Harbor's seasonal rows): the first row of the day while it lasts, standing in for its everyday kin. */
export interface Seasonal { id: string; kin?: string; active: (m: number, d: number) => boolean; genres: number[]; min: number; votes: number; sort: Mood['sort']; recent?: boolean }
export const SEASONALS: Seasonal[] = [
  { id: 'newYear', kin: 'feelGood', active: (m, d) => (m === 11 && d >= 27) || (m === 0 && d <= 4), genres: [G.Comedy, G.Adventure], min: 7.0, votes: 1500, sort: 'popularity.desc' },
  { id: 'valentine', kin: 'dateNight', active: (m, d) => m === 1 && d <= 15, genres: [G.Romance], min: 7.0, votes: 800, sort: 'vote_average.desc' },
  { id: 'spooky', kin: 'afterDark', active: (m) => m === 9, genres: [G.Horror], min: 6.4, votes: 300, sort: 'popularity.desc' },
  { id: 'holiday', kin: 'comfort', active: (m, d) => m === 11 && d <= 26, genres: [G.Family, G.Comedy], min: 6.8, votes: 600, sort: 'popularity.desc' },
  { id: 'summer', kin: 'epic', active: (m) => m >= 5 && m <= 7, genres: [G.Action, G.Adventure, G['Sci-Fi']], min: 6.8, votes: 3000, sort: 'popularity.desc' },
  { id: 'awards', kin: 'slowBurn', active: (m, d) => (m === 0 && d >= 5) || (m === 1 && d >= 16) || (m === 2 && d <= 20), genres: [], min: 7.3, votes: 800, sort: 'vote_average.desc', recent: true },
  { id: 'autumn', kin: 'slowBurn', active: (m) => m === 8 || m === 10, genres: [G.Drama, G.Mystery], min: 7.4, votes: 800, sort: 'vote_average.desc' },
  { id: 'spring', kin: 'feelGood', active: (m, d) => m === 3 || m === 4 || (m === 2 && d >= 21), genres: [G.Comedy, G.Adventure, G.Family], min: 7.0, votes: 800, sort: 'popularity.desc' },
];
export const seasonalOf = (now: Date): Seasonal | undefined => SEASONALS.find((s) => s.active(now.getMonth(), now.getDate()));
/** The discover query of a season's mood (awards season: the best of the last two years, any genre). */
export function seasonalParams(s: Seasonal, kind: 'movie' | 'tv', now: Date): Record<string, string> {
  const p = moodParams({ id: s.id, genres: s.genres, min: s.min, votes: s.votes, sort: s.sort }, kind);
  if (!s.genres.length) delete p.with_genres;
  if (s.recent) p[kind === 'tv' ? 'first_air_date.gte' : 'primary_release_date.gte'] = `${now.getFullYear() - 2}-01-01`;
  return p;
}
/** The rows that close the day's list, one a day in turn (Harbor's rotating anchors), and the always-there «Top rated». */
export type Anchor = 'topRated' | 'hiddenGems' | 'cult' | 'docs';
export const ROTATING: Anchor[] = ['docs', 'hiddenGems', 'cult'];
export const closingAnchor = (now: Date): Anchor => ROTATING[dailySeed(now) % ROTATING.length];
export function anchorParams(a: Anchor, kind: 'movie' | 'tv'): Record<string, string> {
  const tv = kind === 'tv'; const q = (n: number) => String(tv ? Math.round(n / 4) : n); const before = tv ? 'first_air_date.lte' : 'primary_release_date.lte';
  if (a === 'topRated') return { 'vote_average.gte': '8.0', 'vote_count.gte': q(1000), sort_by: 'vote_average.desc' };
  if (a === 'hiddenGems') return { 'vote_average.gte': '7.2', 'vote_count.gte': q(300), 'vote_count.lte': q(3500), sort_by: 'vote_average.desc' };
  if (a === 'cult') return { [before]: '1999-12-31', 'vote_average.gte': '7.4', 'vote_count.gte': q(300), 'vote_count.lte': q(5000), sort_by: 'vote_average.desc' };
  return { with_genres: String(G.Documentary), 'vote_average.gte': '7.5', 'vote_count.gte': q(200), sort_by: 'vote_average.desc' };
}
/** The decade of the day's «Best of» row: drawn by the day, a decade this profile likes drawn more often (Harbor's weighted pick). */
export const DECADES = ['1960s', '1970s', '1980s', '1990s', '2000s', '2010s', '2020s'];
export function pickDecade(a: Affinity, now: Date): string {
  const top = Math.max(0, ...Object.values(a.decades)); const w = DECADES.map((d) => 1 + 3 * (top > 0 ? Math.max(0, a.decades[d] ?? 0) / top : 0));
  let r = (((dailySeed(now) * 9301 + 49297) % 233280) / 233280) * w.reduce((s, x) => s + x, 0);
  for (let i = 0; i < DECADES.length; i++) { r -= w[i]; if (r < 0) return DECADES[i]; }
  return DECADES[DECADES.length - 1];
}
export function decadeParams(d: string, kind: 'movie' | 'tv'): Record<string, string> {
  const from = Number(d.slice(0, 4)); const [gte, lte] = kind === 'tv' ? ['first_air_date.gte', 'first_air_date.lte'] : ['primary_release_date.gte', 'primary_release_date.lte'];
  return { [gte]: `${from}-01-01`, [lte]: `${from + 9}-12-31`, 'vote_average.gte': '7.5', 'vote_count.gte': kind === 'tv' ? '200' : '800', sort_by: 'vote_average.desc' };
}
/** The discover query of a mood, for films or series. */
export function moodParams(m: Mood, kind: 'movie' | 'tv'): Record<string, string> {
  const genres = kind === 'tv' ? [...new Set(m.genres.map(tvGenreOf))] : m.genres;
  return { with_genres: genres.join(','), 'vote_average.gte': String(m.min), 'vote_count.gte': String(kind === 'tv' ? Math.round(m.votes / 4) : m.votes), sort_by: m.sort };
}

// ---- the taste
export type EventKind = 'open' | 'play' | 'watchlist' | 'watched' | 'up' | 'down';
export interface TasteMeta { genres: number[]; language?: string; decade?: string; cast?: number[] }
export interface TasteEvent { kind: EventKind; at: number; key: string; meta: TasteMeta }
export interface Affinity { genres: Record<string, number>; languages: Record<string, number>; decades: Record<string, number>; cast: Record<string, number>; total: number }
const HALF_LIFE = 90 * 86400e3;
const WEIGHT: Record<EventKind, number> = { open: 1, play: 3, watchlist: 4, watched: 6, up: 5, down: -5 };
export function buildAffinity(events: TasteEvent[], now = Date.now()): Affinity {
  const a: Affinity = { genres: {}, languages: {}, decades: {}, cast: {}, total: 0 };
  const bump = (m: Record<string, number>, k: string | number | undefined, w: number) => { if (k === undefined || k === '') return; m[k] = (m[k] ?? 0) + w; };
  for (const e of events) {
    const w = (WEIGHT[e.kind] ?? 1) * Math.exp((-Math.LN2 * Math.max(0, now - e.at)) / HALF_LIFE); if (!w) continue;
    for (const g of e.meta.genres) bump(a.genres, tvGenreOf(g), w);
    for (const c of e.meta.cast ?? []) bump(a.cast, c, w);
    bump(a.languages, e.meta.language, w); bump(a.decades, e.meta.decade, w); a.total++;
  }
  return a;
}
/** How much this profile should like a title: its genres (averaged, so a title with many is not favoured), its decade and language. */
export function tasteScore(m: TasteMeta, a: Affinity): number {
  const avg = (ks: (string | number)[], map: Record<string, number>) => (ks.length ? ks.reduce<number>((s, k) => s + (map[k] ?? 0), 0) / Math.sqrt(ks.length) : 0);
  return 0.8 * avg([...new Set(m.genres.map(tvGenreOf))], a.genres) + 1.0 * avg(m.cast ?? [], a.cast) + 0.4 * (m.decade ? a.decades[m.decade] ?? 0 : 0) + 0.3 * (m.language ? a.languages[m.language] ?? 0 : 0);
}
export const decadeOf = (year?: string): string | undefined => (year && /^\d{4}/.test(year) ? `${year.slice(0, 3)}0s` : undefined);
/** A row ordered by taste, the list's own order (its popularity) breaking ties and still counting: nothing jumps far on one vote. */
export function rankByTaste<T extends { genres: number[]; language?: string; year?: string }>(items: T[], a: Affinity): T[] {
  if (!a.total) return items;
  return items.map((x, i) => ({ x, s: tasteScore({ genres: x.genres, language: x.language, decade: decadeOf(x.year) }, a) - i * 0.15 })).sort((p, q) => q.s - p.s).map((p) => p.x);
}
/** The genres this profile likes most (none liked enough yet: none). */
export function topGenres(a: Affinity, n = 2): number[] {
  return Object.entries(a.genres).filter(([, w]) => w > 2).sort((p, q) => q[1] - p[1]).slice(0, n).map(([g]) => Number(g));
}

// ---- remembered: the events, and the queue's votes
// (Each profile its own taste.)
const EV_ = 'kt.tv.taste'; const VOTES_ = 'kt.tv.votes';
export function events(): TasteEvent[] { try { const v = JSON.parse(localStorage.getItem(pk(EV_)) ?? '[]'); return Array.isArray(v) ? v as TasteEvent[] : []; } catch { return []; } }
export function remember(e: Omit<TasteEvent, 'at'>, now = Date.now()): void {
  const all = events();
  // (An «open» of the same title within the hour counts once; that it is in the watchlist, or was watched, once ever.)
  if (e.kind === 'open' && all.some((x) => x.kind === 'open' && x.key === e.key && now - x.at < 3600e3)) return;
  if ((e.kind === 'watched' || e.kind === 'watchlist') && all.some((x) => x.kind === e.kind && x.key === e.key)) return;
  all.push({ ...e, at: now }); try { localStorage.setItem(pk(EV_), JSON.stringify(all.slice(-400))); } catch { /* full */ }
}
export function votes(): Record<string, 'up' | 'down'> { try { return JSON.parse(localStorage.getItem(pk(VOTES_)) ?? '{}') as Record<string, 'up' | 'down'>; } catch { return {}; } }
export function vote(key: string, v: 'up' | 'down' | null, meta?: TasteMeta): void {
  const all = votes(); if (v) all[key] = v; else delete all[key];
  try { localStorage.setItem(pk(VOTES_), JSON.stringify(all)); } catch { /* full */ }
  if (v && meta) remember({ kind: v, key, meta });
  // (Taken back: its vote's event goes too.)
  if (!v) { const left = events().filter((e) => !(e.key === key && (e.kind === 'up' || e.kind === 'down'))); try { localStorage.setItem(pk(EV_), JSON.stringify(left)); } catch { /* full */ } }
}
/** The original languages of the home rows: the setting, else the app's own language's (none for English). */
export function homeLangs(setting: string[] | undefined, appLang: string): string[] {
  if (setting) return setting.filter((l) => /^[a-z]{2}$/.test(l)).slice(0, 4);
  return appLang === 'en' ? [] : [appLang];
}
export const HOME_LANGS = ['ar', 'ja', 'ko', 'zh', 'hi', 'es', 'fr', 'de', 'it', 'tr', 'pt', 'en'];

// The title page's extras, as plain functions (no page, no storage): the rating line, the content advisory, the
// season rating grid, the random episode, the diff of a known episode list against a new one (release alerts), and
// «Picked for you» (the profile's watched genres against the titles the home already holds). Everything is read from
// what the app already receives; nothing here asks anyone for anything.
import type { TvEpisode, TvMeta } from './cinemeta';

/** A rating as one number with one decimal («7.4»), from a catalogue's own rating (0–10, as a number or text) — null
 *  when it is missing or not a rating. `scale` 100: AniList's mean score (0–100) brought to the same 0–10. */
export function ratingValue(raw: unknown, scale: 10 | 100 = 10): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(',', '.').replace('٫', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const v = scale === 100 ? n / 10 : n; if (v > 10) return null;
  return v.toFixed(1);
}

/** The advisory a title's data holds, as plain text: an age rating («PG-13») or an advisory sentence. Null when the data
 *  has none. Only text of a sane length is taken; markup is dropped. */
export function advisoryOf(raw: Record<string, unknown> | null | undefined): string | null {
  if (!raw) return null;
  for (const k of ['certification', 'contentRating', 'ageRating', 'rated', 'parentalGuide', 'advisory']) {
    const v = raw[k]; const s = typeof v === 'string' ? v : Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : '';
    const c = s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (c && c.length <= 240 && !/^(n\/a|not rated|unrated|none|null|undefined)$/i.test(c)) return c;
  }
  return null;
}

/** «More like this» from a title's own data: related or recommended titles an add-on gives with it (only those that read
 *  as a title: an id, a type and a name). */
export function similarOf(raw: Record<string, unknown> | null | undefined, map: (x: unknown) => TvMeta | null, limit = 12): TvMeta[] {
  if (!raw) return [];
  for (const k of ['similar', 'recommendations', 'related', 'moreLikeThis']) {
    const v = raw[k]; if (!Array.isArray(v)) continue;
    const out: TvMeta[] = []; const seen = new Set<string>();
    for (const x of v.slice(0, 80)) { const m = map(x); if (m && !seen.has(m.id)) { seen.add(m.id); out.push(m); } if (out.length >= limit) break; }
    if (out.length) return out;
  }
  return [];
}

/* ---------- the season rating grid ---------- */
export interface GridCell { episode: number; value: number; step: 0 | 1 | 2 | 3 | 4 }
export interface GridColumn { season: number; cells: Map<number, GridCell> }
export interface GridData { columns: GridColumn[]; rows: number[]; min: number; max: number }
/** One episode's own rating (0–10) when the data gave it, else null. */
export const epRating = (v: { rating?: string | number }): number | null => { const r = ratingValue(v.rating); return r === null ? null : Number(r); };
/** The grid of a series: a column for each season (the specials left out), a row for each episode number, a cell where the
 *  episode has a rating — its step 0–4 of the tonal scale between the lowest and the highest rating. Null when fewer than
 *  two episodes carry a rating (a grid of one cell says nothing). */
export function ratingGrid(videos: TvEpisode[] | undefined): GridData | null {
  const rated = (videos ?? []).filter((v) => v.season > 0 && v.episode > 0).map((v) => ({ v, r: epRating(v) })).filter((x): x is { v: TvEpisode; r: number } => x.r !== null);
  if (rated.length < 2) return null;
  const min = Math.min(...rated.map((x) => x.r)); const max = Math.max(...rated.map((x) => x.r));
  const step = (r: number): GridCell['step'] => (max === min ? 2 : (Math.min(4, Math.floor(((r - min) / (max - min)) * 5)) as GridCell['step']));
  const by = new Map<number, GridColumn>(); const rows = new Set<number>();
  for (const { v, r } of rated) { const c = by.get(v.season) ?? { season: v.season, cells: new Map<number, GridCell>() }; c.cells.set(v.episode, { episode: v.episode, value: r, step: step(r) }); by.set(v.season, c); rows.add(v.episode); }
  return { columns: [...by.values()].sort((a, b) => a.season - b.season), rows: [...rows].sort((a, b) => a - b), min, max };
}

/* ---------- the random episode ---------- */
/** An episode chosen at random among the aired ones the viewer has not seen; when every aired one is seen, among all the
 *  aired ones. Null when none has aired. `rng`: a function giving [0, 1) (a test passes its own). */
export function randomEpisode(eps: TvEpisode[], isSeen: (v: TvEpisode) => boolean, isAired: (v: TvEpisode) => boolean, rng: () => number = Math.random): TvEpisode | null {
  const aired = eps.filter((v) => v.season > 0 && isAired(v)); if (!aired.length) return null;
  const fresh = aired.filter((v) => !isSeen(v)); const pool = fresh.length ? fresh : aired;
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

/* ---------- release alerts ---------- */
/** `at`: when it aired (ms), when the data says. */
export interface AlertEp { key: string; label: string; at?: number }
/** The aired episodes of a series as keys («s:e») with their labels («S2E5»), specials left out, in order. */
export function airedKeys(eps: TvEpisode[] | undefined, isAired: (v: TvEpisode) => boolean): AlertEp[] {
  return (eps ?? []).filter((v) => v.season > 0 && v.episode > 0 && isAired(v)).map((v) => { const at = v.released ? Date.parse(v.released) : NaN; return { key: `${v.season}:${v.episode}`, label: `S${v.season}E${v.episode}`, ...(Number.isFinite(at) ? { at } : {}) }; });
}
/** How long after it aired an episode is still told (a device long offline does not announce last month's). */
export const ALERT_FRESH_MS = 36 * 3600_000;
const seasonOf = (key: string): number => Number(key.split(':')[0]) || 0;
/** What one check of an alert says: the episodes newly aired and still fresh (aired within ALERT_FRESH_MS, and after
 *  the alert was turned on — `since`; an episode with no date counts as fresh), the list to keep, and what to tell —
 *  «season N has started» when seasons are wanted and a fresh one opens a season above every known one, else the
 *  episodes when episodes are wanted, else nothing. */
export function alertNotice(known: string[] | null | undefined, now: AlertEp[], want: { episodes?: boolean; seasons?: boolean; since?: number }, clock = Date.now()): { fresh: AlertEp[]; keep: string[]; tell: 'season' | 'episodes' | null; season?: number } {
  const d = diffEpisodes(known, now);
  const fresh = d.fresh.filter((x) => x.at === undefined || (clock - x.at <= ALERT_FRESH_MS && (!want.since || x.at > want.since)));
  if (!fresh.length) return { fresh, keep: d.keep, tell: null };
  const top = Math.max(0, ...(known ?? []).map(seasonOf));
  const premiere = fresh.find((x) => seasonOf(x.key) > top);
  if (want.seasons !== false && premiere) return { fresh, keep: d.keep, tell: 'season', season: seasonOf(premiere.key) };
  return { fresh, keep: d.keep, tell: want.episodes !== false ? 'episodes' : null };
}
/** What a check finds: the episodes aired that the stored list did not hold (to tell the viewer of), and the list to
 *  store now. With nothing stored yet (the first look) nothing is told — the list is only kept, so turning an alert on
 *  does not announce the whole back catalogue. */
export function diffEpisodes(known: string[] | null | undefined, now: AlertEp[]): { fresh: AlertEp[]; keep: string[] } {
  const keep = now.map((x) => x.key);
  if (!known) return { fresh: [], keep };
  const had = new Set(known);
  return { fresh: now.filter((x) => !had.has(x.key)), keep: [...new Set([...known, ...keep])] };
}

/* ---------- picked for you ---------- */
export interface Taste { genres: string[]; weight?: number }
/** The genres the profile watched, with how much (a title counts once for each of its genres, its weight as given). */
export function tasteOf(watched: Taste[]): Map<string, number> {
  const m = new Map<string, number>(); for (const w of watched) for (const g of new Set(w.genres)) m.set(g, (m.get(g) ?? 0) + (w.weight ?? 1)); return m;
}
/** How many titles with known genres make a history enough to pick from. */
export const PICK_MIN_HISTORY = 3;
/** The titles to show: those not seen or listed already, best first by the share of their genres the profile watches
 *  (a title with none of them is left out), then by rating, then by the order they came in. Empty (the row stays hidden)
 *  until the history holds PICK_MIN_HISTORY titles. */
/** How much each genre picked at the first start (tv/tastePicks.ts) counts: as two watched titles of it. */
export const SEED_WEIGHT = 2;
/** `seeds`: the genres the profile picked; with any, the row does not wait for a history. */
export function pickedForYou(watched: Taste[], candidates: TvMeta[], exclude: Set<string>, limit = 20, seeds: string[] = []): TvMeta[] {
  if (watched.filter((w) => w.genres.length).length < PICK_MIN_HISTORY && !seeds.length) return [];
  const taste = tasteOf(seeds.length ? [...watched, { genres: seeds, weight: SEED_WEIGHT }] : watched); const top = Math.max(1, ...taste.values());
  const scored = candidates.filter((m) => !exclude.has(m.id) && m.genres.length).map((m, i) => {
    const g = [...new Set(m.genres)]; const s = g.reduce((a, x) => a + (taste.get(x) ?? 0) / top, 0) / g.length;
    return { m, s, r: Number(ratingValue(m.imdbRating) ?? 0), i };
  }).filter((x) => x.s > 0);
  scored.sort((a, b) => b.s - a.s || b.r - a.r || a.i - b.i);
  return scored.slice(0, limit).map((x) => x.m);
}

/** Add-on names joined for «Where to watch» (each once, in the order given). */
export const uniqueNames = (names: string[]): string[] => { const seen = new Set<string>(); return names.map((n) => n.trim()).filter((n) => n && !seen.has(n) && !!seen.add(n)); };

/** Trakt's or Simkl's own application values entered in Settings → Sync (sync/store.ts creds). */
export const hasTrackers = (): boolean => { try { return ['trakt', 'simkl'].some((s) => /"id":"[^"]/.test(localStorage.getItem(`kt.sync.secret.${s}`) ?? '')); } catch { return false; } };

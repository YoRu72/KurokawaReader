// Bringing ratings in from elsewhere: an IMDb «Your Ratings» CSV, a Letterboxd export (its ZIP or the ratings.csv in it;
// a film without an IMDb id there is looked up in the catalogue by its title and year), the Trakt or Simkl account the
// profile signed into (Settings → Sync), or an MDBList account by the user's own API key. Everything becomes the app's
// 1–10 score on an IMDb id; what cannot be matched is counted, never guessed.
import type { MyRating, RatedKind } from './store';
import { validScore } from './store';

export type ImportSource = 'imdb' | 'letterboxd' | 'trakt' | 'simkl' | 'mdblist';
export interface Imported { id?: string; type: RatedKind; score: number; title: string; year?: number; review?: string; at?: number; poster?: string }
export class ImportError extends Error { constructor(public code: 'empty' | 'format' | 'zip' | 'auth' | 'key' | 'limit' | 'net' | 'signin') { super(code); } }
const TCONST = /^tt\d{5,10}$/;

/** RFC 4180 rows (quotes, doubled quotes, line breaks inside quotes, a BOM, CRLF). */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input; const rows: string[][] = []; let row: string[] = []; let f = ''; let q = false; let dirty = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c !== '"') { f += c; continue; } if (text[i + 1] === '"') { f += '"'; i++; continue; } q = false; continue; }
    if (c === '"') { q = true; dirty = true; continue; }
    if (c === ',') { row.push(f); f = ''; dirty = true; continue; }
    if (c === '\r') continue;
    if (c === '\n') { if (dirty || f.length || row.length) { row.push(f); rows.push(row); row = []; f = ''; dirty = false; } continue; }
    f += c; dirty = true;
  }
  if (dirty || f.length || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const headerOf = (row: string[] | undefined): Map<string, number> => new Map((row ?? []).map((x, i) => [x.trim().toLowerCase().replace(/\s+/g, ' '), i] as [string, number]));
const col = (hdr: Map<string, number>, ...names: string[]): number => { for (const n of names) { const i = hdr.get(n); if (i !== undefined) return i; } return -1; };
const cell = (row: string[], i: number): string => (i >= 0 && i < row.length ? row[i].trim() : '');
const yearOf = (raw: unknown): number | undefined => { const n = Number(String(raw ?? '').slice(0, 4)); return Number.isInteger(n) && n > 1800 && n < 2200 ? n : undefined; };
const msOf = (raw: unknown): number | undefined => { if (!raw) return undefined; const s = String(raw); const n = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s); return Number.isFinite(n) ? n : undefined; };
/** A score on another scale made the app's 1–10 (rounded, at least 1); 0 for none or one beyond the scale. */
export function toTen(raw: number, scale: 10 | 5 | 100): number { if (!Number.isFinite(raw) || raw <= 0 || raw > scale) return 0; const n = Math.round(raw * (10 / scale)); return Math.max(1, Math.min(10, n)); }

/** IMDb's «Your Ratings» export: Const, Your Rating, Title, Title Type, Year, Date Rated. Episodes, games and podcasts left out. */
export function fromImdbCsv(text: string): Imported[] {
  const rows = parseCsv(text); const hdr = headerOf(rows[0]);
  const ci = col(hdr, 'const'), si = col(hdr, 'your rating', 'you rated'), ti = col(hdr, 'title'), oi = col(hdr, 'original title'), ki = col(hdr, 'title type', 'title_type'), yi = col(hdr, 'year'), di = col(hdr, 'date rated', 'date added', 'created', 'modified');
  if (ci < 0 || si < 0 || ti < 0) throw new ImportError('format');
  const out: Imported[] = [];
  for (const r of rows.slice(1)) {
    const id = cell(r, ci); if (!TCONST.test(id)) continue;
    const score = toTen(Number(cell(r, si)), 10); if (!validScore(score)) continue;
    const kind = cell(r, ki).toLowerCase().replace(/[^a-z]/g, ''); if (/^(tvepisode|episode|tvpilot|videogame|podcastseries|podcastepisode)$/.test(kind)) continue;
    const title = (cell(r, ti) || cell(r, oi)).slice(0, 300); if (!title) continue;
    out.push({ id, type: /^(tvseries|tvminiseries|miniseries)$/.test(kind) ? 'series' : 'movie', score, title, year: yearOf(cell(r, yi)), at: msOf(cell(r, di)) });
  }
  if (!out.length) throw new ImportError('empty');
  return out;
}

/** Letterboxd's ratings.csv: Date, Name, Year, Letterboxd URI, Rating (half stars, 0.5–5); its reviews.csv's text when given. */
export function fromLetterboxdCsv(text: string, reviews?: string): Imported[] {
  const rows = parseCsv(text); const hdr = headerOf(rows[0]);
  const ni = col(hdr, 'name'), ri = col(hdr, 'rating'), yi = col(hdr, 'year'), di = col(hdr, 'date', 'watched date');
  if (ni < 0 || ri < 0) throw new ImportError('format');
  const rev = new Map<string, string>();
  if (reviews) { const rr = parseCsv(reviews); const rh = headerOf(rr[0]); const a = col(rh, 'name'), b = col(rh, 'year'), c = col(rh, 'review'); if (a >= 0 && c >= 0) for (const r of rr.slice(1)) { const v = cell(r, c); if (v) rev.set(`${cell(r, a).toLowerCase()}|${yearOf(cell(r, b)) ?? ''}`, v.slice(0, 4000)); } }
  const out = new Map<string, Imported>();
  for (const r of rows.slice(1)) {
    const title = cell(r, ni).slice(0, 300); const raw = cell(r, ri); if (!title || !/^\d+(\.\d+)?$/.test(raw) || Number(raw) > 5) continue;
    const score = toTen(Number(raw), 5); if (!validScore(score)) continue; const year = yearOf(cell(r, yi)); const k = `${title.toLowerCase()}|${year ?? ''}`;
    out.set(k, { type: 'movie', score, title, year, at: msOf(cell(r, di)), ...(rev.get(k) ? { review: rev.get(k) } : {}) });
  }
  if (!out.size) throw new ImportError('empty');
  return [...out.values()];
}
/** A Letterboxd export as chosen: its ZIP (ratings.csv and reviews.csv inside), or a CSV. */
export async function fromLetterboxdFile(f: Blob): Promise<Imported[]> {
  const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
  if (head[0] !== 0x50 || head[1] !== 0x4b) return fromLetterboxdCsv(await f.text());
  const { zipEntries, zipRead } = await import('../ipa/zip');
  let es; try { es = await zipEntries(f); } catch { throw new ImportError('zip'); }
  const pick = (n: string) => es.find((e) => e.name.replace(/^.*\//, '').toLowerCase() === n);
  const ra = pick('ratings.csv'); if (!ra) throw new ImportError('zip');
  const dec = new TextDecoder(); const rv = pick('reviews.csv');
  return fromLetterboxdCsv(dec.decode(await zipRead(f, ra)), rv ? dec.decode(await zipRead(f, rv)) : undefined);
}

type Ids = { imdb?: string | null };
type Node = { title?: string | null; year?: number | string | null; ids?: Ids | null };
/** Trakt's /sync/ratings/{movies,shows} rows: rating 1–10, rated_at, the movie or show with its ids. */
export function fromTraktRows(rows: unknown, kind: RatedKind): Imported[] {
  if (!Array.isArray(rows)) return [];
  const out: Imported[] = [];
  for (const x of rows as { rating?: number; rated_at?: string; movie?: Node; show?: Node }[]) {
    const n = kind === 'movie' ? x?.movie : x?.show; const id = n?.ids?.imdb ?? undefined; const score = toTen(Number(x?.rating), 10);
    if (!n?.title || !validScore(score)) continue;
    out.push({ ...(id && TCONST.test(id) ? { id } : {}), type: kind, score, title: String(n.title).slice(0, 300), year: yearOf(n.year), at: msOf(x.rated_at) });
  }
  return out;
}
/** Simkl's /sync/ratings answer: {movies: [...], shows: [...]} with user_rating 1–10 and user_rated_at. */
export function fromSimkl(j: unknown): Imported[] {
  const o = j as { movies?: unknown[]; shows?: unknown[] } | null; const out: Imported[] = [];
  for (const [k, kind] of [['movies', 'movie'], ['shows', 'series']] as const) for (const x of (o?.[k] ?? []) as { user_rating?: number | string; user_rated_at?: string; movie?: Node; show?: Node }[]) {
    const n = x?.movie ?? x?.show; const id = n?.ids?.imdb ?? undefined; const score = toTen(Number(x?.user_rating), 10);
    if (!n?.title || !validScore(score)) continue;
    out.push({ ...(id && TCONST.test(id) ? { id } : {}), type: kind, score, title: String(n.title).slice(0, 300), year: yearOf(n.year), at: msOf(x.user_rated_at) });
  }
  return out;
}
/** MDBList's /sync/ratings page: {movies, shows} rows with rating (1–10), rated_at and ids. */
export function fromMdblist(j: unknown): Imported[] {
  const o = j as { movies?: unknown[]; shows?: unknown[] } | null; const out: Imported[] = [];
  for (const [k, kind] of [['movies', 'movie'], ['shows', 'series']] as const) for (const x of (o?.[k] ?? []) as (Node & { rating?: number | string; rated_at?: string; movie?: Node; show?: Node })[]) {
    const n = x?.movie ?? x?.show ?? x; const id = n?.ids?.imdb ?? x?.ids?.imdb ?? undefined; const score = toTen(Number(x?.rating), 10);
    if (!n?.title || !validScore(score)) continue;
    out.push({ ...(id && TCONST.test(id) ? { id } : {}), type: kind, score, title: String(n.title).slice(0, 300), year: yearOf(n.year), at: msOf(x.rated_at) });
  }
  return out;
}

/** The rows from a signed-in tracking service (Settings → Sync): Trakt pages through, Simkl answers at once. */
export async function fromService(svc: 'trakt' | 'simkl', progress: (n: number) => void = () => undefined): Promise<Imported[]> {
  const [{ DEFS }, { call, SyncError }, { signedIn }] = await Promise.all([import('../sync/run'), import('../sync/net'), import('../sync/store')]);
  if (!signedIn(svc)) throw new ImportError('signin');
  const def = DEFS[svc]; const out: Imported[] = [];
  try {
    if (svc === 'trakt') {
      for (const [path, kind] of [['movies', 'movie'], ['shows', 'series']] as const) for (let page = 1; page <= 100; page++) {
        const a = await call(def, { method: 'GET', path: `/sync/ratings/${path}`, query: { page: String(page), limit: '250' }, auth: true });
        const rows = fromTraktRows(JSON.parse(a.body || '[]'), kind); out.push(...rows); progress(out.length);
        const pages = Number(a.headers['x-pagination-page-count'] ?? 1); if (page >= pages || !rows.length) break;
      }
    } else {
      for (const path of ['movies', 'shows']) { const a = await call(def, { method: 'GET', path: `/sync/ratings/${path}/1,2,3,4,5,6,7,8,9,10`, auth: true }); out.push(...fromSimkl(JSON.parse(a.body || '{}'))); progress(out.length); }
    }
  } catch (e) { if (e instanceof SyncError) throw new ImportError(e.message === 'auth' || e.message === 'creds' ? 'auth' : 'net'); throw new ImportError('net'); }
  if (!out.length) throw new ImportError('empty');
  return out;
}
/** MDBList by the user's own key (never kept unless they chose to: the caller decides). */
export async function fromMdblistKey(key: string, progress: (n: number) => void = () => undefined): Promise<Imported[]> {
  if (!key.trim()) throw new ImportError('key');
  const { request } = await import('../http'); const out: Imported[] = [];
  for (let page = 0, offset = 0; page < 60; page++) {
    let a; try { a = await request(`https://api.mdblist.com/sync/ratings?${new URLSearchParams({ apikey: key.trim(), offset: String(offset), limit: '1000' })}`, { timeoutMs: 30000 }); } catch { throw new ImportError('net'); }
    if (a.status === 401 || a.status === 403) throw new ImportError('key'); if (a.status === 429) throw new ImportError('limit'); if (a.status !== 200) throw new ImportError('net');
    let j: unknown; try { j = JSON.parse(a.body); } catch { throw new ImportError('net'); }
    const rows = fromMdblist(j); out.push(...rows); progress(out.length); offset += 1000;
    const o = j as { movies?: unknown[]; shows?: unknown[] }; if ((o.movies?.length ?? 0) + (o.shows?.length ?? 0) < 1000) break;
  }
  if (!out.length) throw new ImportError('empty');
  return out;
}

/** Each row given an IMDb id — those without one looked up in the catalogue by title (and year, when the find has one),
 *  a few at a time —; the matched become ratings, the rest are counted. */
export async function resolveAll(list: Imported[], find: (q: string) => Promise<{ id: string; type: RatedKind; name: string; year?: string; releaseInfo?: string; poster?: string }[]>, progress: (done: number) => void = () => undefined): Promise<{ ratings: MyRating[]; missed: number }> {
  const ratings: MyRating[] = []; let missed = 0; let done = 0; const now = Date.now();
  const one = async (x: Imported) => {
    let id = x.id; let poster = x.poster; let type = x.type;
    if (!id) {
      const hits = await find(x.title).catch(() => []); const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
      const pick = hits.find((m) => m.type === x.type && norm(m.name) === norm(x.title) && (!x.year || Math.abs((yearOf(m.year ?? m.releaseInfo) ?? x.year) - x.year) <= 1))
        ?? (x.year ? hits.find((m) => m.type === x.type && yearOf(m.year ?? m.releaseInfo) === x.year && norm(m.name).includes(norm(x.title))) : undefined);
      if (pick) { id = pick.id; poster ??= pick.poster; type = pick.type; }
    }
    if (id) ratings.push({ id, type, score: x.score, title: x.title, ...(poster ? { poster } : {}), ...(x.year ? { year: String(x.year) } : {}), ...(x.review ? { review: x.review } : {}), at: x.at ?? now }); else missed++;
    progress(++done);
  };
  const queue = [...list]; await Promise.all(Array.from({ length: 4 }, async () => { for (let x = queue.shift(); x; x = queue.shift()) await one(x); }));
  return { ratings, missed };
}

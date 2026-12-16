// The profile's own star ratings of films and series (1 to 10, kept on the device, per profile: «kt.ratings» through pk),
// each with the title and poster it was rated under, so the list and the cards can show it without asking anyone.
import { pk } from '../library/profiles';

export type RatedKind = 'movie' | 'series';
export interface MyRating { /** the title's IMDb id */ id: string; type: RatedKind; score: number; title: string; poster?: string; year?: string; review?: string; at: number }
export const MIN_SCORE = 1; export const MAX_SCORE = 10;
export const validScore = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= MIN_SCORE && n <= MAX_SCORE;
const KEY = (): string => pk('kt.ratings');
const EV = 'kt-ratings';

function coerce(x: unknown): MyRating | null {
  const e = x as Partial<MyRating> | null; if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !validScore(e.score)) return null;
  return { id: e.id, type: e.type === 'series' ? 'series' : 'movie', score: e.score, title: typeof e.title === 'string' ? e.title.slice(0, 300) : '', ...(typeof e.poster === 'string' && e.poster ? { poster: e.poster } : {}), ...(typeof e.year === 'string' && e.year ? { year: e.year } : {}), ...(typeof e.review === 'string' && e.review ? { review: e.review.slice(0, 4000) } : {}), at: typeof e.at === 'number' ? e.at : 0 };
}
function read(): Record<string, MyRating> {
  try { const j = JSON.parse(localStorage.getItem(KEY()) ?? '{}') as Record<string, unknown>; const out: Record<string, MyRating> = {}; for (const [k, v] of Object.entries(j ?? {})) { const r = coerce(v); if (r && r.id === k) out[k] = r; } return out; } catch { return {}; }
}
/** Kept; a full storage first drops the posters (they come back from the catalogue), then says it could not. */
function write(m: Record<string, MyRating>): boolean {
  let ok = true;
  try { localStorage.setItem(KEY(), JSON.stringify(m)); } catch {
    try { localStorage.setItem(KEY(), JSON.stringify(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, poster: undefined }])))); } catch { ok = false; }
  }
  try { window.dispatchEvent(new Event(EV)); } catch { /* not a page */ }
  return ok;
}
export const onRatings = (fn: () => void): (() => void) => { window.addEventListener(EV, fn); return () => window.removeEventListener(EV, fn); };
/** Every rating, the newest first. */
export const allRatings = (): MyRating[] => Object.values(read()).sort((a, b) => b.at - a.at);
export const ratingOf = (id: string): MyRating | null => read()[id] ?? null;
export function setRating(r: Omit<MyRating, 'at'> & { at?: number }): boolean { const c = coerce({ ...r, at: r.at ?? Date.now() }); if (!c) return false; const m = read(); m[c.id] = c; return write(m); }
export function removeRating(id: string): void { const m = read(); if (!(id in m)) return; delete m[id]; write(m); }
/** Many at once (an import): each kept unless the one here is newer; how many were added or changed. */
export function mergeRatings(list: MyRating[], o: { overwrite?: boolean } = {}): { added: number; changed: number; kept: number } {
  const m = read(); let added = 0, changed = 0, kept = 0;
  for (const x of list) {
    const c = coerce(x); if (!c) continue; const had = m[c.id];
    if (!had) { m[c.id] = c; added++; continue; }
    if (o.overwrite || (c.at && c.at > had.at)) { if (had.score !== c.score) changed++; else kept++; m[c.id] = { ...had, ...c, poster: c.poster ?? had.poster }; } else kept++;
  }
  write(m); return { added, changed, kept };
}
/** The average and the split by kind (the list's head). */
export function summary(list = allRatings()): { count: number; avg: number; movies: number; series: number } {
  const n = list.length; return { count: n, avg: n ? Math.round((list.reduce((s, r) => s + r.score, 0) / n) * 10) / 10 : 0, movies: list.filter((r) => r.type === 'movie').length, series: list.filter((r) => r.type === 'series').length };
}

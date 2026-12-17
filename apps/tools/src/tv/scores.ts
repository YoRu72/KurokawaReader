// Critics' and audience scores beside the IMDb rating, each from a service the reader gave their own key for in
// Settings → TV & Movies (none is asked without one): OMDb (Rotten Tomatoes critics, Metacritic), MDBList (Letterboxd,
// Rotten Tomatoes audience, Metacritic, Trakt), and RPDB's posters with the scores printed on them. Kept a day.
import { request } from '../http';
import { getSettings } from '../settings';

export interface Scores { rt?: number; rtAudience?: number; metacritic?: number; letterboxd?: number; trakt?: number; certifiedFresh?: boolean }
const KEEP = 24 * 3600e3; const STORE = 'kt.tv.scores';
type Kept = Record<string, { at: number; v: Scores }>;
const read = (): Kept => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Kept; } catch { return {}; } };
const write = (k: Kept) => { const e = Object.entries(k).sort((a, b) => b[1].at - a[1].at).slice(0, 400); try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(e))); } catch { /* full */ } };

const percent = (v?: string): number | undefined => { const m = /(\d+)/.exec(v ?? ''); return m ? Number(m[1]) : undefined; };
type OmdbAnswer = { Response?: string; Error?: string; Ratings?: { Source: string; Value: string }[]; imdbVotes?: string; Metascore?: string };
/** OMDb's answer: the Rotten Tomatoes critics' share and Metacritic's score; «Certified Fresh» as Harbor reckons it (75 % and wide reach). */
export function parseOmdb(j: OmdbAnswer): Scores | null {
  if (j.Response === 'False') return null;
  const rt = percent(j.Ratings?.find((r) => r.Source === 'Rotten Tomatoes')?.Value);
  const mc = percent(j.Ratings?.find((r) => r.Source === 'Metacritic')?.Value) ?? percent(j.Metascore && j.Metascore !== 'N/A' ? j.Metascore : undefined);
  const votes = Number((j.imdbVotes ?? '').replace(/,/g, '')) || 0;
  return { ...(rt !== undefined ? { rt } : {}), ...(mc !== undefined ? { metacritic: mc } : {}), ...(rt !== undefined && rt >= 75 && votes >= 50000 ? { certifiedFresh: true } : {}) };
}
type MdbAnswer = { ratings?: { source?: string; value?: number | null }[] };
export function parseMdblist(j: MdbAnswer): Scores | null {
  if (!Array.isArray(j.ratings)) return null;
  const val = (...src: string[]) => { for (const s of src) { const r = j.ratings!.find((x) => x.source === s); if (typeof r?.value === 'number' && r.value > 0) return r.value; } return undefined; };
  const out: Scores = {}; const set = <K extends keyof Scores>(k: K, v: Scores[K] | undefined) => { if (v !== undefined) out[k] = v; };
  set('letterboxd', val('letterboxd')); set('rtAudience', val('tomatoesaudience', 'audience', 'popcorn')); set('metacritic', val('metacritic')); set('rt', val('tomatoes')); set('trakt', val('trakt'));
  return out;
}
/** Both services' scores together, the critics' from OMDb first where both have one. */
export async function scoresOf(imdb: string, series: boolean, get: typeof request = request): Promise<Scores | null> {
  const s = getSettings(); const omdb = (s.omdbKey ?? '').trim(); const mdb = (s.mdblistKey ?? '').trim(); if (!omdb && !mdb) return null;
  const kept = read(); const had = kept[imdb]; if (had && Date.now() - had.at < KEEP) return had.v;
  const ask = async (url: string) => { try { const r = await get(url); return r.status === 200 ? JSON.parse(r.body) as unknown : null; } catch { return null; } };
  const [o, m] = await Promise.all([
    omdb ? ask(`https://www.omdbapi.com/?i=${encodeURIComponent(imdb)}&apikey=${encodeURIComponent(omdb)}&type=${series ? 'series' : 'movie'}`).then((j) => (j ? parseOmdb(j as OmdbAnswer) : null)) : null,
    mdb ? ask(`https://api.mdblist.com/imdb/${series ? 'show' : 'movie'}/${encodeURIComponent(imdb)}?apikey=${encodeURIComponent(mdb)}`).then((j) => (j ? parseMdblist(j as MdbAnswer) : null)) : null,
  ]);
  if (!o && !m) return null;
  const v: Scores = { ...(m ?? {}), ...(o ?? {}) }; for (const k of Object.keys(v) as (keyof Scores)[]) if (v[k] === undefined) delete v[k];
  kept[imdb] = { at: Date.now(), v }; write(kept); return v;
}
/** RPDB's poster of a title (the scores printed on it), or the poster it had. */
export function rpdbPoster(imdb: string, fallback?: string): string | undefined {
  const key = (getSettings().rpdbKey ?? '').trim(); if (!key || !/^tt\d+$/.test(imdb)) return fallback;
  return `https://api.ratingposterdb.com/${encodeURIComponent(key)}/imdb/poster-default/${imdb}.jpg?fallback=true`;
}
/** A score's band: good, mixed, poor — shown as green, grey and red (never the warm yellow of a «mixed» elsewhere). */
export const band = (v: number, good: number, poor: number): 'good' | 'mid' | 'poor' => (v >= good ? 'good' : v < poor ? 'poor' : 'mid');

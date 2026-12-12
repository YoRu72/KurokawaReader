// The title's original language put before the reader's audio languages (the setting «Original language first»): the
// title's own word for it, Japanese for an anime, else the metadata service (TMDB, the key given in Settings) asked
// by the IMDb id. The remembered track of a title (audioPreset.ts) still wins over both.
import { normLang } from './langPrefs';

type FindHit = { original_language?: unknown };
export type TmdbFindResponse = { movie_results?: FindHit[]; tv_results?: FindHit[] };
export interface OriginalMeta { anilistId?: number; imdbId?: string; originalLanguage?: string; series?: boolean }

const resolved = new Map<string, string>();

/** TMDB says «xx» for titles with no spoken language. */
export function usableOriginalLanguage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const lang = normLang(raw);
  return lang && lang !== 'xx' ? lang : null;
}
export function originalLanguageFromFind(data: TmdbFindResponse | null, series: boolean): string | null {
  if (!data) return null;
  const movie = data.movie_results?.[0]; const tv = data.tv_results?.[0];
  const hit = series ? (tv ?? movie) : (movie ?? tv);
  return usableOriginalLanguage(hit?.original_language);
}
export function originalLanguageForMeta(meta: OriginalMeta): string | null {
  const own = usableOriginalLanguage(meta.originalLanguage);
  if (own) return own;
  if (meta.anilistId) return 'ja';
  return null;
}
export async function resolveOriginalLanguage(meta: OriginalMeta, tmdbKey: string, get: (url: string) => Promise<{ status: number; body: string }>): Promise<string | null> {
  const known = originalLanguageForMeta(meta);
  if (known) return known;
  const tt = meta.imdbId?.split(':')[0];
  if (!tt?.startsWith('tt') || !tmdbKey) return null;
  const cacheKey = `${meta.series ? 'series' : 'movie'}:${tt}`;
  const cached = resolved.get(cacheKey);
  if (cached) return cached;
  try {
    const r = await get(`https://api.themoviedb.org/3/find/${encodeURIComponent(tt)}?external_source=imdb_id&api_key=${encodeURIComponent(tmdbKey)}`);
    if (r.status !== 200) return null;
    const lang = originalLanguageFromFind(JSON.parse(r.body) as TmdbFindResponse, !!meta.series);
    if (lang) resolved.set(cacheKey, lang);
    return lang;
  } catch {
    return null;
  }
}
/** Audio language order: the title's remembered pick, then the original language, then the reader's list. */
export function audioLanguageOrder(preferred: string[], remembered: string | null | undefined, original: string | null | undefined): string[] {
  const head = [remembered, original].filter((l): l is string => !!l);
  return [...head, ...preferred.filter((l) => !head.includes(l))];
}

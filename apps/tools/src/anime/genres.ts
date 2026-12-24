import { t } from '../i18n';
/** A genre's name in the app's language (AniList's own names otherwise); the value sent to AniList stays its English id. */
export function genreName(g: string): string {
  const k = `genre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'dcStudios'); return v && v !== k ? v : g;
}
/** AniList's name of a genre MyAnimeList (the mirror) names otherwise; null: AniList has no such genre, and a search by
 *  it finds nothing at all. */
const MAL_ONLY: Record<string, string | null> = { Suspense: 'Thriller', Erotica: 'Ecchi', 'Award Winning': null, 'Avant Garde': null, 'Boys Love': null, 'Girls Love': null, Gourmet: null };
/** Genres as AniList names them, none twice. */
export const alGenres = (names: string[]): string[] => [...new Set(names.map((g) => (g in MAL_ONLY ? MAL_ONLY[g] : g)).filter((g): g is string => !!g))];

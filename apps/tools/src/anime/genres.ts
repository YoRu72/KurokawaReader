import { t } from '../i18n';
/** A genre's name in the app's language (AniList's own names otherwise); the value sent to AniList stays its English id. */
export function genreName(g: string): string {
  const k = `genre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'dcStudios'); return v && v !== k ? v : g;
}

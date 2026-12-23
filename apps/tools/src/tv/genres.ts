// The genres of films and series: a name in the app's language, and the catalogue's own genre behind another
// catalogue's word for it («Science Fiction», «Sci-Fi & Fantasy»), so that a tap on any of them can be asked.
import { t } from '../i18n';

const SAME: Record<string, string> = {
  'science fiction': 'Sci-Fi', 'sci-fi & fantasy': 'Sci-Fi', 'sci fi': 'Sci-Fi', scifi: 'Sci-Fi', 'action & adventure': 'Action', 'war & politics': 'War', reality: 'Reality-TV', 'reality tv': 'Reality-TV',
  talk: 'Talk-Show', 'talk show': 'Talk-Show', 'game show': 'Game-Show', kids: 'Family', children: 'Family', sports: 'Sport', biopic: 'Biography', historical: 'History', documentaries: 'Documentary', suspense: 'Thriller',
};
/** The catalogue's word for a genre; a genre it has no word for stays as it is. */
export const tvGenre = (g: string): string => SAME[g.trim().toLowerCase()] ?? g.trim();
export function tvGenreName(g: string): string { const k = `tvGenre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'tvFilm'); return v && v !== k ? v : g; }

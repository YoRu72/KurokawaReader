// Where the manga of an anime opens: on its own page in the Manga section when that is added, else on AniList. A novel is
// not read in the app, so it always opens there.
import { getSettings } from '../settings';
import type { Related } from './alDetail';

export const hasManga = (): boolean => (getSettings().addons as string[]).includes('manga');
/** Its page in the Manga section, by its AniList number. */
export const mangaPath = (s: { id: number }): string => `/manga/work/${encodeURIComponent(`al:${s.id}`)}`;
/** The app's own page of what an anime is tied to; null: there is none, its page on AniList then. */
export const mangaHere = (x: Pick<Related, 'id' | 'format'>, has = hasManga()): string | null => (has && (x.format === 'MANGA' || x.format === 'ONE_SHOT') ? mangaPath(x) : null);

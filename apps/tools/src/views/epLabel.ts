// (Its direction its own: in Arabic, a number after «S1 E2 ·» would else be read before it.)
// An episode's short name: «S1 E3» for a series, «Episode 3» for an anime, nothing for a film.
import { t, localDigits } from '../i18n';
export const epLabel = (e: { season?: number; episode?: number; kind?: string }): string => (e.episode === undefined ? '' : e.kind === 'tv' && e.season !== undefined ? `\u2066S${localDigits(e.season)} E${localDigits(e.episode)}\u2069` : t('episodeN', { n: localDigits(e.episode) }));

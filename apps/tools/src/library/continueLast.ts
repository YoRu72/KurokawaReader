// The video left last, taken up again: from the app's held icon («Continue watching») and from the line shown when
// Android had ended the app with a video open. A title's episode opens on its page with the episode in view, as every
// «Continue watching» card does; a video of the phone's own plays on where it was left.
import { history, getPrefs } from '../player/prefs';
import { navigate } from '../router';
import { t, localDigits } from '../i18n';
import { toast } from '../ui/dom';

const base = (k: string): string => { try { return decodeURIComponent(k.split(/[\\/]/).pop()?.split('?')[0] ?? k); } catch { return k; } };
type Left = ReturnType<typeof history>[number];
/** The newest video begun and not finished. */
export function lastLeft(): Left | null {
  const pct = (getPrefs().watchedAt || 90) / 100;
  return history().find((m) => !m.watched && m.pos > 0 && (!m.duration || m.pos < m.duration * pct) && !!(m.anilistId || m.imdbId || m.key.startsWith('/'))) ?? null;
}
export function nameOfLeft(m: Left): string {
  const name = m.show || base(m.key); return m.episode === undefined || !m.show ? name : `\u2068${name}\u2069 · ${m.season !== undefined && m.imdbId ? `S${localDigits(m.season)} E${localDigits(m.episode)}` : t('episodeN', { n: m.episode })}`;
}
export async function continueLast(m = lastLeft()): Promise<void> {
  if (!m) { toast(t('nothingToContinue')); return; }
  if (m.anilistId) { if (m.episode) try { sessionStorage.setItem('kt.anime.focusEp', JSON.stringify({ id: m.anilistId, ep: m.episode })); } catch { /* none */ } navigate(`/anime/${m.anilistId}`); return; }
  if (m.imdbId) { navigate(`/tv/${m.season !== undefined ? 'series' : 'movie'}/${encodeURIComponent(m.imdbId)}${m.season !== undefined ? `?s=${m.season}` : ''}`); return; }
  const { playList } = await import('../views/videosLocal'); await playList([{ path: m.key, name: base(m.key) }], 0);
}
/** After Android ended the app with a video open: one line that offers it again. */
export function offerLeft(): void {
  const m = lastLeft(); if (!m) return;
  toast(nameOfLeft(m), 'info', 9000, { label: t('continueWatching'), run: () => void continueLast(m) });
}

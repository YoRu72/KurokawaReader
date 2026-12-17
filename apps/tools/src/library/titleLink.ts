// «Share as link»: a title as kurokawatools://title/<kind>/<id> (kind: anime, movie or series), and such a link opened
// — from another app, the browser or a second launch — on the title's page. Harbor's harbor://detail/<type>/<id>.
// The id is checked for its form (an AniList number, an IMDb «tt…» or a catalogue id) before anything is opened.
import type { ColItem } from './collections';

export type TitleKind = 'anime' | 'movie' | 'series';
const SCHEME = 'kurokawatools://title/';

/** The link of a title; none for an id that could not be opened again. */
export function shareLinkOf(x: Pick<ColItem, 'kind' | 'id' | 'type'>): string | null {
  const kind: TitleKind = x.kind === 'anime' ? 'anime' : x.type === 'movie' ? 'movie' : 'series';
  return idOk(kind, x.id) ? `${SCHEME}${kind}/${encodeURIComponent(x.id)}` : null;
}
const idOk = (kind: TitleKind, id: string): boolean => (kind === 'anime' ? /^\d{1,9}$/.test(id) : /^[\w.:-]{1,120}$/.test(id));

/** The page a title link opens (#/anime/<id>, #/tv/<type>/<id>), or null for anything else. */
export function parseTitleLink(url: string): { kind: TitleKind; id: string; path: string } | null {
  const u = url.trim(); if (u.slice(0, SCHEME.length).toLowerCase() !== SCHEME) return null;
  const parts = u.slice(SCHEME.length).split(/[?#]/)[0].split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const kind = parts[0].toLowerCase() as TitleKind; let id: string;
  try { id = decodeURIComponent(parts[1]); } catch { return null; }
  if ((kind !== 'anime' && kind !== 'movie' && kind !== 'series') || !idOk(kind, id)) return null;
  return { kind, id, path: kind === 'anime' ? `/anime/${id}` : `/tv/${kind}/${encodeURIComponent(id)}` };
}

/** A title link handed to the app: its page (replacing the place the link came in at); a bad one said so. */
export async function openTitleLink(url: string): Promise<void> {
  const p = parseTitleLink(url);
  const { navigate } = await import('../router');
  if (p) { navigate(p.path, true); return; }
  const [{ toast }, { t }] = await Promise.all([import('../ui/dom'), import('../i18n')]);
  toast(t('cmBadLink'), 'error', 5000);
}

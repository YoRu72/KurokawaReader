// What a profile always leaves out of Anime and of TV & Films: genres and tags, by the names their catalogues give them
// (Manga keeps its own, manga/query.ts). It holds for what is found and suggested — the search, Discover, a season,
// Browse —, never for what the reader put on a list; a search that names the genre itself lifts it for that search.
import { pk } from './profiles';
import { tvGenre } from '../tv/genres';

export interface TagsOut { /** AniList's genres. */ anime: string[]; /** AniList's tags. */ tags: string[]; /** The film catalogue's genres. */ tv: string[] }
export type OutKind = keyof TagsOut;
const KEY = 'kt.tags.out';
const names = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && !!s.trim()))].slice(0, 200) : []);
let from: string | null | undefined; let at: TagsOut = { anime: [], tags: [], tv: [] };
export function tagsOut(): TagsOut {
  let raw: string | null = null; try { raw = localStorage.getItem(pk(KEY)); } catch { /* no storage */ }
  if (raw !== from) { from = raw; let x: Partial<TagsOut> | null = null; try { x = JSON.parse(raw ?? 'null') as Partial<TagsOut> | null; } catch { /* not readable: nothing left out */ } at = { anime: names(x?.anime), tags: names(x?.tags), tv: names(x?.tv) }; }
  return at;
}
export const isOut = (kind: OutKind, name: string): boolean => tagsOut()[kind].includes(name);
export function setOut(kind: OutKind, name: string, on: boolean): void {
  const now = tagsOut(); const next = { ...now, [kind]: on ? [...new Set([...now[kind], name])] : now[kind].filter((x) => x !== name) };
  try { if (next.anime.length || next.tags.length || next.tv.length) localStorage.setItem(pk(KEY), JSON.stringify(next)); else localStorage.removeItem(pk(KEY)); } catch { /* full */ }
}
/** Of what is left out, what still holds for a search that asks for `asked` itself. */
export const heldOut = (kind: OutKind, asked: readonly string[] = []): string[] => tagsOut()[kind].filter((x) => !asked.includes(x));
/** Anime without a genre left out; what is on the reader's list stays. (A list does not say its shows' tags: AniList
 *  leaves those out itself, in a search.) */
export function animeKept<A extends { genres: string[]; entry?: unknown }>(list: A[], asked?: readonly string[]): A[] {
  const no = heldOut('anime', asked); return no.length ? list.filter((a) => a.entry || !a.genres.some((g) => no.includes(g))) : list;
}
/** Films and series without a genre left out. */
export function tvKept<M extends { genres?: string[] }>(list: M[], asked?: readonly string[]): M[] {
  const no = heldOut('tv', asked?.map(tvGenre)); return no.length ? list.filter((m) => !(m.genres ?? []).some((g) => no.includes(tvGenre(g)))) : list;
}

import { emptyQuery, leftOut, toLink, type MangaQuery } from './query';
import { wordOf } from './tagFind';
import { mayName, tagById, type Tag } from './tags';
import type { Work } from './types';

type Tagged = Pick<Work, 'tags' | 'genres'>;
const MOST = 4;
const DULL = (x: Tag): boolean => x.group === 'format' || x.group === 'audience' || x.cat === 'Technical' || x.cat === 'Cast-Main Cast' || x.id === 'adult-cast' || (x.group === 'genre' && !!x.rating);
const guess = (x: Tag): number => (x.group === 'genre' ? 0.3 : x.group === 'more' ? 0.05 : 0.08);
const WEIGHT = 20;

export function tellingTags(w: Tagged, library: readonly Tagged[], o: { adult: boolean; out?: readonly string[] }): string[] {
  const ids = [...new Set(w.tags ?? [])].map((id) => tagById(id)).filter((x): x is Tag => !!x && !x.id.startsWith('~') && !x.spoiler && !x.young && !DULL(x) && mayName(x, o.adult) && !o.out?.includes(x.id)); if (!ids.length) return [];
  const words = new Map<string, string | null>(), idOf = (g: string): string => { let id = words.get(g); if (id === undefined) words.set(g, (id = wordOf(g) ?? null)); return id ?? ''; };
  const n = new Map(ids.map((x) => [x.id, 0])); for (const b of library) for (const id of new Set([...(b.tags ?? []), ...(b.genres ?? []).map(idOf)])) { const had = n.get(id); if (had !== undefined) n.set(id, had + 1); }
  const often = (x: Tag): number => (n.get(x.id)! + WEIGHT * guess(x)) / (library.length + WEIGHT);
  return ids.map((x, i) => ({ id: x.id, i, often: often(x) })).sort((a, b) => a.often - b.often || a.i - b.i).slice(0, MOST).map((x) => x.id);
}
export function likeThis(w: Tagged, library: readonly Tagged[], o: { adult: boolean; out?: readonly string[] }): MangaQuery | null {
  const ids = tellingTags(w, library, { out: leftOut().tags, ...o }); return ids.length ? { ...emptyQuery(), tags: Object.fromEntries(ids.map((id) => [id, 1])), yesMode: 'any' } : null;
}
export const likeAddress = (q: MangaQuery): string => `/manga/search?${toLink(q)}`;

// «Find similar»: a search made from what a work is about. Of its tags the three or four that tell the most: those that few
// works of the reader's own library have, so «Time travel» goes before «Action». A tag that gives the story away is never
// put on the page by it, nor one that only says how a work is drawn or for whom; works for adults lend theirs only while
// they are shown. It is a search like any other: its chips can be taken off one by one.
import { emptyQuery, leftOut, toLink, type MangaQuery } from './query';
import { wordOf } from './tagFind';
import { mayName, tagById, type Tag } from './tags';
import type { Work } from './types';

type Tagged = Pick<Work, 'tags' | 'genres'>;
const MOST = 4;
/** How a work is made, whom it is for, how many of its people are girls: true of it, and no reason to like it. */
const DULL = (x: Tag): boolean => x.group === 'format' || x.group === 'audience' || x.cat === 'Technical' || x.cat === 'Cast-Main Cast' || x.id === 'adult-cast' || (x.group === 'genre' && !!x.rating);
/** How common a tag is taken to be before the library says anything: a genre is on every third work, the rest on few. */
const guess = (x: Tag): number => (x.group === 'genre' ? 0.3 : x.group === 'more' ? 0.05 : 0.08);
const WEIGHT = 20;

/** The tags it would be searched by, the most telling first. `library`: the works the reader has. */
export function tellingTags(w: Tagged, library: readonly Tagged[], o: { adult: boolean; out?: readonly string[] }): string[] {
  const ids = [...new Set(w.tags ?? [])].map((id) => tagById(id)).filter((x): x is Tag => !!x && !x.id.startsWith('~') && !x.spoiler && !x.young && !DULL(x) && mayName(x, o.adult) && !o.out?.includes(x.id)); if (!ids.length) return [];
  // (The library's own list keeps the words of a work's genres and not its tags: library.ts slim.)
  const words = new Map<string, string | null>(), idOf = (g: string): string => { let id = words.get(g); if (id === undefined) words.set(g, (id = wordOf(g) ?? null)); return id ?? ''; };
  const n = new Map(ids.map((x) => [x.id, 0])); for (const b of library) for (const id of new Set([...(b.tags ?? []), ...(b.genres ?? []).map(idOf)])) { const had = n.get(id); if (had !== undefined) n.set(id, had + 1); }
  const often = (x: Tag): number => (n.get(x.id)! + WEIGHT * guess(x)) / (library.length + WEIGHT);
  return ids.map((x, i) => ({ id: x.id, i, often: often(x) })).sort((a, b) => a.often - b.often || a.i - b.i).slice(0, MOST).map((x) => x.id);
}
/** The search for works like it, any of those tags being enough; null when nothing telling is known of it. */
export function likeThis(w: Tagged, library: readonly Tagged[], o: { adult: boolean; out?: readonly string[] }): MangaQuery | null {
  const ids = tellingTags(w, library, { out: leftOut().tags, ...o }); return ids.length ? { ...emptyQuery(), tags: Object.fromEntries(ids.map((id) => [id, 1])), yesMode: 'any' } : null;
}
export const likeAddress = (q: MangaQuery): string => `/manga/search?${toLink(q)}`;

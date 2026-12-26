import { fold } from '../util/arNorm';
import { ownAt, ownIds, tagById } from './tags';
import { catalogueWords, wordsOf } from './tagFind';
import type { Rating } from './types';

const ORDER: readonly Rating[] = ['safe', 'suggestive', 'erotica', 'explicit'];
export const higher = (a: Rating | undefined, b: Rating | undefined): Rating | undefined => (!a ? b : !b ? a : ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);
export const forAdults = (r: Rating | undefined): boolean => r === 'erotica' || r === 'explicit';

const ADULT_GENRE = /^(?:hentai|adults?|adult only|18\s?\+|\+\s?18|r-?18g?|nsfw|erotica|erotic|porn(?:o|ographic)?|smut|pwp|للكبار(?: فقط)?|(?:لل)?بالغين(?: فقط)?|بالغ|ايروتيكي?|ايروتيكيه|هنتاي|اباحي|اباحيه|\+?18|成人(?:向け?|指定|漫画|漫畫|コミック)?|成年(?:向け?|漫画|漫畫|コミック)|エロ(?:漫画|マンガ)?|성인(?:용|물|만화|웹툰)?|19금|dewasa|(?:truyen )?nguoi lon|18 ?tuoi\+?)$/;
const LABEL = /^\s*(?:content |age )?rating\s*[:：]\s*/i;
const MARKED = /(?<!\d)(?:18|19)\s?\+|\+\s?1[89](?!\d)|(?<![a-z])r-?18g?(?![a-z\d])|(?:18|19)\s?[禁금]/;
export function adultWord(w: string): boolean { let v = plain.get(w); if (v === undefined) { const f = fold(w); v = ADULT_GENRE.test(f) || MARKED.test(f); if (plain.size > 20_000) plain.clear(); plain.set(w, v); } return v; }
const plain = new Map<string, boolean>();
const SAID = /(?<![a-z\d])r-?18g?(?![a-z\d])|(?<![\p{L}\d+.~–-])(?:1[89]\+|\+18)(?!\d)|1[89][禁금]|成人(?:向け|指定|漫画)|للكبار فقط/u, marks = new Map<string, boolean>();
export function titleMarked(t: string): boolean {
  let v = marks.get(t); if (v === undefined) { v = SAID.test(fold(t)) || [...t.matchAll(/[[(（【<]\s*([^\])）】>]{2,24}?)\s*[\])）】>]/g)].some((m) => adultWord(m[1])); if (marks.size > 20_000) marks.clear(); marks.set(t, v); } return v;
}
export function ratingOfWords(words: readonly string[] | undefined): Rating | undefined {
  let out: Rating | undefined;
  for (const raw of words ?? []) {
    const w = raw.replace(LABEL, ''); if (adultWord(w)) out = higher(out, 'erotica');
    for (const id of tagById(w) ? [w] : wordsOf(w) ?? []) out = higher(out, id.startsWith('rating:') ? ORDER.find((r) => r === id.slice(7)) : tagById(id)?.rating);
  }
  return out;
}
export function ratingSaid(m: { rating?: string; genres?: readonly string[] }, warning?: string): Rating | undefined {
  const field = ({ everyone: 'safe', teen: 'suggestive', mature: warning === 'mixed' ? undefined : 'suggestive', adults: 'erotica' } as Record<string, Rating | undefined>)[m.rating ?? ''];
  let label: Rating | undefined; for (const raw of m.genres ?? []) for (const id of wordsOf(raw.replace(LABEL, '')) ?? []) if (id.startsWith('rating:')) label = higher(label, ORDER.find((r) => r === id.slice(7))); return higher(field, label);
}
export function sourceRating(m: { rating?: string; genres?: readonly string[] }, warning?: string): Rating | undefined {
  const told = ratingSaid(m, warning), all = higher(told, ratingOfWords(m.genres)); return warning === 'mixed' && !told && !forAdults(all) ? undefined : all;
}
export const adultGenres = (genres: readonly string[] | undefined): boolean => (genres ?? []).some((g) => adultWord(g.replace(LABEL, ''))) || forAdults(ratingOfWords(genres));
export const tagIds = (words: readonly string[] | undefined): string[] => [...new Set((words ?? []).flatMap((w) => (tagById(w) ? [w] : [...(wordsOf(w) ?? [])])).filter((id) => tagById(id)))];

export type Rated = Judged;
export const ratingOf = (w: Rated): Rating | undefined => (forAdults(w.rating) ? w.rating : higher(w.rating, ratingOfWords(w.rating ? w.genres : [...(w.genres ?? []), ...(w.tags ?? [])])));
export const isAdult = (w: Rated): boolean => w.adult === true || forAdults(ratingOf(w)) || (!w.rating && [w.title, w.titles?.[0]?.text].some((t) => !!t && titleMarked(t)));
export const unsure = (w: Rated): boolean => !isAdult(w) && !w.rating && (w.mixed === true || (!!w.sourceRefs?.some((r) => r.mixed) && !w.sourceRefs.some((r) => !r.mixed && !r.adult)));

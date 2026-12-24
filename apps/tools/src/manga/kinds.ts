// Where a comic comes from: the types a reader tells apart, and the languages each stands for. One list for the query, the
// catalogues that are asked (MangaDex and MangaBaka go by the original language), the sources' own words and the proof
// afterwards (fits.ts), so a chip never means one thing here and another there. A form — a long strip, a one-shot, fans'
// work, a novel — is no type but a tag of the format group (tags.ts), whichever word it is asked by.
import { UNKNOWN, langTag } from './lang';
import type { Lang } from './types';

export type HomeType = 'manga' | 'manhwa' | 'manhua' | 'comic' | 'european' | 'latin' | 'indonesian' | 'thai' | 'vietnamese' | 'arabic';
/** 'rest': from anywhere else. 'webtoon': only in old links that ask for one type or another («Korean or a webtoon»); alone
 *  it is the tag long-strip (query.ts). */
export type TypeId = HomeType | 'rest' | 'webtoon';
/** The original languages of each, as lang.ts writes them. */
export const LANGS_OF: Record<HomeType, readonly Lang[]> = {
  manga: ['ja'], manhwa: ['ko'], manhua: ['zh'], comic: ['en'],
  // (Those MangaDex and MangaBaka both take.)
  european: ['fr', 'es', 'it', 'de', 'pl', 'ru', 'uk', 'pt', 'nl', 'sv', 'da', 'no', 'fi', 'cs', 'sk', 'hu', 'ro', 'el', 'bg', 'sr', 'hr', 'sl', 'lt', 'lv', 'et', 'ca', 'eu'],
  latin: ['es-419', 'pt-BR'], indonesian: ['id'], thai: ['th'], vietnamese: ['vi'], arabic: ['ar'],
};
export const HOMES = Object.keys(LANGS_OF) as HomeType[];
/** Those one may ask for, in the order they are offered. */
export const TYPES: readonly TypeId[] = [...HOMES, 'rest'];
/** What «other» meant when only Japan, Korea and China had a type of their own. */
export const OLD_OTHER: readonly TypeId[] = TYPES.filter((t) => !['manga', 'manhwa', 'manhua'].includes(t));
export const langsOf = (t: string): readonly Lang[] => LANGS_OF[t as HomeType] ?? [];
const HOME_OF = new Map(HOMES.flatMap((t) => LANGS_OF[t].map((l) => [l, t] as const)));
/** The type of a work first written in this language; nothing when nobody knows which it was. */
export function typeOfLang(l: Lang | undefined): HomeType | 'rest' | undefined {
  if (!l) return undefined; const k = langTag(l); if (k === UNKNOWN) return undefined; const [base, ...more] = k.split('-');
  // (Spanish and Portuguese with a country that is not Spain or Portugal.)
  if ((base === 'es' || base === 'pt') && more.some((p) => /^(?:[A-Z]{2}|\d{3})$/.test(p) && p !== base.toUpperCase())) return 'latin';
  return HOME_OF.get(k) ?? HOME_OF.get(base) ?? 'rest';
}

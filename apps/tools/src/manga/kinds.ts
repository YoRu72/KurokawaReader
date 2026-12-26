import { UNKNOWN, langTag } from './lang';
import type { Lang } from './types';

export type HomeType = 'manga' | 'manhwa' | 'manhua' | 'comic' | 'european' | 'latin' | 'indonesian' | 'thai' | 'vietnamese' | 'arabic';
export type TypeId = HomeType | 'rest' | 'webtoon';
export const LANGS_OF: Record<HomeType, readonly Lang[]> = {
  manga: ['ja'], manhwa: ['ko'], manhua: ['zh'], comic: ['en'],
  european: ['fr', 'es', 'it', 'de', 'pl', 'ru', 'uk', 'pt', 'nl', 'sv', 'da', 'no', 'fi', 'cs', 'sk', 'hu', 'ro', 'el', 'bg', 'sr', 'hr', 'sl', 'lt', 'lv', 'et', 'ca', 'eu'],
  latin: ['es-419', 'pt-BR'], indonesian: ['id'], thai: ['th'], vietnamese: ['vi'], arabic: ['ar'],
};
export const HOMES = Object.keys(LANGS_OF) as HomeType[];
export const TYPES: readonly TypeId[] = [...HOMES, 'rest'];
export const OLD_OTHER: readonly TypeId[] = TYPES.filter((t) => !['manga', 'manhwa', 'manhua'].includes(t));
export const langsOf = (t: string): readonly Lang[] => LANGS_OF[t as HomeType] ?? [];
const HOME_OF = new Map(HOMES.flatMap((t) => LANGS_OF[t].map((l) => [l, t] as const)));
export function typeOfLang(l: Lang | undefined): HomeType | 'rest' | undefined {
  if (!l) return undefined; const k = langTag(l); if (k === UNKNOWN) return undefined; const [base, ...more] = k.split('-');
  if ((base === 'es' || base === 'pt') && more.some((p) => /^(?:[A-Z]{2}|\d{3})$/.test(p) && p !== base.toUpperCase())) return 'latin';
  return HOME_OF.get(k) ?? HOME_OF.get(base) ?? 'rest';
}

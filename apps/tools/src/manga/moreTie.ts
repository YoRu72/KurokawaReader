// Whether an entry of a database that is asked about one work speaks of that very work. A wrong tie is worse than none: by
// a number that both know, or by its name and who made it and when. A fans' work is never taken for the original, a novel
// never for its comic, nor the series for the one-shot it grew out of.
import type { Net } from '../anilist';
import type { Strings } from '../i18n/en';
import { nameKeys, normTitle, readTitle, sameAuthors, scriptOf } from './titles';
import type { Lang, Work, WorkFacts } from './types';
import { GENERIC } from './works';

export interface Known { w: Work; /** Who made it, in every spelling that is known. */ makers: string[] }
export interface Candidate {
  names: readonly (string | null | undefined)[]; makers: readonly (string | null | undefined)[];
  /** When it began; `sold`: when its first book came out, which may be later. */ year?: number; sold?: number;
  novel?: boolean; fan?: boolean; /** How many volumes or chapters it has. */ volumes?: number; chapters?: number;
}
const set = (l: readonly (string | null | undefined)[]): string[] => [...new Set(l.map((x) => x?.trim()).filter((x): x is string => !!x))];
/** (Its catalogues' other spellings of the makers' names are not on the card: they are read from what each of them said.) */
export const knownOf = (w: Work, facts: readonly WorkFacts[] = []): Known => ({ w, makers: set([...w.authors, ...facts.flatMap((f) => [...f.authors, ...(f.authorsAlt ?? [])])]) });
/** Whether a maker's name is known as it is written at home. */
export const homeMakers = (k: Known): string[] => k.makers.filter((m) => /^(?:cjk|hangul)$/.test(scriptOf(m)));

const nameKey = (t: string): string => { const k = normTitle(readTitle(t).base || t); return k.length > 1 && !GENERIC.has(k) ? k : ''; };
export const nameKeysOf = (l: readonly (string | null | undefined)[]): Set<string> => new Set(set(l).map(nameKey).filter(Boolean));
const shares = (k: Known, c: Candidate): boolean => { const mine = nameKeysOf(k.w.titles.map((t) => t.text)); for (const x of nameKeysOf(c.names)) if (mine.has(x)) return true; return false; };
const who = (k: Known, c: Candidate): ReturnType<typeof sameAuthors> => sameAuthors(k.makers, set(c.makers));
/** What rules it out whatever else is the same. */
export function other(k: Known, c: Candidate): boolean {
  const w = k.w; if ((c.novel !== undefined && c.novel !== (w.format === 'novel')) || !!c.fan !== !!w.doujinshi) return true;
  if (w.format === 'oneshot' && ((c.volumes ?? 0) > 1 || (c.chapters ?? 0) > 3)) return true;
  return !!w.year && ((!!c.year && Math.abs(c.year - w.year) > 1) || (!c.year && !!c.sold && (c.sold < w.year - 1 || c.sold > w.year + 4)));
}
/** They share a number. (Numbers are typed in by people: one whose entry has neither its name nor its maker is a mistake. The
 *  year is not asked: two catalogues may count it from the magazine and from the book.) */
export const byNumber = (k: Known, c: Candidate): boolean => !other(k, { ...c, year: undefined, sold: undefined }) && (shares(k, c) ? who(k, c) !== 'other' || !set(c.makers).length : who(k, c) === 'same');
/** By name: the same maker as well, and a year or a kind that agrees. */
export const byName = (k: Known, c: Candidate): boolean => !other(k, c) && shares(k, c) && who(k, c) === 'same' && ((!!k.w.year && !!(c.year ?? c.sold)) || c.novel !== undefined);
/** The spellings by which two people are one: for a line of names in one string («林田 球、…»). */
export const sameMaker = (a: string, b: string): boolean => nameKeys(a).some((x) => nameKeys(b).includes(x));
/** The keys a voice that was tied says it for. */
export const tieOf = (w: Pick<Work, 'key' | 'ids'>): string[] => [...new Set([...(w.ids.al ? [`al:${w.ids.al}`] : []), ...(w.ids.md ?? []).map((m) => `md:${m}`), ...(w.ids.mb ? [`mb:${w.ids.mb}`] : []), w.key])];
/** Its own names as they are written at home, the best first: what it is looked for by. (One that is written in Latin
 *  letters there too, «BUSTER KEEL!», is said to be that, or its English name is the same.) */
export function homeTitles(k: Known): string[] {
  const o = k.w.origin; if (!o || !/^(?:ja|ko|zh)$/.test(o)) return []; const main = <T extends { kind: string }>(l: readonly T[]): T[] => [...l.filter((t) => t.kind === 'main'), ...l.filter((t) => t.kind !== 'main')];
  const home = main(k.w.titles.filter((t) => [t.lang, ...(t.also ?? [])].some((x) => x?.split('-')[0] === o && !/-Latn$/.test(x)))), english = nameKeysOf(k.w.titles.filter((t) => t.lang === 'en').map((t) => t.text)), latin = k.w.titles.filter((t) => t.kind === 'main' && t.lang === `${o}-Latn` && scriptOf(t.text) === 'latin' && [...nameKeysOf([t.text])].some((x) => english.has(x)));
  const out: string[] = [], seen = new Set<string>(); for (const { text } of [...home.slice(0, 1), ...latin, ...home.slice(1)]) { const n = normTitle(text); if (n && !seen.has(n)) { seen.add(n); out.push(text); } } return out;
}
export const homeTitle = (k: Known): string | undefined => homeTitles(k)[0];

/** What a work still lacks that one of the databases may know (moreVoices.ts). */
export interface Lack { magazine: boolean; house: boolean; days: boolean; maker: boolean; names: Lang[]; story: Lang[] }
export interface MoreCover { /** The database's id, and its name. */ from: string; by: string; volume: string; lang: Lang; small: string; big: string; full: string; adult?: boolean }
/** A database that is asked about a comic from Japan, Korea or China after the others, and stands in a file of its own.
 *  `numbers`: what Wikidata gives as Bangumi's for it. */
export interface Alone {
  id: string; name: string; /** What it is good for, in the settings. */ does: keyof Strings;
  wants(k: Known, l: Lack, numbers: readonly number[]): boolean;
  /** Its answer, read once it is there against what is known of the work by then. */
  ask(k: Known, numbers: readonly number[], net: Net): Promise<(now: Known) => WorkFacts | null>;
  covers?(k: Known, numbers: readonly number[], net?: Net): Promise<Omit<MoreCover, 'from' | 'by'>[]>;
}

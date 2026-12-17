// Anime awards — the Crunchyroll Anime Awards, the Tokyo Anime Award Festival, the Japan Media Arts Festival, the r/anime
// Awards and Animation Kobe — as data shipped with the app (awardsData.json: each award's categories, each with its
// winners by year and title). A show is matched by its titles (English, romaji, the others it is known by), the season or
// part stripped so a later season counts for its franchise; wins far older than the show are not its own.
import DATA from './awardsData.json';

import { SOURCES, type AwardSource } from './awardSources';
export { SOURCES, type AwardSource } from './awardSources';
export interface AwardWin { source: AwardSource; year: number; category: string; categoryName: string; title: string; top: boolean }
export interface AwardCategory { key: string; name: string; top: boolean; winners: { year: number; title: string }[] }
type Raw = Record<AwardSource, Record<string, [string, [number, string][]]>>;
const RAW = DATA as unknown as Raw;

/** Each award's «of the year» categories. */
const TOP: Record<AwardSource, string[]> = { crunchyroll: ['anime_of_the_year'], taaf: ['anime_of_the_year'], jmaf: ['grand_prize'], r_anime: ['anime_of_the_year'], animation_kobe: ['best_film', 'best_tv'] };
export const allSources = (): AwardSource[] => (Object.keys(SOURCES) as AwardSource[]).sort((a, b) => SOURCES[b].prestige - SOURCES[a].prestige);

const STRIP: RegExp[] = [
  /\s*[-:(]?\s*(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Final|Last)\s+(?:Season|Cour|Part|Chapter)\b.*$/i,
  /\s*[-:(]?\s*Season\s+\d+\b.*$/i,
  /\s*[-:(]?\s*S\d+(?:\s|\)|:|$).*/i,
  /\s*[-:(]?\s*(?:Part|Cour|Chapter)\s+\d+\b.*$/i,
  /\s*[-:(]?\s*(?:II|III|IV|V|VI|VII|VIII|IX|X)\b[)\s:-]*$/i,
  /\s+[-:(]*\s*(?:19|20)\d{2}[)\s:]*$/,
];
/** The title without its season, part or year. */
export function stripSuffix(name: string): string { let s = name; for (const rx of STRIP) s = s.replace(rx, ''); return s.replace(/[\s°'."’˚_:-]+$/g, '').trim(); }
/** «Title 2» → «Title» (a sequel's number, 2–20, after letters; not «No. 6» or «Part 3»). */
export function stripSequelNumber(base: string): string {
  const m = /(?<!\S)(\d{1,2})$/.exec(base); if (!m || m.index === undefined) return base;
  const n = Number(m[1]); if (n < 2 || n > 20) return base;
  const head = base.slice(0, m.index).replace(/[\s:.-]+$/, ''); if (!/[A-Za-z]/.test(head)) return base;
  if (/\b(?:No|Vol|Ver|Chapter|Part|Cour|Ep|Episode)\.?$/i.test(head)) return base;
  return head;
}
/** The key a title is matched by: its franchise, lower case, the punctuation and accents gone. */
export const franchiseKey = (title: string): string => stripSequelNumber(stripSuffix(title)).normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

let index: Map<string, AwardWin[]> | null = null;
const order = (a: AwardWin, b: AwardWin): number => (a.top !== b.top ? (a.top ? -1 : 1) : a.year !== b.year ? b.year - a.year : SOURCES[b.source].prestige - SOURCES[a.source].prestige);
function build(): Map<string, AwardWin[]> {
  const out = new Map<string, AwardWin[]>();
  for (const source of Object.keys(RAW) as AwardSource[]) for (const [category, [categoryName, winners]] of Object.entries(RAW[source])) for (const [year, title] of winners) {
    const k = franchiseKey(title); if (!k) continue; const l = out.get(k) ?? []; l.push({ source, year, category, categoryName, title, top: TOP[source].includes(category) }); out.set(k, l);
  }
  for (const l of out.values()) l.sort(order);
  return out;
}
/** A show's wins, by any of its titles; none when every win is from before the show began (another show of that name). */
export function winsOf(titles: (string | undefined | null)[], startYear?: number): AwardWin[] {
  index ??= build();
  for (const tt of titles) {
    if (!tt) continue; const l = index.get(franchiseKey(tt)); if (!l?.length) continue;
    if (startYear && !l.some((w) => w.year >= startYear - 1)) continue;
    return l;
  }
  return [];
}
/** The wins grouped by award, the weightiest award first, each with its «of the year» first, then the newest. */
export function bySource(wins: AwardWin[]): { source: AwardSource; wins: AwardWin[] }[] {
  const m = new Map<AwardSource, AwardWin[]>(); for (const w of wins) (m.get(w.source) ?? m.set(w.source, []).get(w.source)!).push(w);
  return [...m].map(([source, l]) => ({ source, wins: l.sort((a, b) => (a.top !== b.top ? (a.top ? -1 : 1) : b.year - a.year || a.categoryName.localeCompare(b.categoryName))) })).sort((a, b) => SOURCES[b.source].prestige - SOURCES[a.source].prestige);
}
/** One award's categories («of the year» first, then by name) and the years it has winners for, newest first. */
export function awardOf(source: AwardSource): { categories: AwardCategory[]; years: number[] } {
  const years = new Set<number>(); const categories: AwardCategory[] = [];
  for (const [key, [name, winners]] of Object.entries(RAW[source] ?? {})) { const w = winners.map(([year, title]) => ({ year, title })).sort((a, b) => b.year - a.year); w.forEach((x) => years.add(x.year)); categories.push({ key, name, top: TOP[source].includes(key), winners: w }); }
  categories.sort((a, b) => (a.top !== b.top ? (a.top ? -1 : 1) : a.name.localeCompare(b.name)));
  return { categories, years: [...years].sort((a, b) => b - a) };
}

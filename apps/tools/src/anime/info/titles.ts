// Arabic titles kept with the app (arTitles.json, made by scripts/anime-ar-titles.mjs from Wikidata, CC0): AniList's
// number → title. Loaded only where one is shown or searched by; read, never the name a show is saved or filed under.
import DATA from '../arTitles.json';
import { fold } from '../../util/arNorm';

const T = (DATA as unknown as { t: Record<string, string> }).t;
export const arabicTitle = (id: number): string | undefined => T[id];
const plain = (s: string): string => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// (With and without its «ال».)
const bare = (s: string): string => s.replace(/(^| )ال(?=\S{2})/g, '$1');
let names: [number, string][] | null = null;
/** The shows an Arabic title of the table names, the closest first: the same, then beginning with it, then holding it. */
export function idsByArabic(q: string, most = 50): number[] {
  const w = bare(plain(q)); if (w.length < 2 || !/[\u0621-\u064a]/.test(w)) return [];
  names ??= Object.entries(T).map(([id, s]): [number, string] => [Number(id), bare(plain(s))]);
  const rank = (s: string): number => (s === w ? 0 : s.startsWith(`${w} `) ? 1 : s.startsWith(w) ? 2 : ` ${s}`.includes(` ${w}`) ? 3 : 4);
  return names.filter(([, s]) => s.includes(w)).map(([id, s]) => ({ id, r: rank(s), n: s.length })).sort((a, b) => a.r - b.r || a.n - b.n || a.id - b.id).slice(0, most).map((x) => x.id);
}

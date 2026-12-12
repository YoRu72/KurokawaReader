// Which of the looked-up works a video is (pure; ./lookup.ts asks the catalogues).
import type { TitleCard } from './lookup';

/** What a video's file says of itself, for choosing among the cards. */
export interface CardHint { season?: number; episode?: number; year?: number }
const normT = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** The card that fits the words and the file best — not simply the first: the catalogue's first film for a series'
 *  name («Breaking Bad» S01E05 → the film «El Camino») sent every source after the wrong work. The name itself
 *  (all of it, or the file's longer name «The Office US» for «The Office»), a series or an anime when the file has an
 *  episode, a film when it has none, the year; ties keep the order found (anime first). */
export function bestCard(cards: TitleCard[], words: string, hint: CardHint = {}): TitleCard | undefined {
  const n = normT(words); const eps = hint.episode !== undefined || hint.season !== undefined;
  const score = (c: TitleCard) => {
    const names = [c.title, ...c.titles].map(normT).filter(Boolean);
    const name = names.includes(n) ? 6 : names.some((x) => x.length >= 4 && n.length >= 4 && (n.startsWith(x) || x.startsWith(n))) ? 3 : 0;
    const kind = eps ? (c.kind === 'movie' ? -4 : 1) : c.kind === 'movie' ? 1 : 0;
    const year = hint.year && c.year ? (c.year === hint.year ? 2 : Math.abs(c.year - hint.year) <= 1 ? 1 : -1) : 0;
    return name + kind + year;
  };
  return cards.map((c, i) => ({ c, i, s: score(c) })).sort((a, b) => b.s - a.s || a.i - b.i)[0]?.c;
}
/** A file's title without the year a film's name carries («Inception 2010» → «Inception»). */
export const fileTitle = (title: string, year?: number): string => (year ? title.replace(new RegExp(`\\s*[(\\[]?${year}[)\\]]?$`), '').trim() || title : title);

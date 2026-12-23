// How a work that came out in parts is told: «Part 2», «6 parts», a row with its number on a tile, its own name and the
// original one small beneath. Names wrap over up to three lines, so a row's height is measured before it is laid.
import { localDigits, t } from '../../i18n';
import { h } from '../../ui/dom';
import { inParts } from '../../manga/partPlace';
import type { ChapterKey, ChapterRow, Work } from '../../manga/types';

const num = (n: number | string): string => localDigits(String(n));
export const nParts = (n: number): string => (n === 1 ? t('mwPart1') : t('mwParts', { n: num(n) }));
/** «x:1-4»: from where to where one file goes. */
export const packOf = (key: ChapterKey): [number, number] | null => { const m = /^x:(?:v[^/]+\/)?(\d+)-(\d+)$/.exec(key); return m ? [Number(m[1]), Number(m[2])] : null; };
/** How many of the parts are there to read, one book of several counted as those. */
export const partsHere = (rows: readonly ChapterRow[]): number => { const s = new Set<number>(); for (const r of rows) { const p = packOf(r.key) ?? (r.number === null ? null : [Math.floor(r.number), Math.floor(r.number)]); if (p) for (let n = p[0]; n <= p[1]; n++) s.add(n); } return s.size || rows.length; };
type Said = Pick<ChapterRow, 'key' | 'number'> & Partial<Pick<ChapterRow, 'part' | 'piece' | 'title'>>;
/** «Part 2», «Parts 1–4 in one book», «Chapters 5–9»; null: it is an ordinary chapter, or an extra that has a name. */
export function partHead(r: Said): string | null {
  const pack = packOf(r.key); if (pack) { const [a, b] = pack.map(num); return t(r.piece ? 'mwPartsIn' : 'mwSpan', { a, b }); }
  return r.piece && r.number !== null ? t('mwPartN', { n: num(r.number) }) + (r.part ? ` (${num(r.part)})` : '') : null;
}
/** The same of what is only noted (the place, the history, a new chapter): the key, the work it is of, and its name then. */
export function partNoted(key: ChapterKey, w?: Partial<Pick<Work, 'parts' | 'sourceRefs'>>, title?: string): string | null {
  const m = /^n:([\d.]+)(?:#(\d+))?/.exec(key), n = m ? Number(m[1]) : null;
  // (A work whose parts are only listed may be one book with stories in it: then the name tells.)
  const is = (!!w?.sourceRefs && inParts({ sourceRefs: w.sourceRefs })) || (!!title && !!w?.parts?.some((p) => p.n === n && p.names.some((x) => x === title || (title.length >= 60 && x.startsWith(title)))));
  return is ? partHead({ key, piece: true, number: n, ...(m?.[2] ? { part: Number(m[2]) } : {}) }) : null;
}
/** «Part 3» where only the number is at hand; null: the work is not one of parts. */
export const partNth = (n: number | string, w?: Partial<Pick<Work, 'parts' | 'sourceRefs'>>): string | null => partNoted(`n:${n}`, w && { sourceRefs: w.sourceRefs });

/** On the tile: its number, or from where to where. */
export function tile(r: Pick<ChapterRow, 'key' | 'number'>): HTMLElement { const p = packOf(r.key), text = p ? `${num(p[0])}–${num(p[1])}` : r.number === null ? '+' : num(r.number); return h('span', { class: `mw-tile ${text.length > 3 ? 'long' : ''}`, 'aria-hidden': 'true' }, h('bdi', { dir: 'ltr' }, text)); }
/** The name on a part's row: without its number, that is on the tile. */
export const partName = (r: ChapterRow, names = true): string => (names && r.title && !packOf(r.key) ? r.title : partHead(r) ?? r.title ?? '…');
export const partSub = (r: ChapterRow, names = true): HTMLElement | null => (names && r.sub ? h('small', { class: 'mw-orig', dir: 'auto' }, r.sub) : null);

/** The heights of the rows, at the width the list has now: found out once for each. */
export class PartHeights {
  private had = new Map<string, number>(); private wide = 0;
  constructor(private list: () => HTMLElement, private draw: (r: ChapterRow) => HTMLElement, private sig: (r: ChapterRow) => string) {}
  of(r: ChapterRow, least: number): number {
    const el = this.list(), w = el.clientWidth; if (!w) return 96; if (w !== this.wide) { this.wide = w; this.had.clear(); } const key = this.sig(r), had = this.had.get(key); if (had) return had;
    const row = this.draw(r); row.classList.add('mw-cell'); row.style.cssText = 'visibility:hidden;height:auto'; el.append(row); const y = Math.max(least, Math.ceil(row.getBoundingClientRect().height)); row.remove(); if (y > least || row.firstChild) this.had.set(key, y); return y;
  }
}

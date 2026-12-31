// PDF → Word: the letters a page sets nearer each other than they are of their own — «To», «way,» — as TeX, browsers and design programs do by
// the font's table of such pairs, which the PDF leaves out and Word asks for. Read back from where the letters stand: each pair of them that
// is so much nearer wherever it comes. The table goes into the font the document carries, and Word sets its words as wide as the page's.
import { cmapGlyphs, readSfnt, unitsPerEm, writeSfnt } from './fontbuild';
import type { GlyphUse } from './fontfix';

/** What a font's pairs were seen at: two letters and their distance in thousandths of the size, how often. */
export type Seen = Map<string, number>;
/** A face's table: two letters, thousandths of its em. */
export type Kerning = Map<string, number>;

// (Letters that join, stand on one another, or are set by themselves — Arabic, Indic, Han — are not kerned in pairs like these.)
const plain = (t: string): boolean => { if (t.length !== 1) return false; const c = t.charCodeAt(0); return (c > 0x20 && c < 0x590 && c !== 0xa0 && c !== 0xad && !(c >= 0x300 && c < 0x370)) || (c >= 0x1e00 && c < 0x2000) || (c >= 0x2010 && c < 0x2028); };

/** The pairs in a piece of a line, and how much nearer each stands (thousandths; the letters' common distance, where its writer spread them all, taken off). */
function pairsIn(codes: GlyphUse[]): [string, number][] {
  const out: [string, number][] = []; let even = 0;
  for (let i = 1; i < codes.length; i++) {
    const a = codes[i - 1], b = codes[i]; if (!(a[5] > 0) || !(b[5] > 0) || a[4] !== b[4] || !plain(a[1]) || !plain(b[1]) || Math.abs(a[3] - b[3]) > a[4] * 0.02) continue;
    const by = Math.round((b[2] - a[2] - a[5] * a[4]) / a[4] * 1000); if (by < -250 || by > 100) continue;
    out.push([a[1] + b[1], by]); if (by > -4 && by < 4) even++;
  }
  if (even * 5 >= out.length * 2) return out; if (out.length < 8) return [];
  const mid = out.map((x) => x[1]).sort((x, y) => x - y)[out.length >> 1]; return out.map(([p, v]) => [p, v - mid]);
}
/** What a piece's pairs take off its letters' own widths, in points. */
export const pulledIn = (codes: GlyphUse[]): number => pairsIn(codes).reduce((s, [, v]) => s + v, 0) / 1000 * (codes[0]?.[4] ?? 0);

// (Letters of a joined script, by where a font's own table of places puts them: Word asks an Arabic font for it unasked — two that do not join stand nearer, «ورد» —, and
// the document carries that font. The marks over them take no room; a stretched join is the page's. All that parts them is counted, the least too: where a printer lets a word's letters run a hair wide, it puts the next one back.)
const MARK = '\\u0610-\\u061a\\u064b-\\u065f\\u0670\\u06d6-\\u06ed', MARKS = new RegExp(`^[${MARK}]+$`), JOINING = new RegExp(`^[\\u0620-\\u063f\\u0641-\\u064a\\u066e-\\u066f\\u0671-\\u06d3\\u0750-\\u077f\\u08a0-\\u08b4\\ufb50-\\ufdfb\\ufe70-\\ufefc${MARK}]+$`);
/** Whether a font file has such places for its letters. */
export function placesLetters(bytes: Uint8Array): boolean {
  const t = readSfnt(bytes)?.tables.get('GPOS'); if (!t || t.length < 10) return false;
  const d = new DataView(t.buffer, t.byteOffset, t.byteLength), at = d.getUint16(6); if (!at || at + 2 > t.length) return false;
  for (let i = d.getUint16(at); i-- > 0;) { const k = at + 2 + i * 6; if (k + 4 <= t.length && /kern|curs/.test(String.fromCharCode(...t.subarray(k, k + 4)))) return true; }
  return false;
}
/** How far each letter of a piece that joins, or may, stands from the one before, but for its own width, in points: less than nothing where nearer. */
export function stepsIn(codes: GlyphUse[]): number[] {
  const out: number[] = []; let a: GlyphUse | undefined;
  for (const b of codes) {
    if (MARKS.test(b[1]) || !(b[5] > 0)) continue;
    if (a && a[4] === b[4] && Math.abs(a[3] - b[3]) < a[4] * 0.02 && JOINING.test(a[1]) && JOINING.test(b[1])) { const by = (Math.abs(b[2] - a[2]) - (a[2] < b[2] ? a : b)[5] * a[4]) / a[4]; if (by > -0.25 && by < 0.1) out.push(by * a[4]); }
    a = b;
  }
  return out;
}
/** What a font's places take off its letters, in points. `even`: how far all of them stand from each other by their writer's word, which the document says of its own. */
export const drawnIn = (codes: GlyphUse[], even = 0): number => stepsIn(codes).reduce((s, by) => s + by - even, 0);
/** The letters of a text, and its spaces, as Word counts them where they are set nearer each other or apart: a mark over one takes no part in it. */
export const spacedIn = (text: string): number => text.replace(/\p{Mn}/gu, '').length;

/** Where, among the pairs, the letters a page draws as one sign are counted: «fi», «ffl». */
const JOINED = '\0\0' + 0;
export function seePairs(codes: GlyphUse[], seen: Seen): void {
  for (const [p, v] of pairsIn(codes)) { const k = p + v; seen.set(k, (seen.get(k) ?? 0) + 1); }
  for (const c of codes) if (c[1].length > 1 && c[5] > 0 && /^[a-z]{2,3}$/i.test(c[1])) seen.set(JOINED, (seen.get(JOINED) ?? 0) + 1);
}
/** Whether a face's text has such letters as one sign (Word draws them so where it is asked to, and its words are then as wide as the page's); not known of a text without any. */
export function joinsOf(seen: Seen[]): boolean | undefined {
  let one = 0, two = 0; for (const s of seen) for (const [k, n] of s) if (k === JOINED) one += n; else if (/^f[fil]/.test(k)) two += n;
  return one || two ? one >= two : undefined;
}

/** The table a face's text was set by: none where the same two letters stand now so, now so — a printer's rounding, no kerning. */
export function kerningOf(seen: Seen[]): Kerning {
  const by = new Map<string, Map<number, number>>(), out: Kerning = new Map(); let sure = 0, loose = 0;
  for (const s of seen) for (const [k, n] of s) { const p = k.slice(0, 2), v = +k.slice(2), m = by.get(p) ?? by.set(p, new Map()).get(p)!; m.set(v, (m.get(v) ?? 0) + n); }
  for (const [p, m] of by) {
    let all = 0, most = 0, at = 0; for (const n of m.values()) all += n;
    for (const v of m.keys()) { let n = 0; for (let d = -2; d <= 2; d++) n += m.get(v + d) ?? 0; if (n > most || (n === most && Math.abs(v) < Math.abs(at))) { most = n; at = v; } }
    if (most < all * 0.6) { if (all > 2) loose++; continue; }
    let sum = 0; for (let d = -2; d <= 2; d++) sum += (at + d) * (m.get(at + d) ?? 0);
    const v = Math.round(sum / most); if (Math.abs(v) < 4) continue; out.set(p, v); if (all > 1) sure++;
  }
  return sure > 2 && loose <= sure ? out : new Map();
}

/** How much a table takes off a text's own width, in ems. */
export function pullOf(text: string, k: Kerning): number { let s = 0; for (let i = 1; i < text.length; i++) s += k.get(text[i - 1] + text[i]) ?? 0; return s / 1000; }

/** The font with the table in it (one of TrueType outlines: the others are not written anew). */
export function withKerning(bytes: Uint8Array, k: Kerning): Uint8Array | null {
  const s = readSfnt(bytes); if (!s || s.cff || !k.size) return null;
  const map = cmapGlyphs(s), em = unitsPerEm(s), rows = [...k].flatMap(([p, v]) => { const a = map.get(p.charCodeAt(0)), b = map.get(p.charCodeAt(1)); return a && b ? [[a * 65536 + b, Math.round(v * em / 1000)]] : []; }).filter((r, i, all) => all.findIndex((x) => x[0] === r[0]) === i).sort((a, b) => a[0] - b[0]).slice(0, 10900);
  if (!rows.length) return null;
  const n = rows.length, log = Math.floor(Math.log2(n)), t = new Uint8Array(18 + n * 6), d = new DataView(t.buffer);
  d.setUint16(2, 1); d.setUint16(6, 14 + n * 6); d.setUint16(8, 1); d.setUint16(10, n); d.setUint16(12, 6 * 2 ** log); d.setUint16(14, log); d.setUint16(16, 6 * (n - 2 ** log));
  rows.forEach(([g, v], i) => { d.setUint32(18 + i * 6, g); d.setInt16(22 + i * 6, v); });
  s.tables.set('kern', t); return writeSfnt(s.tables);
}

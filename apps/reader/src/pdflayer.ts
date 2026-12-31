// The PDF viewer's text layer — the invisible text laid over the page picture that selection, copy and
// search work on. pdf.js lays out one box per piece of text in drawing order; a PDF that draws Arabic
// letter by letter (with its harakat drawn apart, often afterwards) then gives a layer where a mark is a box
// of its own, words are scattered boxes in the order they were painted, and dragging across a line runs
// left to right. This builds the layer from the same text, but as a reader sees it:
//  - harakat put back inside the letter they sit on,
//  - each line cut into words, every word one box exactly over its letters on the page,
//  - the boxes in reading order (right to left on Arabic lines), so a selection follows the text.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { findVertical, plainVerticalForms, joinColumn, type VPiece } from './pdfvertical';
import { reach, type Placed } from './pdfreach';
import { keepPlace, keepSize, type WordPlace } from './pdfwords';
import { ltrRunsForward, joinLine, lineDirection, joinNumberRuns, VIRAMA_END, attachMarks, orientBrackets, cleanPdfText, COMBINING, dropBuriedSpaces, fixLoneBrackets, isRtlText, logicalNeutral, logicalRtlPiece, findColumns } from './pdftext';

type Item = { str: string; transform: number[]; width: number; height: number; dir?: string; fontName?: string; krLead?: boolean };
type Piece = { text: string; l: number; r: number; y: number; h: number; space?: boolean; keep?: boolean; hint?: boolean; glued?: boolean; font?: string };
type Word = { text: string; l: number; r: number; y: number; h: number; rtl: boolean; brk?: boolean; glued?: boolean };

const mul = (m: number[], n: number[]) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const LTR_CHAR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;

// Text widths, for fitting a box over its letters: measured once per string at 100 px (a scalable face is
// linear in size) in whichever canvas this thread has — an OffscreenCanvas in the layout worker — so the
// font is set once and most words are never measured twice.
let measureCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
export function measure(text: string, size: number): number {
  let w = widths.get(text);
  if (w === undefined) {
    if (measureCtx === undefined) {
      measureCtx = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8).getContext('2d') : typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
      if (measureCtx) measureCtx.font = '100px sans-serif';
    }
    w = measureCtx ? measureCtx.measureText(text).width : text.length * 50;
    if (widths.size > 20000) widths.clear();
    widths.set(text, w);
  }
  return (w * size) / 100;
}


/** The words of one line, in reading order. `base`: the page's direction, which a line of both scripts
 *  follows (see lineDirection). */
function wordsOf(line: Piece[], base?: boolean): Word[] {
  const rtl = lineDirection(line.map((p) => p.text).join(''), base);
  line = joinNumberRuns(line);
  const sorted = dropBuriedSpaces(line, (p) => !!p.space || !!p.hint).sort((a, b) => (rtl ? b.r - a.r || b.l - a.l : a.l - b.l || a.r - b.r));
  const fixed = fixLoneBrackets(sorted, rtl);
  sorted.forEach((p, i) => { if (fixed[i] !== p.text) sorted[i] = { ...p, text: fixed[i] }; });
  const marked = sorted.some((p) => p.space);
  const words: Word[] = [];
  let cur: Word | null = null; let edge = 0; let breakNext = false; let hintNext = false; let zeroLast = 0; const depth = { n: 0 };
  const dirOf = (t: string) => (RTL_CHAR.test(t) ? 'r' : LTR_CHAR.test(t) ? 'l' : '');
  let curDir = '';
  for (const p of sorted) {
    if (p.space) { breakNext = true; continue; }
    // (A space pdf.js found in a gap: a word break when the gap is really there — Word sets its Arabic
    // words apart by little more than a tenth of the type size.)
    if (p.hint) { hintNext = true; continue; }
    const text = rtl ? orientBrackets(logicalNeutral(logicalRtlPiece(p.text, p.keep), true), depth) : p.text;
    const d = dirOf(text);
    // (After a piece of no width — a half-form of an Indic conjunct, whose advance the PDF left out — the
    // distances of the next two pieces say nothing: the conjunct's own glyph is wider than their advances.)
    const gap: number = cur && !zeroLast ? (rtl ? edge - p.r : p.l - edge) : 0;
    // (Never before closing punctuation, or after an opening bracket: those spaces are pdf.js's guess at a
    // change of type size, as for a raised note number.)
    const hinted: boolean = !marked && hintNext && gap > p.h * 0.1 && !/^[.,،؛:!?؟)\]»”’}]/.test(text) && !(cur && /[(\[«“‘{]$/.test(cur.text));
    // (Pieces cut from one run, placed by estimate: only a drawn space parts them from their neighbours.)
    const brk: boolean = breakNext || (!(p.glued || (cur as Word | null)?.glued) && !(cur && VIRAMA_END.test(cur.text)) && (hinted || (gap > p.h * (marked ? 0.3 : 0.18) && !COMBINING.test(text[0]))));
    const split = !cur || brk || (d && curDir && d !== curDir);
    if (split) {
      cur = { text, l: p.l, r: p.r, y: p.y, h: p.h, rtl: d ? d === 'r' : rtl, brk: !!cur && !!brk, glued: p.glued };
      words.push(cur); curDir = d;
    } else {
      // (A word of the other script, set glyph by glyph: its pieces come in the line's order, which is the
      // reverse of its own — "عربي" on a Latin line arrives as ي، ب، ر، ع.)
      const against = curDir && (curDir === 'r') !== rtl;
      cur!.text = against ? text + cur!.text : cur!.text + text; cur!.l = Math.min(cur!.l, p.l); cur!.r = Math.max(cur!.r, p.r); cur!.h = Math.max(cur!.h, p.h);
      if (d && !curDir) { curDir = d; cur!.rtl = d === 'r'; }
    }
    edge = rtl ? (split ? p.l : Math.min(edge, p.l)) : (split ? p.r : Math.max(edge, p.r));
    breakNext = false; hintNext = false; zeroLast = p.r - p.l <= 0.02 && !!text.trim() ? 2 : Math.max(0, zeroLast - 1);
  }
  const clean = words.map((w) => ({ ...w, text: w.text.replace(/\s+/g, ' ').trim() })).filter((w) => w.text);
  // (On a right-to-left line, Latin words and the numbers among them keep their own left-to-right order.)
  return rtl ? ltrRunsForward(clean, (w) => w.text).seq : clean;
}

/** A hamza drawn as a piece of its own over or under an alef ("ا" with "ء" set above it, as some typesetting
 *  systems do) is the letter أ or إ: put into the alef, with whatever marks either piece carried. */
function attachHamza(pieces: Piece[]): void {
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i];
    if (p.space || p.hint || !/^ء[\u064B-\u0652\u0670]*$/.test(p.text)) continue;
    const cx = (p.l + p.r) / 2;
    let best: Piece | null = null, bd = Infinity;
    for (const q of pieces) {
      if (q === p || q.space || q.hint) continue;
      const m = /^(ل?)([اويى])([\u064B-\u0652\u0670]*)$/.exec(q.text); if (!m) continue;
      if (Math.abs(q.y - p.y) > Math.max(q.h, p.h) * 0.9) continue;
      const w = Math.max(1, q.r - q.l); if (cx < q.l - w * 0.6 || cx > q.r + w * 0.6) continue;
      const d = Math.abs(cx - (q.l + q.r) / 2) + Math.abs(q.y - p.y) * 0.5;
      if (d < bd) { bd = d; best = q; }
    }
    if (!best) continue;
    const m = /^(ل?)([اويى])([\u064B-\u0652\u0670]*)$/.exec(best.text)!;
    const above = p.y <= best.y - best.h * 0.1;   // (viewport: y grows downwards)
    // (Over an alef it is أ, under it إ; over a waw ؤ; over a ya — or an alef maqsura, the same shape — ئ.)
    const carrier = m[2] === 'ا' ? (above ? 'أ' : 'إ') : m[2] === 'و' ? (above ? 'ؤ' : null) : (above ? 'ئ' : null);
    if (!carrier) continue;
    best.text = `${m[1]}${carrier}${m[3]}${p.text.slice(1)}`;
    pieces.splice(i, 1);
  }
}

/** Pieces that repeat an earlier piece's text at (nearly) its place are taken out, in drawing order. */
function dropDoubleDrawn(pieces: Piece[]): void {
  const seen = new Map<string, Piece[]>();
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (p.space || p.hint || !p.text.trim()) continue;
    const key = p.text;
    const list = seen.get(key);
    if (list) {
      const tol = Math.max(0.5, p.h * 0.25);
      // (A twin sits on the first drawing — within a fraction of the letter's own width: a shadow or a bold
      // pass is a hair off, while two narrow letters side by side, "تت", are a whole letter apart.)
      const near = Math.max(0.6, Math.min(tol * 1.2, (p.r - p.l) * 0.6));
      const twin = list.find((q) => Math.abs(q.y - p.y) < tol && Math.abs(q.l - p.l) < near && Math.abs((q.r - q.l) - (p.r - p.l)) < Math.max(tol, (p.r - p.l) * 0.2));
      if (twin) { pieces.splice(i, 1); i--; continue; }
      list.push(p);
    } else seen.set(key, [p]);
  }
}

/** A page's text as blocks of lines, in reading order, for conversion: each line joined as it is read, with
 *  its place and size; a line's `font` is the font of its first word. */
export type LaidLine = { text: string; rtl: boolean; l: number; r: number; y: number; h: number; font?: string; brk: boolean };
export function pageBlocks(items: Item[], viewport: { scale: number; transform: number[]; height: number }): { lines: LaidLine[] }[] {
  const { blocks, vert } = layText(items, viewport);
  const pageRtl = isRtlText(blocks.flat(2).map((p) => p.text).join(''));
  const out: { lines: LaidLine[] }[] = blocks.map((lines) => ({ lines: lines.map((line): LaidLine => {
    const words = wordsOf(line, pageRtl);
    // (Where the line was cut into words at a space, a blank marker keeps the break when they are joined again.)
    const lineRtl = isRtlText(line.map((p) => p.text).join(''));
    const { text, rtl } = joinLine(words.flatMap((w) => (!w.brk || /^[.,،؛:!?؟)\]»”’}]/.test(w.text) ? [w] : [{ ...w, text: ' ', l: lineRtl ? w.r : w.l, r: lineRtl ? w.r : w.l }, w])), pageRtl);
    // (The line's size is its letters' usual size, not a mark's or a raised number's.)
    const hs = line.filter((p) => !p.space && !p.hint && p.text.trim()).map((p) => p.h).sort((a, b) => a - b);
    const h = hs.length ? hs[hs.length >> 1] : Math.max(...line.map((p) => p.h)), l = Math.min(...words.map((w) => w.l)), r = Math.max(...words.map((w) => w.r));
    return { text, rtl, l, r, y: line[0].y, h, font: (line.find((p) => !p.space && !p.hint) as (Piece & { font?: string }) | undefined)?.font, brk: false };
  }).filter((ln) => ln.text.trim()) })).filter((b) => b.lines.length);
  // Columns of vertical writing become blocks of their own, where they stand.
  let para = '', top = Infinity, size = 0;
  for (const g of vert.segments) { para = joinColumn(para, plainVerticalForms(g.text)); top = Math.min(top, g.t); size = Math.max(size, g.r - g.l); if (g.breakAfter) { out.push({ lines: [{ text: para, rtl: false, l: g.l, r: g.r, y: top, h: size, font: undefined, brk: false }] }); para = ''; top = Infinity; size = 0; } }
  if (para) out.push({ lines: [{ text: para, rtl: false, l: 0, r: 0, y: top, h: size, font: undefined, brk: false }] });
  return out;
}

export interface PdfTextLayer { cancel(): void }

type Turned = { text: string; tx: number[]; w: number; h: number; angle: number; space?: boolean };
type Laid = { blocks: Piece[][][]; lines: Piece[][]; vert: ReturnType<typeof findVertical>; turned: Turned[]; vTurned: Set<number> };

/** The page's text as a reader sees it: lines (pieces by baseline, harakat back in their letters), vertical
 *  columns in reading order, and text set at an angle. Positions are the viewport's. */
function layText(items: Item[], viewport: { scale: number; transform: number[] }, layer = false): Laid {
  const pieces: Piece[] = [];
  const turned: Turned[] = [];
  for (const raw of items) {
    if (typeof raw.str !== 'string') continue;
    let text = cleanPdfText(raw.str);
    const tx = mul(viewport.transform, raw.transform);
    const h = Math.hypot(tx[2], tx[3]);
    const angle = Math.atan2(tx[1], tx[0]);
    const w = raw.width * viewport.scale;
    // Kashida (ـ) stretches a word to justify the line; it is not part of the text. A piece that is nothing
    // but kashida stays as a filler, so the letters either side of it remain one word.
    if (/\u0640/.test(text)) {
      const only = /^[\u0640\s]+$/.test(text);
      text = text.replace(/\u0640+/g, '');
      if (only && h && Math.abs(angle) <= 0.02) { pieces.push({ text: '', l: tx[4], r: tx[4] + Math.max(w, 0.01), y: tx[5], h, glued: true, font: raw.fontName }); continue; }
    }
    // (U+2009 marks a space the page draws, see scripts/patch-pdfjs.mjs; pdf.js's own " " items only fill gaps.)
    if (/^\u2009+$/.test(text)) { pieces.push({ text: ' ', l: tx[4], r: tx[4] + w, y: tx[5], h, space: true }); continue; }
    if (!h) continue;
    if (!text.trim()) {
      if (w > 0 && Math.abs(angle) <= 0.02) pieces.push({ text: ' ', l: tx[4], r: tx[4] + w, y: tx[5], h, hint: true });
      // (A space drawn turned, down a column: Mongolian sets its words apart with them.)
      else if (w > 0 && Math.abs(angle - Math.PI / 2) < 0.05) turned.push({ text: ' ', tx, w, h, angle, space: true });
      continue;
    }
    if (Math.abs(angle) > 0.02) { turned.push({ text, tx, w, h, angle }); continue; }
    pieces.push({ text, l: tx[4], r: tx[4] + Math.max(w, 0.01), y: tx[5], h, keep: !!raw.krLead, font: raw.fontName });
  }
  // Text drawn twice in the same place — a heading's shadow or outline under it, a fake bold made of two
  // passes a hair apart — is one text to the reader: the second drawing goes.
  dropDoubleDrawn(pieces);
  attachHamza(pieces);
  // A run with a space inside it over which another run is drawn (a letter the run's font lacks, set from
  // another font into the gap the run left for it — "بہت" as "ب ت" with "ہ" drawn between): the run is cut at
  // its spaces so the pieces take their own places in the line.
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (p.space || p.hint || !/\S\s+\S/.test(p.text) || p.r - p.l < 0.1) continue;
    const inside = pieces.some((q, j) => j !== i && !q.space && !q.hint && q.text.trim() && Math.abs(q.y - p.y) < p.h * 0.5 && q.l > p.l + 0.3 && q.r < p.r - 0.3);
    if (!inside) continue;
    const rtl = isRtlText(p.text); const cw = (p.r - p.l) / p.text.length; const parts: Piece[] = [];
    for (const m of p.text.matchAll(/\S+/g)) {
      const a = m.index!, b = a + m[0].length;
      parts.push({ ...p, text: m[0], l: rtl ? p.r - b * cw : p.l + a * cw, r: rtl ? p.r - a * cw : p.l + b * cw, glued: true });
    }
    pieces.splice(i, 1, ...parts); i += parts.length - 1;
  }
  // Vertical writing (Japanese, Chinese, Korean set in columns; Mongolian): its columns are found first and
  // laid as columns; the rest is read in lines. A word turned on its side within a column joins it.
  const vp: VPiece[] = pieces.map((p) => ({ text: p.hint ? '' : p.text, l: p.l, r: p.r, y: p.y, h: p.h }));
  const turnedV: number[] = [];
  turned.forEach((t, k) => { if (Math.abs(t.angle - Math.PI / 2) < 0.05) { vp.push({ text: t.text, l: t.tx[4] - t.h * 0.12, r: t.tx[4] + t.h * 0.88, y: t.tx[5] + t.w, h: t.h, t: t.tx[5], b: t.tx[5] + t.w, space: t.space }); turnedV.push(k); } });
  const vert = findVertical(vp);
  const vTurned = new Set(turnedV.filter((_, j) => vert.vertical.has(pieces.length + j)));
  const flat = vert.vertical.size ? pieces.filter((_, i) => !vert.vertical.has(i)) : pieces;
  // Harakat drawn on their own go back into their letters; then the page is cut into its blocks of text —
  // boxes, columns, a label beside a paragraph — and each block into lines by baseline, top to bottom.
  const letters = attachMarks(flat.filter((p) => !p.space && !p.hint));
  const blanks = flat.filter((p) => p.space || p.hint);
  // Blocks that stand one under the other in the same column — the lines of a paragraph cut apart by their
  // leading, a heading and its paragraph — are one block again: their lines are joined as lines of a column.
  const regions: Piece[][] = [];
  const bounds = (blk: Piece[]) => ({ l: Math.min(...blk.map((p) => p.l)), r: Math.max(...blk.map((p) => p.r)), t: Math.min(...blk.map((p) => p.y - p.h * 0.8)), b: Math.max(...blk.map((p) => p.y + p.h * 0.22)), m: [...blk].sort((x, y) => x.h - y.h)[blk.length >> 1].h });
  // (The page's number at its foot, set under the gutter of two columns, hid the gutter: it is read by itself, last.)
  const folio = layer ? folioOf(letters) : [];
  for (const blk of segment(folio.length ? letters.filter((p) => !folio.includes(p)) : letters, layer)) {
    const prev = regions[regions.length - 1];
    if (prev) {
      const a = bounds(prev), b = bounds(blk);
      const overlap = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      if (overlap >= Math.min(a.r - a.l, b.r - b.l) * 0.6 && b.t >= a.b - a.m * 0.3 && b.t - a.b <= a.m * 2.5) { prev.push(...blk); continue; }
    }
    regions.push([...blk]);
  }
  if (folio.length) regions.push(folio);
  const blocks = regions.map((region) => {
    const kept = region.concat(blanks.filter((p) => region.some((q) => Math.abs(q.y - p.y) < Math.max(q.h, p.h) * 0.5 && p.l < q.r + q.h && p.r > q.l - q.h)));
    kept.sort((a, b) => a.y - b.y);
    const lines: Piece[][] = [];
    for (const p of kept) {
      // (A space item may carry no real height: the line's letters decide.)
      const ln = lines.find((l) => { const lh = l.find((q) => !q.space && !q.hint)?.h ?? l[0].h; return Math.abs(l[0].y - p.y) < (p.space || p.hint ? lh : Math.min(lh, p.h)) * 0.5; });
      if (ln) ln.push(p); else lines.push([p]);
    }
    lines.sort((a, b) => a[0].y - b[0].y);
    return lines;
  }).filter((b) => b.length);
  return { blocks, lines: blocks.flat(), vert, turned, vTurned };
}

/** The page's last line when it is a number, or as short, standing by itself under the middle of the text. */
function folioOf(letters: Piece[]): Piece[] {
  const y = Math.max(...letters.map((p) => p.y)), row = letters.filter((p) => y - p.y < p.h * 0.5), rest = letters.filter((p) => !row.includes(p));
  const h = Math.max(...row.map((p) => p.h)), over = Math.max(...rest.map((p) => p.y));
  const ends = (ps: Piece[]) => [Math.min(...ps.map((p) => p.l)), Math.max(...ps.map((p) => p.r))], [l, r] = ends(rest), [a, b] = ends(row);
  return rest.length && Math.abs(a + b - l - r) < (r - l) * 0.2 && row.map((p) => p.text).join('').trim().length <= 12 && y - over > h * 1.8 ? row : [];
}

/**
 * The page cut into blocks of text, in reading order (the XY cut): a region is split where a band of white
 * runs right across it, or a gutter runs down it, and each part is cut again until nothing divides it.
 * Lines of a page set in columns are kept in their columns (a gutter with dense text down both sides is cut
 * before anything else); otherwise rows come first, so a label beside a box of text is read with it, and a
 * gutter between a label and its text is cut last, within the row.
 * For the text `layer`, which is read across the page as it is selected, text that runs across two columns is parted from
 * them first: the widest white of the page may be one column's own, once the other has ended.
 */
function segment(pieces: Piece[], layer = false): Piece[][] {
  const all = pieces.map((p) => ({ p, l: p.l, r: p.r, t: p.y - p.h * 0.8, b: p.y + p.h * 0.22 }));
  if (all.length < 2) return all.length ? [pieces] : [];
  const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a[a.length >> 1]; };
  type Box = (typeof all)[number];
  // A word set huge behind the page's text — a watermark, a faint title as decoration — would bridge every gap:
  // it is set aside and read on its own where it stands.
  const m0 = median(all.map((b) => b.p.h));
  const over = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  const behind = all.filter((b) => b.p.h > m0 * 2.5 && all.filter((o) => o !== b && o.p.h < b.p.h * 0.6 && over(b, o)).length >= 2);
  const boxes = behind.length ? all.filter((b) => !behind.includes(b)) : all;
  if (boxes.length < 2) return [pieces];
  const gaps = (bs: Box[], axis: 'x' | 'y', min: number): [number, number][] => {
    const iv = bs.map((b) => (axis === 'x' ? [b.l, b.r] : [b.t, b.b])).sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = []; let end = iv[0][1];
    for (let i = 1; i < iv.length; i++) { if (iv[i][0] - end >= min) out.push([end, iv[i][0]]); end = Math.max(end, iv[i][1]); }
    return out;
  };
  // Of the parts of a region below (`down`) or above the whites `at`, those with a white of `min` down them, the largest first.
  // (Line by line from the region's end, to where the lines have covered its whole width: on a long page each part looked
  // at by itself took many seconds.)
  const parted = (bs: Box[], at: number[], min: number, down: boolean): number[] => {
    const rows: Box[][] = [[], ...at.map(() => [])], out: number[] = []; let L = Infinity, R = -Infinity;
    for (const b of bs) { L = Math.min(L, b.l); R = Math.max(R, b.r); let lo = 0, hi = at.length; const y = (b.t + b.b) / 2; while (lo < hi) { const k = (lo + hi) >> 1; if (y > at[k]) lo = k + 1; else hi = k; } rows[lo].push(b); }
    let cover: [number, number][] = [];
    for (let n = 0; n < at.length && out.length < 150; n++) {
      const i = down ? at.length - 1 - n : n;
      for (const b of rows[down ? i + 1 : i]) { const touch = cover.filter(([l, r]) => l <= b.r && r >= b.l); cover = cover.filter((c) => !touch.includes(c)); cover.push([Math.min(b.l, ...touch.map((c) => c[0])), Math.max(b.r, ...touch.map((c) => c[1]))]); }
      cover.sort((a, b) => a[0] - b[0]);
      if (cover.some(([l], k) => k > 0 && l - cover[k - 1][1] >= min)) out.unshift(i); else if (cover.length === 1 && cover[0][0] - L < min && R - cover[0][1] < min) break;
    }
    return out;
  };
  // Text set in a column: lines that fill the height, and wide enough to be lines of text — a column of labels
  // (numbers, letters, a name or two beside each box) is neither.
  // (`running`: only running text, half of its lines or more as wide as the column — not a table's cells, a form, a list.)
  const dense = (bs: Box[], m: number, running = false): boolean => {
    if (bs.length < 3) return false;
    const rows: Box[][] = [];
    for (const b of [...bs].sort((a, b2) => a.p.y - b2.p.y)) { const cur = rows[rows.length - 1]; if (cur && Math.abs(cur[0].p.y - b.p.y) <= m * 0.5) cur.push(b); else rows.push([b]); }
    if (rows.length < 3) return false;
    const t = Math.min(...bs.map((b) => b.t)), bt = Math.max(...bs.map((b) => b.b));
    const L = Math.min(...bs.map((b) => b.l)), R = Math.max(...bs.map((b) => b.r)), w = R - L;
    // (Lines of text run most of the column's width; labels of a few letters, set here and there, do not.)
    const fill = rows.reduce((sum, row) => sum + (Math.max(...row.map((b) => b.r)) - Math.min(...row.map((b) => b.l))), 0) / rows.length / Math.max(1, w);
    if (running && (w < m * 12 || fill < 0.6 || rows.filter((row) => Math.max(...row.map((b) => b.r)) - Math.min(...row.map((b) => b.l)) >= w * 0.8).length < rows.length / 2)) return false;
    // (Or a paragraph: three lines or more set one under the other at a line's pitch.)
    let run = 1, paragraph = false;
    for (let i = 1; i < rows.length && !paragraph; i++) { run = rows[i][0].p.y - rows[i - 1][0].p.y <= m * 1.8 ? run + 1 : 1; if (run >= 3) paragraph = true; }
    return w >= m * 6 && (fill >= 0.7 || paragraph) && (rows.length * m * 1.15) / Math.max(1, bt - t) >= 0.35;
  };
  // A side of labels: blocks of one line each, set apart from one another (a card of a few lines is not a
  // label, nor are the lines of a paragraph the cut parted at their leading).
  const labelsOnly = (blocks: Piece[][], m: number): boolean => blocks.every((blk, i) => blk.every((p) => Math.abs(p.y - blk[0].y) < Math.max(p.h, blk[0].h) * 0.5) && (i === 0 || Math.abs(blk[0].y - blocks[i - 1][0].y) > m * 1.8));
  const out: Piece[][] = [];
  const cut = (bs: Box[], depth: number): void => {
    if (bs.length < 2 || depth > 80) { out.push(bs.map((b) => b.p)); return; }
    const m = median(bs.map((b) => b.p.h));
    const rtl = isRtlText(bs.map((b) => b.p.text).join(''));
    const vgaps = gaps(bs, 'x', m * 0.9), hgaps = gaps(bs, 'y', m * 0.45);
    const dbgCut = (globalThis as { krDebugCut?: boolean }).krDebugCut;
    if (dbgCut) console.warn('KR cut', depth, bs.length, +m.toFixed(1), JSON.stringify({ v: vgaps.map((g) => g.map((x) => +x.toFixed(0))), h: hgaps.map((g) => g.map((x) => +x.toFixed(0))), first: bs[0].p.text, t: +Math.min(...bs.map((b) => b.t)).toFixed(0), b: +Math.max(...bs.map((b) => b.b)).toFixed(0) }));
    const sides = (g: [number, number], of = bs) => { const left = of.filter((b) => (b.l + b.r) / 2 < g[0]), right = of.filter((b) => (b.l + b.r) / 2 > g[1]); return rtl ? [right, left] : [left, right]; };
    // Columns of text: the widest gutter with dense text down both sides.
    const columnsOf = (of: Box[], white: [number, number][], running = false) => white.map((g) => ({ g, parts: sides(g, of) })).filter(({ parts }) => parts.every((side) => dense(side, m, running))).sort((a, b) => (b.g[1] - b.g[0]) - (a.g[1] - a.g[0]))[0];
    const column = columnsOf(bs, vgaps);
    if (column) { for (const part of column.parts) if (part.length) cut(part, depth + 1); return; }
    if (layer && !vgaps.length && hgaps.length > 1) {
      const at = hgaps.map(([a, b]) => (a + b) / 2), part = (i: number, down: boolean) => bs.filter((x) => (x.t + x.b) / 2 > at[i] === down);
      const set = (i: number, down: boolean) => { const of = part(i, down); return of.length > 0 && of.length < bs.length && !!columnsOf(of, gaps(of, 'x', m * 0.9), true); };
      const below = parted(bs, at, m * 0.9, true), i = below.find((k) => set(k, true)) ?? parted(bs, at, m * 0.9, false).find((k) => set(k, false));
      if (i !== undefined) { cut(part(i, false), depth + 1); cut(part(i, true), depth + 1); return; }
    }
    // A band of white across the region — the widest — cuts it in two, top first (one at a time: below a title
    // that runs across two columns, the columns are still whole to be found). Where a gutter runs down the
    // region too, the band must part text on both sides of it: a short column ending above the other's
    // last lines leaves white across the page that is no row's end.
    const widest = [...vgaps].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    const bands = widest ? hgaps.filter((hg) => sides(widest).every((side) => side.some((b) => b.b <= hg[0]) && side.some((b) => b.t >= hg[1]))) : hgaps;
    if (bands.length) {
      const g = [...bands].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0]; const e = (g[0] + g[1]) / 2;
      const above = bs.filter((b) => (b.t + b.b) / 2 < e), below = bs.filter((b) => (b.t + b.b) / 2 >= e);
      if (above.length && below.length) { cut(above, depth + 1); cut(below, depth + 1); return; }
    }
    // Then any gutter: the widest. Labels down one side of a column of text (a number, a name beside each
    // box) are read each with the text they stand beside; otherwise the side the reading starts from first.
    const g = [...vgaps].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    if (g) {
      const [first, second] = sides(g);
      const width = (bs2: Box[]) => Math.max(...bs2.map((b) => b.r)) - Math.min(...bs2.map((b) => b.l));
      // (Labels: the narrow side, or the side without a column of text.)
      const narrow = (bs2: Box[]) => width(bs2) <= m * 4.5;
      const which = !first.length || !second.length ? null : narrow(first) !== narrow(second) ? (narrow(first) ? first : second) : dense(first, m) !== dense(second, m) ? (dense(first, m) ? second : first) : null;
      if (which) {
        const labels = which, text = which === first ? second : first;
        const sub = (part: Box[]) => { const before = out.length; cut(part, depth + 1); return out.splice(before); };
        const textBlocks = sub(text), labelBlocks = sub(labels);
        const top = (blk: Piece[]) => Math.min(...blk.map((p) => p.y - p.h * 0.8)), bottom = (blk: Piece[]) => Math.max(...blk.map((p) => p.y + p.h * 0.22));
        const merged: Piece[][] = [...textBlocks];
        for (const lb of labelBlocks) {
          // Labels set at the size of the text, each on the baseline of one of its lines and close to it — a
          // question's number, a list's letters — are part of those lines. (A label in a box of its own, a
          // gutter away, stays a line of its own.)
          const rows: Piece[][] = [];
          for (const p of [...lb].sort((a, b) => a.y - b.y)) { const cur = rows[rows.length - 1]; if (cur && Math.abs(cur[0].y - p.y) < Math.max(cur[0].h, p.h) * 0.5) cur.push(p); else rows.push([p]); }
          const hosts = rows.map((row) => {
            const hl = Math.max(...row.map((p) => p.h)), rl = Math.min(...row.map((q) => q.l)), rr = Math.max(...row.map((q) => q.r));
            const near = (p: Piece) => Math.min(Math.abs(p.l - rr), Math.abs(rl - p.r)) <= hl * 4;
            return textBlocks.find((blk) => blk.some((p) => Math.abs(p.y - row[0].y) < Math.min(p.h, hl) * 0.5 && hl <= p.h * 1.3 && near(p)));
          });
          if (hosts.every((h) => h)) { rows.forEach((row, i) => hosts[i]!.push(...row)); continue; }
          const t = (top(lb) + bottom(lb)) / 2;
          let i = merged.findIndex((blk) => !labelBlocks.includes(blk) && bottom(blk) >= t);
          if (i < 0) i = merged.length; else if (labels === second) i++;
          merged.splice(i, 0, lb);
        }
        out.push(...merged);
      } else if (first.length && second.length && !dense(first, m) && !dense(second, m)) {
        // Labels down one side (a line each) and boxes of text down the other, neither a column of text: read
        // across, each block as it comes down the page, the first side's block before the second's when they
        // stand level. (Two sides of cards, each a few lines, are read side after side instead.)
        const sub = (part: Box[]) => { const before = out.length; cut(part, depth + 1); return out.splice(before); };
        const a = sub(first), b = sub(second);
        if (!labelsOnly(a, m) || !labelsOnly(b, m)) { out.push(...a, ...b); return; }
        const top = (blk: Piece[]) => Math.min(...blk.map((p) => p.y - p.h * 0.8)), bottom = (blk: Piece[]) => Math.max(...blk.map((p) => p.y + p.h * 0.22));
        if ((globalThis as { krDebugItems?: string }).krDebugItems) console.warn('KR merge', JSON.stringify([a.map((blk) => [blk.map((p) => p.text).join(' ').slice(0, 14), +top(blk).toFixed(0), +bottom(blk).toFixed(0)]), b.map((blk) => [blk.map((p) => p.text).join(' ').slice(0, 14), +top(blk).toFixed(0), +bottom(blk).toFixed(0)])]));
        let i = 0, j = 0;
        while (i < a.length || j < b.length) {
          if (i >= a.length) out.push(b[j++]);
          else if (j >= b.length) out.push(a[i++]);
          else { const A = a[i], B = b[j]; const level = top(A) < bottom(B) && top(B) < bottom(A); out.push(level || top(A) <= top(B) ? a[i++] : b[j++]); }
        }
      } else for (const part of [first, second]) if (part.length) cut(part, depth + 1);
      return;
    }
    out.push(bs.map((b) => b.p));
  };
  cut(boxes, 0);
  for (const b of behind) { const top = (blk: Piece[]) => Math.min(...blk.map((p) => p.y)); const i = out.findIndex((blk) => top(blk) > b.p.y); out.splice(i < 0 ? out.length : i, 0, [b.p]); }
  return out;
}

/**
 * A page's text in reading order — lines top to bottom, each line's words as they are read (right to left on
 * Arabic lines, harakat in their letters), vertical columns as their paragraphs — for search and its excerpts.
 */
export async function pageReadingText(page: PDFPageProxy): Promise<string> {
  const tc = await page.getTextContent();
  const vp = page.getViewport({ scale: 1, rotation: 0 }); // (as written, whatever way the page is shown)
  return readingTextAsync(tc.items as Item[], { width: vp.width, height: vp.height, scale: vp.scale, transform: vp.transform });
}

/** The same, off the main thread when the layout worker is there. */
export async function readingTextAsync(items: Item[], vp: PlanViewport): Promise<string> {
  const w = (globalThis as { krDebugRows?: string; krDebugItems?: string }).krDebugRows || (globalThis as { krDebugItems?: string }).krDebugItems ? null : layoutWorker();
  if (!w) return readingTextFromItems(items, vp);
  const id = ++seq;
  try {
    return await new Promise<string>((ok, fail) => { waitingText.set(id, { ok, fail }); w.postMessage({ id, op: 'text', items: items.map((it) => ({ str: it.str, transform: it.transform, width: it.width, height: it.height, dir: it.dir, fontName: it.fontName })), viewport: { width: vp.width, height: vp.height, scale: vp.scale, transform: [...vp.transform] } }); });
  } catch { return readingTextFromItems(items, vp); }
}

/** A page's text in reading order, from its text items (pure, so the layout worker can run it). */
export function readingTextFromItems(items: Item[], vp: PlanViewport): string {
  const { blocks: laidBlocks, vert, turned, vTurned } = layText(items, vp);
  const blocks: { y: number; text: string }[] = [];
  const dbgRow = (globalThis as { krDebugRows?: string }).krDebugRows;
  const rtlPage = isRtlText(laidBlocks.flat(2).map((p) => p.text).join(''));
  // The top of each block as laid, so a vertical column or turned text finds its place among them.
  const tops = laidBlocks.map((b) => Math.min(...b.map((line) => line[0].y)));
  const keyAt = (y: number) => { const i = tops.findIndex((t) => t >= y); return (i < 0 ? tops.length : i) - 0.5; };
  let order = 0;
  for (const lines of laidBlocks) {
  // Words regrouped into lines by their middles, as copying does: a verse number or a footnote mark set smaller
  // (on its own baseline) stays in its line.
  // (Where a line was cut into words at a space, a blank marker keeps the break when the words are joined
  // again: zero-wide, at the word's edge on the side the previous word lies.)
  const words = lines.flatMap((line) => wordsOf(line, rtlPage).flatMap((w) => {
    const word = { text: w.text, l: w.l, r: w.r, h: w.h, y: w.y, mid: w.y - w.h * 0.35 };
    if (!w.brk || /^[.,،؛:!?؟)\]»”’}]/.test(w.text)) return [word];
    const x = isRtlText(line.map((p) => p.text).join('')) ? w.r : w.l;
    return [{ ...word, text: ' ', l: x, r: x }, word];
  }));
  words.sort((a, b) => a.mid - b.mid);
  const rows: (typeof words)[] = [];
  for (const w of words) { const cur = rows[rows.length - 1]; if (cur && Math.abs(cur[0].mid - w.mid) < Math.max(cur[0].h, w.h) * 0.6) cur.push(w); else rows.push([w]); }
  // Columns the cut did not find (a gutter no row's word crosses, with text on both sides of it in most rows)
  // cut the rows into columns read one after the other (the right one first on a right-to-left page).
  const columns = findColumns(rows);
  const groups: (typeof rows)[] = columns ? columns.map(([a, b]) => rows.map((row) => row.filter((w) => (w.l + w.r) / 2 >= a && (w.l + w.r) / 2 < b)).filter((r) => r.length)) : [rows];
  if (columns && rtlPage) groups.reverse();
  for (const group of groups) {
    let text = '';
    // (A line joined to the next without a break must be one that ran to the column's edge — a wrapped line,
    // not a heading or a paragraph's last line.)
    const edgeR = Math.max(...group.map((row) => Math.max(...row.map((w) => w.r)))), edgeL = Math.min(...group.map((row) => Math.min(...row.map((w) => w.l))));
    let fullPrev = false;
    for (const row of group) {
      const t = joinLine(row, rtlPage).text; if (!t) continue;
      if (dbgRow && t.includes(dbgRow)) console.warn('KR row', JSON.stringify(row.map((w) => [w.text, +w.l.toFixed(1), +w.r.toFixed(1), +w.h.toFixed(1)])));
      text += (fullPrev ? joinBreak(text, t) : text ? '\n' : '') + t;
      const h = Math.max(...row.map((w) => w.h)), r = Math.max(...row.map((w) => w.r)), l = Math.min(...row.map((w) => w.l));
      fullPrev = isRtlText(t) ? l <= edgeL + h * 1.2 : r >= edgeR - h * 1.2;
    }
    if (text) blocks.push({ y: order++, text });
  }
  }
  let para = '', top = Infinity;
  for (const g of vert.segments) { para = joinColumn(para, plainVerticalForms(g.text)); top = Math.min(top, g.t); if (g.breakAfter) { blocks.push({ y: keyAt(top), text: para }); para = ''; top = Infinity; } }
  if (para) blocks.push({ y: keyAt(top), text: para });
  turned.forEach((t, k) => { if (!vTurned.has(k) && !t.space) blocks.push({ y: keyAt(t.tx[5]), text: t.text }); });
  blocks.sort((a, b) => a.y - b.y);
  return blocks.map((b) => b.text).join('\n');
}

/** What goes between a line and the next when they are read as one text: nothing after a hyphen that breaks a
 *  word (a soft hyphen goes altogether), nothing between characters of a script set without spaces (Chinese,
 *  Japanese, Korean, Thai), else a line break. */
export function joinBreak(before: string, next: string): string {
  if (!before) return '';
  const last = before[before.length - 1], first = next[0];
  if (last === '\u00ad') return '';
  if ((last === '-' || last === '\u2010') && /\p{Ll}/u.test(first)) return '';
  if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\u0e00-\u0e7f\u3001\u3002\uff0c\uff0e]/.test(last) && /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\u0e00-\u0e7f]/.test(first)) return '';
  return '\n';
}

/** `pad`: how far the box reaches past its letters, for the pointer: top, right, bottom, left (the page's pixels); `end`: the
 *  line ends with it, and the word. */
export type PlannedSpan = { text: string; left: number; top: number; size: number; scaleX: number; rtl: boolean; angle: number; b: number; end?: boolean; at?: WordPlace; pad?: number[] };
export type PlannedCol = { text: string; left: number; top: number; size: number; len: number; br: boolean; pad?: number[] };
export type TextPlan = { rot: number; w: number; h: number; spans: PlannedSpan[]; cols: PlannedCol[] };
export type PlanViewport = { width: number; height: number; scale: number; transform: number[]; rotation?: number };

/** Two things the cut into blocks leaves wrong, put right in the lines as they will be read: a line parted between two
 *  blocks (letters placed unevenly, as a scan's are) is one line again, and its blocks one; and a drop capital, taller
 *  than its lines and cut apart from them, comes before the line it begins. */
function mendOrder(lines: { words: Word[]; b: number }[], rtl: boolean): void {
  for (let i = lines.length - 1; i >= 0; i--) if (!lines[i].words.length) lines.splice(i, 1);
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i - 1], q = lines[i]; if (p.b === q.b) continue;
    const l = Math.min(...q.words.map((w) => w.l)), r = Math.max(...q.words.map((w) => w.r)), z = q.words[0];
    const near = p.words.reduce((a, w) => { const g = Math.max(l - w.r, w.l - r); return g < a.g ? { g, w } : a; }, { g: Infinity, w: p.words[0] }), h = Math.min(near.w.h, z.h);
    if (Math.abs(near.w.y - z.y) > h * 0.4 || Math.max(near.w.h, z.h) > h * 1.5 || near.g < -h * 0.3 || near.g > h * 1.5) continue;
    const from = q.b, at = p.words.findIndex((w) => (rtl ? w.r <= l + h * 0.3 : w.l >= r - h * 0.3)); p.words.splice(at < 0 ? p.words.length : at, 0, ...q.words); lines.splice(i--, 1);
    for (const x of lines) if (x.b === from) x.b = p.b;
  }
  const hs = lines.flatMap((x) => x.words.map((w) => w.h)).sort((a, b) => a - b), usual = hs[hs.length >> 1];
  for (let i = 0; i < lines.length; i++) {
    const cap = lines[i].words[0]; if (lines[i].words.length > 1 || cap.h < usual * 1.8 || [...cap.text].length > 3) continue;
    // (The line beside its top, starting where it ends.)
    const top = cap.y - cap.h * 0.8;
    const to = lines.findIndex((x) => { const w = x.words[0]; return w.h < cap.h * 0.7 && w.y > top && w.y - w.h < top + w.h && Math.abs(rtl ? cap.l - w.r : w.l - cap.r) < w.h * 1.5; });
    if (to < 0) continue;
    const [x] = lines.splice(i, 1), at = to > i ? to - 1 : to; x.b = lines[at].b; lines.splice(at, 0, x);
  }
}

/** Where every word's box goes on the page — pure arithmetic over pdf.js's text items, so it can run in a
 *  worker: `viewport` is the page as shown, `laid` the page upright (the same when it is not turned). */
export function planTextLayer(items: Item[], viewport: PlanViewport, laid: PlanViewport): TextPlan {
  const dbg = (globalThis as { krDebugItems?: string }).krDebugItems;
  if (dbg) for (const it of items) if (typeof it.str === 'string' && (dbg.startsWith('@') ? it.transform[4] > +dbg.slice(1) : it.str.includes(dbg))) console.warn('KR item', JSON.stringify([it.str, +it.transform[4].toFixed(1), +it.transform[5].toFixed(1), +it.width.toFixed(1), it.dir, it.fontName, +Math.atan2(it.transform[1], it.transform[0]).toFixed(2), +Math.hypot(it.transform[2], it.transform[3]).toFixed(1)]));
  // A page shown turned (its /Rotate): the text is laid out as the page was written, upright, and each box
  // is then turned with the page.
  const rot = ((viewport.rotation ?? 0) % 360 + 360) % 360;
  const { blocks, vert, turned, vTurned } = layText(items, laid, true);
  if (dbg) console.warn('KR blocks', JSON.stringify(blocks.map((b) => [b.length, +Math.min(...b.map((l) => l[0].y)).toFixed(0), +Math.min(...b.flat().map((p) => p.l)).toFixed(0), +Math.max(...b.flat().map((p) => p.r)).toFixed(0), b[0].map((p) => p.text).join('').slice(0, 20)])));
  const W = viewport.width, H = viewport.height, W0 = laid.width, H0 = laid.height;
  const place = (x: number, y: number): [number, number] => (rot === 90 ? [H0 - y, x] : rot === 180 ? [W0 - x, H0 - y] : rot === 270 ? [y, W0 - x] : [x, y]);
  const rotRad = (rot * Math.PI) / 180;
  const spans: PlannedSpan[] = [];
  const span = (text: string, left: number, top: number, size: number, scaleX: number, rtl: boolean, b: number, angle = 0): PlannedSpan => {
    [left, top] = place(left, top);
    const sp: PlannedSpan = { text, left: +(100 * left / W).toFixed(3), top: +(100 * top / H).toFixed(3), size: +size.toFixed(2), scaleX: +scaleX.toFixed(4), rtl, angle: angle + rotRad, b };
    spans.push(sp); return sp;
  };
  // (What each box is on the page, to share the page out among them: the words' letters, and the columns of vertical writing.)
  const placed: Placed[] = []; const boxes: { l: number; r: number; done: (pad: number[], i: number) => void }[] = [];
  // Lines in reading order: block by block as the page was cut, and column by column where a block still has
  // columns (so a selection across the page copies as it is read), the right column first on a right-to-left page.
  const ordered: { line: Piece[]; words: Word[]; b: number }[] = [];
  const rtlOfPage = isRtlText(blocks.flat(2).map((p) => p.text).join(''));
  blocks.forEach((lines, b) => {
    const lineWords = lines.map((line) => wordsOf(line, rtlOfPage));
    const pageCols = findColumns(lineWords);
    const part = lines.map((line, i) => ({ line, words: lineWords[i], b }));
    if (pageCols) {
      const rtlPage = isRtlText(lineWords.flat().map((w) => w.text).join(''));
      const colOf = (w: Word) => pageCols.findIndex(([a, b2]) => (w.l + w.r) / 2 >= a && (w.l + w.r) / 2 < b2);
      // (A line that runs on across the gutter — the paragraph over a table, a heading — is not in the columns: it is read
      // whole, after the columns above it and before those below. It was cut there, its end read far from its start.)
      const across = (words: Word[]) => words.some((w, i) => { const p = words[i - 1]; return pageCols.some(([a]) => w.l < a - 1 && w.r > a + 1) || (p && colOf(p) !== colOf(w) && Math.max(w.l - p.r, p.l - w.r) < Math.max(w.h, p.h) * 0.75); });
      let k = 0, plain: typeof part = [], run: typeof part = [];
      const add = (xs: typeof part) => { if (!xs.length) return; ordered.push(...xs.map((x) => ({ ...x, b: b + k / 100 }))); k++; };
      const columns = () => {
        const byCol = pageCols.map((_, c) => run.map(({ line, words }) => ({ line, words: words.filter((w) => colOf(w) === c), b })).filter((x) => x.words.length)).filter((c) => c.length);
        const tall = byCol.map((c) => c.flatMap((x) => x.words.map((w) => w.y))).map((ys) => [Math.min(...ys), Math.max(...ys)]);
        // (Columns stand side by side: what only comes one below the other is read down the page.)
        if (tall.every(([t, e], i) => tall.every(([t2, e2], j) => i === j || e < t2 || e2 < t))) plain.push(...run);
        else { add(plain); plain = []; for (const c of rtlPage ? byCol.reverse() : byCol) add(c); }
        run = [];
      };
      for (const x of part) if (across(x.words)) { if (run.length) columns(); plain.push(x); } else run.push(x);
      columns(); add(plain); return;
    }
    ordered.push(...part);
  });
  mendOrder(ordered, rtlOfPage);
  for (const [n, { line, words, b }] of ordered.entries()) {
    if (dbg && line.some((p) => p.text.includes(dbg))) console.warn('KR line', JSON.stringify(line.map((p) => [p.text, +p.l.toFixed(1), +p.r.toFixed(1), +p.y.toFixed(1), +p.h.toFixed(1), !!p.space, !!p.keep])));
    words.forEach((wd, i) => {
      const last = i === words.length - 1;
      // A word box covers exactly its letters; the space after it (for copying with the keyboard) hangs
      // outside the box, on the side the next word comes from.
      const natural = Math.max(1, measure(wd.text, wd.h));
      const k = Math.max(0.05, (wd.r - wd.l) / natural);
      const text = last ? wd.text : `${wd.text} `;
      const gap = last ? 0 : measure(' ', wd.h) * k;
      const left = wd.rtl ? wd.l - gap : wd.l, top = wd.y - wd.h * 0.82;
      const sp = span(text, left, top, wd.h, k, wd.rtl, b), next = ordered[n + 1]?.words[0]?.text;
      if (last && !(next && joinBreak(wd.text, next) === '')) sp.end = true;
      const letters = { l: wd.l, t: top, r: Math.max(wd.r, wd.l + 0.5), b: top + wd.h };
      placed.push({ ...letters, block: b, line: n });
      boxes.push({ l: left, r: wd.rtl ? wd.r : wd.r + gap, done: (pad, i) => { sp.pad = pad; sp.at = { ...letters, gap, row: reaches[i].row, band: reaches[i].band }; } });
    });
  }
  // Columns: one box each, set vertically, in reading order; a paragraph's end is marked for copying.
  const cols: PlannedCol[] = [];
  for (const g of vert.segments) {
    const text = plainVerticalForms(g.text);
    const size = Math.max(1, g.r - g.l);
    const [gl, gt] = place(g.l, g.t);
    const col: PlannedCol = { text, left: +(100 * gl / W).toFixed(3), top: +(100 * gt / H).toFixed(3), size: +size.toFixed(2), len: g.b - g.t, br: !!g.breakAfter };
    cols.push(col);
    placed.push({ l: g.l, t: g.t, r: g.l + size, b: g.b, block: -2 - cols.length, line: -cols.length }); boxes.push({ l: g.l, r: g.l + size, done: (pad) => { col.pad = pad; } });
  }
  const reaches = reach(placed, { l: 0, t: 0, r: W0, b: H0 });
  boxes.forEach((x, i) => { const c = reaches[i].cell, p = placed[i]; x.done([p.t - c.t, c.r - x.r, c.b - p.b, x.l - c.l].map((v) => +Math.max(0, v).toFixed(1)), i); });
  for (const [k, t] of turned.entries()) {
    if (vTurned.has(k)) continue;
    const natural = Math.max(1, measure(t.text, t.h));
    span(t.text, t.tx[4] + t.h * 0.82 * Math.sin(t.angle), t.tx[5] - t.h * 0.82 * Math.cos(t.angle), t.h, Math.max(0.05, t.w / natural), isRtlText(t.text), -1, t.angle).end = true;
  }
  return { rot, w: W0, h: H0, spans, cols };
}

// The plan is worked out off the main thread when there is a worker for it (src/pdflayout.worker.ts): a page
// of a few hundred words costs tens of milliseconds, which on a phone was a hitch right after each scroll.
let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, { ok: (p: TextPlan) => void; fail: (e: unknown) => void }>();
const waitingText = new Map<number, { ok: (t: string) => void; fail: (e: unknown) => void }>();
function layoutWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./pdflayout.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; plan?: TextPlan; text?: string; error?: string }>) => {
      const wt = waitingText.get(e.data.id);
      if (wt) { waitingText.delete(e.data.id); if (typeof e.data.text === 'string') wt.ok(e.data.text); else wt.fail(new Error(e.data.error ?? 'text')); return; }
      const w = waiting.get(e.data.id); if (!w) return; waiting.delete(e.data.id); if (e.data.plan) w.ok(e.data.plan); else w.fail(new Error(e.data.error ?? 'layout'));
    };
    worker.onerror = () => { for (const w of waiting.values()) w.fail(new Error('layout worker')); for (const w of waitingText.values()) w.fail(new Error('layout worker')); waiting.clear(); waitingText.clear(); worker?.terminate(); worker = null; };
  } catch { worker = null; }
  return worker;
}
export async function planTextLayerAsync(items: Item[], viewport: PlanViewport, laid: PlanViewport): Promise<TextPlan> {
  const w = (globalThis as { krDebugItems?: string }).krDebugItems ? null : layoutWorker();
  if (!w) return planTextLayer(items, viewport, laid);
  const id = ++seq;
  const plain = (v: PlanViewport): PlanViewport => ({ width: v.width, height: v.height, scale: v.scale, transform: [...v.transform], rotation: v.rotation });
  try {
    return await new Promise<TextPlan>((ok, fail) => { waiting.set(id, { ok, fail }); w.postMessage({ id, items: items.map((it) => ({ str: it.str, transform: it.transform, width: it.width, height: it.height, dir: it.dir, fontName: it.fontName })), viewport: plain(viewport), laid: plain(laid) }); });
  } catch { return planTextLayer(items, viewport, laid); }
}

/** Fill `container` (a .textLayer the size of the page) with the page's words. */
export async function buildTextLayer(page: PDFPageProxy, viewport: { width: number; height: number; scale: number; transform: number[] }, container: HTMLElement): Promise<PdfTextLayer> {
  let cancelled = false;
  const handle = { cancel: () => { cancelled = true; } };
  const tc = await page.getTextContent();
  if (cancelled) return handle;
  const rot = (((viewport as { rotation?: number }).rotation ?? 0) % 360 + 360) % 360;
  const laid = rot ? page.getViewport({ scale: viewport.scale, rotation: 0 }) : viewport;
  const plan = await planTextLayerAsync(tc.items as Item[], { width: viewport.width, height: viewport.height, scale: viewport.scale, transform: viewport.transform, rotation: rot }, { width: laid.width, height: laid.height, scale: laid.scale, transform: laid.transform });
  if (cancelled) return handle;
  renderTextPlan(plan, container);
  return handle;
}

/** The planned boxes as elements in `container`. */
export function renderTextPlan(plan: TextPlan, container: HTMLElement): void {
  const frag = document.createDocumentFragment();
  container.dataset.rot = String(plan.rot); keepSize(container, { rot: plan.rot, w: plan.w, h: plan.h });
  // A box reaches past its letters (`pad`, the page's pixels) and the letters stay where they are: the padding is taken back
  // by the margin, and the turn and the stretch are about the letters' corner.
  const reaching = ([t, r, b, l]: number[], kx: number, ky = 1) => { t = +(t / ky).toFixed(1); l = +(l / kx).toFixed(1); return `padding:${t}px ${+(r / kx).toFixed(1)}px ${+(b / ky).toFixed(1)}px ${l}px;margin:-${t}px 0 0 -${l}px;transform-origin:${l}px ${t}px`; };
  // (A line break after a line's last word: boxes set by place have none between them, and web views of 2023 — a word held or
  // pressed twice — took it with the first word of the next line for one word, a table's cells all for one.)
  for (const sp of plan.spans) {
    const s = document.createElement('span');
    s.textContent = sp.text; if (sp.end) s.append(document.createElement('br'));
    s.dir = sp.rtl ? 'rtl' : 'ltr';
    if (sp.b >= 0) s.dataset.b = String(sp.b);
    s.style.cssText = `left:${sp.left}%;top:${sp.top}%;font-size:${sp.size}px;font-family:sans-serif;transform:${sp.angle ? `rotate(${sp.angle}rad) ` : ''}scaleX(${sp.scaleX});${sp.pad ? reaching(sp.pad, sp.scaleX) : ''}`;
    if (sp.at) keepPlace(s, sp.at);
    frag.appendChild(s);
  }
  for (const c of plan.cols) {
    const s = document.createElement('span');
    s.textContent = c.text; s.dataset.v = '1'; if (c.br) { s.dataset.br = '1'; s.append(document.createElement('br')); }
    const natural = Math.max(1, [...c.text].length * c.size);
    s.style.cssText = `left:${c.left}%;top:${c.top}%;font-size:${c.size}px;line-height:1;font-family:sans-serif;writing-mode:vertical-rl;transform:${plan.rot ? `rotate(${(plan.rot * Math.PI) / 180}rad) ` : ''}scaleY(${Math.max(0.05, c.len / natural).toFixed(4)})`;
    s.dataset.len = String(c.len);
    frag.appendChild(s);
  }
  container.appendChild(frag);
  // A column's length as laid out (fonts differ in how they set punctuation and digits upright): measured
  // once in place, and each column scaled to the length it has on the page.
  const cols = Array.from(container.querySelectorAll<HTMLElement>('span[data-len]'));
  if (cols.length) {
    // (offsetHeight is the layout size, before any transform, in the same units as the font size.)
    const lens = cols.map((el) => el.offsetHeight);
    cols.forEach((el, i) => {
      const k = lens[i] > 0 ? Math.max(0.05, +el.dataset.len! / lens[i]) : 1, pad = plan.cols[i].pad;
      if (lens[i] > 0) el.style.transform = `scaleY(${k.toFixed(4)})`; delete el.dataset.len;
      if (pad) el.style.cssText += reaching(pad, 1, k);
    });
  }
}

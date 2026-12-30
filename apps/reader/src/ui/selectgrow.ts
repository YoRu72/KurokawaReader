// A selection made larger, a step at a time: to the whole sentence, then the whole paragraph (the toolbar's button; three
// clicks in a PDF take the paragraph). Loaded when first asked for. A text book's paragraph is its block; a PDF has only
// lines (src/pdfwords.ts), put together here as a reader puts them: a first line set in, a line that stopped short.
import { lettersOf, isMark } from './rubytext';
import { wordPlace, type WordPlace } from '../pdfwords';

/** A paragraph as one text, and the way back from it to the page: each text node, and where in the text it begins. */
interface Passage { text: string; parts: { node: Text; at: number }[] }
type Spot = [Text, number];

/* ---------- a text book's paragraph ---------- */

/** The block an element's words are set in. (A drop capital floats, a block by its style: it is a letter of its paragraph.) */
function blockOf(el: Element | null, known: Map<Element, Element | null>): Element | null {
  if (!el) return null;
  let at = known.get(el); if (at !== undefined) return at;
  const cs = getComputedStyle(el), inline = /^(inline|ruby|contents)/.test(cs.display) || (cs.float !== 'none' && /^(SPAN|B|I|EM|STRONG|IMG|A|FONT|BIG)$/i.test(el.tagName));
  at = inline ? blockOf(el.parentElement, known) : el; known.set(el, at); return at;
}
function bookPassage(node: Text): Passage {
  const known = new Map<Element, Element | null>(), block = blockOf(node.parentElement, known) ?? node.parentElement!;
  const parts: Passage['parts'] = [], mine = (n: Node) => blockOf(n.parentElement, known) === block;
  // (Outwards from the word: its block may hold others, whose words are not this paragraph's; and two line breaks end one.)
  const gather = (back: boolean): string => {
    const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); w.currentNode = node; let text = '', breaks = 0, n: Node | null;
    while ((n = back ? w.previousNode() : w.nextNode())) {
      if (n.nodeName === 'BR') { if (++breaks > 1 || partsText(n)) break; text = back ? ' ' + text : text + ' '; continue; }
      if (n.nodeType !== 3 || isMark(n)) continue;
      const t = n as Text; if (!mine(t)) { if (t.data.trim()) break; continue; }
      if (t.data.trim()) breaks = 0;
      const s = plain(t);
      if (back) { for (const p of parts) p.at += s.length; parts.unshift({ node: t, at: 0 }); text = s + text; } else { parts.push({ node: t, at: text.length }); text += s; }
    }
    return text;
  };
  const before = gather(true); const lead = parts.length;
  const after = gather(false);
  const own = plain(node); for (const p of parts.slice(lead)) p.at += before.length + own.length;
  parts.splice(lead, 0, { node, at: before.length });
  return { text: before + own + after, parts };
}
/** Whether one line break parts two paragraphs, as in a book with a whole chapter in one block: after a sentence's end, one of
 *  the two lines a long one. (The lines of a verse or an address are short, and go together.) */
const partsText = (br: Node): boolean => {
  const line = (to: 'previousSibling' | 'nextSibling') => { let s = ''; for (let n = br[to]; n && n.nodeName !== 'BR' && s.length < 200; n = n[to]) s = to === 'nextSibling' ? s + n.textContent : n.textContent + s; return s.trim(); };
  const before = line('previousSibling'); return DONE.test(before) && (before.length > 120 || line('nextSibling').length > 120);
};
/** A node's text letter for letter, for the sentences: a line's end in the file is a space; a note's number after a full
 *  stop is not the next sentence's (it closes this one, as a bracket would). */
const plain = (t: Text): string => (t.parentElement?.closest('sup') && t.data.trim().length < 5 ? ')'.repeat(t.length) : t.data.replace(/[\r\n\t\u0085\u2028\u2029]/g, ' '));

/* ---------- a PDF's paragraph ---------- */

interface Line { words: Text[]; block: number; l: number; r: number; way: number; y: number; h: number; first: number; cell: boolean; cap: boolean; text: string; brk: boolean }

/** The lines of a page's text layer in reading order, each from side to side of the page; `way`: 1 when most of it is
 *  read from the right, -1 from the left. The white between a table's cells parts a line. */
function linesOf(layer: Element): Line[] {
  const rows: { words: Text[]; at: (WordPlace | undefined)[]; el: HTMLElement }[] = [];
  let last: WordPlace | undefined;
  for (const el of layer.children as HTMLCollectionOf<HTMLElement>) {
    const node = el.firstChild as Text | null; if (node?.nodeType !== 3 || !node.data.trim()) continue;
    const p = wordPlace(el), cur = rows[rows.length - 1];
    if (cur && p && last && p.row === last.row && cur.el.dataset.b === el.dataset.b) { cur.words.push(node); cur.at.push(p); } else rows.push({ words: [node], at: [p], el });
    last = p;
  }
  const out: Line[] = [], mid = <T>(xs: T[], f: (x: T) => number) => xs.map(f).sort((a, b) => a - b)[(xs.length - 1) >> 1];
  for (const { words, at, el } of rows) {
    const p0 = at[0], block = Number(el.dataset.b ?? 0);
    if (!p0) { out.push({ words, block, l: 0, r: 0, way: 0, y: 0, h: 0, first: 0, cell: false, cap: false, text: words[0].data, brk: !!el.dataset.br }); continue; }
    // (The white is looked for between words side by side on the page: a phrase in the other script, a note's number, are
    // read out of that order.)
    const wide = (p0.band[1] - p0.band[0]) * 2, cells: number[][] = []; let end = -Infinity;
    for (const k of words.map((_, i) => i).sort((a, b) => at[a]!.l - at[b]!.l)) { if (at[k]!.l - end > wide) cells.push([k]); else cells[cells.length - 1].push(k); end = Math.max(end, at[k]!.r); }
    for (const c of cells) c.sort((a, b) => a - b);
    for (const c of cells.sort((a, b) => a[0] - b[0])) {
      const ps = c.map((k) => at[k]!), ws = c.map((k) => words[k]), h = mid(ps, (p) => p.b - p.t);
      const l = Math.min(...ps.map((p) => p.l)), r = Math.max(...ps.map((p) => p.r));
      // (The first word: not a note's number out of the middle of the line; one at its edge begins the note.)
      const own = ws.filter((_, i) => ps[i].b - ps[i].t > h * 0.8), i = ps[0].l === l || ps[0].r === r ? 0 : ws.indexOf(own[0]), f = ps[i], w = ws[i].data.trimEnd(), one = w.split(' ')[0];
      out.push({ words: ws, block, l, r, way: Math.sign(ws.reduce((n, x) => n + (/\p{L}/u.test(x.data) ? x.data.length * (x.parentElement!.dir === 'rtl' ? 1 : -1) : 0), 0)), y: mid(ps, (p) => (p.t + p.b) / 2), h, cap: f.b - f.t > h * 1.8 && w.length < 4, first: (f.r - f.l) * one.length / w.length, cell: cells.length > 1, text: own.map((x) => x.data).join(''), brk: false });
    }
  }
  return out;
}
const isCap = (a: Line, b: Line | undefined): boolean => !!b && a.words.length === 1 && a.text.trim().length < 3 && a.h > b.h * 1.8;
const BULLET = /^\s*[\uf000-\uf0ff\u2022\u2023\u25aa\u25cf\u25e6\u2013\u2014*\u00b7-]\s/, NUMBER = /^\s*(?:[([]?(?:[0-9\u0660-\u0669]{1,2}|[a-z]|[\u0621-\u064a])\s?[.)\]-]|[.)-][0-9\u0660-\u0669]{1,2})\s/;
const DONE = /[.!?:\u061f\u061b\u06d4\u3002\uff01\uff1f\u2026]["'\u201d\u2019\u00bb)\]\d]*\s*$/;

/** Which of the lines begin a paragraph. */
function starts(ls: Line[]): boolean[] {
  const like = (a: Line, b: Line) => Math.max(a.h, b.h) <= Math.min(a.h, b.h) * 1.18;
  const steps = ls.slice(1).map((l, i) => (l.block === ls[i].block ? l.y - ls[i].y : 0)).filter((d, i) => d > ls[i].h * 0.6).sort((x, y) => x - y), pitch = steps[steps.length >> 1] ?? Infinity;
  // A column: the lines of the block set at the same size (the title over them may be wider). It is read from the right where
  // most of its lines are; not where they only share their left edge (`flush`): Arabic typed as a Latin paragraph.
  interface Col { back: boolean; flush: boolean; edges: [number, number][] }
  const cols = new Map<string, Col>();
  const col = (l: Line): Col => {
    const key = `${l.block} ${l.h}`; let c = cols.get(key); if (c) return c;
    const mine = ls.filter((x) => x.block === l.block && like(x, l));
    const even = (xs: number[]) => xs.sort((p, q) => p - q).filter((x, i) => x - xs[i - 1] < l.h * 0.1 || xs[i + 1] - x < l.h * 0.1).length;
    const arabic = mine.reduce((n, x) => n + x.way, 0) > 0, lefts = even(mine.map((x) => x.l)), flush = arabic && lefts > 2 && lefts > even(mine.map((x) => x.r)) * 3;
    // (Its edges, for the lines read from the left and for those read from the right: from their own.)
    const edges = [-1, 1].map((way): [number, number] => { const own = mine.filter((x) => x.way === way), of = flush || !own.length ? mine : own; return [Math.min(...of.map((x) => x.l)), Math.max(...of.map((x) => x.r))]; });
    cols.set(key, c = { back: arabic && !flush, flush, edges }); return c;
  };
  // (A line of Latin words in a column of Arabic is read with it, unless it keeps to the left edge, a paragraph of its own;
  // and the other way about.)
  const rtl = (l: Line) => { const { back, edges: { [+back]: [L, R] } } = col(l), near = back ? l.l - L : R - l.r, far = back ? R - l.r : l.l - L; return l.way && (l.way > 0) !== back && near < l.h * 0.5 && far > l.h * 0.5 ? !back : back; };
  const along = ([l, r]: number[], back: boolean) => (back ? [-r, -l] : [l, r]);
  // (The room left at a line's end; in a table of such Arabic up to the next cells, its edge being hidden among them.)
  const room = (l: Line, back: boolean) => { const { flush, edges: { [+back]: [L, R] } } = col(l), all = back ? l.l - L : R - l.r; return flush ? ls.reduce((n, x) => (x.cell && x.block === l.block && x.l > l.r ? Math.min(n, x.l - l.r) : n), all) : all; };
  let a: Line | undefined, begun = false, cap = false;
  return ls.map((b, i) => {
    const c = ls[i + 1], h = b.h, small = (x: Line | undefined) => !!x && b.h < x.h * 0.75 && Math.abs(b.y - x.y) < x.h * 0.8;
    // (A raised or lowered piece that came as a line of its own — an index in a formula — is not one.)
    if (a && !b.cell && (small(a) || small(c))) return false;
    const is = ((): boolean => {
      if (!a) return true;
      if (!a.h || !h) return a.brk || a.h !== h;   // (Vertical writing: the layer says where a paragraph ends.)
      if (a.cell || b.cell) return true;
      if (isCap(a, b)) return false;
      if (!like(a, b) || BULLET.test(b.text)) return true;
      const back = rtl(b), own = rtl(a), at = (x: Line, way = back) => along([x.l, x.r], way);
      const [from, to] = along(col(a).edges[+own], own), [from2, to2] = along(col(b).edges[+back], back), [af, ae] = at(a), [bf, be] = at(b), left = room(a, own), set = bf - from2, step = b.y - a.y;
      // The next column, or the text past a picture: the same paragraph when the line before ran to its edge, in mid-sentence.
      if (a.block !== b.block || step < 0) return Math.abs(step) < h * 0.5 || left > h * 1.2 || set > h * 0.7 || DONE.test(a.text) || /^\s*\p{Lu}/u.test(b.text) || Math.abs(to - from - to2 + from2) > (to2 - from2) * 0.15;
      if (step > Math.max(pitch === Infinity ? h * 2.2 : pitch * 1.3, h * 1.5)) return true;
      if (NUMBER.test(b.text) && (left > h || DONE.test(a.text))) return true;
      // (Centred lines, a heading's or a verse's, go together; not with lines that all begin at the edge under them.)
      const inset = Math.min(at(a, own)[0] - from, set, left, to2 - be) > h * 2;
      if (Math.abs(af + ae - bf - be) < h * 0.8 && (inset || (Math.abs(af - bf) > h * 0.5 && !(c?.block === b.block && Math.abs(at(c)[0] - bf) < h * 0.3)))) return false;
      if (left > b.first + h * 0.6) return true;   // (The next word had room on the line, and began another.)
      const onward = c && c.block === b.block && !c.cell ? at(c)[0] - bf : -Infinity;
      if (set > h * 0.7 && set < h * 8 && bf > af + h * 0.5) return !cap && !BULLET.test(a.text) && !NUMBER.test(a.text) && Math.abs(onward) > h * 0.3;
      return !cap && bf < af - h * 0.5 && !begun;   // (Lines that were set in, and this one is not.)
    })();
    cap = b.cap || isCap(b, c) || (cap && !is);
    a = b; begun = is; return is;
  });
}
function pagePassage(node: Text): Passage {
  const ls = linesOf(node.parentElement!.parentElement!), begins = starts(ls);
  let i = Math.max(0, ls.findIndex((l) => l.words.includes(node))), j = i + 1;
  while (i > 0 && !begins[i]) i--;
  while (j < ls.length && !begins[j]) j++;
  const parts: Passage['parts'] = []; let text = '';
  ls.slice(i, j).forEach((l, k, all) => {
    const prev = all[k - 1];
    // (A line's end is a space; not after a hyphen that cuts a word, a drop capital, or in a script set without spaces.)
    if (prev && !/\s$/.test(text) && !isCap(prev, l) && !/[-\u2010\u00ad\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]$/.test(text)) text += ' ';
    for (const w of l.words) {
      const p = wordPlace(w.parentElement!), note = p && p.b - p.t < l.h * 0.8 && /^\s*[\d*\u2020\u2021,\u0660-\u0669]+\s*$/.test(w.data) && DONE.test(text);
      parts.push({ node: w, at: text.length }); text += note ? w.data.replace(/\S/g, ')') : w.data;
    }
  });
  return { text, parts };
}

/* ---------- sentences ---------- */

const SHORT = /(?:^|[\s("'\u201c\u00ab[.])(?:Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|Rev|Hon|Gen|Col|Capt|Lt|Sgt|Mme|Mlle|vs|cf|viz|ca|e\.g|i\.e|[A-Z]|[\u0621-\u064a])\.$/, SHORT_NUM = /(?:^|[\s(])(?:No|Nos|Figs?|Vol|vol|pp?|[Cc]h|Sec|Art|Eq|\u0635|\u062c)\.$/;
const SAID = /^[\u0648\u0641]?(?:\u0642\u0627\u0644|\u0642\u0627\u0644\u062a|\u0642\u0627\u0644\u0648\u0627|\u0642\u0644\u062a|\u0633\u0623\u0644|\u0633\u0623\u0644\u062a|\u0635\u0627\u062d|\u0635\u0627\u062d\u062a|\u0635\u0631\u062e|\u0635\u0631\u062e\u062a|\u0647\u062a\u0641|\u0647\u062a\u0641\u062a|\u0647\u0645\u0633|\u0647\u0645\u0633\u062a|\u0623\u062c\u0627\u0628|\u0623\u062c\u0627\u0628\u062a|\u0631\u062f|\u0631\u062f\u062a|\u062a\u0645\u062a\u0645)[\u064b-\u0652]*(?=[\s\u060c.])/;
/** Where the sentences of a text begin. */
export function sentences(text: string, lang?: string): number[] {
  let cuts: number[];
  try { cuts = Array.from(new Intl.Segmenter(lang || undefined, { granularity: 'sentence' }).segment(text), (s) => s.index); } catch { cuts = [0, ...Array.from(text.matchAll(/[.!?\u061f\u06d4]["'\u201d\u2019\u00bb)]*\s+|[\u3002\uff01\uff1f]/g), (m) => m.index + m[0].length)]; }
  // (Speeches begun with dashes, run on in one paragraph: the segmenter takes a dash after a full stop as going on.)
  for (const m of text.matchAll(/[.!?\u061f\u06d4\u2026]["'\u201d\u2019\u00bb)]*\s+(?=[\u2013-\u2015]\s*\p{L})/gu)) cuts.push(m.index + m[0].length);
  cuts = [...new Set(cuts)].sort((a, b) => a - b);
  const out = [0];
  for (let k = 1; k < cuts.length; k++) {
    let i = cuts[k]; while (/[\s(\[\u201c\u2018\u00ab\u300c\u300e\uff08]/.test(text[i - 1]) && /\S/.test(text.slice(out[out.length - 1], i - 1))) i--;   // (An opening quote or bracket belongs to what it opens.)
    const before = text.slice(out[out.length - 1], i).trimEnd(), after = text.slice(i, cuts[k + 1] ?? text.length);
    // Not a sentence's end: an abbreviation or an initial, a list's number, a small letter after it («“What?” he said»),
    // and in Arabic who said what was just quoted (unless he goes on to say: «قال:»).
    if (SHORT.test(before) || (SHORT_NUM.test(before) && /^[\d\u0660-\u0669]/.test(after)) || /^\s*[([]?[\p{N}]{1,3}[.)\]]*$/u.test(before) || /^(?:\p{Ll}|[\u00bb\u201d\u2019)\]\u300d\u300f](?!\p{L}))/u.test(after.trimStart()) || !/[\p{L}\p{N}]/u.test(after)) continue;
    if (/["'\u201d\u2019\u00bb\u300d\u300f]$/.test(before) && (/^\u3068/.test(after) || (SAID.test(after.trimStart()) && !after.includes(':')))) continue;
    out.push(i);
  }
  return out;
}
/** The sentence round a letter. (A very long one in Arabic, whose clauses end with «؛», is taken by the clause.) */
function sentenceAt(text: string, i: number, lang?: string): [number, number] {
  const cuts = sentences(text, lang); let k = cuts.length - 1; while (k > 0 && cuts[k] > i) k--;
  let a = cuts[k], b = cuts[k + 1] ?? text.length;
  if (b - a > 320) { const p = text.lastIndexOf('\u061b', i - 1), q = text.indexOf('\u061b', i); if (p >= a) a = p + 1; if (q >= 0 && q < b) b = q + 1; }
  return [a, b];
}

/* ---------- the steps ---------- */

const same = (a: Range, b: Range): boolean => a.startContainer.isConnected && b.startContainer.isConnected && !a.compareBoundaryPoints(Range.START_TO_START, b) && !a.compareBoundaryPoints(Range.END_TO_END, b);

/** The whole sentences (`step` 1) or paragraphs (2) `range` touches, or null when there is nothing to take. */
export function whole(range: Range, step: number, lang?: string): Range | null {
  const ends = lettersOf(range); if (!ends) return null;
  const [[n1, o1], [n2, o2]] = ends, passage = (n: Text) => (n.parentElement?.parentElement?.classList.contains('textLayer') ? pagePassage(n) : bookPassage(n));
  const p = passage(n1), q = p.parts.some((x) => x.node === n2) ? p : passage(n2);
  const at = (x: Passage, n: Text, o: number) => (x.parts.find((y) => y.node === n)?.at ?? 0) + o;
  let a = step > 1 ? 0 : sentenceAt(p.text, at(p, n1, o1), lang)[0], b = step > 1 ? q.text.length : sentenceAt(q.text, at(q, n2, o2) - 1, lang)[1];
  while (/\s/.test(p.text[a] ?? '')) a++;
  while (b > 0 && /\s/.test(q.text[b - 1])) b--;
  const spot = (x: Passage, i: number): Spot => { let k = x.parts.length - 1; while (k > 0 && x.parts[k].at > i) k--; return [x.parts[k].node, Math.min(i - x.parts[k].at, x.parts[k].node.length)]; };
  const s = spot(p, a), e = spot(q, b - 1), out = document.createRange(); out.setStart(...s); out.setEnd(e[0], Math.min(e[1] + 1, e[0].length));
  return out;
}

/** The steps a selection has been taken through: the words first picked, and what was selected last; and the step to come
 *  (1 the sentence, 2 the paragraph, 0 the words first picked again). */
export interface Grown { from: Range | null; to: Range | null; next: number }
/** The step to come from what is selected. One that adds nothing is passed over. False when nothing is larger (a whole
 *  paragraph picked by hand). */
export function grow(g: Grown, now: Range, lang?: string): boolean {
  if (!g.from || !g.to || !same(now, g.to)) { g.from = now.cloneRange(); g.next = 1; }
  const from = g.from, letters = (r: Range) => { const e = lettersOf(r), x = document.createRange(); if (e) { x.setStart(...e[0]); x.setEnd(...e[1]); } return x; };
  // (The first step from `k` on that is larger than `than`; none: 0.)
  const larger = (k: number, than: Range): [number, Range | null] => { for (; k < 3; k++) { const r = whole(from, k, lang); if (r && !same(r, letters(than))) return [k, r]; } return [0, null]; };
  const [step, r] = g.next ? larger(g.next, now) : [0, null];
  if (!r && same(now, from)) return false;
  const to = r ?? from; g.to = to.cloneRange(); g.next = r ? larger(step + 1, r)[0] : 1;
  document.getSelection()?.setBaseAndExtent(to.startContainer, to.startOffset, to.endContainer, to.endOffset);
  return true;
}

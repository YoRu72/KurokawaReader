// Turning the pieces of text a PDF exposes into readable lines — shared by copying from the
// PDF viewer and by PDF → DOCX/EPUB conversion.
//
// A piece is a run of text with its horizontal extent; pieces on one line are put in reading
// order by where they start (their origin), not where the browser's fallback font says they end.
// Word breaks come from the PDF's own drawn spaces when it marks them (U+2009, see
// scripts/patch-pdfjs.mjs), otherwise from the gaps between pieces.

export type LinePiece = { text: string; l: number; r: number; h: number; keep?: boolean };

const RTL_CHAR_G = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g;
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
// Arabic harakat, shadda, sukun, superscript alef, Quranic marks; Hebrew points.
export const COMBINING = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0591-\u05C7]/;

/** A virama (the mark that joins Indic consonants into a conjunct): a piece ending in one has not ended its
 *  word, whatever the gap after it — the conjunct's own glyph is wider than the advance the PDF gave it. */
export const VIRAMA_END = /[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA\u0E3A\u1039\u1B44\uA9C0]$/;

/** Control characters (glyphs with no Unicode) are not text. */
export function cleanPdfText(s: string): string {
  // (A kasratan never stands before an alef: a font's map that says so meant the fathatan of «ـًا».)
  // (Nor does a letter carry one haraka twice: a map that names a ligature with its mark, the mark drawn apart
  // too, gives it twice.)
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD\u200B]/g, '').replace(/\u00A0/g, ' ').replace(/\u064D(?=\u0627)/g, '\u064B').replace(/[\u064B-\u0652\u0670]{2,}/g, (m) => [...new Set(m)].join(''));
}

export function isRtlText(s: string): boolean {
  return (s.match(RTL_CHAR_G) ?? []).length > (s.match(/[A-Za-z\u00C0-\u024F]/g) ?? []).length;
}

const RTL_STOP = /[\u060D\u061B\u061E\u061F]/;
/** Punctuation alone (no letters, no digits) — a closing quote and the comma after it, "،»" — comes from
 *  pdf.js in drawing order; on a right-to-left line it reads the other way round ("»،"). */
export function logicalNeutral(s: string, rtlLine: boolean): string {
  // (Not one holding «؛» or «؟»: letters of the Arabic script to pdf.js, which has turned the piece already.)
  if (!rtlLine || [...s.trim()].length < 2 || /[\p{L}\p{N}]/u.test(s) || RTL_STOP.test(s)) return s;
  return [...s].reverse().join('');
}

/** A drawn space lying inside a word's own box (a writer that draws the space and then sets the word back
 *  over it) separates nothing: such markers go. `isSpace` tells the markers. */
export function dropBuriedSpaces<T extends { l: number; r: number; text: string; h?: number }>(line: T[], isSpace: (p: T) => boolean): T[] {
  const words = line.filter((p) => !isSpace(p) && p.text.trim());
  // (A space of no width — a writer that moves the next word along itself — drawn at a word's very edge stands
  // between words, not in one: a hair inside the box, as rounding leaves it, does not bury it, when the next
  // word stands clear of that edge (a space of no width where two pieces of a word touch is no word break). It
  // is set just outside that edge, so that it is read on the side of the word it stands on.)
  const out: T[] = [];
  for (const p of line) {
    if (!isSpace(p)) { out.push(p); continue; }
    let at: T | null = p;
    for (const q of words) {
      if (Math.min(q.r, p.r) - Math.max(q.l, p.l) <= (p.r - p.l) * 0.5) continue;
      const h = p.h ?? q.h ?? 10, edge = Math.max(0.3, h * 0.05), cx = (p.l + p.r) / 2;
      // (A space told wider than any space is, as the page steps on from it over the next word — to a haraka drawn
      // before its letters: it stands before that word when a space's width of it lies clear of the word's box.)
      if (p.r - p.l > h * 0.5 && Math.max(q.l - p.l, p.r - q.r) >= h * 0.15) { at = q.l - p.l > p.r - q.r ? { ...at!, r: q.l } : { ...at!, l: q.r }; continue; }
      if (p.r - p.l > edge || (cx > q.l + edge && cx < q.r - edge)) { at = null; break; }
      const left = cx - q.l < q.r - cx;
      // (How far the nearest word on that side stands from the edge.)
      let clear = Infinity;
      for (const w of words) if (w !== q) clear = Math.min(clear, left ? (w.l < q.l ? q.l - w.r : Infinity) : (w.r > q.r ? w.l - q.r : Infinity));
      if (!(clear > h * 0.1 && clear < Infinity)) { at = null; break; }
      const x = left ? q.l - 0.01 : q.r + 0.01;
      at = { ...at!, l: x, r: x };
    }
    if (at) out.push(at);
  }
  return out;
}

/** Text that ends with a letter written joined to what follows it: «بـ», or a «و», «ف», «ك», «ل» alone. What comes then
 *  is a word, so a bracket there opens. («هـ» is the year's sign, «(ت ٦٧٢هـ)»: nothing comes after it.) */
const PROCLITIC = /(?:[\u0620-\u0646\u0648-\u064A][\u064B-\u0652]*\u0640+|(?:^|[\s(\[«"،.])[وفكل][\u064B-\u0652]*)$/;

/** A number, or several with their signs between them, and a bracket on the last one. */
const NUMBER_THEN = /^[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[\s/\-\u2013\u060C,:.]*[0-9\u0660-\u0669\u06F0-\u06F9]+)*\.?([()[\]])/;

/** Inside one piece, a bracket type written one way only ("[النور: ٤٥[" — a PDF that names both by one
 *  glyph) is made to pair up: opening, closing, opening… `joined`: the word before the piece, or after it, touches it
 *  (no space between): a bracket there belongs to that word; `line`: the line's text before the piece and after it. */
export function balanceBrackets(text: string, joined: { before?: boolean; after?: boolean; line?: [string, string] } = {}): string {
  // (A piece that is a bracket alone was settled by where it stands — fixLoneBrackets: "(" before "١" is an
  // opening one, not a word ending with one.)
  if (!BRACKET_CHAR.test(text) || !/[\p{L}\p{N}]/u.test(text)) return text;
  let out = text;
  // A bracket named by its shape in a font set for right-to-left text comes out mirrored: a word that begins
  // with a closing bracket (")فقه") or ends with an opening one ("اللغة(") is turned the right way round.
  const OPEN = '([{«﴿', CLOSE = ')]}»﴾';
  const ci = CLOSE.indexOf(out[0]); if (ci >= 0 && !joined.before && !out.includes(OPEN[ci])) out = OPEN[ci] + out.slice(1);
  // (Not where a bracket opens: after a letter written before the next word — «و(», «بـ(» — or with that word on it.)
  const oi = OPEN.indexOf(out[out.length - 1]); if (oi >= 0 && !joined.after && !out.includes(CLOSE[oi]) && !PROCLITIC.test((joined.before ? '\u0621' : '') + out.slice(0, -1))) out = out.slice(0, -1) + CLOSE[oi];
  // («فـ)» with its word on it: the same bracket, named by its shape. So is one a word ends with that touches a number
  // whose own bracket comes after it, «أحمد)١٩٣/٥)», when none is open before it on the line.)
  const ki = CLOSE.indexOf(out[out.length - 1]);
  if (ki >= 0 && joined.after && !out.includes(OPEN[ki])) {
    const [had, next] = joined.line ?? ['', ''], own = NUMBER_THEN.exec(next)?.[1];
    if (PROCLITIC.test((joined.before ? '\u0621' : '') + out.slice(0, -1)) || (own && (own === OPEN[ki] || own === CLOSE[ki]) && had.lastIndexOf(OPEN[ki]) <= had.lastIndexOf(CLOSE[ki]))) out = out.slice(0, -1) + OPEN[ki];
  }
  for (const [o, c] of [['(', ')'], ['[', ']'], ['{', '}'], ['«', '»']]) {
    const no = [...out].filter((x) => x === o).length, nc = [...out].filter((x) => x === c).length;
    if (no + nc < 2 || (no && nc)) continue;
    let k = 0; out = [...out].map((x) => (x === o || x === c ? (k++ % 2 ? c : o) : x)).join('');
  }
  return out;
}

/**
 * Brackets inside the words of a right-to-left line, turned the right way as the line is read: a font set for
 * Arabic names a bracket by its mirrored shape, so what counts is where it stands — a bracket that begins a
 * word, or comes while none is open, opens; one that ends a word, or comes while one is open, closes. A piece
 * that is nothing but a bracket (and stops) was settled by its neighbours already and only moves the count.
 */
const BRACKET_CHAR = /[()[\]{}«»﴾﴿]/;
export function orientBrackets(text: string, depth: { n: number }): string {
  if (!BRACKET_CHAR.test(text)) return text;
  const OPEN = '([{«﴿', CLOSE = ')]}»﴾';
  const chars = [...text];
  const lone = chars.every((c) => OPEN.includes(c) || CLOSE.includes(c) || /[\s.,،؛:!?؟]/.test(c));
  const body = chars.map((c, i) => ({ c, i })).filter(({ c }) => !/[\s.,،؛:!?؟]/.test(c));
  return chars.map((c, i) => {
    const k = OPEN.indexOf(c) >= 0 ? OPEN.indexOf(c) : CLOSE.indexOf(c);
    if (k < 0) return c;
    if (lone) { depth.n = Math.max(0, depth.n + (OPEN.includes(c) ? 1 : -1)); return c; }
    const first = body.length > 0 && body[0].i === i, last = body.length > 0 && body[body.length - 1].i === i;
    // (Nor does one close after «بـ» or «و», whose word comes next: «بـ(لولا)», «و( كتاب)».)
    const to = chars.slice(0, i).join(''), opens = depth.n > 0 ? false : first || !last || (OPEN.includes(c) && (PROCLITIC.test('\u0621' + to) || PROCLITIC.test(to)));
    depth.n = Math.max(0, depth.n + (opens ? 1 : -1));
    return opens ? OPEN[k] : CLOSE[k];
  }).join('');
}

/** Each bracket's [opening, closing] form. */
export const BRACKETS: Record<string, [string, string]> = { '(': ['(', ')'], ')': ['(', ')'], '[': ['[', ']'], ']': ['[', ']'], '{': ['{', '}'], '}': ['{', '}'], '«': ['«', '»'], '»': ['«', '»'], '﴾': ['﴿', '﴾'], '﴿': ['﴿', '﴾'] };

/**
 * Brackets drawn on their own, in reading order: whether each opens or closes. A PDF may name a bracket by its
 * shape (which is mirrored on a right-to-left line) or use one name for both; what counts is where its words
 * are — an opening bracket clings to the word after it — and, where it clings to both sides ("و(سبحان"), that
 * brackets pair up. Returns the corrected text of each piece.
 */
export function fixLoneBrackets<T extends { text: string; l: number; r: number; h: number; sup?: boolean; side?: 0 | 1 }>(seq: T[], rtl: boolean): string[] {
  const out = seq.map((p) => p.text);
  const depth = new Map<string, number>();
  // (Only letters and digits tell: a bracket clings to punctuation either way — «».»، .)
  const word = (p: T | undefined) => !!p && /[\p{L}\p{N}]/u.test(p.text);
  // (The word a piece ends: with the pieces before it that touch it — «عمر» and «و» are one word.)
  const wordTo = (k: number) => { let w = seq[k].text; while (k > 0 && seq[k - 1].text.trim() && seq[k - 1].text !== '\u2009' && Math.abs(rtl ? seq[k - 1].l - seq[k].r : seq[k].l - seq[k - 1].r) < seq[k].h * 0.15) w = seq[--k].text + w; return w; };
  let shut = -1; // the bracket that closes an empty pair, settled with the one that opens it
  for (let i = 0; i < seq.length; i++) {
    if (i === shut) continue;
    // (Most pieces hold no bracket at all: nothing to settle, nothing to count.)
    if (!BRACKET_CHAR.test(seq[i].text)) continue;
    // (The brackets of a raised note number open and close among themselves, inside a bracket of the text or not.)
    const t0 = seq[i].text.trim(), up = seq[i].sup ? '^' : '';
    // A bracket alone, or with punctuation only ("،(" — a closing bracket and the comma after it).
    const bs = [...t0].filter((ch) => BRACKETS[ch]);
    const t = bs.length === 1 && !/[\p{L}\p{N}]/u.test(t0) ? bs[0] : t0;
    const pair = BRACKETS[t];
    if (!pair) {
      // (Brackets inside longer pieces count too: "[النور:" opens what a lone "]" later closes.)
      for (const ch of t) { const pr = BRACKETS[ch]; if (pr) depth.set(pr[0] + up, Math.max(0, (depth.get(pr[0] + up) ?? 0) + (ch === pr[0] ? 1 : -1))); }
      continue;
    }
    const p = seq[i];
    let a = i - 1; while (a >= 0 && !word(seq[a])) a--;
    let b = i + 1; while (b < seq.length && !word(seq[b])) b++;
    const prev = a >= 0 ? seq[a] : undefined, next = b < seq.length ? seq[b] : undefined;
    if (!prev && !next) continue;
    const gap = (x: T | undefined, after: boolean) => (!x ? Infinity : rtl ? (after ? p.l - x.r : x.l - p.r) : (after ? x.l - p.r : p.l - x.r));
    // (A word with its stops on it — «المتوسط...)» — is as near as the widest gap on the way to it, and stops before the
    // bracket with a space before them, «المتوسط ...)», stand for it. A stop after it, «زيد)، عمرو», is near nothing.)
    const near = (w: number, step: number, g0: number) => { let g = -Infinity; for (let k = i; k !== w; k += step) { if (k + step !== w && !/^[.,،؛:!?؟\u2026]+$/.test(seq[k + step].text.trim())) return k === i || step > 0 || seq[k + step].text.trim() ? g0 : g; g = Math.max(g, rtl === (step > 0) ? seq[k].l - seq[k + step].r : seq[k + step].l - seq[k].r); } return g; };
    const gPrev = prev ? near(a, -1, gap(prev, false)) : Infinity, gNext = next ? near(b, 1, gap(next, true)) : Infinity;
    const d = depth.get(pair[0] + up) ?? 0;
    // (An empty pair — «[ ] Yes», a box to tick — holds no words to tell by: the two go together, the first opening. Left to right their own
    // names say so; right to left, where neither clings to a word.)
    let j = i + 1; while (j < seq.length && !seq[j].text.trim()) j++;
    const o = seq[j]?.text.trim(), clings = (x: T, y: T | undefined, after: boolean) => !!y && (rtl === after ? x.l - y.r : y.l - x.r) < p.h * 0.15;
    if (t0 === t && o && o !== t && BRACKETS[o]?.[0] === pair[0] && (rtl ? d === 0 && !clings(p, prev, false) && !clings(seq[j], next, true) : t === pair[0])) {
      out[i] = seq[i].text.replace(t, pair[0]); out[j] = seq[j].text.replace(o, pair[1]); shut = j; continue;
    }
    // (A stop right after it — «).», «)،» — closes it; so does one right before it while one is open: «؟)». After a letter
    // written joined to the next word it opens: «بـ(», «و(».)
    const said = [...t0.replace(/\s/g, '')], read = (p as { ordered?: boolean }).ordered || RTL_STOP.test(t0) || !rtl ? said : said.reverse();
    const k = read.indexOf(t), after = k >= 0 ? read.slice(k + 1).join('') : '', ahead = k > 0;
    const open = p.side !== undefined && ltrFree(prev, next) ? p.side === 0 : rtl && /^[.,،؛:!]$/.test(after) ? false : rtl && !ahead && prev && prev === seq[i - 1] && gPrev < p.h * 0.15 && PROCLITIC.test(wordTo(i - 1)) ? true
      : ahead && d > 0 && gNext > p.h * 0.15 ? false : Math.abs(gPrev - gNext) > p.h * 0.15 ? gNext < gPrev : d === 0;
    depth.set(pair[0] + up, Math.max(0, d + (open ? 1 : -1)));
    out[i] = seq[i].text.replace(t, pair[open ? 0 : 1]);
  }
  return out;
}

/** No Latin word stands beside the bracket: there it is drawn the left-to-right way. */
const ltrFree = (prev?: { text: string }, next?: { text: string }) => ![prev, next].some((p) => p && /\p{Script=Latin}/u.test(p.text));

/** On a page's right-to-left lines one glyph of a font is always the same bracket — a font draws «(» and «)» with two —
 *  so where its words leave it open («(كتابك )في», typed so; «و( كتاب»), the glyph is what it is in the page's other
 *  places: `side` 0 opens, 1 closes. `keyOf`: the piece's font and kind of bracket, «|», its glyph. Told by three places at
 *  least, three in four of them alike — what the pair's other glyph closes this one opens, so its places count too; a font
 *  that draws both with one glyph tells nothing. */
export function sideBrackets<T extends { text: string; l: number; r: number; h: number; sup?: boolean; side?: 0 | 1 }>(lines: T[][], keyOf: (p: T, bracket: string) => string | undefined): void {
  const seen = new Map<string, { p: T[]; n: number; open: number }>(), word = /[\p{L}\p{N}]/u;
  for (const seq of lines) {
    if (!seq.some((p) => BRACKET_CHAR.test(p.text))) continue;
    const told = fixLoneBrackets(seq, true);
    seq.forEach((p, i) => {
      const bs = [...p.text].filter((c) => BRACKETS[c]); if (bs.length !== 1) return;
      // (One with its word in a piece, «[التكوير:», says by its place in it. Not «قال (», nor «بـ(», which open the next word's.)
      const t = p.text.trim(), on = word.test(t), at = t.indexOf(bs[0]), first = !at && /\S/.test(t[1] ?? '');
      if (on && !first && !(/^.[.,،؛:!?؟]*$/.test(t.slice(at)) && /\S$/.test(t.slice(0, at)) && !PROCLITIC.test(t.slice(0, at)))) return;
      let a = i - 1, b = i + 1; while (a >= 0 && !word.test(seq[a].text)) a--; while (b < seq.length && !word.test(seq[b].text)) b++;
      const k = ltrFree(seq[a], seq[b]) && ltrFree(p) ? keyOf(p, bs[0]) : undefined; if (!k) return;
      const v = seen.get(k) ?? seen.set(k, { p: [], n: 0, open: 0 }).get(k)!;
      v.n++; if (!on) v.p.push(p); if (on ? first : [...told[i]].some((c) => BRACKETS[c]?.[0] === c)) v.open++;
    });
  }
  const pairOf = (k: string) => k.slice(0, k.lastIndexOf('|') + 1);
  for (const [k, v] of seen) {
    const twin = [...seen].filter(([o]) => o !== k && pairOf(o) === pairOf(k)).map(([, t]) => t), other = twin.length === 1 ? twin[0] : { n: 0, open: 0 };
    const n = v.n + other.n, open = v.open + other.n - other.open;
    if (n >= 3 && Math.max(open, n - open) >= n * 0.75) for (const q of v.p) q.side = open * 2 > n ? 0 : 1;
  }
}

/** A right-to-left piece stored in drawing order (a mark before its letter, "ُه") is turned round to "هُ". */
/** `keep`: the piece is known to read in logical order already (its first mark is the previous letter's: the
 *  worker's `krLead`). */
export function logicalRtlPiece(s: string, keep = false): string {
  const core = s.trim();
  if (keep || !core || !COMBINING.test(core[0]) || !/[\u0600-\u06FF]/.test(core)) return s;
  // Only a single cluster (marks + one letter) is in drawing order; longer text with a stray mark in front is not.
  if ([...core].filter((c) => !COMBINING.test(c)).length !== 1) return s;
  const lead = s.match(/^\s*/)![0], trail = s.match(/\s*$/)![0];
  return trail + [...core].reverse().join('') + lead;
}

/**
 * On a right-to-left line read right to left, a run of left-to-right text (Latin words, with the numbers and
 * punctuation between them) is still read left to right: "Acme Corp", not "Corp Acme". Returns the sequence
 * with each such run turned round, and which items are in one.
 */
export function ltrRunsForward<T>(seq: T[], text: (x: T) => string): { seq: T[]; inRun: Set<T> } {
  const kind = (s: string) => (/[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/.test(s) ? 'L' : /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s) ? 'R' : /[0-9]/.test(s) ? 'N' : 'S');
  const k = seq.map((x) => kind(text(x)));
  const out = [...seq]; const inRun = new Set<T>();
  const weak = (i: number) => k[i] === 'L' || k[i] === 'N';
  for (let i = 0; i < k.length;) {
    if (k[i] !== 'L') { i++; continue; }
    let a = i; while (a > 0 && (weak(a - 1) || (k[a - 1] === 'S' && a - 2 >= 0 && weak(a - 2)))) a--;
    let b = i; while (b + 1 < k.length && (weak(b + 1) || (k[b + 1] === 'S' && b + 2 < k.length && weak(b + 2)))) b++;
    if (b > a) { const run = out.slice(a, b + 1).reverse(); out.splice(a, run.length, ...run); for (const x of run) inRun.add(x); }
    i = b + 1;
  }
  return { seq: out, inRun };
}

/**
 * On a right-to-left line read right to left, a number drawn in pieces — "١٩٧" "/" "٦", a date, a page range —
 * is still one number, which every reader lays out left to right: its pieces taken in the order they stand
 * from the left ("١٩٧/٦" as the page shows it, not "٦/١٩٧", which a reader would draw the other way round).
 * The pieces touch (or nearly): numbers apart from each other on the line stay where they are. The run is
 * made one piece.
 */
export function numberRunsForward<T extends { text: string; l: number; r: number; h: number }>(seq: T[]): T[] {
  const NUM = /^[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[.,/:\-\u2013\u066B\u066C][0-9\u0660-\u0669\u06F0-\u06F9]+)*$/;
  const SEP = /^[.,/:\-\u2013\u066B\u066C]$/;
  const out = [...seq];
  for (let i = 0; i < out.length; i++) {
    if (!NUM.test(out[i].text.trim())) continue;
    let j = i;
    // (Number, separator, number…: each next piece just to the left of the one before. Or digits and digits: a
    // number the page draws in two pieces — "١٤٤" and "٣" of "١٤٤٣" — is one number all the same, read from its left.)
    // (In one look: a number in another font or colour beside it is another number.)
    const look = (p: T) => { const q = p as { font?: string; color?: string; size?: number }; return `${q.font ?? ''}|${q.color ?? ''}`; };
    // (Touching: digit groups set a space apart — a telephone number's — stay apart.)
    const near = (a: T, b: T) => a.l - b.r < a.h * 0.08 && b.r <= a.l + a.h * 0.25 && Math.abs(a.h - b.h) < a.h * 0.15 && look(a) === look(b);
    for (;;) {
      // (Not «٦١٤-٦٢٠»: between Arabic digits a dash is laid out right to left with the words, the first number at the right.)
      if (j + 2 < out.length && SEP.test(out[j + 1].text.trim()) && NUM.test(out[j + 2].text.trim())
        && !(/[-\u2013]/.test(out[j + 1].text) && /[\u0660-\u0669]$/.test(out[j].text.trim()) && /^[\u0660-\u0669]/.test(out[j + 2].text.trim()))
        && out[j].l - out[j + 1].r < out[j].h * 0.25 && out[j + 1].l - out[j + 2].r < out[j].h * 0.25) j += 2;
      else if (j + 1 < out.length && NUM.test(out[j + 1].text.trim()) && near(out[j], out[j + 1])) j += 1;
      else break;
    }
    // (Made one piece, read as it stands from the left: its place on the line the number's whole width; the
    // glyphs it was drawn with are all its own.)
    if (j > i) {
      const run = out.slice(i, j + 1);
      const merged = { ...run[0], text: [...run].reverse().map((p) => p.text.trim()).join(''), l: Math.min(...run.map((p) => p.l)), r: Math.max(...run.map((p) => p.r)) };
      const cs = run.map((p) => (p as { codes?: unknown[] }).codes);
      if (cs.every((c) => Array.isArray(c))) (merged as { codes?: unknown[] }).codes = [...run].reverse().flatMap((p) => (p as { codes?: unknown[] }).codes!);
      out.splice(i, run.length, merged);
    }
  }
  return out;
}

const LTR_LETTER = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
const DIGITS_RUN = /^[\p{Nd}\u066B\u066C.,:/'\u2044-]+$/u;
/** Digits drawn one by one with the separators between them (a Chromium page sets "١/٢" as three glyphs) are
 *  one number, read left to right whatever the line's direction: such neighbours are joined into one piece. */
export function joinNumberRuns<T extends LinePiece>(line: T[]): T[] {
  const byX = [...line].sort((a, b) => a.l - b.l);
  const out: T[] = [];
  for (const p of byX) {
    const last = out[out.length - 1];
    const num = (x: T) => DIGITS_RUN.test(x.text) && /\p{Nd}/u.test(x.text);
    const sep = (x: T) => /^[.,:/'\u2044-]$/.test(x.text);
    if (last && (num(p) || (sep(p) && num(last))) && (num(last) || sep(last)) && p.l - last.r < Math.min(p.h, last.h) * 0.25) {
      out[out.length - 1] = { ...last, text: last.text + p.text, r: Math.max(last.r, p.r), l: Math.min(last.l, p.l) }; continue;
    }
    out.push(p);
  }
  // (A separator left dangling at the end of a number — "١٢." — was the sentence's, not the number's.)
  return out.length === line.length ? line : out;
}
/** One line of pieces (any order) → its text in reading order. `base` is the direction of the page or block
 *  the line belongs to: a line of both scripts (a Latin phrase in an Arabic paragraph, with an Arabic word
 *  after it) follows it, the way the page laid the line out, rather than whichever script has more letters. */
export function lineDirection(text: string, base?: boolean): boolean {
  return RTL_CHAR.test(text) && LTR_LETTER.test(text) && base !== undefined ? base : isRtlText(text);
}
export function joinLine<T extends LinePiece>(line: T[], base?: boolean): { text: string; rtl: boolean } {
  // One piece (the converter asks for each piece's own reading): nothing to sort, join or space — the same
  // result as the whole way below, without it.
  if (line.length === 1) {
    const p = line[0]; const rtl = lineDirection(p.text, base);
    if (p.text === '\u2009' || !p.text.trim()) return { text: '', rtl };
    let text = rtl ? orientBrackets(logicalNeutral(logicalRtlPiece(p.text, p.keep), true), { n: 0 }) : p.text;
    if (rtl && LTR_LETTER.test(text) && !RTL_CHAR.test(text)) { const m = /^([.,;:!?]+)(\S.*)$/.exec(text); if (m) text = m[2] + m[1]; }
    return { text: text.replace(/\s+/g, ' ').trim().replace(/^[\u064B-\u065F\u0670]+\s*/, ''), rtl };
  }
  const rtl = lineDirection(line.map((p) => p.text).join(''), base);
  line = joinNumberRuns(line);
  const sorted = dropBuriedSpaces(line, (p) => p.text === '\u2009').sort((a, b) => (rtl ? b.l - a.l || b.r - a.r : a.l - b.l || a.r - b.r));
  const fixed = fixLoneBrackets(sorted, rtl);
  sorted.forEach((p, i) => { if (fixed[i] !== p.text) sorted[i] = { ...p, text: fixed[i] }; });
  const marked = sorted.some((p) => p.text === '\u2009');
  const { seq: ordered, inRun } = rtl ? ltrRunsForward(sorted, (p) => p.text) : { seq: sorted, inRun: new Set<T>() };
  let s = '';
  let prev: LinePiece | null = null; let prevIn = false; const depth = { n: 0 }; let stop = '';
  for (const p of ordered) {
    // (A drawn space, however narrow — a justified line squeezes it — is a word break.)
    if (p.text === '\u2009' || !p.text.trim()) { if (s && !/\s$/.test(s)) s += ' '; continue; }
    const inR = inRun.has(p);
    // (The run of Latin ended: the stop kept from its first piece comes now, before anything else.)
    if (stop && !inR) { s = s.replace(/\s+$/, '') + stop + ' '; stop = ''; }
    let text = rtl ? orientBrackets(logicalNeutral(logicalRtlPiece(p.text, p.keep), true), depth) : p.text;
    // A Latin phrase on a right-to-left line that ends a sentence: the page set its full stop on its left, the
    // line's side (".Hello world" as drawn, the stop before the first word); read in order it comes last.
    if (rtl && (!inR || !prevIn) && LTR_LETTER.test(text) && !RTL_CHAR.test(text)) { const m = /^([.,;:!?]+)(\S.*)$/.exec(text); if (m) { text = m[2]; if (inR) stop = m[1]; else text += m[1]; } }
    if (prev) {
      // (Where the page draws its spaces, a gap is still a word break when it is wide: a stretched line may
      // set some words apart by position alone.)
      // (Within a left-to-right run the gap is measured left to right; across its ends, on the line's side.)
      const fwd = !rtl || (prevIn && inRun.has(p));
      const gap = fwd ? p.l - prev.r : prev.l - p.r;
      if (gap > Math.min(prev.h, p.h) * (marked ? 0.3 : 0.18) && !/\s$/.test(s) && !/^\s/.test(text) && !COMBINING.test(text[0]) && !VIRAMA_END.test(prev.text)) s += ' ';
    }
    s += text;
    // A piece inside the previous one (a mark over its letter) must not move the edge back.
    const fwdNow = !rtl || inRun.has(p);
    prev = prev && (fwdNow ? p.r < prev.r : p.l > prev.l) && prevIn === inR ? { ...p, l: Math.min(prev.l, p.l), r: Math.max(prev.r, p.r) } : p;
    prevIn = inR;
  }
  if (stop) s = s.replace(/\s+$/, '') + stop;
  // A haraka with no letter before it (at the start of the line) has lost its place: drop it.
  return { text: s.replace(/\s+/g, ' ').trim().replace(/^[\u064B-\u065F\u0670]+\s*/, ''), rtl };
}

const VOWEL = /[\u064B-\u0650\u0652]/;
/** The letter of a right-to-left piece a mark at `x` stands on, by the glyphs the page drew the piece with (`codes`:
 *  [code, text, x, y, em, advance]): its place among the piece's characters, or null when they do not tell. A letter that
 *  has its haraka gives a second one, drawn at its edge, to the letter beside it; the alef that ends a ligature («كا»)
 *  carries no fatha, sukun or shadda. */
function letterUnder(host: { codes?: [number, string, number, number, number, number, ...unknown[]][] }, chars: string[], x: number, mark: string): number | null {
  if (!host.codes) return null;
  const at = chars.map((c, k) => (COMBINING.test(c) ? -1 : k)).filter((k) => k >= 0);
  const slots: { ch: string; l: number; r: number; lig: number }[] = [];
  for (const [, t, gx, , em, adv] of [...host.codes].filter((u) => u[5] > 0 && u[1]).sort((a, b) => b[2] - a[2])) {
    const ls = [...t].filter((c) => !COMBINING.test(c)), w = (adv * em) / Math.max(1, ls.length);
    ls.forEach((ch, i) => slots.push({ ch, l: gx + (ls.length - 1 - i) * w, r: gx + (ls.length - i) * w, lig: i }));
  }
  const letter = (c: string) => /[\u0620-\u064A]/.test(c);
  if (slots.length !== at.length || slots.some((q, i) => q.ch !== chars[at[i]] && (letter(q.ch) || letter(chars[at[i]])))) return null;
  const has = (i: number) => { for (let k = at[i] + 1; k < chars.length && COMBINING.test(chars[k]); k++) if (VOWEL.test(chars[k])) return true; return false; };
  const on = (i: number) => i >= 0 && i < slots.length && letter(slots[i].ch) && slots[i].ch !== '\u0640';
  const off = (i: number) => Math.max(0, slots[i].l - x, x - slots[i].r);
  let i = -1; slots.forEach((_, k) => { if (on(k) && (i < 0 || off(k) < off(i))) i = k; });
  if (i < 0 || off(i) > slots[i].r - slots[i].l + 1) return null;
  if (slots[i].lig > 0 && slots[i].ch === '\u0627' && /[\u064E\u0651\u0652]/.test(mark)) i--;
  if (VOWEL.test(mark) && has(i)) {
    const { l, r } = slots[i], near = r - x < x - l ? i - 1 : i + 1;
    if (Math.min(r - x, x - l) < (r - l) * 0.4 && on(near) && !has(near) && slots[near].ch !== '\u0627') i = near;
  }
  return at[i];
}

const MARK_ONLY = /^[\u064B-\u065F\u0670\u06D6-\u06ED\s]+$/;
const LETTER = /[\u0620-\u063F\u0641-\u064A]/;
/** Two letters in one glyph («لح» in «وَالْحَرف»), a haraka told of the second, and now the second's own `mark`: the first
 *  one is the first letter's. `at` is the second letter's place in `chars`; true when they were put so. */
export function shareLigature(chars: string[], at: number, mark: string, codes?: [number, string, number, number, number, number, ...unknown[]][]): boolean {
  const had = chars[at + 1] ?? '', first = chars[at - 1] ?? '';
  if (!VOWEL.test(mark) || !VOWEL.test(had) || had === mark || VOWEL.test(chars[at + 2] ?? '') || !LETTER.test(chars[at]) || !LETTER.test(first) || /[\u0622\u0623\u0625\u0627]/.test(first + chars[at])) return false;
  if (!codes?.some((u) => u[1].includes(first + chars[at]))) return false;
  chars.splice(at, 2, had, chars[at], mark); return true;
}

/** Harakat reported on their own (drawn apart from their run, or high above the line) go back into the word
 *  they sit on, after the letter beneath them. Returns the pieces without the attached marks. */
export function attachMarks<T extends { text: string; l: number; r: number; y: number; h: number; codes?: [number, string, number, number, number, number, ...unknown[]][] }>(pieces: T[], onAttach?: (mark: T, host: T, base: string) => void): T[] {
  const marks = pieces.filter((p) => MARK_ONLY.test(p.text) && p.text.trim());
  if (!marks.length) return pieces;
  const hosts = pieces.filter((p) => !MARK_ONLY.test(p.text) && /[\u0600-\u06FF]/.test(p.text));
  const placed = new Set<T>();
  for (const m of marks) {
    const cx = (m.l + m.r) / 2;
    let host: T | null = null, best = Infinity, bestIn = false;
    for (const q of hosts) {
      const dy = Math.abs(q.y - m.y);
      if (dy > q.h * 1.3 || cx < q.l - 1 || cx > q.r + 1) continue;
      // (A mark placed by where its ink stands ("inked") at the very edge of two letters drawn apart on one
      // baseline is the one's whose box it stands in. A mark placed by its origin may well stand in the next one's.)
      const inside = !!(m as { inked?: boolean }).inked && cx >= q.l && cx <= q.r;
      if (dy < best - 0.05 || (Math.abs(dy - best) <= 0.05 && inside && !bestIn)) { best = dy; host = q; bestIn = inside; }
    }
    if (!host) continue;
    const chars = [...host.text];
    const bases = chars.map((c, k) => (COMBINING.test(c) || c === '\u0640' ? -1 : k)).filter((k) => k >= 0);
    if (!bases.length) continue;
    // Right-to-left: the letter whose glyph it stands over; not known, the share of the width from the right edge picks it.
    const f = Math.min(0.999, Math.max(0, (host.r - cx) / Math.max(1, host.r - host.l)));
    let at = letterUnder(host, chars, cx, m.text) ?? bases[Math.min(bases.length - 1, Math.floor(f * bases.length))];
    while (at + 1 < chars.length && COMBINING.test(chars[at + 1])) at++;
    // (The letter has that haraka already — named with its ligature by the font's map — : the drawn one is it.)
    let b0 = at; while (b0 > 0 && COMBINING.test(chars[b0])) b0--;
    if (!chars.slice(b0 + 1, at + 1).includes(m.text.trim()) && !shareLigature(chars, b0, m.text.trim(), host.codes)) chars.splice(at + 1, 0, m.text.trim());
    host.text = chars.join('');
    placed.add(m);
    // (The caller may keep what the mark was: its glyph, its own colour — "base" is the letter it went on.)
    onAttach?.(m, host, chars[bases.filter((k) => k <= at).pop() ?? at] ?? '');
  }
  return pieces.filter((p) => !placed.has(p));
}

/** Column bounds [from, to) across the page when the words fall into columns, else null: a gutter that no word
 *  crosses, with a good share of the words on each side of it, the two sides standing over the same height. */
export function findColumns(rows: { l: number; r: number; y: number; text: string; h?: number }[][]): [number, number][] | null {
  const ws = rows.flat().filter((w) => w.text.trim());
  // (Fewer than four lines, or than eight words, are never columns: a heading's words set apart are not.)
  if (ws.length < 8 || rows.filter((r) => r.some((w) => w.text.trim())).length < 4) return null;
  const hs = ws.map((w) => w.h ?? 0).filter((h) => h > 0).sort((a, b) => a - b); const em = hs.length ? hs[hs.length >> 1] : 10;
  const L = Math.min(...ws.map((w) => w.l)), R = Math.max(...ws.map((w) => w.r)); if (R - L < 100) return null;
  const step = (R - L) / 200;
  const lines = rows.map((r) => r.filter((w) => w.text.trim())).filter((r) => r.length);
  // (Lines with words on both sides of the gutter — a heading across the columns, a table — are few in a
  // page set in columns; many of them mean one column of lines of different lengths.)
  const bothMax = Math.max(1, Math.round(lines.length * 0.12));
  const gutters: [number, number][] = []; let open: number | null = null;
  for (let x = L + step; x < R - step; x += step) {
    let crossed = 0, left = 0, right = 0, lt = Infinity, lb = -Infinity, rt = Infinity, rb = -Infinity;
    for (const w of ws) {
      if (w.l < x - 0.5 && w.r > x + 0.5) { crossed++; if (crossed > ws.length * 0.04) break; continue; }
      if (w.r <= x) { left++; lt = Math.min(lt, w.y); lb = Math.max(lb, w.y); } else { right++; rt = Math.min(rt, w.y); rb = Math.max(rb, w.y); }
    }
    const span = Math.max(lb - lt, rb - rt), shared = Math.min(lb, rb) - Math.max(lt, rt);
    let both = 0;
    if (crossed <= ws.length * 0.04) for (const ln of lines) { if (ln.some((w) => w.r <= x) && ln.some((w) => w.l >= x)) { both++; if (both > bothMax) break; } }
    // (A heading or a table across both columns is let be: a few words may cross the gutter.)
    const isGutter = crossed <= ws.length * 0.04 && both <= bothMax && left >= ws.length * 0.2 && right >= ws.length * 0.2 && span > 0 && (shared >= span * 0.35 || (Math.min(lb - lt, rb - rt) === 0 && shared >= -40));
    if (isGutter && open === null) open = x; else if (!isGutter && open !== null) { gutters.push([open, x]); open = null; }
  }
  if (open !== null) gutters.push([open, R]);
  const wide = gutters.filter(([a, b]) => b - a >= Math.max(8, em * 0.8));
  if (!wide.length || wide.length > 3) return null;
  const bounds: [number, number][] = []; let from = -Infinity;
  for (const [a, b] of wide) { bounds.push([from, (a + b) / 2]); from = (a + b) / 2; }
  bounds.push([from, Infinity]);
  return bounds;
}


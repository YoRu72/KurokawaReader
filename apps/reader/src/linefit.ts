// PDF → Word: the page's lines reckoned back. A PDF is what is left of a sum: a program set words one after another, each as wide as its
// letters, as long as they fitted the measure, and began a new line with the first that did not. Turned round, every line of the page says two
// things of the measure it was set to: its words fit it, and with the next line's first word they would not. Word adds up the same way (each
// letter at its own width, the space after the last word free, nothing narrowed: read off 8,949 lines of a book it set). So where a
// paragraph's measure lies between what all its lines say, Word ends each of them where the page did.
import { JOINED } from './asprinted';
import type { Run } from './pdf2docx';

/** A line of the page as a word processor will set it: how wide its letters are of their own, and its first word. (Its spaces are as wide as the document's
 *  font has them, which is known once the whole of it is read.) `after`: its letters without the mark of the list it starts with, or of the note. */
export type Row = { own: number; word: number; after?: number };

/** The room a line must have to spare, and the next word must lack, for a program that adds up a hair otherwise to come to the same (points). */
const SURE = 0.35;

/** Of lines that have `left` over, and whose next word is `over` the room by so much: how far the measure's end is to be moved in (out where less than
 *  nothing) for as many of them as can be to end as they do — the nearest that does — and what the others' words are to be wider by, or
 *  narrower. `far`: how far the end may go, out and in. */
export function solveLines(rows: { left: number; over: number; own: number }[], far: [number, number]): { end: number; by: number[] } {
  const low = rows.map((r) => SURE - r.over).sort((a, b) => a - b), high = rows.map((r) => r.left - SURE).sort((a, b) => a - b);
  const under = (v: number[], x: number) => { let a = 0, z = v.length; while (a < z) { const m = (a + z) >> 1; if (v[m] < x) a = m + 1; else z = m; } return a; };
  const against = (x: number) => low.length - under(low, x + 1e-6) + under(high, x - 1e-6);
  let end = 0, least = against(0);
  for (const x of [...low, ...high]) { if (x < far[0] || x > far[1]) continue; const n = against(x); if (n < least || (n === least && Math.abs(x) < Math.abs(end))) { least = n; end = x; } }
  // (As round a measure as there is between it and the next line that would break; else as far from that one as there is room.)
  if (end) {
    const up = end > 0, next = up ? Math.min(high[under(high, end - 1e-6)] ?? Infinity, low[under(low, end + 1e-6)] ?? Infinity, far[1]) : Math.max(low[under(low, end + 1e-6) - 1] ?? -Infinity, high[under(high, end - 1e-6) - 1] ?? -Infinity, far[0]);
    const round = [1, 0.5, 0.25].map((g) => (up ? Math.ceil(end / g - 1e-6) : Math.floor(end / g + 1e-6)) * g).find((v) => (up ? v <= next + 1e-6 : v >= next - 1e-6));
    end = round ?? (Math.abs(next - end) < 1e9 ? (end + next) / 2 : end);
  }
  return { end, by: rows.map((r) => {
    const left = r.left - end, over = r.over + end; if (left >= SURE * 0.6 && over >= SURE * 0.6) return 0;
    const by = left < SURE * 0.6 ? Math.max(left - SURE, 0.1 - over) : Math.min(SURE - over, left - 0.1);
    // (More than a few hundredths of a line is no matter of adding up: something else ended it, or its letters are not known.)
    return Math.abs(by) > Math.max(3, r.own * 0.035) || Math.abs(by) < 0.02 ? 0 : by;
  }) };
}

const letters = (r: Run) => (r.art || r.note !== undefined || r.tab !== undefined ? 0 : r.text.length);

/** A line's words wider by `by` in all, or narrower: as many of its letters as it takes, from its start to a word's end, each set a twentieth of a point
 *  nearer the next. Joined letters are set a hundredth narrower instead: given a spacing of their own, LibreOffice joins no two in one sign. */
export function pressLine(line: Run[], by: number, own: number): Run[] {
  const all = line.reduce((n, r) => n + letters(r), 0); if (!by || all < 4) return line;
  const joined = line.some((r) => JOINED.test(r.text)), way = Math.sign(by), much = Math.abs(by);
  const step = joined ? Math.ceil(much * 105 / own) : Math.ceil(much * 20 / Math.max(1, all - 2)); let n = Math.min(all, Math.ceil(joined ? (much * 105 / own / step) * all : much * 20 / step + 2));
  return line.flatMap((r) => {
    const has = letters(r); if (!has || n <= 0) return [r];
    const set = (x: Run): Run => (joined ? { ...x, cs: (x.cs ?? 100) + way * step } : { ...x, spacing: Math.round(((x.spacing ?? 0) + way * step / 20) * 100) / 100 });
    // (Arabic letters join only within a run: it is parted at a space, or not at all. And one letter alone is given no spacing by LibreOffice.)
    const at = n >= has - 1 || r.kText !== undefined ? has : ((k) => (k < 0 ? (joined ? has : n) : k + 1))(r.text.indexOf(' ', n)); n -= at;
    return at >= has - 1 ? [set(r)] : [set({ ...r, text: r.text.slice(0, at) }), { ...r, text: r.text.slice(at), br: undefined, mark: undefined, begins: undefined }];
  });
}

/** A paragraph's runs by the page's lines, and what is known of each. */
function linesOf(runs: Run[]): { lines: Run[][]; rows: (Row | undefined)[] } {
  const lines: Run[][] = [], rows: (Row | undefined)[] = [];
  for (const r of runs) { if (!lines.length || (r.ln && r.ln !== rows[rows.length - 1])) { lines.push([]); rows.push(r.ln); } lines[lines.length - 1].push(r); }
  return { lines, rows };
}
/** How wide the spaces between a line's words are, together. `blank`: a space of a run. */
function spacesIn(line: Run[], blank: (r: Run) => number): number {
  let all = 0, held = 0, word = false;
  for (const r of line) { if (r.art) { all += held; held = 0; word = true; continue; } for (const t of r.text.match(/\s|[^\s]+/g) ?? []) if (t.trim()) { all += held; held = 0; word = true; } else if (word) held += blank(r); }
  return all;
}
/** What the next line's first word would have wanted at the end of the `i`-th: the space before it and itself; where a hyphen breaks the word, the hyphen's room
 *  is given back. Nothing where no word follows, or not for want of room. */
function wants({ lines, rows }: ReturnType<typeof linesOf>, i: number, blank: (r: Run) => number, pull: (r: Run) => number): number | undefined {
  const first = lines[i + 1]?.[0], next = rows[i + 1], x = rows[i]; if (!first || !next || !x || first.br || lines[i].some((r) => r.tab !== undefined)) return undefined;
  const last = [...lines[i]].reverse().find((r) => r.text || r.art), end = last?.art ? '\ufffc' : last?.text ?? '', space = blank(last ?? first);
  let word = next.word; for (const r of lines[i + 1]) { const t = r.text.trimStart(), cut = t.search(/\s/); word += pull(cut < 0 ? r : { ...r, text: t.slice(0, cut) }); if (cut >= 0 || r.art) break; }
  return word + (/\u00ad$/.test(end) ? -space * 1.1 : /\s$/.test(end) || /^\s/.test(first.text) ? space : 0);
}

/** How much of each space Word takes at the most, from 2013 on, to fit one word more into a justified line; earlier it took nothing, and stretched the line. */
const GIVES = 0.25;

/** Which Word breaks these paragraphs' lines where the page does: from 2013 on (compatibility mode 15) it narrows the spaces of a justified line for one word more,
 *  2007 and 2010 never did, nor do LibreOffice's own files. The newer, unless the page has lines that had room for the next word if their spaces gave a little, and did
 *  not take it — more than a few beside those it did narrow. (Text its writer condensed has narrow spaces of its own.) */
export function wordOf(paras: { align: string; runs: Run[]; laid?: { l: number; r: number }[] }[], blank: (r: Run) => number, pull: (r: Run) => number): 14 | 15 {
  let narrow = 0, might = 0;
  for (const b of paras) {
    if (b.align !== 'both' || !b.laid || b.runs.some((r) => r.spacing! < 0)) continue; const by = linesOf(b.runs); if (by.lines.length < b.laid.length) continue;
    // (One that goes on over a page: its lines on the first.)
    by.lines.slice(0, b.laid.length).forEach((line, i) => {
      const x = by.rows[i], want = wants(by, i, blank, pull); if (!x?.own || want === undefined) return; const spaces = spacesIn(line, blank), left = b.laid![i].r - b.laid![i].l - x.own - line.reduce((s, r) => s + pull(r), 0) - spaces, over = want - left;
      if (left < -SURE) narrow++; else if (over > 0 && over < GIVES * spaces) might++;
    });
  }
  return might > narrow * 0.1 ? 14 : 15;
}

/** A paragraph's runs with each line made sure to end where the page's does, and how far its end is to be moved in for it (see solveLines).
 *  `room`: the n-th line's; `marked`: its first line's words start after a mark and a tab; `narrows`: Word may take room from its spaces (see wordOf);
 *  `blank`: how wide a run's space is; `drawn`: how large its letters will be, as a part of the page's; `pull`: what its pairs of letters set nearer each other take
 *  off their width. */
export function setLines(runs: Run[], room: (i: number) => number, far: [number, number], marked: boolean, narrows: boolean, blank: (r: Run) => number, drawn: (r: Run) => number, pull: (r: Run) => number): { runs: Run[]; end: number; tight: number } {
  const by = linesOf(runs), { lines, rows } = by;
  const plain = () => runs.map((r) => (r.ln ? { ...r, ln: undefined } : r)); if (lines.length < 2 && !rows[0]) return { runs: plain(), end: 0, tight: 0 };
  const sums = rows.map((x, i) => {
    let own = x && (marked && !i ? x.after : x.own); if (own === undefined || lines[i].some((r) => r.tab !== undefined)) return { left: Infinity, over: Infinity, own: own ?? 0 };
    let n = 0, by1 = 0; for (const r of lines[i]) { const k = letters(r); n += k; by1 += k && k * drawn(r); }
    const by2 = n ? by1 / n : 1, spaces = spacesIn(lines[i], blank) * by2; own = (own + lines[i].reduce((s, r) => s + pull(r), 0)) * by2 + spaces;
    // (Where Word narrows the spaces, the line has as much more room, for the next word as well.)
    const spare = room(i) - own + (narrows ? GIVES * spaces : 0); return { left: spare, over: (wants(by, i, blank, pull) ?? Infinity) * by2 - spare, own };
  });
  const { end, by: more } = solveLines(sums, far);
  return { runs: lines.flatMap((l, i) => pressLine(l, more[i], sums[i].own)).map((r) => (r.ln ? { ...r, ln: undefined } : r)), end, tight: more.filter(Boolean).length };
}

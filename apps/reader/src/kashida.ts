// How a right-to-left paragraph was justified, read back from the lines the page draws. Word has several kinds and
// each leaves its own trace (measured on a 1061-page book Word saved as PDF; see tests/pdf2docx/README.md):
//   «Justify» (w:jc="both"): the room left in a line goes to its spaces, which all widen alike; no tatweel is added, so
//     a tatweel in such a line was typed.
//   «Justify Low» (lowKashida): the room goes into words, one tatweel each (a second only when no word is left); the
//     spaces keep the font's own width and take what is less than one tatweel.
// Longer stretches with spaces of the font's own width are taken for the longer kinds (medium, high): that is what
// their names say, not something a file at hand has proved.

export type Justify = 'low' | 'medium' | 'high' | 'both';
/** One full line: the room its spaces took beyond their own width, and the length of each run of tatweels standing
 *  inside a word, both counted in tatweels of its font. */
export type Stretch = { room: number; runs: number[] };

type Glyph = readonly [code: number, text: string, x: number, y: number, em: number, adv: number, ...rest: unknown[]];

/** The line's stretch, from its glyphs and the width of its font's space in em; null when it has no space, or its glyphs
 *  are not known. */
export function stretchOf(glyphs: readonly Glyph[], space: number): Stretch | null {
  const gs = glyphs.filter((g) => g[5] > 0 && g[1].trim()).sort((a, b) => a[2] - b[2]);
  if (gs.length < 8 || !(space > 0)) return null;
  // (A line without a tatweel has none to measure: a third of an em, the usual one.)
  const ems = gs.map((g) => g[4]).sort((a, b) => a - b), em = ems[ems.length >> 1];
  const tat = gs.find((g) => g[1] === '\u0640' && Math.abs(g[4] - em) < em * 0.1), one = tat ? tat[5] * em : em * 0.32;
  let end = -Infinity, run: [number, number] | null = null, after = ' '; const gaps: number[] = [], near: number[] = [], runs: [number, number][] = [];
  for (const g of gs) {
    const l = g[2], r = l + g[5] * g[4];
    if (end > -Infinity) { if (l - end > em * 0.08) { gaps.push(l - end - space * em); after = ' '; } else if (l - end > -em * 0.08) near.push(l - end); }
    // (Left to right along the line, so what was read last is what follows in the text: after a tatweel that stretches a
    // word stands a letter, not a bracket or the word's end.)
    if (g[1] !== '\u0640') { run = null; after = g[1]; } else if (run && l <= run[1] + em * 0.03) run[1] = Math.max(run[1], r); else if (/\p{L}/u.test(after)) runs.push(run = [l, r]);
    end = Math.max(end, r);
  }
  if (!gaps.length) return null;
  // (The middle gap, times their number: a wide gap between a verse's halves, or beside a note's number, is not the line's.)
  // (Letters set closer or wider — «condensed by 0.2 pt» — take their spaces with them.)
  const mid = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;
  return { room: (mid(gaps) - mid(near)) * gaps.length / one, runs: runs.map(([l, r]) => (r - l) / one) };
}

/** The kind these full lines show (a paragraph's last, short line is not justified: leave it out), or null when they do
 *  not tell: what room they had was too little to go anywhere but into the spaces. */
export function justifyOf(lines: readonly Stretch[]): Justify | null {
  // (Room for more than a tatweel and a half, all in the spaces: with a kashida kind a word would have taken it.)
  const both = lines.filter((l) => l.room > 1.5).length, drawn = lines.filter((l) => l.runs.length && l.room <= 1.5);
  if (both >= drawn.length) return both ? 'both' : null;
  const runs = drawn.flatMap((l) => l.runs).sort((a, b) => a - b), m = runs[runs.length >> 1];
  return m < 1.5 ? 'low' : m < 2.5 ? 'medium' : 'high';
}

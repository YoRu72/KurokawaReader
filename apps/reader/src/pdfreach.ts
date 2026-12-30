// Which part of a PDF page answers for which word. The words of the text layer are boxes standing apart; what lies between
// them is blank page, and a selection's end put there was the browser's guess: another line, another column, a dozen words
// away. So the page is shared out: every point of it belongs to a word — the nearest column, in it the line at that height,
// on that line the nearest word — and the word's box is made to reach that far (padding, see renderTextPlan). The browser then
// finds the letter by itself, for the mouse and for the phone's handles alike, with nothing of ours running while it is dragged.
// Pure arithmetic: it runs in the layout worker with the rest of the plan.

export interface Box { l: number; t: number; r: number; b: number }
/** A word's letters where they are on the page, with its block (column) and its line in reading order. */
export interface Placed extends Box { block: number; line: number }
export interface Reach {
  /** The part of the page that is the word's. */
  cell: Box;
  /** The line it stands on, and that line's band from top to bottom: as high for every word, meeting the next line's
   *  where they are near — what is painted when it is selected. */
  row: number; band: [number, number];
}

const around = (bs: Box[]): Box => bs.reduce((a, b) => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) }));
const middle = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1];

/** `page` shared out among lines of words standing on it: cut in two half-way across a band of white that runs right through
 *  it, and each part again. A gutter first (a point beside a column goes to the nearer one): it has lines side by side —
 *  beside a paragraph's short last line there is none, though a heading in the middle of the page follows it. Else the white
 *  between two lines: where that leaves a gutter to the most lines side by side — under a title, over a table, over the
 *  page's number between two columns —, or the widest. */
function shareOut(boxes: Box[], page: Box): Box[] {
  const out: Box[] = new Array(boxes.length);
  const whites = (at: number[], across: boolean): [number, number][] => {
    const runs = at.map((i): [number, number] => (across ? [boxes[i].l, boxes[i].r] : [boxes[i].t, boxes[i].b])).sort((a, b) => a[0] - b[0]);
    const gaps: [number, number][] = []; let end = runs[0][1];
    for (const [from, to] of runs) { if (from > end) gaps.push([end, from]); end = Math.max(end, to); }
    return gaps;
  };
  const widest = (gaps: [number, number][]) => gaps.reduce<[number, number] | null>((a, g) => (!a || g[1] - g[0] > a[1] - a[0] ? g : a), null);
  const high = middle(boxes.map((b) => Math.min(b.r - b.l, (b.b - b.t) * 2)));
  // The gutter of most worth: what it is worth is the lines side by side at it, less where it is thinner than a line is high.
  // (Side by side: at one height, or half a line lower, as a table's cell of one line beside one of two — the boxes are half
  // as high as their lines. `free`: all the gutters' width together.)
  const gutter = (at: number[]): { g: [number, number]; worth: number; free: number; of: number } | null => {
    const gaps = whites(at, true); if (!gaps.length) return null;
    const down = at.map((i) => { const b = boxes[i], more = (b.b - b.t) * 0.4; return { t: b.t - more, b: b.b + more, r: b.r }; }).sort((a, b) => a.t - b.t);
    let best: [number, number] = gaps[0], most = 0, free = 0;
    for (const g of gaps) {
      let lines = 0, n = 0, sides = 0, end = -Infinity;
      for (const b of down) { if (b.t >= end) { if (sides === 3) lines += n; n = sides = 0; } n++; sides |= b.r <= g[0] ? 1 : 2; end = Math.max(end, b.b); }
      if (sides === 3) lines += n;
      if (!lines) continue;
      const wide = g[1] - g[0], worth = lines * Math.min(1, wide / high); free += wide;
      if (worth > most || (worth === most && wide > best[1] - best[0])) { most = worth; best = g; }
    }
    return most ? { g: best, worth: most, free, of: at.length } : null;
  };
  const cut = (at: number[], cell: Box): void => {
    if (at.length < 2) { for (const i of at) out[i] = cell; return; }
    const across = gutter(at), rows = whites(at, false);
    const under = (g: [number, number]) => { const m = (g[0] + g[1]) / 2; return [at.filter((i) => boxes[i].b <= m), at.filter((i) => boxes[i].b > m)]; };
    let g = across?.g, best = across;
    // (For as many lines, where the gutters are wider: a list's short lines over a table are not of it. Else the larger part.)
    if (at.length <= 150) for (const r of rows) for (const part of under(r)) {
      const w = gutter(part); if (!w) continue;
      if (!best || (w.worth !== best.worth ? w.worth > best.worth : w.free > best.free + high || (w.free > best.free - high && w.of > best.of))) { best = w; g = r; }
    }
    if (!g && rows.length) {
      // (Of whites as wide as the widest, the one in the middle: a long page's lines, set alike, came off one by one from its top,
      // thousands deep.)
      const wide = widest(rows)!, like = rows.filter((r) => r[1] - r[0] > (wide[1] - wide[0]) * 0.95);
      g = like[like.length >> 1];
    }
    if (!g) { parted(at, cell); return; }
    const m = (g[0] + g[1]) / 2;
    if (g === across?.g) { cut(at.filter((i) => boxes[i].r <= m), { ...cell, r: m }); cut(at.filter((i) => boxes[i].r > m), { ...cell, l: m }); }
    else { const [above, below] = under(g); cut(above, { ...cell, b: m }); cut(below, { ...cell, t: m }); }
  };
  // (Boxes that no band of white parts, one over another's edge: two by two, on the side where they are farthest apart.)
  const parted = (at: number[], cell: Box): void => {
    for (const i of at) {
      const a = boxes[i], c = { ...cell };
      for (const j of at) {
        if (j === i) continue; const b = boxes[j];
        const right = b.l - a.r, left = a.l - b.r, below = b.t - a.b, above = a.t - b.b, most = Math.max(right, left, below, above);
        if (most === right) c.r = Math.min(c.r, (a.r + b.l) / 2); else if (most === left) c.l = Math.max(c.l, (a.l + b.r) / 2);
        else if (most === below) c.b = Math.min(c.b, (a.b + b.t) / 2); else c.t = Math.max(c.t, (a.t + b.b) / 2);
      }
      out[i] = c;
    }
  };
  if (boxes.length) cut(boxes.map((_, i) => i), page);
  return out;
}

/** Where each word reaches on `page` (see above), in the words' own order. */
export function reach(words: Placed[], page: Box): Reach[] {
  // The lines, each as high as its ordinary words. What is raised or lowered beside one — a note's number, a power — is
  // on a baseline of its own: it is of the line.
  type Row = Box & { at: number[]; block: number; ends: Box };
  const rowOf = (at: number[]): Row => {
    const bs = at.map((i) => words[i]), usual = middle(bs.map((w) => w.b - w.t)), plain = bs.filter((w) => w.b - w.t > usual * 0.7);
    return { ...around(bs), t: middle(plain.map((w) => w.t)), b: middle(plain.map((w) => w.b)), at, block: bs[0].block, ends: around(bs) };
  };
  const lines = new Map<number, number[]>();
  words.forEach((w, i) => { const ln = lines.get(w.line); if (ln) ln.push(i); else lines.set(w.line, [i]); });
  const rows: Row[] = [];
  const beside = (a: Row, b: Row) => a.at.every((i) => b.at.every((j) => words[i].l >= words[j].r - 1 || words[i].r <= words[j].l + 1));
  for (const r of [...lines.values()].map(rowOf).sort((a, b) => b.at.length - a.at.length || b.b - b.t - (a.b - a.t))) {
    const h = r.b - r.t;
    const host = rows.find((q) => q.block === r.block && h < (q.b - q.t) * 1.5 && Math.min(q.b, r.b) - Math.max(q.t, r.t) > Math.min(q.b - q.t, h) * 0.4 && Math.max(q.l - r.r, r.l - q.r) < (q.b - q.t) * 2 && beside(q, r));
    if (host) Object.assign(host, rowOf([...host.at, ...r.at]), { t: host.t, b: host.b }); else rows.push(r);
  }
  // (Parted by the middle of the letters: boxes of lines set close lie one over the other's edge.)
  const cells = shareOut(rows.map((r) => ({ l: r.l, r: r.r, t: r.t + (r.b - r.t) * 0.3, b: r.b - (r.b - r.t) * 0.2 })), page);
  const out: Reach[] = new Array(words.length);
  rows.forEach((r, row) => {
    const c = cells[row], h = r.b - r.t, band: [number, number] = [Math.max(c.t, r.t - h * 0.22), Math.min(c.b, r.b + h * 0.3)];
    const at = [...r.at].sort((i, j) => words[i].l + words[i].r - words[j].l - words[j].r);
    at.forEach((i, x) => { const w = words[i]; out[i] = { row, band, cell: { l: x ? (words[at[x - 1]].r + w.l) / 2 : c.l, r: x < at.length - 1 ? (w.r + words[at[x + 1]].l) / 2 : c.r, t: c.t, b: c.b } }; });
  });
  return out;
}

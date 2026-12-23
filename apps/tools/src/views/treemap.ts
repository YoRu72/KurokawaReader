// A treemap's rectangles (pure): areas in proportion, kept as near to squares as they go — the «squarified» layout.
// Ported from RustyFiles' crates/rf-core/src/treemap.rs, Copyright (c) 2026 Özer Güzel (gelenmedya), MIT License
// (the licence's words: apps/tools/NOTICE.md). Changed here: mirrored for a right-to-left page, and small items gathered.
export interface Box { x: number; y: number; w: number; h: number }

/** How far the row's worst rectangle is from a square, laid along a side of `side`. */
const worst = (row: number[], sum: number, side: number): number => { const s2 = sum * sum, d2 = side * side; const hi = Math.max(...row), lo = Math.min(...row); return Math.max((d2 * hi) / s2, s2 / (d2 * lo)); };

/** One rectangle for each weight (largest first), filling `w` × `h`; a weight of nothing gets an empty one. */
export function squarify(weights: number[], w: number, h: number, rtl = false): Box[] {
  const out: Box[] = weights.map(() => ({ x: 0, y: 0, w: 0, h: 0 })); const total = weights.reduce((a, b) => a + Math.max(0, b), 0); if (!(total > 0) || w <= 0 || h <= 0) return out;
  const k = (w * h) / total; const areas = weights.map((x) => Math.max(0, x) * k); const n = areas.findIndex((a) => !(a > 0)); const last = n < 0 ? areas.length : n;
  let x = 0, y = 0, rw = w, rh = h, i = 0;
  while (i < last) {
    const side = Math.min(rw, rh); let row = [areas[i]], sum = areas[i], j = i + 1;
    while (j < last) { const next = [...row, areas[j]]; if (worst(next, sum + areas[j], side) > worst(row, sum, side)) break; row = next; sum += areas[j]; j++; }
    // (The last row takes all that is left, so rounding never leaves a gap.)
    const end = j >= last; const thick = side <= 0 ? 0 : end ? (rw >= rh ? rw : rh) : sum / side;
    let off = 0;
    row.forEach((a, m) => { const len = m === row.length - 1 ? side - off : (a / sum) * side; out[i + m] = rw >= rh ? { x, y: y + off, w: thick, h: len } : { x: x + off, y, w: len, h: thick }; off += len; });
    if (rw >= rh) { x += thick; rw -= thick; } else { y += thick; rh -= thick; }
    i = j;
  }
  return rtl ? out.map((b) => ({ ...b, x: w - b.x - b.w })) : out;
}

export interface Tile<T> extends Box { items: T[]; size: number; /** Several small things in one rectangle. */ rest: boolean }
/** The largest `most` of `items`, each its rectangle; what is too small to touch gathered in one last. `extra`: bytes that are
 *  in no item of the list (what the answer left out). */
export function tiles<T extends { size: number }>(items: T[], w: number, h: number, o: { most?: number; minPart?: number; extra?: number; rtl?: boolean } = {}): Tile<T>[] {
  const list = items.filter((x) => x.size > 0).sort((a, b) => b.size - a.size); const extra = Math.max(0, o.extra ?? 0); const total = list.reduce((a, b) => a + b.size, 0) + extra; if (!(total > 0)) return [];
  const most = o.most ?? 12, min = (o.minPart ?? 0.02) * total; let n = 0; while (n < list.length && n < most && list[n].size >= min) n++; if (n < list.length && list.length - n === 1 && !extra) n++; if (!n) n = Math.min(1, list.length);
  const small = list.slice(n); const restSize = small.reduce((a, b) => a + b.size, 0) + extra; const cells: { items: T[]; size: number; rest: boolean }[] = list.slice(0, n).map((x) => ({ items: [x], size: x.size, rest: false }));
  // (A sliver no finger could find is not drawn.)
  if (restSize > total * 0.004) cells.push({ items: small, size: Math.max(restSize, total * 0.03), rest: true });
  // (Laid out largest first, whatever the gathered one holds; it stays the last in the reading order.)
  const order = cells.map((_, i) => i).sort((a, b) => cells[b].size - cells[a].size); const boxes = squarify(order.map((i) => cells[i].size), w, h, o.rtl); const at = new Map(order.map((i, k) => [i, boxes[k]]));
  return cells.map((c, i) => ({ ...c, size: c.rest ? restSize : c.size, ...at.get(i)! }));
}

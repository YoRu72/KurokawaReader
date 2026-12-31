/** A scanned page with the words recognised on it (pdf2docx.ts): its pictures, told from its paper, and the sizes of its words, which are guesses. */
type Box = { l: number; r: number; top: number; bottom: number };
type Word = { text: string; l: number; r: number; y: number; h: number };
export const wordBox = (p: Word): Box => ({ l: p.l, r: p.r, top: p.y + p.h * 0.75, bottom: p.y - p.h * 0.2 });
const middle = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
const letters = (ps: Word[]) => ps.reduce((n, p) => n + (p.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0), 0);
const TILE = 24, CELL = 8, MOST = 400;

/** Words as a sentence, top line first. */
function said(ps: Word[]): string {
  const rtl = letters(ps) < 2 * (ps.map((p) => p.text).join('').match(/[\u0590-\u08ff\ufb1d-\ufeff]/g)?.length ?? 0);
  return rowsOf(ps).map((row) => [...row].sort((a, b) => (rtl ? b.r - a.r : a.l - b.l)).map((p) => p.text.trim()).join(' ')).join(' ').slice(0, 2000);
}
function rowsOf<W extends Word>(ps: W[]): W[][] {
  const rows: W[][] = [];
  for (const p of [...ps].sort((a, b) => b.y - a.y)) { const row = rows[rows.length - 1]; if (row && row[0].y - p.y < Math.min(row[0].h, p.h) * 0.4) row.push(p); else rows.push([p]); }
  return rows;
}

/** Text recognition may spread each word, with a space after it, over the word's own place (Tesseract does): each ends a letter's width short of its end. Told by the gaps
 *  between them, all at least that wide; and mended. The spaces left between the words of a line: after which word, from where to where. */
export function wholeWords<W extends Word>(words: W[]): [after: W, l: number, r: number][] {
  const rtl = (p: Word) => /[\u0590-\u08ff\ufb1d-\ufeff]/.test(p.text), wide = (p: Word) => (p.r - p.l) / Math.max(1, p.text.trim().length), rows = rowsOf(words).map((row) => row.sort((a, b) => a.l - b.l));
  // (A word said to be far wider than its letters, others standing in its place: it has the side of it that they leave.)
  for (const row of rows) { const usual = middle(row.map(wide)); for (const p of row) if (wide(p) > usual * 2) { const on = row.filter((o) => o !== p && o.l > p.l - 1 && o.r < p.r + 1); if (!on.length) continue; const a = Math.min(...on.map((o) => o.l)), b = Math.max(...on.map((o) => o.r)); if (a - p.l > p.r - b) p.r = a - p.h * 0.1; else p.l = b + p.h * 0.1; } row.sort((a, b) => a.l - b.l); }
  const gaps = rows.flatMap((row) => row.slice(1).flatMap((b, i) => { const a = row[i], own = rtl(b) ? b : a; return b.l > a.l && b.l - a.r < own.h * 2 ? [(b.l - a.r) / wide(own)] : []; }));
  if (gaps.length < 4 || middle(gaps) < 0.95) return [];
  return rows.flatMap((row) => {
    const back = row.filter(rtl).length * 2 > row.length; for (const p of row) if (rtl(p) || (back && !/\p{L}/u.test(p.text))) p.l -= wide(p); else p.r += wide(p);
    return row.slice(1).flatMap((b, i): [W, number, number][] => { const a = row[i]; if (a.r > b.l - 0.1 && a.l < b.l && a.r < b.r) { const mid = (a.r + b.l) / 2; a.r = mid - 0.1; b.l = mid + 0.1; } return b.l > a.r && b.l - a.r < b.h * 2 ? [[a, a.r, b.l]] : []; });
  });
}

/** A line said to be far higher than its letters are wide holds more than letters: a table's rules, the dots of the line under it. How wide its letters are tells its size. */
export function fairHeights(words: Word[]): void {
  const rows = rowsOf(words).map((ps) => ({ ps, n: letters(ps), h: middle(ps.map((p) => p.h)), wide: ps.reduce((n, p) => n + p.r - p.l, 0) })).filter((r) => r.n > 3), slim = (r: (typeof rows)[0]) => r.wide / r.n / r.h;
  const usual = middle(rows.flatMap((r) => Array<number>(r.n).fill(slim(r)))); for (const r of rows) if (slim(r) < usual * 0.6) for (const p of r.ps) p.h = r.h * slim(r) / usual;
}

/** The photographs and drawings of a scanned page, each with the words that are its own (a sign in a photograph, a drawing's labels); a cover is one picture, all its words
 *  its own. What differs from the paper — whose colour may change slowly over the page: aged, or unevenly lit — in parts that hang together, the words' places left out.
 *  No picture: a table's rules or a frame round words, a tint words stand on, a shadow along the edge. And none that has a page's text on it: that stays text. `noise`: what
 *  was read in such a shadow.
 *  `d`: the page's pixels, one to the point, on white; `on`: where its scan lies. */
export function picturesIn<W extends Word>(d: Uint8ClampedArray, w: number, h: number, words: W[], on: Box[]): { pics: { box: Box; own: W[]; alt?: string }[]; paper: string; noise: W[] } {
  // Each pixel: 0 no scan, 1 the scan, 2 round a word, 3 a word.
  const m = new Uint8Array(w * h), fill = (b: Box, by: number, v: number, over: number) => {
    const x0 = Math.max(0, Math.floor(b.l - by)), x1 = Math.min(w, Math.ceil(b.r + by)), y1 = Math.min(h, Math.ceil(h - b.bottom + by));
    for (let y = Math.max(0, Math.floor(h - b.top - by)); y < y1; y++) for (let x = x0, k = y * w + x0; x < x1; x++, k++) if (m[k] >= over && m[k] < v) m[k] = v;
  };
  for (const b of on) fill(b, 0, 1, 0);
  for (const p of words) fill(wordBox(p), p.h * 0.25, 2, 1);
  for (const p of words) fill(wordBox(p), 0, 3, 1);
  // The paper: from the colour most of the page's squares have, on to the ones beside them that differ little from their neighbour.
  type Tile = { c: number[]; spread: number } | null;
  const tw = Math.ceil(w / TILE), th = Math.ceil(h / TILE), tiles: Tile[] = [], near = (a: number[], b: number[], by: number) => Math.abs(a[0] - b[0]) < by && Math.abs(a[1] - b[1]) < by && Math.abs(a[2] - b[2]) < by;
  for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
    const v: number[][] = [[], [], []]; for (let y = j * TILE; y < Math.min(h, (j + 1) * TILE); y += 2) for (let x = i * TILE; x < Math.min(w, (i + 1) * TILE); x += 2) { const k = y * w + x; if (m[k] === 1 || m[k] === 2) for (let c = 0; c < 3; c++) v[c].push(d[k * 4 + c]); }
    if (v[0].length < 16) { tiles.push(null); continue; } const c = v.map(middle); tiles.push({ c, spread: v[1].reduce((n, x) => n + Math.abs(x - c[1]), 0) / v[1].length });
  }
  const seen = tiles.filter((t) => !!t); if (!seen.length) return { pics: [], paper: '#fff', noise: [] };
  let first = seen[0], most = 0; for (const t of seen) { let n = 0; for (const o of seen) if (near(t.c, o.c, 14)) n++; if (n > most) { most = n; first = t; } }
  const noise = middle(seen.filter((t) => near(t.c, first.c, 14)).map((t) => t.spread)), calm = noise * 2.5 + 4;
  const local: (number[] | undefined)[] = tiles.map((t) => (t && near(t.c, first.c, 14) && t.spread <= calm ? t.c : undefined));
  const beside = (i: number) => { const x = i % tw, y = (i / tw) | 0, out: number[] = []; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) if ((a || b) && x + a >= 0 && x + a < tw && y + b >= 0 && y + b < th) out.push(i + b * tw + a); return out; };
  const spread = (any: boolean) => { const q = local.flatMap((v, i) => (v ? [i] : [])); for (const i of q) for (const n of beside(i)) if (!local[n]) { const t = tiles[n]; if (t && !any && !(near(t.c, local[i]!, 12) && t.spread <= calm)) continue; local[n] = any || !t ? local[i] : t.c; q.push(n); } };
  spread(false);
  const share = tiles.filter((t, i) => t && local[i]).length / seen.length, paper = `rgb(${first.c.join(',')})`; spread(true);
  const all = { l: Math.min(...on.map((b) => b.l)), r: Math.max(...on.map((b) => b.r)), top: Math.max(...on.map((b) => b.top)), bottom: Math.min(...on.map((b) => b.bottom)) };
  if (letters(words) < MOST && (share < 0.3 || 0.3 * first.c[0] + 0.59 * first.c[1] + 0.11 * first.c[2] < 150)) return { pics: [{ box: all, own: words, alt: said(words) }], paper, noise: [] };
  // What is no paper, in small squares.
  const far = Math.max(32, noise * 5), ink = new Uint8Array(w * h), cw = Math.ceil(w / CELL), ch = Math.ceil(h / CELL), n = new Uint16Array(cw * ch);
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) if (m[k] === 1) { const p = local[((y / TILE) | 0) * tw + ((x / TILE) | 0)] ?? first.c; if (Math.abs(d[k * 4] - p[0]) > far || Math.abs(d[k * 4 + 1] - p[1]) > far || Math.abs(d[k * 4 + 2] - p[2]) > far) { ink[k] = 1; n[((y / CELL) | 0) * cw + ((x / CELL) | 0)]++; } }
  const has = Uint8Array.from(n, (v) => (v > 3 ? 1 : 0)), cells = has.slice();
  // (Along the scan's edges: the shadow of the binding, the dark round the sheet.)
  const X0 = Math.max(0, Math.floor(all.l / CELL)), X1 = Math.min(cw, Math.ceil(all.r / CELL)), Y0 = Math.max(0, Math.floor((h - all.top) / CELL)), Y1 = Math.min(ch, Math.ceil((h - all.bottom) / CELL));
  const strip = (from: number, step: number, long: number, limit: number) => { let a = 0; while (a < 2 && !has[from + a * step]) a++; if (a > 1) return; let b = a; while (b < long && has[from + b * step]) b++; if (b <= limit) for (let i = a; i < b; i++) cells[from + i * step] = 0; };
  for (let y = Y0; y < Y1; y++) { strip(y * cw + X0, 1, X1 - X0, 9); strip(y * cw + X1 - 1, -1, X1 - X0, 9); }
  for (let x = X0; x < X1; x++) { strip(Y0 * cw + x, cw, Y1 - Y0, 5); strip((Y1 - 1) * cw + x, -cw, Y1 - Y0, 5); }
  // The parts that hang together; small ones go with a large one beside them, large ones that touch are one.
  type Part = { x0: number; y0: number; x1: number; y1: number; cells: number[] };
  let parts: Part[] = []; const done = new Uint8Array(cw * ch);
  for (let i = 0; i < cells.length; i++) if (cells[i] && !done[i]) {
    const q = [i], p: Part = { x0: cw, y0: ch, x1: 0, y1: 0, cells: q }; done[i] = 1;
    for (const k of q) { const x = k % cw, y = (k / cw) | 0; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x + 1); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y + 1); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const z = k + b * cw + a; if (x + a >= 0 && x + a < cw && y + b >= 0 && y + b < ch && cells[z] && !done[z]) { done[z] = 1; q.push(z); } } }
    parts.push(p);
  }
  const large = (p: Part) => p.x1 - p.x0 > 2 && p.y1 - p.y0 > 2 || p.x1 - p.x0 > 5 || p.y1 - p.y0 > 5;
  for (let again = true; again;) { again = false; for (const a of parts) for (const b of parts) if (a !== b && a.cells.length && b.cells.length && large(a)) { const by = large(b) ? 0 : 1; if (a.x0 - by <= b.x1 && b.x0 - by <= a.x1 && a.y0 - by <= b.y1 && b.y0 - by <= a.y1) { a.x0 = Math.min(a.x0, b.x0); a.x1 = Math.max(a.x1, b.x1); a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1); a.cells.push(...b.cells); b.cells.length = 0; again = true; } } parts = parts.filter((p) => p.cells.length); }
  // (A square's own colour, where no word stands in it.)
  const shade = (c: number): number[] | null => { const v = [0, 0, 0]; let n = 0; for (let y = ((c / cw) | 0) * CELL; y < Math.min(h, (((c / cw) | 0) + 1) * CELL); y++) for (let x = (c % cw) * CELL; x < Math.min(w, (c % cw + 1) * CELL); x++) { const k = y * w + x; if (m[k] === 1) { n++; for (let q = 0; q < 3; q++) v[q] += d[k * 4 + q]; } } return n > 32 ? v.map((x) => x / n) : null; };
  // (A word is a picture's where that is all round it.)
  const inInk = (v: W): boolean => { const b = wordBox(v), e = v.h * 0.6; let c = 0, on = 0; for (let y = Math.max(0, Math.floor(h - b.top - e)); y < Math.min(h, h - b.bottom + e); y++) for (let x = Math.max(0, Math.floor(b.l - e)); x < Math.min(w, b.r + e); x++) if (m[y * w + x] === 1) { c++; on += ink[y * w + x]; } return on > c * 0.5; };
  const pics: { box: Box; own: W[]; alt?: string }[] = [];
  for (const p of parts) {
    let x0 = w, x1 = 0, y0 = h, y1 = 0; for (const c of p.cells) for (let y = ((c / cw) | 0) * CELL; y < Math.min(h, (((c / cw) | 0) + 1) * CELL); y++) for (let x = (c % cw) * CELL; x < Math.min(w, (c % cw + 1) * CELL); x++) if (ink[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
    if (x1 - x0 < 24 || y1 - y0 < 24) continue;
    let free = 0, dark = 0, worded = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = m[y * w + x]; if (v === 1) { free++; dark += ink[y * w + x]; } else if (v === 3) worded++; }
    const cover = worded / ((x1 - x0) * (y1 - y0)), box: Box = { l: x0, r: x1, top: h - y0, bottom: h - y1 }, inside = words.filter((v) => { const x = (v.l + v.r) / 2, y = v.y + v.h * 0.3; return x > box.l && x < box.r && y > box.bottom && y < box.top; });
    let own = inside;
    if (dark > free * 0.25) {
      // (A line of text just over or under it, parted from it by a little paper, is not of it.)
      for (const [from, to] of [[0, 1], [1, 0]]) { const at = (i: number) => (from ? y1 - 1 - i : y0 + i), lines: number[] = []; for (let i = 0; i < y1 - y0; i++) { let c = 0; for (let x = x0, k = at(i) * w + x0; x < x1; x++, k++) c += ink[k]; lines.push(c); } let sum = 0, cut = 0, bare = 0; for (let i = 0; i < lines.length && sum < dark * 0.06; i++) { sum += lines[i]; bare = lines[i] <= (x1 - x0) * 0.02 ? bare + 1 : 0; if (bare > 1) cut = i + 1; } if (to) y0 += cut; else y1 -= cut; }
      // (One colour nearly all over: a tint. Dark by the edge and the same all along it: a shadow.)
      if (cover > 0.35) continue; const tone = new Map(p.cells.map((c) => [c, shade(c)])), tones = [...tone.values()].filter((v) => !!v); let same = 0, one = first.c; for (const v of tones) { let n = 0; for (const o of tones) if (near(v, o, 16)) n++; if (n > same) { same = n; one = v; } }
      const edge = x0 - all.l < CELL ? cw : all.r - x1 < CELL ? cw : y0 - h + all.top < CELL || h - all.bottom - y1 < CELL ? 1 : 0;
      if (same > tones.length * 0.75 && (cover > 0.02 || edge || near(one, first.c, 60))) continue;
      if (edge) { const v = p.cells.flatMap((c) => { const a = tone.get(c), b = tone.get(c + edge); return a && b ? [Math.max(...a.map((x, q) => Math.abs(x - b[q])))] : []; }); if (middle(v) < 5) continue; }
      box.top = h - y0; box.bottom = h - y1; own = inside.filter((v) => v.y > box.bottom && v.y + v.h * 0.3 < box.top && inInk(v));
    } else if (inside.length) {
      // (Rules that run right across or down it, and little else: a table or a frame.)
      const row = new Set<number>(), col = new Set<number>(), here = new Set(p.cells), long = (a: number, step: number, len: number) => { let c = 0; for (let i = 0; i < len; i++) if (here.has(a + i * step) || here.has(a + i * step + (step === 1 ? cw : 1))) c++; return c >= len * 0.85; };
      for (let y = p.y0; y < p.y1; y++) if (long(y * cw + p.x0, 1, p.x1 - p.x0)) { row.add(y); row.add(y + 1); } for (let x = p.x0; x < p.x1; x++) if (long(p.y0 * cw + x, cw, p.y1 - p.y0)) { col.add(x); col.add(x + 1); }
      if (cover > 0.08 || p.cells.filter((c) => !row.has((c / cw) | 0) && !col.has(c % cw)).length < p.cells.length * 0.2) continue;
    }
    if (letters(own) > MOST) continue; const told = own.filter((v) => letters([v]) > 2), alt = letters(told) > letters(own) * 0.6 ? said(own) : '';
    pics.push({ box, own, ...(alt ? { alt } : {}) });
  }
  // (A sign or two read in a shadow or a tint: nothing that was written there.)
  return { pics, paper, noise: words.filter((v) => letters([v]) < 2 && !pics.some((p) => p.own.includes(v)) && inInk(v)) };
}

/** Arabic lines: how high one is guessed goes by the marks and tails it happens to hold; how wide its letters are, against the page's other lines, tells its size.
 *  (Three and more large ones together are lines stretched to their measure, a poem's: no larger than their height says as well. Two or three letters far too wide are a rule or a blot read as such.) */
function wideSizes(words: Word[]): void {
  const rows = rowsOf(words).flatMap((ps) => { const t = ps.map((p) => p.text).join(''), n = t.match(/(?!\u0640)\p{L}/gu)?.length ?? 0; return n && (t.match(/(?!\u0640)\p{Script=Arabic}/gu)?.length ?? 0) * 2 > n ? [{ ps, n, h: middle(ps.map((p) => p.h)), by: ps.reduce((a, p) => a + p.r - p.l, 0) / n }] : []; });
  if (rows.length < 4) return;
  const most = (v: (r: (typeof rows)[0]) => number) => middle(rows.flatMap((r) => Array<number>(r.n).fill(v(r)))), wide = most((r) => r.by), high = most((r) => r.h), large = (r?: (typeof rows)[0]) => !!r && r.by / wide > 1.14;
  rows.forEach((r, i) => {
    let a = i, z = i; while (large(r) && large(rows[a - 1])) a--; while (large(r) && large(rows[z + 1])) z++;
    const by = r.n < 4 ? (r.by / wide > 2.2 ? 1 : Math.min(r.by / wide, r.h / high)) : z - a > 1 ? Math.max(1, Math.min(r.by / wide, r.h / high)) : r.by / wide; for (const p of r.ps) p.h = high * (by > 0.88 && by < 1.14 ? 1 : by);
  });
}

/** The sizes of a scan's words, guessed line by line by what recognised them: a line close to the size most of the page has, or that follows on in its text, is of that size;
 *  one that stands apart (a heading), or several of one other size (notes), keep theirs, as one. And lines set one under another are no larger than their distance has room for. */
export function evenSizes(words: Word[]): void {
  wideSizes(words);
  type Row = { ps: Word[]; l: number; r: number; y: number; h: number };
  const size = (ps: Word[]) => middle(ps.flatMap((p) => Array<number>(Math.max(1, p.text.trim().length)).fill(p.h)));
  const rows: Row[] = [], of = (ps: Word[]): Row => ({ ps, l: Math.min(...ps.map((p) => p.l)), r: Math.max(...ps.map((p) => p.r)), y: middle(ps.map((p) => p.y)), h: size(ps) });
  for (const row of rowsOf(words)) { let part: Word[] = []; for (const p of row.sort((a, b) => a.l - b.l)) { if (part.length && p.l - Math.max(...part.map((q) => q.r)) > p.h * 1.5) { rows.push(of(part)); part = []; } part.push(p); } rows.push(of(part)); }
  if (!rows.length) return;
  const by = new Map<number, number>(); for (const r of rows) { const k = Math.round(r.h * 2) / 2; by.set(k, (by.get(k) ?? 0) + r.ps.reduce((n, p) => n + p.text.length, 0)); }
  const most = [...by].sort((a, b) => b[1] - a[1])[0][0], usual = (r?: Row) => !!r && Math.abs(r.h / most - 1) <= 0.12;
  // (The row next over it, in its column.)
  const over = new Map<Row, Row>(), under = new Map<Row, Row>();
  for (const r of rows) { let best: Row | undefined; for (const o of rows) if (o.y > r.y + r.h * 0.4 && Math.min(o.r, r.r) - Math.max(o.l, r.l) > Math.min(o.r - o.l, r.r - r.l) * 0.5 && (!best || o.y < best.y)) best = o; if (best) { over.set(r, best); under.set(best, under.get(best) ?? r); } }
  const like = (r?: Row) => !!r && Math.abs(r.h / most - 1) < 0.4, step = middle(rows.flatMap((r) => { const o = over.get(r); return like(r) && like(o) && o!.y - r.y < most * 2.2 ? [o!.y - r.y] : []; })), group = new Map<Row, Row[]>();
  for (const r of rows) if (!usual(r)) { const o = over.get(r), g = o && group.get(o); if (g && Math.abs(r.h / g[0].h - 1) <= 0.12) { g.push(r); group.set(r, g); } else group.set(r, [r]); }
  const least = (v: number[], h: number) => (v.length ? Math.min(h, Math.floor(middle(v) / 1.15 * 2) / 2) : h), body = least(step ? [step] : [], most);
  for (const r of rows) {
    const g = group.get(r), o = over.get(r), u = under.get(r), on = (a: Row | undefined, gap: number) => usual(a) && gap <= step * 1.12;
    const h = !g || (g.length < 2 && Math.abs(r.h / most - 1) <= 0.3 && (on(o, o ? o.y - r.y : 0) || on(u, u ? r.y - u.y : 0))) ? body : least(g.slice(1).map((x, i) => g[i].y - x.y), Math.round(size(g.flatMap((x) => x.ps)) * body / most * 2) / 2);
    for (const p of r.ps) if (Math.abs(p.h / r.h - 1) <= 0.35) p.h = h;
  }
}

/** How wide Times New Roman — the font a scan's words are set in — draws a letter, in thousandths of its size: a to z, A to Z. */
const WIDE = '444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444 722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611'.split(' ').map(Number);
/** A size guessed from how high the letters stand is short of the font's: the words' own widths tell it. For all words of one size together, those of Latin letters
 *  (of a size with a few letters only — «Results» — by as much as the page's words all together). */
export function fitSizes(words: Word[]): void {
  const sizes = new Map<number, { ps: Word[]; on: number; by: number; n: number }>(), all = { on: 0, by: 0, n: 0 };
  for (const p of words) {
    if (!/\p{Script=Latin}/u.test(p.text)) continue; const s = sizes.get(p.h) ?? { ps: [], on: 0, by: 0, n: 0 }; sizes.set(p.h, s); s.ps.push(p);
    const t = p.text.trim().normalize('NFD').replace(/\p{M}/gu, ''); if (!/^[A-Za-z]{2,}$/.test(t)) continue;
    let by = 0; for (const c of t) by += WIDE[c >= 'a' ? c.charCodeAt(0) - 97 : c.charCodeAt(0) - 39] * p.h / 1000; for (const x of [s, all]) { x.on += p.r - p.l; x.by += by; x.n += t.length; }
  }
  for (const [h, s] of sizes) { const { on, by, n } = s.n < 12 ? all : s, f = on / by; if (n < 12 || !(f > 0.65 && f < 1.5)) continue; const v = Math.round(h * f * 2) / 2; for (const p of s.ps) p.h = v; }
}

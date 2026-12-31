// PDF → Word, «As printed»: a document to edit — paragraphs, headings, footnotes, verse, tables — whose every line and page end where the
// PDF's do, in any word processor. A line ends in a line break, a page in a page break, and no line is left to be as wide or as tall as a
// program and its fonts make it: each has a height of its own, told exactly (a program sets the letters of such a line four fifths of it
// down), and what its words lack or are over is told too. So the places of a page add up here, in twentieths of a point, as they will there.
import { spacedIn } from './kernpairs';
import type { Block, LineEnd, PageModel, Para, Run, Verse } from './pdf2docx';

const UP = 0.8;
/** To a twentieth of a point, as the document says it. */
const tw = (v: number): number => Math.round(v * 20) / 20;
const median = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];
const artOf = (b: Block) => (b.kind === 'p' && !b.runs.some((r) => r.text.trim()) ? b.runs.find((r) => r.art)?.art : undefined);
const linesIn = (v: Verse, i: number): number => Math.max(1, ...(v.own?.[i] ?? []).map((c) => c.length));

/** The height told for the lines of each paragraph and verse: their step on the page — the one their kind mostly has, where that comes to
 *  the same. */
function setPitches(lists: Block[][]): void {
  const kind = (b: Block) => `${b.tag?.note ? 'n' : ''}${b.size}`, seen = new Map<string, number[]>();
  const step = (b: Para) => (b.ends && b.ends.length > 1 ? (b.ends[0].base - b.ends[b.ends.length - 1].base) / (b.ends.length - 1) : null);
  for (const list of lists) for (const b of list) if (b.kind === 'p') { const s = step(b); if (s) (seen.get(kind(b)) ?? seen.set(kind(b), []).get(kind(b))!).push(...b.ends!.slice(1).map(() => s)); }
  const usual = new Map([...seen].map(([k, v]) => [k, tw(median(v))]));
  for (const list of lists) for (const b of list) {
    const u = usual.get(kind(b));
    if (b.kind === 'p') { const s = step(b); b.pitch = tw(s === null ? b.pitch : u && Math.abs(s - u) * (b.ends!.length - 1) <= 0.5 ? u : s); }
    else if (b.kind === 'verse' && b.bases) b.pitch = tw(Math.max(b.size * 0.9, Math.min(u ?? b.pitch, b.step ?? Infinity, ...b.bases.slice(1).map((v, i) => (b.bases![i] - v) / linesIn(b, i)))));
  }
}

/** Where the page has a block's upper edge (from its foot), and the block's height as it is written. */
function boxOf(b: Block): { top?: number; high: number } {
  const art = artOf(b);
  // (A picture stands on its line; under it the depth of the line's own type, 10 pt Times.)
  if (art) return { top: art.y + (art.pic?.h ?? art.h), high: (art.pic?.h ?? art.h) + 2.6 };
  // (A line over or under a paragraph takes its width and its distance from the words.)
  if (b.kind === 'p') { const n = b.ends?.length ?? 1, [over, under] = [b.bdr?.top, b.bdr?.bottom].map((e) => (e ? e.space + e.sz / 8 : 0)); return { top: b.base0 === undefined ? undefined : b.base0 + UP * b.pitch + over, high: n * b.pitch + over + under }; }
  if (b.kind === 'grid') return { top: b.spec.ys[0], high: b.rowH.reduce((s, h) => s + tw(h), 0) + b.spec.rule };
  return { top: b.base0 === undefined ? undefined : b.base0 + UP * b.pitch, high: b.rows.reduce((s, _r, i) => s + linesIn(b, i) * b.pitch + (i ? b.gaps?.[i] ?? 0 : 0), 0) };
}

/** The blocks of a page or a column one under another from the edge `at` down: the room over each, so that it stands where the page has it
 *  (none over the first when `flush`: the next takes what it is off by). `notes`: these are a page's notes, and that the last of each.
 *  Returns the edge under the last. */
function stack(list: Block[], at: number, flush = false, notes?: Set<Block>): number {
  for (const b of list) {
    // (In a note a thin line goes before a table, and one after it where the note ends in it.)
    if (notes && b.kind !== 'p') at -= THIN + (notes.has(b) ? 1 : 0);
    if (b.kind === 'verse' && b.bases && b.bases.length === b.rows.length) {
      // (Each row from where the rows over it end as they are written: what one lacks the next has.)
      let y = b.bases[0] + UP * b.pitch; b.gaps = b.bases.map((v, i) => { const g = i ? Math.max(0, tw(y - v - UP * b.pitch)) : 0; y -= g + linesIn(b, i) * b.pitch; return g; });
    }
    let x = boxOf(b);
    // (One line alone shows no step: it is no taller than the room over it, down to its letters' own height.)
    if (b.kind === 'p' && b.ends?.length === 1 && x.top !== undefined && x.top > at + 0.05) { b.pitch = tw(Math.max(Math.min(b.pitch, b.size * (b.rtl ? 1.3 : 1.05)), (at - b.base0!) / UP)); x = boxOf(b); }
    b.before = flush && b === list[0] ? 0 : x.top === undefined ? tw(b.before) : Math.max(0, tw(at - x.top)); at -= b.before + x.high;
  }
  return at;
}

/** Takes points out of a page's blocks: from the room over them and between a verse's rows, and what those have not from their lines, to such
 *  a part of a line's height as `most`. Returns what it got. */
function squeeze(list: Block[], lack: number, most = 0.0625): number {
  let got = 0; const less = (v: number, by: number) => { const w = Math.max(0, tw(v - by - 0.025)); got += v - w; return w; };
  const rooms = list.reduce((s, b) => s + b.before + (b.kind === 'verse' && b.gaps ? b.gaps.reduce((x, y) => x + y, 0) : 0), 0), share = rooms ? Math.min(1, lack / rooms) : 0;
  for (const b of list) { if (share && b.before) b.before = less(b.before, b.before * share); if (share && b.kind === 'verse') b.gaps = b.gaps?.map((g) => (g ? less(g, g * share) : 0)); }
  if (got >= lack) return got;
  const lines = (b: Block) => (b.kind === 'p' ? (artOf(b) ? 0 : b.ends?.length ?? 1) : b.kind === 'verse' ? b.rows.reduce((s, _r, i) => s + linesIn(b, i), 0) : 0), high = list.reduce((s, b) => s + lines(b) * b.pitch, 0), part = high ? Math.min(most, (lack - got) / high) : 0;
  for (const b of list) if (part && lines(b)) { const w = tw(b.pitch * (1 - part) - 0.025); got += (b.pitch - w) * lines(b); b.pitch = w; }
  return got;
}

export const JOINED = /[\u0620-\u064a\u0671-\u06d3]/;
const flowOf = (pg: PageModel, real: boolean): Block[] => [...pg.body, ...(real ? [] : pg.notesRaw)];

/** What stands between a page's text and its notes as this document writes it: the separator's line, in points. */
export const SEP = 10;
/** How tall LibreOffice lets a page's notes be: four fifths of the page between its head and its foot, less what stands for these two and for
 *  its own separator. (Word lets them take all but a line of the text.) */
const notesHold = (pg: PageModel): number => 0.8 * (pg.h - pg.m.header - pg.m.footer) - (pg.m.top - pg.m.header) - (pg.m.bottom - pg.m.footer) - 7.5;
/** The line over a table in a note: as tall as type of one point makes it (see the writer's `overTable`). */
const THIN = 1.15;
/** How tall a line of its own a sign beside the notes has («=», an arrow: the note goes on). Word cuts what stands over a line of a told
 *  height, so its ink stands in it, on a baseline four fifths of it down: a letter's a good size of its type, a mark's not half of it. */
export const signHigh = (runs: Run[] | undefined): number => tw(Math.max(0, ...(runs ?? []).map((r) => (r.art ? (r.art.pic?.h ?? r.art.h) / UP : !r.text.trim() ? 0 : r.size * (/[\p{L}\p{N}]/u.test(r.text) ? 1.25 : 0.5)))));
/** The sign the page sets beside the first line of a note come over from the page before, clear of its words: how far in from the side it
 *  begins, and how far under the line's baseline it stands. (Null: there is none, or it stands elsewhere.) */
export function besideRest(pg: PageModel): { by: number; low: number } | null {
  const s = pg.noteSep, b = pg.notes[0]?.paras[0]; if (!s?.cont || !s.contAt || !s.contBy || !pg.notes[0].rest || b?.kind !== 'p' || !b.ends?.length) return null;
  const [base, l, r] = s.contAt, by = s.contBy[1], low = b.ends[0].base - base; return Math.abs(low) < b.pitch * 0.5 && by + r - l <= b.indStart + b.firstLine + 0.5 ? { by, low } : null;
}

/** Every page's places told: the margins its text and its notes hang from, the height of its lines, the room between its blocks. */
export function settlePages(pages: PageModel[], realNotes: (pg: PageModel) => boolean): void {
  const plain = pages.filter((pg) => !pg.placed?.length && !pg.vert), real = new Map(plain.map((pg) => [pg, realNotes(pg)]));
  const notesOf = (pg: PageModel) => (real.get(pg) ? pg.notes.flatMap((n) => n.paras) : []);
  setPitches(plain.flatMap((pg) => [flowOf(pg, real.get(pg)!), notesOf(pg), ...(pg.regions ?? []).flatMap((r) => r.cols)]));
  const edge = (list: Block[]): number | undefined => (list[0] ? boxOf(list[0]).top : undefined);
  const foot = (list: Block[]): number | undefined => { const b = list[list.length - 1]; if (!b) return undefined; if (b.kind === 'p' && b.ends) return b.ends[b.ends.length - 1].base - (1 - UP) * b.pitch; const x = boxOf(b); return x.top === undefined ? undefined : x.top - x.high; };
  // (Under the notes the line of the sign that they go on, where the page has one.)
  const footOf = (pg: PageModel): number | undefined => { const n = foot(notesOf(pg)); return n === undefined ? n : n - signHigh(real.get(pg) ? pg.noteSep?.notice : undefined); };
  const topOf = (pg: PageModel): number | undefined => { const ts = pg.regions?.length ? pg.regions[0].cols.map(edge) : [edge(flowOf(pg, real.get(pg)!))], v = ts.filter((t): t is number => t !== undefined); return v.length ? pg.h - Math.max(...v) : undefined; };
  // The margins the pages share: the top one no lower than any of them begins, the bottom one where the notes of most end.
  const groups = new Map<string, PageModel[]>(); for (const pg of plain) if (pg.setup) { const k = `${Math.round(pg.w)}x${Math.round(pg.h)}|${pg.m.left}|${pg.m.right}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(pg); }
  const known = (v: (number | undefined)[]): number[] => v.filter((x): x is number => x !== undefined);
  for (const pgs of groups.values()) {
    const beside = (v: number[]) => v.map((x) => [x, v.filter((y) => Math.abs(x - y) <= 0.5).length] as const);
    const tops = beside(known(pgs.map(topOf))), low = Math.min(...tops.filter(([, n]) => n >= Math.max(2, tops.length * 0.02)).map(([v]) => v)), top = Math.min(...tops.map(([v]) => v).filter((v) => v >= low - 4 || low === Infinity));
    // (Notes that end a little over that — their type is another — have so much room under them; pages with none have the margin too.)
    const feet = beside(known(pgs.map(footOf))), least = Math.min(...feet.filter(([, n]) => n >= Math.max(2, feet.length * 0.1)).map(([v]) => v)), under = !feet.length ? undefined : least === Infinity ? median(feet.map(([v]) => v)) : least;
    // (Where that is over the end of a running head — a page without one begins higher —, the text would be sent down under the head: the pages that have one begin where theirs do.)
    const head = (pg: PageModel) => Math.max(0, ...pg.furniture.filter((f) => f.top).map((f) => pg.h - f.base + (1 - UP) * f.size * 1.2)), under1 = Math.min(...known(pgs.filter((pg) => head(pg) > top).map(topOf)));
    for (const pg of pgs) {
      const t = topOf(pg), n = footOf(pg); if (t !== undefined) { pg.m = { ...pg.m, top: tw(Math.max(6, Math.min(t, head(pg) > top ? under1 : top))) }; pg.drop = Math.max(0, tw(t - pg.m.top)); }
      if (under === undefined) continue; const near = n === undefined || (n > under - 0.6 && n < under + 12);
      pg.m = { ...pg.m, bottom: tw(Math.max(6, near ? under : n)) }; if (n !== undefined && near && n - under >= 1) pg.notes[pg.notes.length - 1].after = tw(n - pg.m.bottom);
    }
  }
  // The head and the foot begin as low and as high as what stands in them lets them: LibreOffice keeps a page's notes the lower the more room
  // these two take (see notesHold). (To a millimetre of the text, which it gives each of them at least.)
  const heads = new Map<string, PageModel[]>(); for (const pg of plain) if (!pg.header.length && !pg.footer.length) { const k = `${pg.w}|${pg.h}|${JSON.stringify(pg.m)}`; (heads.get(k) ?? heads.set(k, []).get(k)!).push(pg); }
  for (const pgs of heads.values()) {
    const up = (f: PageModel['furniture'][number]) => UP * Math.max(f.size * 1.3, 6), m = pgs[0].m;
    const header = Math.max(m.header, Math.min(m.top - 3, ...pgs.flatMap((pg) => pg.furniture.filter((f) => f.top).map((f) => f.base - up(f) - 1)))), footer = pgs.some((pg) => pg.furniture.some((f) => !f.top)) ? m.footer : Math.max(m.footer, m.bottom - 3);
    for (const pg of pgs) pg.m = { ...pg.m, header: tw(header), footer: tw(footer) };
  }
  const full = new Map<string, { pg: PageModel; at: number }[]>();
  for (const pg of plain) {
    const list = flowOf(pg, real.get(pg)!), notes = notesOf(pg);
    if (!pg.setup) { const t = topOf(pg), n = footOf(pg); pg.m = { ...pg.m, ...(t !== undefined ? { top: tw(Math.max(6, t)) } : {}), ...(n !== undefined ? { bottom: tw(Math.max(6, n)) } : {}) }; }
    let at = pg.h - pg.m.top;
    // (A section's end takes a line of a point.)
    if (pg.regions?.length) pg.drop = pg.opening?.length ? 1 : 0;
    for (const [k, r] of (pg.regions ?? []).entries()) at = Math.min(...r.cols.map((c, i) => stack(c, at - (k || i ? 0 : pg.drop ?? 0)) - (i === r.cols.length - 1 ? 1 : 0)));
    if (!pg.regions?.length) { if ((pg.drop ?? 0) < 1) pg.drop = pg.opening?.length || (list[0] && list[0].kind !== 'p') ? 1 : 0; at -= pg.drop ?? 0; }
    at = stack(list, at, !pg.regions?.length);
    if (notes.length) {
      // (The notes stand on the bottom margin, the first under the separator.)
      const high0 = edge(notes) ?? 0; let high = high0 - stack(notes, high0, true, new Set(pg.notes.map((n) => n.paras[n.paras.length - 1]))); const s = pg.noteSep, on = !!s?.cont && !!pg.notes[0].rest && !besideRest(pg);
      // (Notes taller than LibreOffice keeps on a page give it what they are over by from between their lines: sent on to the next page, which
      // is full, they would make a page more. Too much of it, and the lines would run into each other: those stay as they are.)
      const signs = (on ? signHigh(s!.cont) : 0) + signHigh(s?.notice) + (pg.notes[pg.notes.length - 1].after ?? 0), over = high + signs - notesHold(pg); if (over > 0) { const w = over < high * 0.125 ? squeeze(notes, over, 0.125) : 0; high -= w; }
      const left = () => at - pg.m.bottom - high - SEP - signs - 1;
      if (left() < 2) { const w = squeeze(list, 2 - left()); at += w; }
    } else {
      // (The text ends over what stands in the page's foot, and on the page: what would run into that gives way.)
      const floor = Math.max(10, ...pg.furniture.filter((f) => !f.top).map((f) => pg.h - f.base + UP * Math.max(f.size * 1.3, 6) + 1.5));
      for (const cols of pg.regions?.length ? pg.regions.map((r) => r.cols.filter((c) => c.length)).reverse() : [[list]]) if (at < floor && cols.length) { const w = Math.min(...cols.map((c) => squeeze(c, floor - at))); at += w; }
      // (No notes: nothing stands under the text, and the margin leaves it all the room it may want.)
      if (at - pg.m.bottom < 4) { const k = pg.setup ? `${pg.m.left}|${pg.m.right}|${pg.w}|${pg.h}` : `${pages.indexOf(pg)}`; (full.get(k) ?? full.set(k, []).get(k)!).push({ pg, at }); }
    }
  }
  for (const ps of full.values()) { const bottom = tw(Math.max(6, Math.min(...ps.map((x) => x.at)) - 4)); for (const { pg } of ps) { pg.m = { ...pg.m, bottom, footer: Math.min(pg.m.footer, Math.max(4, bottom - 3)) }; } }
}

/** A paragraph's runs with each of its lines made sure of. One whose words come near the room they have, or over it, is set a little narrower —
 *  a hundredth or a few, which the stretch of a justified line gives back to its spaces: programs measure a line a hair apart, and it must not
 *  break before its end. One the page stretches where nothing in the document will — a paragraph's last line on a page it runs over — has its
 *  spaces as much wider as the page shows. `room`: of the n-th line; `full`: which of them the document stretches; `carried`: whether it holds
 *  a run's font; `marked`: the first line's text starts after a mark and a tab. */
export function fitLines(runs: Run[], ends: LineEnd[] | undefined, room: (i: number) => number, full: 'all' | 'lines' | 'none', carried: (r: Run) => boolean, marked = false): Run[] {
  const lines: Run[][] = []; runs.forEach((r, i) => { if (!i || r.br) lines.push([]); lines[lines.length - 1].push(r); });
  if (!ends || ends.length !== lines.length) { return runs; }
  return lines.flatMap((line, i) => {
    const e = ends[i], first = marked && !i && e.after !== undefined, own = first ? e.after! : e.own; if (!own || line.some((r) => r.tab !== undefined)) return line;
    // (Joined letters set nearer each other are set as much narrower instead: with a spacing of their own LibreOffice joins no two of them
    // in one sign, and the line comes out wider.)
    const letters = line.reduce((n, r) => n + spacedIn(r.text), 0), loose = own - line.reduce((s, r) => s + (r.spacing ?? 0) * spacedIn(r.text), 0), near = (r: Run) => (r.spacing && JOINED.test(r.text) ? e.near ?? 1 + r.spacing * letters / loose : 1);
    // (A hundredth more than its words take, and as much again for a note's number whose font the document has not. LibreOffice sets what
    // stands before a run's last letter nearer, never that letter: so much more, and a word may be a run.)
    const spare = Math.max(2.5, own * (line.every((r) => r.art || !r.text.trim() || carried(r)) ? 0.012 : 0.03)) + line.reduce((n, r) => n + (r.note !== undefined && !r.rest && !carried(r) ? r.size * 0.42 : 0) + (r.spacing! < 0 && near(r) === 1 ? -r.spacing! * (r.text.trim().match(/\s+/g)?.length ?? 0) - r.spacing! : 0), 0), has = room(i);
    const k = own + spare > has ? Math.max(0.8, Math.floor(100 * (has - spare) / own) / 100) : 1;
    let out = line.map((r) => (r.art || (k === 1 && near(r) === 1) ? r : { ...r, cs: Math.floor((r.cs ?? 100) * near(r) * k + 0.3), ...(near(r) === 1 ? {} : { spacing: undefined }) }));
    if (full === 'all' || (full === 'lines' && i < lines.length - 1) || first) return out;
    // (The spaces inside the line: not the one before its break.)
    let last = -1; out.forEach((r, j) => { if (r.art || r.text.trim() || r.note !== undefined) last = j; });
    const gaps = (r: Run, j: number) => (r.art || r.note !== undefined || j > last ? 0 : (j === last ? r.text.trimEnd() : r.text).match(/[ \u00a0]/g)?.length ?? 0), n = out.reduce((s, r, j) => s + gaps(r, j), 0);
    // (What the page's line is wider by than a program's measure of it may be off by.)
    const more = Math.min(e.r - e.l, has - spare) - own * k; if (!n || more < Math.max(2, own * 0.01) || more / n > line[0].size * 1.2) return out;
    out = out.flatMap((r, j) => {
      if (!gaps(r, j)) return [r]; const text = j === last ? r.text.trimEnd() : r.text, tail = r.text.slice(text.length);
      return [...text.split(/([ \u00a0]+)/).filter(Boolean), ...(tail ? [tail] : [])].map((t, x) => ({ ...r, text: t, kText: undefined, ...(x ? { br: undefined, tab: undefined } : {}), ...(/^[ \u00a0]+$/.test(t) && !(tail && t === tail && x) ? { spacing: (r.spacing ?? 0) + more / n } : {}) }));
    });
    return out;
  });
}

/**
 * The copies of one font file, put together again.
 *
 * A PDF joined from several — a book's volumes in one file, chapters printed one by one — holds each of its fonts once
 * for every part: the same font file, each copy with only the glyphs its part draws, and in its map only the letters whose
 * own glyph is drawn there (a «ظ» met only joined is not in it). Makers that keep the glyphs' numbers, as Word does, keep the
 * shaping and kerning tables whole: laid over each other, the copies are the font itself for all the book draws. Rebuilt
 * from the pages' glyphs instead (fontfix.ts), a word in three came out wider or narrower than the page's, and the lines
 * broke elsewhere.
 */
import { readSfnt, writeSfnt, unitsPerEm, type Sfnt } from './fontbuild';
import { buildCmap } from './fontfix';

const dvOf = (a: Uint8Array) => new DataView(a.buffer, a.byteOffset, a.byteLength);
const ARABIC_LETTER = /[ؠ-ؿف-يٮٯٱ-ۓەۮۯۺ-ۼۿ]/;

/** A TrueType file read for this: its tables, how many glyphs it numbers, each one's bytes (none: not in this copy), its
 *  advance and left bearing, and its maps: by Unicode, and a sign font's own. */
export type Copy = { t: Map<string, Uint8Array>; n: number; em: number; glyph(g: number): Uint8Array; hm(g: number): [number, number]; uni: Map<number, number>; sym: Map<number, number> };

export function readCopy(bytes: Uint8Array | undefined): Copy | null {
  const s: Sfnt | null = bytes ? readSfnt(bytes) : null; if (!s || s.cff) return null;
  const t = s.tables, head = t.get('head'), maxp = t.get('maxp'), loca = t.get('loca'), glyf = t.get('glyf'), hhea = t.get('hhea'), hmtx = t.get('hmtx');
  if (!head || head.length < 54 || !maxp || maxp.length < 6 || !loca || !glyf || !hhea || hhea.length < 36 || !hmtx) return null;
  const n = dvOf(maxp).getUint16(4), long = dvOf(head).getInt16(50) === 1, l = dvOf(loca), m = dvOf(hmtx), k = Math.min(dvOf(hhea).getUint16(34), n);
  if (loca.length < (n + 1) * (long ? 4 : 2) || !k || hmtx.length < k * 4) return null;
  const at = (g: number) => (long ? l.getUint32(g * 4) : l.getUint16(g * 2) * 2);
  const [uni, sym] = maps(t.get('cmap'));
  return {
    t, n, em: unitsPerEm(s), uni, sym,
    glyph: (g) => { const a = at(g), z = at(g + 1); return z > a && z <= glyf.length ? glyf.subarray(a, z) : glyf.subarray(0, 0); },
    hm: (g) => (g < k ? [m.getUint16(g * 4), m.getInt16(g * 4 + 2)] : [m.getUint16(k * 4 - 4), k * 4 + (g - k) * 2 + 2 <= hmtx.length ? m.getInt16(k * 4 + (g - k) * 2) : 0]),
  };
}

/** A font's map by Unicode ((3,1), (3,10), (0,x)) and by a sign font's own codes ((3,0)). */
function maps(cm: Uint8Array | undefined): [Map<number, number>, Map<number, number>] {
  const uni = new Map<number, number>(), sym = new Map<number, number>(); if (!cm) return [uni, sym];
  try {
    const d = dvOf(cm);
    for (let i = 0, nn = d.getUint16(2); i < nn; i++) {
      const p = d.getUint16(4 + i * 8), e = d.getUint16(6 + i * 8), o = d.getUint32(8 + i * 8), to = p === 3 && e === 0 ? sym : p === 0 || (p === 3 && (e === 1 || e === 10)) ? uni : null;
      if (!to) continue;
      const put = (c: number, g: number) => { if (g && c !== 0xffff && !to.has(c)) to.set(c, g); };
      const f = d.getUint16(o);
      if (f === 4) {
        const seg = d.getUint16(o + 6) / 2, ends = o + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
        for (let k = 0; k < seg; k++) {
          const a = d.getUint16(starts + k * 2), z = d.getUint16(ends + k * 2), dl = d.getInt16(deltas + k * 2), ro = d.getUint16(ranges + k * 2);
          for (let c = a; c <= z && a !== 0xffff; c++) { let g = c + dl; if (ro) { const x = ranges + k * 2 + ro + (c - a) * 2; g = x + 2 <= cm.length ? d.getUint16(x) : 0; if (g) g += dl; } put(c, g & 0xffff); }
        }
      } else if (f === 12) for (let k = 0, n = d.getUint32(o + 12); k < n; k++) { const a = d.getUint32(o + 16 + k * 12), z = d.getUint32(o + 20 + k * 12), g = d.getUint32(o + 24 + k * 12); for (let c = a; c <= z && c - a < 0x10000; c++) put(c, g + c - a); }
      else if (f === 6) for (let k = 0, a = d.getUint16(o + 6), n = d.getUint16(o + 8); k < n; k++) put(a + k, d.getUint16(o + 10 + k * 2));
    }
  } catch { /* a broken map: what was read of it */ }
  return [uni, sym];
}

const LAYOUT = ['GSUB', 'GPOS', 'GDEF'];
const equal = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/** Whether two fonts of the PDF are copies of one file: as many glyphs of the same measure, not one number drawn otherwise
 *  or as wide, not one character filed elsewhere, the same shaping tables — and something that is theirs in common: the
 *  file's own dates, or glyphs both draw. (A subset that numbers its glyphs anew differs at its first ones.) */
export function sameFile(a: Copy, b: Copy): boolean {
  if (a.n !== b.n || a.em !== b.em) return false;
  for (const k of LAYOUT) { const x = a.t.get(k), y = b.t.get(k); if (x && y && !equal(x, y)) return false; }
  for (const [p, q] of [[a.uni, b.uni], [a.sym, b.sym]]) for (const [c, g] of p) if ((q.get(c) ?? g) !== g) return false;
  let both = 0;
  for (let g = 0; g < a.n; g++) {
    const x = a.glyph(g), y = b.glyph(g); if (!x.length || !y.length) continue;
    // (Padding after a glyph is the writer's.)
    const n = Math.min(x.length, y.length); if (Math.abs(x.length - y.length) > 3 || !equal(x.subarray(0, n), y.subarray(0, n)) || a.hm(g)[0] !== b.hm(g)[0]) return false;
    if (g) both++;
  }
  const h = a.t.get('head')!, o = b.t.get('head')!, dated = h.subarray(20, 28).some((v) => v) && equal(h.subarray(4, 8), o.subarray(4, 8)) && equal(h.subarray(20, 28), o.subarray(20, 28));
  return both >= 3 || dated;
}

/** The copies laid over each other: every glyph, width and letter that one of them has; the longest of each other table. */
export function joinCopies(cs: Copy[], extra?: { uni: Map<number, number>; fill: Map<number, number> }): Uint8Array {
  const { n } = cs[0], t = new Map<string, Uint8Array>();
  for (const c of cs) for (const [k, v] of c.t) if (v.length > (t.get(k)?.length ?? 0)) t.set(k, v);
  // (What only a whole font's numbers can fill, or a signature over the old tables, no longer holds.)
  for (const k of ['DSIG', 'hdmx', 'LTSH', 'VDMX', 'PCLT', 'EBDT', 'EBLC', 'EBSC', 'vhea', 'vmtx']) t.delete(k);
  const one = (g: number): Copy => cs.find((c) => c.glyph(g).length) ?? cs.reduce((a, b) => (b.hm(g)[0] > a.hm(g)[0] ? b : a));
  const glyphs: Uint8Array[] = []; const hm = new Uint8Array(n * 4), hd = dvOf(hm);
  for (let g = 0; g < n; g++) { const from = extra?.fill.get(g) ?? g, c = one(from); glyphs.push(c.glyph(from)); const [adv, lsb] = c.hm(from); hd.setUint16(g * 4, adv); hd.setInt16(g * 4 + 2, lsb); }
  const pad = (v: number) => (v + 3) & ~3; const glyf = new Uint8Array(glyphs.reduce((s, x) => s + pad(x.length), 0)), loca = new Uint8Array((n + 1) * 4), ld = dvOf(loca);
  let at = 0; glyphs.forEach((x, g) => { ld.setUint32(g * 4, at); glyf.set(x, at); at += pad(x.length); }); ld.setUint32(n * 4, at);
  const copyOf = (k: string) => { const v = t.get(k)!.slice(); t.set(k, v); return dvOf(v); };
  copyOf('head').setInt16(50, 1); copyOf('hhea').setUint16(34, n);
  const mp = copyOf('maxp'); for (let i = 6; i + 2 <= mp.byteLength; i += 2) mp.setUint16(i, Math.max(...cs.map((c) => { const m = c.t.get('maxp')!; return i + 2 <= m.length ? dvOf(m).getUint16(i) : 0; })));
  t.set('glyf', glyf); t.set('loca', loca); t.set('hmtx', hm);
  const uni = new Map(extra?.uni ?? []), sym = new Map<number, number>();
  for (const c of cs) { for (const [k, g] of c.uni) if (!uni.has(k)) uni.set(k, g); for (const [k, g] of c.sym) sym.set(k, g); }
  if (uni.size || sym.size) t.set('cmap', buildCmap(uni, sym));
  return writeSfnt(t);
}

/** The single substitutions a font's shaping makes, by feature, and its ligatures' parts. */
function substitutions(gsub: Uint8Array | undefined): { forms: Map<number, Set<number>>; other: Map<number, Set<number>>; ligs: Map<number, number[][]> } {
  const forms = new Map<number, Set<number>>(), other = new Map<number, Set<number>>(), ligs = new Map<number, number[][]>(); // drawn glyph → what it stands for
  if (!gsub) return { forms, other, ligs };
  const d = dvOf(gsub); const add = (m: Map<number, Set<number>>, k: number, v: number) => { (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v); };
  const cover = (o: number): number[] => { const out: number[] = []; if (d.getUint16(o) === 1) for (let i = 0, n = d.getUint16(o + 2); i < n; i++) out.push(d.getUint16(o + 4 + i * 2)); else for (let i = 0, n = d.getUint16(o + 2); i < n; i++) for (let g = d.getUint16(o + 4 + i * 6), z = d.getUint16(o + 6 + i * 6); g <= z; g++) out.push(g); return out; };
  try {
    const fl = d.getUint16(6), ll = d.getUint16(8); const tags = new Map<number, Set<string>>();
    for (let i = 0, n = d.getUint16(fl); i < n; i++) { const r = fl + 2 + i * 6, tag = String.fromCharCode(...gsub.subarray(r, r + 4)), f = fl + d.getUint16(r + 4); for (let k = 0, m = d.getUint16(f + 2); k < m; k++) { const li = d.getUint16(f + 4 + k * 2); (tags.get(li) ?? tags.set(li, new Set()).get(li)!).add(tag); } }
    for (let i = 0, n = d.getUint16(ll); i < n; i++) {
      const lk = ll + d.getUint16(ll + 2 + i * 2), joins = ['init', 'medi', 'fina', 'isol'].some((x) => tags.get(i)?.has(x));
      for (let k = 0, m = d.getUint16(lk + 4); k < m; k++) {
        let st = lk + d.getUint16(lk + 6 + k * 2), type = d.getUint16(lk); if (type === 7) { type = d.getUint16(st + 2); st += d.getUint32(st + 4); }
        if (type === 1) cover(st + d.getUint16(st + 2)).forEach((g, x) => add(joins ? forms : other, d.getUint16(st) === 1 ? (g + d.getInt16(st + 4)) & 0xffff : d.getUint16(st + 6 + x * 2), g));
        else if (type === 4) cover(st + d.getUint16(st + 2)).forEach((g, x) => { const s = st + d.getUint16(st + 6 + x * 2); for (let q = 0, c = d.getUint16(s); q < c; q++) { const l = s + d.getUint16(s + 2 + q * 2), to = d.getUint16(l), parts = [g]; for (let y = 1, z = d.getUint16(l + 2); y < z; y++) parts.push(d.getUint16(l + 2 + y * 2)); (ligs.get(to) ?? ligs.set(to, []).get(to)!).push(parts); } });
      }
    }
  } catch { /* a table cut short: what was read of it */ }
  return { forms, other, ligs };
}

/**
 * The font the document can carry in place of these copies, its map completed with the Arabic letters the text sets that
 * the pages draw only joined: a drawn form goes back, through the font's own rules, to the letter's own glyph. (That glyph
 * is in none of the copies: it is given a drawn form's outline, for the day someone writes the letter alone.) `drawn`: the
 * characters set → the glyphs drawn for them. Null when the font lacks more than a sign or two of them.
 */
export function carriedWhole(cs: Copy[], text: Set<number>, drawn: Map<string, Set<number>>): Uint8Array | null {
  const map = new Map<number, number>(); for (const c of cs) for (const m of [c.uni, c.sym]) for (const [k, g] of m) if (!map.has(k)) map.set(k, g);
  if (!map.size) return null;
  const lack = [...text].filter((c) => !map.has(c)), letters = lack.filter((c) => ARABIC_LETTER.test(String.fromCodePoint(c)));
  if (text.size && (text.size - lack.length + letters.length) / text.size < 0.97) return null;
  const uni = new Map<number, number>(), fill = new Map<number, number>();
  if (letters.length) {
    const { forms, other, ligs } = substitutions(cs.find((c) => c.t.has('GSUB'))?.t.get('GSUB')); const taken = new Set(map.values());
    const isDrawn = (g: number) => cs.some((c) => c.glyph(g).length);
    const of = (g: number, deep = 0): Set<number> => { const r = new Set(forms.get(g) ?? []); if (!r.size && deep < 2) for (const h of other.get(g) ?? []) for (const x of of(h, deep + 1)) r.add(x); return r; };
    // (Each letter's glyphs: those drawn for it alone, and its part of each ligature it is drawn in.)
    const glyphs = new Map<number, Set<number>>(); const put = (c: number, g: number) => { (glyphs.get(c) ?? glyphs.set(c, new Set()).get(c)!).add(g); };
    for (const [s, gs] of drawn) { const ls = [...s].map((c) => c.codePointAt(0)!); for (const g of gs) if (ls.length === 1) put(ls[0], g); else for (const p of ligs.get(g) ?? []) if (p.length === ls.length) p.forEach((h, i) => put(ls[i], h)); }
    for (const c of letters) {
      const from = [...(glyphs.get(c) ?? [])].map((g) => of(g)).filter((s) => s.size); if (!from.length) return null;
      const own = [...from[0]].filter((g) => from.every((s) => s.has(g))).sort((a, b) => a - b), g = own.find((x) => !taken.has(x)) ?? own[0]; if (g === undefined) return null;
      uni.set(c, g); taken.add(g);
      if (!isDrawn(g)) { const f = [...glyphs.get(c)!].find(isDrawn); if (f !== undefined) fill.set(g, f); }
    }
  }
  return joinCopies(cs, { uni, fill });
}

// A font file's own tables, read in place: its directory (each face of a collection), its character map, its letter
// widths and, for TrueType outlines, how much ink a letter holds. What a font says of itself (facts.ts) and what it
// looks like (kind.ts) are worked out from these. Nothing throws: a file cut short or of another shape gives less, and
// says so. Pure: bytes in, numbers out.
import { cffOutlines } from './cff';

export const u16 = (b: Uint8Array, o: number): number => (o + 2 <= b.length && o >= 0 ? (b[o] << 8) | b[o + 1] : 0);
export const i16 = (b: Uint8Array, o: number): number => { const v = u16(b, o); return v > 0x7fff ? v - 0x10000 : v; };
export const u32 = (b: Uint8Array, o: number): number => (o + 4 <= b.length && o >= 0 ? ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3] : 0);
export const tag4 = (b: Uint8Array, o: number): string => (o + 4 <= b.length ? String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]) : '');

export interface Table { tag: string; off: number; len: number; sum: number }
export interface Face { base: number; ver: string; tables: Table[] }

/** The faces of a font file: one, or a collection's (at most 64). [] when it is not a TrueType/OpenType file. */
export function facesOf(b: Uint8Array): Face[] {
  if (b.length < 12) return [];
  const one = (base: number): Face | null => {
    const v = u32(b, base); const t = tag4(b, base); const ver = v === 0x00010000 || t === 'true' ? 'ttf' : t === 'OTTO' ? 'otf' : ''; if (!ver) return null;
    const n = u16(b, base + 4); const tables: Table[] = [];
    for (let i = 0; i < n && base + 12 + i * 16 + 16 <= b.length; i++) { const r = base + 12 + i * 16; tables.push({ tag: tag4(b, r), sum: u32(b, r + 4), off: u32(b, r + 8), len: u32(b, r + 12) }); }
    return { base, ver, tables };
  };
  if (tag4(b, 0) !== 'ttcf') { const f = one(0); return f ? [f] : []; }
  const out: Face[] = []; for (let i = 0, n = Math.min(64, u32(b, 8)); i < n; i++) { const f = one(u32(b, 12 + i * 4)); if (f) out.push(f); }
  return out;
}
/** A table's whole bytes; null when it is not there or runs past the end of the file. */
export function tableOf(b: Uint8Array, f: Face, tag: string): Uint8Array | null {
  const t = f.tables.find((x) => x.tag === tag); return t && t.off + t.len <= b.length ? b.subarray(t.off, t.off + t.len) : null;
}

/** One name record: its number, its language, its text. */
export interface NameRec { id: number; lang: number; text: string }
const MAC_LATIN = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
/** Every name of a face (Windows and Unicode ones first; an old Mac Roman one only where they say nothing). */
export function namesOfFace(b: Uint8Array, f: Face): NameRec[] {
  const t = tableOf(b, f, 'name'); if (!t || t.length < 6) return [];
  const win: NameRec[] = [], mac: NameRec[] = []; const strs = u16(t, 4);
  for (let i = 0, n = Math.min(u16(t, 2), 4000); i < n && 6 + i * 12 + 12 <= t.length; i++) {
    const r = 6 + i * 12; const pid = u16(t, r), eid = u16(t, r + 2), lang = u16(t, r + 4), id = u16(t, r + 6), len = u16(t, r + 8), at = strs + u16(t, r + 10); if (at + len > t.length) continue;
    let s = '';
    if (pid === 3 || pid === 0) { for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(u16(t, at + k)); }
    else if (pid === 1 && eid === 0) { for (let k = 0; k < len; k++) { const c = t[at + k]; s += c < 128 ? String.fromCharCode(c) : MAC_LATIN[c - 128] ?? ''; } } else continue;
    s = s.replace(/\0/g, '').trim(); if (s) (pid === 1 ? mac : win).push({ id, lang, text: s });
  }
  return [...win, ...mac.filter((m) => !win.some((w) => w.id === m.id))];
}
/** The name with this number, in English when there is one. */
export const nameId = (l: NameRec[], ...ids: number[]): string | undefined => { for (const id of ids) { const a = l.filter((x) => x.id === id); const x = a.find((y) => y.lang === 0x409 || y.lang === 0) ?? a[0]; if (x) return x.text; } return undefined; };

/** A face's character map: its ranges of code points, and the glyph of each (0: none). */
export interface Cmap { ranges: [number, number][]; glyph(cp: number): number; symbol?: boolean }
export function cmapOf(b: Uint8Array, f: Face): Cmap | null {
  const t = tableOf(b, f, 'cmap'); if (!t || t.length < 4) return null; let at = -1, rank = 0, fmt = 0, symbol = false;
  for (let i = 0, n = Math.min(u16(t, 2), 64); i < n; i++) {
    const r = 4 + i * 8; const pid = u16(t, r), eid = u16(t, r + 2), off = u32(t, r + 4); if (off + 6 > t.length) continue; const fm = u16(t, off);
    // (A symbol font's map — its letters in a private range — only when there is no Unicode one.)
    const k = fm === 12 && (pid === 0 || (pid === 3 && eid === 10)) ? 3 : fm === 4 && (pid === 0 || (pid === 3 && eid === 1)) ? 2 : fm === 4 && pid === 3 && eid === 0 ? 1 : 0;
    if (k > rank) { rank = k; at = off; fmt = fm; symbol = k === 1; }
  }
  if (at < 0) return null; const ranges: [number, number][] = [];
  if (fmt === 12) {
    const n = Math.min(u32(t, at + 12), Math.floor((t.length - at - 16) / 12)); const g: number[] = [];
    for (let i = 0; i < n; i++) { const r = at + 16 + i * 12; const s = u32(t, r), e = u32(t, r + 4); if (e < s || e > 0x10ffff) continue; ranges.push([s, e]); g.push(u32(t, r + 8)); }
    return { ranges, glyph: (cp) => { let a = 0, z = ranges.length - 1; while (a <= z) { const m = (a + z) >> 1; if (cp < ranges[m][0]) z = m - 1; else if (cp > ranges[m][1]) a = m + 1; else return g[m] + cp - ranges[m][0]; } return 0; } };
  }
  const segs = u16(t, at + 6) >> 1; const ends = at + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ros = deltas + segs * 2; const seg: number[] = [];
  for (let i = 0; i < segs; i++) { const s = u16(t, starts + i * 2), e = u16(t, ends + i * 2); if (s === 0xffff || e < s) continue; ranges.push([s, e]); seg.push(i); }
  return { ranges, ...(symbol ? { symbol: true } : {}), glyph: (cp) => {
    if (cp > 0xffff) return 0; let k = -1; for (let i = 0; i < ranges.length; i++) if (cp <= ranges[i][1]) { k = cp >= ranges[i][0] ? i : -1; break; }
    if (k < 0) return 0; const i = seg[k]; const ro = u16(t, ros + i * 2), d = u16(t, deltas + i * 2); if (!ro) return (cp + d) & 0xffff;
    const g = u16(t, ros + i * 2 + ro + (cp - ranges[k][0]) * 2); return g ? (g + d) & 0xffff : 0;
  } };
}

/** A face's widths: units per em, and each glyph's advance. */
export function widthsOf(b: Uint8Array, f: Face): { em: number; glyphs: number; advance(g: number): number } | null {
  const head = tableOf(b, f, 'head'), hhea = tableOf(b, f, 'hhea'), hmtx = tableOf(b, f, 'hmtx'), maxp = tableOf(b, f, 'maxp'); if (!head || !hhea || !hmtx || !maxp) return null;
  const n = u16(hhea, 34), em = u16(head, 18) || 1000; if (!n) return null;
  return { em, glyphs: u16(maxp, 4), advance: (g) => u16(hmtx, Math.min(g, n - 1) * 4) };
}

/** How a letter is drawn, measured on its outline: its ink's area, the length of its edges, its box. */
/** `flat`: the part of the edge that runs straight across or straight up (a built letter has much, a written one little). */
export interface Ink { area: number; edge: number; w: number; h: number; top: number; contours: number; flat: number }
type P = [number, number, boolean]; type M = [number, number, number, number, number, number]; type Line = [number, number][];
/** A face's outlines measured letter by letter; null when it has none that can be read (pictures only, a variable CFF). */
export function inkOf(b: Uint8Array, f: Face): ((glyph: number) => Ink | null) | null {
  const cff = tableOf(b, f, 'CFF '); const lines = cff ? cffOutlines(cff) : glyfOutlines(b, f); return lines && ((g) => { const l = lines(g); return l ? measure(l) : null; });
}
function measure(cs: Line[]): Ink | null {
  let area = 0, edge = 0, flat = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of cs) { let [px, py] = c[c.length - 1]; for (const [x, y] of c) { area += px * y - x * py; const n = Math.hypot(x - px, y - py); edge += n; if (Math.min(Math.abs(x - px), Math.abs(y - py)) < n * 0.03) flat += n; px = x; py = y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return Number.isFinite(x0) && edge > 0 ? { area: Math.abs(area) / 2, edge, w: x1 - x0, h: y1 - y0, top: y1, contours: cs.length, flat: flat / edge } : null;
}
/** A TrueType glyph's contours (curves cut into four, the parts of a composite placed). */
function glyfOutlines(b: Uint8Array, f: Face): ((glyph: number) => Line[] | null) | null {
  const glyf = tableOf(b, f, 'glyf'), loca = tableOf(b, f, 'loca'), head = tableOf(b, f, 'head'); if (!glyf || !loca || !head) return null;
  const long = u16(head, 50) === 1; const at = (g: number): [number, number] | null => { const s = long ? u32(loca, g * 4) : u16(loca, g * 2) * 2, e = long ? u32(loca, g * 4 + 4) : u16(loca, g * 2 + 2) * 2; return e > s && e <= glyf.length ? [s, e] : null; };
  const read = (g: number, m: M, out: P[][], deep: number): void => {
    const r = at(g); if (!r || deep > 5 || out.length > 400) return; const [s, end] = r; const nc = i16(glyf, s); let p = s + 10;
    if (nc < 0) {
      for (let more = true, k = 0; more && k < 40 && p + 4 <= end; k++) {
        const fl = u16(glyf, p), gi = u16(glyf, p + 2); p += 4; let dx = 0, dy = 0; const f2 = (o: number) => i16(glyf, o) / 16384;
        if (fl & 1) { dx = i16(glyf, p); dy = i16(glyf, p + 2); p += 4; } else { dx = (glyf[p] << 24) >> 24; dy = (glyf[p + 1] << 24) >> 24; p += 2; } if (!(fl & 2)) dx = dy = 0;
        let a = 1, c = 0, d = 0, e = 1; if (fl & 8) { a = e = f2(p); p += 2; } else if (fl & 0x40) { a = f2(p); e = f2(p + 2); p += 4; } else if (fl & 0x80) { a = f2(p); c = f2(p + 2); d = f2(p + 4); e = f2(p + 6); p += 8; }
        read(gi, [m[0] * a + m[2] * c, m[1] * a + m[3] * c, m[0] * d + m[2] * e, m[1] * d + m[3] * e, m[0] * dx + m[2] * dy + m[4], m[1] * dx + m[3] * dy + m[5]], out, deep + 1); more = !!(fl & 0x20);
      }
      return;
    }
    const ends: number[] = []; for (let i = 0; i < nc; i++, p += 2) ends.push(u16(glyf, p)); const pts = (ends[nc - 1] ?? -1) + 1; if (pts <= 0 || pts > 20000) return;
    p += 2 + u16(glyf, p); const fl: number[] = []; while (fl.length < pts && p < end) { const x = glyf[p++]; fl.push(x); if (x & 8) for (let n = glyf[p++]; n > 0 && fl.length < pts; n--) fl.push(x); }
    const read1 = (short: number, same: number): number[] => { const v: number[] = []; let c = 0; for (const x of fl) { if (x & short) { c += x & same ? glyf[p] : -glyf[p]; p++; } else if (!(x & same)) { c += i16(glyf, p); p += 2; } v.push(c); } return v; };
    const xs = read1(2, 16), ys = read1(4, 32); let from = 0;
    for (const e of ends) { if (e >= from && e < fl.length) out.push(Array.from({ length: e - from + 1 }, (_, i): P => { const x = xs[from + i], y = ys[from + i]; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], !!(fl[from + i] & 1)]; })); from = e + 1; }
  };
  return (g) => {
    const cs: P[][] = []; read(g, [1, 0, 0, 1, 0, 0], cs, 0); const out: Line[] = [];
    for (const c of cs) {
      if (c.length < 2) continue; const q: P[] = []; c.forEach((a, i) => { const z = c[(i + 1) % c.length]; q.push(a); if (!a[2] && !z[2]) q.push([(a[0] + z[0]) / 2, (a[1] + z[1]) / 2, true]); });
      const s = q.findIndex((x) => x[2]); if (s < 0) continue; let px = q[s][0], py = q[s][1]; const l: Line = [];
      for (let i = 1; i <= q.length; i++) {
        const a = q[(s + i) % q.length]; if (a[2]) { px = a[0]; py = a[1]; l.push([px, py]); continue; } const z = q[(s + i + 1) % q.length]; i++;
        for (let k = 1; k <= 4; k++) { const t = k / 4, u = 1 - t; l.push([u * u * px + 2 * u * t * a[0] + t * t * z[0], u * u * py + 2 * u * t * a[1] + t * t * z[1]]); } px = z[0]; py = z[1];
      }
      out.push(l);
    }
    return out.length ? out : null;
  };
}

/** A number for bytes (53 bits), the same for the same bytes. */
export function hashBytes(parts: Uint8Array[]): string {
  let a = 0xdeadbeef, c = 0x41c6ce57; for (const b of parts) { for (let i = 0; i < b.length; i++) { const x = b[i]; a = Math.imul(a ^ x, 2654435761); c = Math.imul(c ^ x, 1597334677); } a = Math.imul(a ^ b.length, 2654435761); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(c ^ (c >>> 13), 3266489909); c = Math.imul(c ^ (c >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & c) + (a >>> 0)).toString(36);
}
/** The mark of what a font draws — its outlines, its letters, their widths —, whatever it is called: a renamed copy has
 *  the same one. '' when it has none of them. */
export function faceKey(b: Uint8Array): string {
  const fs = facesOf(b); if (!fs.length) return ''; const parts: Uint8Array[] = [];
  for (const f of fs.slice(0, 8)) for (const t of ['glyf', 'CFF ', 'CFF2', 'cmap', 'hmtx']) { const x = tableOf(b, f, t); if (x) parts.push(x); }
  return parts.length ? hashBytes(parts) : '';
}
/** A few letters measured (their advance, height and ink, in thousandths of the em): the same face saved as another file —
 *  TrueType or OpenType, hinted or not, under another name — measures the same. [] when too few can be read. */
export function faceMark(b: Uint8Array): number[] {
  const f = facesOf(b)[0]; if (!f) return []; const c = cmapOf(b, f), w = widthsOf(b, f); if (!c || !w || !w.em) return []; const ink = inkOf(b, f); const out: number[] = []; let n = 0;
  for (const ch of 'aegmnorstAEGMRS258بسمدعهنو日あ가') {
    const g = c.glyph(ch.codePointAt(0)!); if (!g) { out.push(-1, 0, 0); continue; } let i: Ink | null = null; try { i = ink?.(g) ?? null; } catch { /* not read */ }
    const k = 1000 / w.em; out.push(Math.round(w.advance(g) * k), i ? Math.round(i.h * k) : 0, i ? Math.round((i.area * k * k) / 1000) : 0); n++;
  }
  return n >= 4 ? out : [];
}
export const sameMark = (a: number[], b: number[]): boolean => a.length > 0 && a.length === b.length && a.every((x, i) => (x === -1 || b[i] === -1 ? x === b[i] : Math.abs(x - b[i]) <= Math.max(3, Math.abs(x) * 0.015)));

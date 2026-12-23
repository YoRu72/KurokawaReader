// A font in one of the web's packed formats (WOFF, WOFF2) turned back into the plain file it was made from, so that
// libass and mpv can read it. WOFF: each table inflated by the engine's own decompressor. WOFF2 (the W3C's «WOFF File
// Format 2.0»): one Brotli stream — the engine's own when it can, else brotli.ts, loaded only then — and the outlines
// and widths it keeps rearranged put back as TrueType has them. A damaged file, a collection, or one over `max` gives
// null. Nothing is redrawn: the letters are the file's own (tests/fontnetwoff.cjs compares them point by point).
import { i16, tag4, u16, u32 } from './sfnt';

export const isWebFont = (b: Uint8Array): boolean => { const t = tag4(b, 0); return t === 'wOFF' || t === 'wOF2'; };
const inflate = async (b: Uint8Array, how: string, max: number): Promise<Uint8Array> => {
  const ds = new DecompressionStream(how as CompressionFormat); const r = new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(ds).getReader(); const parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); n += value.length; if (n > max) { void r.cancel().catch(() => undefined); throw new Error('size'); } }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
};
const w16 = (b: Uint8Array, o: number, v: number): void => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; };
const w32 = (b: Uint8Array, o: number, v: number): void => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
const sumOf = (b: Uint8Array): number => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] ?? 0) << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0; return s; };

/** Tables put together as a font file. */
export function buildSfnt(flavour: number, tables: { tag: string; data: Uint8Array }[]): Uint8Array {
  const l = [...tables].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0)); const n = l.length; let size = 12 + n * 16; for (const t of l) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size); w32(out, 0, flavour); w16(out, 4, n); let p2 = 1, e = 0; while (p2 * 2 <= n) { p2 *= 2; e++; } w16(out, 6, p2 * 16); w16(out, 8, e); w16(out, 10, n * 16 - p2 * 16);
  let at = 12 + n * 16, headAt = -1;
  l.forEach((t, i) => { const r = 12 + i * 16; for (let k = 0; k < 4; k++) out[r + k] = t.tag.charCodeAt(k); out.set(t.data, at); if (t.tag === 'head' && t.data.length >= 12) { headAt = at; w32(out, at + 8, 0); } w32(out, r + 4, sumOf(out.subarray(at, at + t.data.length))); w32(out, r + 8, at); w32(out, r + 12, t.data.length); at += (t.data.length + 3) & ~3; });
  if (headAt >= 0) w32(out, headAt + 8, (0xb1b0afba - sumOf(out)) >>> 0); return out;
}

/** The plain font file of a packed one, or null. */
export async function toSfnt(b: Uint8Array, max = 40 << 20): Promise<Uint8Array | null> {
  try { const t = tag4(b, 0); return t === 'wOFF' ? await woff1(b, max) : t === 'wOF2' ? await woff2(b, max) : null; } catch { return null; }
}
async function woff1(b: Uint8Array, max: number): Promise<Uint8Array | null> {
  const flavour = u32(b, 4), n = u16(b, 12); if (!n || n > 200 || u32(b, 16) > max) return null; const tables: { tag: string; data: Uint8Array }[] = []; let total = 0;
  for (let i = 0; i < n; i++) {
    const r = 44 + i * 20; const at = u32(b, r + 4), len = u32(b, r + 8), whole = u32(b, r + 12); if (at + len > b.length || len > whole || (total += whole) > max) return null;
    const raw = b.subarray(at, at + len); const data = len < whole ? await inflate(raw, 'deflate', whole) : raw.slice(); if (data.length !== whole) return null; tables.push({ tag: tag4(b, r), data });
  }
  return buildSfnt(flavour, tables);
}

const TAGS = 'cmap head hhea hmtx maxp name OS/2 post cvt_ fpgm glyf loca prep CFF_ VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG_ sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'.split(' ').map((x) => x.replace('_', ' '));
async function woff2(b: Uint8Array, max: number): Promise<Uint8Array | null> {
  const flavour = u32(b, 4), n = u16(b, 12), packed = u32(b, 20); if (!n || n > 200 || tag4(b, 4) === 'ttcf') return null;
  let p = 48; const num = (): number => { let v = 0; for (let i = 0; i < 5; i++) { const x = b[p++]; v = v * 128 + (x & 127); if (!(x & 128)) return v; } throw new Error('number'); };
  const dir: { tag: string; len: number; stored: number; packed: boolean }[] = []; let total = 0;
  for (let i = 0; i < n; i++) {
    const f = b[p++]; let tag = TAGS[f & 63]; if ((f & 63) === 63) { tag = tag4(b, p); p += 4; } const v = f >> 6; const len = num(); const moved = tag === 'glyf' || tag === 'loca' ? v !== 3 : v !== 0; const stored = moved ? num() : len;
    dir.push({ tag, len, stored, packed: moved }); total += stored; if (total > max) return null;
  }
  if (p + packed > b.length) return null; const stream = b.subarray(p, p + packed);
  let all: Uint8Array | null = await inflate(stream, 'brotli', total).catch(() => null); if (all?.length !== total) all = (await import('./brotli')).unbrotli(stream, total); if (all.length !== total) return null;
  const got = new Map<string, { data: Uint8Array; packed: boolean }>(); let at = 0; for (const t of dir) { got.set(t.tag, { data: all.slice(at, at + t.stored), packed: t.packed }); at += t.stored; }
  const head = got.get('head')?.data, glyf = got.get('glyf'); let xMins: Int16Array | null = null;
  if (glyf?.packed) { const g = outlines(glyf.data, max); if (!head || head.length < 54) return null; w16(head, 50, g.long ? 1 : 0); got.set('glyf', { data: g.glyf, packed: false }); got.set('loca', { data: g.loca, packed: false }); xMins = g.xMins; }
  const hmtx = got.get('hmtx'); if (hmtx?.packed) { const hhea = got.get('hhea')?.data, maxp = got.get('maxp')?.data; if (!hhea || !maxp || !xMins) return null; got.set('hmtx', { data: widths(hmtx.data, u16(hhea, 34), u16(maxp, 4), xMins), packed: false }); }
  if ([...got.values()].some((x) => x.packed)) return null;
  // (The signature of the file as it was no longer fits it; the head says the letters came through a lossless repacking.)
  got.delete('DSIG'); if (head) w16(head, 16, u16(head, 16) | 0x800);
  return buildSfnt(flavour, [...got].map(([tag, x]) => ({ tag, data: x.data })));
}
/** The widths, their left bearings taken from the letters' own boxes where the file left them out. */
function widths(b: Uint8Array, long: number, glyphs: number, xMins: Int16Array): Uint8Array {
  const out = new Uint8Array(long * 4 + Math.max(0, glyphs - long) * 2); const f = b[0]; let p = 1 + long * 2;
  for (let i = 0; i < long; i++) w16(out, i * 4, u16(b, 1 + i * 2));
  for (let i = 0; i < glyphs; i++) { const one = i < long; let v: number; if (f & (one ? 1 : 2)) v = xMins[i]; else { v = i16(b, p); p += 2; } w16(out, one ? i * 4 + 2 : long * 4 + (i - long) * 2, v); }
  return out;
}
/** The «glyf» and «loca» tables from WOFF2's seven streams. */
function outlines(b: Uint8Array, max: number): { glyf: Uint8Array; loca: Uint8Array; long: boolean; xMins: Int16Array } {
  const opt = u16(b, 2), n = u16(b, 4); const at: number[] = []; let o = 36; for (let i = 0; i < 7; i++) { at.push(o); o += u32(b, 8 + i * 4); } if (o > b.length) throw new Error('streams');
  let [nc, np, fl, gl, co, bb, ins] = at; const map = bb, over = opt & 1 ? o : -1; bb += ((n + 31) >> 5) * 4;
  const u255 = (where: 'np' | 'gl'): number => { let p = where === 'np' ? np : gl; const c = b[p++]; let v = c; if (c === 253) { v = u16(b, p); p += 2; } else if (c === 255) v = b[p++] + 253; else if (c === 254) v = b[p++] + 506; if (where === 'np') np = p; else gl = p; return v; };
  let out = new Uint8Array(Math.max(4096, b.length * 2)); let q = 0; const offs = new Uint32Array(n + 1); const xMins = new Int16Array(n);
  const room = (k: number) => { if (q + k > max) throw new Error('size'); if (q + k > out.length) { const x = new Uint8Array(Math.max(q + k, out.length * 2)); x.set(out.subarray(0, q)); out = x; } };
  const s = (f: number, v: number) => (f & 1 ? v : -v);
  for (let g = 0; g < n; g++) {
    offs[g] = q; const c = i16(b, nc); nc += 2; const boxed = !!(b[map + (g >> 3)] & (0x80 >> (g & 7))); if (!c) { if (boxed) throw new Error('box'); continue; }
    const start = q; room(10); q += 10; w16(out, start, c); let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    if (c < 0) {
      const from = co; let more = true, code = false; while (more) { const f = u16(b, co); co += 4 + (f & 1 ? 4 : 2) + (f & 8 ? 2 : f & 0x40 ? 4 : f & 0x80 ? 8 : 0); more = !!(f & 0x20); code ||= !!(f & 0x100); if (co > b.length) throw new Error('parts'); }
      room(co - from); out.set(b.subarray(from, co), q); q += co - from; if (!boxed) throw new Error('box');
      if (code) { const k = u255('gl'); room(k + 2); w16(out, q, k); q += 2; out.set(b.subarray(ins, ins + k), q); ins += k; q += k; }
    } else {
      room(c * 2 + 2); let pts = 0; for (let i = 0; i < c; i++) { pts += u255('np'); w16(out, q, pts - 1); q += 2; }
      const fs = b.subarray(fl, fl + pts); fl += pts; if (fs.length < pts) throw new Error('points'); const xs = new Int32Array(pts), ys = new Int32Array(pts); let x = 0, y = 0;
      for (let i = 0; i < pts; i++) {
        const f = fs[i] & 127; let dx = 0, dy = 0; const a = b[gl], d = b[gl + 1], e = b[gl + 2];
        if (f < 10) { dy = s(f, ((f & 14) << 7) + a); gl += 1; } else if (f < 20) { dx = s(f, (((f - 10) & 14) << 7) + a); gl += 1; }
        else if (f < 84) { const k = f - 20; dx = s(f, 1 + (k & 0x30) + (a >> 4)); dy = s(f >> 1, 1 + ((k & 0x0c) << 2) + (a & 15)); gl += 1; }
        else if (f < 120) { const k = f - 84; dx = s(f, 1 + (Math.floor(k / 12) << 8) + a); dy = s(f >> 1, 1 + (((k % 12) >> 2) << 8) + d); gl += 2; }
        else if (f < 124) { dx = s(f, (a << 4) + (d >> 4)); dy = s(f >> 1, ((d & 15) << 8) + e); gl += 3; } else { dx = s(f, (a << 8) + d); dy = s(f >> 1, (e << 8) + b[gl + 3]); gl += 4; }
        x += dx; y += dy; xs[i] = x; ys[i] = y; if (!i) { x0 = x1 = x; y0 = y1 = y; } else { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      const k = u255('gl'); room(k + 2 + pts * 5); w16(out, q, k); q += 2; out.set(b.subarray(ins, ins + k), q); ins += k; q += k;
      // (The points written the short way TrueType allows: a repeated flag once, a step under 256 in one byte.)
      const big = over >= 0 && !!(b[over + (g >> 3)] & (0x80 >> (g & 7))); let last = -1, same = 0; const xb: number[] = [], yb: number[] = [];
      for (let i = 0; i < pts; i++) {
        const dx = xs[i] - (i ? xs[i - 1] : 0), dy = ys[i] - (i ? ys[i - 1] : 0); let f = fs[i] & 128 ? 0 : 1; if (big && !i) f |= 0x40;
        if (!dx) f |= 16; else if (dx > -256 && dx < 256) { f |= 2 | (dx > 0 ? 16 : 0); xb.push(Math.abs(dx)); } else xb.push((dx >> 8) & 255, dx & 255);
        if (!dy) f |= 32; else if (dy > -256 && dy < 256) { f |= 4 | (dy > 0 ? 32 : 0); yb.push(Math.abs(dy)); } else yb.push((dy >> 8) & 255, dy & 255);
        if (f === last && same < 255) { if (!same) out[q - 1] |= 8; else q--; out[q++] = ++same; } else { out[q++] = f; last = f; same = 0; }
      }
      room(xb.length + yb.length + 4); out.set(xb, q); q += xb.length; out.set(yb, q); q += yb.length;
    }
    if (boxed) { x0 = i16(b, bb); y0 = i16(b, bb + 2); x1 = i16(b, bb + 4); y1 = i16(b, bb + 6); bb += 8; }
    w16(out, start + 2, x0); w16(out, start + 4, y0); w16(out, start + 6, x1); w16(out, start + 8, y1); xMins[g] = x0; room(4); while (q & 3) out[q++] = 0;
  }
  offs[n] = q; const long = q > 0x1fffe; const loca = new Uint8Array((n + 1) * (long ? 4 : 2)); offs.forEach((v, i) => (long ? w32(loca, i * 4, v) : w16(loca, i * 2, v >> 1)));
  return { glyf: out.slice(0, q), loca, long, xMins };
}

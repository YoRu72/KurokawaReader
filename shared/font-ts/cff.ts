// The letters of an OpenType font with PostScript outlines («CFF »): one glyph's edges as straight pieces, enough to
// measure how heavy and how wide it is drawn (kind.ts), not to draw it. The type 2 charstring's hints are stepped
// over. Pure; a font cut short or of another shape gives null.
import { u16, u32 } from './sfnt';

type Range = [number, number];
/** A CFF index at `at`: its items' ranges, and where it ends. */
function index(b: Uint8Array, at: number): { items: Range[]; end: number } {
  const n = u16(b, at); if (!n) return { items: [], end: at + 2 }; const sz = b[at + 2]; const base = at + 3 + (n + 1) * sz - 1;
  const off = (i: number) => { let v = 0; for (let k = 0; k < sz; k++) v = v * 256 + b[at + 3 + i * sz + k]; return v; };
  const items: Range[] = []; for (let i = 0; i < n; i++) items.push([base + off(i), base + off(i + 1)]); return { items, end: base + off(n) };
}
/** The numbers of a dictionary, by operator (12 x → 1200 + x). */
function dict(b: Uint8Array, [s, e]: Range): Map<number, number[]> {
  const out = new Map<number, number[]>(); let st: number[] = [];
  for (let p = s; p < e; ) {
    const v = b[p++];
    if (v <= 21) { out.set(v === 12 ? 1200 + b[p++] : v, st); st = []; } else if (v === 28) { st.push((u16(b, p) << 16) >> 16); p += 2; } else if (v === 29) { st.push(u32(b, p) | 0); p += 4; }
    else if (v === 30) { let t = ''; for (let go = true; go && p < e; p++) for (const n of [b[p] >> 4, b[p] & 15]) { if (n === 15) { go = false; break; } t += '0123456789.EE -'[n] === ' ' ? '' : n === 12 ? 'E-' : '0123456789.E'[n] ?? (n === 14 ? '-' : ''); } st.push(Number(t) || 0); }
    else if (v >= 32 && v <= 246) st.push(v - 139); else if (v >= 247 && v <= 250) st.push((v - 247) * 256 + b[p++] + 108); else if (v >= 251 && v <= 254) st.push(-(v - 251) * 256 - b[p++] - 108);
  }
  return out;
}

/** One glyph's contours, each a run of points (curves cut into four). */
export function cffOutlines(b: Uint8Array): ((glyph: number) => [number, number][][] | null) | null {
  if (b.length < 8 || b[0] !== 1) return null;
  try {
    const names = index(b, b[2]), tops = index(b, names.end), strings = index(b, tops.end), gsubr = index(b, strings.end).items; const top = dict(b, tops.items[0]); const cs = index(b, top.get(17)?.[0] ?? 0).items; if (!cs.length) return null;
    const subrs = (d: Map<number, number[]>): Range[] => { const pv = d.get(18); if (!pv || pv.length < 2) return []; const [size, at] = pv; const off = dict(b, [at, at + size]).get(19)?.[0]; return off ? index(b, at + off).items : []; };
    // (A CJK font keeps its private data per part: which part a glyph is in, from the FDSelect table.)
    const fda = top.get(1236)?.[0], sel = top.get(1237)?.[0]; const parts = fda ? index(b, fda).items.map((r) => subrs(dict(b, r))) : [subrs(top)];
    const partOf = (g: number): Range[] => { if (!fda || !sel) return parts[0]; if (b[sel] === 0) return parts[b[sel + 1 + g]] ?? []; for (let i = 0, n = u16(b, sel + 1); i < n; i++) { const r = sel + 3 + i * 3; if (g >= u16(b, r) && g < u16(b, r + 3)) return parts[b[r + 2]] ?? []; } return []; };
    const bias = (n: number) => (n < 1240 ? 107 : n < 33900 ? 1131 : 32768);
    return (glyph) => {
      const at = cs[glyph]; if (!at) return null; const local = partOf(glyph); const out: [number, number][][] = []; let cur: [number, number][] = []; let x = 0, y = 0, hints = 0, steps = 0; let st: number[] = [];
      const move = (dx: number, dy: number) => { if (cur.length > 1) out.push(cur); x += dx; y += dy; cur = [[x, y]]; };
      const line = (dx: number, dy: number) => { x += dx; y += dy; cur.push([x, y]); };
      const curve = (a: number, c: number, d: number, e: number, f: number, g: number) => { const x0 = x, y0 = y, x1 = x0 + a, y1 = y0 + c, x2 = x1 + d, y2 = y1 + e; x = x2 + f; y = y2 + g; for (let k = 1; k <= 4; k++) { const t = k / 4, u = 1 - t; cur.push([u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y]); } };
      const run = ([s, e]: Range, deep: number): boolean => {
        for (let p = s; p < e; ) {
          if (++steps > 60000) return true; const v = b[p++];
          if (v >= 32 || v === 28) { if (v === 28) { st.push((u16(b, p) << 16) >> 16); p += 2; } else if (v <= 246) st.push(v - 139); else if (v <= 250) st.push((v - 247) * 256 + b[p++] + 108); else if (v <= 254) st.push(-(v - 251) * 256 - b[p++] - 108); else { st.push((u32(b, p) | 0) / 65536); p += 4; } continue; }
          if (v === 10 || v === 29) { const l = v === 10 ? local : gsubr; const r = l[(st.pop() ?? 0) + bias(l.length)]; if (r && deep < 10 && run(r, deep + 1)) return true; continue; }
          if (v === 11) return false; if (v === 14) return true;
          if (v === 1 || v === 3 || v === 18 || v === 23) { hints += st.length >> 1; st = []; continue; }
          if (v === 19 || v === 20) { hints += st.length >> 1; st = []; p += (hints + 7) >> 3; continue; }
          if (v === 21) { const [dx, dy] = st.slice(-2); move(dx ?? 0, dy ?? 0); } else if (v === 22) move(st[st.length - 1] ?? 0, 0); else if (v === 4) move(0, st[st.length - 1] ?? 0);
          else if (v === 5) for (let i = 0; i + 1 < st.length; i += 2) line(st[i], st[i + 1]);
          else if (v === 6 || v === 7) st.forEach((d, i) => ((v === 6) === (i % 2 === 0) ? line(d, 0) : line(0, d)));
          else if (v === 8 || v === 24) { let i = 0; for (; i + 5 < st.length; i += 6) curve(st[i], st[i + 1], st[i + 2], st[i + 3], st[i + 4], st[i + 5]); if (v === 24 && i + 1 < st.length) line(st[i], st[i + 1]); }
          else if (v === 25) { let i = 0; for (; i + 7 < st.length; i += 2) line(st[i], st[i + 1]); curve(st[i], st[i + 1], st[i + 2], st[i + 3], st[i + 4], st[i + 5]); }
          else if (v === 26) { let i = st.length % 4 ? 1 : 0; let d = i ? st[0] : 0; for (; i + 3 < st.length; i += 4) { curve(d, st[i], st[i + 1], st[i + 2], 0, st[i + 3]); d = 0; } }
          else if (v === 27) { let i = st.length % 4 ? 1 : 0; let d = i ? st[0] : 0; for (; i + 3 < st.length; i += 4) { curve(st[i], d, st[i + 1], st[i + 2], st[i + 3], 0); d = 0; } }
          else if (v === 30 || v === 31) { let h = v === 31; for (let i = 0; i + 3 < st.length; i += 4) { const last = st.length - i === 5 ? st[i + 4] : 0; if (h) curve(st[i], 0, st[i + 1], st[i + 2], last, st[i + 3]); else curve(0, st[i], st[i + 1], st[i + 2], st[i + 3], last); h = !h; } }
          else if (v === 12) {
            const o = b[p++]; const s1 = st;
            if (o === 34) { curve(s1[0], 0, s1[1], s1[2], s1[3], 0); curve(s1[4], 0, s1[5], -s1[2], s1[6], 0); } else if (o === 35) { curve(s1[0], s1[1], s1[2], s1[3], s1[4], s1[5]); curve(s1[6], s1[7], s1[8], s1[9], s1[10], s1[11]); }
            else if (o === 36) { curve(s1[0], s1[1], s1[2], s1[3], s1[4], 0); curve(s1[5], 0, s1[6], s1[7], s1[8], -(s1[1] + s1[3] + s1[7])); }
            else if (o === 37) { const dx = s1[0] + s1[2] + s1[4] + s1[6] + s1[8], dy = s1[1] + s1[3] + s1[5] + s1[7] + s1[9]; curve(s1[0], s1[1], s1[2], s1[3], s1[4], s1[5]); if (Math.abs(dx) > Math.abs(dy)) curve(s1[6], s1[7], s1[8], s1[9], s1[10], -dy); else curve(s1[6], s1[7], s1[8], s1[9], -dx, s1[10]); }
          }
          st = [];
        }
        return false;
      };
      run(at, 0); if (cur.length > 1) out.push(cur); return out.length ? out : null;
    };
  } catch { return null; }
}

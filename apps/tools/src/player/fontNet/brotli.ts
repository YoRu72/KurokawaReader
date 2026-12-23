// A Brotli decoder (RFC 7932), for the one thing the app meets it in: a font in the web's packed format (WOFF2) opened
// on a device whose engine cannot unpack Brotli itself (webfont.ts asks the engine first). Written from the RFC; its
// dictionary is brotliData.ts, loaded with this file only when such a font is opened. A damaged stream throws.
import { CHANGES, WORDS } from './brotliData';

class Bits {
  p = 0; v = 0; n = 0;
  constructor(readonly b: Uint8Array) {}
  /** At least `k` bits held (zeros past the end; a stream that reads far past it is damaged). */
  need(k: number): void { while (this.n < k) { if (this.p > this.b.length + 8) throw new Error('brotli: cut'); this.v |= (this.b[this.p] ?? 0) << this.n; this.p++; this.n += 8; } }
  drop(k: number): void { this.v >>>= k; this.n -= k; }
  /** `k` bits (up to 24). */
  read(k: number): number { if (!k) return 0; if (k > 16) { const a = this.read(16); return a + this.read(k - 16) * 65536; } this.need(k); const x = this.v & ((1 << k) - 1); this.drop(k); return x; }
  align(): void { this.drop(this.n & 7); }
}
/** A prefix code: a table for codes up to 9 bits, the rest walked bit by bit. */
interface Code { fast: Uint16Array; count: Uint16Array; syms: Uint16Array; one: number }
const FAST = 9;
function codeOf(lens: Uint8Array): Code {
  const count = new Uint16Array(16); let used = 0, last = 0; for (let i = 0; i < lens.length; i++) if (lens[i]) { count[lens[i]]++; used++; last = i; }
  const fast = new Uint16Array(1 << FAST); const at = new Uint16Array(16); for (let l = 1; l < 15; l++) at[l + 1] = at[l] + count[l];
  const syms = new Uint16Array(used); for (let i = 0; i < lens.length; i++) if (lens[i]) syms[at[lens[i]]++] = i;
  if (used <= 1) return { fast, count, syms, one: last };
  let code = 0, k = 0; for (let l = 1; l <= FAST; l++) { for (let i = 0; i < count[l]; i++, k++, code++) { let r = 0; for (let q = 0; q < l; q++) if (code & (1 << q)) r |= 1 << (l - 1 - q); for (let x = r; x < 1 << FAST; x += 1 << l) fast[x] = (syms[k] << 4) | l; } code <<= 1; }
  return { fast, count, syms, one: -1 };
}
function sym(r: Bits, c: Code): number {
  if (c.one >= 0) return c.one; r.need(15); const f = c.fast[r.v & ((1 << FAST) - 1)]; if (f) { r.drop(f & 15); return f >> 4; }
  let code = 0, first = 0, at = 0; for (let l = 1; l <= 15; l++) { code |= (r.v >> (l - 1)) & 1; const n = c.count[l]; if (code - n < first) { r.drop(l); return c.syms[at + code - first]; } at += n; first = (first + n) << 1; code <<= 1; }
  throw new Error('brotli: code');
}
const ORDER = [1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const CL_LEN = [2, 2, 2, 3, 2, 2, 2, 4, 2, 2, 2, 3, 2, 2, 2, 4], CL_VAL = [0, 4, 3, 2, 0, 4, 3, 1, 0, 4, 3, 2, 0, 4, 3, 5];
/** A prefix code as the stream describes it, for an alphabet of `size` symbols. */
function readCode(r: Bits, size: number): Code {
  const skip = r.read(2); const lens = new Uint8Array(size);
  if (skip === 1) {
    const n = r.read(2) + 1; const w = size > 1 ? 32 - Math.clz32(size - 1) : 0; const s: number[] = []; for (let i = 0; i < n; i++) { const x = r.read(w); if (x >= size || s.includes(x)) throw new Error('brotli: symbol'); s.push(x); }
    const ls = n === 1 ? [1] : n === 2 ? [1, 1] : n === 3 ? [1, 2, 2] : r.read(1) ? [1, 2, 3, 3] : [2, 2, 2, 2]; s.forEach((x, i) => { lens[x] = ls[i]; }); return codeOf(lens);
  }
  const cl = new Uint8Array(18); let space = 32, codes = 0;
  for (let i = skip; i < 18 && space > 0; i++) { r.need(4); const k = r.v & 15; r.drop(CL_LEN[k]); const l = CL_VAL[k]; cl[ORDER[i]] = l; if (l) { space -= 32 >> l; codes++; } }
  if (codes !== 1 && space !== 0) throw new Error('brotli: lengths'); const cc = codeOf(cl);
  let i = 0, left = 32768, prev = 8, rep = 0, was = 0;
  while (i < size && left > 0) {
    const s = sym(r, cc); if (s < 16) { rep = 0; lens[i++] = s; if (s) { prev = s; left -= 32768 >> s; } continue; }
    const l = s === 16 ? prev : 0; if (was !== l || !rep) { rep = 0; was = l; } const old = rep; const x = s - 14; if (rep) rep = (rep - 2) << x; rep += r.read(x) + 3; const d = rep - old; if (i + d > size) throw new Error('brotli: repeat');
    if (l) { lens.fill(l, i, i + d); left -= d * (32768 >> l); } i += d;
  }
  if (left !== 0) throw new Error('brotli: space'); return codeOf(lens);
}
/** A number 1 to 256 in the stream's own short form. */
const readCount = (r: Bits): number => { if (!r.read(1)) return 1; const n = r.read(3); return (1 << n) + 1 + r.read(n); };
const BLOCK: [number, number][] = [[1, 2], [5, 2], [9, 2], [13, 2], [17, 3], [25, 3], [33, 3], [41, 3], [49, 4], [65, 4], [81, 4], [97, 4], [113, 5], [145, 5], [177, 5], [209, 5], [241, 6], [305, 6], [369, 7], [497, 8], [753, 9], [1265, 10], [2289, 11], [4337, 12], [8433, 13], [16625, 24]];
const INS: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 1], [8, 1], [10, 2], [14, 2], [18, 3], [26, 3], [34, 4], [50, 4], [66, 5], [98, 5], [130, 6], [194, 7], [322, 8], [578, 9], [1090, 10], [2114, 12], [6210, 14], [22594, 24]];
const COPY: [number, number][] = [[2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0], [8, 0], [9, 0], [10, 1], [12, 1], [14, 2], [18, 2], [22, 3], [30, 3], [38, 4], [54, 4], [70, 5], [102, 5], [134, 6], [198, 7], [326, 8], [582, 9], [1094, 10], [2118, 24]];
const INS_AT = [0, 0, 8, 8, 0, 16, 8, 16, 16], COPY_AT = [0, 8, 0, 8, 16, 0, 16, 8, 16];
const NEAR = [3, 2, 1, 0, 3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2], NEAR_BY = [0, 0, 0, 0, -1, 1, -2, 2, -3, 3, -1, 1, -2, 2, -3, 3];
/** What a letter tells of the next one (the RFC's context tables, by class). */
const CTX = (() => {
  const a = new Uint8Array(256), b = new Uint8Array(256), c = new Uint8Array(256);
  const P: Record<string, number> = { ' ': 8, '!': 12, '"': 16, '#': 12, $: 12, '%': 20, '&': 12, "'": 16, '(': 24, ')': 28, '*': 12, '+': 12, ',': 32, '-': 12, '.': 36, '/': 12, ':': 32, ';': 32, '<': 24, '=': 40, '>': 28, '?': 12, '@': 12, '[': 24, '\\': 12, ']': 28, '^': 12, _: 12, '`': 12, '{': 24, '|': 12, '}': 28, '~': 12, '\t': 4, '\n': 4, '\r': 4 };
  for (const [k, v] of Object.entries(P)) a[k.charCodeAt(0)] = v;
  for (let i = 48; i < 58; i++) a[i] = 44; for (let i = 65; i < 91; i++) a[i] = 'AEIOU'.includes(String.fromCharCode(i)) ? 48 : 52; for (let i = 97; i < 123; i++) a[i] = 'aeiou'.includes(String.fromCharCode(i)) ? 56 : 60;
  for (let i = 128; i < 256; i++) a[i] = (i & 1) + (i >= 192 ? 2 : 0);
  for (let i = 33; i < 127; i++) b[i] = i >= 97 && i < 123 ? 3 : (i >= 65 && i < 91) || (i >= 48 && i < 58) ? 2 : 1; for (let i = 224; i < 256; i++) b[i] = 2;
  for (let i = 1; i < 256; i++) c[i] = i < 16 ? 1 : i < 64 ? 2 : i < 128 ? 3 : i < 192 ? 4 : i < 240 ? 5 : i < 255 ? 6 : 7;
  return { a, b, c };
})();
const WORD_BITS = [0, 0, 0, 0, 10, 10, 11, 11, 10, 10, 10, 10, 10, 9, 9, 8, 7, 7, 8, 7, 7, 6, 6, 5, 5];
const WORD_AT = WORD_BITS.map((_, l) => { let o = 0; for (let k = 4; k < l; k++) o += k << WORD_BITS[k]; return o; });
let words: Uint8Array | null = null; let changes: { pre: Uint8Array; how: number; post: Uint8Array }[] | null = null;
const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const upper = (b: Uint8Array, i: number): number => { if (b[i] < 0xc0) { if (b[i] >= 97 && b[i] <= 122) b[i] ^= 32; return 1; } if (b[i] < 0xe0) { if (i + 1 < b.length) b[i + 1] ^= 32; return 2; } if (i + 2 < b.length) b[i + 2] ^= 5; return 3; };
/** A dictionary word, changed as asked. */
function wordOf(len: number, id: number): Uint8Array {
  if (len < 4 || len > 24) throw new Error('brotli: word'); words ??= unbrotli(latin1(atob(WORDS)), 122784);
  changes ??= CHANGES.split('~').map((l) => { const [p, h, s] = l.split('|'); return { pre: latin1(p), how: Number(h), post: latin1(s) }; });
  const ch = changes[id >> WORD_BITS[len]]; if (!ch) throw new Error('brotli: change'); const at = WORD_AT[len] + (id & ((1 << WORD_BITS[len]) - 1)) * len;
  const w = words.slice(at + (ch.how >= 12 ? Math.min(len, ch.how - 11) : 0), at + len - (ch.how <= 9 ? Math.min(len, ch.how) : 0));
  if (ch.how === 10 && w.length) upper(w, 0); else if (ch.how === 11) for (let i = 0; i < w.length; ) i += upper(w, i);
  const out = new Uint8Array(ch.pre.length + w.length + ch.post.length); out.set(ch.pre); out.set(w, ch.pre.length); out.set(ch.post, ch.pre.length + w.length); return out;
}

/** The whole stream unpacked; `max`: the most it may give (more is a damaged or a hostile file). */
export function unbrotli(src: Uint8Array, max: number): Uint8Array {
  const r = new Bits(src); let wbits = 16; if (r.read(1)) { const n = r.read(3); if (n) wbits = 17 + n; else { const m = r.read(3); if (m === 1) throw new Error('brotli: window'); wbits = m ? 8 + m : 17; } }
  const window = (1 << wbits) - 16; let out = new Uint8Array(Math.min(max, Math.max(1024, src.length * 4))); let pos = 0; const ring = [16, 15, 11, 4]; let rp = 0;
  const room = (n: number) => { if (pos + n > max) throw new Error('brotli: size'); if (pos + n > out.length) { const o = new Uint8Array(Math.min(max, Math.max(pos + n, out.length * 2))); o.set(out.subarray(0, pos)); out = o; } };
  for (let last = false; !last; ) {
    last = !!r.read(1); if (last && r.read(1)) break; const nib = r.read(2);
    if (nib === 3) { if (r.read(1)) throw new Error('brotli: reserved'); const k = r.read(2); let skip = 0; for (let i = 0; i < k; i++) skip += r.read(8) * 2 ** (8 * i); if (k) skip++; r.align(); r.p -= r.n >> 3; r.v = r.n = 0; r.p += skip; continue; }
    let left = 0; for (let i = 0; i < nib + 4; i++) left += r.read(4) * 2 ** (4 * i); left++;
    if (!last && r.read(1)) { r.align(); r.p -= r.n >> 3; r.v = r.n = 0; room(left); if (r.p + left > src.length) throw new Error('brotli: cut'); out.set(src.subarray(r.p, r.p + left), pos); pos += left; r.p += left; continue; }
    room(left); const end = pos + left;
    // (Three kinds of blocks — letters, commands, distances —, each with its own changing type.)
    const types: number[] = [], kind: (Code | null)[] = [], span: (Code | null)[] = [], len: number[] = [], cur = [0, 0, 0], was = [1, 1, 1];
    for (let k = 0; k < 3; k++) { types[k] = readCount(r); kind[k] = span[k] = null; len[k] = 1 << 28; if (types[k] > 1) { kind[k] = readCode(r, types[k] + 2); span[k] = readCode(r, 26); const [a, x] = BLOCK[sym(r, span[k]!)]; len[k] = a + r.read(x); } }
    const swap = (k: number) => { const c = sym(r, kind[k]!); const t = c === 0 ? was[k] : c === 1 ? cur[k] + 1 : c - 2; was[k] = cur[k]; cur[k] = t >= types[k] ? t - types[k] : t; const [a, x] = BLOCK[sym(r, span[k]!)]; len[k] = a + r.read(x); };
    const post = r.read(2), direct = r.read(4) << post; const modes = Array.from({ length: types[0] }, () => r.read(2));
    const mapOf = (size: number): [number, Uint8Array] => {
      const n = readCount(r); const m = new Uint8Array(size); if (n < 2) return [n, m]; const rl = r.read(1) ? r.read(4) + 1 : 0; const c = readCode(r, n + rl);
      for (let i = 0; i < size; ) { const s = sym(r, c); if (!s) i++; else if (s <= rl) { i += (1 << s) + r.read(s); if (i > size) throw new Error('brotli: map'); } else m[i++] = s - rl; }
      if (r.read(1)) { const t = Array.from({ length: 256 }, (_, i) => i); for (let i = 0; i < size; i++) { const x = m[i]; const v = t[x]; m[i] = v; if (x) { t.splice(x, 1); t.unshift(v); } } } return [n, m];
    };
    const [nl, lmap] = mapOf(types[0] * 64), [nd, dmap] = mapOf(types[2] * 4);
    const lit = Array.from({ length: nl }, () => readCode(r, 256)), cmd = Array.from({ length: types[1] }, () => readCode(r, 704)), dis = Array.from({ length: nd }, () => readCode(r, 16 + direct + (48 << post)));
    while (pos < end) {
      if (!len[1]) swap(1); len[1]--; const c = sym(r, cmd[cur[1]]); let cell = c >> 6; const near = cell < 2; if (!near) cell -= 2;
      const [ia, ix] = INS[INS_AT[cell] + ((c >> 3) & 7)], [ca, cx] = COPY[COPY_AT[cell] + (c & 7)]; const ins = ia + r.read(ix), n = ca + r.read(cx); if (pos + ins > end) throw new Error('brotli: letters');
      for (let i = 0; i < ins; i++) {
        if (!len[0]) swap(0); len[0]--; const p1 = pos ? out[pos - 1] : 0, p2 = pos > 1 ? out[pos - 2] : 0; const m = modes[cur[0]];
        const x = m === 0 ? p1 & 63 : m === 1 ? p1 >> 2 : m === 2 ? CTX.a[p1] | CTX.b[p2] : (CTX.c[p1] << 3) | CTX.c[p2]; out[pos++] = sym(r, lit[lmap[cur[0] * 64 + x]]);
      }
      if (pos >= end) break; let code = 0;
      if (!near) { if (!len[2]) swap(2); len[2]--; code = sym(r, dis[dmap[cur[2] * 4 + Math.min(n - 2, 3)]]); }
      let d: number;
      if (code < 16) d = ring[(rp + NEAR[code]) & 3] + NEAR_BY[code]; else if (code < 16 + direct) d = code - 15;
      else { const x = code - direct - 16; const nb = 1 + (x >> (post + 1)), h = x >> post; d = ((2 + (h & 1)) * 2 ** nb - 4 + r.read(nb)) * 2 ** post + (x & ((1 << post) - 1)) + direct + 1; }
      if (d <= 0) throw new Error('brotli: distance'); const far = Math.min(window, pos);
      if (d > far) { const w = wordOf(n, d - far - 1); if (pos + w.length > end) throw new Error('brotli: word'); out.set(w, pos); pos += w.length; continue; }
      if (code) { ring[rp & 3] = d; rp++; } if (pos + n > end) throw new Error('brotli: copy'); for (let i = 0; i < n; i++, pos++) out[pos] = out[pos - d];
    }
  }
  return out.subarray(0, pos);
}

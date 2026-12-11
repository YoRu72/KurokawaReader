// Capture — what one sampled frame looks like, in numbers (pure; no DOM, run in node by tests/capturelogic.cjs):
// its mean brightness, a 64-bit perceptual hash (the DCT of a 32×32 shrink, 8×8 low frequencies against their median),
// how sharp it is (the variance of its Laplacian), how much it moved against the frame sampled before it (the mean
// absolute difference) and its dominant colour (the fullest bucket of a small colour shrink).
import type { Sample } from './types';

/** A grey frame shrunk to `ow`×`oh` by box averaging. */
export function shrink(gray: Uint8Array, w: number, h: number, ow: number, oh: number): Float64Array {
  const out = new Float64Array(ow * oh);
  for (let y = 0; y < oh; y++) {
    const y0 = Math.floor((y * h) / oh), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / oh));
    for (let x = 0; x < ow; x++) {
      const x0 = Math.floor((x * w) / ow), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / ow)); let s = 0;
      for (let yy = y0; yy < y1; yy++) { const row = yy * w; for (let xx = x0; xx < x1; xx++) s += gray[row + xx]; }
      out[y * ow + x] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

const COS: Float64Array = (() => { const c = new Float64Array(32 * 32); for (let u = 0; u < 32; u++) for (let x = 0; x < 32; x++) c[u * 32 + x] = Math.cos(((2 * x + 1) * u * Math.PI) / 64); return c; })();
/** The perceptual hash: two 32-bit halves (bits 0–31 in `lo`, 32–63 in `hi`). */
export function phash(gray: Uint8Array, w: number, h: number): [number, number] {
  const s = shrink(gray, w, h, 32, 32); const tmp = new Float64Array(8 * 32); const d = new Float64Array(64);
  for (let u = 0; u < 8; u++) for (let y = 0; y < 32; y++) { let a = 0; for (let x = 0; x < 32; x++) a += s[y * 32 + x] * COS[u * 32 + x]; tmp[u * 32 + y] = a; }
  for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let a = 0; for (let y = 0; y < 32; y++) a += tmp[u * 32 + y] * COS[v * 32 + y]; d[v * 8 + u] = a; }
  const ac = Array.from(d).slice(1).sort((a, b) => a - b); const med = (ac[31] + ac[32]) / 2;
  let lo = 0, hi = 0;
  for (let i = 0; i < 64; i++) if (d[i] > med) { if (i < 32) lo |= 1 << i; else hi |= 1 << (i - 32); }
  return [hi >>> 0, lo >>> 0];
}
const pop = (x: number) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
/** Bits that differ between two hashes (0 = the same picture, ~32 = unrelated). */
export const hashDist = (a: readonly [number, number], b: readonly [number, number]): number => pop((a[0] ^ b[0]) >>> 0) + pop((a[1] ^ b[1]) >>> 0);
export const hashHex = (x: readonly [number, number]): string => x[0].toString(16).padStart(8, '0') + x[1].toString(16).padStart(8, '0');
export const hashOf = (s: string): [number, number] => [parseInt(s.slice(0, 8), 16) >>> 0, parseInt(s.slice(8, 16), 16) >>> 0];

/** Sharpness: the variance of the 4-neighbour Laplacian (a blurred or mid-dissolve frame scores low). */
export function sharpness(gray: Uint8Array, w: number, h: number): number {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; const l = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i]; s += l; s2 += l * l; n++;
  }
  if (!n) return 0; const m = s / n; return s2 / n - m * m;
}
export function meanLuma(gray: Uint8Array): number { let s = 0; for (let i = 0; i < gray.length; i++) s += gray[i]; return gray.length ? s / gray.length : 0; }
/** Motion against the frame before: the mean absolute difference of two same-sized grey frames (0–255). */
export function motion(a: Uint8Array, b: Uint8Array | null): number {
  if (!b || b.length !== a.length) return 0; let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length;
}
/** The dominant colour of a small RGB frame: its pixels in 4-bit buckets, the fullest one's average. */
export function dominant(rgb: Uint8Array): [number, number, number] {
  const n = Math.floor(rgb.length / 3); if (!n) return [0, 0, 0];
  const cnt = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < n; i++) { const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]; const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5); const c = cnt.get(k); if (c) { c[0]++; c[1] += r; c[2] += g; c[3] += b; } else cnt.set(k, [1, r, g, b]); }
  let best: [number, number, number, number] = [0, 0, 0, 0]; for (const c of cnt.values()) if (c[0] > best[0]) best = c;
  return [Math.round(best[1] / best[0]), Math.round(best[2] / best[0]), Math.round(best[3] / best[0])];
}

/** The mean colour of each quarter of a small RGB frame (w×h): 12 numbers. */
export function colourSig(rgb: Uint8Array, w: number, h: number): number[] {
  const out = new Array<number>(12).fill(0); const n = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y < h / 2 ? 0 : 2) + (x < w / 2 ? 0 : 1); const i = (y * w + x) * 3; out[q * 3] += rgb[i]; out[q * 3 + 1] += rgb[i + 1]; out[q * 3 + 2] += rgb[i + 2]; n[q]++; }
  return out.map((v, i) => Math.round(v / Math.max(1, n[Math.floor(i / 3)])));
}
/** Mean distance between two colour signatures (0 = alike, ~30+ = clearly different). */
export const sigDist = (a?: number[], b?: number[]): number => { if (!a || !b || a.length !== b.length) return 255; let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
/** Skin-toned share of the frame's middle (the central 60 %): drawn skin — warm, light, red over green over blue. */
export function skinShare(rgb: Uint8Array, w: number, h: number): number {
  let k = 0, n = 0;
  for (let y = Math.floor(h * 0.15); y < Math.ceil(h * 0.85); y++) for (let x = Math.floor(w * 0.2); x < Math.ceil(w * 0.8); x++) {
    const i = (y * w + x) * 3; const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2]; n++;
    if (r > 140 && r - b > 25 && r - b < 110 && g > b && r >= g && r - g < 70 && g > 90) k++;
  }
  return n ? Math.round((k / n) * 100) / 100 : 0;
}
/** One sampled frame turned into a Sample (`prev`: the grey frame sampled just before, for motion). */
export function frameSample(t: number, gray: Uint8Array, w: number, h: number, rgb: Uint8Array | null, prev: Uint8Array | null, rgbW = 16): Sample {
  const [hi, lo] = phash(gray, w, h);
  return { t: Math.round(t * 1000) / 1000, luma: Math.round(meanLuma(gray) * 10) / 10, hash: [hi, lo], sharp: Math.round(sharpness(gray, w, h)), motion: Math.round(motion(gray, prev) * 100) / 100, color: rgb ? dominant(rgb) : [0, 0, 0], ...(rgb && rgbW ? { sig: colourSig(rgb, rgbW, Math.floor(rgb.length / 3 / rgbW)), skin: skinShare(rgb, rgbW, Math.floor(rgb.length / 3 / rgbW)) } : {}) };
}

/** One scanned chunk's frames turned into samples (`from`: its first frame's time), the frame before it given in
 *  `prev`; the last frame handed back for the next chunk. The scan's worker and its fallback run this alike. */
export function chunkSamples(g: { gray: Uint8Array; rgb: Uint8Array; count: number; w: number; h: number; cw: number; ch: number }, from: number, fps: number, prev: Uint8Array | null): { samples: Sample[]; prev: Uint8Array | null } {
  const px = g.w * g.h, cx = g.cw * g.ch * 3; const samples: Sample[] = [];
  for (let k = 0; k < g.count; k++) {
    const gray = g.gray.subarray(k * px, (k + 1) * px);
    samples.push(frameSample(from + k / fps, gray, g.w, g.h, g.rgb.subarray(k * cx, (k + 1) * cx), prev, g.cw)); prev = gray.slice();
  }
  return { samples, prev };
}

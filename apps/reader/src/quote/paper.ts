// The old page a quote is printed on: a leaf torn from a book long kept — its edges ragged and darkened, its corners worn, its
// pulp showing. It is drawn here, point by point (no picture of a paper is carried by the app), measured in `u`, a thousandth
// of its width, and comes out the same each time: the random numbers start from one seed.

const UNDER = '#ffffff', PAGE = '#eaebec', DARK = '#5a5b5d', LIT = '#ffffff', SHADOW = '#2f3032';
/** How light the grain's tile is on the whole (see `grain`). */
const GREY = 0.97;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Smooth noise over w × h, −1 … 1: random values `cell` px apart (`cellY` down), read between them by a smooth step;
 *  `loop`, so that its edges meet. */
function noise(w: number, h: number, cell: number, rnd: () => number, cellY = cell, loop = false): Float32Array {
  const nx = Math.max(1, Math.round(w / cell)), ny = Math.max(1, Math.round(h / cellY)); if (loop) { cell = w / nx; cellY = h / ny; }
  const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cellY) + 2; const grid = Float32Array.from({ length: gw * gh }, () => rnd() * 2 - 1);
  if (loop) for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) grid[j * gw + i] = grid[(j % ny) * gw + (i % nx)];
  const out = new Float32Array(w * h), row = new Float32Array(gw); const step = (t: number) => t * t * (3 - 2 * t);
  const ix = new Int32Array(w), tx = new Float32Array(w); for (let x = 0; x < w; x++) { ix[x] = x / cell | 0; tx[x] = step(x / cell - ix[x]); }
  for (let y = 0; y < h; y++) {
    const gy = y / cellY | 0, ty = step(y / cellY - gy), a = gy * gw, b = a + gw;
    for (let i = 0; i < gw; i++) row[i] = grid[a + i] + (grid[b + i] - grid[a + i]) * ty;
    for (let x = 0, o = y * w; x < w; x++) { const i = ix[x]; out[o + x] = row[i] + (row[i + 1] - row[i]) * tx[x]; }
  }
  return out;
}
/** A wavering line `n` px long: the sum of waves, each [length, height] in px. */
function wave(n: number, rnd: () => number, ...waves: [number, number][]): Float32Array {
  const out = new Float32Array(n);
  for (const [len, high] of waves) { const f = noise(n, 1, Math.max(1, len), rnd); for (let i = 0; i < n; i++) out[i] += f[i] * high; }
  return out;
}
export const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return [c, c.getContext('2d')!]; };
type RGB = readonly [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as RGB;
/** A colour with its opacity. */
const fade = (hex: string, a: number): string => `rgba(${rgb(hex).join(',')},${a})`;
/** A picture w × h made point by point: `shade(i, x, y)` gives how far each is from `dark` (0) to `light` (1), and past them. */
function shaded(w: number, h: number, dark: RGB, light: RGB, shade: (i: number, x: number, y: number) => number): HTMLCanvasElement {
  const [c, x] = canvas(w, h); const d = x.createImageData(c.width, c.height), p = d.data;
  for (let y = 0, i = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++, i++) { const s = shade(i, xx, y), o = i * 4; for (let k = 0; k < 3; k++) p[o + k] = dark[k] + (light[k] - dark[k]) * s; p[o + 3] = 255; }
  x.putImageData(d, 0, 0); return c;
}
/** A tile of paper's grain, to be multiplied with a sheet (`GREY` on the whole, so a sheet under it is painted that much
 *  lighter): pulp in three sizes, lying a little across, as measured on an old page, and a darker point here and there. Its
 *  edges meet; what is broader belongs to the sheet's own shade, where it does not repeat. */
function grain(size: number, rnd: () => number): HTMLCanvasElement {
  const n = (cell: number, down: number) => noise(size, size, cell, rnd, down, true), dust = n(1.5, 1.4), pulp = n(3, 2), felt = n(7, 3.6), fleck = n(3.2, 2.5);
  return shaded(size, size, [0, 0, 0], [255, 255, 255], (i) => GREY + 0.0122 * (1.4 * (dust[i] + pulp[i]) + 1.3 * felt[i] - 34 * Math.max(0, -0.74 - fleck[i])));
}

/** The page, `W` × `H` px. */
export function page(W: number, H: number): HTMLCanvasElement {
  const [out, ctx] = canvas(W, H), u = W / 1000, rnd = seeded(7);
  ctx.fillStyle = UNDER; ctx.fillRect(0, 0, W, H);
  const w = Math.round(W), h = Math.round(H);
  // Its four edges, as they were torn: how far in from its margin each point of them is. Straight on the whole and a little
  // fuzzy, ragged here and there (`rag`), a nick or two.
  const torn = (n: number, sway: number, rag: number) => {
    const a = wave(n, rnd, [n * 0.6, sway * u], [130 * u, 0.9 * u], [2.1 * u, 0.22 * u], [0.9 * u, 0.2 * u]), where = wave(n, rnd, [120 * u, 1], [38 * u, 0.55]), chips = wave(n, rnd, [7.5 * u, 1.4 * u], [2.7 * u, 1.2 * u], [1.3 * u, 0.8 * u]);
    for (let i = 0; i < n; i++) a[i] += chips[i] * Math.max(0, where[i] - 0.12) * rag;
    for (let k = 0; k < 3; k++) { const at = rnd() * n, wide = (1.5 + rnd() * 4) * u, deep = (0.6 + rnd() * 1.8) * u * rag; for (let i = Math.max(0, at - wide | 0); i < Math.min(n, at + wide); i++) a[i] += deep * (1 - ((i - at) / wide) ** 2); }
    return a;
  };
  const M = { l: 33 * u, r: 32 * u, t: 31 * u, b: 33 * u };
  const L = torn(h, 4, 0.6), R = torn(h, 4, 1.7), T = torn(w, 5, 1.5), B = torn(w, 4, 0.6);
  // (Its corners are worn off a little, none like another.)
  const path = new Path2D(); const step = Math.max(1, 0.7 * u);
  const worn = [0, 1, 2, 3].map(() => ({ a: (4 + rnd() * 12) * u, b: (4 + rnd() * 12) * u }));
  const round = (x1: number, y1: number, x2: number, y2: number, cx: number, cy: number) => { const n = 9, out = 0.35 + rnd() * 0.3; for (let i = 1; i < n; i++) { const t = i / n, q = 2 * t * (1 - t) * out * 1.6; path.lineTo(x1 + (x2 - x1) * t + (cx - (x1 + x2) / 2) * q + (rnd() - 0.5) * 1.8 * u, y1 + (y2 - y1) * t + (cy - (y1 + y2) / 2) * q + (rnd() - 0.5) * 1.8 * u); } };
  const x0 = M.l, x9 = w - M.r, y0 = M.t, y9 = h - M.b; const [c1, c2, c3, c4] = worn;
  for (let x = x0 + c1.a; x < x9 - c2.a; x += step) path.lineTo(x, y0 + T[x | 0]);
  round(x9 - c2.a, y0 + T[x9 - c2.a | 0], x9 - R[y0 + c2.b | 0], y0 + c2.b, x9, y0);
  for (let y = y0 + c2.b; y < y9 - c3.b; y += step) path.lineTo(x9 - R[y | 0], y);
  round(x9 - R[y9 - c3.b | 0], y9 - c3.b, x9 - c3.a, y9 - B[x9 - c3.a | 0], x9, y9);
  for (let x = x9 - c3.a; x > x0 + c4.a; x -= step) path.lineTo(x, y9 - B[x | 0]);
  round(x0 + c4.a, y9 - B[x0 + c4.a | 0], x0 + L[y9 - c4.b | 0], y9 - c4.b, x0, y9);
  for (let y = y9 - c4.b; y > y0 + c1.b; y -= step) path.lineTo(x0 + L[y | 0], y);
  round(x0 + L[y0 + c1.b | 0], y0 + c1.b, x0 + c1.a, y0 + T[x0 + c1.a | 0], x0, y0);
  path.closePath();
  // The sheet's light and dark, at half its size (nothing in it is finer): its edges darkened by hands and air, a fold along
  // the top and the foot, smudges long dry.
  const k = 2, sw = Math.ceil(w / k), sh = Math.ceil(h / k); const v = u / k;
  const broad = noise(sw, sh, 330 * v, rnd), mid = noise(sw, sh, 74 * v, rnd), small = noise(sw, sh, 16 * v, rnd), lie = noise(sw, sh, 34 * v, rnd, 6 * v), tiny = noise(sw, sh, 5 * v, rnd, 3.8 * v), smudge = noise(sw, sh, 125 * v, rnd, 150 * v);
  const slow = (n: number, len: number) => wave(n, rnd, [len, 1], [len / 4, 0.4]);
  const foldT = wave(sw, rnd, [sw * 0.45, 4 * v], [90 * v, 1.4 * v], [16 * v, 0.9 * v]), foldB = wave(sw, rnd, [sw * 0.6, 6 * v], [110 * v, 1.6 * v]), onR = slow(sh, sh * 0.3), onL = slow(sh, sh * 0.25), onT = slow(sw, sw * 0.35), onB = slow(sw, sw * 0.4);
  // Its corners, crumpled and flattened again: thin crooked ridges of light in a darker ground, `p` and `q` from its two sides.
  const corner = (p: number, q: number, s: number, f: number): number => Math.exp(-(p + q) / (36 * v)) * (0.6 * (1 - Math.abs(s + 0.3 * f)) ** 9 * Math.max(0, 0.5 + f) - 0.13);
  const fall = (d: number, len: number) => (d <= 0 ? 1 : Math.exp(-d / len));
  // Smudges long dry, clear of the words: where, how wide and high, turned how much, how dark.
  const smudges = [[0.24, 0.13], [0.8, 0.2], [0.68, 0.83]].map(([x, y]) => { const a = (rnd() - 0.5) * 1.1; return { x: (x + (rnd() - 0.5) * 0.12) * sw, y: (y + (rnd() - 0.5) * 0.08) * sh, w: (13 + rnd() * 14) * v, h: (38 + rnd() * 30) * v, c: Math.cos(a), s: Math.sin(a), deep: 0.06 + rnd() * 0.05 }; });
  const fine = u > 0.6, under = (hex: string) => rgb(hex).map((c) => c / (fine ? GREY : 1)) as unknown as RGB;   // (a thumbnail shows neither grain nor specks)
  const pic = shaded(sw, sh, under(DARK), under(PAGE), (i, x, y) => {
    const l = x - M.l / k, r = sw - x - M.r / k, t = y - M.t / k, b = sh - y - M.b / k, m = mid[i], s = small[i], g = lie[i];
    // (Its head has been handled more than its foot.)
    const used = 1.5 - 0.75 * (y / sh); let d = (0.036 * broad[i] + 0.021 * m + 0.017 * s + 0.008 * g + 0.02 * tiny[i]) * used;
    // Toward the edges: narrow and deep, then wide and faint.
    d -= (0.3 + 0.12 * onR[y] + 0.09 * s + 0.06 * tiny[i]) * fall(r, 9 * v) + (0.2 + 0.06 * onR[y]) * fall(r, 34 * v) + (0.22 + 0.05 * onR[y] + 0.08 * m) * fall(r, 120 * v);
    d -= 0.13 * fall(r, 170 * v) * Math.exp(-(((y / sh - 0.3) / 0.13) ** 2));   // (where a thumb held it)
    d -= (0.15 + 0.08 * onL[y] + 0.05 * s) * fall(l, 7 * v) + (0.2 + 0.09 * onL[y] + 0.07 * m) * fall(l, 84 * v);
    d -= (0.22 + 0.08 * onT[x] + 0.08 * m) * fall(t, 100 * v) + (0.11 + 0.06 * onB[x] + 0.04 * m) * fall(b, 85 * v);
    // A light rim where the right edge curls up.
    if (r < 9 * v) d += 0.26 * Math.exp(-(((r - 3.2 * v) / (1.4 * v)) ** 2)) * Math.max(0, 0.35 + 0.7 * onR[y] + 0.7 * s + 0.5 * tiny[i]);
    // The fold along the top: dark above it, a soft line where it ends; along the foot: a line, and lighter below.
    const ft = 8.5 * v + foldT[x], fb = 15 * v + foldB[x], deep = Math.max(0, 0.95 + 0.4 * onT[x]), lift = Math.max(0, 0.85 + 0.5 * onB[x]);
    d -= deep * (0.22 + 0.09 * s + 0.07 * g + 0.04 * tiny[i]) / (1 + Math.exp((t - ft) / (1.9 * v))); d += 0.045 * deep * (1 + s) * Math.exp(-(((t - ft - 4 * v) / (1.9 * v)) ** 2));
    d += lift * (0.2 + 0.05 * s) / (1 + Math.exp((b - fb) / (1.1 * v))) - lift * 0.15 * (b > fb ? Math.exp(-(b - fb) / (3 * v)) : 0) - 0.14 * fall(b, 1.4 * v);
    const p = Math.min(l, r), q = Math.min(t, b); if (p + q < 130 * v) d += corner(Math.max(0, p), Math.max(0, q), s, tiny[i]);
    for (const z of smudges) { const zx = x - z.x, zy = y - z.y; if (Math.abs(zy) > 2 * z.h || Math.abs(zx) > 2 * z.h) continue; const far = ((zx * z.c + zy * z.s) / z.w) ** 2 + ((zy * z.c - zx * z.s) / z.h) ** 2; if (far < 4) d -= z.deep * Math.exp(-1.4 * far) * Math.max(0, 0.35 + 1.1 * s + 0.7 * g + 0.6 * m + 0.4 * tiny[i]); }
    const dirt = smudge[i] + 0.35 * m + 0.2 * s; if (dirt > 0.42) d -= Math.min(0.045, (dirt - 0.42) * 0.09) * (1 + 0.35 * g) * used;
    return 1 + d;
  });
  ctx.save(); ctx.clip(path); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(pic, 0, 0, sw, sh, 0, 0, sw * k, sh * k);
  if (fine) {
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = ctx.createPattern(grain(512, rnd), 'repeat')!; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
    // Creases at the corners, each a line of light with its shadow over it, strongest in its middle.
    const crease = (x: number, y: number, x2: number, y2: number, bow: number, wide: number) => {
      const n = 48, at = (i: number, up: number) => { const t = i / n; return [x + (x2 - x) * t + wob[i] * 0.3, y + (y2 - y) * t + bow * 4 * t * (1 - t) + wob[i] - up] as const; }, wob = wave(n + 1, rnd, [14, 1.6 * u], [5, 0.7 * u]), thick = wave(n + 1, rnd, [9, 0.5]);
      for (const [up, ink, a] of [[1.5 * u, SHADOW, 0.34], [0, LIT, 0.85]] as const) for (let i = 0; i < n; i++) { const mid = Math.sin((Math.PI * (i + 0.5)) / n) ** 0.7; ctx.beginPath(); ctx.moveTo(...at(i, up)); ctx.lineTo(...at(i + 1, up)); ctx.lineWidth = wide * u * mid * (0.8 + thick[i]); ctx.strokeStyle = fade(ink, a * mid * (0.75 + thick[i])); ctx.stroke(); }
    };
    ctx.lineCap = 'butt'; crease(x9 - 5 * u, y9 - 25 * u, x9 - 175 * u, y9 - 15 * u, -3 * u, 2); crease(x9 - 120 * u, y9 - 17 * u, x9 - 215 * u, y9 - 21 * u, -5 * u, 1.2); crease(x0 + 6 * u, y9 - 30 * u, x0 + 95 * u, y9 - 16 * u, 4 * u, 1.7); crease(x0 + 14 * u, y0 + 17 * u, x0 + 150 * u, y0 + 15 * u, 3 * u, 1.5); crease(x9 - 24 * u, y0 + 12 * u, x9 - 9 * u, y0 + 85 * u, 2 * u, 1.5);
    const many = (W * H) / 1e6;
    // Fibres and specks in the pulp; scratches, each a line of light with its shadow beside it.
    for (let i = 0; i < 40 * many; i++) { const x = rnd() * W, y = rnd() * H, len = (3 + rnd() * 8) * u, turn = (rnd() - 0.5) * 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + len * 0.5, y + (rnd() - 0.5) * 6 * u, x + len * Math.cos(turn), y + len * Math.sin(turn) * 0.7); ctx.lineWidth = (0.3 + rnd() * 0.35) * u; ctx.strokeStyle = rnd() < 0.6 ? fade(SHADOW, 0.06 + rnd() * 0.1) : fade(LIT, 0.15 + rnd() * 0.25); ctx.stroke(); }
    for (let i = 0; i < 110 * many; i++) { ctx.fillStyle = fade(SHADOW, 0.05 + rnd() * rnd() * 0.32); ctx.beginPath(); ctx.ellipse(rnd() * W, rnd() * H, (0.3 + rnd() * 0.65) * u, (0.3 + rnd() * 0.45) * u, rnd() * 3, 0, 7); ctx.fill(); }
    for (let i = 0; i < 8; i++) { const x = (0.08 + rnd() * 0.8) * W, y = (0.06 + rnd() * 0.86) * H, len = (6 + rnd() * rnd() * 95) * u, a = (rnd() - 0.6) * 0.9, bend = (rnd() - 0.5) * 0.22 * len, thin = 0.5 + rnd() * 0.5; for (const [off, ink] of [[0.9, fade(SHADOW, 0.12)], [0, fade(LIT, 0.5)]] as const) { ctx.beginPath(); ctx.moveTo(x, y + off * u); ctx.quadraticCurveTo(x + Math.cos(a) * len / 2, y + Math.sin(a) * len / 2 + bend + off * u, x + Math.cos(a) * len, y + Math.sin(a) * len + off * u); ctx.lineWidth = 1.1 * thin * u; ctx.lineCap = 'round'; ctx.strokeStyle = ink; ctx.stroke(); } }
  }
  ctx.restore();
  // The torn edge itself: a thin dark line.
  ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(0.5, 0.75 * u); ctx.strokeStyle = fade(SHADOW, 0.34); ctx.stroke(path);
  return out;
}

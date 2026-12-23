// GIF — the smoothest place to start again: which stretch ends on a picture like the one it began with. Each small
// picture of the preview becomes a signature — its brightness on a 16×12 grid and a little of its colour —, and for
// every pair of moments the pictures around them are compared too, so that not only the picture but the movement goes
// on. Pure (tests/gifparts.cjs); the page gives the signatures (signature()).

export const SIG_W = 16, SIG_H = 12; const CELLS = SIG_W * SIG_H;
/** A picture's signature from its RGBA at 16×12: brightness, then two colour differences, each 0–255. */
export function signature(rgba: ArrayLike<number>): Float32Array {
  const s = new Float32Array(CELLS * 3); for (let i = 0; i < CELLS; i++) { const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2]; const y = 0.299 * r + 0.587 * g + 0.114 * b; s[i] = y; s[CELLS + i] = (b - y) * 0.5; s[CELLS * 2 + i] = (r - y) * 0.5; } return s;
}
/** How far apart two pictures are: 0 the same, about 1 for a step of one grey level all over. */
export function apart(a: Float32Array, b: Float32Array): number { let d = 0; for (let i = 0; i < a.length; i++) { const x = a[i] - b[i]; d += x * x; } return Math.sqrt(d / a.length); }

export interface Loop { a: number; b: number; /** 0–1: how unseen the join is. */ smooth: number }
export interface LoopAsk { /** The first picture's moment, and how many a second. */ from: number; rate: number; /** The shortest and the longest stretch, in seconds. */ least: number; most: number; /** The range at hand: a stretch near it comes first among equals. */ near: [number, number]; /** How many. */ want?: number }
/** The best stretches, the smoothest first, each clearly another one. */
export function findLoops(sigs: Float32Array[], o: LoopAsk): Loop[] {
  const n = sigs.length; const lo = Math.max(3, Math.round(o.least * o.rate)), hi = Math.min(n - 1, Math.round(o.most * o.rate)); if (n < lo + 2) return [];
  // The usual step from one picture to the next: a join no larger than that is not seen.
  const steps: number[] = []; for (let i = 1; i < n; i++) steps.push(apart(sigs[i - 1], sigs[i])); const sorted = [...steps].sort((x, y) => x - y); const usual = Math.max(0.6, sorted[Math.floor(sorted.length * 0.6)]);
  // (What moves counts: in a stretch where nothing does, every join is perfect and none is worth having.)
  const moved = [0]; for (const s of steps) moved.push(moved[moved.length - 1] + s); const lively = Math.max(moved[n - 1] / (n - 1), 0.05);
  const cache = new Map<number, number>(); const d = (i: number, j: number): number => { const k = i * n + j; let v = cache.get(k); if (v === undefined) { v = apart(sigs[i], sigs[j]); cache.set(k, v); } return v; };
  const found: { i: number; j: number; seam: number; score: number }[] = [];
  for (let i = 0; i + lo < n; i++) for (let j = i + lo; j <= Math.min(n - 1, i + hi); j++) {
    const here = d(i, j); if (here > usual * 6) continue;
    // (The stretch shows i … j−1 and begins again at i, which stands where j would have been.)
    const around = i > 0 && j < n - 1 ? (d(i - 1, j - 1) + d(i + 1, j + 1)) / 2 : here * 1.1; const seam = 0.6 * here + 0.4 * around; const still = Math.max(0, 0.5 - (moved[j] - moved[i]) / (j - i) / lively);
    const far = (Math.abs(o.from + i / o.rate - o.near[0]) + Math.abs(o.from + j / o.rate - o.near[1])) * 0.02; const short = Math.max(0, 1.5 - (j - i) / o.rate) * 0.15; found.push({ i, j, seam, score: seam / usual + still * 2 + Math.min(0.5, far) + short });
  }
  found.sort((x, y) => x.score - y.score); const out: typeof found = []; const gap = o.rate * 0.35;
  for (const f of found) { if (out.length >= (o.want ?? 3)) break; if (out.every((x) => Math.abs(x.i - f.i) > gap || Math.abs(x.j - f.j) > gap)) out.push(f); }
  return out.map((f) => ({ a: o.from + f.i / o.rate, b: o.from + f.j / o.rate, smooth: Math.max(0, Math.min(1, 1.25 - f.seam / usual / 4)) }));
}

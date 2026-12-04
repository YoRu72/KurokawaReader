// Intros and credits found by their sound (pure; the reading of the files is introFind.ts): a series' opening and
// ending sound the same in every episode, so the longest stretch of sound two episodes share near their start is the
// intro, and near their end the credits. Each stretch of sound becomes a compact print — 8 kHz mono, one 16-bit word
// every 0.1 s: whether the energy difference between neighbouring frequency bands rose or fell since the frame
// before (so a louder or quieter copy prints the same) — and two prints are laid against each other at the shifts
// where their words agree most, the longest agreeing run kept (a few words lost to noise do not break it).

export const PRINT = {
  rate: 8000, /** The frame's length and step, in samples (0.256 s and 0.05 s). */ win: 2048, hop: 400,
  /** Band edges: 17 bands spread evenly in pitch between these (Hz). */ bands: 17, lo: 250, hi: 3800,
  /** A frame quieter than this (its RMS against full scale) is silence: it never agrees with anything. */ quiet: 0.003,
  /** Two words agree when this many bits differ at most. */ bits: 4,
  /** The run: frames counted in a window of this many; inside it when at least `need` agree and they are at least
   *  `ratio` of the frames with sound in both; a window with fewer than `heard` such frames keeps the state it had; a
   *  run with sound in under `heardShare` of its frames is mostly silence — none; a run ends after `gap` frames outside. */ gap: 20, window: 41, need: 6, ratio: 0.3, heard: 6, heardShare: 0.5,
  /** A shared run shorter than this (s) is no intro; longer than this is no intro either (the same episode twice). */ minRun: 20, maxRun: 240,
  /** How much of each end is read (minutes). */ headMin: 6, tailMin: 6,
};
/** A frame of silence. */
export const SILENT = 0xffffffff;

let fftN = 0; let cosT: Float64Array; let sinT: Float64Array; let rev: Uint32Array; let hann: Float64Array; let edges: number[] = [];
function setup(): void {
  const n = PRINT.win; if (fftN === n) return; fftN = n;
  cosT = new Float64Array(n / 2); sinT = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / n); sinT[i] = -Math.sin((2 * Math.PI * i) / n); }
  rev = new Uint32Array(n); const bitsN = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bitsN; b++) r |= ((i >> b) & 1) << (bitsN - 1 - b); rev[i] = r; }
  hann = new Float64Array(n); for (let i = 0; i < n; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  edges = []; for (let b = 0; b <= PRINT.bands; b++) edges.push(Math.round((PRINT.lo * Math.pow(PRINT.hi / PRINT.lo, b / PRINT.bands) * n) / PRINT.rate));
}
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1; const step = n / size;
    for (let i = 0; i < n; i += size) for (let k = 0; k < half; k++) {
      const c = cosT[k * step], s = sinT[k * step]; const a = i + k, b = a + half;
      const tr = re[b] * c - im[b] * s; const ti = re[b] * s + im[b] * c;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}
/** How many frames a stretch of `samples` gives. */
export const framesOf = (samples: number): number => (samples < PRINT.win ? 0 : 1 + Math.floor((samples - PRINT.win) / PRINT.hop));
/** The time (s, from the stretch's start) a frame stands for: its middle. */
export const frameTime = (i: number): number => (i * PRINT.hop + PRINT.win / 2) / PRINT.rate;

/** The print of 8 kHz mono samples (16-bit, or −1..1). `yieldEvery` frames, `pause` is awaited (the page kept
 *  responsive); `gone` stops it (null). */
export async function printOf(pcm: Int16Array | Float32Array, o: { pause?: () => Promise<void>; yieldEvery?: number; gone?: () => boolean } = {}): Promise<Uint32Array | null> {
  setup(); const n = PRINT.win; const frames = framesOf(pcm.length); const out = new Uint32Array(frames);
  const scale = pcm instanceof Int16Array ? 1 / 32768 : 1;
  const re = new Float64Array(n); const im = new Float64Array(n); const band = new Float64Array(PRINT.bands); let prev: Float64Array | null = null;
  for (let f = 0; f < frames; f++) {
    if (o.pause && o.yieldEvery && f % o.yieldEvery === 0 && f) { await o.pause(); if (o.gone?.()) return null; }
    const at = f * PRINT.hop; let sq = 0;
    for (let i = 0; i < n; i++) { const v = pcm[at + i] * scale; sq += v * v; re[i] = v * hann[i]; im[i] = 0; }
    const rms = Math.sqrt(sq / n);
    fft(re, im);
    for (let b = 0; b < PRINT.bands; b++) { let e = 1e-12; for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) e += re[k] * re[k] + im[k] * im[k]; band[b] = e; }
    if (rms < PRINT.quiet || !prev) { out[f] = SILENT; prev = rms < PRINT.quiet ? null : Float64Array.from(band); continue; }
    let w = 0;
    for (let b = 0; b < PRINT.bands - 1; b++) if (band[b] - band[b + 1] - (prev[b] - prev[b + 1]) > 0) w |= 1 << b;
    out[f] = w >>> 0; prev.set(band);
  }
  return out;
}

const pop = (x: number): number => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

/** The longest run two prints share: its first and last frame in each (`a` from aStart to aEnd, `b` the same shifted),
 *  and the share of its frames that agree; null — none of at least `minFrames`. */
export function longestShared(a: Uint32Array, b: Uint32Array, minFrames = Math.round(PRINT.minRun / (PRINT.hop / PRINT.rate))): { aStart: number; aEnd: number; bStart: number; bEnd: number; share: number } | null {
  // (The shifts worth trying: where the same word falls in both, counted — a word common to many frames left out.)
  const at = new Map<number, number[]>();
  for (let j = 0; j < b.length; j++) { if (b[j] === SILENT) continue; const l = at.get(b[j]); if (!l) at.set(b[j], [j]); else if (l.length <= 64) l.push(j); }
  const votes = new Int32Array(a.length + b.length);
  for (let i = 0; i < a.length; i++) { if (a[i] === SILENT) continue; const l = at.get(a[i]); if (!l || l.length > 64) continue; for (const j of l) votes[j - i + a.length]++; }
  const tops: number[] = [];
  for (let k = 0; k < 8; k++) {
    let best = -1, bv = 4; for (let d = 0; d < votes.length; d++) if (votes[d] > bv) { bv = votes[d]; best = d; }
    if (best < 0) break; tops.push(best - a.length); for (let d = Math.max(0, best - 3); d <= Math.min(votes.length - 1, best + 3); d++) votes[d] = 0;
  }
  let win: { aStart: number; aEnd: number; bStart: number; bEnd: number; share: number } | null = null;
  const W = PRINT.window, half = W >> 1;
  for (const d0 of tops) for (const d of [d0 - 1, d0, d0 + 1]) {
    // (a[i] against b[i + d], over the frames both have.)
    const i0 = Math.max(0, -d), i1 = Math.min(a.length, b.length - d); if (i1 - i0 < minFrames) continue;
    // (Silence in either is neither agreement nor disagreement — a quiet gap in the dialogue of an opening's scene, or
    // a quieter copy under the silence line —: a window with almost nothing to hear keeps the state it had.)
    const m = new Uint8Array(i1 - i0); const v = new Uint8Array(i1 - i0);
    for (let i = i0; i < i1; i++) { const x = a[i], y = b[i + d]; if (x === SILENT || y === SILENT) continue; v[i - i0] = 1; m[i - i0] = pop((x ^ y) >>> 0) <= PRINT.bits ? 1 : 0; }
    const sm = new Int32Array(m.length + 1), sv = new Int32Array(m.length + 1);
    for (let i = 0; i < m.length; i++) { sm[i + 1] = sm[i] + m[i]; sv[i + 1] = sv[i] + v[i]; }
    let runStart = -1; let lastIn = -1; let was = false;
    for (let i = 0; i <= m.length; i++) {
      let inside = false;
      if (i < m.length) { const lo = Math.max(0, i - half), hi = Math.min(m.length, i + half + 1); const M = sm[hi] - sm[lo], V = sv[hi] - sv[lo]; inside = V < PRINT.heard ? was : M >= PRINT.need && M >= V * PRINT.ratio; }
      was = inside;
      if (inside) { if (runStart < 0) runStart = i; lastIn = i; }
      // (A run ends only after a second outside: a moment's doubt does not cut it.)
      if (runStart >= 0 && (i === m.length || (!inside && i - lastIn > PRINT.gap))) {
        // (Trimmed to the first and last frame that agree.)
        let s = runStart, e = lastIn; while (s <= e && !m[s]) s++; while (e >= s && !m[e]) e--;
        const heard = sv[e + 1] - sv[s];
        if (e - s + 1 >= minFrames && heard >= (e - s + 1) * PRINT.heardShare && (!win || e - s > win.aEnd - win.aStart)) win = { aStart: s + i0, aEnd: e + i0, bStart: s + i0 + d, bEnd: e + i0 + d, share: (sm[e + 1] - sm[s]) / Math.max(1, heard) };
        runStart = -1;
      }
    }
  }
  return win;
}

/** A shared part in seconds: `a` read from `aAt` s, `b` from `bAt` s; null — none, too short, or too long. */
export function sharedPart(a: Uint32Array, b: Uint32Array, aAt: number, bAt: number): { start: number; end: number; otherStart: number; otherEnd: number; share: number } | null {
  const r = longestShared(a, b); if (!r) return null;
  const halfHop = PRINT.hop / PRINT.rate / 2;
  const start = aAt + frameTime(r.aStart) - halfHop, end = aAt + frameTime(r.aEnd) + halfHop;
  if (end - start < PRINT.minRun || end - start > PRINT.maxRun) return null;
  return { start, end, otherStart: bAt + frameTime(r.bStart) - halfHop, otherEnd: bAt + frameTime(r.bEnd) + halfHop, share: r.share };
}

/** What a file's found parts are kept as: the intro from its start, the credits from its end (so they hold whatever
 *  length the file is read with); `n` — how many episodes agreed on it. */
export interface FoundParts { intro?: [number, number]; outro?: [number, number]; n?: number; at: number }
/** The kept parts as skip segments for a file of `duration` s (the credits counted back from its end). */
export function partsToSegments(p: FoundParts | null | undefined, duration: number): { kind: 'intro' | 'outro'; start: number; end: number; source: 'fingerprint'; confidence: number }[] {
  if (!p || !(duration > 0)) return [];
  const c = p.n && p.n > 1 ? 0.75 : 0.6; const out: ReturnType<typeof partsToSegments> = [];
  if (p.intro) out.push({ kind: 'intro', start: p.intro[0], end: p.intro[1], source: 'fingerprint', confidence: c });
  if (p.outro) out.push({ kind: 'outro', start: Math.max(0, duration - p.outro[0]), end: Math.min(duration, duration - p.outro[1]), source: 'fingerprint', confidence: c });
  return out.filter((s) => s.end - s.start >= PRINT.minRun - 1);
}
/** Two findings of the same part agree when both ends are within this many seconds. */
export const sameFinding = (a: [number, number], b: [number, number], tol = 3): boolean => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;

/** The episodes of the same show beside a file: same title (as the file names read), another episode number, a
 *  video — nearest first (the next one before the one before at the same distance), at most `max`. */
export function neighbours(name: string, beside: { name: string; path: string; size?: number; mtime?: number }[], parse: (n: string) => { title?: string; episode?: number }, max = 2): { name: string; path: string; size?: number; mtime?: number; episode: number }[] {
  const VIDEO = /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|wmv|flv|ogv)$/i;
  const norm = (s?: string) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const me = parse(name); const title = norm(me.title); if (!title || me.episode === undefined) return [];
  return beside.filter((f) => f.name !== name && VIDEO.test(f.name)).map((f) => ({ f, p: parse(f.name) }))
    .filter((x) => norm(x.p.title) === title && x.p.episode !== undefined && x.p.episode !== me.episode)
    .map((x) => ({ ...x.f, episode: x.p.episode! }))
    .sort((x, y) => Math.abs(x.episode - me.episode!) - Math.abs(y.episode - me.episode!) || y.episode - x.episode)
    .slice(0, max);
}

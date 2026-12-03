// Capture — choosing the frames (pure). STILLS: the kept runtime (marked ranges left out) split into N stretches, the
// best scene of each giving its sharpest frame — never a dark one, never inside a fade or a dissolve, never a blurred
// one —, near-duplicates dropped; «random» a seeded shuffle among the good candidates (the same seed gives the same
// set; another seed, another good set). One pick re-rolled, or nudged a frame or a second. GIF MOMENTS: short spans
// inside one scene with real motion, spread out, preferring ones that loop, or bound by one subtitle line.
import type { ScanResult, Pick, PickOptions, GifMoment, GifOptions, Scene, MarkedRange } from './types';
import { hashDist, sigDist } from './features';
import { DARK, inTransition, inRanges } from './analyze';

/** A small seeded generator (mulberry32): the same seed, the same sequence. */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A fresh seed for one draw (a press of «Pick again», a run): truly random in use; a fixed sequence when a test has
 *  set `__ktTestSeed` on the page (Tools 0.24.4: every test run the same). */
let testSeq: number | null = null;
export function nextSeed(): number {
  const g = globalThis as { __ktTestSeed?: number };
  if (typeof g.__ktTestSeed === 'number') { testSeq = ((testSeq ?? g.__ktTestSeed) * 1103515245 + 12345) >>> 0; return testSeq || 1; }
  try { const a = new Uint32Array(1); globalThis.crypto.getRandomValues(a); return a[0] || 1; } catch { return ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1; }
}
/** The ranges left out; a found one (not from chapters, not set by hand) widened a few seconds each side, as its edges are only near. */
export const DETECT_PAD = 6;
const rangesOf = (scan: ScanResult, o: PickOptions): MarkedRange[] => (o.skipRanges ? (o.ranges ?? scan.ranges).map((r) => (r.source === 'detected' ? { ...r, start: Math.max(0, r.start - DETECT_PAD), end: r.end + DETECT_PAD } : r)) : []);

interface Cand { scene: Scene; i: number; t: number; score: number; mid: number; /** A person likely in it (skin-toned middle). */ subject: number }
/** Two picks look alike: the same shot's colours (quarters within this mean distance), whatever their time. */
export const LOOKALIKE = 16;
/** Every sixth stretch prefers a scene with no one in it, so a batch keeps some scenery. */
/** A candidate «has a subject» from this share of its skin-toned middle (relative to 12 %: about 3.6 % of it). */
export const SUBJECT = 0.3;
export const isSceneryBucket = (k: number, n: number): boolean => n >= 4 && k % 6 === 5 % Math.min(6, n);
/** The candidate frame of each usable scene (its best sample), with a quality score. */
function candidates(scan: ScanResult, o: PickOptions): Cand[] {
  const s = scan.samples; const R = rangesOf(scan, o); const out: Cand[] = [];
  const sharp = s.map((x) => x.sharp).sort((a, b) => a - b); const p50 = sharp[sharp.length >> 1] || 1;
  const mot = s.map((x) => x.motion).sort((a, b) => a - b); const p90 = mot[Math.floor(mot.length * 0.9)] || 255;
  for (const sc of scan.scenes) {
    if (sc.length < 0.6 || sc.best < 0) continue;
    const b = s[sc.best]; const mid = (sc.start + sc.end) / 2;
    if (R.length && (inRanges(R, b.t) || inRanges(R, mid))) continue;
    if (o.rejectBad) {
      if (b.luma < DARK + 6 || sc.luma < DARK) continue;
      if (inTransition(scan.cuts, b.t, 0.25)) continue;
      if (b.sharp < 0.35 * p50) continue;
      if (b.motion > p90 && b.motion > 18) continue;
    }
    // (Sharp, calm, long enough to be a real shot, neither black nor blown out.)
    const subject = Math.min(1, (b.skin ?? 0) / 0.12);
    const score = Math.min(2, b.sharp / p50) + Math.min(1, sc.length / 4) * 0.6 - (b.motion / 40) - (b.luma > 235 ? 0.5 : 0);
    out.push({ scene: sc, i: sc.best, t: b.t, score, mid, subject });
  }
  return out;
}
/** The kept runtime cut into n equal stretches: the bucket of time `t`. */
function bucketer(scan: ScanResult, o: PickOptions, n: number): (t: number) => number {
  const R = rangesOf(scan, o).filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const keptBefore = (t: number) => { let k = t; for (const r of R) { if (t <= r.start) break; k -= Math.min(t, r.end) - r.start; } return Math.max(0, k); };
  const total = Math.max(1e-6, keptBefore(scan.duration));
  return (t: number) => Math.min(n - 1, Math.max(0, Math.floor((keptBefore(t) / total) * n)));
}

function choose(pool: Cand[], taken: Pick[], o: PickOptions, scan: ScanResult, rand: () => number, scenery = false, gap = 0): Cand | null {
  const dd = o.dupDistance ?? 10;
  // (Tools 0.24.4: `gap` — never a frame within that many seconds of a pick made, even across a cut: two frames a moment
  // apart read as the same picture twice.)
  const ok = pool.filter((c) => !taken.some((p) => !p.off && (p.scene === c.scene.index || Math.abs(p.t - c.t) < gap || (o.dropDupes && hashDist(scan.samples[c.i].hash, hashAt(scan, p.t)) < dd))));
  if (!ok.length) return null;
  // (Worth: quality; a person in it (or, in a scenery stretch, no one); less when it looks like a pick already made —
  // the same shot's colours seen again later in the episode.)
  const worth = new Map<Cand, number>();
  for (const c of ok) {
    const sig = scan.samples[c.i].sig;
    const alike = o.dropDupes ? taken.filter((p) => { if (p.off) return false; const q = scan.samples[nearest(scan, p.t)]; if (sigDist(sig, q?.sig) < LOOKALIKE) return true;
      // (Two close-ups of one person: both with a subject and the same colours on top — hair, hood — and in the middle.)
      return c.subject > 0.3 && (q?.skin ?? 0) > 0.036 && !!sig && !!q?.sig && sigDist(sig.slice(0, 6), q.sig.slice(0, 6)) < 26 && Math.abs((scan.samples[c.i].skin ?? 0) - (q.skin ?? 0)) < 0.2; }).length : 0;
    worth.set(c, c.score + (scenery ? (c.subject < 0.2 ? 0.8 : 0) : 0.4 * c.subject) - 1.0 * alike);
  }
  ok.sort((a, b) => worth.get(b)! - worth.get(a)!);
  // (Outside a scenery stretch, a frame with a subject always wins over one without — an empty table, an empty boat —
  // when the stretch has one at all: scenery stays about one pick in six.)
  if (!scenery && ok.some((c) => c.subject >= SUBJECT)) { const withOne = ok.filter((c) => c.subject >= SUBJECT); ok.length = 0; ok.push(...withOne); }
  if (!o.random) return ok[0];
  // (The good ones: the better half of what is left, at least three; one of them by the seeded draw.)
  const good = ok.slice(0, Math.max(3, Math.ceil(ok.length / 2))); return good[Math.floor(rand() * good.length)];
}
/** The hash of the sample nearest to a time. */
export function hashAt(scan: ScanResult, t: number): [number, number] { return scan.samples[nearest(scan, t)]?.hash ?? [0, 0]; }
export function nearest(scan: ScanResult, t: number): number {
  const s = scan.samples; let lo = 0, hi = s.length - 1; if (hi < 0) return -1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].t < t) lo = m + 1; else hi = m; }
  return lo > 0 && Math.abs(s[lo - 1].t - t) <= Math.abs(s[lo].t - t) ? lo - 1 : lo;
}
export const sceneAt = (scan: ScanResult, t: number): number => { const sc = scan.scenes.find((x) => t >= x.start && t < x.end); return sc ? sc.index : -1; };

/** N stills spread over the kept runtime. Fewer come back when the video has fewer good scenes. */
export function pickStills(scan: ScanResult, n: number, o: PickOptions): Pick[] {
  n = Math.max(1, Math.floor(n)); const rand = rng(o.seed); const cands = candidates(scan, o); const bucket = bucketer(scan, o, n); const gap = freshGap(scan, n);
  const by: Cand[][] = Array.from({ length: n }, () => []); for (const c of cands) by[bucket(c.mid)].push(c);
  const out: Pick[] = [];
  for (let k = 0; k < n; k++) { const c = choose(by[k], out, o, scan, rand, isSceneryBucket(k, n), gap); if (c) out.push({ t: c.t, scene: c.scene.index, bucket: k, reason: o.random ? 'random' : 'sharpest' }); }
  // (Stretches with nothing usable: filled from the nearest stretches' leftovers.)
  for (let k = 0; k < n && out.length < n; k++) {
    if (out.some((p) => p.bucket === k)) continue;
    const near = [...cands].sort((a, b) => Math.abs(bucket(a.mid) - k) - Math.abs(bucket(b.mid) - k) || b.score - a.score);
    const c = choose(near.slice(0, Math.max(6, near.length)), out, { ...o, random: false }, scan, rand, false, gap); if (c) out.push({ t: c.t, scene: c.scene.index, bucket: k, reason: 'fallback' });
  }
  return out.sort((a, b) => a.t - b.t);
}
/** Another good frame for pick `index` (its own stretch first, then any), different from every other pick. */
export function rerollOne(scan: ScanResult, picks: Pick[], index: number, o: PickOptions, seed: number): Pick[] {
  const n = picks.length; const cur = picks[index]; if (!cur) return picks; const others = picks.filter((_, i) => i !== index);
  const bucket = bucketer(scan, o, n); const cands = candidates(scan, o).filter((c) => c.scene.index !== cur.scene);
  const rand = rng(seed); const k = cur.bucket >= 0 ? cur.bucket : bucket(cur.t);
  const sc = isSceneryBucket(k, n);
  const c = choose(cands.filter((x) => bucket(x.mid) === k), others, { ...o, random: true }, scan, rand, sc) ?? choose(cands, others, { ...o, random: true }, scan, rand, sc);
  if (!c) return picks;
  const next = picks.slice(); next[index] = { t: c.t, scene: c.scene.index, bucket: k, reason: 'reroll' }; return next;
}
/* ---------- «Pick again»: fresh moments (Tools 0.24.4) ----------
 * The re-roll above looked only inside a pick's own stretch and remembered nothing, so with two or three usable
 * scenes a stretch it went from A to B and back to A: «Pick again» kept bringing the same pictures. A fresh moment
 * is now one never offered or saved for the episode: at least `freshGap` seconds from every moment seen, from a scene
 * not seen yet when there is one (else another frame of a seen scene, far enough and not alike), in the slot's own
 * stretch first, then the nearest stretches; chosen among the best remaining by the seeded draw. A slot with nothing
 * fresh left anywhere gets the best frame again, and says so (`stale`). */

/** How far (s) a fresh moment keeps from every moment already offered, saved or kept: a twelfth of a stretch, 1.5–8 s. */
export const freshGap = (scan: ScanResult, n: number): number => Math.max(1.5, Math.min(8, scan.duration / (Math.max(1, n) * 12)));
/** Every usable frame of every scene (the scene's best first), each with its own score: the pool fresh picks come from. */
function frames(scan: ScanResult, o: PickOptions): Cand[] {
  const best = candidates(scan, o); const out: Cand[] = [...best]; const s = scan.samples;
  const sharp = s.map((x) => x.sharp).sort((a, b) => a - b); const p50 = sharp[sharp.length >> 1] || 1;
  const mot = s.map((x) => x.motion).sort((a, b) => a - b); const p90 = mot[Math.floor(mot.length * 0.9)] || 255;
  for (const c of best) {
    const sc = c.scene;
    for (let i = sc.samples[0]; i <= sc.samples[1]; i++) {
      const b = s[i]; if (!b || i === c.i || b.luma < DARK + 6 || inTransition(scan.cuts, b.t, 0.25) || b.sharp < 0.35 * p50 || (b.motion > p90 && b.motion > 18)) continue;
      const score = Math.min(2, b.sharp / p50) + Math.min(1, sc.length / 4) * 0.6 - (b.motion / 40) - (b.luma > 235 ? 0.5 : 0) - 0.05;
      out.push({ scene: sc, i, t: b.t, score, mid: b.t, subject: Math.min(1, (b.skin ?? 0) / 0.12) });
    }
  }
  return out;
}
const far = (t: number, xs: number[], gap: number) => xs.every((x) => Math.abs(x - t) >= gap);
/** Fresh moments for the slots `redo` of `picks` (the rest kept as they are): never within `freshGap` of a moment in
 *  `seen` (offered before, saved) nor of another pick, spread by stretch, good frames only. `stale`: the slots that
 *  had nothing fresh left (given the best frame again). The count stays the same. */
export function freshStills(scan: ScanResult, picks: Pick[], redo: number[], o: PickOptions, seen: number[], seed: number): { picks: Pick[]; stale: number[] } {
  const n = picks.length; const gap = freshGap(scan, n); const bucket = bucketer(scan, o, n); const rand = rng(seed);
  const pool = frames(scan, o); const seenScenes = new Set(seen.map((t) => sceneAt(scan, t))); const dd = o.dupDistance ?? 10;
  const seenHash = seen.map((t) => hashAt(scan, t));
  const next = picks.slice(); const todo = new Set(redo.filter((i) => i >= 0 && i < n)); const stale: number[] = [];
  const opt = { ...o, random: true };
  for (const i of [...todo].sort((a, b) => a - b)) {
    const cur = picks[i]; const k = cur.bucket >= 0 && cur.bucket < n ? cur.bucket : bucket(cur.t); const scenery = isSceneryBucket(k, n);
    const others = next.filter((_, j) => j !== i && !(todo.has(j) && j > i)); const times = [...seen, ...others.map((p) => p.t), cur.t];
    const fresh = pool.filter((c) => far(c.t, times, gap) && c.scene.index !== cur.scene);
    const tier1 = fresh.filter((c) => !seenScenes.has(c.scene.index));
    const tier2 = fresh.filter((c) => seenScenes.has(c.scene.index) && (!o.dropDupes || seenHash.every((h) => hashDist(scan.samples[c.i].hash, h) >= dd)));
    let got: Cand | null = null;
    for (const tier of [tier1, tier2]) {
      if (!tier.length) continue;
      // (Its own stretch first, then the nearest ones, one ring at a time.)
      for (let d = 0; d < n && !got; d++) { const ring = tier.filter((c) => Math.abs(bucket(c.mid) - k) === d); if (ring.length) got = choose(ring, others, opt, scan, rand, scenery, gap); }
      if (got) break;
    }
    if (got) { next[i] = { t: Math.round(got.t * 1000) / 1000, scene: got.scene.index, bucket: k, reason: 'reroll' }; continue; }
    // (Nothing fresh anywhere: the best of the stretch again — said so by the caller.)
    stale.push(i); const again = choose(pool.filter((c) => bucket(c.mid) === k && c.scene.index !== cur.scene), others, { ...o, random: false }, scan, rand, scenery) ?? choose(candidates(scan, o), others, { ...o, random: false }, scan, rand, scenery);
    if (again) next[i] = { t: Math.round(again.t * 1000) / 1000, scene: again.scene.index, bucket: k, reason: 'fallback' };
  }
  return { picks: next, stale };
}
/** The slots of a run's picks that fall on a moment already seen (within `freshGap`): the ones a run again redoes. */
export const seenSlots = (scan: ScanResult, picks: Pick[], seen: number[]): number[] => { const gap = freshGap(scan, picks.length); return picks.map((p, i) => (far(p.t, seen, gap) ? -1 : i)).filter((i) => i >= 0); };

/** Another frame of the SAME scene as `p` (the section's «another from this scene»): a sharp, bright, calm sample at least
 *  half a second from the one shown, by the seeded draw among the better half; null when the scene has no other. */
export function swapInScene(scan: ScanResult, p: Pick, seed: number): Pick | null {
  const sc = scan.scenes.find((x) => x.index === p.scene) ?? scan.scenes.find((x) => p.t >= x.start && p.t < x.end); if (!sc) return null;
  const s = scan.samples; const pool: { t: number; q: number }[] = [];
  for (let i = sc.samples[0]; i <= sc.samples[1]; i++) {
    const x = s[i]; if (!x || Math.abs(x.t - p.t) < 0.5 || x.luma < DARK + 6 || inTransition(scan.cuts, x.t, 0.25)) continue;
    pool.push({ t: x.t, q: x.sharp - x.motion * 20 });
  }
  if (!pool.length) return null; pool.sort((a, b) => b.q - a.q);
  const good = pool.slice(0, Math.max(2, Math.ceil(pool.length / 2))); const g = good[Math.floor(rng(seed)() * good.length)];
  return { t: Math.round(g.t * 1000) / 1000, scene: sc.index, bucket: p.bucket, reason: 'reroll' };
}
/** A pick for a scene chosen by hand (the scene map's «pick this scene»): its sharpest usable frame, else its middle. */
export function pickScene(scan: ScanResult, index: number): Pick | null {
  const sc = scan.scenes.find((x) => x.index === index); if (!sc) return null;
  const t = sc.best >= 0 ? scan.samples[sc.best].t : (sc.start + sc.end) / 2;
  return { t: Math.round(t * 1000) / 1000, scene: sc.index, bucket: -1, reason: 'manual' };
}
/** A pick at an exact moment (the scene map clicked there). */
export const pickAt = (scan: ScanResult, t: number): Pick => { const x = Math.min(Math.max(0, t), Math.max(0, scan.duration - 0.05)); return { t: Math.round(x * 1000) / 1000, scene: sceneAt(scan, x), bucket: -1, reason: 'manual' }; };
/** A pick moved: by frames (`unit` 'frame', at the video's rate) or seconds; kept inside the video. */
export function nudge(scan: ScanResult, p: Pick, by: number, unit: 'frame' | 'second'): Pick {
  const step = unit === 'frame' ? 1 / (scan.fps || 24) : 1; const t = Math.min(Math.max(0, p.t + by * step), Math.max(0, scan.duration - step));
  return { ...p, t: Math.round(t * 1000) / 1000, scene: sceneAt(scan, t), reason: 'nudged' };
}

/** A span's distance from another (0 when they overlap). */
const spanGap = (a: { start: number; end: number }, b: { start: number; end: number }) => Math.max(0, Math.max(a.start, b.start) - Math.min(a.end, b.end));
type GifWin = { start: number; end: number; scene: number; loop: number; score: number; mid: number; cue?: string; h: [number, number] };
/** Every candidate GIF window (inside one scene, with motion, or bound by a line), scored. */
function gifWindows(scan: ScanResult, o: GifOptions): GifWin[] {
  const s = scan.samples; const R = rangesOf(scan, o);
  const minL = Math.max(0.5, o.minLen), maxL = Math.max(minL, o.maxLen);
  const mot = s.map((x) => x.motion).sort((a, b) => a - b); const p40 = Math.max(1.5, mot[Math.floor(mot.length * 0.4)] || 0);
  const wins: GifWin[] = []; const edge = 0.3;
  for (const sc of scan.scenes) {
    const a0 = sc.start + edge, b0 = sc.end - edge; if (b0 - a0 < minL) continue;
    if (R.length && (inRanges(R, a0) || inRanges(R, b0) || inRanges(R, (a0 + b0) / 2))) continue;
    if (o.rejectBad && sc.luma < DARK + 6) continue;
    const spans: { a: number; b: number; cue?: string }[] = [];
    if (o.byLine && o.cues?.length) {
      for (const c of o.cues) {
        if (c.karaoke || c.start < a0 || c.end > b0) continue; let a = c.start - 0.15, b = c.end + 0.15;
        if (b - a < minL) { const pad = (minL - (b - a)) / 2; a -= pad; b += pad; }
        if (b - a > maxL) continue; a = Math.max(a0, a); b = Math.min(b0, b); if (b - a >= minL - 1e-6) spans.push({ a, b, cue: c.text });
      }
    } else {
      const L = Math.min(maxL, b0 - a0); for (let a = a0; a + L <= b0 + 1e-6; a += 0.5) spans.push({ a, b: a + L });
    }
    for (const sp of spans) {
      const i0 = nearest(scan, sp.a), i1 = nearest(scan, sp.b); if (i1 <= i0) continue;
      let mv = 0; for (let i = i0 + 1; i <= i1; i++) mv += s[i].motion; mv /= Math.max(1, i1 - i0);
      if (!o.byLine && mv < p40) continue;
      const loop = hashDist(s[i0].hash, s[i1].hash);
      const score = Math.min(2, mv / p40) * 0.6 + (1 - loop / 32) * 0.8 + (sp.b - sp.a) / maxL * 0.2;
      wins.push({ start: Math.round(sp.a * 1000) / 1000, end: Math.round(sp.b * 1000) / 1000, scene: sc.index, loop, score, mid: (sp.a + sp.b) / 2, cue: sp.cue, h: s[(i0 + i1) >> 1].hash });
    }
  }
  return wins;
}
const gifOf = (w: GifWin, k: number): GifMoment => ({ start: w.start, end: w.end, scene: w.scene, bucket: k, reason: w.cue !== undefined ? 'line' : w.loop <= 8 ? 'loop' : 'motion', loop: w.loop, cue: w.cue });
/** M short moments inside one scene each, with motion, spread out; looping ones preferred; or one per subtitle line. */
export function pickGifMoments(scan: ScanResult, m: number, o: GifOptions): GifMoment[] {
  m = Math.max(1, Math.floor(m)); const rand = rng(o.seed ^ 0x51f15e); const dd = o.dupDistance ?? 10;
  const wins = gifWindows(scan, o);
  const bucket = bucketer(scan, o, m); const out: (GifMoment & { h: [number, number] })[] = [];
  const gap = freshGap(scan, m);
  const pickFrom = (pool: GifWin[]) => {
    const ok = pool.filter((w) => !out.some((g) => g.scene === w.scene || spanGap(g, w) < gap || (o.dropDupes && hashDist(g.h, w.h) < dd))).sort((a, b) => b.score - a.score);
    if (!ok.length) return null; if (!o.random) return ok[0]; const good = ok.slice(0, Math.max(3, Math.ceil(ok.length / 2))); return good[Math.floor(rand() * good.length)];
  };
  for (let k = 0; k < m; k++) { const w = pickFrom(wins.filter((x) => bucket(x.mid) === k)); if (w) out.push({ ...gifOf(w, k), h: w.h }); }
  for (let k = 0; k < m && out.length < m; k++) { if (out.some((g) => g.bucket === k)) continue; const w = pickFrom(wins); if (w) out.push({ ...gifOf(w, k), h: w.h }); }
  return out.sort((a, b) => a.start - b.start).map(({ h: _h, ...g }) => g);
}
/** Fresh GIF moments for the slots `redo` (the same rule as the stills: never overlapping nor within `freshGap` of a
 *  moment seen or kept, an unseen scene first, its stretch first, among the best windows left; `stale`: none left). */
export function freshGifs(scan: ScanResult, gifs: GifMoment[], redo: number[], o: GifOptions, seen: { start: number; end: number }[], seed: number): { gifs: GifMoment[]; stale: number[] } {
  const m = gifs.length; const gap = freshGap(scan, m); const bucket = bucketer(scan, o, m); const rand = rng(seed ^ 0x51f15e); const dd = o.dupDistance ?? 10;
  const wins = gifWindows(scan, o); const seenScenes = new Set(seen.map((g) => sceneAt(scan, (g.start + g.end) / 2)));
  const seenHash = seen.map((g) => hashAt(scan, (g.start + g.end) / 2));
  const next = gifs.slice(); const todo = new Set(redo.filter((i) => i >= 0 && i < m)); const stale: number[] = [];
  const best = (pool: GifWin[], random: boolean) => { const ok = pool.slice().sort((a, b) => b.score - a.score); if (!ok.length) return null; if (!random) return ok[0]; const good = ok.slice(0, Math.max(3, Math.ceil(ok.length / 2))); return good[Math.floor(rand() * good.length)]; };
  for (const i of [...todo].sort((a, b) => a - b)) {
    const cur = gifs[i]; const k = cur.bucket >= 0 && cur.bucket < m ? cur.bucket : bucket((cur.start + cur.end) / 2);
    const others = next.filter((_, j) => j !== i && !(todo.has(j) && j > i)); const spans = [...seen, ...others, cur];
    const usable = wins.filter((w) => w.scene !== cur.scene && !others.some((g) => g.scene === w.scene || (o.dropDupes && hashDist(hashAt(scan, (g.start + g.end) / 2), w.h) < dd)));
    const fresh = usable.filter((w) => spans.every((x) => spanGap(w, x) >= gap));
    const tier1 = fresh.filter((w) => !seenScenes.has(w.scene)); const tier2 = fresh.filter((w) => seenScenes.has(w.scene) && (!o.dropDupes || seenHash.every((h) => hashDist(w.h, h) >= dd)));
    let got: GifWin | null = null;
    for (const tier of [tier1, tier2]) { for (let d = 0; d < m && !got && tier.length; d++) { const ring = tier.filter((w) => Math.abs(bucket(w.mid) - k) === d); if (ring.length) got = best(ring, true); } if (got) break; }
    if (got) { next[i] = gifOf(got, k); continue; }
    stale.push(i); const again = best(usable.filter((w) => bucket(w.mid) === k), false) ?? best(usable, false); if (again) next[i] = gifOf(again, k);
  }
  return { gifs: next, stale };
}
/** The GIF slots that fall on a moment already seen (overlapping or within `freshGap`): the ones a run again redoes. */
export const seenGifSlots = (scan: ScanResult, gifs: GifMoment[], seen: { start: number; end: number }[]): number[] => { const gap = freshGap(scan, gifs.length); return gifs.map((g, i) => (seen.some((x) => spanGap(g, x) < gap) ? i : -1)).filter((i) => i >= 0); };

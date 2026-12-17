// (S12) Lining a subtitle up with another one by structure alone: no sound read, so it works on a stream too. The two
// line lists are matched in order (a monotonic alignment — dynamic programming in a band, one line to one, one to two
// or two to one, a line of either left out at a cost) by where each sits in its own timeline, its length, its gaps,
// its numbers and Latin words and its punctuation: an offset between the two does not change any of these, so the
// match holds whatever the timing. Each match is an anchor (this line's own time → the other's); a robust fit of the
// anchors (the median offset, or a rate when it clearly fits better, snapped to the frame-rate grid) is the delay and
// rate, checked on every fourth anchor held out of the fit. The gate (Harbor's pivot gate without the audio rules):
// too few anchors, too little of the timeline or a held-out miss past 1.5 s refuses; a wide, held-out-sure match
// applies; anything between is offered. Pure (tests/structsync.cjs).
export interface StructCue { start: number; end: number; text: string }
export interface Anchor { src: number; dst: number; w: number }
export interface Alignment { anchors: Anchor[]; coverage: number; regions: [number, number, number]; confidence: number }
export interface StructResult { decision: 'refuse' | 'offer' | 'apply'; rule: string; delay: number; rate: number; anchors: number; coverage: number; heldOut: number | null }

const BAND = 0.24; const SKIP = 0.92; const MERGE = 0.14; const MIN_CONF = 0.24;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
interface Group { start: number; end: number; center: number; duration: number; text: string; lines: number; gapBefore: number; gapAfter: number; progress: number; chars: number; nums: Set<string>; latin: Set<string>; punct: number }
const plain = (s: string) => s.replace(/\{[^}]*\}|<[^>]+>/g, '').replace(/\\[Nn]/g, '\n');
function valid(cues: readonly StructCue[]): StructCue[] {
  return cues.filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start && plain(c.text).trim().length > 0).map((c) => ({ start: c.start, end: c.end, text: plain(c.text) })).sort((a, b) => a.start - b.start || a.end - b.end);
}
const tokens = (text: string, re: RegExp) => new Set([...text.toLowerCase().matchAll(re)].map((m) => m[0]).filter(Boolean));
function punct(text: string): number { let s = 0; if (/[?؟]/.test(text)) s |= 1; if (/!/.test(text)) s |= 2; if (/(?:\.{3}|…)/.test(text)) s |= 4; if (/[()[\]{}]/.test(text)) s |= 8; return s; }
function group(cues: StructCue[], from: number, to: number): Group {
  const start = cues[from].start; const end = cues[to - 1].end; const text = cues.slice(from, to).map((c) => c.text).join(' ');
  const t0 = cues[0].start; const span = Math.max(1, cues[cues.length - 1].end - t0);
  return { start, end, center: (start + end) / 2, duration: Math.max(0.05, end - start), text, lines: cues.slice(from, to).reduce((n, c) => n + c.text.split(/\r?\n/).length, 0),
    gapBefore: from > 0 ? Math.max(0, start - cues[from - 1].end) : 0, gapAfter: to < cues.length ? Math.max(0, cues[to].start - end) : 0,
    progress: clamp01(((start + end) / 2 - t0) / span), chars: [...text.replace(/\s/g, '')].length,
    nums: tokens(text, /\p{N}+(?:[.:/]\p{N}+)*/gu), latin: tokens(text, /[a-z][a-z0-9'-]{2,}/giu), punct: punct(text) };
}
function setDist(a: Set<string>, b: Set<string>): number { if (!a.size && !b.size) return 0; let n = 0; for (const v of a) if (b.has(v)) n++; return 1 - n / Math.max(1, a.size + b.size - n); }
const ratioDist = (a: number, b: number) => Math.min(1.5, Math.abs(Math.log((a + 0.1) / (b + 0.1))));
function cost(a: Group, b: Group): number {
  const nd = setDist(a.nums, b.nums); const ld = setDist(a.latin, b.latin);
  const shared = (nd > 0 || /\p{N}/u.test(a.text + b.text) ? 0.32 : 0) + (ld > 0 || /[a-z]{3}/i.test(a.text + b.text) ? 0.24 : 0);
  return Math.min(1.2, Math.abs(a.progress - b.progress) * 3.2) + ratioDist(a.duration, b.duration) * 0.34 + ratioDist(a.chars, b.chars) * 0.12 + Math.min(2, Math.abs(a.lines - b.lines)) * 0.07
    + (ratioDist(a.gapBefore, b.gapBefore) + ratioDist(a.gapAfter, b.gapAfter)) * 0.08 + (a.punct === b.punct ? 0 : 0.08) + (shared > 0 ? nd * 0.32 + ld * 0.24 : 0);
}
function regionsOf(matched: Set<number>, n: number): [number, number, number] {
  const r: number[] = []; for (let k = 0; k < 3; k++) { const a = Math.floor((k * n) / 3), b = Math.floor(((k + 1) * n) / 3); let m = 0; for (let i = a; i < b; i++) if (matched.has(i)) m++; r.push(m / Math.max(1, b - a)); }
  return r as [number, number, number];
}
const EMPTY: Alignment = { anchors: [], coverage: 0, regions: [0, 0, 0], confidence: 0 };
/** The lines of `target` matched in order against those of `pivot`: anchors (target time → pivot time). */
export function alignCues(rawTarget: readonly StructCue[], rawPivot: readonly StructCue[]): Alignment {
  const T = valid(rawTarget); const Pv = valid(rawPivot); const n = T.length, m = Pv.length; if (!n || !m) return EMPTY;
  const tg1 = T.map((_, i) => group(T, i, i + 1)), tg2 = T.slice(0, -1).map((_, i) => group(T, i, i + 2));
  const pg1 = Pv.map((_, i) => group(Pv, i, i + 1)), pg2 = Pv.slice(0, -1).map((_, i) => group(Pv, i, i + 2));
  const W = m + 1; const back = new Uint8Array((n + 1) * W); const margin = 2 / Math.max(3, Math.min(n, m));
  const allowed = (i: number, j: number) => (i === 0 && j === 0) || (i === n && j === m) || Math.abs(i / n - j / m) <= BAND + margin;
  let pp = new Float64Array(W).fill(Infinity); let prev = new Float64Array(W).fill(Infinity); prev[0] = 0;
  for (let j = 1; j <= m; j++) { if (!allowed(0, j) || !Number.isFinite(prev[j - 1])) continue; prev[j] = prev[j - 1] + SKIP; back[j] = 5; }
  for (let i = 1; i <= n; i++) {
    const cur = new Float64Array(W).fill(Infinity);
    for (let j = 0; j <= m; j++) {
      if (!allowed(i, j)) continue; let best = Infinity; let code = 0;
      const take = (c: number, k: number) => { if (c < best - 1e-9) { best = c; code = k; } };
      if (j >= 1 && Number.isFinite(prev[j - 1])) take(prev[j - 1] + cost(tg1[i - 1], pg1[j - 1]), 1);
      if (j >= 2 && Number.isFinite(prev[j - 2])) take(prev[j - 2] + cost(tg1[i - 1], pg2[j - 2]) + MERGE, 2);
      if (i >= 2 && j >= 1 && Number.isFinite(pp[j - 1])) take(pp[j - 1] + cost(tg2[i - 2], pg1[j - 1]) + MERGE, 3);
      if (Number.isFinite(prev[j])) take(prev[j] + SKIP, 4);
      if (j >= 1 && Number.isFinite(cur[j - 1])) take(cur[j - 1] + SKIP, 5);
      if (code) { cur[j] = best; back[i * W + j] = code; }
    }
    pp = prev; prev = cur;
  }
  if (!Number.isFinite(prev[m])) return EMPTY;
  const anchors: Anchor[] = []; const matched = new Set<number>(); let costSum = 0; let i = n, j = m;
  while (i > 0 || j > 0) {
    const code = back[i * W + j];
    if (code >= 1 && code <= 3) {
      const tc = code === 3 ? 2 : 1, pc = code === 2 ? 2 : 1; const tgp = tc === 1 ? tg1[i - 1] : tg2[i - 2]; const pgp = pc === 1 ? pg1[j - 1] : pg2[j - 2];
      const c = cost(tgp, pgp) + (code === 1 ? 0 : MERGE); const conf = clamp01(1 - c / (SKIP * 2));
      if (conf >= MIN_CONF) { for (let k = i - tc; k < i; k++) matched.add(k); anchors.push({ src: tgp.center, dst: pgp.center, w: Math.max(0.1, conf) }); costSum += c; }
      i -= tc; j -= pc;
    } else if (code === 4) i--; else if (code === 5) j--; else return EMPTY;
  }
  anchors.reverse();
  const coverage = matched.size / n; const regions = regionsOf(matched, n); const avg = anchors.length ? costSum / anchors.length : Infinity;
  const quality = Number.isFinite(avg) ? clamp01(1 - avg / (SKIP * 2)) : 0;
  return { anchors, coverage, regions, confidence: clamp01(coverage * 0.35 + (regions[0] + regions[1] + regions[2]) / 3 * 0.2 + quality * 0.25 + 0.2 * Math.min(1, anchors.length / Math.max(1, m))) };
}

/* ---------- the fit: an offset, or an offset and a rate (snapped to the frame-rate grid) ---------- */
export const KNOWN_RATIOS = [1, 25 / 24, 24 / 25, 25 / 23.976, 23.976 / 25, 24 / 23.976, 23.976 / 24, 30 / 29.97, 29.97 / 30];
const median = (v: number[]) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const mad = (v: number[]) => { const c = median(v); return median(v.map((x) => Math.abs(x - c))); };
function snap(r: number): number { const b = Math.min(1.25, Math.max(0.8, r)); let best = b, d = 0.0015; for (const k of KNOWN_RATIOS) { const e = Math.abs(b - k); if (e <= d) { best = k; d = e; } } return best; }
type Line = { delay: number; rate: number };
const offsetFit = (a: Anchor[]): Line => ({ delay: median(a.map((x) => x.dst - x.src)), rate: 1 });
function affineFit(a: Anchor[]): Line {
  if (a.length < 3) return offsetFit(a); const sl: number[] = [];
  // (Every pair's slope, at most ~120 anchors sampled so a long subtitle stays quick.)
  const s = a.length > 120 ? a.filter((_, i) => i % Math.ceil(a.length / 120) === 0) : a;
  for (let l = 0; l < s.length; l++) for (let r = l + 1; r < s.length; r++) { const span = s[r].src - s[l].src; if (Math.abs(span) >= 0.25) sl.push((s[r].dst - s[l].dst) / span); }
  const rate = snap(sl.length ? median(sl) : 1); return { delay: median(a.map((x) => x.dst - rate * x.src)), rate };
}
const resid = (a: Anchor[], f: Line) => a.map((x) => x.dst - (f.delay + f.rate * x.src));
function robust(a: Anchor[], kind: 'offset' | 'affine'): Line {
  const fit = kind === 'offset' ? offsetFit : affineFit; const first = fit(a); const r = resid(a, first); const c = median(r); const band = Math.max(0.35, mad(r) * 3.5);
  const inl = a.filter((_, i) => Math.abs(r[i] - c) <= band); return fit(inl.length >= Math.min(3, a.length) ? inl : a);
}
/** The delay and rate the anchors say (shown = rate × own + delay); a rate only when the anchors span a minute and it
 *  fits them clearly better (0.12 s on the median), and never for a styled file (`offsetOnly`). */
export function fitAnchors(a: Anchor[], offsetOnly = false): Line & { residual: number } {
  const med = (f: Line) => median(resid(a, f).map(Math.abs));
  const off = robust(a, 'offset'); let best: Line = off;
  if (!offsetOnly && a.length >= 3 && a[a.length - 1].src - a[0].src >= 60) { const aff = robust(a, 'affine'); if (med(off) > 0.35 && med(off) - med(aff) >= 0.12) best = aff; }
  return { ...best, residual: med(best) };
}
/** `target` lined up with `pivot` (the pivot's lines taken as shown): the gate's decision and the timing; a delay past
 *  `maxDelay` (seconds, ten minutes unless the player's own limit is given) refused as too far. */
export function structuralSync(target: readonly StructCue[], pivot: readonly StructCue[], o: { offsetOnly?: boolean; maxDelay?: number } = {}): StructResult {
  const al = alignCues(target, pivot); const n = al.anchors.length;
  const out = (decision: StructResult['decision'], rule: string, f: Line = { delay: 0, rate: 1 }, heldOut: number | null = null): StructResult => ({ decision, rule, delay: Math.round(f.delay * 1000) / 1000, rate: Math.round(f.rate * 1e6) / 1e6, anchors: n, coverage: Math.round(al.coverage * 100) / 100, heldOut });
  const regionMin = Math.min(...al.regions);
  if (n < 5 || al.coverage < 0.35 || regionMin < 0.25) return out('refuse', 'coverage');
  // (Every fourth anchor kept out of the fit and checked against it.)
  const held = n >= 8 ? al.anchors.filter((_, i) => i % 4 === 1) : []; const train = n >= 8 ? al.anchors.filter((_, i) => i % 4 !== 1) : al.anchors;
  const f = fitAnchors(train, o.offsetOnly); const ho = held.length ? median(held.map((x) => Math.abs(x.dst - (f.delay + f.rate * x.src)))) : null;
  if (ho !== null && ho > 1.5) return out('refuse', 'held-out', f, ho);
  if (Math.abs(f.delay) > (o.maxDelay ?? 600)) return out('refuse', 'too-far', f, ho);
  const sure = n >= 10 && al.coverage >= 0.6 && regionMin >= 0.35 && held.length >= 3 && ho !== null && ho <= 0.75;
  return out(sure ? 'apply' : 'offer', sure ? 'all-evidence' : 'ceiling', f, ho);
}

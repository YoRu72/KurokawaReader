// Capture — the scene map's model (pure): a strip of the whole episode coloured scene by scene (each scene its own
// dominant colour), the opening and ending (and credits, previews) shaded, the cuts as ticks, the picks as dots; under
// it a «busy / calm» track (the scan's motion, per stretch of time) and a «speech» track (how much of each stretch
// has a spoken line — signs and sung lines left out), so it shows where things happen. The drawing is the section's.
import type { ScanResult, CueLite, RangeKind } from './types';

export interface MapScene { index: number; start: number; end: number; color: string; best: number | null }
export interface MapModel {
  duration: number;
  scenes: MapScene[];
  /** Hard cuts at their time; a fade or dissolve at its middle. */
  cuts: number[];
  ranges: { kind: RangeKind; start: number; end: number }[];
  /** Per bin, 0 (calm) … 1 (the episode's busiest). */
  motion: number[];
  /** Per bin, the share (0–1) of it covered by a spoken line. */
  speech: number[];
  picks: number[];
}
const hex = (c: [number, number, number]) => `#${c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('')}`;

export function sceneMapModel(scan: ScanResult, cues: CueLite[], picks: number[], bins = 240): MapModel {
  const D = Math.max(0.001, scan.duration); const n = Math.max(8, Math.floor(bins));
  const motion = new Array<number>(n).fill(0); const cnt = new Array<number>(n).fill(0);
  for (const s of scan.samples) { const k = Math.min(n - 1, Math.max(0, Math.floor((s.t / D) * n))); motion[k] += s.motion; cnt[k]++; }
  for (let k = 0; k < n; k++) motion[k] = cnt[k] ? motion[k] / cnt[k] : 0;
  // (Relative to the busy end of this episode — its 95th percentile —, so a calm show still shows its peaks.)
  const sorted = motion.filter((x) => x > 0).sort((a, b) => a - b); const top = sorted[Math.floor(sorted.length * 0.95)] || sorted[sorted.length - 1] || 1;
  for (let k = 0; k < n; k++) motion[k] = Math.min(1, motion[k] / top);
  const speech = new Array<number>(n).fill(0); const w = D / n;
  for (const c of cues) {
    if (c.karaoke || c.sign || !(c.end > c.start)) continue;
    const a = Math.max(0, c.start), b = Math.min(D, c.end);
    for (let k = Math.max(0, Math.floor(a / w)); k <= Math.min(n - 1, Math.floor(b / w)); k++) { const lo = k * w, hi = lo + w; speech[k] += Math.max(0, Math.min(hi, b) - Math.max(lo, a)) / w; }
  }
  for (let k = 0; k < n; k++) speech[k] = Math.min(1, speech[k]);
  return {
    duration: D,
    scenes: scan.scenes.map((s) => ({ index: s.index, start: s.start, end: s.end, color: hex(s.color), best: s.best >= 0 ? scan.samples[s.best]?.t ?? null : null })),
    cuts: scan.cuts.map((c) => (c.kind === 'cut' ? c.at : (c.from + c.to) / 2)),
    ranges: scan.ranges.map((r) => ({ kind: r.kind, start: r.start, end: r.end })),
    motion, speech, picks: picks.slice().sort((a, b) => a - b),
  };
}
/** The time under a point of the strip: `x` from the strip's start (its reading side), `width` its drawn width. */
export const timeAtX = (m: MapModel, x: number, width: number): number => Math.max(0, Math.min(m.duration, (x / Math.max(1, width)) * m.duration));
/** The scene at a time (the one whose span holds it; past the last, the last). */
export function sceneAtTime(m: MapModel, t: number): MapScene | null {
  if (!m.scenes.length) return null; let lo = 0, hi = m.scenes.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (m.scenes[mid].start <= t) lo = mid; else hi = mid - 1; }
  return m.scenes[lo];
}
/** Which marked range a time falls in, if any. */
export const rangeAt = (m: MapModel, t: number): RangeKind | null => m.ranges.find((r) => t >= r.start && t <= r.end)?.kind ?? null;

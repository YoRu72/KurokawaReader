// Capture — a run's pure rules, apart from the engine so the node tests reach them: the whole run's share done (one
// bar that only goes forward), and the moments a run again of an episode leaves out (it has them already).
import type { Recipe } from './recipe';
import type { Pick, GifMoment } from './types';

export type RunPhase = 'scan' | 'pick' | 'stills' | 'grid' | 'gifs' | 'clip' | 'finish';
export interface Saved { gifs: { start: number; end: number }[]; stills: number[] }
/** The whole run's share done from a phase's own (Tools 0.24.3: one bar from 0 to 100 — the phases each going from 0
 *  to 100 again looked like a run that ended and started over, or stood still). Weights: the scan a quarter, then the
 *  stills, the grid and the GIFs by what the recipe asks, the finish last. */
export function overallOf(r: Recipe, ph: RunPhase, p: number, kind: 'capture' | 'clip' = 'capture'): number {
  if (kind === 'clip' || r.mode === 'all') return ph === 'finish' ? 0.97 + 0.03 * p : Math.min(0.97, p * 0.97);
  const w: [RunPhase, number][] = [['scan', 0.25], ['pick', 0.02], ['stills', r.stills || r.grid ? 0.33 : 0], ['grid', r.grid ? 0.05 : 0], ['gifs', r.gifs ? 0.32 : 0], ['finish', 0.03]];
  const tot = w.reduce((a, x) => a + x[1], 0) || 1; let before = 0;
  for (const [k, x] of w) { if (k === ph) return Math.max(0, Math.min(1, (before + x * Math.max(0, Math.min(1, p))) / tot)); before += x; }
  return 0;
}
/** The picks and GIF moments an episode does not have yet (a still within a frame of one saved, a GIF within 0.3 s at
 *  both ends of one saved: the same picture, left out). */
export function skipSaved(picks: Pick[], gifs: GifMoment[], skip: Saved | undefined, fps = 24): { picks: Pick[]; gifs: GifMoment[] } {
  if (!skip) return { picks, gifs }; const f = 0.5 / (fps || 24);
  return { picks: picks.filter((p) => !skip.stills.some((t) => Math.abs(t - p.t) <= f)), gifs: gifs.filter((g) => !skip.gifs.some((x) => Math.abs(x.start - g.start) <= 0.3 && Math.abs(x.end - g.end) <= 0.3)) };
}

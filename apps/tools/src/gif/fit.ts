// GIF — «no larger than N MB»: the look brought down until the measured size fits. First narrower, then fewer pictures a
// second, then a simpler colouring, in turns, so that no one of them pays for all. Pure: the caller measures (make.ts
// guessSize), so the size is always the encoder's own and never a formula's.
import type { GifLook } from '../capture/gifLook';
import { sizes, type GifProject } from './project';

/** What is left free below the limit: the size is measured on the first moments, the rest may weigh a little more. */
export const ROOM = 0.93;
const WIDTHS = [1280, 1080, 960, 800, 720, 640, 560, 480, 420, 360, 320, 280, 240, 200, 160]; const RATES = [30, 25, 24, 20, 15, 12, 10, 8];
/** How much of the size is left at another width and rate, roughly: only to jump near, the measure decides. */
const left = (from: GifLook, w0: number, to: GifLook, w1: number): number => (w1 / w0) ** 1.8 * (to.fps / from.fps) ** 0.85 * (to.quality === from.quality ? 1 : to.quality === 'small' ? 0.7 : 0.85);
/** The looks to try after this one, each a step smaller, down to the smallest. */
export function steps(look: GifLook, w: number): GifLook[] {
  const out: GifLook[] = []; let l: GifLook = { ...look, width: w };
  const narrower = () => { const x = WIDTHS.find((v) => v < l.width); return x === undefined ? null : { ...l, width: x }; }; const slower = () => { const x = RATES.find((v) => v < l.fps); return x === undefined ? null : { ...l, fps: x }; };
  const plainer = () => (l.quality === 'best' ? { ...l, quality: 'balanced' as const } : l.quality === 'balanced' ? { ...l, quality: 'small' as const } : null);
  const turn = [narrower, narrower, slower, plainer, narrower, slower];
  for (let i = 0, idle = 0; idle < turn.length; i++) { const k = turn[i % turn.length]; const next = (k === narrower && l.width <= 240 && l.fps > 10 ? slower : k === slower && l.fps <= 10 && l.width > 200 ? narrower : k)(); if (!next) { idle++; continue; } idle = 0; l = next; out.push(l); }
  return out;
}
/** The first look after this one that should bring `bytes` under the limit, reckoned only (the made file was too large). */
export function smaller(look: GifLook, w: number, bytes: number, limit: number): GifLook | null { const all = steps(look, w); return all.find((l) => bytes * left({ ...look, width: w }, w, l, l.width) <= limit * ROOM) ?? all[all.length - 1] ?? null; }
export interface Fit { look: GifLook; /** Its size, measured. */ bytes: number; /** Whether it fits. */ ok: boolean }
/** The largest look that weighs no more than `limit`; `measure` gives a look's size (null: could not be told). */
export async function fitTo(p: GifProject, limit: number, bytes: number | null, measure: (l: GifLook) => Promise<number | null>, goOn: () => boolean = () => true): Promise<Fit | null> {
  const aim = limit * ROOM; const w0 = sizes(p).pw; let at: GifLook = { ...p.look, width: w0 }; let size = bytes ?? (await measure(at)); if (size === null) return null; if (size <= aim) return { look: p.look, bytes: size, ok: true };
  const all = steps(p.look, w0); let i = -1; let last: Fit = { look: at, bytes: size, ok: false }; let good: Fit | null = null; let bad = -1;
  // Jump to the first look the estimate lets through, measure it, and go on from what was measured; at most eight times.
  for (let tries = 0; tries < 8 && i < all.length - 1; tries++) {
    let k = i + 1; while (k < all.length - 1 && size * left(at, at.width, all[k], all[k].width) > aim) k++;
    const got = await measure(all[k]); if (!goOn()) return null; if (got === null) return null; at = all[k]; size = got; last = { look: at, bytes: got, ok: got <= aim };
    if (last.ok) { good = last; if (k - bad <= 1) break; // (It fits: one step larger is tried when the jump went over some.)
      const up = await measure(all[k - 1]); if (!goOn()) return null; if (up !== null && up <= aim) return { look: all[k - 1], bytes: up, ok: true }; break; }
    bad = i = k;
  }
  return good ?? last;
}

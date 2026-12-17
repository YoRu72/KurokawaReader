// The A/V sync assistant's arithmetic (another player's: press «Sound heard» when the sound comes, «Sound spotted»
// when its picture does — the delay counts between the two presses, in 20 ms steps): no page in here, tested alone.
// Heard first: the sound is early, so it is delayed more (the count goes up); spotted first: the other way.
export interface SyncRun { /** +1: heard first; −1: spotted first. */ dir: 1 | -1; /** The delay when the count began (s). */ base: number; /** When it began (ms). */ at: number }
/** How often the count is shown (ms). */
export const SYNC_TICK = 20;
/** The delay now (s): the start plus or minus the time since, to the hundredth, kept within mpv's ends. */
export function syncValue(r: SyncRun, now: number, lo = -100, hi = 100): number {
  const v = r.base + (r.dir * Math.max(0, now - r.at)) / 1000; return Math.max(lo, Math.min(hi, Math.round(v * 100) / 100));
}
/** A press: none running → one starts in that direction; the other button pressed → it ends (the delay to apply);
 *  the same button again is ignored (it is disabled while counting). */
export function syncPress(r: SyncRun | null, dir: 1 | -1, now: number, delay: number): { run: SyncRun | null; apply: number | null } {
  if (!r) return { run: { dir, base: delay, at: now }, apply: null };
  if (r.dir === dir) return { run: r, apply: null };
  return { run: null, apply: syncValue(r, now) };
}

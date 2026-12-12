// T — subtitles on/off (the owner's standing rule), one state model for both engines (the page's tracks on a computer,
// mpv's sid/secondary-sid on Android). Off: what is showing (the first and the second subtitle) and their delays kept.
// On: exactly those back with their delays; any of them not loaded yet waits and comes on when it arrives (a file read
// late, a pack, another episode's set); nothing kept: those last used on this video, else the automatic pick. A
// moment's toggle: the show's «off» memory (showMem.ts) is never written by T, and T never runs the automatic pick
// again for tracks that arrive later. Pure (tests/subtoggle-state.cjs).
import { sameSlot, type Slot } from './subSelect';

export interface Showing { slots: Slot[]; delay: number; delay2: number }
export interface ToggleState { stash: Showing | null; waiting: Slot[] }
export const initialToggle = (): ToggleState => ({ stash: null, waiting: [] });
export type ToggleResult = { state: ToggleState; apply: Slot[]; delay?: number; delay2?: number; say: 'off' | 'on' | 'waiting' | 'none' };

/** T pressed. `have`: whether a slot's track is loaded now; `remembered`: this video's last subtitles (its memory);
 *  `auto`: the automatic pick now (asked only when nothing else is known). */
export function pressT(st: ToggleState, now: Showing, have: (s: Slot) => boolean, remembered: Slot[], auto: () => Slot[]): ToggleResult {
  if (now.slots.length) return { state: { stash: { slots: now.slots.slice(0, 2), delay: now.delay, delay2: now.delay2 }, waiting: [] }, apply: [], say: 'off' };
  const want = (st.stash?.slots.length ? st.stash.slots : remembered.length ? remembered : auto()).slice(0, 2);
  if (!want.length) return { state: { stash: st.stash, waiting: [] }, apply: [], say: 'none' };
  const apply = want.filter(have); const waiting = want.filter((s) => !have(s));
  const kept = st.stash ? { delay: st.stash.delay, delay2: st.stash.delay2 } : {};
  return { state: { stash: st.stash, waiting }, apply, ...kept, say: apply.length ? 'on' : 'waiting' };
}
/** A track arrived: the slots to show now when it is one T is waiting for (null: nothing to do). Order kept: the
 *  first stays first. */
export function arrived(st: ToggleState, s: Slot, on: Slot[]): { state: ToggleState; apply: Slot[] } | null {
  if (!st.waiting.some((w) => sameSlot(w, s))) return null;
  const waiting = st.waiting.filter((w) => !sameSlot(w, s));
  const order = [...(st.stash?.slots ?? []), s]; const next = [...on, s].sort((a, b) => order.findIndex((x) => sameSlot(x, a)) - order.findIndex((x) => sameSlot(x, b))).slice(0, 2);
  return { state: { ...st, waiting }, apply: next };
}

/** What a subtitle on screen was, apart from its id — to bring the same kind back in the next episode (ids differ). */
export interface SubDesc { lang?: string; styled: boolean; forced: boolean; title?: string }
const stem = (s?: string) => (s ?? '').toLowerCase().replace(/\d+/g, '#').replace(/\.(srt|ass|ssa|vtt)$/, '').trim();
/** How well a track fits a description (−1: not at all — another language or a forced one for a full one). */
export function descScore(d: SubDesc, c: SubDesc): number {
  if ((d.lang ?? '') !== (c.lang ?? '') || d.forced !== c.forced) return -1;
  return (d.styled === c.styled ? 2 : 0) + (d.title && stem(d.title) === stem(c.title) ? 1 : 0);
}
/** The tracks (by index into `cands`) that best fit each description, each used once; −1 for none yet. */
export function matchDescs(descs: SubDesc[], cands: SubDesc[]): number[] {
  const used = new Set<number>();
  return descs.map((d) => { let best = -1, sc = -1; cands.forEach((c, i) => { const s = descScore(d, c); if (s > sc && !used.has(i)) { sc = s; best = i; } }); if (best >= 0) used.add(best); return best; });
}
/** A T-off kept across the episodes of one show while the app runs (a moment's toggle: never written to disk). */
let carried: { show: string; descs: SubDesc[]; delay: number } | null = null;
export const carryOff = (show: string | undefined, descs: SubDesc[], delay: number): void => { carried = show && descs.length ? { show, descs, delay } : null; };
export const carriedOff = (show: string | undefined): { descs: SubDesc[]; delay: number } | null => (show && carried?.show === show ? carried : null);
export const dropCarry = (): void => { carried = null; };

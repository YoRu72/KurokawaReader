// Whether the reader's hands are at work: a finger on the screen, a list still running on, a page turning. Whoever asks the
// extensions begins nothing new then — an answer that comes has to be read, sorted and drawn on the one thread that moves
// the page — and goes on as soon as it stands still. What runs already is left to finish. (Asked by the conductor for all
// that is no tap, and by asks.ts for the others.)

/** So long after the last movement the page still counts as moving: a finger that is lifted leaves a list running on, and
 *  a tap turns a page. */
export const CALM = { scroll: 150, lift: 320 } as const;
/** A finger nobody has heard of for so long is not there any more (what it stood on was taken away under it). */
const LOST = 4000;
/** A list still runs on by the hand that threw it for so long at the most. After that it moves by itself (a chapter that
 *  scrolls alone), for minutes maybe: what comes next in it has to be asked for all the same. */
const THROWN = 3000;

let wired = false, fingers = 0, fingerAt = -Infinity, until = -Infinity, handAt = -Infinity, timer: ReturnType<typeof setTimeout> | undefined; const waiting = new Set<() => void>();
const now = (): number => performance.now();
const held = (t: number): boolean => fingers > 0 && t - fingerAt < LOST;
function wire(): void {
  if (wired || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return; wired = true; const o = { capture: true, passive: true } as const;
  const touch = (e: Event): void => { const n = (e as TouchEvent).touches?.length ?? 0, t = now(); if (n < fingers) until = Math.max(until, t + CALM.lift); fingers = n; fingerAt = handAt = t; };
  for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) document.addEventListener(k, touch, o);
  for (const k of ['wheel', 'keydown', 'pointerdown']) document.addEventListener(k, () => { handAt = now(); }, o);
  // (The volume keys turn a page as a tap does.)
  if (typeof window !== 'undefined') window.addEventListener('ktvolkey', () => { handAt = now(); until = Math.max(until, now() + CALM.lift); });
  // (Of every box on the page: a scroll does not bubble, but it is caught on its way down.)
  document.addEventListener('scroll', () => { const t = now(); if (t - handAt < THROWN) until = Math.max(until, t + CALM.scroll); }, o);
}
/** Is something moving under the reader's hand? */
export function moving(): boolean { wire(); const t = now(); return held(t) || t < until; }
/** Told by what moves without a finger or a scroll, a page that slides in for one: for so long it counts. */
export function moves(ms = CALM.lift): void { wire(); until = Math.max(until, now() + ms); }
function look(): void {
  timer = undefined; if (moving()) { wait(); return; } const l = [...waiting]; waiting.clear(); for (const f of l) try { f(); } catch (e) { console.warn('manga', e); }
}
function wait(): void { const t = now(); timer ??= setTimeout(look, held(t) ? 60 : Math.max(16, until - t)); }
/** `f`, once, as soon as nothing moves: not before the next turn of the loop. (The same `f` waits only once.) */
export function whenStill(f: () => void): () => void { wire(); waiting.add(f); wait(); return () => { waiting.delete(f); }; }

/* ---------- small work behind everything else ---------- */
const jobs: (() => void)[] = []; let idle = false; const BITE = 6;
type Deadline = { timeRemaining(): number }; const later = (f: (d?: Deadline) => void): void => { const r = (globalThis as { requestIdleCallback?: (f: (d: Deadline) => void, o: { timeout: number }) => void }).requestIdleCallback; if (r) r(f, { timeout: 2000 }); else setTimeout(f, 0); };
function work(d?: Deadline): void {
  if (moving()) { whenStill(() => later(work)); return; } const t = now();
  while (jobs.length && now() - t < BITE && (!d || d.timeRemaining() > 1 || now() - t < 1)) { const f = jobs.shift()!; try { f(); } catch (e) { console.warn('manga', e); } } if (jobs.length) later(work); else idle = false;
}
/** Something nobody is waiting for (what is learned from an answer): in the order given, a few milliseconds at a time, while
 *  nothing moves and the page has nothing better to do. */
export function behind(f: () => void): void { jobs.push(f); if (!idle) { idle = true; later(work); } }
/** `f` for each of a long list, a few milliseconds at a time: what lies between is the page's. */
export async function inBites<T, R>(list: readonly T[], f: (x: T, i: number) => R): Promise<R[]> {
  const out: R[] = []; let t = now(); for (let i = 0; i < list.length; i++) { out.push(f(list[i], i)); if (i + 1 < list.length && now() - t > (moving() ? BITE / 2 : BITE)) { await new Promise<void>((ok) => { setTimeout(ok, 0); }); t = now(); } } return out;
}

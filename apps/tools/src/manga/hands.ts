export const CALM = { scroll: 150, lift: 320 } as const;
const LOST = 4000;
const THROWN = 3000;

let wired = false, fingers = 0, fingerAt = -Infinity, until = -Infinity, handAt = -Infinity, timer: ReturnType<typeof setTimeout> | undefined; const waiting = new Set<() => void>();
const now = (): number => performance.now();
const held = (t: number): boolean => fingers > 0 && t - fingerAt < LOST;
function wire(): void {
  if (wired || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return; wired = true; const o = { capture: true, passive: true } as const;
  const touch = (e: Event): void => { const n = (e as TouchEvent).touches?.length ?? 0, t = now(); if (n < fingers) until = Math.max(until, t + CALM.lift); fingers = n; fingerAt = handAt = t; };
  for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) document.addEventListener(k, touch, o);
  for (const k of ['wheel', 'keydown', 'pointerdown']) document.addEventListener(k, () => { handAt = now(); }, o);
  if (typeof window !== 'undefined') window.addEventListener('ktvolkey', () => { handAt = now(); until = Math.max(until, now() + CALM.lift); });
  document.addEventListener('scroll', () => { const t = now(); if (t - handAt < THROWN) until = Math.max(until, t + CALM.scroll); }, o);
}
export function moving(): boolean { wire(); const t = now(); return held(t) || t < until; }
export function moves(ms = CALM.lift): void { wire(); until = Math.max(until, now() + ms); }
function look(): void {
  timer = undefined; if (moving()) { wait(); return; } const l = [...waiting]; waiting.clear(); for (const f of l) try { f(); } catch (e) { console.warn('manga', e); }
}
function wait(): void { const t = now(); timer ??= setTimeout(look, held(t) ? 60 : Math.max(16, until - t)); }
export function whenStill(f: () => void): () => void { wire(); waiting.add(f); wait(); return () => { waiting.delete(f); }; }

const jobs: (() => void)[] = []; let idle = false; const BITE = 6;
type Deadline = { timeRemaining(): number }; const later = (f: (d?: Deadline) => void): void => { const r = (globalThis as { requestIdleCallback?: (f: (d: Deadline) => void, o: { timeout: number }) => void }).requestIdleCallback; if (r) r(f, { timeout: 2000 }); else setTimeout(f, 0); };
function work(d?: Deadline): void {
  if (moving()) { whenStill(() => later(work)); return; } const t = now();
  while (jobs.length && now() - t < BITE && (!d || d.timeRemaining() > 1 || now() - t < 1)) { const f = jobs.shift()!; try { f(); } catch (e) { console.warn('manga', e); } } if (jobs.length) later(work); else idle = false;
}
export function behind(f: () => void): void { jobs.push(f); if (!idle) { idle = true; later(work); } }
export async function inBites<T, R>(list: readonly T[], f: (x: T, i: number) => R): Promise<R[]> {
  const out: R[] = []; let t = now(); for (let i = 0; i < list.length; i++) { out.push(f(list[i], i)); if (i + 1 < list.length && now() - t > (moving() ? BITE / 2 : BITE)) { await new Promise<void>((ok) => { setTimeout(ok, 0); }); t = now(); } } return out;
}

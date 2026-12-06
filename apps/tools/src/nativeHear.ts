// (0.26.7) Kept out of native.ts, which loads at start: only the features that listen to the phone's plugin load it.
import { listen } from './native';

/** The same, never failing: a plugin without the event, an addListener that throws or rejects, gives a handle
 *  that does nothing — progress is then simply not heard, the work itself goes on. */
export async function hear<T>(p: { addListener?(ev: string, fn: (d: T) => void): unknown } | null | undefined, ev: string, fn: (d: T) => void): Promise<{ remove(): void }> {
  try { if (p && typeof p.addListener === 'function') return await listen(p as { addListener(ev: string, fn: (d: T) => void): unknown }, ev, fn); } catch { /* below */ }
  return { remove: () => undefined };
}

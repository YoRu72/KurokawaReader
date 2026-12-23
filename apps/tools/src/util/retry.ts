// Something kept because a service could not take it, tried again by itself: soon, then less and less often, and at
// once when the device is back online or the app comes back to the front.
export interface Retry { /** Something waits: a try is set (one at a time). */ soon(): void; /** All sent: the waits begin anew. */ done(): void }
/** `run`: one try; true when something still waits. */
export function retrier(run: () => Promise<boolean>, firstMs = 20_000, capMs = 10 * 60_000): Retry {
  let n = 0; let tm: ReturnType<typeof setTimeout> | null = null; let busy = false;
  const scale = (): number => (globalThis as unknown as { __ktRetryScale?: number }).__ktRetryScale ?? 1; // (a test hook)
  const now = async (): Promise<void> => {
    if (busy) return; busy = true; if (tm) { clearTimeout(tm); tm = null; }
    let left = true; try { left = await run(); } catch { /* still waits */ } finally { busy = false; }
    if (left) me.soon(); else me.done();
  };
  const me: Retry = {
    soon() { if (tm || busy) return; tm = setTimeout(() => { tm = null; void now(); }, Math.max(30, Math.min(capMs, firstMs * 2 ** Math.min(n++, 8)) * scale())); },
    done() { n = 0; if (tm) { clearTimeout(tm); tm = null; } },
  };
  const wake = (): void => { if (tm) { n = 0; void now(); } };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', wake);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  return me;
}

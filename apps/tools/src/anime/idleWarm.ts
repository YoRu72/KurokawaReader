// What the next screens need, fetched while the app is idle: the first job PREFETCH_START_MS after the screen is drawn
// (its own requests own the first seconds), then one job per idle moment, at least PREFETCH_GAP_MS apart — one burst of
// all of them would hold the input. Not on data saver nor a device short of memory: the screens still load on demand.
// A job that asks AniList goes through anilist.ts warmAhead (only when AniList is free, a few a minute). The signal stops
// what is left (the screen changed).
interface PrefetchHints { readonly connection?: { readonly saveData?: boolean }; readonly deviceMemory?: number }
const PREFETCH_START_MS = 8000;
const PREFETCH_GAP_MS = 1500;

export function prefetchAllowed(): boolean {
  if (typeof navigator === 'undefined') return true;
  const hints: Navigator & PrefetchHints = navigator;
  if (hints.connection?.saveData === true) return false;
  return hints.deviceMemory === undefined || hints.deviceMemory >= 4;
}

export function idleWarm(jobs: (() => unknown)[], signal: AbortSignal): void {
  if (!prefetchAllowed() || signal.aborted) return;
  const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number };
  const idle = (cb: () => void): void => { if (typeof win.requestIdleCallback === 'function') win.requestIdleCallback(cb, { timeout: 2500 }); else window.setTimeout(cb, 1200); };
  const left = jobs; let first = true; // (the screen may add jobs while it is drawn)
  const schedule = (): void => {
    if (signal.aborted || !left.length) return;
    const delay = first ? PREFETCH_START_MS : PREFETCH_GAP_MS; first = false;
    const tm = window.setTimeout(() => idle(next), delay); signal.addEventListener('abort', () => window.clearTimeout(tm), { once: true });
  };
  const next = (): void => {
    if (signal.aborted) return; const job = left.shift(); if (!job) return;
    let p: unknown; try { p = job(); } catch { /* the next one */ }
    void Promise.resolve(p).catch(() => undefined).finally(schedule);
  };
  schedule();
}

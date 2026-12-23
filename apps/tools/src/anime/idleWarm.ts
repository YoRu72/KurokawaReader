// What the next screens need, fetched while the app is idle: the first job PREFETCH_START_MS after the screen is drawn
// (its own requests own the first seconds), then one job per idle moment, at least PREFETCH_GAP_MS apart — one burst of
// all of them would hold the input. Not on data saver nor a device short of memory: the screens still load on demand.
// A job that asks AniList goes through anilist.ts warmAhead (only when AniList is free, a few a minute). The signal stops
// what is left (the screen changed). A page put aside for the one opened from it is not left, only not on screen: what it
// would fetch waits, and the time it must have been looked at begins again when it is back.
interface PrefetchHints { readonly connection?: { readonly saveData?: boolean }; readonly deviceMemory?: number }
const PREFETCH_START_MS = 8000;
const PREFETCH_GAP_MS = 1500;
/** How often a page that is put aside is looked for. */
const ASIDE_MS = 4000;

/** Runs `f` once `el` has been on screen for `ms` on end. */
export function whenShown(el: Element, ms: number, signal: AbortSignal, f: () => void): void {
  let since = Date.now(); let away = false; let tm = 0;
  const look = (): void => {
    if (signal.aborted) return; const on = el.isConnected; if (!on || away) since = Date.now(); away = !on;
    const left = since + ms - Date.now(); if (on && left <= 0) { signal.removeEventListener('abort', stop); f(); return; }
    tm = window.setTimeout(look, on ? Math.min(1000, left) : ASIDE_MS);
  };
  const stop = (): void => window.clearTimeout(tm);
  signal.addEventListener('abort', stop, { once: true }); tm = window.setTimeout(look, Math.min(1000, ms));
}

export function prefetchAllowed(): boolean {
  if (typeof navigator === 'undefined') return true;
  const hints: Navigator & PrefetchHints = navigator;
  if (hints.connection?.saveData === true) return false;
  return hints.deviceMemory === undefined || hints.deviceMemory >= 4;
}

/** `el`: the page the jobs are for. */
export function idleWarm(el: Element, jobs: (() => unknown)[], signal: AbortSignal): void {
  if (!prefetchAllowed() || signal.aborted) return;
  const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number };
  const idle = (cb: () => void): void => { if (typeof win.requestIdleCallback === 'function') win.requestIdleCallback(cb, { timeout: 2500 }); else window.setTimeout(cb, 1200); };
  const left = jobs; let first = true; // (the screen may add jobs while it is drawn)
  const schedule = (): void => {
    if (signal.aborted || !left.length) return;
    const delay = first ? PREFETCH_START_MS : PREFETCH_GAP_MS; first = false;
    whenShown(el, delay, signal, () => idle(next));
  };
  const next = (): void => {
    if (signal.aborted) return; const job = left.shift(); if (!job) return;
    let p: unknown; try { p = job(); } catch { /* the next one */ }
    void Promise.resolve(p).catch(() => undefined).finally(schedule);
  };
  schedule();
}

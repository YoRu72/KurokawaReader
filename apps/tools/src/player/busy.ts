// The player's «waiting for data» ring (Tools 0.26.7): one indicator, shown only while playback really waits for bytes
// — mpv's paused-for-cache, or a seek not finished yet (until playback-restart) —, never while the user has paused with
// the data there; shown only after BUSY_DELAY so a short wait does not flicker, and taken away at once when it ends.
export const BUSY_DELAY = 400;

/** What the engine says now. */
export interface WaitFacts { pausedForCache: boolean; seeking: boolean }
/** Whether playback waits for data. */
export const waitsForData = (f: WaitFacts): boolean => !!f.pausedForCache || !!f.seeking;

/** The debounced ring: `set(true)` shows it after the delay (if still waiting), `set(false)` hides it at once. */
export function busyGate(o: { show(): void; hide(): void; delay?: number; timer?: { set(f: () => void, ms: number): number; clear(id: number): void } }): { set(on: boolean): void; on(): boolean; stop(): void } {
  const tm = o.timer ?? { set: (f: () => void, ms: number) => window.setTimeout(f, ms), clear: (id: number) => window.clearTimeout(id) };
  let want = false, shown = false, id = 0;
  const stop = () => { if (id) { tm.clear(id); id = 0; } };
  return {
    set(on) {
      if (on === want) return; want = on;
      if (on) { stop(); id = tm.set(() => { id = 0; if (want && !shown) { shown = true; o.show(); } }, o.delay ?? BUSY_DELAY); }
      else { stop(); if (shown) { shown = false; o.hide(); } }
    },
    on: () => shown,
    stop: () => { stop(); want = false; if (shown) { shown = false; o.hide(); } },
  };
}

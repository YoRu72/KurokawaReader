// One panel that is asked for and drawn whole (TV's search, a person's or an episode's page): its placeholder never stays
// for good. What failed is asked again by itself 5 and 15 s after it was first asked, and once back online; the first
// failure says nothing, the next one is said, with «Try again». A panel still waited for after `slowMs` says so, and the
// answer still takes the message's place when it comes. (The Anime screens' lists: views/animeNet.ts, the same rule.)
import { askAgainIn, netFail, slowWait, SLOW_FIRST } from './pagedGrid';
import { scaled } from '../tv/tvCache';

export interface PanelOpts<T> {
  /** The panel's place: the placeholder and the failure are put in it, and the answer drawn by `show`. */
  box: HTMLElement; wait: () => HTMLElement; live: () => boolean;
  /** `part`: something to show already, the rest still on its way. */
  ask: (part: (v: T) => void) => Promise<T>; show: (v: T, whole: boolean) => void;
  fail?: (e: unknown, retry: () => void) => HTMLElement; slowMs?: number;
}
export function panelLoad<T>(o: PanelOpts<T>): void {
  let run = 0; const failure = o.fail ?? netFail;
  const load = (tries = 0, t0 = Date.now()): void => {
    const mine = ++run; const live = () => mine === run && o.live(); const again = () => load(); let drawn = false; let holder: HTMLElement | null = null;
    if (!tries) { holder = o.wait(); o.box.replaceChildren(holder); }
    const slow = window.setTimeout(() => { if (live() && !drawn && (!holder || holder.parentElement === o.box) && !o.box.querySelector(':scope > .net-fail')) o.box.replaceChildren(failure(slowWait(), again)); }, Math.max(scaled(300), scaled(o.slowMs ?? SLOW_FIRST) - (Date.now() - t0)));
    o.ask((v) => { if (live()) { drawn = true; o.show(v, false); } }).then((v) => { window.clearTimeout(slow); if (live()) { drawn = true; o.show(v, true); } }).catch((e) => {
      window.clearTimeout(slow); if (!live() || drawn) return;
      const wait = askAgainIn(e, tries, t0); if (wait !== null) window.setTimeout(() => { if (live()) load(tries + 1, t0); }, wait);
      if (wait === null || tries) o.box.replaceChildren(failure(e, again));
    });
  };
  load();
}
/** Runs `f` over a list, `n` at a time, in the list's order. */
export async function few<T>(list: T[], n: number, f: (x: T, i: number) => Promise<void>): Promise<void> {
  let at = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (at < list.length) { const i = at++; await f(list[i], i); } }));
}

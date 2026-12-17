// When the bars around the picture show and hide. A computer (another player's chrome visibility): shown on any mouse
// move, hidden 1.8 s later while playing, 4.5 s later while paused, 1 s after a click that resumed; hidden at once when
// the pointer leaves the window while playing, or the window loses focus; held open while the pointer is on the seek
// bar or a float, while scrubbing or dragging a mark, while a menu (a sheet), the episodes or the streams are open, and
// while the 0–9 marks show; a play or pause by key leaves
// them hidden when «Show controls when pausing with the keyboard» is off; the pointer hidden over the playing picture
// with them. A phone: the same calls, «Controls hide after» its own wait, never hidden by the timer while paused.
import type { PlayerApi } from './core';

export const CHROME_HIDE_MS_PLAYING = 1800;
export const CHROME_HIDE_MS_PAUSED = 4500;
export const CHROME_HIDE_MS_RESUME = 1000;
export type HoldSource = 'seek' | 'scrub' | 'handles' | 'menu' | 'strip' | 'popover' | 'panel' | 'jump';

export interface VisHost {
  pc: boolean; root: HTMLElement; listen: PlayerApi['listen'];
  playing(): boolean;
  /** The screen locked: the timer hides nothing (a phone), no activity shows the bars. */ locked(): boolean;
  /** In the floating window: no activity shows the bars. */ pip(): boolean;
  /** A phone's «Controls hide after», in ms. */ phoneMs(): number;
  keyboardPauseShows(): boolean;
  show(): void; hide(): void;
}
export interface ChromeVis {
  visible(): boolean;
  /** Shown, the wait started again (none while held). */ wake(): void;
  /** The wait started again, nothing shown. */ schedule(): void;
  /** Hidden now; a phone's timer never hides while paused — a tap does (`byTap`). */ hide(byTap?: boolean): void;
  hold(src: HoldSource, on: boolean): void; held(): boolean;
  /** The next wake hides after 1 s (a click that resumed). */ resumeHide(): void;
  /** Played or paused: shown again — or, by key with the setting off on a computer, hidden. */ playChanged(): void;
  /** The last input was a key (not the mouse or a finger). */ keyboard(): boolean;
  stop(): void;
}

export function chromeVis(host: VisHost): ChromeVis {
  let on = true; let timer = 0; let resume = false; let kb = false; const holds = new Set<HoldSource>(); let mo: MutationObserver | null = null;
  const cursor = () => { if (host.pc) host.root.classList.toggle('idle', !on && host.playing()); };
  // (Locked: nothing brings the bars back — a pause by the headset or a call, the end of the video —; unlocking does.)
  const show = () => { if (host.locked()) return; on = true; host.show(); cursor(); };
  const off = () => { window.clearTimeout(timer); on = false; host.hide(); cursor(); };
  const hide = (byTap = false) => {
    if (host.pc) { off(); return; }
    if ((!host.playing() && !byTap) || host.locked() || holds.size) return;
    off();
  };
  const schedule = () => {
    window.clearTimeout(timer); if (holds.size) return;
    let wait = host.pc ? (host.playing() ? CHROME_HIDE_MS_PLAYING : CHROME_HIDE_MS_PAUSED) : host.phoneMs();
    if (host.pc && resume) { resume = false; wait = CHROME_HIDE_MS_RESUME; }
    timer = window.setTimeout(() => hide(), wait);
  };
  const wake = () => { show(); schedule(); };
  const hold = (src: HoldSource, yes: boolean) => {
    if (yes === holds.has(src)) return;
    if (yes) { holds.add(src); window.clearTimeout(timer); if (host.pc) show(); return; }
    holds.delete(src); if (holds.size) return;
    if (host.pc) wake(); else schedule();
  };
  const playChanged = () => {
    if (!host.pc) { if (host.playing()) schedule(); else wake(); return; }
    if (kb && !host.keyboardPauseShows()) { off(); return; }
    wake();
  };
  // (A game controller pressed — ui/gamepad.ts —: the bars come up, as for the mouse; then its D-pad moves over them.)
  host.listen(window, 'kt:padactivity', () => { kb = false; if (!host.locked() && !host.pip()) wake(); });
  if (host.pc) {
    const { listen } = host;
    const activity = () => { kb = false; if (!host.locked() && !host.pip()) wake(); };
    // (A move to where the pointer already is — sent with a click — is no movement: a click set to show or hide the bars
    // would else find them always just woken.)
    let lx = NaN, ly = NaN;
    listen(window, 'mousemove', (e: MouseEvent) => { if (typeof e.clientX === 'number' && e.clientX === lx && e.clientY === ly) return; lx = e.clientX; ly = e.clientY; activity(); }); listen(window, 'touchstart', activity, { passive: true });
    listen(window, 'pointerdown', () => { kb = false; }, { capture: true }); listen(window, 'keydown', () => { kb = true; }, { capture: true });
    // (The pointer out of the window while playing: hidden at once — not over a menu or the seek bar.)
    listen(document, 'mouseout', (e: MouseEvent) => { if (e.relatedTarget || !host.playing() || holds.has('menu') || holds.has('popover') || holds.has('seek')) return; off(); });
    listen(window, 'blur', () => off());
    // (A sheet open — the player's menus —: held open while it is.)
    const sheets = () => hold('menu', !!document.querySelector('body > .sheet'));
    if (typeof MutationObserver === 'function') { mo = new MutationObserver(sheets); mo.observe(document.body, { childList: true }); }
    // (The pointer on a float — the frame pad, a strip —: held open.)
    listen(host.root, 'pointerover', (e: PointerEvent) => { if (e.pointerType === 'mouse') hold('strip', !!(e.target as Element).closest?.('.kt-fstrip, .kt-framepad')); });
    listen(host.root, 'pointerout', (e: PointerEvent) => { if (!e.relatedTarget) hold('strip', false); });
  }
  return { visible: () => on, wake, schedule, hide, hold, held: () => holds.size > 0, resumeHide: () => { resume = true; }, playChanged, keyboard: () => kb,
    stop: () => { window.clearTimeout(timer); mo?.disconnect(); mo = null; } };
}

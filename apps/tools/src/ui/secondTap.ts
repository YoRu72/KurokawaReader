// A tap made twice. On a phone that is behind, the first tap on a card seems lost and is made again; by then the page it
// opened is there, and the second one presses what that page has in the same place — a one-shot's «Read», so that the
// reader opened instead of its page. Such a tap was meant for the card: the new page does not take it.
/** How long after it is seen a page still leaves alone a tap where the one that opened it was, and how near that is. */
const AGAIN = 700; const NEAR = 48;
interface Tap { x: number; y: number; at: number; clicked: boolean }
let last: Tap = { x: -1e4, y: -1e4, at: 0, clicked: true }; let tap: Tap | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => { if (e.isPrimary) last = { x: e.clientX, y: e.clientY, at: e.timeStamp, clicked: false }; }, { capture: true, passive: true });
  // (A click without a finger put down for it, as a screen reader makes, is not the one before made again.)
  document.addEventListener('click', (e) => { if (!e.isTrusted) return; tap = last.clicked ? null : last; last.clicked = true; }, { capture: true, passive: true });
}

/** `page`, just made, takes only the taps meant for it: not one put down before it was on the screen, nor the tap that
 *  opened it made again. (Keys, a pad, a screen reader and the app's own clicks are always meant.) */
export function ownTaps(page: HTMLElement): void {
  const opener = last; let seen = Infinity; requestAnimationFrame(() => requestAnimationFrame(() => { seen = performance.now(); }));
  page.addEventListener('click', (e) => {
    if (!e.isTrusted || !e.detail || !tap) return;
    if (tap.at < seen || tap.at < seen + AGAIN && Math.hypot(tap.x - opener.x, tap.y - opener.y) < NEAR) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}

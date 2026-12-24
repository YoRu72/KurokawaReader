// The bars while a long list is read down with the finger: a section's header goes with its line of tabs, and — when that
// is switched on — the bar at the bottom too; the first move up brings them back, as do a tap on the place, a place
// opened, a selection, the keyboard. Nothing is left empty: the list grows into the room, and what stands over the bar
// (the + button, the bars of the player and the clipboard) follows it down (--nav-h). Only the reader's own finger
// moves them: a list put back where it was, or scrolled to something, leaves them where they are.
import { getSettings } from '../settings';

const root = document.documentElement;
const RUN_DOWN = 32, RUN_UP = 20, FROM = 96, ROOM = 160;
let away = false; let rest = 0; let gone: HTMLElement | null = null;
export function barsBack(): void { if (!away) return; away = false; rest = performance.now() + 280; root.classList.remove('bars-away', 'nav-away'); gone?.classList.remove('bar-away'); gone = null; }
/** Selecting: its header counts and its bar acts; neither goes. */
const held = (): boolean => root.matches('.files-selecting, .kb-open, .pc') || !!document.querySelector('.select-bar:not([hidden]), .files-selbar:not([hidden]), .cap-selbar:not([hidden])');

export function wireBars(view: () => HTMLElement | null): void {
  let finger = false; let own = 0; let last = 0; let run = 0; let of: Element | null = null;
  document.addEventListener('touchmove', () => { finger = true; own = performance.now(); }, { passive: true, capture: true });
  const lift = (e: TouchEvent) => { if (!e.touches.length) finger = false; }; document.addEventListener('touchend', lift, true); document.addEventListener('touchcancel', lift, true);
  document.addEventListener('scroll', (e) => {
    const sc = e.target as HTMLElement; if (!(sc instanceof HTMLElement) || !sc.matches('#app .view > .body') || root.classList.contains('pc')) return;
    const y = sc.scrollTop; if (of !== sc) { of = sc; last = y; run = 0; return; }
    const d = y - last; last = y; const now = performance.now();
    // (A fling goes on by itself after the finger: as long as it keeps moving it is the finger's.)
    if (!finger && now - own > 220) return; own = now;
    if (y <= 8) { barsBack(); return; }
    if (now < rest) { run = 0; return; }
    run = d * run < 0 ? d : run + d;
    if (away) { if (run < -RUN_UP) { barsBack(); run = 0; } return; }
    if (run <= RUN_DOWN || y < FROM || sc.scrollHeight - sc.clientHeight - y < ROOM || held()) return;
    const v = sc.parentElement!; if (!v.matches(':has(> .tabline), .files-view, .search-view, .subs-view') || !view()?.contains(sc)) return;
    const bar = v.querySelector<HTMLElement>(':scope > .topbar'); if (!bar) return;
    // (Its height as it is — a title on two lines makes it taller —, the status bar's room left out: that much stays.)
    const safe = parseFloat(getComputedStyle(bar).paddingTop) || 0; bar.style.setProperty('--bar-h', `${Math.round(bar.offsetHeight - safe)}px`);
    // (Marked itself, not found by a «:has» of its view: that restyled the whole page with every change in it.)
    gone = bar; bar.classList.add('bar-away');
    away = true; run = 0; rest = now + 280; root.classList.add('bars-away'); root.classList.toggle('nav-away', getSettings().navAway === true);
  }, { passive: true, capture: true });
  for (const ev of ['hashchange', 'resize', 'kt:bars']) window.addEventListener(ev, barsBack);
  document.addEventListener('focusin', (e) => { if ((e.target as Element).closest?.('.topbar, .bottom-nav, .tabline')) barsBack(); });
  // (A row held to select it: the header that counts comes back with it.)
  document.addEventListener('touchend', () => { if (away) setTimeout(() => { if (away && held()) barsBack(); }, 60); }, { passive: true });
}

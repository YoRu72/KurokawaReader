// The page under a section's line of tabs swiped sideways: the next tab (or the one before; in Arabic the other way). The
// page is under the finger, the line under the chosen name goes along with it, and letting go past a third of the width,
// or a flick, finishes the move; at the first and the last tab the page only gives a little. Never where something under
// the finger scrolls sideways or has a swipe of its own, never within the strip at the screen's sides that Android
// keeps for Back, never in a sheet or the player. Without tabs the page swipes between places (ui/gestures.ts pageSwipe).
import { claimTouch, touchTaken, inSideScroller } from './touchOwner';
import { Track, commits, grab, settle, reducedMotion } from './drag';

/** Android's own strip for Back at both sides. */
export const EDGE = 32;
const rtl = (): boolean => document.documentElement.dir === 'rtl';
const shown = (x: HTMLElement): boolean => x.offsetParent !== null || x.getClientRects().length > 0;
/** The line of tabs of the page in front, its tabs (two or more) and which is chosen. */
export function tabsOf(view: HTMLElement | null): { line: HTMLElement; tabs: HTMLElement[]; at: number; pane: HTMLElement } | null {
  if (!view) return null;
  for (const line of view.querySelectorAll<HTMLElement>('.tabline')) {
    if (!line.getClientRects().length) continue; // (Downloads with nothing in it shows no line)
    const tabs = ([...line.children] as HTMLElement[]).filter((x) => x.matches('button') && !(x as HTMLButtonElement).disabled); if (tabs.length < 2) continue;
    const pane = line.parentElement?.querySelector<HTMLElement>(':scope > .body'); if (!pane || !shown(pane)) continue;
    const at = tabs.findIndex((x) => x.classList.contains('on') || x.getAttribute('aria-selected') === 'true');
    // (The section's search page stands on none of them: it is left by its ×.)
    if (at >= 0) return { line, tabs, at, pane };
  }
  return null;
}

export function tabSwipe(o: { enabled: () => boolean; view: () => HTMLElement | null }): void {
  type On = NonNullable<ReturnType<typeof tabsOf>>;
  let tr: Track | null = null; let on: On | null = null; let going = false; let busy = false;
  const root = document.documentElement;
  /** The chosen name's line, `k` of the way to the tab `to`. */
  const mark = (x: On, to: HTMLElement | undefined, k: number, ms = 0) => {
    const a = x.tabs[x.at]; if (!a) return; a.style.setProperty('--tab-t', `${ms}ms`);
    if (!to || !k) { a.style.removeProperty('--tab-dx'); a.style.removeProperty('--tab-sx'); return; }
    const p = a.getBoundingClientRect(), q = to.getBoundingClientRect(); const wa = Math.max(1, p.width - 16), wb = Math.max(1, q.width - 16);
    a.style.setProperty('--tab-dx', `${((q.left + q.width / 2) - (p.left + p.width / 2)) * k}px`); a.style.setProperty('--tab-sx', String(1 + (wb / wa - 1) * k));
  };
  const back = (x: On) => { mark(x, undefined, 0, 220); settle(x.pane, { transform: '', opacity: '' }, 240, () => { root.classList.remove('tab-swiping'); x.tabs[x.at]?.style.removeProperty('--tab-t'); }); };
  const give = () => { const x = on; const was = going; tr = null; on = null; going = false; if (x && was) back(x); };
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) { give(); return; }
    tr = null; on = null; going = false;
    if (busy || root.classList.contains('pc') || !o.enabled() || document.querySelector('.sheet, .hold-menu, body > .kt-player:not(.kt-mini), .side-drawer')) return;
    const el = e.target as Element; const p = e.touches[0];
    if (p.clientX < EDGE || p.clientX > innerWidth - EDGE) return;
    if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-swipe], [data-no-page-swipe], video, canvas, .kt-player')) return;
    const x = tabsOf(o.view()); if (!x || !x.pane.contains(el) || inSideScroller(el, x.pane)) return;
    on = x; tr = new Track(p.clientX, p.clientY, e.timeStamp);
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!tr || !on) return; if (e.touches.length !== 1 || touchTaken('tabs')) { give(); return; }
    const p = e.touches[0]; tr.add(p.clientX, p.clientY, e.timeStamp);
    if (!going) {
      const ax = tr.read(12, 1.6); if (!ax) { if (Math.max(Math.abs(tr.dx), Math.abs(tr.dy)) >= 12) tr = null; return; }
      if (ax === 'y' || !on.pane.isConnected || !claimTouch('tabs')) { tr = null; on = null; return; }
      going = true; grab(on.pane, 'x'); root.classList.add('tab-swiping');
    }
    if (e.cancelable) e.preventDefault();
    const dir = (tr.dx < 0 ? 1 : -1) * (rtl() ? -1 : 1); const to = on.tabs[on.at + dir]; const w = on.pane.clientWidth || innerWidth;
    const d = to ? tr.dx : Math.sign(tr.dx) * Math.min(56, Math.abs(tr.dx) * 0.22); const k = Math.min(1, Math.abs(d) / w);
    if (!reducedMotion()) { on.pane.style.transform = `translateX(${d}px)`; on.pane.style.opacity = String(1 - k * 0.55); }
    mark(on, to, to ? k : 0);
  }, { passive: false });
  const end = (e: TouchEvent) => {
    const x = on; const p = tr; const was = going; on = null; tr = null; going = false; if (!x || !p || !was) return;
    const dir = (p.dx < 0 ? 1 : -1) * (rtl() ? -1 : 1); const to = x.tabs[x.at + dir]; const w = x.pane.clientWidth || innerWidth;
    if (!to || !commits(Math.abs(p.dx), Math.min(150, w * 0.33), p.velocity('x', e.timeStamp) * Math.sign(p.dx || 1))) { back(x); return; }
    const done = () => {
      busy = false; x.pane.style.transition = 'none'; x.pane.style.transform = ''; x.pane.style.opacity = ''; for (const v of ['--tab-dx', '--tab-sx', '--tab-t']) x.tabs[x.at]?.style.removeProperty(v);
      const cls = p.dx < 0 ? 'tab-from-right' : 'tab-from-left'; root.classList.remove('tab-swiping', 'tab-from-right', 'tab-from-left'); to.click(); void x.pane.offsetWidth; x.pane.style.transition = '';
      if (!reducedMotion()) { root.classList.add(cls); setTimeout(() => root.classList.remove(cls), 300); }
    };
    if (reducedMotion()) { done(); return; }
    busy = true; mark(x, to, 1, 140); x.pane.style.transition = 'transform .14s ease-in, opacity .14s ease-in'; x.pane.style.transform = `translateX(${Math.sign(p.dx) * w}px)`; x.pane.style.opacity = '.2'; setTimeout(done, 140);
  };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', give);
}

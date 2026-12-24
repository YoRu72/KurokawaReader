// The top of a section on a phone, the same everywhere («one line, then content»): its name and at most a search, an
// action and a menu in the bar; under it its parts as one line of tabs that scrolls sideways, slides away as the page is
// read down and comes back with the first scroll up. A computer keeps its own frame: nothing here touches it.
import { icon, iconButton, fadeEdges } from './dom';
import { t } from '../i18n';
import { pushLayer } from './backstack';
import { routerInternals, sectionOf } from '../router';

const pcNow = () => document.documentElement.classList.contains('pc');
/** Without a computer's frame, a screen with room for a list and a page beside it: a tablet, a phone unfolded — not a
 *  phone on its side. */
export const twoPanes = matchMedia('(min-width: 700px) and (min-height: 480px)');

// (One observer for every row: each visit of a section makes its rows anew.)
const lines = new WeakSet<Node>(); let redrawn: MutationObserver | null = null;
/** A row of choices kept on one line on a phone: scrolled sideways, faded where it is cut, the chosen one in view —
 *  after every redraw of its children, and when a kept view comes back. */
export function oneLine<T extends HTMLElement>(bar: T): T {
  if (pcNow() || bar.classList.contains('one-line')) return bar;
  bar.classList.add('one-line'); lines.add(bar); fadeEdges(bar);
  redrawn ??= new MutationObserver((ms) => { for (const x of new Set(ms.map((m) => m.target))) if (lines.has(x)) fadeEdges(x as HTMLElement); });
  redrawn.observe(bar, { childList: true });
  return bar;
}

// (How often a page was given back: the first scroll after it is the app's, back to where the page stood, not the reader's.)
let returns = 0; const back = (): void => { returns++; };
/** The section's tabs: one line of names under its bar, away while `sc` (the page under it) is read down. */
export function tabLine<T extends HTMLElement>(bar: T, sc: HTMLElement): T {
  if (pcNow()) return bar;
  oneLine(bar).classList.add('tabline');
  let last = 0; let run = 0; let rest = 0; let seen = returns; window.addEventListener('kt:returned', back);
  const show = (on: boolean) => { if (bar.classList.contains('away') !== on) return; bar.classList.toggle('away', !on); bar.parentElement?.querySelector(':scope > .topbar')?.classList.toggle('lined', !on); run = 0; rest = performance.now() + 280; };
  sc.addEventListener('scroll', () => {
    const y = sc.scrollTop; const d = y - last; last = y;
    if (y <= 8) { show(true); return; }
    // (While it slides the page under it grows or shrinks, which can move the scroll by itself: not the reader's.)
    if (performance.now() < rest || seen !== returns) { seen = returns; run = 0; return; }
    run = d * run < 0 ? d : run + d;
    if (run > 32 && y > 96 && sc.scrollHeight - sc.clientHeight - y > 96) show(false); else if (run < -20) show(true);
  }, { passive: true });
  bar.addEventListener('focusin', () => show(true));
  return bar;
}

/** The places in the app's history whose search was opened by the button, each with the tab it was opened over: a section
 *  is drawn anew with each of its tabs. */
const byButton = new Map<string, string>(); const tabNow = (): string => new URLSearchParams(location.hash.split('?')[1] ?? '').get('tab') ?? '';
const entry = (): string => `${routerInternals.stack.length}|${sectionOf(location.hash.slice(1) || '/')}`;
/** The bar's search button of a section whose search is a page of its own: opens it, and closes it again (its × and
 *  Back), onto the tab it covered (`over`). `draw()` after every change of the page; `dispose()` with the view.
 *  `linked`: the search stands in the address too — one opened by a link (the search of the whole app, a shared
 *  address) is a page like any other, left by Back. */
export function searchButton(open: () => boolean, toggle: (on: boolean, over?: string) => void, linked = false): { el: HTMLButtonElement; draw(): void; dispose(): void } {
  const shut = () => { const over = byButton.get(entry()) || undefined; byButton.delete(entry()); toggle(false, over); };
  const el = iconButton('search', t('search'), () => { const on = !open(); if (on) { byButton.set(entry(), tabNow()); toggle(true); } else shut(); }); el.classList.add('hd-search');
  const draw = () => {
    const on = open(); const label = t(on ? 'close' : 'search'); if (el.getAttribute('aria-label') === label) return;
    el.replaceChildren(icon(on ? 'close' : 'search')); el.dataset.icon = on ? 'close' : 'search'; el.title = label; el.setAttribute('aria-label', label); el.classList.toggle('on', on);
  };
  const off = pushLayer({ kind: 'search', name: 'section search', on: () => el.isConnected && open() && (!linked || byButton.has(entry())), back: () => { shut(); return true; } });
  return { el, draw, dispose: off };
}


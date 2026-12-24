// A place held — in the phone's bar, or its tile in «All places» —: what is inside it, one tap each (ui/placeTabs.ts). The
// finger may stay down: slid onto a line and let go, it opens. The bar's own menu ends with its arrangement. The same
// opens with the menu key or a right button; Back, Escape and a tap outside close it.
import { h, icon, closeSheets } from './dom';
import { pushLayer } from './backstack';
import { t, localDigits } from '../i18n';
import { openAt, navigate } from '../router';
import { placesIn, placeLabel, loadVolumes } from './placeEnv';
import { placeAt } from './placeTabs';

const HOLD = 420; const SLOP = 10;
let shut: (() => void) | null = null;
export const closeHold = (): void => shut?.();

/** The menu of `dest` by its button. `focus`: opened by the keyboard. */
export function holdMenu(anchor: HTMLElement, dest: string, focus = false): void {
  shut?.();
  const name = anchor.getAttribute('title') || anchor.querySelector('.tile-name, .nav-label')?.textContent || ''; const inBar = !!anchor.closest('.bottom-nav');
  const list = h('div', { class: 'hold-list' }); const foot = h('div', { class: 'hold-foot' });
  const el = h('div', { class: 'hold-menu', role: 'menu', 'aria-label': name }, h('div', { class: 'hold-name', 'aria-hidden': 'true' }, name), list, foot);
  const scrim = h('div', { class: 'hold-scrim', onclick: () => close() });
  let gone = false; let waits = dest === 'files';
  const close = () => { if (gone) return; gone = true; shut = null; off(); window.removeEventListener('hashchange', close); window.removeEventListener('resize', close); el.remove(); scrim.remove(); anchor.classList.remove('held'); if (focus && anchor.isConnected) anchor.focus({ preventScroll: true }); };
  const off = pushLayer({ kind: 'menu', name: 'held place', on: () => el.isConnected, back: () => { close(); return true; } });
  const row = (ic: string, label: string, run: () => void, cls = '', here = false) => h('button', { type: 'button', role: 'menuitem', class: 'hold-row' + cls, 'aria-current': here ? 'page' : null, onclick: () => { close(); run(); } }, icon(ic), h('span', { dir: 'auto' }, label), here ? icon('check') : null);
  const draw = () => {
    const all = placesIn(dest); const path = location.hash.replace(/^#/, '') || '/'; const at = anchor.classList.contains('active') || anchor.classList.contains('on') ? placeAt(path, all) : -1;
    const n = dest === 'downloads' ? anchor.querySelector('.dl-n')?.textContent ?? '' : '';
    list.replaceChildren(
      ...all.map((x, i) => { const r = row(x.icon, placeLabel(x), () => { closeSheets(); openAt(dest, x.path); }, '', i === at); r.dataset.go = x.key; if (n && x.key === 'active') r.children[1].after(h('small', null, localDigits(n))); return r; }));
    foot.replaceChildren(
      ...(dest === 'search' ? [row('search', t('findTitle'), () => { closeSheets(); navigate('/find'); })] : []),
      ...(inBar ? [row('pen', t('navCustomizeOpen'), () => void import('../views/navCustomize').then((m) => m.navCustomizeSheet()))] : []));
    // (The storages, asked of the phone for the first time: shown with them.)
    const none = !list.childElementCount && !foot.childElementCount; el.classList.toggle('waits', none); if (none) { if (!waits) close(); return; }
    place();
  };
  // (Over the bar, by the place held; beside a bar that stands at the side.)
  const place = () => {
    const a = anchor.getBoundingClientRect(); const w = el.offsetWidth, hh = el.offsetHeight, pad = 8; const side = inBar && a.width < innerWidth / 2 && (anchor.parentElement?.offsetHeight ?? 0) > innerHeight / 2;
    const rtl = document.documentElement.dir === 'rtl';
    const x = side ? (rtl ? a.left - w - 4 : a.right + 4) : a.left + a.width / 2 - w / 2; const y = side ? a.top + a.height / 2 - hh / 2 : a.top - hh - 6 < pad ? a.bottom + 6 : a.top - hh - 6;
    el.style.left = `${Math.max(pad, Math.min(x, innerWidth - w - pad))}px`; el.style.top = `${Math.max(pad, Math.min(y, innerHeight - hh - pad))}px`;
    el.style.setProperty('--from-x', `${a.left + a.width / 2 - parseFloat(el.style.left)}px`);
  };
  shut = close; document.body.append(scrim, el); anchor.classList.add('held'); draw(); if (gone) return;
  window.addEventListener('hashchange', close); window.addEventListener('resize', close);
  if (dest === 'files') void loadVolumes().then(() => { waits = false; if (!gone) draw(); });
  el.addEventListener('keydown', (e) => {
    const rows = [...el.querySelectorAll<HTMLElement>('.hold-row')]; const i = rows.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus(); }
  });
  if (focus) el.querySelector<HTMLElement>('.hold-row')?.focus({ preventScroll: true });
}

/** Holds in the bar and in «All places», listened to once for the whole page. */
export function wireHold(): void {
  const SEL = '.bottom-nav .nav-item[data-dest], .nav-menu-sheet .nav-menu-go[data-dest]';
  let timer = 0; let from: HTMLElement | null = null; let x0 = 0, y0 = 0; let on = false; let over: HTMLElement | null = null; let until = 0;
  const pc = () => document.documentElement.classList.contains('pc');
  const stop = () => { clearTimeout(timer); timer = 0; from = null; };
  const light = (x: HTMLElement | null) => { if (x === over) return; over?.classList.remove('over'); over = x; x?.classList.add('over'); };
  const open = (el: HTMLElement, key = false) => { stop(); try { if (!key) navigator.vibrate?.(12); } catch { /* none */ } holdMenu(el, el.dataset.dest!, key); };
  document.addEventListener('pointerdown', (e) => {
    // (A new press is a tap of its own, however soon: only the hold's own click is let go below.)
    stop(); on = false; until = 0; if (!e.isPrimary || e.button !== 0 || pc()) return;
    const el = (e.target as Element).closest?.<HTMLElement>(SEL); if (!el) return;
    from = el; x0 = e.clientX; y0 = e.clientY; timer = window.setTimeout(() => { if (from !== el || !el.isConnected) return; on = true; open(el); }, HOLD);
  }, true);
  const move = (x: number, y: number) => {
    if (from && Math.hypot(x - x0, y - y0) > SLOP) stop();
    if (on) light((document.elementFromPoint(x, y)?.closest('.hold-row') as HTMLElement | null) ?? null);
  };
  document.addEventListener('pointermove', (e) => { if (e.isPrimary) move(e.clientX, e.clientY); }, true);
  // (While it is open the finger is its own: the page under it, and a sheet, are not scrolled or dragged by it.)
  document.addEventListener('touchmove', (e) => { if (!on) return; e.stopPropagation(); if (e.cancelable) e.preventDefault(); const p = e.touches[0]; if (p) move(p.clientX, p.clientY); }, { capture: true, passive: false });
  const end = (e: Event) => {
    stop(); if (!on) return; on = false; until = performance.now() + 400;
    const x = over; light(null); if (x && !/cancel/.test(e.type)) { until = 0; x.click(); until = performance.now() + 400; }
  };
  document.addEventListener('touchend', end, true); document.addEventListener('touchcancel', end, true);
  document.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') end(e); }, true); document.addEventListener('pointercancel', stop, true);
  // (The tap a browser makes of a finger let go after a hold is not one; a finger put down since is.)
  document.addEventListener('click', (e) => { if (e.isTrusted && performance.now() < until) { e.preventDefault(); e.stopPropagation(); } }, true);
  // (A long press as the system tells it — TalkBack's too —, the menu key, a right button.)
  document.addEventListener('contextmenu', (e) => {
    if (pc()) return; const el = (e.target as Element).closest?.<HTMLElement>(SEL); if (!el) return; e.preventDefault();
    if (on || document.querySelector('.hold-menu')) return; const key = (e as PointerEvent).pointerType === '' || (e as MouseEvent).detail === 0 && document.activeElement === el; if (from) on = true; open(el, key && !from);
  }, true);
}

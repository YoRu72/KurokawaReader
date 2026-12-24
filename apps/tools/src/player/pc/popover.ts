// A computer's player menus (another player's anchored panels): one open at a time, over the picture beside the
// button that opened it — 56 px in from that side; 150 px up from the bottom (above the control bar) for a bottom
// button, 12 px under a top one, its foot kept above the control bar —, as wide as asked but never past the window (72 px kept), scrolling inside past its
// height. A press outside closes it (and that press does nothing else on the picture); Escape closes it alone, the
// focus back on its button. The bars stay shown while it is open; the tooltips stay hidden. Its words read right to
// left in Arabic; where it sits does not change. Pressing its button again closes it.
import { h } from '../../ui/dom';
import { pushLayer } from '../../ui/backstack';
import type { PlayerApi } from '../core';
import { zoomOf } from '../../ui/zoomOf';

export interface Pop { id: string; el: HTMLElement; anchor: HTMLElement | null; close(): void; place(): void }
export interface PopSpec {
  id: string; label: string; width: number; cls?: string; anchor?: HTMLElement | null;
  /** The panel's insides, drawn into `pop.el`. */ build(pop: Pop): void;
  onClose?(): void;
}
const SIDE = 56; const BOTTOM = 150; const GAP = 12; const EDGE = 24;

let cur: Pop | null = null; let lastDismiss = 0;
/** The menu open now (one of the player's). */
export const openPopId = (): string | null => cur?.id ?? null;
export const closePop = (): void => cur?.close();
/** A press outside a menu closed it just now: the picture under it takes no click. */
export const dismissedJustNow = (ms = 400): boolean => performance.now() - lastDismiss < ms;

/** Opens the menu, or closes it when it is the one open (its button pressed again). */
export function openPop(api: PlayerApi, spec: PopSpec): Pop | null {
  if (cur?.id === spec.id) { cur.close(); return null; }
  cur?.close();
  const anchor = spec.anchor && spec.anchor.isConnected ? spec.anchor : null;
  const el = h('div', { class: `pcx-pop ${spec.cls ?? ''}`, role: 'dialog', 'aria-label': spec.label, dir: document.documentElement.dir || 'ltr', 'data-pop': spec.id });
  const offs: (() => void)[] = []; let gone = false;
  offs.push(pushLayer({ kind: 'menu', name: `player ${spec.id}`, back: () => { close(true); return true; }, on: () => el.isConnected }));
  const place = () => {
    // (In the menu's own CSS px: the window's measures divided by its zoom — the interface size, pcwide.css.)
    const z = zoomOf(el); const vw = window.innerWidth / z, vh = window.innerHeight / z; const q = anchor?.getBoundingClientRect();
    const r = q && { left: q.left / z, top: q.top / z, width: q.width / z, height: q.height / z, bottom: q.bottom / z };
    const right = !r || r.left + r.width / 2 >= vw / 2; const top = !!r && r.top + r.height / 2 < vh / 2;
    Object.assign(el.style, { width: `${Math.min(spec.width, vw - 72)}px`, left: right ? '' : `${SIDE}px`, right: right ? `${SIDE}px` : '' });
    if (top) { const y = Math.round(r!.bottom + GAP); Object.assign(el.style, { top: `${y}px`, bottom: '', maxHeight: `${Math.max(240, vh - y - BOTTOM)}px` }); }
    else { const b = Math.max(BOTTOM, r ? Math.round(vh - r.top + GAP) : BOTTOM); Object.assign(el.style, { top: '', bottom: `${b}px`, maxHeight: `${vh - b - EDGE}px` }); }
  };
  const close = (refocus = false) => {
    if (gone) return; gone = true; el.remove(); offs.splice(0).forEach((f) => f()); if (cur === pop) cur = null;
    if (anchor) { anchor.setAttribute('aria-expanded', 'false'); anchor.classList.remove('open'); if (refocus) anchor.focus(); }
    api.holdChrome(false); spec.onClose?.();
  };
  const pop: Pop = { id: spec.id, el, anchor, close: () => close(), place };
  cur = pop;
  spec.build(pop); api.root.append(el); place();
  if (anchor) { anchor.setAttribute('aria-expanded', 'true'); anchor.classList.add('open'); }
  api.holdChrome(true);
  // (Opened from the keyboard: the focus goes in.)
  if (anchor && document.activeElement === anchor) (el.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"], input, button'))?.focus();
  const onDown = (e: PointerEvent) => { const n = e.target as Node; if (el.contains(n) || anchor?.contains(n)) return; lastDismiss = performance.now(); close(); };
  // (Escape caught first and stopped: closing the menu never also leaves the player.)
  const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); close(true); };
  const onResize = () => { if (!api.root.isConnected) close(); else place(); };
  window.addEventListener('pointerdown', onDown, true); window.addEventListener('keydown', onKey, true); window.addEventListener('resize', onResize);
  offs.push(() => window.removeEventListener('pointerdown', onDown, true), () => window.removeEventListener('keydown', onKey, true), () => window.removeEventListener('resize', onResize));
  return pop;
}

/** A panel section's heading: its title in small capitals, and what goes at its end (key caps, a count). */
export const popHead = (title: string, end?: Node | null): HTMLElement => h('div', { class: 'pcx-pop-head' }, h('span', { class: 'pcx-pop-title', dir: 'auto' }, title), end ?? null);

// Tiny DOM helpers — no framework, so the bundle stays small and offline-friendly. This part is what the first screen
// draws with; sheets and the rest are ui/domMore.ts. Everybody imports both from ui/dom.ts.
import { PATHS } from './icons';
import { iconsDone, loadIcons } from './iconLoad';
import { standing } from './over';

type Child = Node | string | number | null | undefined | false | Child[];

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, unknown> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) { if (sv === undefined || sv === null) continue; if (sk.startsWith('--')) el.style.setProperty(sk, String(sv)); else (el.style as unknown as Record<string, unknown>)[sk] = sv; } }  // (custom properties need setProperty)
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** An inline SVG icon (Lucide-style strokes) by name: ui/icons.ts. */
// (Each parsed once and copied from then on: a list of a hundred rows has five hundred of them, and reading their markup
// anew each time was the longest part of drawing any screen.)
const iconsMade = new Map<string, Node>();
export function icon(name: keyof typeof PATHS | string): SVGElement {
  const had = iconsMade.get(name); if (had) return had.cloneNode(true) as SVGElement;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = PATHS[name];
  // (A name not in the start's part of the table: drawn once the rest is here — i18n loadRest fetches it before any
  // other screen's code runs, so only a name made up at run time on the first screen ever waits.)
  if (p !== undefined || iconsDone()) { svg.innerHTML = p ?? PATHS.more; iconsMade.set(name, svg.cloneNode?.(true)); }
  else void loadIcons().then(() => { svg.innerHTML = PATHS[name] ?? PATHS.more; });
  return svg;
}

/** One ResizeObserver for the whole page (a new one per row or menu piled up, one for every render): each element keeps
 *  its own callback in a weak map, so nothing is held once the element is gone. Returns false where there is no ResizeObserver. */
// (An element taken out of the page is let go — a closed sheet's body, a view's row — else the observer keeps it alive;
// one put back on a later page change is watched again, as ui/homeRows.ts does. Not before it was ever in the page.)
const roFns = new WeakMap<Element, (fresh: boolean) => void>(); let sharedRo: ResizeObserver | null = null;
const roShown = new WeakSet<Element>(); let roParked: WeakRef<Element>[] = [];
// (Listened to only while something waits to be watched again: no page-wide listener otherwise.)
let roHashOn = false;
const roHash = () => window.setTimeout(() => { roParked = roParked.filter((r) => { const x = r.deref(); if (!x) return false; if (!x.isConnected) return true; sharedRo?.observe(x); return false; }); if (!roParked.length && roHashOn) { roHashOn = false; window.removeEventListener('hashchange', roHash); } }, 0);
export function watchSize(el: Element, fn: (fresh: boolean) => void): boolean {
  if (typeof ResizeObserver === 'undefined') return false;
  if (!sharedRo) {
    sharedRo = new ResizeObserver((es) => { for (const e of es) {
      if (e.target.isConnected) { const fresh = !roShown.has(e.target); roShown.add(e.target); roFns.get(e.target)?.(fresh); }
      else if (roShown.has(e.target)) { sharedRo!.unobserve(e.target); roShown.delete(e.target); if (roParked.length > 64) roParked = roParked.filter((r) => r.deref()); roParked.push(new WeakRef(e.target)); if (!roHashOn) { roHashOn = true; window.addEventListener('hashchange', roHash); } }
    } });
  }
  roFns.set(el, fn); sharedRo.observe(el); return true;
}
/** No longer watched (a sheet closed): the observer lets the element go. */
export function unwatchSize(el: Element): void { roFns.delete(el); sharedRo?.unobserve(el); }

/** A sideways row of chips that fades where it is cut (left and right as drawn, so a right-to-left page is the same),
 *  and brings the chosen chip (`.on`) to the middle. Safe to call again after the row's children change. */
export function fadeEdges(bar: HTMLElement): void {
  bar.classList.add('pick-fade');
  const upd = () => { const max = bar.scrollWidth - bar.clientWidth; const x = bar.scrollLeft; const rtl = getComputedStyle(bar).direction === 'rtl';
    const left = max > 1 && (rtl ? -x < max - 1 : x > 1); const right = max > 1 && (rtl ? x < -1 : x < max - 1);
    bar.classList.toggle('cut-l', left); bar.classList.toggle('cut-r', right); };
  if (!(bar as HTMLElement & { _fade?: boolean })._fade) { (bar as HTMLElement & { _fade?: boolean })._fade = true; bar.addEventListener('scroll', upd, { passive: true });
    // (Out of the page a row forgets where it was scrolled: a phone's line put back when it has a width again.)
    let was = 0; watchSize(bar, (fresh) => { const w = bar.clientWidth; if (w && (fresh || !was) && bar.classList.contains('one-line')) toChosen(); else upd(); was = w; }); }
  requestAnimationFrame(toChosen);
  function toChosen(): void { const on = bar.querySelector<HTMLElement>('.chip.on, .chip[aria-selected="true"]');
    // (Only when it is cut: a line that already shows its choice keeps its first button at the edge.)
    const a = on?.getBoundingClientRect(); const b = bar.getBoundingClientRect();
    if (a && (a.left < b.left + 24 || a.right > b.right - 24)) { bar.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2); }
    upd(); }
}

export function iconButton(name: string, label: string, onClick?: (e: MouseEvent) => void, opts: { pressed?: boolean; text?: boolean } = {}): HTMLButtonElement {
  const b = h('button', { class: 'icon-btn' + (opts.text ? ' has-label' : ''), type: 'button', title: label, 'aria-label': label, 'data-icon': name }, icon(name), opts.text ? h('span', null, label) : null);
  if (opts.pressed !== undefined) b.setAttribute('aria-pressed', String(opts.pressed));
  if (onClick) b.addEventListener('click', onClick);
  // A mouse click must not leave the button focused, or Enter/Space would fire it again later.
  b.addEventListener('click', (e) => { if (e.detail) b.blur(); });
  return b;
}

let toastTimer: number | undefined;
export function toast(msg: string, kind: 'info' | 'error' = 'info', ms = 2200, action?: { label: string; run: () => void }): void {
  // (undo-redo) A snackbar offering Undo (ui/undo.ts's, or any with an action such as Appearance's) is not dropped by a
  // plain message: the message shows above it, the Undo still in reach, each gone at its own time.
  document.querySelectorAll(action ? '.toast:not(.undo-snack)' : '.toast:not(.undo-snack):not(.with-action)').forEach((t) => t.remove());
  // (With an action — «Show» —: a button in it, and it can be touched.)
  const el = h('div', { class: 'toast' + (kind === 'error' ? ' error' : '') + (action ? ' with-action' : ''), role: 'status' }, h('span', null, msg),
    action ? h('button', { type: 'button', class: 'toast-act', onclick: () => { el.remove(); action.run(); } }, action.label) : null);
  placeToast(el);
  document.body.appendChild(el);
  toastTimer = window.setTimeout(() => el.remove(), ms);   // (undo-redo: each its own time, so a message never cuts an Undo short)
}
/** Where a snackbar sits: above the player's bar, or Capture's selection / save bar, while it shows. */
export function placeToast(el: HTMLElement): void {
  void import('./toastPlace').then((m) => m.keepClear(el)).catch(() => undefined);
  // (Over the player: placed just above its control bar, never on top of the controls, a computer's and a phone's.)
  const bar = document.querySelector<HTMLElement>('.kt-player .kt-bottom'); const r = bar?.getBoundingClientRect();
  if (bar && r && r.height > 0) {
    // (A phone: over the end card too — the next episode —, not on its buttons.)
    const c = document.querySelector('.kt-player .kt-next')?.getBoundingClientRect(); const mid = window.innerWidth / 2; const top = c && c.height > 0 && c.left < mid && c.right > mid ? Math.min(r.top, c.top) : r.top;
    el.style.bottom = `${Math.max(16, Math.round(window.innerHeight - top + 12))}px`;
  }
  // (C26: above the mini player's bar while it shows.)
  else if (document.querySelector('.kt-minibar')) { const q = document.querySelector<HTMLElement>('.kt-minibar')!.getBoundingClientRect(); if (q.height > 0) el.style.bottom = `${Math.round(window.innerHeight - q.top + 12)}px`; }
  // (Tools 0.25.1, Capture: above a selection's bar or the results' save bar held along the bottom — never over their buttons.)
  // (Kept so while it shows: a bar that comes or goes under it moves it.)
  else if (document.querySelector('.cap-view')) {
    const place = () => { let top = Infinity; for (const b of document.querySelectorAll<HTMLElement>('.cap-view .cap-selbar, .cap-view .cap-res-savebar')) { const q = b.getBoundingClientRect(); if (q.height > 0 && q.top > window.innerHeight / 2 && q.top < window.innerHeight) top = Math.min(top, q.top); }
      const want = top === Infinity ? '' : `${Math.round(window.innerHeight - top + 12)}px`; if (el.style.bottom !== want) { if (want) el.style.bottom = want; else el.style.removeProperty('bottom'); } };
    place(); const tick = window.setInterval(() => { if (!el.isConnected) { clearInterval(tick); return; } place(); }, 250);
  }
}

/** Every open sheet closed the proper way (its listeners let go), not merely pulled out of the page. */
export function closeSheets(): void {
  document.querySelectorAll<HTMLElement & { __close?: () => void }>('.sheet').forEach((s) => { if (s.__close) s.__close(); else s.remove(); });
  document.querySelectorAll('.sheet-scrim').forEach((s) => s.remove()); standing();
}
export function debounce<T extends (...a: never[]) => void>(fn: T, ms: number): T {
  let t: number | undefined;
  return ((...args: never[]) => { window.clearTimeout(t); t = window.setTimeout(() => fn(...args), ms); }) as T;
}
/** An event's own button is the event's only while it is handled: kept, for a menu that opens once its code is there. */
export const keepEvent = (e?: Event): void => { if (e) Object.defineProperty(e, 'currentTarget', { value: e.currentTarget }); };

// Tiny DOM helpers — no framework, so the bundle stays small and offline-friendly.
import { dragToClose } from './gestures';
import { edgeBelow } from './scrollEdge';
import { pushLayer } from './backstack';
import { PATHS } from './icons';
import { iconsDone, loadIcons } from './iconLoad';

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

/** Puts `kids` in `parent` keeping what is already painted: a child with the same `data-key` and the same content stays
 *  the very node it was (its picture is not loaded again); one whose content changed is swapped for the new node, which
 *  takes over its loaded pictures. Only the nodes that move are touched. */
export function patchKids(parent: Element, kids: Element[]): void {
  const old = new Map<string, Element>();
  for (const c of parent.children) { const k = c.getAttribute('data-key'); if (k !== null && !old.has(k)) old.set(k, c); }
  const next = kids.map((n) => {
    const k = n.getAttribute('data-key'); const o = k !== null ? old.get(k) : undefined; if (!o) return n; old.delete(k!);
    const pics = new Map<string, HTMLImageElement>(); o.querySelectorAll('img').forEach((i) => { if (i.complete && i.naturalWidth) pics.set(i.getAttribute('src') ?? '', i); });
    const same = [...n.querySelectorAll('img')].map((i) => { const p = pics.get(i.getAttribute('src') ?? ''); if (p) { pics.delete(i.getAttribute('src') ?? ''); i.className = p.className; } return [i, p] as const; });
    if (o.isEqualNode(n)) return o;
    for (const [i, p] of same) if (p) i.replaceWith(p);
    return n;
  });
  // (Nothing kept — placeholders, another list: put in at once.)
  if (!next.some((n) => n.parentElement === parent)) { parent.replaceChildren(...next); return; }
  next.forEach((n, i) => { const at = parent.children[i]; if (at !== n) parent.insertBefore(n, at ?? null); });
  while (parent.children.length > next.length) parent.lastElementChild!.remove();
}

/** A picture that fades in once it has loaded (its box is laid out before, so nothing moves). */
export const fadeIn = (e: Event): void => { (e.target as HTMLElement).classList.add('in'); };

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
function watchSize(el: Element, fn: (fresh: boolean) => void): boolean {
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
function unwatchSize(el: Element): void { roFns.delete(el); sharedRo?.unobserve(el); }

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

/** A long description folded to three lines with «More» (labels given by the caller): returns the text and its button,
 *  the button shown only when the text really is cut (it follows the width, so a phone and a computer each decide). */
export function clampable(el: HTMLElement, more: string, less: string, lines = 3): HTMLElement[] {
  el.classList.add('clamp'); el.style.setProperty('--clamp', String(lines));
  const btn = h('button', { type: 'button', class: 'clamp-more', hidden: true, 'aria-expanded': 'false' }, more);
  const measure = () => { if (el.classList.contains('open')) return; btn.hidden = !(el.scrollHeight > el.clientHeight + 1); };
  btn.addEventListener('click', () => { const on = el.classList.toggle('open'); btn.textContent = on ? less : more; btn.setAttribute('aria-expanded', String(on)); if (!on) measure(); });
  if (!watchSize(el, measure)) setTimeout(measure, 0);
  return [el, btn];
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

/** A bottom sheet. Returns the body element and a close function. */
/** Every open sheet closed the proper way (its listeners let go), not merely pulled out of the page. */
export function closeSheets(): void {
  document.querySelectorAll<HTMLElement & { __close?: () => void }>('.sheet').forEach((s) => { if (s.__close) s.__close(); else s.remove(); });
  document.querySelectorAll('.sheet-scrim').forEach((s) => s.remove());
}
export function openSheet(title: string, closeLabel: string, opts: { stack?: boolean; /** Told once, however the sheet went (the button, the scrim, Escape, or `close`). */ onClose?: () => void; /** (undo-redo) Asked before any close but closeSheets' (the button, the scrim, Escape, Back, a drag): false keeps it open — unsaved work. */ beforeClose?: () => boolean | Promise<boolean>; /** On a computer: a small menu at this point (the pointer, or the button's corner) instead of a dialog. */ at?: { x: number; y: number } | Event; /** With `at`: that small menu on a phone too (a row's own menu over a sheet — never a second sheet). */ menu?: boolean } = {}): { body: HTMLElement; actions: HTMLElement; close: () => void; el: HTMLElement } {
  // A stacked sheet opens above the current one (choice lists inside a form) instead of replacing it.
  if (!opts.stack) closeSheets();
  const depth = opts.stack ? document.querySelectorAll('.sheet').length : 0;
  const body = h('div', { class: 'sheet-body' });
  const actions = h('div', { class: 'sheet-actions' });
  let restore: (() => void) | null = null;
  // (FULLFIX1: the scroll-edge watchers let go when the sheet closes — a MutationObserver and the size watch were left
  // behind by every sheet opened since UIHUNT2: tests/animbg, bglibrary, scenemix count them.)
  let edgeMo: MutationObserver | null = null;
  let closed = false; const shut = () => { el.remove(); scrim.remove(); unLayer(); edgeMo?.disconnect(); edgeMo = null; unwatchSize(body); unwatchSize(el); window.removeEventListener('keydown', onEsc, true); if (!closed) { closed = true; opts.onClose?.(); restore?.(); } };
  // (undo-redo) With `beforeClose`: asked first; kept open, a sheet dragged half away comes back.
  const close = () => { if (!opts.beforeClose || closed) { shut(); return; } void Promise.resolve(opts.beforeClose()).then((go) => { if (go) shut(); else { el.style.transform = ''; scrim.style.opacity = ''; } }); };
  // Escape closes the top-most sheet (capture phase, so the reader's own shortcuts don't fire underneath).
  const onEsc = (e: KeyboardEvent) => { if (!el.isConnected) { close(); return; } if (e.key !== 'Escape') return; const all = document.querySelectorAll('.sheet'); if (all[all.length - 1] !== el) return; e.preventDefault(); e.stopPropagation(); close(); };
  window.addEventListener('keydown', onEsc, true);
  const head = h('div', { class: 'sheet-head' }, h('h3', null, title), iconButton('close', closeLabel, close));
  const el = h('div', { class: 'sheet' + (depth ? ' stacked' : ''), role: 'dialog', 'aria-label': title, style: depth ? { zIndex: String(70 + depth * 2) } : undefined },
    head, body, actions);
  // (UIHUNT2: text scrolled under the header shows the app's divider under it: ui/scrollEdge.ts.)
  { const edge = () => { edgeBelow(body); for (const c of body.children) if (c instanceof HTMLElement && c.scrollHeight > c.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(c).overflowY)) edgeBelow(c); }; requestAnimationFrame(edge); watchSize(body, edge); edgeMo = new MutationObserver(edge); edgeMo.observe(body, { childList: true, subtree: true }); }
  const scrim = h('div', { class: 'scrim sheet-scrim', style: depth ? { zIndex: String(69 + depth * 2) } : undefined, onclick: close });
  (el as HTMLElement & { __close?: () => void }).__close = shut;
  // (On the back stack: Back closes the newest sheet first, through its own close — its question about unsaved work too.)
  const unLayer = pushLayer({ kind: opts.at ? 'menu' : 'sheet', back: () => { close(); return true; }, on: () => el.isConnected, name: title });
  document.body.append(scrim, el);
  const pc = document.documentElement.classList.contains('pc');
  if (opts.at && !pc && opts.menu) placeMenu(el, scrim, opts.at);
  else if (opts.at && pc) {
    placeMenu(el, scrim, opts.at);
    // (A computer's menu, keys too: its first row takes the focus, ↑/↓ move through its rows, and the focus goes back to
    // what opened it when it closes.)
    const opener = document.activeElement as HTMLElement | null;
    restore = () => { if (opener?.isConnected && !document.querySelector('.sheet')) opener.focus({ preventScroll: true }); };
    const rows = () => [...el.querySelectorAll<HTMLElement>('.sheet-body button, .sheet-body [tabindex]:not([tabindex="-1"]), .sheet-actions button')].filter((x) => x.offsetParent !== null && !(x as HTMLButtonElement).disabled);
    requestAnimationFrame(() => { if (el.isConnected && !el.contains(document.activeElement)) rows()[0]?.focus({ preventScroll: true }); });
    el.addEventListener('keydown', (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const all = rows(); if (!all.length) return; const i = all.indexOf(document.activeElement as HTMLElement); e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); });
  }
  else dragToClose(el, scrim, close);
  return { body, actions, close, el };
}
/** An event's own button is the event's only while it is handled: kept, for a menu that opens once its code is there. */
export const keepEvent = (e?: Event): void => { if (e) Object.defineProperty(e, 'currentTarget', { value: e.currentTarget }); };
/** A sheet as a computer's menu: beside the pointer (or under the button that opened it), kept on the screen. */
function placeMenu(el: HTMLElement, scrim: HTMLElement, at: { x: number; y: number } | Event): void {
  el.classList.add('as-menu'); scrim.classList.add('menu-scrim');
  // (A right-click beside an open menu closes it, as a click does — never the webview's own menu over ours.)
  scrim.addEventListener('contextmenu', (e) => { e.preventDefault(); scrim.click(); });
  // (Where it opens is read now — the button is the event's only while it is handled —; the size once the rows are in,
  // and again when more arrive later.)
  const b = at instanceof Event && at.type !== 'contextmenu' ? (at.currentTarget as HTMLElement | null)?.getBoundingClientRect() : undefined;
  const p = at instanceof Event ? { x: (at as MouseEvent).clientX, y: (at as MouseEvent).clientY } : at;
  const place = () => {
    const w = el.offsetWidth, hh = el.offsetHeight, pad = 8, rtl = document.documentElement.dir === 'rtl';
    // (Right-clicked: from the pointer, toward the reading side; from a button: under it, flush with its outer edge.)
    const x = b ? (rtl ? b.left : b.right - w) : rtl ? p.x - w : p.x; const y = b ? b.bottom + 4 : p.y;
    const top = y + hh + pad > innerHeight ? Math.max(pad, (b ? b.top - 4 : y) - hh) : y;
    Object.assign(el.style, { left: `${Math.max(pad, Math.min(x, innerWidth - w - pad))}px`, top: `${Math.max(pad, Math.min(top, innerHeight - hh - pad))}px` });   // (UIHUNT2: never off the screen, whatever opened it)
  };
  queueMicrotask(place); watchSize(el, place);
}


export function debounce<T extends (...a: never[]) => void>(fn: T, ms: number): T {
  let t: number | undefined;
  return ((...args: never[]) => { window.clearTimeout(t); t = window.setTimeout(() => fn(...args), ms); }) as T;
}

/** Runs fn at most once a frame, with the latest arguments; flush() runs a waiting call now, cancel() drops it. */
export function perFrame<A extends unknown[]>(fn: (...a: A) => void): ((...a: A) => void) & { flush(): void; cancel(): void } {
  let f = 0; let last: A | null = null;
  const run = () => { f = 0; const a = last; last = null; if (a) fn(...a); };
  return Object.assign((...a: A) => { last = a; if (!f) f = requestAnimationFrame(run); }, { flush: () => { if (f) { cancelAnimationFrame(f); run(); } }, cancel: () => { if (f) cancelAnimationFrame(f); f = 0; last = null; } });
}

export function throttle<T extends (...a: never[]) => void>(fn: T, ms: number): T {
  let last = 0; let t: number | undefined;
  return ((...args: never[]) => {
    const now = Date.now();
    const run = () => { last = now; fn(...args); };
    if (now - last >= ms) run();
    else { window.clearTimeout(t); t = window.setTimeout(run, ms - (now - last)); }
  }) as T;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Deterministic warm palette for generated covers. */
export function coverColors(seed: string): [string, string] {
  let hsh = 0;
  for (const ch of seed) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hsh % 360;
  return [`hsl(${hue} 28% 30%)`, `hsl(${(hue + 40) % 360} 32% 18%)`];
}

/** An M3 choice sheet (radio list) used in place of native <select> menus. */
export function pickSheet<T extends string>(title: string, options: [T, string, string?][], value: T, onPick: (v: T) => void, closeLabel = 'Close', at?: Event): void {
  const sh = openSheet(title, closeLabel, { stack: true, at });
  sh.body.style.fontFamily = 'var(--font-ui)';
  sh.body.append(h('div', { class: 'dest-list' }, ...options.map(([id, label, ic]) => h('label', { class: 'dest-row' + (id === value ? ' on' : '') },
    h('input', { type: 'radio', name: 'kr-pick', checked: id === value, onclick: () => { sh.close(); onPick(id); } }),
    ic ? icon(ic) : h('span'), h('span', { class: 'name', dir: 'auto' }, label)))));
}

/** A dropdown-looking button that opens an M3 choice sheet (replaces native <select>). */
export function pickButton<T extends string>(title: string, options: [T, string, string?][], value: T, onChange: (v: T) => void, closeLabel = 'Close'): HTMLButtonElement & { setValue(v: T): void } {
  const label = h('span', { class: 'pick-label', dir: 'auto' }, options.find((o) => o[0] === value)?.[1] ?? String(value));
  const btn = h('button', { type: 'button', class: 'pick-btn', 'aria-haspopup': 'dialog' }, label, icon('chevronDown')) as HTMLButtonElement & { setValue(v: T): void };
  let cur = value;
  btn.setValue = (v: T) => { cur = v; label.textContent = options.find((o) => o[0] === v)?.[1] ?? String(v); };
  // (On a computer a dropdown under the button; on a phone a sheet.)
  btn.addEventListener('click', (e) => pickSheet(title, options, cur, (v) => { btn.setValue(v); onChange(v); btn.dispatchEvent(new Event('change', { bubbles: true })); }, closeLabel, e));
  return btn;
}

/** A long press (half a second held, or a right click) on `el`: `fn` called, and the tap that follows the press
 *  swallowed so the element's own tap does not also run. */
// After a hold: the click on letting go, and a phone's «contextmenu» for the same hold, are the hold's, not new ones —
// dropped wherever they land, since what the hold did (a selection, a menu) often redraws the very element held.
let heldAt = 0; let heldUp = false;
function swallowAfterHold(): void {
  if ((swallowAfterHold as { on?: boolean }).on) return; (swallowAfterHold as { on?: boolean }).on = true;
  const recent = () => heldAt && performance.now() - heldAt < 1500;
  document.addEventListener('pointerup', () => { if (recent()) heldUp = true; }, true);
  document.addEventListener('click', (e) => { if (recent() && heldUp) { e.stopPropagation(); e.preventDefault(); heldAt = 0; heldUp = false; } }, true);
  document.addEventListener('contextmenu', (e) => { if (recent() && !heldUp) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('pointerdown', () => { heldAt = 0; heldUp = false; }, true);
}

export function onLongPress(el: HTMLElement, fn: (e: Event) => void): void {
  // (One hold, one call: the timer's end or a «contextmenu», whichever comes first. A mouse's right-click, with no
  // hold before it, is a call of its own.)
  swallowAfterHold();
  let timer = 0; let x = 0, y = 0;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const fire = (e: Event) => { cancel(); heldAt = performance.now(); heldUp = false; fn(e); };
  el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; x = e.clientX; y = e.clientY; cancel(); timer = window.setTimeout(() => { try { navigator.vibrate?.(12); } catch { /* none */ } fire(e); }, 500); });
  el.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(ev, cancel);
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); fire(e); });
}

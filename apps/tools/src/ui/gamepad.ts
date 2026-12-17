// A game controller in the app (loaded the first time one is used, or at start in TV mode): the pads read with the
// browser's Gamepad API about sixty times a second while one is connected, each press turned into a move of the focus
// (screen geometry: right is right in Arabic too), a click, Back, a place — or, in the player, one of the player's
// actions as its key would (the reader's keys, player/keyTable.ts). A held direction repeats after a pause. A toast
// says when a controller connects. TV mode's remote: its arrow keys move the focus the same way where a page has no
// arrows of its own. What each button does: ui/padMap.ts.
import { h } from './dom';
import { t } from '../i18n';
import * as M from './padMap';
import { pageNow, focusSearch } from './pcKeys';
import { goBack } from './backnav';
import { keysOf, loadKeys } from '../player/keyTable';
import { isTextField, openKeyboard, closeKeyboard, keyboardButton, keyboardEl } from './padKeyboard';
import { cursorFrame, cursorClick, cursorShown, hideCursor, stopCursor } from './padCursor';

const root = document.documentElement;
const shown = (e: Element): boolean => { if (!e.getClientRects().length) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
const last = <T>(xs: T[]): T | undefined => xs[xs.length - 1];
const FOCUSABLE = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), [role=button], [role=option], [role=menuitem], [role=tab]';
const POPS = '.sheet, .pcx-pop, .pcx-epd, .pcx-sw, .kt-lyed, .pcx-ls, .pcx-sb-wrap, [role=menu], .pad-kbd';

/** The player when it is in front with nothing open over it (its buttons then run its actions). */
function playerInFront(): HTMLElement | null {
  const p = document.querySelector<HTMLElement>('.player-view'); if (!p || !shown(p)) return null;
  return [...document.querySelectorAll(POPS)].some(shown) ? null : p;
}
/** Where the focus may go: the menu or sheet on top, else the player, else the page and the places. */
function scope(): HTMLElement[] {
  const pop = last([...document.querySelectorAll<HTMLElement>(POPS)].filter(shown)); if (pop) return [pop];
  const p = document.querySelector<HTMLElement>('.player-view'); if (p && shown(p)) return [p];
  const out: HTMLElement[] = []; const page = pageNow(); if (page) out.push(page);
  const nav = document.querySelector<HTMLElement>('.nav-rail, .bottom-nav'); if (nav) out.push(nav);
  return out.length ? out : [document.body];
}
function focusables(roots: HTMLElement[]): HTMLElement[] {
  return roots.flatMap((r) => [...r.querySelectorAll<HTMLElement>(FOCUSABLE)]).filter((e) => {
    if ((e as HTMLButtonElement).disabled || e.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const b = e.getBoundingClientRect(); return b.width > 2 && b.height > 2 && shown(e);
  });
}
const box = (e: Element): M.Box => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
function current(roots: HTMLElement[]): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null;
  return a && a !== document.body && roots.some((r) => r.contains(a)) && shown(a) ? a : null;
}
function focusEl(e: HTMLElement): void {
  root.classList.add('pad-nav'); e.focus({ preventScroll: true });
  e.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
/** Nothing focused yet: the first card on screen, else the first control on screen (reading order). */
function focusFirst(roots: HTMLElement[]): void {
  const all = focusables(roots); const vh = innerHeight; const on = all.filter((e) => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < vh; });
  const pick = on.find((e) => e.matches('.kc')) ?? on.find((e) => !e.closest('.nav-rail, .bottom-nav')) ?? on[0] ?? all[0];
  if (pick) focusEl(pick);
}
const typingIn = (e: Element | null): boolean => !!e && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|file|color)$/i.test((e as HTMLInputElement).type)) || (e as HTMLElement).isContentEditable);

function move(dir: M.Dir): void {
  const roots = scope(); const a = current(roots); if (!a) { focusFirst(roots); return; }
  root.classList.add('pad-nav');
  // (A slider: left and right change it, by its step, mirrored in Arabic as the slider is.)
  if (a instanceof HTMLInputElement && a.type === 'range' && (dir === 'left' || dir === 'right')) {
    const rtl = getComputedStyle(a).direction === 'rtl'; const up = (dir === 'right') !== rtl;
    if (up) a.stepUp(); else a.stepDown(); a.dispatchEvent(new Event('input', { bubbles: true })); a.dispatchEvent(new Event('change', { bubbles: true })); return;
  }
  const list = focusables(roots).filter((e) => e !== a && !e.contains(a) && !a.contains(e));
  const i = M.pickNext(box(a), list.map(box), dir);
  if (i >= 0) { focusEl(list[i]); return; }
  // (Nothing further that way: the page scrolled, for the text below the last control.)
  if (dir === 'up' || dir === 'down') { const sc = a.closest<HTMLElement>('.view-body, .sheet-body, .sheet') ?? document.scrollingElement; sc?.scrollBy({ top: (dir === 'down' ? 1 : -1) * innerHeight * 0.4 }); }
}
function tab(step: 1 | -1): void {
  const items = [...document.querySelectorAll<HTMLElement>('.nav-rail [data-dest], .bottom-nav [data-dest]')].filter(shown); if (!items.length) return;
  const i = items.findIndex((e) => e.classList.contains('active')); items[((i < 0 ? 0 : i + step) + items.length) % items.length].click();
}
/** One browsing action (a button, a stick, a remote's key). */
export function navAction(a: M.NavAction): void {
  switch (a) {
    case 'up': case 'down': case 'left': case 'right': move(a); return;
    case 'select': {
      const roots = scope(); const el = current(roots); if (!el) { focusFirst(roots); return; }
      // (A text field: the controller's keyboard, to type in it.)
      if (isTextField(el)) { openKeyboard(el); return; } if (typingIn(el)) { el.focus(); return; } el.click(); return;
    }
    case 'back': { if (keyboardButton('close')) return; const a = document.activeElement as HTMLElement | null; if (typingIn(a)) { a!.blur(); return; } goBack(); return; }
    case 'home': document.querySelector<HTMLElement>('.nav-rail [data-dest], .bottom-nav [data-dest]')?.click(); return;
    case 'prevTab': tab(-1); return;
    case 'nextTab': tab(1); return;
    case 'search': focusSearch(); return;
    case 'options': {
      const el = current(scope()); if (!el) return; const b = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }));
    }
  }
}
/** The player's bars showing (they come up with any press of the controller: kt:padactivity, player/chromeVis.ts). */
const controlsUp = (p: HTMLElement): boolean => !p.classList.contains('hide-ui') && !p.classList.contains('locked');
/** One player action, as its first key would run it (`close`: Back). */
export function playerAction(act: string, repeat = false): void {
  const p = playerInFront(); if (!p || !act) return;
  if (act === 'close') { if (!repeat) goBack(); return; }
  // (A skip button showing: the play button presses it, as a TV remote's OK does on other players.)
  const skip = p.querySelector<HTMLElement>('.kt-skipseg:not([hidden])');
  if ((act === 'playPause' || act === 'skipSegment') && skip && shown(skip)) { if (!repeat) skip.click(); return; }
  const combo = keysOf(loadKeys())[act]?.[0]; if (!combo) return;
  const k = M.comboKey(combo); const target = (document.activeElement && document.activeElement !== document.body ? document.activeElement : p);
  const init = { ...k, bubbles: true, cancelable: true, repeat };
  target.dispatchEvent(new KeyboardEvent('keydown', init)); target.dispatchEvent(new KeyboardEvent('keyup', { ...init, repeat: false }));
}

/* ---- the pads ---- */
let prefs = M.loadPad(); let running = false; let raf = 0; let names = '';
const pressed = new Map<string, boolean>(); const axisWas = new Map<string, 'neg' | 'pos' | null>();
const repeats = new Map<string, { delay: number; every: number }>();
function stopRepeat(id: string): void { const r = repeats.get(id); if (!r) return; window.clearTimeout(r.delay); window.clearInterval(r.every); repeats.delete(id); }
function startRepeat(id: string, fire: (repeat: boolean) => void): void {
  stopRepeat(id); fire(false);
  const r = { delay: 0, every: 0 }; r.delay = window.setTimeout(() => { r.every = window.setInterval(() => fire(true), Math.max(40, prefs.repeatMs)); }, prefs.delayMs); repeats.set(id, r);
}
/** (`pad`: which controller — a repeat is that pad's, so another pad's release never stops it, nor leaves it running.) */
function onButton(b: M.PadButton, down: boolean, pad = 0): void {
  const id = `b:${pad}:${b}`; if (!down) { stopRepeat(id); return; }
  // (The on-screen keyboard open: X erases, Y a space, B closes it; the D-pad and A move over it and type.)
  if (keyboardEl() && (b === 'west' ? keyboardButton('erase') : b === 'north' ? keyboardButton('space') : false)) return;
  const pl = playerInFront();
  if (pl) {
    // (The bars showing, as before this press: the D-pad moves over the player's controls and A presses the focused one —
    // A only once the D-pad has put the focus on one, else it stays play/pause. Then the bars come up, or stay.)
    const up = controlsUp(pl); window.dispatchEvent(new Event('kt:padactivity'));
    const onControl = current([pl]) !== null && document.documentElement.classList.contains('pad-nav');
    if (up && M.NAV_WHEN_CONTROLS_UP.has(b) && (b !== 'south' || onControl)) { const nav = M.NAV_BUTTON[b]!; if (M.NAV_REPEATABLE.has(b)) startRepeat(id, () => navAction(nav)); else navAction(nav); return; }
  }
  if (b === 'south' && !pl && cursorClick(prefs)) return;
  if (pl) { const act = M.playerActionOf(b, prefs); if (!act) return; if (M.PLAYER_REPEATABLE.has(act)) startRepeat(id, (r) => playerAction(act, r)); else playerAction(act); return; }
  const nav = M.NAV_BUTTON[b]; if (!nav) return;
  if (M.NAV_REPEATABLE.has(b)) startRepeat(id, () => navAction(nav)); else navAction(nav);
}
function onAxis(ax: M.PadAxis, dir: 'neg' | 'pos' | null, pad = 0): void {
  const id = `a:${pad}:${ax}`; stopRepeat(id); if (!dir) return;
  // (The pointer showing: the left stick's up and down scroll under it — padCursor.ts —, not the focus.)
  if (ax === 'ly' && !playerInFront() && cursorShown(prefs)) return;
  const pl = playerInFront(); if (pl) window.dispatchEvent(new Event('kt:padactivity'));
  if (pl && !(controlsUp(pl) && (ax === 'lx' || ax === 'ly'))) { const act = M.PLAYER_AXIS[ax]?.[dir]; if (act) startRepeat(id, (r) => playerAction(act, r)); return; }
  const nav = M.NAV_AXIS[ax]?.[dir]; if (nav) startRepeat(id, () => navAction(nav));
}
const readPads = (): Gamepad[] => { try { return [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g && g.connected && M.isLikelyGamepad(g)); } catch { return []; } };
/** The controllers connected now, by the names the system gives them. */
export const padNames = (): string[] => readPads().map((g) => g.id);
function poll(): void {
  raf = 0; if (!running) return;
  const pads = readPads(); const allowed = prefs.background || document.hasFocus();
  for (const pad of pads) {
    pad.buttons.forEach((btn, i) => {
      const b = M.STANDARD_BUTTONS[i]; if (!b) return; const key = `${pad.index}:${b}`; const down = btn.pressed || btn.value >= M.PRESS_THRESHOLD;
      if ((pressed.get(key) ?? false) === down) return; pressed.set(key, down); if (allowed || !down) onButton(b, down, pad.index);
    });
    if (allowed) cursorFrame(pad.axes[2] ?? 0, pad.axes[3] ?? 0, pad.axes[1] ?? 0, prefs, !!document.querySelector('.player-view') && !!playerInFront());
    pad.axes.forEach((v, i) => {
      const ax = M.STANDARD_AXES[i]; if (!ax) return; const key = `${pad.index}:${ax}`; const dir = M.axisDir(v, prefs.deadzone);
      if ((axisWas.get(key) ?? null) === dir) return; axisWas.set(key, dir); if (allowed || !dir) onAxis(ax, dir, pad.index);
    });
  }
  // (A pad gone — unplugged, its battery out — while a button or stick was held: its release, and its state dropped.)
  const here = new Set(pads.map((p) => String(p.index)));
  for (const m of [pressed, axisWas] as Map<string, unknown>[]) for (const key of [...m.keys()]) { const [ix] = key.split(':'); if (!here.has(ix)) m.delete(key); }
  for (const id of [...repeats.keys()]) if (!here.has(id.split(':')[1])) stopRepeat(id);
  const now = pads.map((p) => p.id).join('\n'); if (now !== names) { names = now; window.dispatchEvent(new Event('kt:pads')); }
  if (pads.length) raf = requestAnimationFrame(poll);
  else { for (const id of [...repeats.keys()]) stopRepeat(id); pressed.clear(); axisWas.clear(); }
}
const kick = (): void => { if (running && !raf) raf = requestAnimationFrame(poll); };

/** The toast when a controller connects: its make and «ready». */
function toastPad(name: string): void {
  const kind = M.padKind(name);
  const pad = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 92" aria-hidden="true"><path d="M64 15C41 15 35 17 29 23 21 31 9 52 8 66c-2 13 8 18 19 14 10-3 18-13 28-15 6-1 13-1 19 0 10 2 18 12 28 15 11 4 21-1 19-14-1-14-13-35-21-43-6-6-12-8-36-8Z" class="pt-body"/><circle cx="43" cy="44" r="8" class="pt-k"/><circle cx="78" cy="60" r="8" class="pt-k"/><rect x="36" y="58" width="16" height="6" rx="2" class="pt-k"/><rect x="41" y="53" width="6" height="16" rx="2" class="pt-k"/><circle cx="92" cy="33" r="3.6" class="pt-k"/><circle cx="101" cy="42" r="3.6" class="pt-k"/><circle cx="83" cy="42" r="3.6" class="pt-k"/><circle cx="92" cy="51" r="3.6" class="pt-k"/><circle cx="64" cy="34" r="5" class="pt-a"/></svg>', 'image/svg+xml').documentElement;
  document.querySelector('.pad-toast')?.remove();
  const el = h('div', { class: 'pad-toast', role: 'status', 'aria-live': 'polite', 'data-kind': kind }, document.importNode(pad, true),
    h('div', { class: 'pad-toast-text' }, h('b', null, t(kind === 'xbox' ? 'padConnectedXbox' : kind === 'ps' ? 'padConnectedPs' : 'padConnected')), h('span', null, t('padReady'))));
  document.body.append(el); requestAnimationFrame(() => el.classList.add('in'));
  window.setTimeout(() => { el.classList.remove('in'); window.setTimeout(() => el.remove(), 400); }, 3000);
}
const unPad = (): void => { root.classList.remove('pad-nav'); hideCursor(); };
let wired = false;
/** Started (once a controller is used, or at start in TV mode); `e`: the connection that loaded this, for its toast. */
export function startGamepad(e?: GamepadEvent): void {
  prefs = M.loadPad(); startTvKeys();
  if (!wired) {
    wired = true;
    window.addEventListener('gamepadconnected', (ev) => { if (!prefs.on || !M.isLikelyGamepad((ev as GamepadEvent).gamepad)) return; toastPad((ev as GamepadEvent).gamepad.id); kick(); window.dispatchEvent(new Event('kt:pads')); });
    window.addEventListener('gamepaddisconnected', () => window.dispatchEvent(new Event('kt:pads')));
    window.addEventListener('focus', kick);
    // (The mouse or a finger again: the controller's focus ring goes.)
    for (const ev of ['pointerdown', 'mousemove', 'touchstart'] as const) window.addEventListener(ev, (e) => { if (e.isTrusted) unPad(); }, { passive: true });
    window.addEventListener('keydown', (e) => { if (e.isTrusted) hideCursor(); }, { capture: true });
  }
  if (!prefs.on) { stopGamepad(); return; }
  running = true; root.dataset.pad = 'on';
  if (e?.gamepad && M.isLikelyGamepad(e.gamepad)) toastPad(e.gamepad.id);
  kick();
}
export function stopGamepad(): void {
  running = false; delete root.dataset.pad; if (raf) cancelAnimationFrame(raf); raf = 0;
  for (const id of [...repeats.keys()]) stopRepeat(id); pressed.clear(); axisWas.clear(); unPad(); stopCursor(); closeKeyboard();
}
/** The settings changed (Settings → Controllers). */
export function padPrefsChanged(): void { prefs = M.loadPad(); if (prefs.on) startGamepad(); else stopGamepad(); }

/* ---- TV mode: the remote's arrows ---- */
let tvKeys = false;
function startTvKeys(): void {
  if (tvKeys) return; tvKeys = true;
  window.addEventListener('keydown', (e) => {
    if (!root.classList.contains('tv-mode') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const dir: M.Dir | undefined = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, M.Dir>)[e.key]; if (!dir) return;
    if (document.querySelector('.player-view') && playerInFront()) return;
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.matches?.('input[type=range], select') || (typingIn(tg) && (dir === 'left' || dir === 'right')))) return;
    e.preventDefault(); navAction(dir);
  });
}

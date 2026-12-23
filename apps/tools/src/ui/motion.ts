// The small movements of the phone app, in one place: what stays slides to its new place when others leave or move
// (`slide`), a row's first cards come in one after another, once (`stagger`), and a number that changes rolls to its new
// digits (`rollNodes`). Each is over in under 300 ms and moves only transform and opacity, so the compositor draws it and
// the page is laid out once, as it would be without it. With reduced motion, or in a WebView without the Web Animations
// API, the change is made and nothing moves. Loaded when first needed: no page waits for it.
import { reducedMotion } from './drag';
import { zoomOf } from './zoomOf';

const EASE = 'cubic-bezier(.2, .7, .2, 1)';
export const canMove = (): boolean => typeof Element.prototype.animate === 'function' && !reducedMotion() && document.visibilityState === 'visible';

/* ---------- rows sliding into place ---------- */
export interface Place { x: number; y: number }
export interface SlideOpts<K = string> {
  /** What names a child across the change (its element may be drawn anew): its data-key, data-id or data-k by default. */ key?: (el: HTMLElement) => K | null | undefined;
  /** The children followed, when they are not `box`'s own. */ items?: () => Iterable<Element>;
  ms?: number;
}
const keyOf = (el: HTMLElement): string | undefined => el.dataset.key ?? el.dataset.id ?? el.dataset.k;
const pending = new WeakMap<HTMLElement, Map<unknown, Place>>(); const moving = new WeakMap<Element, Animation>();
/** How a child gets to its new place: slid from where it was, faded in (it is new, or was far away), or left alone. */
export function moveOf(was: Place | undefined, now: Place, view: { w: number; h: number }): 'none' | 'fade' | Place {
  if (!was) return 'fade';
  const x = was.x - now.x, y = was.y - now.y; if (Math.abs(x) < 1 && Math.abs(y) < 1) return 'none';
  return Math.abs(x) > view.w || Math.abs(y) > view.h ? 'fade' : { x, y };
}
/** Makes `change` to `box`; the children near the screen then slide from where they stood to where they are, and new
 *  ones fade in. One caught still sliding goes on from where it visually is. */
export function slide<K = string>(box: HTMLElement, change: () => void, o: SlideOpts<K> = {}): void {
  if (!box.isConnected || !canMove()) { change(); return; }
  const key = (o.key ?? keyOf) as (el: HTMLElement) => unknown; const items = o.items ?? (() => box.children);
  const near = (r: DOMRect, h: number, w: number) => r.height > 0 && r.bottom > -h * 0.5 && r.top < h * 1.5 && r.right > -w * 0.5 && r.left < w * 1.5;
  // (Two changes before a frame: the places kept are those last seen on the screen.)
  let was = pending.get(box); const fresh = !was;
  if (!was) {
    was = new Map(); let gone = 0; const h = innerHeight, w = innerWidth;
    for (const c of items()) {
      const r = c.getBoundingClientRect(); if (!near(r, h, w)) { if (was.size && ++gone > 4) break; continue; }
      const k = key(c as HTMLElement); if (k != null) was.set(k, { x: r.left, y: r.top }); if (was.size > 60) break;
    }
    pending.set(box, was);
  }
  change();
  if (fresh) requestAnimationFrame(() => {
    const from = pending.get(box); pending.delete(box); if (!from?.size || !box.isConnected) return;
    const h = innerHeight, w = innerWidth; const z = zoomOf(box); const todo: [Element, 'fade' | Place][] = []; let gone = 0;
    // (Read all, then move all: one layout, not one for each.)
    for (const c of items()) moving.get(c)?.cancel();
    for (const c of items()) {
      const r = c.getBoundingClientRect(); if (!near(r, h, w)) { if (todo.length && ++gone > 4) break; continue; }
      const k = key(c as HTMLElement); if (k == null) continue;
      const m = moveOf(from.get(k), { x: r.left, y: r.top }, { w, h }); if (m !== 'none') todo.push([c, m]); if (todo.length > 60) break;
    }
    for (const [c, m] of todo) {
      const a = m === 'fade' ? c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
        : c.animate([{ transform: `translate(${m.x / z}px, ${m.y / z}px)` }, { transform: 'none' }], { duration: o.ms ?? 240, easing: EASE });
      moving.set(c, a); a.onfinish = a.oncancel = () => { if (moving.get(c) === a) moving.delete(c); };
    }
  });
}

/* ---------- a row's first cards ---------- */
export const STAGGER = { max: 8, step: 18, ms: 150 };
/** When each of the first cards starts (ms): the whole row is there within 300 ms. */
export const staggerAt = (i: number): number => Math.min(i, STAGGER.max - 1) * STAGGER.step;
let queue: (() => HTMLElement[])[] = [];
/** The cards in sight of a row just filled come in one after another. Rows filled together are read together. */
export function stagger(row: HTMLElement): void {
  if (!canMove()) return;
  queue.push(() => {
    if (!row.isConnected) return []; const b = row.getBoundingClientRect(); if (!b.height || b.top > innerHeight || b.bottom < 0) return [];
    const first = row.firstElementChild?.getBoundingClientRect(); const n = Math.min(STAGGER.max, first?.width ? Math.ceil(b.width / first.width) + 1 : 1);
    return ([...row.children] as HTMLElement[]).slice(0, n);
  });
  if (queue.length > 1) return;
  requestAnimationFrame(() => {
    const rows = queue.map((f) => f()); queue = [];
    // (Not a `fill` that stays: a page kept and shown again starts nothing over.)
    for (const cards of rows) cards.forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: STAGGER.ms, delay: staggerAt(i), easing: EASE, fill: 'backwards' }));
  });
}

/* ---------- digits that roll ---------- */
const DIGIT = /[0-9٠-٩۰-۹]/; const RUN = /[0-9٠-٩۰-۹][0-9٠-٩۰-۹.,٫٬]*(?:[\s\u00a0]?[%٪])?/;
const valueOf = (run: string): number => { let s = ''; for (const c of run) { const d = '٠١٢٣٤٥٦٧٨٩'.indexOf(c), f = '۰۱۲۳۴۵۶۷۸۹'.indexOf(c); s += d >= 0 ? d : f >= 0 ? f : c === '٫' ? '.' : c === '٬' || c === ',' ? '' : /[0-9.]/.test(c) ? c : ''; } return Number(s); };
export interface Rolled { before: string; run: { ch: string; was?: string }[]; after: string; up: boolean }
/** The number in `text` set against the one in `was`: which of its digits are other than they were, counted from its
 *  units (its last digit) so that 99 → 100 rolls the two that turned. Null when there is no number to roll. */
export function rollOf(text: string, was: string): Rolled | null {
  const m = RUN.exec(text), o = RUN.exec(was); if (!m || !o || m[0] === o[0]) return null;
  const a = valueOf(m[0]), b = valueOf(o[0]); if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const dot = (s: string) => { const i = s.search(/[.٫]/); return i < 0 ? [...s].filter((c) => DIGIT.test(c)).length : [...s.slice(0, i)].filter((c) => DIGIT.test(c)).length; };
  const old = [...o[0]].filter((c) => DIGIT.test(c)); const shift = dot(o[0]) - dot(m[0]); let i = 0;
  const run = [...m[0]].map((ch) => { if (!DIGIT.test(ch)) return { ch }; const p = old[i++ + shift]; return p === ch ? { ch } : { ch, was: p ?? '' }; });
  return { before: text.slice(0, m.index), run, after: text.slice(m.index + m[0].length), up: a >= b };
}
/** `text` as nodes whose changed digits roll in from `was` (styles/motion.css); the plain text when nothing rolls. What
 *  is read, copied or spoken is `text` itself, and the digits keep their left-to-right order in an Arabic line. */
export function rollNodes(text: string, was: string | null | undefined): (Node | string)[] {
  const r = was && canMove() ? rollOf(text, was) : null; if (!r) return [text];
  const box = document.createElement('bdi'); box.dir = 'ltr'; box.className = 'roll' + (r.up ? '' : ' down');
  let plain = ''; const flush = () => { if (plain) box.append(plain); plain = ''; };
  for (const { ch, was: p } of r.run) {
    if (p === undefined) { plain += ch; continue; }
    flush(); const i = document.createElement('i'); i.textContent = ch; const s = document.createElement('span'); if (p) s.dataset.was = p; s.append(i); box.append(s);
  }
  flush(); return [r.before, box, r.after].filter((x) => x !== '');
}

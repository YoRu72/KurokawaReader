// The controller's pointer (browsing, not in the player — the right stick is the volume there): the right stick moves
// it at up to 900 px a second, the element under it gets the hover look (every «:hover» rule of the app copied for
// [data-pad-hover]) and the focus, A clicks there (a text field: the on-screen keyboard), the left stick scrolls what is
// under it. It fades after the stick rests a while (Settings → Controllers & TV), and at once for the mouse, a finger
// or a key. Its look: a dot, a ring, an arrow, or a picture of one's own.
import * as M from './padMap';
import { isTextField, openKeyboard } from './padKeyboard';

const SVG: Record<Exclude<M.CursorStyle, 'custom'>, string> = {
  dot: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="rgba(0,0,0,.62)" stroke-width="3" paint-order="stroke"/>',
  ring: '<circle cx="12" cy="12" r="8" fill="none" stroke="rgba(0,0,0,.62)" stroke-width="5.5"/><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="rgba(0,0,0,.62)" stroke-width="2" paint-order="stroke"/>',
  arrow: '<path d="M12 12 L12 21.43 L14.54 18.97 L16.1 22.33 L17.58 21.68 L16.02 18.4 L19.38 18.15 Z" fill="currentColor" stroke="rgba(0,0,0,.62)" stroke-width="2.6" stroke-linejoin="round" paint-order="stroke"/>',
};
/** The pointer's look as markup (Settings shows the same). */
export function cursorMarkup(style: M.CursorStyle, image: string): string {
  if (style === 'custom' && image) return `<img src="${image.replace(/"/g, '&quot;')}" alt="" draggable="false">`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${SVG[style === 'custom' ? 'dot' : style]}</svg>`;
}

let el: HTMLDivElement | null = null; let drawn = '';
let x = innerWidth / 2; let y = innerHeight / 2; let last = 0; let active = false; let prev = 0;
let path: HTMLElement[] = []; let style: HTMLStyleElement | null = null; let mo: MutationObserver | null = null;

/** Every «:hover» rule, again for [data-pad-hover] (the pointer's hover look). */
function hoverCss(rules: CSSRuleList): string {
  return [...rules].map((r) => {
    if (r instanceof CSSKeyframesRule) return '';
    if (r instanceof CSSStyleRule && r.selectorText.includes(':hover')) return `${r.selectorText.replaceAll(':hover', '[data-pad-hover]')}{${r.style.cssText}${hoverCss(r.cssRules)}}`;
    if (!('cssRules' in r)) return '';
    const inner = hoverCss((r as CSSGroupingRule).cssRules); return inner ? `${r.cssText.slice(0, r.cssText.indexOf('{'))}{${inner}}` : '';
  }).join('');
}
function hoverStyles(): void {
  if (style) return; style = document.createElement('style'); style.dataset.padHover = ''; document.head.append(style);
  let frame = 0;
  const apply = () => { frame = 0; style!.textContent = [...document.styleSheets].filter((s) => s.ownerNode !== style).map((s) => { try { return hoverCss(s.cssRules); } catch { return ''; } }).join(''); };
  apply(); mo = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(apply); }); mo.observe(document.head, { childList: true });
}
function unhover(): void { for (const e of path) e.removeAttribute('data-pad-hover'); path = []; }
function ensure(p: M.PadPrefs): HTMLDivElement {
  if (!el) { el = document.createElement('div'); el.className = 'pad-cursor'; el.setAttribute('aria-hidden', 'true'); document.body.append(el); }
  const want = `${p.cursorStyle}|${p.cursorImage.length}|${p.cursorSize}`;
  if (want !== drawn) { drawn = want; el.innerHTML = cursorMarkup(p.cursorStyle, p.cursorImage); el.style.width = el.style.height = `${p.cursorSize}px`; }
  return el;
}
/** Shown now (moved lately, not hidden by the mouse or a key). */
export const cursorShown = (p: M.PadPrefs): boolean => p.cursor && active && performance.now() - last < p.cursorHideMs;
/** The mouse, a finger or a key: the pointer goes. */
export function hideCursor(): void { if (!active) return; active = false; last = 0; el?.classList.remove('on'); unhover(); }

/** One frame: the right stick moves it; the left stick, while it shows, scrolls what is under it (true: the left
 *  stick was used for that, not for the focus). */
export function cursorFrame(rx: number, ry: number, ly: number, p: M.PadPrefs, inPlayer: boolean): boolean {
  const now = performance.now(); const dt = Math.min((now - (prev || now)) / 1000, 0.05); prev = now;
  if (!p.cursor || inPlayer) { if (active) hideCursor(); return false; }
  const s = M.cursorStep(x, y, rx, ry, p.deadzone, dt, innerWidth, innerHeight);
  if (s.moved) {
    hoverStyles(); const c = ensure(p); x = s.x; y = s.y; active = true; last = now;
    c.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    const hit = document.elementFromPoint(x, y) as HTMLElement | null;
    if (hit !== path[0]) {
      const was = path[0]; unhover(); for (let e = hit; e; e = e.parentElement) path.push(e); for (const e of path) e.setAttribute('data-pad-hover', '');
      was?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: hit })); was?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: hit }));
      hit?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, relatedTarget: was })); hit?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: was }));
    }
    const target = hit?.closest<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (target && document.activeElement !== target) target.focus({ preventScroll: true });
  }
  const on = cursorShown(p); el?.classList.toggle('on', on);
  if (!on) { if (active && now - last >= p.cursorHideMs) unhover(); return false; }
  if (Math.abs(ly) >= p.deadzone) {
    let e = document.elementFromPoint(x, y) as HTMLElement | null;
    while (e && e !== document.body && (!/(auto|scroll)/.test(getComputedStyle(e).overflowY) || e.scrollHeight <= e.clientHeight)) e = e.parentElement;
    (e && e !== document.body ? e : document.scrollingElement)?.scrollBy({ top: ly * 600 * dt });
    return true;
  }
  return false;
}
/** A while the pointer shows: a click where it is (true), a text field there: the keyboard. */
export function cursorClick(p: M.PadPrefs): boolean {
  if (!cursorShown(p)) return false;
  const hit = document.elementFromPoint(x, y); if (!hit) return false;
  if (isTextField(hit)) { hit.focus({ preventScroll: true }); openKeyboard(hit); return true; }
  const c = hit.closest<HTMLElement>('button, a, input, select, textarea, label, [role=button], [role=option], [role=menuitem], [role=tab], [tabindex]');
  (c ?? (hit instanceof HTMLElement ? hit : null))?.click(); last = performance.now(); return true;
}
export function stopCursor(): void { hideCursor(); el?.remove(); el = null; drawn = ''; mo?.disconnect(); mo = null; style?.remove(); style = null; }

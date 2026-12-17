// (S24) A row's long name, cut short by «…», slides into view while the row is pointed at or focused, and back when
// left — at 42 px a second, between 1.2 and 6 s, after 0.35 s; its way follows the reading direction; nothing moves
// when the system asks for less motion. One listener on the list, so rows drawn again need nothing.
const MIN_MS = 1200, MAX_MS = 6000, PX_PER_S = 42;
export const marqueeMs = (px: number): number => Math.min(MAX_MS, Math.max(MIN_MS, Math.round((px / PX_PER_S) * 1000)));

function start(el: HTMLElement): void {
  const over = el.scrollWidth - el.clientWidth; if (over <= 1) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // (Wrapped only while it moves: an inline block would be hidden whole by the «…» at rest.)
  let inner = el.querySelector<HTMLElement>(':scope > .kt-mq');
  if (!inner) { inner = document.createElement('span'); inner.className = 'kt-mq'; inner.append(...el.childNodes); el.append(inner); el.classList.add('kt-mq-on'); }
  const box = inner;
  const rtl = getComputedStyle(el).direction === 'rtl';
  requestAnimationFrame(() => { box.style.transition = `transform ${marqueeMs(over)}ms linear 350ms`; box.style.transform = `translateX(${rtl ? over : -over}px)`; });
}
function stop(el: HTMLElement, row: string): void {
  const inner = el.querySelector<HTMLElement>(':scope > .kt-mq'); if (!inner) return;
  inner.style.transition = 'transform 180ms cubic-bezier(.2,0,0,1)'; inner.style.transform = 'translateX(0)';
  const done = () => { if (inner.parentElement !== el || el.closest(row)?.matches(':hover, :focus-within')) return; el.append(...inner.childNodes); inner.remove(); el.classList.remove('kt-mq-on'); };
  inner.addEventListener('transitionend', done, { once: true }); setTimeout(done, 260);
}
/** Arms every `title` inside the `row`s of `box`. */
export function armMarquee(box: HTMLElement, row: string, title = '.pcx-track-title'): void {
  const find = (e: Event) => (e.target as Element | null)?.closest?.(row)?.querySelector<HTMLElement>(title) ?? null;
  const on = (e: Event) => { const el = find(e); if (el) start(el); };
  const off = (e: Event) => { const el = find(e); const to = (e as PointerEvent | FocusEvent).relatedTarget as Node | null; if (el && !(to && (e.target as Element).closest(row)?.contains(to))) stop(el, row); };
  box.addEventListener('pointerover', on); box.addEventListener('focusin', on); box.addEventListener('pointerout', off); box.addEventListener('focusout', off);
}

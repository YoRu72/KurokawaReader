// A row that comes late (it waits for the shows' lengths) put into a page that is already being read: it never moves what
// the person looks at or points at. Nobody has touched the page yet: at once. Otherwise only where it is out of sight —
// under the window's foot, or above its top, where the browser keeps the place by itself (scroll anchoring) —, and until
// then it waits for the page to be scrolled there.
const HANDS = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart'] as const;

/** From now on: has the person begun to use the page? (Asked when the late row is there; let go of by itself then.) */
export function handsOn(): () => boolean {
  let on = false; const hear = (e: Event): void => { if (e.isTrusted) { on = true; stop(); } };
  const stop = (): void => { for (const k of HANDS) window.removeEventListener(k, hear, true); };
  for (const k of HANDS) window.addEventListener(k, hear, { capture: true, passive: true });
  return () => { stop(); return on; };
}

/** `el` put behind `after` without a jump; `done` once it stands there. */
export function slipIn(after: HTMLElement, el: HTMLElement, touched: boolean, live: () => boolean, done: () => void): void {
  const scroller = ((): HTMLElement | null => { for (let p = after.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p; return null; })();
  // (Where the row will stand: a hidden neighbour has no place of its own, so the next one that is drawn tells it.)
  const place = (): number => { for (let e: Element | null = after; e; e = e.previousElementSibling) { const r = e.getBoundingClientRect(); if (r.height) return r.bottom; } return after.parentElement?.getBoundingClientRect().top ?? 0; };
  const unseen = (): boolean => { const y = place(); const r = scroller?.getBoundingClientRect(); return y <= (r?.top ?? 0) || y >= Math.min(r?.bottom ?? innerHeight, innerHeight); };
  const put = (): void => { after.after(el); done(); };
  if ((!touched && !((scroller?.scrollTop ?? scrollY) > 0)) || unseen()) return put();
  const at: EventTarget = scroller ?? window;
  const look = (): void => { if (!live() || !after.isConnected) { if (!live()) at.removeEventListener('scroll', look); return; } if (unseen()) { at.removeEventListener('scroll', look); put(); } };
  at.addEventListener('scroll', look, { passive: true });
}

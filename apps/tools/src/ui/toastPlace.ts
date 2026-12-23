// A message at the foot of the screen never covers a button that is held there — the bar of places, a sheet's own
// buttons, a round add button, a bar of what is selected —: it stands above them, and moves up when one comes under it
// while it shows (a sheet opened after it). What scrolls beneath it is left alone: it can be scrolled away.
const CONTROL = 'button, a[href], input, select, textarea, [role="button"], [role="slider"], [role="tab"]';

/** What is held under a point, or null: a fixed or sticky bar whole, else a control outside anything that scrolls. */
function heldAt(x: number, y: number): DOMRect | null {
  const e = document.elementsFromPoint(x, y).find((n) => !n.closest('.toast')); if (!e) return null;
  const control = e.closest(CONTROL);
  for (let n: Element | null = e; n && n !== document.body; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.position === 'fixed' || s.position === 'sticky') { const r = n.getBoundingClientRect(); return r.height < innerHeight * 0.4 ? r : control && !scrolls(control, n) ? control.getBoundingClientRect() : null; }
    if (/auto|scroll/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1) return null;
  }
  return control ? control.getBoundingClientRect() : null;
}
/** Whether something between a control and the layer that holds it scrolls. */
function scrolls(from: Element, to: Element): boolean {
  for (let n = from.parentElement; n && n !== to; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return true;
  return false;
}
function lift(el: HTMLElement): void {
  for (let i = 0; i < 4; i++) {
    const r = el.getBoundingClientRect(); if (!r.height || r.top < innerHeight * 0.35) return;
    let top = Infinity;
    for (let k = 0; k <= 8; k++) for (const f of [0.1, 0.5, 0.9]) { const q = heldAt(r.left + 2 + ((r.width - 4) * k) / 8, r.top + r.height * f); if (q && q.top > innerHeight * 0.35) top = Math.min(top, q.top); }
    if (top === Infinity) return;
    // (By how far it has to go, its own margin and a computer's larger interface counted.)
    const zoom = r.width / (el.offsetWidth || r.width); el.style.bottom = `${Math.round((parseFloat(getComputedStyle(el).bottom) || 0) + (r.bottom - top) / zoom + 12)}px`;
  }
}
export function keepClear(el: HTMLElement): void {
  // (The player and the capture screen have their own places for it: ui/dom.ts placeToast.)
  const own = () => !el.isConnected || !!document.querySelector('.kt-player .kt-bottom, .cap-view');
  if (!own()) lift(el);
  const tick = window.setInterval(() => { if (!el.isConnected) { clearInterval(tick); return; } if (!own()) lift(el); }, 300);
}

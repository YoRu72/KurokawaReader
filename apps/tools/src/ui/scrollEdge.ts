// The edge where a scrolled page or sheet passes under its header (UIHUNT2 «scroll-cut»): once the scroller under a
// header has moved, the header shows the app's divider (styles/base.css `.scrolled`), so text is never cut hard under it.
// One listener for the whole app (scroll does not bubble: caught on its way down), for every header and its scroller.
const HEADS = '.sheet-head, .topbar, .filter-chips, .af-summary, .sheet-tabs, .mgd-top, .mgd-under, .ml-phead';
/** A header with nothing in it (folded away, or empty for now) is not the one that is seen above the scroller. */
const away = (e: Element | null): boolean => !!e && (!!(e as HTMLElement).hidden || !(e as HTMLElement).offsetHeight);
/** The bottom edge: a sheet's scroller with more below fades out there (.more-below); read on scroll and when it changes size. */
export function edgeBelow(sc: HTMLElement): void { const on = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1; if (sc.classList.contains('more-below') !== on) sc.classList.toggle('more-below', on); }
let wired = false;
export function wireScrollEdges(): void {
  if (wired || typeof document === 'undefined') return; wired = true;
  // (Read once a frame per scroller: a scroll event can come many times a frame.)
  const due = new Set<HTMLElement>(); let raf = 0;
  document.addEventListener('scroll', (e) => {
    const sc = e.target; if (!(sc instanceof HTMLElement)) return;
    due.add(sc); if (!raf) raf = requestAnimationFrame(() => { raf = 0; const all = [...due]; due.clear(); for (const s of all) if (s.isConnected) look(s); });
  }, { capture: true, passive: true });
  // (Off its top or at it as at the last look, a moment ago: nothing to say, and the boxes above it are not measured
  // again at every frame of a scroll.)
  const last = new WeakMap<HTMLElement, { on: boolean; at: number }>();
  const look = (sc: HTMLElement) => {
    if (sc.closest('.sheet')) edgeBelow(sc);
    const now = performance.now(), off = sc.scrollTop > 0, had = last.get(sc); if (had && had.on === off && now - had.at < 200) return; last.set(sc, { on: off, at: now });
    // (a header right above the scroller; or, for columns scrolling side by side in one box, the header above that box)
    let hd = sc.previousElementSibling; let on = sc.scrollTop > 0; while (hd && away(hd)) hd = hd.previousElementSibling;
    if ((!hd || !hd.matches(HEADS)) && sc.parentElement && Math.abs(sc.parentElement.getBoundingClientRect().top - sc.getBoundingClientRect().top) < 2) { hd = sc.parentElement.previousElementSibling; on = [...sc.parentElement.children].some((c) => c.scrollTop > 0); }
    while (hd && away(hd)) hd = hd.previousElementSibling;   // (a header folded away: the one above it)
    if (!hd || !hd.matches(HEADS)) return;
    if (hd.classList.contains('scrolled') !== on) hd.classList.toggle('scrolled', on);
  };
}

// mpv in a box of the page (Capture's editor). The picture is drawn OVER the web view in the box's place — Android: a
// view (KtMpv.box); Windows: mpv's child window over WebView2's (mpvwin/win.rs place_box) —, so the page stays opaque
// around it; this keeps it there: the box's place in CSS pixels, the part of
// it left visible by its scrolling parents and the app's bars (the rest clipped away), its corners, and whether it
// shows at all — not while a sheet, a menu, a dialog or the player is over it (it would cover them), nor while the box
// is not on the screen or the app is away; then the video is paused too. Fingers go through it to the page.
export interface BoxRect { left: number; top: number; width: number; height: number; clipLeft: number; clipTop: number; clipWidth: number; clipHeight: number; dpr: number; radius: number; show: boolean }

/** Something over the page that the picture would cover. */
const covered = (): boolean => !!document.querySelector('body > .scrim, body > dialog[open], .kt-player:not(.kt-mini), .cap-viewer:not([hidden])');

/** The box's place and its visible part now. */
export function boxRect(el: HTMLElement): BoxRect {
  const r = el.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
  let l = Math.max(0, r.left), t = Math.max(0, r.top), rr = Math.min(window.innerWidth, r.right), b = Math.min(window.innerHeight, r.bottom);
  // (Every parent that clips — a scrolling body, the stage — cuts it.)
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p); if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const q = p.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); rr = Math.min(rr, q.right); b = Math.min(b, q.bottom);
  }
  // (The app's bars drawn over the page: the picture stops at them.)
  for (const bar of document.querySelectorAll<HTMLElement>('.topbar, .bottom-nav')) {
    if (bar.contains(el)) continue; const q = bar.getBoundingClientRect(); if (!q.height || q.right <= l || q.left >= rr) continue;
    if (q.top <= t + 1 && q.bottom > t) t = q.bottom; else if (q.bottom >= b - 1 && q.top < b) b = q.top;
  }
  const cw = Math.max(0, rr - l), ch = Math.max(0, b - t);
  const shown = r.width > 0 && r.height > 0 && el.isConnected && !document.hidden && cw > 1 && ch > 1 && !covered();
  const radius = parseFloat(getComputedStyle(el.parentElement ?? el).borderTopLeftRadius) || 0;
  return { left: r.left, top: r.top, width: r.width, height: r.height, clipLeft: l, clipTop: t, clipWidth: cw, clipHeight: ch, dpr, radius, show: shown };
}
const same = (a: BoxRect, b: BoxRect): boolean => (Object.keys(a) as (keyof BoxRect)[]).every((k) => (typeof a[k] === 'number' ? Math.abs((a[k] as number) - (b[k] as number)) < 0.5 : a[k] === b[k]));

/** Keeps the picture on `el`'s place: sent when it changes (scrolling, a resize, a sheet opening over it, checked four
 *  times a second besides for what moves it unseen). `hidden` is told when it stops showing. `stop()` lets all go. */
export function trackBox(el: HTMLElement, send: (r: BoxRect) => Promise<void>, hidden: () => void): { force(): void; stop(): void } {
  let last: BoxRect | null = null; let frame = 0; let active = true;
  const tick = () => {
    frame = 0; if (!active) return; const r = boxRect(el);
    if (last && same(last, r)) return;
    if (last?.show && !r.show) hidden();
    last = r; void send(r).catch(() => { last = null; });
  };
  const schedule = () => { if (active && !frame) frame = requestAnimationFrame(tick); };
  const force = () => { last = null; schedule(); };
  const mo = new MutationObserver(schedule); mo.observe(document.body, { childList: true, subtree: false, attributes: false });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null; ro?.observe(el);
  const timer = window.setInterval(schedule, 250);
  document.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule); document.addEventListener('visibilitychange', force); document.addEventListener('transitionend', schedule);
  schedule();
  return {
    force,
    stop: () => {
      active = false; if (frame) cancelAnimationFrame(frame); frame = 0; mo.disconnect(); ro?.disconnect(); window.clearInterval(timer);
      document.removeEventListener('scroll', schedule, { capture: true }); window.removeEventListener('resize', schedule); document.removeEventListener('visibilitychange', force); document.removeEventListener('transitionend', schedule);
    },
  };
}

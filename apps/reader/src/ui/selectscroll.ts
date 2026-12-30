// A selection's handle dragged to the screen's edge scrolls the page under it. (With a mouse the browser does so by itself; on
// Android the handles are the system's: no touch event comes while one is dragged, only the selection changing, and at the edge
// the selection stopped there.)

/** The edge's height, px (the finger is on the handle, a line under the words), and the speed at its two sides, px a second. */
const ZONE = 96, SLOW = 120, FAST = 620;
/** To be told of each change of the selection in `scope` (what scrolls, or what a PDF's pages scroll in; `ours`: the app made
 *  the change, not a hand); `stop` when it is over. */
export function edgeScroll(scope: HTMLElement): { changed(ours?: boolean): void; stop(): void } {
  let scroll = scope;
  // (`linger`: how long after the last change the drag may still be going on. A finger held still is never quite still, and the
  // selection changes as each line goes by under it: the time a line takes, and some more; in a PDF
  // the white between two pages goes by too.)
  let last = 0, speed = 0, linger = 0, raf = 0, at = 0, part = 0, was: Range | null = null;
  // (The line the end is on, its middle's height in what scrolls; and which way it went when it last went to another, 0 when
  // it has kept to its line since the drag began.)
  let line = { y: 0, h: 0 }, way = 0;
  const stop = () => { cancelAnimationFrame(raf); raf = 0; speed = 0; was = null; };
  const step = (now: number) => {
    raf = 0; if (!speed || performance.now() - last > linger) { speed = 0; return; }
    part += speed * Math.min(50, now - at) / 1000; at = now;
    const px = Math.trunc(part); part -= px; if (px) scroll.scrollTop += px;
    raf = requestAnimationFrame(step);
  };
  return {
    stop,
    changed(ours) {
      const sel = document.getSelection(), now = performance.now(), quiet = now - last, begins = quiet > 700, before = was;
      if (!sel?.rangeCount || sel.isCollapsed || !scroll.contains(sel.focusNode)) { last = now; stop(); return; }
      was = sel.getRangeAt(0).cloneRange(); if (ours) { speed = 0; return; }
      last = now; scroll = scope.querySelector<HTMLElement>('.pdf-scroll') ?? scope;
      const start = sel.focusNode === was.startContainer && sel.focusOffset === was.startOffset, box = scroll.getBoundingClientRect();
      const lineOf = (r: Range) => { const e = r.cloneRange(); e.collapse(start); const b = e.getBoundingClientRect(); return { y: (b.top + b.bottom) / 2 + scroll.scrollTop, h: b.height }; };
      const to = lineOf(was); if (!to.h) return;
      // (A drag begins from the line this end stood on: its first change may be to the next. A word picked begins on its own; one
      // change alone is no drag. A finger resting a second at the edge is still in the same drag.)
      if (quiet > 1500 || !before) { const from = before && !before.compareBoundaryPoints(start ? Range.END_TO_END : Range.START_TO_START, was) ? lineOf(before) : to; line = from.h ? from : to; way = 0; }
      if (Math.abs(to.y - line.y) > Math.max(to.h, line.h) * 0.6) { way = Math.sign(to.y - line.y); line = to; }
      // Only an end that went towards the edge scrolls: not one moved along its line, however near the edge the line is, nor one
      // on its way back.
      const y = to.y - scroll.scrollTop, deep = way < 0 ? box.top + ZONE - y : y - box.bottom + ZONE;
      speed = way && deep > 0 && !begins ? way * (SLOW + (FAST - SLOW) * Math.min(1, deep / ZONE)) : 0;
      linger = Math.max(scroll === scope ? 200 : 400, 1400 * to.h / Math.abs(speed || 1));
      if (speed && !raf) { at = now; part = 0; raf = requestAnimationFrame(step); }
    },
  };
}

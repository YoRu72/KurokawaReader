// A selection's handle dragged to the screen's edge scrolls the page under it. (With a mouse the browser does so by itself; on
// Android the handles are the system's: no touch event comes while one is dragged, only the selection changing, and at the edge
// the selection stopped there.)

/** The edge's height, px (the finger is on the handle, a line under the words), and the speed at its two sides, px a second. */
const ZONE = 96, SLOW = 120, FAST = 620;
/** To be told of each change of the selection in `scope` (what scrolls, or what a PDF's pages scroll in); `stop` when it is over. */
export function edgeScroll(scope: HTMLElement): { changed(): void; stop(): void } {
  let scroll = scope;
  // (`linger`: how long after the last change the drag may still be going on. A finger held still is never quite still, and the
  // selection changes as each line goes by under it: the time a line takes, and some more; in a PDF
  // the white between two pages goes by too.)
  let last = 0, lastY = 0, speed = 0, linger = 0, raf = 0, at = 0, part = 0, was: { node: Node; at: number } | null = null;
  const stop = () => { cancelAnimationFrame(raf); raf = 0; speed = 0; was = null; };
  const step = (now: number) => {
    raf = 0; if (!speed || performance.now() - last > linger) { speed = 0; return; }
    part += speed * Math.min(50, now - at) / 1000; at = now;
    const px = Math.trunc(part); part -= px; if (px) scroll.scrollTop += px;
    raf = requestAnimationFrame(step);
  };
  return {
    stop,
    changed() {
      const sel = document.getSelection(), now = performance.now(), dragging = now - last < 700; last = now;
      if (!sel?.focusNode || sel.isCollapsed || !scroll.contains(sel.focusNode)) { stop(); return; }
      scroll = scope.querySelector<HTMLElement>('.pdf-scroll') ?? scope;
      const end = document.createRange(); end.setStart(sel.focusNode, sel.focusOffset); const r = end.getBoundingClientRect(), box = scroll.getBoundingClientRect();
      if (!r.height) return;
      const y = (r.top + r.bottom) / 2, up = box.top + ZONE - y, down = y - box.bottom + ZONE, deep = Math.max(up, down), to = up > down ? -1 : 1;
      // (One change alone is a word picked, not a drag; and an end on its way back from the edge, to a line before, scrolls nothing.)
      const back = (y - lastY) * to < -2 && !!was?.node.isConnected && end.comparePoint(was.node, was.at) === to; lastY = y; was = { node: sel.focusNode, at: sel.focusOffset };
      speed = dragging && deep > 0 && !back ? to * (SLOW + (FAST - SLOW) * Math.min(1, deep / ZONE)) : 0;
      linger = Math.max(scroll === scope ? 200 : 400, 1400 * r.height / Math.abs(speed || 1));
      if (speed && !raf) { at = now; part = 0; raf = requestAnimationFrame(step); }
    },
  };
}

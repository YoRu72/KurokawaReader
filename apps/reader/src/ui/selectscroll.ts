// A selection's handle dragged to the screen's edge scrolls the page under it. (With a mouse the browser does so by itself; on
// Android the handles are the system's: no touch event comes while one is dragged, only the selection changing, and at the edge
// the selection stopped there.)
import { inLetters, letterRange } from '../pdfwords';

/** The edge's height, px (the finger is on the handle, a line under the words), and the speed at its two sides, px a second. */
const ZONE = 96, SLOW = 120, FAST = 620;
/** To be told of each change of the selection in `scope` (what scrolls, or what a PDF's pages scroll in; `ours`: the app made
 *  the change, not a hand), of each finger put on the page, and when the selection has been still for a while; `stop` when it is over. */
export function edgeScroll(scope: HTMLElement): { changed(ours?: boolean): void; pressed(): void; still(): void; stop(): void } {
  let scroll = scope;
  // (`linger`: how long after the last change the drag may still be going on. A finger held still is never quite still, and the
  // selection changes as each line goes by under it: the time a line takes, and some more; in a PDF
  // the white between two pages goes by too.)
  let last = 0, speed = 0, linger = 0, raf = 0, at = 0, part = 0, was: Range | null = null;
  // (The line the end is on, its middle's height in what scrolls; and which way it went when it last went to another, 0 when
  // it has kept to its line since the drag began.)
  let line = { y: 0, h: 0 }, way = 0;
  // (When a handle is taken, Android looks for the selection's other end by its place on the screen. Beyond the screen's edge, or
  // under a bar, it finds the page's first word: `lost` is where that end truly was, and it goes back there once the drag is over —
  // the handles would go if the app changed the selection under the finger.)
  type End = [node: Node, at: number];
  let lost: End | null = null, touched = false, had: End[] = [];
  const boxOf = ([node, at]: End) => { const r = document.createRange(); r.setStart(...inLetters(node, at)); return r.getBoundingClientRect(); };
  const seen = (e: End) => { const b = boxOf(e); return scroll.contains(document.elementFromPoint(b.left, (b.top + b.bottom) / 2)); };
  /** Whether there are words between two places. */
  const apart = (a: End, b: End) => { const r = document.createRange(); r.setStart(...a); r.setEnd(...b); if (r.collapsed) { r.setStart(...b); r.setEnd(...a); } return !!r.toString().trim(); };
  const keep = (sel: Selection): Range => { const r = was = sel.getRangeAt(0).cloneRange(); had = [[r.startContainer, r.startOffset], [r.endContainer, r.endOffset]]; return r; };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; speed = 0; was = lost = null; had = []; };
  const step = (now: number) => {
    raf = 0; if (!speed || performance.now() - last > linger) { speed = 0; return; }
    part += speed * Math.min(50, now - at) / 1000; at = now;
    const px = Math.trunc(part); part -= px; if (px) scroll.scrollTop += px;
    raf = requestAnimationFrame(step);
  };
  return {
    stop,
    pressed() { touched = true; lost = null; },
    still() {
      const sel = document.getSelection(); if (!lost?.[0].isConnected || !sel?.rangeCount || sel.isCollapsed || !scroll.contains(sel.focusNode)) { lost = null; return; }
      sel.setBaseAndExtent(...lost, sel.focusNode!, sel.focusOffset); keep(sel); lost = null;
    },
    changed(ours) {
      const sel = document.getSelection(), now = performance.now(), quiet = now - last, begins = quiet > 700, before = was, ends = had;
      if (!sel?.rangeCount || sel.isCollapsed || !scroll.contains(sel.focusNode)) { last = now; stop(); return; }
      const is = keep(sel); if (ours) { speed = 0; lost = null; return; }
      last = now; scroll = scope.querySelector<HTMLElement>('.pdf-scroll') ?? scope;
      if (before && !touched && ends.every((e) => e[0].isConnected)) {
        // (The end near which the finger is, a line or two away, is the one it holds; the other was to stay.)
        const f = boxOf([sel.focusNode!, sel.focusOffset]), far = (e: End) => { const b = boxOf(e); return Math.hypot(b.left - f.left, b.top - f.top); };
        ends.sort((a, b) => far(b) - far(a));
        if (Math.abs(boxOf(ends[1]).top - f.top) < 3 * f.height && !seen(ends[0]) && ends.every((e) => apart(e, [sel.anchorNode!, sel.anchorOffset]))) lost = ends[0];
      }
      touched = false;
      const start = sel.focusNode === is.startContainer && sel.focusOffset === is.startOffset, box = scroll.getBoundingClientRect();
      const lineOf = (r: Range) => { const e = letterRange(r); e.collapse(start); const b = e.getBoundingClientRect(); return { y: (b.top + b.bottom) / 2 + scroll.scrollTop, h: b.height }; };
      const to = lineOf(is); if (!to.h) return;
      // (A drag begins from the line this end stood on: its first change may be to the next. A word picked begins on its own; one
      // change alone is no drag. A finger resting a second at the edge is still in the same drag.)
      if (quiet > 1500 || !before) { const from = before && !before.compareBoundaryPoints(start ? Range.END_TO_END : Range.START_TO_START, is) ? lineOf(before) : to; line = from.h ? from : to; way = 0; }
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

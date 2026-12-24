// A grid of many cards (a season's 200 shows, a long list, a search scrolled far): only the rows near the screen are in
// the page — the ones in view and OVERSCAN more each side —, laid at their place in a box as tall as the whole grid, so
// the scroll bar, a position kept when coming back, and the page's height are those of every card. Each row is one row
// of the same CSS grid as before (its columns, gaps, the right-to-left order are the stylesheet's); its height is
// measured once drawn, the rows not drawn yet counted at the measured rows' height. A row grown above the screen moves
// the scroll by as much, so what is looked at stays put. The row holding the focus stays in the page while it is
// scrolled away, so the keyboard's place is never lost.
import { h, patchKids } from './dom';
import { slide } from './motion';

export interface VGrid<T> { set: (items: T[], card?: (x: T) => HTMLElement) => void }
export type VGridEl<T = unknown> = HTMLElement & { vg?: VGrid<T> };

const scrollerOf = (el: HTMLElement): HTMLElement | null => {
  for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};

export function vgrid<T>(items: T[], o: { cls: string; card: (x: T) => HTMLElement; overscan?: number; estimate?: number }): VGridEl<T> {
  const el = h('div', { class: 'vgrid' }) as VGridEl<T>;
  const overscan = o.overscan ?? 3;
  let list = items; let card = o.card;
  let cols = 0; let gap = 0; let width = 0; let est = o.estimate ?? 300; let sizes: number[] = [];
  const rows = new Map<number, HTMLElement>(); let focused: number | null = null;
  let scroller: HTMLElement | null = null; let bound: EventTarget | null = null; let frame = 0;
  const count = (): number => (cols ? Math.ceil(list.length / cols) : 0);
  // (One that cannot be drawn — an odd show — leaves its place empty; the rest stay.)
  const safe = (x: T): HTMLElement => { try { return card(x); } catch { return h('span', { hidden: true }); } };
  const cardsOf = (i: number): HTMLElement[] => list.slice(i * cols, (i + 1) * cols).map(safe);
  const measureCols = (): boolean => {
    const w = el.clientWidth; if (w <= 0) return false;
    const probe = h('div', { class: o.cls, style: { visibility: 'hidden', position: 'absolute', insetInlineStart: '0', width: '100%' } }, h('div'));
    el.append(probe); const cs = getComputedStyle(probe);
    const tracks = cs.gridTemplateColumns && cs.gridTemplateColumns !== 'none' ? cs.gridTemplateColumns.split(' ').filter(Boolean).length : 1;
    gap = parseFloat(cs.rowGap) || 0; probe.remove();
    if (tracks !== cols) { cols = Math.max(1, tracks); sizes = []; begins = null; for (const r of rows.values()) r.remove(); rows.clear(); }
    width = w; return true;
  };
  // (Which box scrolls it is found out once, and anew when the grid's size changes or it stands elsewhere: asking every
  // box above it for its style at each frame of a scroll was a good part of that frame.)
  let home: Element | null = null;
  const bind = (): void => {
    if (scroller?.isConnected && home === el.parentElement && scroller.contains(el)) return; home = el.parentElement;
    const s = scrollerOf(el); const target: EventTarget = s ?? window;
    if (target === bound) return;
    bound?.removeEventListener('scroll', schedule); target.addEventListener('scroll', schedule, { passive: true }); bound = target; scroller = s;
  };
  let begins: number[] | null = null; let beginsOf = ''; // (kept until a height, the columns or the list changes)
  const starts = (): number[] => { const of = `${count()} ${est} ${gap}`; if (begins && beginsOf === of) return begins; beginsOf = of; const out: number[] = []; let y = 0; for (let i = 0; i < count(); i++) { out.push(y); y += (sizes[i] ?? est) + gap; } return (begins = out); };
  /** Where the view begins, counted from the top of the grid. */
  const viewTop = (): number => (scroller ? scroller.getBoundingClientRect().top : 0) - el.getBoundingClientRect().top;
  /** The rows in the page measured: their heights kept, and one that grew above the view moves the scroll by as much. */
  const learn = (from: number): boolean => {
    const st = starts(); let shift = 0; let sum = 0; let seen = 0; let moved = false;
    for (const [i, r] of rows) {
      const hh = r.offsetHeight; if (!hh) continue; sum += hh; seen++;
      const was = sizes[i] ?? est; if (sizes[i] !== undefined && Math.abs(was - hh) < 0.5) continue;
      sizes[i] = hh; begins = null; if (Math.abs(was - hh) < 0.5) continue;
      if (st[i] + was <= from) shift += hh - was; moved = true;
    }
    if (seen) est = sum / seen;
    if (shift && scroller) scroller.scrollTop += shift;
    return moved;
  };
  // (Everything read first, then everything written, so that a frame of scrolling lays the page out once, at its end. New
  // rows come in out of sight, OVERSCAN rows ahead: measured at the next frame. In sight — the first drawing, a jump —,
  // at once, so that none is painted at a guessed place.)
  function render(depth = 0): void {
    if (!el.isConnected || (!cols && !measureCols())) return;
    bind();
    let from = viewTop(); if (rows.size && learn(from)) from = viewTop();
    const to = from + (scroller ? scroller.clientHeight : window.innerHeight);
    const n = count(); const st = starts(); const total = n ? st[n - 1] + (sizes[n - 1] ?? est) : 0;
    el.style.height = `${total}px`; if (el.dataset.count !== String(list.length)) el.dataset.count = String(list.length);
    let a = 0; while (a < n - 1 && st[a] + (sizes[a] ?? est) < from) a++;
    let b = a; while (b < n - 1 && st[b + 1] <= to) b++;
    const seenA = a; const seenB = b;
    a = Math.max(0, a - overscan); b = Math.min(n - 1, b + overscan);
    const want = (i: number): boolean => (i >= a && i <= b) || i === focused;
    for (const [i, r] of rows) if (!want(i) || i >= n) { r.remove(); rows.delete(i); }
    let came = false; let inSight = false;
    for (let i = a; i <= b && n; i++) {
      if (rows.has(i)) continue;
      const r = h('div', { class: `${o.cls} vgrid-row`, 'data-vrow': String(i) }, ...cardsOf(i));
      const after = [...rows.keys()].filter((k) => k > i).sort((x, y) => x - y)[0];
      el.insertBefore(r, after !== undefined ? rows.get(after)! : null); rows.set(i, r);
      came = true; if (i >= seenA && i <= seenB) inSight = true;
    }
    for (const [i, r] of rows) r.style.transform = `translateY(${st[i]}px)`;
    if (came) { if (inSight && depth < 3) render(depth + 1); else schedule(); }
  }
  function schedule(): void { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); }); }
  // (Drawn when it is first laid out — before that frame is painted —, and again when its width changes.)
  const ro = new ResizeObserver(() => { const w = el.clientWidth; if (w <= 0) return; if (w !== width) { measureCols(); home = null; } render(); });
  ro.observe(el);
  queueMicrotask(() => render());
  el.addEventListener('focusin', (e) => { const r = (e.target as Element).closest?.('[data-vrow]'); const i = r ? Number(r.getAttribute('data-vrow')) : NaN; focused = Number.isFinite(i) ? i : null; });
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget as Node | null)) focused = null; });
  el.vg = {
    // (A new answer: the rows on screen drawn again in place — a card that did not change kept, its picture too.)
    set: (next, c) => {
      list = next; if (c) card = c; sizes.length = Math.min(sizes.length, count()); begins = null;
      const draw = () => { for (const [i, r] of rows) { if (i >= count()) { r.remove(); rows.delete(i); } else patchKids(r, cardsOf(i)); } render(); };
      // (Cards added or gone: the rest slide to their new places. The same ones in the same order are only drawn again.)
      const keys = () => [...rows.keys()].sort((a, b) => a - b).flatMap((i) => [...rows.get(i)!.children].map((x) => (x as HTMLElement).dataset.key)).join('\n');
      const cards = () => [...rows.values()].flatMap((r) => [...r.children]);
      if (!rows.size || !el.isConnected || !cards().some((x) => (x as HTMLElement).dataset.key)) { draw(); return; }
      const was = keys(); let now = was; slide(el, () => { draw(); now = keys(); }, { items: cards, key: (x) => (now === was ? undefined : x.dataset.key) });
    },
  };
  return el;
}

/** Calls `load` when `el` — the «more» button at a list's foot — comes within 1000 px of the screen: the next page asked
 *  by scrolling, the button left for the keyboard and for a page that failed. `again()` after each page: still near
 *  (a tall screen), the next one is asked too. A list off the page for now — kept aside while a show opened from it is in
 *  front — is watched again once it is back, else its scrolling would end there for good. */
export function whenNearEnd(el: HTMLElement, load: () => void): { again: () => void } {
  let io: IntersectionObserver | null = null; let ro: ResizeObserver | null = null;
  const again = (): void => {
    io?.disconnect(); io = null; ro?.disconnect(); ro = null; if (typeof IntersectionObserver !== 'function') return;
    requestAnimationFrame(() => {
      if (!el.isConnected) { ro?.disconnect(); ro = new ResizeObserver(() => { if (el.isConnected && el.offsetHeight) again(); }); ro.observe(el); return; }
      io?.disconnect();
      io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && !el.hidden && !(el as HTMLButtonElement).disabled && el.isConnected) { io?.disconnect(); io = null; load(); } }, { root: scrollerOf(el), rootMargin: '1000px 0px' });
      io.observe(el);
    });
  };
  return { again };
}

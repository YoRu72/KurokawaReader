// A long list of days, each with its heading and its rows, of which only what is on the screen exists: every height is
// known before anything is drawn, so 600 days are as long from the start as they will be, a jump to a month lands
// exactly, and what is taken away or comes in above never moves what is looked at. A day's heading stays at the top
// while its rows pass under it. Rows may stand side by side (a computer).

export interface DayOf<T> { key: string; items: readonly T[] }
export interface DayListOf<T> {
  /** What scrolls. */ scroller: HTMLElement; label: string;
  head: (d: DayOf<T>, i: number) => HTMLElement; headHeight: number; /** Under a day's rows. */ foot: number; /** Between rows, and between columns. */ gap: [number, number];
  cols: (width: number) => number;
  /** Not the same twice in the whole list. */ key: (x: T) => string; height: (x: T, cols: number) => number;
  /** All that the row shows, in one string: it is drawn again only when this changed. */ sig: (x: T) => string; draw: (x: T) => HTMLElement;
  /** The day at the top of the screen changed. */ at?: (i: number) => void;
}
interface Line { y: number; h: number; from: number; to: number }
interface Cell { el: HTMLElement; sig: string; day: string; place: string }

export class DayList<T> {
  readonly el = document.createElement('div');
  private days: readonly DayOf<T>[] = []; private tops: Float64Array = new Float64Array(1); private lines: Line[][] = []; private place = new Map<string, [day: number, item: number]>();
  private heads = new Map<string, { el: HTMLElement; i: number }>(); private cells = new Map<string, Cell>(); private n = 1; private width = 0; private raf = 0; private gone = false; private watch: ResizeObserver | null = null; private now = -1; private moving = 0;
  constructor(private o: DayListOf<T>) {
    this.el.className = 'mgd-days'; this.el.setAttribute('role', 'group'); this.el.setAttribute('aria-label', o.label); o.scroller.addEventListener('scroll', this.later, { passive: true }); this.el.addEventListener('keydown', this.keys);
    if (typeof ResizeObserver === 'function') { this.watch = new ResizeObserver(() => { if (this.el.clientWidth && this.el.clientWidth !== this.width) this.steady(() => this.measure()); else this.later(); }); this.watch.observe(o.scroller); this.watch.observe(this.el); }
  }
  private later = (): void => { if (!this.raf && !this.gone) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); };
  /** From the top of what scrolls to the top of the list. */
  private offset(): number { return this.el.getBoundingClientRect().top - this.o.scroller.getBoundingClientRect().top + this.o.scroller.scrollTop; }
  private dayAt(y: number): number { let a = 0, b = this.days.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.tops[m] <= y) a = m; else b = m - 1; } return Math.max(0, a); }
  get size(): number { return this.place.size; }
  get drawn(): number { return this.cells.size; }

  private measure(): void {
    this.width = this.el.clientWidth || this.width; this.n = Math.max(1, this.o.cols(this.width)); const [row] = this.o.gap; let top = 0; this.lines = []; this.tops = new Float64Array(this.days.length + 1); this.place = new Map();
    this.days.forEach((d, i) => {
      this.tops[i] = top; let y = this.o.headHeight; const ls: Line[] = [];
      for (let k = 0; k < d.items.length; k += this.n) { const to = Math.min(d.items.length, k + this.n); let h = 0; for (let j = k; j < to; j++) { h = Math.max(h, this.o.height(d.items[j], this.n)); this.place.set(this.o.key(d.items[j]), [i, j]); } ls.push({ y, h, from: k, to }); y += h + (to < d.items.length ? row : 0); }
      this.lines.push(ls); top += y + this.o.foot;
    }); this.tops[this.days.length] = top; this.el.style.height = `${top}px`;
  }
  /** Runs what changes the list and puts the row that was at the top of the screen back where it was. */
  private steady(change: () => void): void {
    const s = this.o.scroller, y = s.scrollTop; let key = '', rest = 0;
    if (y > 0 && this.el.isConnected && this.days.length) { const into = y - this.offset(); if (into > 0) { const i = this.dayAt(into), l = this.lines[i].find((x) => this.tops[i] + x.y + x.h > into + this.o.headHeight) ?? this.lines[i][this.lines[i].length - 1]; if (l) { key = this.o.key(this.days[i].items[l.from]); rest = into - this.tops[i] - l.y; } } }
    change(); const p = key ? this.place.get(key) : undefined; if (p) { const l = this.lines[p[0]].find((x) => x.to > p[1])!; const want = this.offset() + this.tops[p[0]] + l.y + rest; if (Math.abs(want - s.scrollTop) >= 1) s.scrollTop = want; } this.paint();
  }
  /** `move`: what stays glides to its new place (something was taken away or put back). */
  set(days: readonly DayOf<T>[], move = false): void {
    if (move) { this.el.classList.add('moves'); clearTimeout(this.moving); this.moving = setTimeout(() => this.el.classList.remove('moves'), 320) as unknown as number; }
    this.steady(() => { this.days = days.filter((d) => d.items.length); this.now = -1; this.measure(); });
  }
  paint(): void {
    if (this.gone || !this.el.isConnected) return; const s = this.o.scroller, top = s.scrollTop - this.offset(), from = top - 300, to = top + s.clientHeight + 420; const keep = new Set<string>(), days = new Set<string>(); const w = this.width, [, gap] = this.o.gap, wide = (w - gap * (this.n - 1)) / this.n;
    if (this.days.length && to > 0 && from < this.tops[this.days.length]) for (let i = this.dayAt(Math.max(0, from)); i < this.days.length && this.tops[i] < to; i++) {
      const d = this.days[i], t = this.tops[i]; days.add(d.key); let g = this.heads.get(d.key);
      if (!g || g.i !== i) { const head = this.o.head(d, i); head.classList.add('mgd-head'); head.style.height = `${this.o.headHeight}px`; if (g) { g.el.firstElementChild!.replaceWith(head); g.i = i; } else { const el = document.createElement('section'); el.className = 'mgd-day'; el.append(head); g = { el, i }; this.heads.set(d.key, g); } }
      g.el.style.top = `${t}px`; // (Not a transform: the heading's sticky place is reckoned without those.)
      g.el.style.height = `${this.tops[i + 1] - t - this.o.foot + 1}px`; const put: HTMLElement[] = [];
      for (const l of this.lines[i]) {
        if (t + l.y + l.h < from) continue; if (t + l.y > to) break;
        for (let j = l.from; j < l.to; j++) {
          const x = d.items[j], k = this.o.key(x), sig = this.o.sig(x), place = `${j - l.from}|${l.y}|${l.h}|${wide}`; keep.add(k); let c = this.cells.get(k);
          if (!c || c.sig !== sig) { const el = this.o.draw(x); el.classList.add('mgd-cell'); el.dataset.key = k; const held = c?.el.contains(document.activeElement); if (c) { el.style.cssText = c.el.style.cssText; c.el.replaceWith(el); } c = { el, sig, day: d.key, place: '' }; this.cells.set(k, c); if (held) (el.querySelector<HTMLElement>('[data-main]') ?? el).focus({ preventScroll: true }); }
          if (c.place !== place) { c.place = place; Object.assign(c.el.style, { insetInlineStart: `${(j - l.from) * (wide + gap)}px`, width: `${wide}px`, height: `${l.h}px`, transform: `translateY(${l.y}px)` }); }
          c.day = d.key; put.push(c.el);
        }
      }
      // (In the page in the order they are read in, for the keyboard and for a screen reader; what is there is not moved.)
      let at: Element | null = g.el.firstElementChild!.nextElementSibling; for (const el of put) { while (at && !keep.has((at as HTMLElement).dataset.key!)) at = at.nextElementSibling; if (at === el) at = at.nextElementSibling; else g.el.insertBefore(el, at); }
    }
    // (What a finger or the keyboard is on stays until it is let go.)
    for (const [k, c] of this.cells) if (!keep.has(k)) { if (this.place.has(k) && c.el.matches(':active, :focus-within')) { days.add(c.day); continue; } c.el.remove(); this.cells.delete(k); }
    let last: Element | null = null; for (const [k, g] of [...this.heads].sort((a, b) => a[1].i - b[1].i)) { if (!days.has(k)) { g.el.remove(); this.heads.delete(k); continue; } const next: Element | null = last ? last.nextElementSibling : this.el.firstElementChild; if (next !== g.el) this.el.insertBefore(g.el, next); last = g.el; }
    const now = this.days.length ? this.dayAt(Math.max(0, top + 1)) : -1; if (now !== this.now) { this.now = now; this.o.at?.(now); }
  }
  /** The day brought to the top. */
  show(day: number): void { if (day < 0 || day >= this.days.length) return; this.o.scroller.scrollTop = day === 0 ? 0 : this.offset() + this.tops[day]; this.paint(); }
  /** The arrows go from row to row, the page following. */
  private keys = (e: KeyboardEvent): void => {
    const step = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[e.key]; if (!step || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return; const cell = (e.target as HTMLElement).closest<HTMLElement>('.mgd-cell'), p = cell && this.place.get(cell.dataset.key!); if (!p) return;
    let [d, j] = p; const side = step[1] * (getComputedStyle(this.el).direction === 'rtl' ? -1 : 1); if (side && this.n === 1) return;
    if (side) j += side; else { let l = this.lines[d].findIndex((x) => x.to > j) + step[0]; const col = j % this.n; if (l < 0) { if (--d < 0) return; l = this.lines[d].length - 1; } else if (l >= this.lines[d].length) { if (++d >= this.days.length) return; l = 0; } const x = this.lines[d][l]; j = Math.min(x.to - 1, x.from + col); }
    const it = this.days[d]?.items[j]; if (!it) return; e.preventDefault(); const s = this.o.scroller, l = this.lines[d].find((x) => x.to > j)!, y = this.offset() + this.tops[d] + l.y;
    if (y - this.o.headHeight < s.scrollTop) s.scrollTop = y - this.o.headHeight - 4; else if (y + l.h > s.scrollTop + s.clientHeight - 24) s.scrollTop = y + l.h - s.clientHeight + 24;
    this.paint(); const c = this.cells.get(this.o.key(it))?.el; (c?.querySelector<HTMLElement>('[data-main]') ?? c)?.focus({ preventScroll: true });
  };
  dispose(): void { this.gone = true; cancelAnimationFrame(this.raf); clearTimeout(this.moving); this.o.scroller.removeEventListener('scroll', this.later); this.watch?.disconnect(); this.cells.clear(); this.heads.clear(); this.el.remove(); }
}

// A long list inside a page that scrolls as one: only the rows on the screen exist. Every row's height is known before
// it is drawn, so the list is as long as it will be from the start, a jump lands exactly, and rows that come in later
// (another extension answered) never move what is being looked at.

export interface RowListOf<T> {
  /** What scrolls. */ scroller: HTMLElement; label: string;
  key: (x: T) => string; height: (x: T) => number;
  /** Everything the row shows, in one string: a row is drawn again only when this changed. */
  sig: (x: T) => string; draw: (x: T, i: number) => HTMLElement;
  /** A row can be walked to with the keys. */ stop?: (x: T) => boolean;
}
export class RowList<T> {
  readonly el = document.createElement('div');
  private items: readonly T[] = []; private tops: Float64Array = new Float64Array(1); private at = new Map<string, number>();
  private live = new Map<string, { el: HTMLElement; sig: string }>(); private raf = 0; private gone = false; private watch: ResizeObserver | null = null;
  /** The row the keys stand on. */ cur: string | null = null;
  constructor(private o: RowListOf<T>) {
    this.el.className = 'mw-list'; this.el.setAttribute('role', 'list'); this.el.setAttribute('aria-label', o.label); o.scroller.addEventListener('scroll', this.onward, { passive: true });
    if (typeof ResizeObserver === 'function') { this.watch = new ResizeObserver(this.later); this.watch.observe(o.scroller); this.watch.observe(this.el); }
  }
  private later = (): void => this.soon(false);
  /** Scrolled: what changes a row paints it itself, so only the rows that come in are looked at — all of them a few times a second. */
  private onward = (): void => this.soon(performance.now() - this.all < 300);
  private all = 0; private quick = true;
  private soon(quick: boolean): void { this.quick &&= quick; if (!this.raf && !this.gone) this.raf = requestAnimationFrame(() => { this.raf = 0; const q = this.quick; this.quick = true; this.paint(q); }); }
  /** From the top of what scrolls to the top of the list. */
  private offset(): number { return this.el.getBoundingClientRect().top - this.o.scroller.getBoundingClientRect().top + this.o.scroller.scrollTop; }
  private find(y: number): number { let a = 0, b = this.items.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.tops[m] <= y) a = m; else b = m - 1; } return Math.max(0, a); }
  get size(): number { return this.items.length; }
  item(i: number): T | undefined { return this.items[i]; }
  indexOf(key: string): number { return this.at.get(key) ?? -1; }
  node(key: string): HTMLElement | undefined { return this.live.get(key)?.el; }

  /** How far the list has gone under the bar above it; below nothing: all of it is still to come. */
  get into(): number { return this.items.length && this.el.isConnected ? this.o.scroller.scrollTop + this.inset() - this.offset() : -1; }
  /** Runs what changes the page or the list and puts the row in the middle of the screen back where it was: what comes in above or below
   *  it moves the others least there. (Is that one gone, the row at the top.) `all`: also while the list only begins further down. */
  steady(change: () => void, all = false): void {
    const s = this.o.scroller, y = s.scrollTop, inset = this.inset(), into = this.into, held: [string, number][] = [];
    if ((into > 0 || all) && this.items.length && this.el.isConnected) for (const at of [into + (s.clientHeight - inset) / 2, into]) { let i = this.find(at); if (this.tops[i] + this.o.height(this.items[i]) <= at && i + 1 < this.items.length) i++; held.push([this.o.key(this.items[i]), into - this.tops[i]]); }
    change();
    if (held.length && this.el.isConnected) { const row = held.find(([k]) => this.at.has(k)); const want = row ? this.offset() + this.tops[this.at.get(row[0])!] + row[1] - inset : Math.min(y, this.offset() + this.tops[this.items.length] - inset); if (Math.abs(want - s.scrollTop) >= 1) s.scrollTop = want; }
    this.paint();
  }
  /** What of the scroller is under the bar above it. */
  inset = (): number => 0;
  set(items: readonly T[]): void {
    this.steady(() => {
      this.items = items; this.tops = new Float64Array(items.length + 1); this.at = new Map(); let y = 0; for (let i = 0; i < items.length; i++) { this.tops[i] = y; y += this.o.height(items[i]); this.at.set(this.o.key(items[i]), i); } this.tops[items.length] = y;
      this.el.style.height = `${y}px`; if (this.cur && !this.at.has(this.cur)) this.cur = null;
    });
  }
  /** `quick`: the rows already there are left as they are. */
  paint(quick = false): void {
    if (this.gone || !this.el.isConnected) return; if (!quick) this.all = performance.now(); const s = this.o.scroller, top = s.scrollTop - this.offset(), high = s.clientHeight; const from = top - 240, to = top + high + 360; const keep = new Set<string>(); let moved = false;
    if (this.items.length && to > 0 && from < this.tops[this.items.length]) for (let i = this.find(Math.max(0, from)); i < this.items.length && this.tops[i] < to; i++) {
      const x = this.items[i], k = this.o.key(x); keep.add(k); let n = this.live.get(k); if (quick && n) continue; const sig = this.o.sig(x);
      if (!n || n.sig !== sig) { const el = this.o.draw(x, i); el.dataset.key = k; el.classList.add('mw-cell'); el.setAttribute('role', 'listitem'); el.setAttribute('aria-posinset', String(i + 1)); el.setAttribute('aria-setsize', String(this.items.length)); if (n) n.el.replaceWith(el); else this.el.append(el); n = { el, sig }; this.live.set(k, n); }
      const h = this.o.height(x); if (Math.abs(this.tops[i + 1] - this.tops[i] - h) > 0.5) moved = true; n.el.style.transform = `translateY(${this.tops[i]}px)`; n.el.style.height = `${h}px`; n.el.classList.toggle('cur', k === this.cur);
    }
    // (A row a finger is on stays until it is let go.)
    for (const [k, n] of this.live) if (!keep.has(k)) { if (n.el.matches(':active')) continue; n.el.remove(); this.live.delete(k); }
    // (A row is higher or lower than when it was laid: other words on it, another width.)
    if (moved) this.set(this.items);
  }
  /** Scrolls so that the row stands under the bar, or in the middle; then it is there. */
  show(key: string, where: 'top' | 'middle' | 'near' = 'middle'): boolean {
    const i = this.at.get(key); if (i === undefined) return false; const s = this.o.scroller, y = this.offset() + this.tops[i], hi = this.o.height(this.items[i]), inset = this.inset(), view = s.clientHeight - inset;
    if (where === 'near') { if (y < s.scrollTop + inset + 8) s.scrollTop = y - inset - 8; else if (y + hi > s.scrollTop + s.clientHeight - 24) s.scrollTop = y + hi - s.clientHeight + 24; }
    else s.scrollTop = where === 'top' ? y - inset - 8 : y - inset - (view - hi) / 2;
    this.paint(); return true;
  }
  /** The next row the keys may stand on. */
  step(by: number): T | undefined {
    const stop = this.o.stop ?? (() => true); let i = this.cur !== null ? this.at.get(this.cur) ?? -1 : -1;
    if (i < 0) { const s = this.o.scroller; i = this.find(Math.max(0, s.scrollTop + this.inset() - this.offset())); if (stop(this.items[i])) { this.cur = this.o.key(this.items[i]); this.show(this.cur, 'near'); return this.items[i]; } by = 1; }
    const dir = by < 0 ? -1 : 1; let left = Math.abs(by), last = i; for (let j = i + dir; j >= 0 && j < this.items.length && left > 0; j += dir) if (stop(this.items[j])) { last = j; left--; }
    const x = this.items[last]; if (!x || !stop(x)) return undefined; this.cur = this.o.key(x); this.show(this.cur, 'near'); return x;
  }
  dispose(): void { this.gone = true; cancelAnimationFrame(this.raf); this.o.scroller.removeEventListener('scroll', this.onward); this.watch?.disconnect(); this.live.clear(); this.el.remove(); }
}

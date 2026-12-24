// A phone's own bars while pages are read (Android; the shell's half is KtReadBars.java). From the reader's opening to
// its closing the window lies under them, so showing or hiding them moves nothing. The shell says how high they are,
// whether they show or not, and that is kept on the root as --sys-top/bottom/left/right (--sys-cut-*: the camera's
// cutout alone; --sys-hid: what lies over the bottom edge while they are hidden), for as long as the page lies there.
type Sides = { top: number; bottom: number; left: number; right: number };
type Sizes = Sides & { cut: Sides; w: number; h: number; key: number; under: boolean; over: boolean; back: boolean };
export type BarsPlug = { readBars?(o: { on: boolean; show?: boolean; ink?: boolean }): Promise<Partial<Sizes> | void>; addListener?(ev: 'readBars', fn: (x: Partial<Sizes>) => void): unknown };
const SIDES = ['top', 'bottom', 'left', 'right'] as const;

export class ReadBars {
  private held = false; private asked = ''; private always = false; private heard = false; private sizes: Sizes | null = null; private leaving = 0; private put = new Map<string, string>();
  constructor(private plug: () => BarsPlug | null | undefined) {}

  /** The window under the bars from now on, the bars shown or hidden. `ink`: their icons dark, for a light page; `never`:
   *  they are not shown at all here, so only the camera's cutout needs room. Hidden bars that the system brought back are
   *  sent away again at the next call, though nothing else changed. False: this shell has no such thing. */
  hold(show: boolean, { ink = false, never = false } = {}): boolean {
    const p = this.plug(); if (!p?.readBars) return false; clearTimeout(this.leaving); this.leaving = 0; const ask = `${show}|${ink}`, was = this.asked; this.held = true; this.asked = ask;
    if (never !== this.always) { this.always = never; if (this.put.size) this.set(); } if (ask === was && (show || !this.sizes?.back)) return true;
    if (!this.heard) { this.heard = true; try { void (p.addListener?.('readBars', (x) => this.told(x)) as Promise<unknown> | undefined)?.catch?.(() => undefined); } catch { /* none */ } addEventListener('resize', () => this.sized()); }
    void p.readBars({ on: true, show, ink }).then((x) => { if (x && !this.sizes) this.told(x); }).catch(() => undefined); return true;
  }

  /** The reader has closed. (Another that opens at once keeps the window as it is.) */
  end(): void {
    if (!this.held || this.leaving) return; this.leaving = window.setTimeout(() => {
      this.leaving = 0; this.held = false; this.asked = ''; void this.plug()?.readBars?.({ on: false }).catch(() => undefined); setTimeout(() => { if (!this.held) this.clear(); }, 600);
    }, 0);
  }

  private told(x: Partial<Sizes>): void {
    if (x.w === undefined) { if (!this.held && !this.whole()) this.clear(); return; }
    this.sizes = x as Sizes; if (!this.held) return; if (x.under) this.set(); else if (x.over || !this.whole()) this.clear(false);
  }
  /** (The page's own size changes in the same frame as the window's, the shell's word comes a little after.) */
  private sized(): void { if (this.held && this.sizes && !this.sizes.over && this.whole()) this.set(); else if (!this.held && !this.whole()) this.clear(); }
  private whole(): boolean { const s = this.sizes; return !!s && Math.abs(innerWidth - s.w) <= 2 && Math.abs(innerHeight - (s.h - s.key)) <= 2; }

  private set(): void {
    const s = this.sizes; if (!s) return; const html = document.documentElement, zoom = parseFloat((html.style as CSSStyleDeclaration & { zoom?: string }).zoom || '1') || 1, room = this.always && !s.back ? s.cut : s;
    const say = (k: string, n: number): void => { const v = `${+(n / zoom).toFixed(2)}px`; if (this.put.get(k) === v) return; this.put.set(k, v); html.style.setProperty(k, v); };
    for (const k of SIDES) { say(`--sys-${k}`, room[k]); say(`--sys-cut-${k}`, s.cut[k]); } say('--sys-hid', s.back ? s.bottom : s.cut.bottom);
  }
  private clear(forget = true): void { for (const k of this.put.keys()) document.documentElement.style.removeProperty(k); this.put.clear(); if (forget) this.sizes = null; }
}

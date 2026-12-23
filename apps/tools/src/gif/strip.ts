// GIF — the strip under the preview: small pictures of the stretch at hand with the GIF's range on it — two handles (its
// first and last moment), the part between them moved whole, a tap to go to a moment, the moment shown as a line.
// Always left to right, as time is in the player.
import { h } from '../ui/dom';
import { t } from '../i18n';
import type { FrameStore } from './frames';
import type { GifProject } from './project';

export interface StripOptions { /** The range as it is moved (`end`: which end the hand holds), and once it is let go. */ onRange(a: number, b: number, end: 'a' | 'b' | 'both', done: boolean): void; onSeek(t: number): void }
const pct = (v: number): string => `${Math.round(v * 1e5) / 1e3}%`;
const two = (n: number): string => String(n).padStart(2, '0');
/** «1:02.4», «1:00:02.4»: a moment, to the tenth; `fine`: to the hundredth, where one is stepped by a picture (twelve
 *  or more a second: by tenths a step could leave the number as it was). */
export function momentLabel(s: number, fine = false): string { const k = fine ? 100 : 10; const d = Math.max(0, fine ? Math.round(s * k) : Math.floor(s * k + 1e-6)); const x = Math.floor(d / k); const hh = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60); return `${hh ? `${hh}:${two(m)}` : m}:${two(x % 60)}.${fine ? two(d % k) : d % k}`; }

export class RangeStrip {
  readonly el: HTMLElement; private pics: HTMLCanvasElement; private sel: HTMLElement; private ha: HTMLElement; private hb: HTMLElement; private la: HTMLElement; private lb: HTMLElement; private head: HTMLElement;
  private p: GifProject; private from = 0; private to = 1; private token = 0; private drawn = ''; private ro: ResizeObserver;
  constructor(p: GifProject, private store: FrameStore, private o: StripOptions) {
    this.p = p; this.pics = h('canvas', { class: 'gif-strip-pics', 'aria-hidden': 'true' }) as HTMLCanvasElement;
    const grip = (end: 'a' | 'b', label: string) => h('div', { class: `gif-strip-h ${end}`, 'data-end': end, tabindex: '0', role: 'slider', 'aria-label': label }, h('i'));
    this.ha = grip('a', t('gifStart')); this.hb = grip('b', t('gifEnd')); this.la = h('div', { class: 'gif-strip-out a' }); this.lb = h('div', { class: 'gif-strip-out b' }); this.sel = h('div', { class: 'gif-strip-sel', 'data-end': 'both' }); this.head = h('div', { class: 'gif-strip-head' });
    this.el = h('div', { class: 'gif-strip', dir: 'ltr', role: 'group', 'aria-label': t('gifRange') }, this.pics, this.la, this.lb, this.sel, this.head, this.ha, this.hb); this.drag();
    this.ro = new ResizeObserver(() => { this.drawn = ''; void this.thumbs(); }); this.ro.observe(this.el);
  }
  /** Its pictures from another source. */
  use(s: FrameStore): void { this.store = s; this.drawn = ''; void this.thumbs(); }
  /** The range, and the stretch of the source the strip spans. */
  set(p: GifProject, from: number, to: number): void {
    this.p = p; this.from = from; this.to = Math.max(from + 0.04, to); const a = this.at(p.a), b = this.at(p.b);
    this.ha.style.left = pct(a); this.hb.style.left = pct(b); this.sel.style.left = this.la.style.width = pct(a); this.sel.style.width = pct(b - a); this.lb.style.left = pct(b); this.lb.style.width = pct(1 - b);
    for (const [el, v] of [[this.ha, p.a], [this.hb, p.b]] as const) { el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', String(Math.round(p.src.dur * 10) / 10)); el.setAttribute('aria-valuenow', String(Math.round(v * 10) / 10)); el.setAttribute('aria-valuetext', momentLabel(v)); }
  }
  moment(time: number): void { this.head.style.left = pct(this.at(time)); }
  private at(time: number): number { return Math.min(1, Math.max(0, (time - this.from) / (this.to - this.from))); }

  /** The small pictures, each as it comes; drawn again when there are more of them or another stretch. */
  async thumbs(): Promise<void> {
    const s = this.store.stretch; const W = this.el.clientWidth, H = this.el.clientHeight; if (!s || !W || !H) return; const ratio = Math.min(2.4, Math.max(0.4, this.p.src.w / this.p.src.h)); const n = Math.max(1, Math.min(24, Math.round(W / (H * ratio)))); const each = W / n;
    const times = Array.from({ length: n }, (_, i) => this.from + ((i + 0.5) / n) * (this.to - this.from)); const ready = times.filter((x) => this.store.taken(x)).length; const key = `${s.from}:${s.to}:${this.from}:${this.to}:${W}:${ready}`; if (key === this.drawn) return; this.drawn = key;
    const token = ++this.token; const d = Math.min(2, window.devicePixelRatio || 1); const c = document.createElement('canvas'); c.width = Math.round(W * d); c.height = Math.round(H * d); const g = c.getContext('2d')!;
    for (let i = 0; i < n; i++) {
      if (!this.store.taken(times[i])) continue; const b = await this.store.jpeg(times[i]); if (token !== this.token) return; if (!b?.length) continue;
      const pic = await createImageBitmap(new Blob([b as BlobPart], { type: 'image/jpeg' })).catch(() => null); if (token !== this.token) { pic?.close(); return; } if (!pic) continue;
      const k = Math.max((each * d) / pic.width, c.height / pic.height); const w = (each * d) / k, hh = c.height / k; g.drawImage(pic, (pic.width - w) / 2, (pic.height - hh) / 2, w, hh, i * each * d, 0, each * d + 1, c.height); pic.close();
    }
    this.pics.width = c.width; this.pics.height = c.height; this.pics.getContext('2d')!.drawImage(c, 0, 0);
  }
  close(): void { this.token++; this.ro.disconnect(); }

  private drag(): void {
    this.el.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return; const grip = (ev.target as HTMLElement).closest<HTMLElement>('[data-end]'); const end = (grip?.dataset.end ?? '') as 'a' | 'b' | 'both' | ''; ev.preventDefault(); if (grip && end !== 'both') grip.focus({ preventScroll: true });
      this.el.setPointerCapture(ev.pointerId); const r = this.el.getBoundingClientRect(); const { a, b } = this.p; const span = this.to - this.from; const x0 = ev.clientX; let moved = false; const time = (x: number) => this.from + Math.min(1, Math.max(0, (x - r.left) / r.width)) * span;
      const mv = (m: PointerEvent, done: boolean) => {
        if (m.pointerId !== ev.pointerId) return; const dx = ((m.clientX - x0) / r.width) * span; if (!moved && Math.abs(m.clientX - x0) < 5) return; moved = true; if (!end) { this.o.onSeek(time(m.clientX)); return; }
        if (end === 'both') { const d = Math.min(this.to - b, Math.max(this.from - a, dx)); this.o.onRange(a + d, b + d, 'both', done); } else if (end === 'a') this.o.onRange(Math.max(this.from, Math.min(a + dx, b)), b, 'a', done); else this.o.onRange(a, Math.min(this.to, Math.max(b + dx, a)), 'b', done);
      };
      const go = (m: PointerEvent) => mv(m, false); const up = (m: PointerEvent) => { if (m.pointerId !== ev.pointerId) return; this.el.removeEventListener('pointermove', go); this.el.removeEventListener('pointerup', up); this.el.removeEventListener('pointercancel', up); if (moved) mv(m, true); else if (m.type === 'pointerup' && (!end || end === 'both')) this.o.onSeek(time(m.clientX)); };
      this.el.addEventListener('pointermove', go); this.el.addEventListener('pointerup', up); this.el.addEventListener('pointercancel', up);
    });
    this.el.addEventListener('keydown', (ev) => {
      const end = (ev.target as HTMLElement).dataset.end as 'a' | 'b' | undefined; const d = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0; if (!d || !end) return; ev.preventDefault(); ev.stopPropagation();
      const s = ((ev.shiftKey ? 10 : 1) * d * this.p.speed) / this.p.look.fps; if (end === 'a') this.o.onRange(this.p.a + s, this.p.b, 'a', true); else this.o.onRange(this.p.a, this.p.b + s, 'b', true);
    });
  }
}

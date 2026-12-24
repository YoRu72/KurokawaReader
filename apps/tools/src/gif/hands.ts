// GIF — the layer at hand on the preview: a frame around it, moved by a finger or the mouse, made larger and turned by
// its handles or by two fingers, stopped at the middle of the picture (a line shows it) and nudged by the arrow keys. A
// tap on another layer takes that one, a tap beside them all lets go. The preview gives the place; draw.ts the sizes.
import { h } from '../ui/dom';
import { t } from '../i18n';
import { rectOf } from './draw';
import { scaled, turned, type Layer } from './layers';

export interface HandsHost {
  /** The picture's sides on the screen, in CSS pixels. */ size(): [number, number];
  /** The layers a tap can take, the highest last. */ seen(): Layer[];
  /** Whether layers can be handled now (not while cropping). */ ready(): boolean;
  onPick(id: string | null): void; /** The layer as the hand has it, and once it is let go. */ onChange(l: Layer, done: boolean): void;
}
type Op = 'move' | 'scale' | 'turn' | 'wide' | 'tall';
const CLOSE = 7;   // px within which the middle takes hold

export class LayerHands {
  readonly el: HTMLElement; private lines: [HTMLElement, HTMLElement]; private l: Layer | null = null; private pts = new Map<number, [number, number]>();
  constructor(private stage: HTMLElement, private o: HandsHost) {
    const grip = (op: Op, cls: string) => h('i', { class: `gif-pick-h ${cls}`, 'data-op': op, 'aria-hidden': 'true' });
    this.el = h('div', { class: 'gif-pick', hidden: true, tabindex: '0', role: 'group' }, grip('turn', 'turn'), grip('wide', 'wide'), grip('tall', 'tall'), grip('scale', 'scale')); this.lines = [h('div', { class: 'gif-guide v', hidden: true }), h('div', { class: 'gif-guide h', hidden: true })];
    stage.append(...this.lines, this.el); this.point(); this.el.addEventListener('keydown', (e) => this.key(e));
  }
  get layer(): Layer | null { return this.l; }
  set(l: Layer | null): void { this.l = l; this.place(); }
  /** The frame where the layer is. */
  place(): void {
    const l = this.l; const [W, H] = this.o.size(); this.el.hidden = !l || !W || !this.o.ready(); if (!l || this.el.hidden) return; const r = rectOf(l, W, H); const s = this.el.style;
    s.left = `${r.cx}px`; s.top = `${r.cy}px`; s.width = `${Math.max(12, r.w)}px`; s.height = `${Math.max(12, r.h)}px`; s.transform = `translate(-50%, -50%) rotate(${l.turn}deg)`; this.el.dataset.kind = l.kind === 'shape' && (l.shape === 'line' || l.shape === 'arrow') ? 'line' : l.kind; this.el.classList.toggle('low', r.cy - r.h / 2 < 34); this.el.setAttribute('aria-label', t('gifLayerFrame'));
  }
  private local(l: Layer, x: number, y: number): [number, number, { w: number; h: number }] { const [W, H] = this.o.size(); const r = rectOf(l, W, H); const a = (-l.turn * Math.PI) / 180; const dx = x - r.cx, dy = y - r.cy; return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a), r]; }
  private under(x: number, y: number): Layer | null {
    const hit = (l: Layer) => { const [lx, ly, r] = this.local(l, x, y); return Math.abs(lx) <= Math.max(18, r.w / 2 + 6) && Math.abs(ly) <= Math.max(18, r.h / 2 + 6); }; if (this.l && hit(this.l)) return this.l; return [...this.o.seen()].reverse().find(hit) ?? null;
  }
  private guides(v: boolean, hz: boolean): void { this.lines[0].hidden = !v; this.lines[1].hidden = !hz; }
  /** Moved from where it was by so many pixels, the middle of the picture taking hold. */
  private moved(from: Layer, cx: number, cy: number, dx: number, dy: number): Layer { const [W, H] = this.o.size(); let x = cx + dx, y = cy + dy; const v = Math.abs(x - W / 2) < CLOSE, hz = Math.abs(y - H / 2) < CLOSE; if (v) x = W / 2; if (hz) y = H / 2; this.guides(v, hz); return { ...from, snap: null, x: Math.min(1.2, Math.max(-0.2, x / W)), y: Math.min(1.2, Math.max(-0.2, y / H)) }; }
  private point(): void {
    let from: Layer | null = null; let op: Op | null = null; let start: [number, number] = [0, 0]; let mid: [number, number] = [0, 0]; let went = false; let two: { far: number; at: number; l: Layer; mx: number; my: number; cx: number; cy: number } | null = null; let took = false;
    const at = (e: PointerEvent): [number, number] => { const r = this.stage.getBoundingClientRect(); const [W, H] = this.o.size(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
    const pair = () => { const [a, b] = [...this.pts.values()]; return { far: Math.max(8, Math.hypot(b[0] - a[0], b[1] - a[1])), at: Math.atan2(b[1] - a[1], b[0] - a[0]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 }; };
    const act = (x: number, y: number, done: boolean): void => {
      if (!from || !op) return; const l = from; const [W, H] = this.o.size(); let n: Layer = l;
      if (op === 'move') n = this.moved(l, mid[0], mid[1], x - start[0], y - start[1]);
      else if (op === 'scale') n = { ...scaled(l, Math.hypot(x - mid[0], y - mid[1]) / Math.max(8, Math.hypot(start[0] - mid[0], start[1] - mid[1]))) };
      else if (op === 'turn') n = { ...l, turn: turned(l.turn + ((Math.atan2(y - mid[1], x - mid[0]) - Math.atan2(start[1] - mid[1], start[0] - mid[0])) * 180) / Math.PI) };
      else if (l.kind === 'shape') { const [lx, ly] = this.local(l, x, y); n = op === 'wide' ? { ...l, w: Math.min(2, Math.max(0.02, (2 * Math.abs(lx)) / W)) } : { ...l, h: Math.min(2, Math.max(0.02, (2 * Math.abs(ly)) / H)) }; }
      this.l = n; this.place(); this.o.onChange(n, done);
    };
    this.stage.addEventListener('pointerdown', (e) => {
      if (!this.o.ready() || (e.pointerType === 'mouse' && e.button !== 0)) return; const [x, y] = at(e); this.pts.set(e.pointerId, [x, y]); try { this.stage.setPointerCapture(e.pointerId); } catch { /* a pointer already gone */ }
      if (this.pts.size === 2 && this.l) { const q = pair(); const [W, H] = this.o.size(); const r = rectOf(this.l, W, H); two = { ...q, l: this.l, cx: r.cx, cy: r.cy }; went = true; return; } if (this.pts.size > 1) return;
      const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-op]'); const l = grip ? this.l : this.under(x, y); from = l; op = l ? ((grip?.dataset.op as Op | undefined) ?? 'move') : null; start = [x, y]; went = false; took = !!l && l !== this.l;
      if (l) { e.preventDefault(); const [W, H] = this.o.size(); const r = rectOf(l, W, H); mid = [r.cx, r.cy]; if (took) this.o.onPick(l.id); this.el.focus({ preventScroll: true }); }
    });
    this.stage.addEventListener('pointermove', (e) => {
      if (!this.pts.has(e.pointerId)) return; const [x, y] = at(e); this.pts.set(e.pointerId, [x, y]);
      if (two && this.pts.size === 2) { const q = pair(); const n = this.moved({ ...scaled(two.l, q.far / two.far), turn: turned(two.l.turn + ((q.at - two.at) * 180) / Math.PI) }, two.cx, two.cy, q.mx - two.mx, q.my - two.my); this.l = n; this.place(); this.o.onChange(n, false); return; }
      if (two || !from) return; if (!went && Math.hypot(x - start[0], y - start[1]) < 4) return; went = true; act(x, y, false);
    });
    const end = (e: PointerEvent) => {
      if (!this.pts.has(e.pointerId)) return; const [x, y] = at(e); this.pts.delete(e.pointerId); this.guides(false, false);
      if (two) { if (this.pts.size) { this.o.onChange(this.l!, true); } else { two = null; from = null; op = null; } return; }
      if (from && went) { if (e.type === 'pointerup') act(x, y, true); else { this.l = from; this.place(); this.o.onChange(from, true); } } else if (!from && !went && e.type === 'pointerup' && this.l) this.o.onPick(null); from = null; op = null; this.guides(false, false);
    };
    this.stage.addEventListener('pointerup', end); this.stage.addEventListener('pointercancel', end);
  }
  private key(e: KeyboardEvent): void {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; const l = this.l; if (!l || !d || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); e.stopPropagation();
    const [W, H] = this.o.size(); const r = rectOf(l, W, H); const s = e.shiftKey ? 0.05 : 0.01; const n = { ...l, snap: null, x: Math.min(1.2, Math.max(-0.2, r.cx / W + d[0] * s)), y: Math.min(1.2, Math.max(-0.2, r.cy / H + d[1] * s)) }; this.l = n; this.place(); this.o.onChange(n, true);
  }
}

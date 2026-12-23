// GIF — the preview: the project played on a canvas from its small pictures (frames.ts), drawn by the same rules the
// file is made by (project.ts: the order, the moments, the crop, the turn, the bars, the layers' times), so what is
// seen is what is saved. Nothing of the page can be drawn over the player's own picture on a phone or a Windows
// computer; here everything is the page's.
//
// Two ways of looking: `play` — the GIF as it will be, its layers taken by a tap (hands.ts); `crop` — the whole picture as it lies, with the crop's box and
// its eight handles over it (fingers, mouse and arrow keys; held to a shape when one is chosen).
import { h } from '../ui/dom';
import { t } from '../i18n';
import { drawBars, drawLayer, readyFor } from './draw';
import type { FrameStore, Pic } from './frames';
import { LayerHands } from './hands';
import type { Layer } from './layers';
import { stackAt } from './overlay';
import { cropPx, framesOf, fromView, meltOf, momentOf, placeOf, ratioOf, sideways, sizes, toView, viewSize, type Box, type GifProject, type Shape } from './project';

export interface PreviewOptions {
  /** The crop as the person drags it (not yet set down), and once the hand is lifted. */ onCrop?(b: Box, done: boolean): void;
  /** Another picture is shown: which of the GIF's, of how many. */ onFrame?(i: number, n: number): void;
  onPlaying?(on: boolean): void;
  /** A layer taken (null: let go), and changed on the picture (`done`: the hand is lifted). */ onPick?(id: string | null): void; onLayer?(l: Layer, done: boolean): void;
}
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'in';
const EDGES: Exclude<Edge, 'in'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** The crop's box moved by one of its handles (all in fractions of the picture as it lies), inside the picture, never
 *  smaller than `least`, held to `ratio` (the box's width over its height in those fractions) when there is one. */
export function dragBox(b: Box, e: Edge, dx: number, dy: number, ratio: number | null, least = 0.04): Box {
  if (e === 'in') return { ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) };
  const L = e.includes('w'), R = e.includes('e'), T = e.includes('n'), B = e.includes('s');
  let x0 = b.x + (L ? dx : 0), x1 = b.x + b.w + (R ? dx : 0), y0 = b.y + (T ? dy : 0), y1 = b.y + b.h + (B ? dy : 0);
  if (L) x0 = clamp(x0, 0, x1 - least); if (R) x1 = clamp(x1, x0 + least, 1); if (T) y0 = clamp(y0, 0, y1 - least); if (B) y1 = clamp(y1, y0 + least, 1);
  if (!ratio) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  // (Held to a shape: a corner grows from the corner across from it, a side from the middle of the side across from it.)
  const ax = L ? b.x + b.w : R ? b.x : b.x + b.w / 2, ay = T ? b.y + b.h : B ? b.y : b.y + b.h / 2;
  const roomW = L ? ax : R ? 1 - ax : 2 * Math.min(ax, 1 - ax), roomH = T ? ay : B ? 1 - ay : 2 * Math.min(ay, 1 - ay);
  const byW = (L || R) && (!(T || B) || (x1 - x0) / ratio >= y1 - y0); let w = byW ? x1 - x0 : (y1 - y0) * ratio;
  w = clamp(w, Math.min(least * Math.max(1, ratio), roomW, roomH * ratio), Math.min(roomW, roomH * ratio)); const hh = w / ratio;
  return { x: L ? ax - w : R ? ax : ax - w / 2, y: T ? ay - hh : B ? ay : ay - hh / 2, w, h: hh };
}

export class GifPreview {
  readonly el: HTMLElement; readonly canvas: HTMLCanvasElement;
  private box: HTMLElement; private frame = 0; private on = false; private raf = 0; private due = 0; private mode: 'play' | 'crop' = 'play'; private shape: Shape = 'free'; private last: Pic | null = null; private held: Box = { x: 0, y: 0, w: 1, h: 1 }; private ro: ResizeObserver; private dirty = false; private store: FrameStore | null = null; private hands: LayerHands; private css: [number, number] = [0, 0]; private asked = '';
  constructor(private p: GifProject, private o: PreviewOptions = {}) {
    this.canvas = h('canvas', { class: 'gif-canvas', role: 'img', 'aria-label': t('gifPreview') }) as HTMLCanvasElement;
    this.box = h('div', { class: 'gif-crop', hidden: true, role: 'group', 'aria-label': t('gifCropBox') }, h('div', { class: 'gif-crop-in', 'data-edge': 'in', tabindex: '0', role: 'button', 'aria-label': t('gifCropMove') }), ...EDGES.map((e) => h('div', { class: `gif-crop-h ${e}`, 'data-edge': e, tabindex: '0', role: 'button', 'aria-label': t('gifCropHandle') })));
    this.el = h('div', { class: 'gif-stage', dir: 'ltr' }, h('div', { class: 'gif-stage-pic' }, this.canvas, this.box)); this.grips();
    this.hands = new LayerHands(this.canvas.parentElement!, { size: () => this.css, ready: () => this.mode === 'play', seen: () => { const f = framesOf(this.p); return stackAt(this.p, f.order[Math.min(this.frame, f.order.length - 1)], f.n).map((x) => x.l); }, onPick: (id) => this.o.onPick?.(id), onChange: (l, done) => this.o.onLayer?.(l, done) });
    this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(this.el);
  }
  /** Where its pictures come from (none while a source is being opened). */
  use(s: FrameStore | null): void { this.store = s; this.last = null; this.draw(); }
  get playing(): boolean { return this.on; }
  /** The GIF's picture shown now, and how many there are. */
  get at(): [number, number] { const n = framesOf(this.p).order.length; return [Math.min(this.frame, n - 1), n]; }
  /** The source's moment on the screen. */
  get moment(): number { const f = framesOf(this.p); return momentOf(this.p, f.order[Math.min(this.frame, f.order.length - 1)]); }

  set(p: GifProject): void {
    const was = this.moment; const same = was >= p.a && was < p.b && (p.a !== this.p.a || p.b !== this.p.b || p.look.fps !== this.p.look.fps || p.speed !== this.p.speed || p.play !== this.p.play || p.soft !== this.p.soft || p.cuts !== this.p.cuts || p.holds !== this.p.holds); this.p = p;
    // (The moment on the screen stays on the screen when it still is in the range; else the GIF's first.)
    const f = framesOf(p); if (same) { const k = Math.round(((was - p.a) / p.speed) * p.look.fps); this.frame = placeOf(f, k); } else if (this.frame >= f.order.length || was < p.a || was >= p.b) this.frame = 0;
    this.hands.set(p.layers.find((l) => l.id === this.hands.layer?.id) ?? null); this.gather(); this.fit(); this.o.onFrame?.(...this.at);
  }
  /** The layer with the frame around it. */
  pick(id: string | null): void { this.hands.set(this.p.layers.find((l) => l.id === id) ?? null); this.draw(); }
  /** The fonts and pictures the layers need, drawn once they are here. */
  private gather(): void { const key = JSON.stringify([this.p.layers.map((l) => (l.kind === 'text' ? l.font : l.kind === 'picture' ? l.pic : l.kind)), [this.p.bars.top, this.p.bars.bottom].map((b) => b.on && !!b.text && b.font)]); if (key === this.asked) return; this.asked = key; void readyFor(this.p).then(() => { this.hands.place(); this.draw(); }); }
  look(mode: 'play' | 'crop', shape: Shape = this.shape): void { this.mode = mode; this.shape = shape; if (mode === 'crop') this.pause(); this.box.hidden = mode !== 'crop'; this.hands.place(); this.fit(); }
  play(): void { if (this.on) return; if (this.mode === 'crop') this.look('play'); this.on = true; this.due = 0; this.o.onPlaying?.(true); const tick = (now: number) => { if (!this.on) return; this.step(now); this.raf = requestAnimationFrame(tick); }; this.raf = requestAnimationFrame(tick); }
  pause(): void { if (!this.on) return; this.on = false; cancelAnimationFrame(this.raf); this.o.onPlaying?.(false); }
  /** To one of the GIF's pictures. */
  seek(i: number): void { const n = framesOf(this.p).order.length; this.frame = clamp(Math.round(i), 0, n - 1); this.draw(); this.o.onFrame?.(this.frame, n); }
  /** To a moment of the source (the nearest picture of the way forward). */
  seekTo(time: number): void { const f = framesOf(this.p); const k = clamp(Math.floor(((time - this.p.a) / this.p.speed) * f.fps + 1e-6), 0, f.n - 1); this.seek(placeOf(f, k)); }
  close(): void { this.pause(); this.ro.disconnect(); this.store = null; this.last = null; }

  /** The clock: the next picture when it is due AND there; one not decoded yet is waited for, never skipped over. */
  private step(now: number): void {
    const f = framesOf(this.p); const n = f.order.length; if (!this.due) this.due = now + 1000 / f.fps; if (now < this.due || !this.store) return;
    const next = (this.frame + 1) % n; const ahead = Array.from({ length: Math.min(n, 12) }, (_, j) => momentOf(this.p, f.order[(next + 1 + j) % n]));
    // (One that cannot be read at all is passed over in the end, or the GIF would stand still there for good.)
    const m = momentOf(this.p, f.order[next]); const there = this.store.at(m, ahead); if ((!there || !this.store.taken(m)) && (this.store.loading || now - this.due < 1500)) return;
    this.frame = next; this.due = Math.max(this.due + 1000 / f.fps, now); this.draw(); this.o.onFrame?.(next, n);
  }

  /** The canvas as large as fits, at the screen's own pixels. */
  private fit(): void {
    const S = sizes(this.p); const [w, hh] = this.mode === 'crop' ? viewSize(this.p) : [S.w, S.h]; const W = this.el.clientWidth, H = this.el.clientHeight; if (!W || !H) return;
    // (The handles stand half outside the picture: room is left for them.)
    const room = this.mode === 'crop' ? 24 : 0; const k = Math.min((W - room) / w, (H - room) / hh); const cw = Math.max(1, Math.floor(w * k)), ch = Math.max(1, Math.floor(hh * k)); const pic = this.canvas.parentElement!; pic.style.width = `${cw}px`; pic.style.height = `${ch}px`; this.css = [cw, ch];
    const d = Math.min(2, window.devicePixelRatio || 1); const pw = Math.max(1, Math.round(cw * d)), ph = Math.max(1, Math.round(ch * d)); if (this.canvas.width !== pw || this.canvas.height !== ph) { this.canvas.width = pw; this.canvas.height = ph; }
    this.draw(); this.place(); this.hands.place();
  }
  /** Drawn at the next frame of the screen, once however often it is asked. */
  draw(): void { if (this.dirty) return; this.dirty = true; requestAnimationFrame(() => { this.dirty = false; this.paint(); }); }
  /** The GIF's picture shown now by itself, small (also while the crop is set); null: none is there yet. */
  small(side: number): HTMLCanvasElement | null { const S = sizes(this.p); const k = Math.min(1, side / Math.max(S.w, S.h)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(S.w * k)); c.height = Math.max(1, Math.round(S.h * k)); return this.paint(c) ? c : null; }
  /** Drawn on the screen's canvas as it is looked at, or on another (`to`) as it will be saved. */
  private paint(to: HTMLCanvasElement | null = null): boolean {
    const c = to ?? this.canvas; const g = c.getContext('2d'); if (!g) return false; const p = this.p; const f = framesOf(p); const k = f.order[Math.min(this.frame, f.order.length - 1)]; const time = momentOf(p, k);
    const got = this.store?.at(time) ?? null; if (got) this.last = got; const pic = got ?? this.last; const W = c.width, H = c.height;
    // (A picture let go is 0 wide: the canvas keeps what it shows until another comes.)
    if (!pic?.width) return false; const shown = pic; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
    const put = (x: number, y: number, w: number, hh: number, src: Box, pic: Pic = shown) => {
      g.save(); g.beginPath(); g.rect(x, y, w, hh); g.clip(); g.translate(x + w / 2, y + hh / 2); g.rotate((p.turn * Math.PI) / 180); g.scale(p.flipH ? -1 : 1, p.flipV ? -1 : 1); const [dw, dh] = sideways(p) ? [hh, w] : [w, hh];
      g.drawImage(pic as unknown as CanvasImageSource, src.x * pic.width, src.y * pic.height, src.w * pic.width, src.h * pic.height, -dw / 2, -dh / 2, dw, dh); g.restore();
    };
    try {
      if (this.mode === 'crop' && !to) { put(0, 0, W, H, { x: 0, y: 0, w: 1, h: 1 }); const b = this.held; const [x0, y0, x1, y1] = [b.x * W, b.y * H, (b.x + b.w) * W, (b.y + b.h) * H]; g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, 0, W, y0); g.fillRect(0, y1, W, H - y1); g.fillRect(0, y0, x0, y1 - y0); g.fillRect(x1, y0, W - x1, y1 - y0); return true; }
      const S = sizes(p); const z = W / S.w; const [cw, ch, cx, cy] = cropPx(p); const at: [number, number, number, number, Box] = [0, S.top * z, S.pw * z, S.ph * z, { x: cx / p.src.w, y: cy / p.src.h, w: cw / p.src.w, h: ch / p.src.h }];
      put(...at); const melt = meltOf(f, k); if (melt) { const m = this.store?.at(momentOf(p, melt.k)); if (m?.width) { g.globalAlpha = melt.share; put(...at, m); g.globalAlpha = 1; } }
      drawBars(g, p, W, H); const stack = stackAt(p, k, f.n); for (const { l, share } of stack) drawLayer(g, l, W, H, share);
      // (The layer at hand is seen faintly outside its own moments, so that it can still be handled.)
      const own = this.hands.layer; if (own && !to && !this.on && !stack.some((x) => x.l.id === own.id)) drawLayer(g, own, W, H, 0.35);
      return true;
    } catch { this.last = null; return false; /* the picture was let go meanwhile: the next draw has another */ }
  }

  /* ---- the crop's box ---- */
  private place(b: Box = toView(this.p, this.p.crop)): void { if (this.box.hidden) return; this.held = b; this.draw(); const s = this.box.style; s.left = `${b.x * 100}%`; s.top = `${b.y * 100}%`; s.width = `${b.w * 100}%`; s.height = `${b.h * 100}%`; }
  private ratio(): number | null { const r = ratioOf(this.shape); if (!r) return null; const [w, hh] = viewSize(this.p); return (r * hh) / w; }
  private move(e: Edge, from: Box, dx: number, dy: number, done: boolean): Box { const b = dragBox(from, e, dx, dy, this.ratio()); this.place(b); this.o.onCrop?.(fromView(this.p, b), done); return b; }
  private grips(): void {
    this.box.addEventListener('pointerdown', (ev) => {
      const at = (ev.target as HTMLElement).closest<HTMLElement>('[data-edge]'); if (!at || (ev.pointerType === 'mouse' && ev.button !== 0)) return; ev.preventDefault(); at.focus({ preventScroll: true }); at.setPointerCapture(ev.pointerId);
      const from = toView(this.p, this.p.crop); const r = this.canvas.getBoundingClientRect(); const e = at.dataset.edge as Edge; const x0 = ev.clientX, y0 = ev.clientY;
      const go = (m: PointerEvent, done: boolean) => { if (m.pointerId === ev.pointerId) this.move(e, from, (m.clientX - x0) / r.width, (m.clientY - y0) / r.height, done); };
      const mv = (m: PointerEvent) => go(m, false); const end = (m: PointerEvent) => { if (m.pointerId !== ev.pointerId) return; at.removeEventListener('pointermove', mv); at.removeEventListener('pointerup', end); at.removeEventListener('pointercancel', end); if (m.type === 'pointerup') go(m, true); else { this.place(from); this.o.onCrop?.(fromView(this.p, from), true); } };
      at.addEventListener('pointermove', mv); at.addEventListener('pointerup', end); at.addEventListener('pointercancel', end);
    });
    this.box.addEventListener('keydown', (ev) => {
      const at = (ev.target as HTMLElement).closest<HTMLElement>('[data-edge]'); const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[ev.key]; if (!at || !d) return;
      ev.preventDefault(); ev.stopPropagation(); const s = ev.shiftKey ? 0.05 : 0.01; this.move(at.dataset.edge as Edge, toView(this.p, this.p.crop), d[0] * s, d[1] * s, true);
    });
  }
}

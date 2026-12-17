// A background of the reader's own (theme/bgLib.ts) drawn as the app's background: the same shape as a scene's run
// (theme/sceneHost.ts SceneRun) so the background's one canvas, its pause gate, frame cap, self-throttle and teardown
// (theme/animbg.ts) carry it unchanged. A picture is drawn once (fitted, placed, blurred, its veil laid over) and blitted
// after; a moving picture frame by frame through the web view's own decoder; a video through a <video> element that
// is never on the page, muted, looped, playing only while the background may move (paused when the window is hidden,
// another video plays, the battery is low, «less motion» is asked: then its frame of that moment stays). On Windows a
// video is mpv's (theme/bgMpv.ts: its window under the page, the canvas clear but for the veil and the scrim, measured
// on a frame mpv gives); a preview there shows its still.
// Text stays readable as over the scenes: each panel takes the least veil of the ground that keeps every text role at
// 4.9:1 over the worst place under it (the reader's own «panel tint» as its least), and text with no panel gets a halo
// and, where still short, a soft feathered dimming. A moving background is measured again every few seconds, each
// place keeping the worst it has shown lately (eased back slowly), so the veils do not flicker.
import { contrast, over, type RGBA } from './themes';
import { itemById, itemFile, thumbUrl, coloursOf, imageDecoder, lookOf, type BgItem, type Look } from './bgLib';
import type { SceneTheme, SceneDom, SceneScrim } from './sceneHost';
import { paintPicFx, bakeSheetBlur, type SheetBlur } from './wallFx';

const PANEL_TARGET = 4.9, BARE_TARGET = 4.8, HALO = 0.35;
/** A moving background's places measured again this often (ms). */
const MOVING_BAKE_MS = 2500;
const lum = (c: RGBA): number => { const f = (v: number): number => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const mix = (a: RGBA, b: RGBA, k: number): RGBA => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, 1];
const css = (c: RGBA, a = 1): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${+a.toFixed(4)})`;
function mk(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return [c, c.getContext('2d', { willReadFrequently: true })]; }
/** Live runs (the tests' leak check). */
let live = 0;
export const liveUserBgs = (): number => live;

type Frame = { close(): void; displayWidth: number; displayHeight: number; duration: number | null };
type Media = { kind: 'image'; bmp: ImageBitmap } | { kind: 'video'; v: HTMLVideoElement; url: string } | { kind: 'mpv'; c: import('./bgMpv').BgMpv } | { kind: 'anim'; dec: { decode(o: { frameIndex: number }): Promise<{ image: Frame }>; close(): void; tracks: { selectedTrack?: { frameCount: number } } }; frame: Frame | null; next: number; due: number; busy: boolean; n: number };

/** One side of a picture `d` long on a window `W` long, its focus `f` (0–1 of the picture): a picture larger than the
 *  window puts its focus in the middle when it can, and never moves so far that it would leave a bare edge — so the
 *  focus is always in view, at any window shape; a smaller one is placed by the same number (0 start, 1 end). */
export const placeSide = (W: number, d: number, f: number): number => (d > W ? Math.min(0, Math.max(W - d, W / 2 - f * d)) : (W - d) * f);
/** The rectangle a picture `mw`×`mh` takes on a canvas `w`×`h` (device pixels, `k` of them a CSS pixel), its focus
 *  `x`,`y`, zoomed `zoom` times. (A tile: one tile's rectangle, the pattern laid from it.) */
export function fitRect(fit: BgItem['fit'], mw: number, mh: number, w: number, h: number, k: number, x: number, y: number, zoom = 1): [number, number, number, number] {
  let dw: number, dh: number;
  if (fit === 'fill') { dw = w; dh = h; } else { const s = fit === 'cover' ? Math.max(w / mw, h / mh) : fit === 'contain' ? Math.min(w / mw, h / mh) : k; dw = mw * s; dh = mh * s; }
  dw *= zoom; dh *= zoom;
  if (fit === 'tile') return [w / 2 - x * dw, h / 2 - y * dh, dw, dh];
  return [placeSide(w, dw, x), placeSide(h, dh, y), dw, dh];
}
/** The canvas filter of a look (blur in device pixels): «none» when it has none. */
export function filterOf(l: Pick<Look, 'blur' | 'bri' | 'con' | 'sat'>, k: number): string {
  const f: string[] = [];
  if (l.blur > 0) f.push(`blur(${(l.blur * k).toFixed(1)}px)`);
  if (Math.abs(l.bri - 1) > 0.005) f.push(`brightness(${l.bri.toFixed(2)})`);
  if (Math.abs(l.con - 1) > 0.005) f.push(`contrast(${l.con.toFixed(2)})`);
  if (Math.abs(l.sat - 1) > 0.005) f.push(`saturate(${l.sat.toFixed(2)})`);
  return f.length ? f.join(' ') : 'none';
}
/** «Keep text readable»: the most a picture is dimmed by itself, and the contrast its brighter (or darker) places are
 *  brought to against the text. */
const GUARD_MAX = 0.6, GUARD_TARGET = 3.2;

export class UserBgRun {
  readonly fps: number; readonly resolution: number;
  dom: (() => SceneDom) | null = null; onScrim: ((s: SceneScrim) => void) | null = null; thumb = false; trapAfter = -1;
  veil: RGBA = [0, 0, 0, 1]; theme: SceneTheme | null = null;
  private base: HTMLCanvasElement | null = null; private dimCv: HTMLCanvasElement | null = null; private needBake = true; private dead = false;
  private vw = 0; private vh = 0; private cw = 0; private ch = 0; private lastT = -1; private running = false; private speed = 1; private nextBake = 0;
  /** The worst each measured place has shown lately (a moving background), as luminance far from the veil. */
  private env: Float32Array | null = null; private envDims = '';
  /** Throttled by the background (its frames came late): the glass made light, when the entry asks «auto». */
  private slowNow = false;
  private st = { draws: 0, drawMs: 0, bakes: 0, panelScrim: 0, scrimMax: 0 };
  constructor(public item: BgItem, private media: Media) {
    live++;
    this.fps = media.kind === 'image' ? 12 : 24;
    // (A blurred moving background needs fewer pixels: the blur hides them.)
    this.resolution = media.kind === 'image' ? 1 : item.blur >= 4 ? 0.5 : 0.75;
  }
  get kind(): BgItem['kind'] { return this.media.kind === 'mpv' ? 'video' : this.media.kind; }
  /** The look in use: the light one in light mode, when the entry has one. */
  get look(): Look { return lookOf(this.item, lum(this.veil) > 0.4); }
  /** «Keep text readable»: how much the picture is dimmed by itself now (measured at each bake). */
  private autoDim = 0;
  /** (Windows) mpv draws the video under the page: the canvas must be see-through, and is told the place to keep. */
  get clear(): boolean { return this.media.kind === 'mpv'; }
  mount(host: HTMLElement): void { if (this.media.kind === 'mpv') this.media.c.mount(host); }
  private get mw(): number { const m = this.media; return m.kind === 'image' ? m.bmp.width : m.kind === 'video' ? m.v.videoWidth : m.kind === 'mpv' ? this.item.w : m.frame?.displayWidth ?? this.item.w; }
  private get mh(): number { const m = this.media; return m.kind === 'image' ? m.bmp.height : m.kind === 'video' ? m.v.videoHeight : m.kind === 'mpv' ? this.item.h : m.frame?.displayHeight ?? this.item.h; }
  ui(_light: boolean): { accent?: RGBA; accent2?: RGBA; tint?: RGBA } | null { return coloursOf(this.item); }
  viewport(w: number, h: number): void { if (w === this.vw && h === this.vh) return; this.vw = w; this.vh = h; this.base = null; this.needBake = true; }
  pointer(_x: number, _y: number, _b: number): void { /* a picture does not answer the mouse */ }
  click(_x: number, _y: number): void { /* nor clicks */ }
  camera(_x: number, _y: number, _z: number): void { /* nor a camera */ }
  react(_k: number): void { /* nothing to react */ }
  setSpeed(k: number): void { this.speed = k > 0 ? k : 1; const m = this.media; if (m.kind === 'video') m.v.playbackRate = this.speed; else if (m.kind === 'mpv') m.c.speed(this.speed); }
  setTheme(t: SceneTheme): boolean {
    const key = JSON.stringify([t.ground, t.texts, t.panel]); const was = this.theme ? JSON.stringify([this.theme.ground, this.theme.texts, this.theme.panel]) : '';
    this.theme = t; if (key === was) return false;
    this.veil = [t.ground[0], t.ground[1], t.ground[2], 1]; this.base = null; this.needBake = true; this.env = null;
    if (this.media.kind === 'mpv') this.media.c.ground(`#${this.veil.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`);
    return true;
  }
  /** Playing or not, as the background's gate says (paused, still, held: not). */
  setRunning(on: boolean): void {
    if (this.dead || on === this.running) return; this.running = on; const m = this.media;
    if (m.kind === 'video') { if (on) { void m.v.play().catch(() => undefined); } else m.v.pause(); }
    else if (m.kind === 'mpv') m.c.run(on);
  }
  get playing(): boolean { const m = this.media; return m.kind === 'video' ? !m.v.paused : m.kind === 'mpv' ? m.c.playing : m.kind === 'anim' ? this.running : false; }
  /** The background's frames came late (or no longer): «auto» light glass follows it. */
  throttled(on: boolean): void { this.slowNow = on; this.glass(); }
  /** Light glass now: chosen, or «auto» for a moving background that the computer cannot keep up with. */
  get glassLight(): boolean { const l = this.look.light; return l === 'on' || (l === 'auto' && this.media.kind !== 'image' && this.slowNow); }
  private glass(): void {
    if (!this.dom) return; const html = document.documentElement; const on = !this.dead && this.glassLight;
    if (html.classList.contains('abg-glasslight') !== on) html.classList.toggle('abg-glasslight', on);
  }
  /** Time passes (ms): true when a new frame is there to draw. */
  step(dtMs: number): boolean {
    const m = this.media; if (this.dead) return false;
    if (this.trapAfter >= 0 && this.st.draws >= this.trapAfter) throw new Error('user background stopped (test trap)');
    if (m.kind === 'video') { const t = m.v.currentTime; if (t !== this.lastT) { this.lastT = t; return true; } return false; }
    // (mpv's frame for the scrim came: measured again; the picture itself is mpv's, never drawn here.)
    if (m.kind === 'mpv') { if (m.c.fresh) { m.c.fresh = false; this.needBake = true; return true; } return false; }
    if (m.kind === 'anim') {
      m.due -= dtMs * this.speed;
      if (m.due <= 0 && !m.busy && this.running) {
        m.busy = true; const idx = m.next;
        void m.dec.decode({ frameIndex: idx }).then(({ image }) => {
          m.busy = false; if (this.dead) { image.close(); return; }
          m.frame?.close(); m.frame = image; m.next = (idx + 1) % Math.max(1, m.n);
          // (A frame's own time, at least a 24th of a second: the background draws no faster.)
          m.due = Math.max(1000 / 24, (image.duration ?? 100_000) / 1000); this.fresh = true;
        }, () => { m.busy = false; m.due = 1000; });
      }
      if (this.fresh) { this.fresh = false; return true; }
      return false;
    }
    return false;
  }
  private fresh = false;
  rebake(): void { this.needBake = true; }
  /** The raised sheet's place and blur (CSS pixels of the window; null: none): the still picture drawn again when it changes. */
  sheet: SheetBlur | null = null;
  setSheet(v: SheetBlur | null): void { if (JSON.stringify(v) === JSON.stringify(this.sheet)) return; this.sheet = v; this.base = null; this.needBake = true; }
  /** The picture as it is laid on the canvas: the ground, the media fitted and placed (blurred), its veil. */
  private paintMedia(g: CanvasRenderingContext2D, w: number, h: number, k: number): void {
    const m = this.media; const it = this.look; const src: CanvasImageSource | null = m.kind === 'image' ? m.bmp : m.kind === 'video' ? m.v : m.kind === 'mpv' ? m.c.still : m.frame as unknown as CanvasImageSource | null;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
    g.fillStyle = css(this.veil); g.fillRect(0, 0, w, h);
    if (src && this.mw && this.mh) {
      let [x, y, dw, dh] = fitRect(it.fit, this.mw, this.mh, w, h, k, it.x, it.y, it.zoom);
      const b = it.blur * k; g.filter = filterOf(it, k);
      g.imageSmoothingQuality = 'high';
      if (it.fit === 'tile') {
        // (Tiles: the pattern laid from the tile round the focus — past the canvas by the blur's reach, so a blur has no
        //  soft edge to show.)
        const pat = g.createPattern(src, 'repeat');
        if (pat) { pat.setTransform(new DOMMatrix([dw / this.mw, 0, 0, dh / this.mh, x, y])); g.fillStyle = pat; g.fillRect(-b * 3, -b * 3, w + b * 6, h + b * 6); }
      } else {
        // (Blurred: a little larger, so the blur's soft edge falls outside the window; the canvas reaches past it too.)
        if (b > 0 && it.fit !== 'contain' && it.fit !== 'center') { x -= b * 2; y -= b * 2; dw += b * 4; dh += b * 4; }
        g.drawImage(src, x, y, dw, dh);
      }
      g.filter = 'none';
      // (A tint: the colour laid over the picture's colours, its light and dark kept.)
      if (it.tint && it.tintAmt > 0) { g.globalCompositeOperation = 'color'; g.globalAlpha = it.tintAmt; g.fillStyle = it.tint; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; }
    }
    // (The computer's raised sheet blurred over a still picture — theme/wallFx.ts —: baked here once, never a live
    //  backdrop blur over the whole page, which is drawn again at every scrolled frame.)
    const sh = this.sheet; if (sh && m.kind === 'image' && src) bakeSheetBlur(g, w, h, k, sh);
    // (Its opacity, vignette and grain — theme/wallFx.ts —: baked with it.)
    paintPicFx(g, w, h, k, it.fx, this.veil);
    if (it.dim > 0) { g.fillStyle = css(this.veil, it.dim); g.fillRect(0, 0, w, h); }
  }
  render(g: CanvasRenderingContext2D, w: number, h: number, k: number): void {
    if (this.dead) return; const t0 = performance.now();
    const m = this.media; const now = performance.now();
    if (m.kind === 'mpv') {
      // (mpv's picture under the clear canvas: only the dimming here; the scrim measured on mpv's last frame, laid out
      // as the canvas would have drawn it.)
      if (this.cw !== w || this.ch !== h) { this.cw = w; this.ch = h; this.needBake = true; }
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
      paintPicFx(g, w, h, k, this.look.fx, this.veil);
      const dm = this.look.dim; if (dm > 0) { g.fillStyle = css(this.veil, dm); g.fillRect(0, 0, w, h); }
      if (this.needBake && m.c.still) { const [c, cg] = mk(w, h); if (cg) { this.paintMedia(cg, w, h, k); this.bake(c, w, h, k); } }
    } else {
      if (m.kind === 'image') {
        if (!this.base || this.cw !== w || this.ch !== h) { const [c, cg] = mk(w, h); if (cg) this.paintMedia(cg, w, h, k); this.base = c; this.cw = w; this.ch = h; this.needBake = true; }
        g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.base, 0, 0);
      } else { this.paintMedia(g, w, h, k); this.cw = w; this.ch = h; }
      if (this.needBake || (m.kind !== 'image' && this.running && now > this.nextBake)) { this.nextBake = now + MOVING_BAKE_MS; this.bake(g.canvas as HTMLCanvasElement, w, h, k); }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.autoDim > 0) { g.fillStyle = css(this.veil, this.autoDim); g.fillRect(0, 0, w, h); }
    if (this.dimCv) g.drawImage(this.dimCv, 0, 0);
    this.st.draws++; this.st.drawMs += performance.now() - t0;
  }
  /** The contrast rule (as a scene's, theme/sceneHost.ts bake): each panel its veil, bare text its halo and dimming. */
  private bake(frame: HTMLCanvasElement, cw: number, ch: number, k: number): void {
    this.needBake = false; this.st.bakes++; const t = this.theme; if (!t) return;
    const GW = Math.max(4, Math.round(cw / 20)), GH = Math.max(3, Math.round(ch / 20));
    const [, mg] = mk(GW, GH); if (!mg) return;
    mg.imageSmoothingQuality = 'high'; mg.drawImage(this.media.kind === 'image' && this.base ? this.base : frame, 0, 0, cw, ch, 0, 0, GW, GH);
    const d = mg.getImageData(0, 0, GW, GH).data; const vl = lum(this.veil);
    // (Moving: each place keeps the worst it has shown — eased back a little each time —; and its neighbours'.)
    const moving = this.media.kind !== 'image'; const dims = `${GW}x${GH}`;
    if (moving && (this.envDims !== dims || !this.env)) { this.env = new Float32Array(GW * GH * 3); this.envDims = dims; for (let i = 0; i < GW * GH; i++) for (let j = 0; j < 3; j++) this.env[i * 3 + j] = d[i * 4 + j]; }
    const env = this.env;
    if (moving && env) for (let i = 0; i < GW * GH; i++) {
      const cur: RGBA = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], 1]; const old: RGBA = [env[i * 3], env[i * 3 + 1], env[i * 3 + 2], 1];
      const keep = Math.abs(lum(old) - vl) > Math.abs(lum(cur) - vl) ? mix(old, cur, 0.15) : cur; for (let j = 0; j < 3; j++) env[i * 3 + j] = keep[j];
    }
    const raw = (x: number, y: number): RGBA => { const i = Math.min(GH - 1, Math.max(0, y)) * GW + Math.min(GW - 1, Math.max(0, x)); return env ? [env[i * 3], env[i * 3 + 1], env[i * 3 + 2], 1] : [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], 1]; };
    const look = this.look; const texts0 = t.texts.length ? t.texts : [[128, 128, 128, 1] as RGBA];
    // («Keep text readable»: the picture's places farthest from the ground — the brightest in dark mode, the darkest in
    //  light — taken at their upper quarter, and the picture dimmed toward the ground until they read at GUARD_TARGET
    //  against the text; never more than GUARD_MAX. Off: as the reader set it.)
    this.autoDim = 0;
    if (look.guard) {
      const ls: number[] = []; for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) ls.push(Math.abs(lum(raw(x, y)) - vl));
      const order = ls.map((v, i) => [v, i] as const).sort((a, z) => a[0] - z[0]); const q = order[Math.min(order.length - 1, Math.floor(order.length * 0.75))][1];
      const c = raw(q % GW, Math.floor(q / GW)); const okAt = (x: number): boolean => { const b = mix(c, this.veil, x); return texts0.every((tx) => contrast(tx, b) >= GUARD_TARGET); };
      if (!okAt(0)) { if (!okAt(GUARD_MAX)) this.autoDim = GUARD_MAX; else { let lo = 0, hi = GUARD_MAX; for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (okAt(mid)) hi = mid; else lo = mid; } this.autoDim = hi; } }
    }
    const ad = this.autoDim;
    const at = (x: number, y: number): RGBA => (ad > 0 ? mix(raw(x, y), this.veil, ad) : raw(x, y));
    const far = (c: RGBA): number => Math.abs(lum(c) - vl);
    const cell = (x: number, y: number): RGBA => { let c = at(x, y); if (!moving) return c; for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) { const e = at(x + dx, y + dy); if (far(e) > far(c)) c = e; } return c; };
    const texts = t.texts.length ? t.texts : [[128, 128, 128, 1] as RGBA];
    const least = (ok: (x: number) => boolean): number => { if (ok(0)) return 0; let lo = 0, hi = 1; for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; } return hi; };
    const cx = GW / cw * k, cy = GH / ch * k;
    const cellsOf = (r: { x: number; y: number; w: number; h: number }): RGBA[] => { const out: RGBA[] = []; const x0 = Math.floor(r.x * cx), x1 = Math.floor((r.x + r.w) * cx), y0 = Math.floor(r.y * cy), y1 = Math.floor((r.y + r.h) * cy); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x >= 0 && y >= 0 && x < GW && y < GH) out.push(cell(x, y)); return out; };
    const dom = this.dom ? this.dom() : null;
    // (Light glass: panels lose their blur, so they take a little more of the ground.)
    const floor = Math.min(0.9, look.veil + (this.glassLight ? 0.25 : 0));
    const panels = (dom?.panels ?? []).map((p) => {
      const pt = p.tint; let need = p.floor ?? floor;
      const cs = p.text?.length ? p.text.flatMap(cellsOf) : cellsOf(p);
      for (const c of cs) need = Math.max(need, least((s) => { const b = mix(over(pt, c), this.veil, s); return texts.every((tx) => contrast(tx, b) >= PANEL_TARGET); }));
      return Math.min(1, need);
    });
    this.st.panelScrim = panels.reduce((a, b) => Math.max(a, b), 0);
    const bare = dom ? dom.bare : this.thumb ? [] : [{ x: 0, y: 0, w: cw / k, h: ch / k }];
    const out: { x: number; y: number; w: number; h: number; a: number }[] = [];
    // (Panels and bare text keep their contrast rule even with «Keep text readable» off: off stops only the whole
    //  picture's dimming — never text left unreadable on a bright picture.)
    for (const r of bare) {
      const cs = cellsOf(r); if (!cs.length) continue;
      const worst = cs.reduce((a, c) => (far(c) > far(a) ? c : a), cs[0]);
      const need = least((x) => { const b = mix(mix(worst, this.veil, x), this.veil, dom ? HALO : 0); return texts.every((tx) => contrast(tx, b) >= BARE_TARGET); });
      if (need > 0) out.push({ ...r, a: need });
    }
    this.st.scrimMax = out.reduce((a, b) => Math.max(a, b.a), 0); this.dimCv = null;
    if (out.length) {
      const blur = 26 * k; const [mp, mpg] = mk(cw, ch);
      if (mpg) {
        const off = cw + ch + 100;
        for (const r of out) {
          mpg.shadowColor = css(this.veil, r.a); mpg.shadowBlur = blur; mpg.shadowOffsetX = off; mpg.fillStyle = '#000';
          const x = r.x * k - blur * 0.6, y = r.y * k - blur * 0.6, w = r.w * k + blur * 1.2, h = r.h * k + blur * 1.2;
          mpg.beginPath(); if (mpg.roundRect) mpg.roundRect(x - off, y, w, h, blur); else mpg.rect(x - off, y, w, h); mpg.fill();
        }
        this.dimCv = mp;
      }
    }
    this.glass();
    this.onScrim?.({ panels, max: this.st.panelScrim });
  }
  stats(): Record<string, unknown> { return { kind: this.media.kind, item: this.item.id, playing: this.playing, running: this.running, draws: this.st.draws, drawMs: this.st.draws ? this.st.drawMs / this.st.draws : 0, bakes: this.st.bakes, panelScrim: +this.st.panelScrim.toFixed(3), scrimMax: +this.st.scrimMax.toFixed(3), autoDim: +this.autoDim.toFixed(3), glassLight: this.glassLight, sheetBlur: this.sheet?.blur ?? 0, live, steps: this.st.draws, stepMs: 0 }; }
  resetStats(): void { this.st.draws = 0; this.st.drawMs = 0; }
  hash(): number { return 0; }
  free(): void {
    if (this.dead) return; this.dead = true; live--;
    const m = this.media;
    if (m.kind === 'image') m.bmp.close();
    else if (m.kind === 'video') { m.v.pause(); m.v.removeAttribute('src'); m.v.load(); URL.revokeObjectURL(m.url); }
    else if (m.kind === 'mpv') m.c.close();
    else { m.frame?.close(); m.frame = null; try { m.dec.close(); } catch { /* closed */ } }
    this.base = this.dimCv = null; this.env = null;
    if (this.dom && document.documentElement.classList.contains('abg-glasslight')) document.documentElement.classList.remove('abg-glasslight');
  }
}

export class MissingBg extends Error { readonly ktKind = 'missing'; }
/** A background of the library opened (`id`, or «~draft»: the controls sheet's): its file read from the app's storage
 *  and made ready to draw (`page`: the app's own background, not a preview). Throws MissingBg when the entry or its file
 *  is not here (a restored backup), or the file cannot be read. */
export async function openUserBg(id: string, page = false): Promise<UserBgRun> {
  const it = itemById(id); if (!it) throw new MissingBg(`no background «${id}» in the library`);
  const Dec = imageDecoder();
  // (Windows: a video is mpv's — the page's background through bgMpv.ts, a preview as its still.)
  if (it.kind === 'video' && (await import('../ui/videoStill')).mpvOnly()) {
    if (!page) { const u = await thumbUrl(it.id); let bmp: ImageBitmap; try { bmp = await createImageBitmap(await (await fetch(u)).blob()); } catch { throw new MissingBg('the still cannot be read'); } return new UserBgRun(it, { kind: 'image', bmp }); }
    const blob = await itemFile(it); if (!blob) throw new MissingBg(`the file of «${it.id}» is not in the app's storage`);
    try { return new UserBgRun(it, { kind: 'mpv', c: await (await import('./bgMpv')).openBgMpv(it, blob) }); } catch (e) { throw new MissingBg(`mpv cannot play it: ${String((e as Error).message ?? e)}`); }
  }
  const blob = await itemFile(it); if (!blob) throw new MissingBg(`the file of «${it.id}» is not in the app's storage`);
  if (it.kind === 'video') {
    const v = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.disablePictureInPicture = true;
    v.setAttribute('aria-hidden', 'true'); const url = URL.createObjectURL(blob); v.src = url;
    try {
      await new Promise<void>((res, rej) => { const done = (ok: boolean) => { clearTimeout(tm); v.removeEventListener('loadeddata', y); v.removeEventListener('error', n); if (ok) res(); else rej(new MissingBg('the video cannot be read')); }; const y = () => done(true), n = () => done(false); const tm = window.setTimeout(() => done(false), 15_000); v.addEventListener('loadeddata', y); v.addEventListener('error', n); });
    } catch (e) { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); throw e; }
    return new UserBgRun(it, { kind: 'video', v, url });
  }
  if (it.kind === 'anim' && Dec) {
    const dec = new Dec({ data: new Uint8Array(await blob.arrayBuffer()), type: it.type });
    try {
      await dec.tracks.ready; const { image } = await dec.decode({ frameIndex: 0 });
      return new UserBgRun(it, { kind: 'anim', dec, frame: image, next: 1, due: Math.max(1000 / 24, (image.duration ?? 100_000) / 1000), busy: false, n: dec.tracks.selectedTrack?.frameCount ?? 1 });
    } catch { try { dec.close(); } catch { /* closed */ } throw new MissingBg('the moving picture cannot be read'); }
  }
  let bmp: ImageBitmap; try { bmp = await createImageBitmap(blob); } catch { throw new MissingBg('the picture cannot be read'); }
  // (A picture far larger than this screen can show: made smaller once, to its size — kept so, not drawn from the
  //  large one at every draw.)
  const cap = Math.ceil(Math.max(screen.width || innerWidth, screen.height || innerHeight, 640) * Math.min(2, Math.max(1, devicePixelRatio || 1)) * 1.5);
  if (Math.max(bmp.width, bmp.height) > cap) {
    const s = cap / Math.max(bmp.width, bmp.height);
    try { const small = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * s), resizeHeight: Math.round(bmp.height * s), resizeQuality: 'high' }); bmp.close(); bmp = small; } catch { /* kept as it is */ }
  }
  return new UserBgRun(it, { kind: 'image', bmp });
}

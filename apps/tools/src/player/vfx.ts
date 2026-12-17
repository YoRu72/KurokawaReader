// The picture, another player's way: brightness, contrast, saturation, hue (the browser's own filters),
// gamma, sharpness and colour temperature (an SVG filter of the app's), presets of them, rotation, mirroring and
// cropping to a ratio. On mpv: its own picture controls, and its filters for what it has no control for (temperature,
// sepia, the negative), the direct decoder left while any of it is on (picMath.ts directSwap).
import { getPrefs, DEFAULT_FILTERS, type PlayerPrefs } from './prefs';
import { mpvVf, mpvDecoding } from './mpvOptions';
import { mpvSharpen, pageSharpen, mpvLookVf, directSwap } from './picMath';

type F = PlayerPrefs['filters'];
// (REX's looks added — pastel to deep black —, its mpv values as these sliders': 100 + its offset, its hue × 1.8°.)
export const FILTER_PRESETS: Record<string, Partial<F> & { css?: string; look?: 'sepia' | 'invert' }> = {
  vivid: { saturation: 135, contrast: 112, sharpness: 25 },
  cinema: { contrast: 115, saturation: 90, temperature: 12, gamma: 92 },
  warm: { temperature: 30, saturation: 105 },
  cool: { temperature: -30 },
  soft: { contrast: 92, sharpness: 0, brightness: 104 },
  sharp: { sharpness: 60, contrast: 106 },
  night: { brightness: 80, temperature: 40, contrast: 95 },
  anime: { saturation: 118, contrast: 108, sharpness: 35, gamma: 96 },
  pastel: { brightness: 110, saturation: 85, contrast: 90, gamma: 105 },
  dramatic: { brightness: 90, saturation: 115, contrast: 130, gamma: 90 },
  nostalgic: { brightness: 105, saturation: 80, contrast: 110, hue: 36 },
  ghibli: { brightness: 108, saturation: 115, contrast: 95, gamma: 105, hue: 9 },
  neon: { brightness: 105, saturation: 140, contrast: 120 },
  deepblack: { brightness: 85, saturation: 105, contrast: 125, gamma: 85 },
  grey: { saturation: 0 },
  sepia: { css: 'sepia(0.85)', look: 'sepia' },
  invert: { css: 'invert(1) hue-rotate(180deg)', look: 'invert' },
};
export const CROPS = ['', '16:9', '16:10', '4:3', '5:4', '1:1', '1.85:1', '2.21:1', '2.35:1', '2.39:1'];
const ratio = (r: string) => { const [a, b] = r.split(':').map(Number); return a && b ? a / b : 0; };

let seq = 0;
type Mpv = { set(n: string, v: string | number): void };
/** One player's picture: its filters, its SVG filter (made when gamma, sharpness or temperature are used). */
export class Picture {
  private svg: SVGSVGElement | null = null; private id = `kt-fx-${++seq}`;
  /** (mpv) its filters for the look and for the mirroring; whether each part needs mpv to draw; the direct decoder left. */
  private vfLook: string[] = []; private vfFlip: string[] = []; private drawsLook = false; private drawsFrame = false; private swapped = false;
  /** `directChosen`: the direct decoder is the one chosen (Android); `onSwap`: it was left (true) or taken back. */
  constructor(private video: HTMLVideoElement, private layer: HTMLElement, private o: { directChosen?: () => boolean; onSwap?: (toCopy: boolean) => void } = {}) {}
  private mpv(): Mpv | undefined { return (this.video as HTMLVideoElement & { _mpv?: Mpv })._mpv; }
  private ensureSvg(): SVGSVGElement {
    if (this.svg) return this.svg;
    const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute';
    svg.innerHTML = `<filter id="${this.id}" color-interpolation-filters="sRGB"><feComponentTransfer result="g"><feFuncR type="gamma" amplitude="1" exponent="1"/><feFuncG type="gamma" amplitude="1" exponent="1"/><feFuncB type="gamma" amplitude="1" exponent="1"/></feComponentTransfer><feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0" result="t"/><feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix="0 0 0 0 1 0 0 0 0"/></filter>`;
    this.layer.append(svg); this.svg = svg; return svg;
  }
  /** (mpv) the decoder moved off «direct» while mpv must draw something, and back after; then the filter chain. */
  private settle(m: Mpv): void {
    const d = directSwap(!!this.o.directChosen?.(), this.drawsLook || this.drawsFrame, this.swapped);
    if (d) { const p = getPrefs(); const to = mpvDecoding('android', d === 'toCopy' ? { ...p, hwdec: 'hw' } : p);
      // (Out of direct: the copying decoder first, then mpv's own output; back: the direct output first.)
      if (d === 'toCopy') { m.set('hwdec', to.hwdec); m.set('vo', to.vo); } else { m.set('vo', to.vo); m.set('hwdec', to.hwdec); }
      this.swapped = d === 'toCopy'; this.o.onSwap?.(this.swapped); }
    m.set('vf', mpvVf(getPrefs(), [...this.vfFlip, ...this.vfLook])); // (the 10-bit to 8-bit conversion kept first)
  }
  /** The decoder chosen again (the decoder sheet): whether to leave «direct» is weighed afresh. */
  recheck(): void { const m = this.mpv(); if (!m) return; this.swapped = false; this.settle(m); }
  /** The filters, the extra brightness of a swipe (`swipe`), and a preset's own look. */
  apply(f: F, swipe = 1, preset = ''): void {
    const p = preset ? FILTER_PRESETS[preset] : undefined;
    const v = { ...f, ...(p ?? {}) } as F;
    // (mpv: its own picture controls — brightness, contrast, saturation, gamma, hue, -100…100 —, sharpening or a blur by
    // its «sharpen»; the temperature, sepia and the negative by its filters — the page's CSS would not reach a picture
    // drawn under the page.)
    const m = this.mpv();
    if (m) { const c = (x: number) => Math.max(-100, Math.min(100, Math.round(x)));
      const hue = ((((v.hue + (p?.look === 'invert' ? 180 : 0)) + 180) % 360) + 360) % 360 - 180;
      m.set('brightness', c(((swipe * v.brightness) / 100 - 1) * 100)); m.set('contrast', c(v.contrast - 100)); m.set('saturation', c(v.saturation - 100)); m.set('gamma', c(v.gamma - 100)); m.set('hue', c((hue / 180) * 100));
      m.set('sharpen', mpvSharpen(v.sharpness).toFixed(2)); this.vfLook = mpvLookVf(v.temperature, p?.look ?? '');
      const D = DEFAULT_FILTERS; this.drawsLook = !!p?.look || swipe !== 1 || (Object.keys(D) as (keyof F)[]).some((k) => Math.round(v[k]) !== D[k]);
      this.settle(m); return; }
    const css = [swipe !== 1 || v.brightness !== 100 ? `brightness(${(swipe * v.brightness) / 100})` : '', v.contrast !== 100 ? `contrast(${v.contrast / 100})` : '', v.saturation !== 100 ? `saturate(${v.saturation / 100})` : '', v.hue ? `hue-rotate(${v.hue}deg)` : '', p?.css ?? ''].filter(Boolean);
    const needSvg = v.gamma !== 100 || v.sharpness || v.temperature;
    if (needSvg) {
      const svg = this.ensureSvg(); const e = 1 / Math.max(0.2, v.gamma / 100);
      svg.querySelectorAll('feFuncR, feFuncG, feFuncB').forEach((n) => n.setAttribute('exponent', e.toFixed(3)));
      const k = v.temperature / 100 * 0.18; svg.querySelector('feColorMatrix')!.setAttribute('values', `${1 + k} 0 0 0 0 0 1 0 0 0 0 0 ${1 - k} 0 0 0 0 0 1 0`);
      // (Below 0 the kernel averages the pixel with its four neighbours: a soften, not a sharpen.)
      const s = pageSharpen(v.sharpness); svg.querySelector('feConvolveMatrix')!.setAttribute('kernelMatrix', `0 ${-s} 0 ${-s} ${1 + 4 * s} ${-s} 0 ${-s} 0`);
      css.unshift(`url(#${this.id})`);
    }
    this.video.style.filter = css.join(' ');
  }
  /** Rotation, mirroring, zoom (0.5…8) and pan, one axis stretched (`scaleX`, `scaleY`), and a crop to a ratio (the
   *  picture scaled so the ratio fills the frame). The pan is mpv's unit — a share of the zoomed picture —; `size`
   *  is the picture's size on screen at 100 % (the page moves it by that); `fill`: the aspect «Crop to fill». */
  transform(o: { rotate: number; flipH: boolean; flipV: boolean; zoom: number; panX: number; panY: number; crop: string; scaleX?: number; scaleY?: number; size?: { w: number; h: number }; fill?: boolean }): string {
    const m = this.mpv(); const sx = o.scaleX ?? 1, sy = o.scaleY ?? 1;
    if (m) {
      // (mpv: turned, zoomed (its zoom is a power of two), moved, each axis scaled, mirrored by its filters; a crop to a
      // ratio — and the aspect «Crop to fill» — by its pan-and-scan.)
      const r = ratio(o.crop);
      m.set('video-rotate', ((o.rotate % 360) + 360) % 360); m.set('video-zoom', Math.log2(Math.max(0.1, o.zoom)).toFixed(3));
      m.set('video-pan-x', o.panX.toFixed(4)); m.set('video-pan-y', o.panY.toFixed(4));
      m.set('video-scale-x', sx.toFixed(3)); m.set('video-scale-y', sy.toFixed(3));
      this.vfFlip = [o.flipH ? 'hflip' : '', o.flipV ? 'vflip' : ''].filter(Boolean);
      this.drawsFrame = o.flipH || o.flipV || o.zoom !== 1 || !!o.panX || !!o.panY || sx !== 1 || sy !== 1 || !!r;
      this.settle(m); m.set('panscan', r || o.fill ? 1 : 0); return '';
    }
    const vw = this.video.videoWidth || 16, vh = this.video.videoHeight || 9; const box = this.video.getBoundingClientRect();
    let cropScale = 1;
    const r = ratio(o.crop); if (r) { const src = vw / vh; cropScale = r > src ? r / src : src / r; cropScale = Math.min(cropScale, 3); }
    // A quarter turn: the picture scaled to fit the turned frame.
    let turnScale = 1; if (o.rotate % 180 && box.width && box.height) { const wv = Math.min(box.width, box.height * vw / vh), hv = wv * vh / vw; turnScale = Math.min(box.width / hv, box.height / wv); }
    const k = o.zoom * cropScale * turnScale; const tx = (o.size?.w ?? box.width) * k * sx * o.panX, ty = (o.size?.h ?? box.height) * k * sy * o.panY;
    const parts = [tx || ty ? `translate(${Math.round(tx * 10) / 10}px, ${Math.round(ty * 10) / 10}px)` : '', o.rotate ? `rotate(${o.rotate}deg)` : '', `scale(${(o.flipH ? -1 : 1) * k * sx}, ${(o.flipV ? -1 : 1) * k * sy})`];
    const t = parts.filter(Boolean).join(' '); this.video.style.transform = t === 'scale(1, 1)' ? '' : t; return this.video.style.transform;
  }
  dispose(): void { this.svg?.remove(); }
}

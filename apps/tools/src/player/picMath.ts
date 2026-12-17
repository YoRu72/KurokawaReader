// The picture's framing and look as numbers, the other player's way (REX): zoom from half size to 8× (mpv's
// video-zoom −1…3), the pan in mpv's own unit (a share of the zoomed picture) held so the picture never leaves the
// screen, a stretch of one axis, aspect ratios typed by the reader, the filters mpv can draw, and when the direct
// decoder has to give way to one that draws them.

export const ZOOM_MIN = 0.5, ZOOM_MAX = 8;
export const clampZoom = (z: number): number => (Number.isFinite(z) ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)) : 1);
/** (A zoom this close to 100 % is 100 %: a pinch back to the start lands on it.) */
export const snapZoom = (z: number): number => { const c = clampZoom(z); return Math.abs(c - 1) < 0.01 ? 1 : c; };
/** The furthest the picture may move each way at this zoom: its edge reaches the screen's, no further. */
export const maxPan = (zoom: number): number => Math.max(0, (zoom - 1) / (2 * zoom));
/** `keep`: a pan already further out (a slider's offset, free of the limit) that a pinch may keep but not pass. */
export const clampPan = (p: number, zoom: number, keep = 0): number => { const m = Math.max(maxPan(zoom), Math.abs(keep)); return Math.max(-m, Math.min(m, p)) || 0; };
/** (REX's own feel: the picture moves 2.2× the finger, the same at 150 % and at 400 %.) */
export const PAN_SENSITIVITY = 2.2;
/** The pan after a finger moved `dPx`, the picture `sizePx` wide (or high) at 100 % on screen. */
export const panBy = (pan: number, dPx: number, sizePx: number, zoom: number, keep = 0): number => (sizePx > 0 && zoom > 0 ? clampPan(pan + (dPx * PAN_SENSITIVITY) / (sizePx * zoom), zoom, keep) : pan);
/** A slider's pan (−1…1, free: it may move the picture past an edge, out of a camera cut-out). */
export const PAN_SLIDER = 1;
/** One axis stretched alone (REX's «Advanced zoom»): 50 %…200 %. */
export const SCALE_MIN = 0.5, SCALE_MAX = 2;
export const clampScale = (s: number): number => (Number.isFinite(s) && s > 0 ? Math.max(SCALE_MIN, Math.min(SCALE_MAX, s)) : 1);
/** The picture's size inside a box at 100 % (fitted, its bars left out). */
export function fitted(bw: number, bh: number, ar: number): { w: number; h: number } {
  if (!(bw > 0 && bh > 0)) return { w: 0, h: 0 }; if (!(ar > 0)) return { w: bw, h: bh };
  return bw / bh > ar ? { w: bh * ar, h: bh } : { w: bw, h: bw / ar };
}

/** The aspect ratios offered (REX's presets; 2.35 and 2.39 written as mpv takes them). */
export const ASPECT_PRESETS = ['4:3', '16:9', '16:10', '21:9', '32:9', '1.85:1', '2.35:1', '2.39:1'] as const;
const RATIO = /^\s*(\d+(?:[.,]\d+)?)\s*[:/x×∶]\s*(\d+(?:[.,]\d+)?)\s*$/i;
/** A ratio as written («W:H»), its value, or 0. */
export const ratioOf = (s: string): number => { const m = RATIO.exec(s); if (!m) return 0; const w = Number(m[1].replace(',', '.')), h = Number(m[2].replace(',', '.')); return w > 0 && h > 0 ? w / h : 0; };
/** A ratio the reader typed, made mpv's «W:H», or null when it is not one: both numbers above 0, the shape within
 *  1:10…10:1 (a sliver is never a picture), and not already a preset. */
export function customRatio(w: string, h: string): string | null {
  const a = Number(String(w).trim().replace(',', '.')), b = Number(String(h).trim().replace(',', '.'));
  if (!(a > 0 && b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const r = a / b; if (r < 0.1 || r > 10) return null;
  const n = (x: number) => String(Math.round(x * 1000) / 1000); return `${n(a)}:${n(b)}`;
}

/** mpv's sharpening for the slider's −100…100: up to 1 as before for sharper; below 0 a blur down to REX's −5. */
export const mpvSharpen = (s: number): number => { const v = Math.max(-100, Math.min(100, s || 0)); return Math.round((v >= 0 ? v / 100 : v / 20) * 100) / 100; };
/** The page's own sharpen-or-soften kernel weight: sharper up to 1.2; softer to a plain average of five (0.2). */
export const pageSharpen = (s: number): number => { const v = Math.max(-100, Math.min(100, s || 0)); return v >= 0 ? (v / 100) * 1.2 : (v / 100) * 0.2; };
/** What mpv has no property for, as its filters: the colour temperature (warmer: more red, less blue, in the mid-tones
 *  most), sepia and the negative. */
export function mpvLookVf(temperature: number, look: '' | 'sepia' | 'invert'): string[] {
  const out: string[] = []; const k = Math.max(-100, Math.min(100, temperature || 0)) / 100 * 0.3;
  const f = (x: number) => (Math.round(x * 100) / 100).toString();
  if (Math.abs(k) >= 0.005) out.push(`colorbalance=rs=${f(k / 2)}:rm=${f(k)}:bs=${f(-k / 2)}:bm=${f(-k)}`);
  if (look === 'sepia') out.push('colorchannelmixer=rr=0.393:rg=0.769:rb=0.189:gr=0.349:gg=0.686:gb=0.168:br=0.272:bg=0.534:bb=0.131');
  if (look === 'invert') out.push('negate');
  return out;
}

/** The decoder straight to the screen (Android's «direct») draws nothing of mpv's: a picture tool turned on moves it to
 *  the copying decoder while any is on (REX's VideoFlipFilterManager), and back once all are off. */
export function directSwap(directChosen: boolean, needsDrawing: boolean, swapped: boolean): 'toCopy' | 'back' | null {
  if (!swapped && directChosen && needsDrawing) return 'toCopy';
  if (swapped && (!needsDrawing || !directChosen)) return 'back';
  return null;
}

/** The frame's number and the count (mpv's estimates; else time × rate), as «n / total». */
export function frameCount(o: { number?: number | null; count?: number | null; time: number; duration: number; fps: number }): { n: number; total: number } {
  const n = Number.isFinite(o.number as number) && (o.number as number) >= 0 ? Math.round(o.number as number) : Math.round(o.time * o.fps);
  const total = Number.isFinite(o.count as number) && (o.count as number) > 0 ? Math.round(o.count as number) : o.duration > 0 && o.fps > 0 ? Math.round(o.duration * o.fps) : 0;
  return { n, total };
}

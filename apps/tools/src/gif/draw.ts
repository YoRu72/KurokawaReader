// GIF — layers and bars drawn on a canvas: the one drawing used by the preview, by the frame around the layer at hand
// and by the pictures ffmpeg lays over the GIF, so what is seen is what is made. Sizes come as the whole GIF's in the
// canvas's own pixels; every length below follows from them.
import { db } from '../db';
import type { GifProject } from './project';
import { sizes } from './project';
import { MARGIN, MOST_WIDE, snapped, type Align, type Bar, type Layer, type ShapeLayer, type TextLayer } from './layers';

type G = CanvasRenderingContext2D;
/** A layer's box before it is turned: its middle and its sides, in pixels. */
export interface Rect { cx: number; cy: number; w: number; h: number }

/* ---------- fonts and pictures, asked for once ---------- */
// (Latin in the interface's own face, Arabic in the main Arabic font — Uthman Taha Naskh while that is not here —;
// whatever neither has, in the font of the system.)
let arabic = 'KFGQPC Uthman Taha Naskh'; const asked = new Map<string, Promise<unknown>>(); const pics = new Map<string, ImageBitmap>();
const quote = (f: string): string => `"${f.replace(/["\\]/g, '')}"`; /** The ready-made fonts are drawn from several faces (player/subFace.ts). */ const stacks = new Map<string, string>();
const family = (font: string): string => [...(font ? [stacks.get(font) ?? quote(font)] : []), quote('Inter'), quote(arabic), quote('Noto Sans JP')].join(',') + ',system-ui,sans-serif';
export const fontCss = (font: string, bold: boolean, px: number): string => `${bold ? 700 : 400} ${px}px ${family(font)}`;
const fontsOf = (p: Pick<GifProject, 'layers' | 'bars'>): string[] => [...new Set([...p.layers.flatMap((l) => (l.kind === 'text' ? [l.font] : [])), ...[p.bars.top, p.bars.bottom].flatMap((b) => (b.on && b.text ? [b.font] : []))])];
const once = (k: string, fn: () => Promise<unknown>): Promise<unknown> => { let q = asked.get(k); if (!q) { q = fn().catch(() => undefined).then(() => { faces++; }); asked.set(k, q); } return q; };
/** The font's face loaded into the page (nothing for one the system has by itself). */
export async function loadFont(font: string): Promise<void> {
  if (!font) return; await once(`f:${font}`, async () => { const F = await import('../player/subFace'); if (F.isPreset(font)) { stacks.set(font, F.faceStack(font)); F.presetFaces(font); await document.fonts.load(`16px ${F.faceStack(font)}`).catch(() => undefined); return; } await (await import('../player/subFont')).ensureFace(font); });
}
async function loadPicture(id: string): Promise<void> { await once(`p:${id}`, async () => { const b = await db.getFile(pictureKey(id)); if (b) pics.set(id, await createImageBitmap(b)); }); if (!pics.has(id)) asked.delete(`p:${id}`); }
export const pictureKey = (id: string): string => `gifpic:${id}`;
/** Everything the project draws with is here: its fonts' faces and its pictures. */
export async function readyFor(p: Pick<GifProject, 'layers' | 'bars'>): Promise<void> {
  const fonts = fontsOf(p); await Promise.all([
    ...(fonts.length ? [once('base', async () => { const F = await import('../player/subFont'); await F.refreshPlaceholder(); arabic = F.placeholderFont(); await Promise.all([F.ensureFace(arabic), F.ensureFace('KFGQPC Uthman Taha Naskh'), document.fonts.load('400 16px Inter'), document.fonts.load('700 16px Inter')]); })] : []),
    ...fonts.map(loadFont), ...p.layers.flatMap((l) => (l.kind === 'picture' ? [loadPicture(l.pic)] : []))]);
}
/** The pictures let go (their files stay). */
export function letGo(): void { for (const b of pics.values()) b.close(); pics.clear(); for (const k of [...asked.keys()]) if (k.startsWith('p:')) asked.delete(k); }

/* ---------- words set in lines ---------- */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/; const STRONG = /[A-Za-z\u00c0-\u02af\u0370-\u058f\u0590-\u08ff\u1100-\u11ff\u3040-\u9fff\uac00-\ud7af\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Whether a line runs from right to left: by its first letter. */
export const rightward = (s: string): boolean => { const m = STRONG.exec(s); return !!m && RTL.test(m[0]); };
let pen: G | null = null; const ruler = (): G => (pen ??= document.createElement('canvas').getContext('2d')!);
interface Lines { px: number; font: string; lines: string[]; step: number; up: number; w: number; h: number }
/** Words broken into lines no wider than `most`: at the breaks written, then between words, then inside a word. */
export function broken(text: string, most: number, wide: (s: string) => number): string[] {
  const out: string[] = [];
  for (const row of text.replace(/\r/g, '').split('\n')) {
    let line = ''; for (const word of row.split(/(?<=\s)|(?<=[\u3040-\u30ff\u4e00-\u9fff])/)) {
      if (!line || wide((line + word).trimEnd()) <= most) line += word; else { out.push(line.trimEnd()); line = word; }
      while (wide(line.trimEnd()) > most && [...line.trimEnd()].length > 1) { const c = [...line]; let k = c.length - 1; while (k > 1 && wide(c.slice(0, k).join('')) > most) k--; out.push(c.slice(0, k).join('')); line = c.slice(k).join(''); }
    }
    out.push(line.trimEnd());
  }
  return out;
}
function set(text: string, font: string, bold: boolean, px: number, most: number): Lines {
  const g = ruler(); g.font = fontCss(font, bold, px); const wide = (s: string) => g.measureText(s).width; const lines = broken(text, most, wide); const m = g.measureText('Ag\u0639');
  // (A font's own line is kept to what words need: Arabic faces of manuscripts leave as much again above them.)
  const up = Math.min(1.25 * px, Math.max(0.8 * px, m.fontBoundingBoxAscent || 0.95 * px)), down = Math.min(0.62 * px, Math.max(0.22 * px, m.fontBoundingBoxDescent || 0.25 * px)); const step = up + down;
  return { px, font: g.font, lines, step, up, w: Math.max(px * 0.4, ...lines.map(wide)), h: step * lines.length };
}
function write(g: G, L: Lines, at: Align, w: number, top: number, color: string, edge = 0, edgeColor = '#000000'): void {
  g.font = L.font; g.textBaseline = 'alphabetic'; g.textAlign = at; g.lineJoin = 'round'; g.lineCap = 'round'; const x = at === 'left' ? -w / 2 : at === 'right' ? w / 2 : 0;
  // (All the outlines first: one line's never lies over the letters of another.)
  for (const pass of edge > 0 ? ['edge', 'fill'] : ['fill']) L.lines.forEach((s, i) => { if (!s) return; g.direction = rightward(s) ? 'rtl' : 'ltr'; const y = top + L.up + i * L.step; if (pass === 'edge') { g.strokeStyle = edgeColor; g.lineWidth = edge * 2; g.strokeText(s, x, y); } else { g.fillStyle = color; g.fillText(s, x, y); } });
}

/* ---------- a layer ---------- */
const PAD = 0.32;
interface Set1 { L: Lines; w: number; h: number; pad: number; edge: number }
// (A layer is never changed in place: its lines are set once for each size it is drawn at, until a font comes.)
let faces = 0; const setAt = new WeakMap<TextLayer, Set1 & { key: string }>();
function textSet(l: TextLayer, W: number, H: number): Set1 { const key = `${W}:${H}:${faces}`; const had = setAt.get(l); if (had?.key === key) return had; const s = { ...textLines(l, W, H), key }; setAt.set(l, s); return s; }
const textLines = (l: TextLayer, W: number, H: number): Set1 => { const px = Math.max(4, l.size * H); const edge = l.edge * px; const pad = l.plate ? PAD * px : edge; const L = set(l.text || ' ', l.font, l.bold, px, Math.max(px, W * MOST_WIDE - pad * 2)); return { L, w: L.w + pad * 2, h: L.h + (l.plate ? pad : pad * 2), pad, edge }; };
/** Its sides in pixels, before it is turned. */
export function sideOf(l: Layer, W: number, H: number): [number, number] {
  if (l.kind === 'text') { const s = textSet(l, W, H); return [s.w, s.h]; } if (l.kind === 'picture') return [l.w * W, (l.w * W) / l.ratio]; if (l.kind === 'shape') return [l.w * W, l.h * H];
  const px = l.size * H; const g = ruler(); g.font = `${px}px system-ui,sans-serif`; return [Math.max(px * 0.9, g.measureText(l.text).width), px * 1.15];
}
/** Where it lies: held to its edge, or where it was put. */
export function rectOf(l: Layer, W: number, H: number): Rect {
  const [w, h] = sideOf(l, W, H); const m = MARGIN * Math.min(W, H); const [x, y] = l.snap ? snapped(l.snap, w / W, h / H, m / W, m / H) : [l.x, l.y]; return { cx: x * W, cy: y * H, w, h };
}
function shape(g: G, l: ShapeLayer, w: number, h: number, H: number): void {
  const t = l.lineW * H; const x = -w / 2, y = -h / 2; g.lineJoin = 'round'; g.lineCap = 'round'; g.lineWidth = t; g.strokeStyle = l.line;
  if (l.shape === 'line' || l.shape === 'arrow') {
    const t1 = Math.max(1, t); g.lineWidth = t1; const head = l.shape === 'arrow' ? Math.min(w * 0.45, Math.max(h * 0.5, t1 * 2.2)) : 0; const x0 = x + t1 / 2, x1 = x + w - t1 / 2; g.beginPath(); g.moveTo(x0, 0); g.lineTo(x1, 0);
    if (head) { g.moveTo(x1 - head, -head * 0.75); g.lineTo(x1, 0); g.lineTo(x1 - head, head * 0.75); } g.stroke(); return;
  }
  const i = t / 2; const [bw, bh] = [Math.max(1, w - t), Math.max(1, h - t)]; g.beginPath(); if (l.shape === 'oval') g.ellipse(0, 0, bw / 2, bh / 2, 0, 0, Math.PI * 2); else if (l.shape === 'round') g.roundRect(x + i, y + i, bw, bh, Math.min(bw, bh) * 0.22); else g.rect(x + i, y + i, bw, bh);
  if (l.fill) { const was = g.globalAlpha; g.globalAlpha = was * l.fillOpacity; g.fillStyle = l.fill; g.fill(); g.globalAlpha = was; } if (t > 0) g.stroke();
}
/** The layer drawn in its place, `share` of it there. */
export function drawLayer(g: G, l: Layer, W: number, H: number, share = l.opacity): void {
  const r = rectOf(l, W, H); g.save(); g.translate(r.cx, r.cy); g.rotate((l.turn * Math.PI) / 180); const paint = (q: G) => {
    if (l.kind === 'text') { const s = textSet(l, W, H); if (l.plate && l.text.trim()) { q.fillStyle = l.plate; q.beginPath(); q.roundRect(-s.w / 2, -s.h / 2, s.w, s.h, Math.min(s.pad, s.h / 4)); q.fill(); } write(q, s.L, l.align, s.L.w, -s.L.h / 2, l.color, s.edge, l.edgeColor); }
    else if (l.kind === 'emoji') { q.font = `${l.size * H}px system-ui,sans-serif`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillStyle = '#000'; const m = q.measureText(l.text); q.fillText(l.text, 0, ((m.actualBoundingBoxAscent || 0) - (m.actualBoundingBoxDescent || 0)) / 2); }
    else if (l.kind === 'shape') shape(q, l, r.w, r.h, H);
    else { const im = pics.get(l.pic); if (im) q.drawImage(im, -r.w / 2, -r.h / 2, r.w, r.h); }
  };
  // (Seen through as one thing: words over their own outline and box must not show them through.)
  if (share >= 0.999 || l.kind === 'picture' || l.kind === 'emoji') { g.globalAlpha = Math.max(0, Math.min(1, share)); paint(g); }
  else { const w = Math.ceil(r.w * 1.3 + 8), h = Math.ceil(r.h * 1.3 + 8); const c = document.createElement('canvas'); c.width = w; c.height = h; const q = c.getContext('2d')!; q.translate(w / 2, h / 2); paint(q); g.globalAlpha = share; g.drawImage(c, -w / 2, -h / 2); }
  g.restore();
}

/* ---------- the bars ---------- */
/** A bar's words set as large as fits: never taller than most of the bar, never wider than the GIF. */
function barLines(b: Bar, W: number, h: number): Lines {
  const tall = h * 0.86, wide = W * MOST_WIDE; let lo = 4, hi = h * 0.62, best = set(b.text, b.font, b.bold, lo, wide);
  for (let i = 0; i < 9; i++) { const px = (lo + hi) / 2; const L = set(b.text, b.font, b.bold, px, wide); const whole = L.lines.join('').replace(/\s/g, '').length >= b.text.replace(/\s/g, '').length; if (L.h <= tall && L.w <= wide + 1 && whole && L.lines.length <= Math.max(3, b.text.split('\n').length)) { best = L; lo = px; } else hi = px; }
  return best;
}
export function drawBars(g: G, p: Pick<GifProject, 'src' | 'crop' | 'turn' | 'look' | 'bars'>, W: number, H: number): void {
  const S = sizes(p); const k = H / S.h; const one = (b: Bar, y: number, h: number) => { if (!b.on || h <= 0) return; g.save(); g.fillStyle = b.color; g.fillRect(0, y, W, h); if (b.text.trim()) { const L = barLines(b, W, h); g.translate(W / 2, y + h / 2); write(g, L, b.align, W * MOST_WIDE, -L.h / 2, b.ink); } g.restore(); };
  const top = S.top * k, bottom = (S.h - S.top - S.ph) * k; one(p.bars.top, 0, top); one(p.bars.bottom, H - bottom, bottom);
}

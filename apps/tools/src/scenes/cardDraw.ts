// The quote card's drawing: a frame, a subtitle line over it in the viewer's own subtitle style, and (when asked) the
// title and episode under it. Three shapes: the frame's own, a square, a story. The measures are pure
// (tests/newideas.cjs); the drawing takes any 2D canvas.
export type CardShape = 'frame' | 'square' | 'story';
export interface CardStyle { font: string; bold: boolean; italic: boolean; color: string; outline: string; outlineWidth: number; background: string; bgOpacity: number; boxColor: string; opacity: number; size: number }
export interface CardAsk { shape: CardShape; text: string; other?: string; title?: string; sub?: string; style: CardStyle; ui: string; rtl: boolean }

/** The card's size for a frame `w`×`h`. */
export function cardSize(shape: CardShape, w: number, h: number): { w: number; h: number } {
  if (shape === 'square') return { w: 1080, h: 1080 }; if (shape === 'story') return { w: 1080, h: 1920 };
  const k = Math.min(1, 1920 / Math.max(1, w)); return { w: Math.round(w * k), h: Math.round(h * k) };
}
/** Words put on lines no wider than `max`, the lines about even (a short last word is not left alone); a word too long —
 *  or a script without spaces — is broken where it must be. */
export function wrapEven(text: string, max: number, measure: (s: string) => number): string[] {
  const words = text.trim().split(/\s+/).flatMap((w) => { if (measure(w) <= max) return [w]; const out: string[] = []; let cur = ''; for (const c of w) { if (cur && measure(cur + c) > max) { out.push(cur); cur = ''; } cur += c; } if (cur) out.push(`\u200b${cur}`); return out; });
  const fill = (lim: number): string[] => { const out: string[] = []; let cur = ''; for (const w of words) { const next = cur ? `${cur}${w.startsWith('\u200b') ? '' : ' '}${w}` : w; if (cur && measure(next) > lim) { out.push(cur); cur = w; } else cur = next; } if (cur) out.push(cur); return out; };
  const lines = fill(max); if (lines.length < 2) return lines.map((x) => x.replace(/\u200b/g, ''));
  let lo = max * 0.45, hi = max; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (fill(m).length > lines.length) lo = m; else hi = m; }
  return fill(hi).map((x) => x.replace(/\u200b/g, ''));
}
const rgba = (hex: string, a: number): string => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : `rgba(255,255,255,${a})`; };

/** The way the words read, by their first letter: a line drawn the other way has its full stop at the wrong end. */
export const wayOf = (s: string): 'rtl' | 'ltr' => (/^[^\p{L}]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/u.test(s) ? 'rtl' : 'ltr');

type Pic = CanvasImageSource & { width: number; height: number };
function cover(g: CanvasRenderingContext2D, im: Pic, x: number, y: number, w: number, h: number): void {
  const k = Math.max(w / im.width, h / im.height); const sw = w / k, sh = h / k; g.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, x, y, w, h);
}
export function drawCard(c: HTMLCanvasElement, im: Pic, o: CardAsk): void {
  const S = cardSize(o.shape, im.width, im.height); c.width = S.w; c.height = S.h; const g = c.getContext('2d')!; const st = o.style;
  g.fillStyle = '#000'; g.fillRect(0, 0, S.w, S.h);
  // The frame: over the whole card; in a story, whole across the middle, over itself out of focus.
  let box = { x: 0, y: 0, w: S.w, h: S.h };
  if (o.shape === 'story') {
    g.save(); g.filter = 'blur(44px) brightness(.5)'; cover(g, im, -60, -60, S.w + 120, S.h + 120); g.restore();
    const fh = Math.round((S.w * im.height) / im.width); box = { x: 0, y: Math.round((S.h - fh) * 0.4), w: S.w, h: fh }; g.drawImage(im, box.x, box.y, box.w, box.h);
  } else cover(g, im, 0, 0, S.w, S.h);
  const under = o.shape === 'story';
  const em = (under ? S.w * 0.062 : o.shape === 'square' ? S.w * 0.055 : S.h * 0.074) * Math.min(1.5, Math.max(0.7, st.size / 100));
  const maxW = S.w * (under ? 0.86 : 0.88); g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const face = (px: number) => `${st.italic ? 'italic ' : ''}${st.bold ? 800 : 600} ${px}px "${st.font}", 'KT Uthman', Inter, sans-serif`;
  const block = (text: string, size: number) => { let s = size; g.font = face(s); let lines = wrapEven(text, maxW, (x) => g.measureText(x).width); while (lines.length > 4 && s > size * 0.55) { s *= 0.92; g.font = face(s); lines = wrapEven(text, maxW, (x) => g.measureText(x).width); } return { lines, s, lh: s * 1.36, way: wayOf(text) }; };
  const main = block(o.text, em); const second = o.other ? block(o.other, em * 0.72) : null;
  const foot = o.title ? em * 0.56 : 0; const footH = o.title ? foot * 2.1 : 0; const gap = second ? em * 0.35 : 0;
  const textH = main.lines.length * main.lh + gap + (second ? second.lines.length * second.lh : 0);
  let y = under ? box.y + box.h + em * 1.1 : S.h - S.h * 0.055 - footH - textH;
  if (!under) { const top = Math.max(0, y - em * 2.2); const sh = g.createLinearGradient(0, top, 0, S.h); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, o.title ? 'rgba(0,0,0,.72)' : 'rgba(0,0,0,.42)'); g.fillStyle = sh; g.fillRect(0, top, S.w, S.h - top); }
  const put = (b: { lines: string[]; s: number; lh: number; way: 'rtl' | 'ltr' }, alpha: number) => {
    g.font = face(b.s); g.direction = b.way; g.globalAlpha = st.opacity * alpha; const ow = Math.max(0, st.outlineWidth) * (em / 42);
    for (const ln of b.lines) {
      const base = y + b.lh * 0.74; const w = g.measureText(ln).width;
      if (st.background === 'box') { g.fillStyle = rgba(st.boxColor, st.bgOpacity); g.beginPath(); g.roundRect(S.w / 2 - w / 2 - b.s * 0.4, y + b.lh * 0.02, w + b.s * 0.8, b.lh * 0.96, b.s * 0.22); g.fill(); }
      else if (ow) { g.save(); if (st.background === 'shadow') { g.shadowColor = rgba(st.outline, 0.9); g.shadowBlur = ow * 5; } g.strokeStyle = st.outline; g.lineWidth = ow * 2; g.strokeText(ln, S.w / 2, base); g.restore(); }
      g.fillStyle = st.color; g.fillText(ln, S.w / 2, base); y += b.lh;
    }
    g.globalAlpha = 1;
  };
  put(main, 1); if (second) { y += gap; put(second, 0.88); }
  if (o.title) {
    g.direction = wayOf(o.title); g.fillStyle = 'rgba(255,255,255,.86)'; const sub = o.sub ?? ''; const size = foot;
    const F = (w: number) => `${w} ${size}px ${o.ui}`; g.font = F(500); const wS = sub ? g.measureText(sub).width + size * 0.9 : 0; g.font = F(650);
    let name = o.title; while (name.length > 4 && g.measureText(name).width > maxW - wS) name = `${name.replace(/…$/, '').slice(0, -2)}…`;
    const wN = g.measureText(name).width; const fy = under ? y + size * 2.6 : S.h - S.h * 0.045; const x0 = (S.w - wN - wS) / 2;
    // (The name, then the episode, in the reading order: the page's direction.)
    g.textAlign = 'left'; g.fillText(name, o.rtl ? x0 + wS : x0, fy); if (sub) { g.direction = o.rtl ? 'rtl' : 'ltr'; g.font = F(500); g.fillStyle = 'rgba(255,255,255,.62)'; g.fillText(sub, o.rtl ? x0 : x0 + wN + size * 0.9, fy); }
  }
}

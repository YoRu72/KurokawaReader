// Is it a cover at all, and how good a one? A site that has no picture, or does not want to give it, often sends another
// one instead: a grey sheet with a few words, a logo, a dot. Looked at once, small; and made small enough to keep.

/** What was seen of a picture. `fault`: why it is no cover. */
export interface Look { w: number; h: number; fault?: 'small' | 'blank' | 'notice' }
export const KEEP_WIDE = 512; const LEAST = 80;
/** How wide a card of the library is on this screen, when he set how many stand beside each other (shelf.ts; the wider one of
 *  a phone's two ways to hold it); 0: as many as fit, or a list. (Read as it is kept: the shelf is not loaded for it.) */
export function cardWide(): number {
  let p: { layout?: unknown; upright?: unknown; sideways?: unknown }; try { p = (JSON.parse(localStorage.getItem('kt.manga.shelf') ?? '{}') ?? {}) as typeof p; } catch { return 0; } if (p.layout === 'list' || typeof innerWidth !== 'number') return 0;
  const each = (width: number, n: unknown, side: number, gap: number): number => (typeof n === 'number' && n > 0 ? (width - side * 2 - gap * (n - 1)) / n : 0); if (document.documentElement.classList.contains('pc')) return each(innerWidth, p.sideways, 20, 16);
  const a = Math.min(innerWidth, innerHeight), b = Math.max(innerWidth, innerHeight); return Math.max(each(a, p.upright, 14, 10), each(b, p.sideways, 14, 10));
}
/** … with as many as fit: three on a phone. */
const usual = (dpr: number): number => Math.min(400, Math.max(256, Math.ceil(126 * dpr)));
/** How wide the copy is that is kept for a card: what a card of the library needs on this screen, and never more than
 *  KEEP_WIDE, however few stand beside each other. */
export const lowWide = (dpr = globalThis.devicePixelRatio || 1, card = cardWide()): number => Math.max(usual(dpr), Math.min(KEEP_WIDE, Math.ceil(card * dpr)));
/** … and about how many bytes it may take: a few dozen thousand, so that a thousand of them are a small album. */
export const lowBytes = (wide = lowWide()): number => Math.max(45_000, Math.round(wide * wide * 0.34));
/** How wide the copy is of which this is written down. (`c` is written since a copy's width follows the shelf.) */
export const copyWide = (n: { w?: number; c?: number }, dpr = globalThis.devicePixelRatio || 1): number => n.c ?? Math.min(n.w ?? 0, usual(dpr));
/** Its pixels on a small sheet (RGBA, whatever its size). One colour nearly everywhere is an empty sheet; little else than
 *  one colour, and only greys beside it in a few steps, is a notice («no image»). A drawing on white paper has many. */
export function judge(w: number, h: number, rgba: ArrayLike<number>): Look {
  if (Math.min(w, h) < LEAST) return { w, h, fault: 'small' };
  const n = rgba.length >> 2, seen = new Map<number, number>(); let grey = 0, clear = 0; if (!n) return { w, h };
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2]; if (rgba[i * 4 + 3] < 16) { clear++; continue; }
    if (Math.max(r, g, b) - Math.min(r, g, b) < 18) grey++; const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4); seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  if (clear > n * 0.94) return { w, h, fault: 'blank' };
  // (A flat colour lies on the border of two steps as often as not: the neighbours are counted with it.)
  const at = (k: number): number => seen.get(k) ?? 0; let top = 0;
  for (const [k, c] of seen) { let s = c; for (const d of [1, 16, 256, 17, 257, 272, 273]) s += at(k + d); if (s > top) top = s; }
  const share = (top + clear) / n;
  // (Some real covers are one bright colour with a few lines on it: paper and ink have more steps than an empty sheet.)
  if (share >= 0.955 && (grey > n / 2 || seen.size < 4)) return { w, h, fault: 'blank' };
  const steps = [...seen.values()].filter((c) => c > n * 0.004).length;
  return share >= 0.72 && steps <= 9 && grey >= (n - clear) * 0.97 ? { w, h, fault: 'notice' } : { w, h };
}
/** Upright, the way a book is: a banner or a page of a comic strip is only taken when there is nothing else. */
export const upright = (w: number, h: number): boolean => h / w >= 1.2 && h / w <= 1.75;
/** How good a cover is beside another one of the same work: its shape first, then its size up to what a screen needs. */
export const worth = (l: Pick<Look, 'w' | 'h'>, need = KEEP_WIDE): number => (upright(l.w, l.h) ? 10_000 : l.h > l.w && l.h / l.w < 2.2 ? 5000 : 0) + Math.min(need, l.w);

/* ---------- in a page ---------- */
type Sheet = { width: number; height: number; getContext(kind: '2d', o?: object): CanvasRenderingContext2D | null };
const sheet = (w: number, h: number): Sheet => (typeof OffscreenCanvas !== 'undefined' ? (new OffscreenCanvas(w, h) as unknown as Sheet) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
async function blobOf(c: Sheet, type: string, quality: number): Promise<Blob | null> {
  const off = c as unknown as { convertToBlob?: (o: object) => Promise<Blob> }; if (off.convertToBlob) return off.convertToBlob({ type, quality });
  return new Promise((res) => { (c as unknown as HTMLCanvasElement).toBlob(res, type, quality); });
}
/** `wide`: of the small one. */
export interface Looked { look: Look; small: Blob; wide?: number }
/** Looked at, and made small enough for a card, to be kept with the library. */
export const lowOf = (b: Blob): Promise<Looked> => lookAt(b, lowWide(), lowBytes());
/** Looked at, and made small: at most `wide`, about `most` bytes, as WebP (JPEG where there is none). Not a picture: it throws. */
export async function lookAt(b: Blob, wide = KEEP_WIDE, most = 120_000): Promise<Looked> {
  const m = await createImageBitmap(b);
  try {
    const w = m.width, h = m.height; const s = sheet(32, 48), g = s.getContext('2d', { willReadFrequently: true })!; g.drawImage(m, 0, 0, 32, 48); const look = judge(w, h, g.getImageData(0, 0, 32, 48).data);
    if (look.fault || (w <= wide && b.size < most)) return { look, small: b, wide: w };
    const k = Math.min(1, wide / w), c = sheet(Math.round(w * k), Math.max(1, Math.round(h * k))); const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(m, 0, 0, c.width, c.height);
    const as = async (q: number): Promise<Blob | null> => { const x = await blobOf(c, 'image/webp', q); return x?.type === 'image/webp' ? x : blobOf(c, 'image/jpeg', q); };
    let small = await as(0.84); for (const q of [0.68, 0.5]) if (small && small.size > most) small = (await as(q)) ?? small;
    return small && small.size < b.size ? { look, small, wide: c.width } : { look, small: b, wide: w };
  } finally { m.close(); }
}

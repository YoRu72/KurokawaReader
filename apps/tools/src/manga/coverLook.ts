// Is it a cover at all, and how good a one? A site that has no picture, or does not want to give it, often sends another
// one instead: a grey sheet with a few words, a logo, a dot. Looked at once, small; and made small enough to keep.

/** What was seen of a picture. `fault`: why it is no cover. */
export interface Look { w: number; h: number; fault?: 'small' | 'blank' | 'notice' }
export const KEEP_WIDE = 512;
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
/** The heavy part, one closed piece: its text is a worker's too (below), so it names nothing that stands outside of it. */
function workshop() {
  const LEAST = 80;
  /** Its pixels on a small sheet (RGBA, whatever its size). One colour nearly everywhere is an empty sheet; little else than
   *  one colour, and only greys beside it in a few steps, is a notice («no image»). A drawing on white paper has many. */
  function weigh(w: number, h: number, rgba: ArrayLike<number>): { w: number; h: number; fault?: 'small' | 'blank' | 'notice' } {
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
  type Sheet = { width: number; height: number; getContext(kind: '2d', o?: object): CanvasRenderingContext2D | null };
  const sheet = (w: number, h: number): Sheet => (typeof OffscreenCanvas !== 'undefined' ? (new OffscreenCanvas(w, h) as unknown as Sheet) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
  async function blobOf(c: Sheet, type: string, quality: number): Promise<Blob | null> {
    const off = c as unknown as { convertToBlob?: (o: object) => Promise<Blob> }; if (off.convertToBlob) return off.convertToBlob({ type, quality });
    return new Promise((res) => { (c as unknown as HTMLCanvasElement).toBlob(res, type, quality); });
  }
  /** Which picture it is, whatever its address. */
  function sum(u: Uint8Array): string { let x = 0x811c9dc5; for (let i = 0; i < u.length; i++) x = Math.imul(x ^ u[i], 0x01000193); return `${u.length}:${(x >>> 0).toString(36)}`; }
  async function look(b: Blob, wide: number, most: number): Promise<{ look: ReturnType<typeof weigh>; small: Blob; wide: number; sum: string }> {
    const id = sum(new Uint8Array(await b.arrayBuffer())), m = await createImageBitmap(b);
    try {
      const w = m.width, h = m.height; const s = sheet(32, 48), g = s.getContext('2d', { willReadFrequently: true })!; g.drawImage(m, 0, 0, 32, 48); const look = weigh(w, h, g.getImageData(0, 0, 32, 48).data);
      if (look.fault || (w <= wide && b.size < most)) return { look, small: b, wide: w, sum: id };
      const k = Math.min(1, wide / w), c = sheet(Math.round(w * k), Math.max(1, Math.round(h * k))); const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(m, 0, 0, c.width, c.height);
      const as = async (q: number): Promise<Blob | null> => { const x = await blobOf(c, 'image/webp', q); return x?.type === 'image/webp' ? x : blobOf(c, 'image/jpeg', q); };
      let small = await as(0.84); for (const q of [0.68, 0.5]) if (small && small.size > most) small = (await as(q)) ?? small;
      return small && small.size < b.size ? { look, small, wide: c.width, sum: id } : { look, small: b, wide: w, sum: id };
    } finally { m.close(); }
  }
  return { judge: weigh, sum, look };
}
const here = workshop(); export const judge = here.judge, sumOf = here.sum;
/** Upright, the way a book is: a banner or a page of a comic strip is only taken when there is nothing else. */
export const upright = (w: number, h: number): boolean => h / w >= 1.2 && h / w <= 1.75;
/** How good a cover is beside another one of the same work: its shape first, then its size up to what a screen needs. */
export const worth = (l: Pick<Look, 'w' | 'h'>, need = KEEP_WIDE): number => (upright(l.w, l.h) ? 10_000 : l.h > l.w && l.h / l.w < 2.2 ? 5000 : 0) + Math.min(need, l.w);

/* ---------- in a worker, so that the page keeps moving ---------- */
/** `wide`: of the small one; `sum`: which picture it is, whatever its address. */
export interface Looked { look: Look; small: Blob; wide?: number; sum?: string }
interface Hand { w: Worker; on: Map<number, { res: (s: Looked | null) => void; rej: (e: Error) => void }>; idle?: ReturnType<typeof setTimeout> }
let hand: Hand | null = null, n = 0, /** The web view has no worker that can draw. */ none = false;
/** (It ends when nothing was looked at for a while: what a picture took in memory goes with it.) */
const IDLE = 20_000, LONG = 20_000;
const over = (h: Hand): void => { h.w.terminate(); clearTimeout(h.idle); if (hand === h) hand = null; for (const x of h.on.values()) x.res(null); h.on.clear(); };
function worker(): Hand | null {
  if (hand || none) return hand; if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof document === 'undefined') return null;
  try {
    const text = `const S=(${workshop.toString()})();let ok;onmessage=async(e)=>{const{n,b,wide,most}=e.data;try{ok??=!!new OffscreenCanvas(1,1).getContext('2d')&&typeof createImageBitmap==='function'}catch{ok=false}if(!ok){postMessage({n,none:1});return}try{postMessage({n,seen:await S.look(b,wide,most)})}catch(x){postMessage({n,no:String(x)})}}`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' })), h: Hand = { w: new Worker(url), on: new Map() }; setTimeout(() => URL.revokeObjectURL(url), 10_000);
    h.w.onerror = (e) => { e.preventDefault(); none = true; over(h); };
    h.w.onmessage = (e: MessageEvent<{ n: number; seen?: Looked; no?: string; none?: 1 }>) => { const { n: k, seen, no } = e.data; if (e.data.none) { none = true; over(h); return; } const x = h.on.get(k); h.on.delete(k); if (!h.on.size) h.idle = setTimeout(() => over(h), IDLE); if (seen) x?.res(seen); else x?.rej(new Error(no)); };
    return (hand = h);
  } catch { none = true; return null; }
}
/** Null: it cannot be done there. */
function there(b: Blob, wide: number, most: number): Promise<Looked | null> {
  const h = worker(); if (!h) return Promise.resolve(null); clearTimeout(h.idle);
  return new Promise<Looked | null>((res, rej) => { const k = ++n, late = setTimeout(() => over(h), LONG), end = <T>(f: (x: T) => void) => (x: T): void => { clearTimeout(late); f(x); }; h.on.set(k, { res: end(res), rej: end(rej) }); h.w.postMessage({ n: k, b, wide, most }); });
}
/** Looked at, and made small enough for a card, to be kept with the library. */
export const lowOf = (b: Blob): Promise<Looked> => lookAt(b, lowWide(), lowBytes());
/** Looked at, and made small: at most `wide`, about `most` bytes, as WebP (JPEG where there is none). Not a picture: it throws. */
export async function lookAt(b: Blob, wide = KEEP_WIDE, most = 120_000): Promise<Looked> { return (await there(b, wide, most)) ?? here.look(b, wide, most); }

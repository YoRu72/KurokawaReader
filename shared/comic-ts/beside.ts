// The heavy work on a very tall picture, done in a worker beside the page: a slice of it decoded, cut out and drawn on its
// canvas. On the page's own thread each was one long task (the cut and the copy of millions of pixels, not the decode
// alone), and the strip stood still under the finger while it ran.
// Only in Chromium (Android's WebView, WebView2, Chrome); elsewhere, and when anything here fails, null: done on the page.

/** The worker's whole script: nothing from outside it may be named here (it is sent as text). */
function besideWorker(): void {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const me = globalThis as any; const HOLD = 2000, MOST = 24e6;
  const on = new Map<number, any>(); let held: { id: number; bmp: Promise<ImageBitmap> } | null = null; let timer: any = 0; let line: Promise<unknown> = Promise.resolve();
  const free = (): void => { const h = held; held = null; h?.bmp.then((b) => b.close(), () => undefined); };
  // (The picture last cut from is kept decoded for a moment: its next slice is asked for as the strip moves on. One, and not a huge one.)
  const cut = async (m: any): Promise<ImageBitmap> => {
    if (m.w * m.all > MOST) return createImageBitmap(m.blob, 0, m.y, m.w, m.h);
    if (held?.id !== m.id) { free(); held = { id: m.id, bmp: createImageBitmap(m.blob) }; }
    clearTimeout(timer); timer = setTimeout(free, HOLD); return createImageBitmap(await held!.bmp, 0, m.y, m.w, m.h);
  };
  const slice = async (m: any): Promise<void> => {
    const b = await cut(m); const g = m.canvas.getContext('2d'); if (!g) throw new Error('no canvas');
    g.drawImage(b, 0, 0); b.close();
    // (The graphics chip was lost — an app that was away —: what was on it has to be drawn again.)
    m.canvas.addEventListener('contextrestored', () => me.postMessage({ k: m.k, lost: true })); me.postMessage({ k: m.k });
  };
  // (The page's canvas keeps the last picture drawn on this one until its own turn of the garbage comes, hundreds of MB later in a
  // strip that moves on, and a canvas of no size draws none: one of a single pixel takes its place at once.)
  const empty = (c: any): void => { c.width = c.height = 1; c.getContext('2d')?.fillRect(0, 0, 1, 1); };
  me.onmessage = (e: MessageEvent) => {
    const m = e.data; if (m.drop) { const c = on.get(m.drop); on.delete(m.drop); if (c) empty(c); return; }
    on.set(m.k, m.canvas);
    line = line.then(() => slice(m)).catch((x: unknown) => { on.delete(m.k); empty(m.canvas); me.postMessage({ k: m.k, error: String(x) }); });
  };
}

type Answer = { k: number; error?: string; lost?: boolean };
let worker: Worker | null = null, broken = false, count = 0, idle = 0;
const waiting = new Map<number, { ok: (a: Answer) => void; no: (e: unknown) => void }>(), live = new Map<number, () => void>();
const kOf = new WeakMap<HTMLCanvasElement, number>(), idOf = new WeakMap<Blob, number>();
const able = (): boolean => !broken && typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype && /Chrome\//.test(navigator.userAgent);
const stop = (): void => { worker?.terminate(); worker = null; };
/** Nothing drawn by it is left and nothing is asked: it goes after a while. */
const rest = (): void => { clearTimeout(idle); if (worker && !waiting.size && !live.size) idle = window.setTimeout(stop, 15_000); };
function get(): Worker | null {
  if (worker || !able()) return worker;
  try {
    const u = URL.createObjectURL(new Blob([`(${besideWorker.toString()})()`], { type: 'text/javascript' })); worker = new Worker(u); URL.revokeObjectURL(u);
    worker.onmessage = (e: MessageEvent<Answer>) => { const a = e.data; if (a.lost) { live.get(a.k)?.(); return; } const w = waiting.get(a.k); waiting.delete(a.k); if (a.error) { live.delete(a.k); w?.no(new Error(a.error)); } else w?.ok(a); rest(); };
    worker.onerror = (e) => { e.preventDefault(); broken = true; stop(); live.clear(); const all = [...waiting.values()]; waiting.clear(); for (const x of all) x.no(new Error('worker')); };
  } catch { broken = true; worker = null; }
  return worker;
}
const ask = (m: Record<string, unknown>, k: number, move: Transferable[] = []): Promise<Answer> => new Promise((ok, no) => { clearTimeout(idle); waiting.set(k, { ok, no }); worker!.postMessage({ ...m, k }, move); });

/** One slice of a picture (`w` wide, `all` high; `h` rows from `y`) on a canvas of its own size. `lost`: it has to be drawn again. */
export async function sliceBeside(blob: Blob, w: number, all: number, y: number, h: number, lost: () => void): Promise<HTMLCanvasElement | null> {
  if (!get()) return null; let id = idOf.get(blob); if (!id) idOf.set(blob, id = ++count);
  const c = document.createElement('canvas'), k = ++count; c.width = w; c.height = h; kOf.set(c, k); live.set(k, lost);
  try { const canvas = c.transferControlToOffscreen(); await ask({ canvas, blob, id, w, all, y, h }, k, [canvas]); return c; } catch { letGo(c); return null; }
}
/** A canvas let go, and at once the pixels it held. */
export function letGo(c: HTMLCanvasElement): void {
  const k = kOf.get(c); if (k === undefined) { c.getContext('bitmaprenderer')?.transferFromImageBitmap(null); c.width = c.height = 0; return; }
  live.delete(k); worker?.postMessage({ drop: k }); rest();
}

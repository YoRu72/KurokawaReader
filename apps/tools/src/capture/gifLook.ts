// Capture — a GIF's look, as the user sets it (the editor's export panel, the player's Capture sheet, «frames → GIF»):
// Quality Smaller / Balanced / Best, and under «Advanced»: motion quality, lossy quality, fast, loop (for ever / once /
// N times), frame rate, maximum width. Pure: the look made sane, and turned into what the encoders take (GifAsk's
// fields — the same for the built-in encoder and the High-quality GIF add-on).
export type GifQuality = 'small' | 'balanced' | 'best';
export interface GifLook {
  quality: GifQuality;
  /** Motion quality 10–100; null: the quality's own. */
  motion: number | null;
  /** Lossy QUALITY 10–100 as the user sees it (100: no loss); null: the quality's own. */
  lossyQ: number | null;
  fast: boolean;
  /** For ever, once, or N times in all (N 2–20). */
  loop: 'forever' | 'once' | 'n'; loopN: number;
  fps: number;
  /** The most the GIF is wide (never wider than its source). */
  width: number;
}
export const GIF_FPS = [10, 12, 15, 20, 24] as const;
export const GIF_WIDTHS = [320, 480, 640, 800] as const;
export const DEFAULT_LOOK: GifLook = { quality: 'balanced', motion: null, lossyQ: null, fast: false, loop: 'forever', loopN: 3, fps: 12, width: 480 };

const pct = (v: unknown): number | null => { if (v === null || v === undefined || v === '') return null; const n = Math.round(Number(v) / 10) * 10; return Number.isFinite(n) && n >= 10 ? Math.min(100, n) : null; };
/** A look read from storage made whole and sane. */
export function cleanLook(x: unknown): GifLook {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<GifLook>;
  const q: GifQuality = o.quality === 'small' || o.quality === 'best' ? o.quality : 'balanced';
  const fps = Number(o.fps); const w = Number(o.width); const n = Math.round(Number(o.loopN));
  return { quality: q, motion: pct(o.motion), lossyQ: pct(o.lossyQ), fast: !!o.fast, loop: o.loop === 'once' || o.loop === 'n' ? o.loop : 'forever', loopN: Number.isFinite(n) ? Math.min(20, Math.max(2, n)) : 3,
    fps: Number.isFinite(fps) ? Math.min(30, Math.max(5, Math.round(fps))) : 12, width: Number.isFinite(w) ? Math.min(1280, Math.max(160, Math.round(w))) : 480 };
}
/** The encoders' loop count: 0 for ever, -1 once, n more times (N in all → N − 1 more). */
export const loopCount = (l: GifLook): number => (l.loop === 'once' ? -1 : l.loop === 'n' ? Math.max(1, l.loopN - 1) : 0);
/** What the encoders take from a look (GifAsk's fields; lossy as the amount — 100 − the lossy quality). */
export function lookAsk(l: GifLook): { quality: GifQuality; motion?: number; lossy?: number; fast: boolean; loop: number; fps: number; width: number } {
  return { quality: l.quality, ...(l.motion !== null ? { motion: l.motion } : {}), ...(l.lossyQ !== null ? { lossy: 100 - l.lossyQ } : {}), fast: l.fast, loop: loopCount(l), fps: l.fps, width: l.width };
}
/** The look's width held to the source's (never up). */
export const lookWidth = (l: GifLook, srcW: number): number => (srcW > 0 ? Math.min(l.width, srcW) : l.width);

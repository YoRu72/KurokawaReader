// Capture — the app's own GIF encoder on a computer, behind the engine's GifEncoder: the PC shell's kt:gif (vtgif.rs)
// turns the segment into frames with ffmpeg (subtitles drawn in, the shape cut out, at the GIF's rate and width) and
// converts them with gifenc.rs. Also «frames → GIF»: still pictures (a selection, an «All frames» batch) made into one
// GIF (kt:gifStills). Where the shell has neither, the callers keep ffmpeg's path (job.ts autoGif).
import type { GifEncoder, GifAsk } from './job';

type GifReply = { code: number; log?: string; out?: string; bytes?: number; frames?: number; cancelled?: boolean };
type Desk = { gif?(o: Record<string, unknown>): Promise<GifReply>; gifStills?(o: Record<string, unknown>): Promise<GifReply>; gifCancel?(id: string): Promise<void> };
const desk = (): Desk | null => (window.kurokawaTools as unknown as Desk | undefined) ?? null;
export const shellGifAvailable = (): boolean => typeof desk()?.gif === 'function';
export const shellStillsAvailable = (): boolean => typeof desk()?.gifStills === 'function';

/** The request kt:gif takes for one GIF ask. */
export function gifRequest(o: GifAsk): Record<string, unknown> {
  return { id: o.id, input: o.src, out: o.out, a: o.start, b: o.end, shape: o.shape ?? 'original', cropPos: o.cropPos ?? 0.5, srcW: o.srcW ?? 0, srcH: o.srcH ?? 0, gifFps: o.fps, gifWidth: o.width, quality: o.quality ?? 'balanced', motion: o.motion, lossy: o.lossy, fast: !!o.fast, loop: o.loop ?? 0, subs: o.subs ? 'burn' : 'none', assPath: o.subs?.assPath, fontsDir: o.subs?.fontsDir };
}
const fail = (r: GifReply): never => { throw new Error(r.cancelled || r.code === 255 ? 'cancelled' : (r.log || `gif ${r.code}`)); };

export const shellGif: GifEncoder = {
  // (A shell that answers with no reply of its kind — an older one — is «unavailable»: the caller takes ffmpeg's path.)
  async encode(o) { const r = await desk()!.gif!(gifRequest(o)); if (!r || typeof r.code !== 'number') throw new Error('unavailable'); if (r.code !== 0) fail(r); },
  async estimate(o) { const r = await desk()!.gif!({ ...gifRequest(o), id: `${o.id}-est`, estimate: true }).catch(() => null); return r && r.code === 0 && typeof r.bytes === 'number' ? r.bytes : null; },
};

export interface StillsGif { id: string; files: string[]; out: string; fps: number; maxWidth: number; quality?: 'small' | 'balanced' | 'best'; motion?: number; lossy?: number; fast?: boolean; loop?: number }
/** «frames → GIF»: pictures in order, one every 1/fps s, made into one GIF (a computer whose shell has the encoder). */
export async function gifFromStills(o: StillsGif): Promise<{ out: string; bytes: number; frames: number }> {
  const d = desk(); if (!d?.gifStills) throw new Error('unavailable');
  const r = await d.gifStills({ ...o, quality: o.quality ?? 'balanced', loop: o.loop ?? 0 }); if (!r || typeof r.code !== 'number') throw new Error('unavailable'); if (r.code !== 0) fail(r);
  return { out: r.out ?? o.out, bytes: r.bytes ?? 0, frames: r.frames ?? 0 };
}
export const cancelShellGif = (id: string): Promise<void> => desk()?.gifCancel?.(id) ?? Promise.resolve();

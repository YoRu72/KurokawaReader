// Capture — the app's own GIF encoder on a phone, behind the engine's GifEncoder: this page plans ffmpeg's frames (the
// computer's lists, clipPlan.ts) and the plugin's gifMake (KtGifRun.java) reads them from ffmpeg's pipe into the same
// encoder the computer uses, so quality, motion, lossy, fast and the loop count work alike. A build without the Rust
// core answers «no-core»: the callers keep ffmpeg's palette then (job.ts autoGif, framesGif.ts).
import type { GifAsk, GifEncoder } from './job';
import type { CaptureIO } from './io';
import type { StillsGif } from './gifShell';
import { ktPlugin } from '../native';

type Reply = { code: number; log?: string; out?: string; bytes?: number; frames?: number; cancelled?: boolean };
type Plug = { gifMake?(o: Record<string, unknown>): Promise<Reply>; deviceInfo?(): Promise<{ rustCore?: string | null } | undefined> };
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return typeof p?.gifMake === 'function' ? p : null; };

/** A ready list of frames for the encoder: raw RGBA on ffmpeg's stdout, `w`×`h` at `fps`. */
export interface FramesAsk { id: string; args: string[]; out: string; w: number; h: number; fps: number; quality?: 'small' | 'balanced' | 'best'; motion?: number; lossy?: number; fast?: boolean; loop?: number }

let core: Promise<boolean> | null = null;
/** Whether this phone's build has the encoder (asked once). */
export function phoneGifHere(): Promise<boolean> {
  const p = plug(); if (!p) return Promise.resolve(false);
  return (core ??= Promise.resolve(p.deviceInfo?.()).then((i) => i?.rustCore !== null, () => true));
}
/** One GIF from a ready list; «unavailable» where the encoder is not in this build. */
export async function phoneFrames(o: FramesAsk): Promise<{ out: string; bytes: number; frames: number }> {
  const p = plug(); if (!p) throw new Error('unavailable');
  const r = await p.gifMake!({ id: o.id, args: o.args, out: o.out, w: o.w, h: o.h, fps: o.fps, quality: o.quality ?? 'balanced', ...(o.motion !== undefined ? { motion: o.motion } : {}), ...(o.lossy !== undefined ? { lossy: o.lossy } : {}), fast: !!o.fast, loop: o.loop ?? 0 });
  if (!r || typeof r.code !== 'number' || r.log === 'no-core') { if (r?.log === 'no-core') core = Promise.resolve(false); throw new Error('unavailable'); }
  if (r.code !== 0) throw new Error(r.cancelled || r.code === 255 ? 'cancelled' : r.log || `gif ${r.code}`);
  return { out: r.out ?? o.out, bytes: r.bytes ?? 0, frames: r.frames ?? 0 };
}

async function plan(o: GifAsk, io: CaptureIO, end = o.end): Promise<FramesAsk> {
  const C = await import('./clipPlan');
  let { srcW = 0, srcH = 0 } = o; if (!srcW || !srcH) { const p = await io.probe(o.src).catch(() => null); srcW = p?.width ?? 0; srcH = p?.height ?? 0; }
  const q = { input: o.src, out: o.out, a: o.start, b: end, output: 'gif' as const, shape: o.shape ?? 'original', cropPos: o.cropPos ?? 0.5, srcW, srcH, res: 'keep' as const, quality: o.quality ?? 'balanced', mute: true, subs: o.subs ? 'burn' as const : 'none' as const, ass: o.subs?.assPath, fontsDir: o.subs?.fontsDir, copy: false, gifFps: o.fps, gifWidth: o.width };
  // (No size — a source the prober could not read —: ffmpeg's own path scales without knowing it.)
  const [w, h] = C.gifFrameSize(q); if (!w || !h) throw new Error('unavailable');
  return { id: o.id, args: C.gifFramesArgs(q, 'pipe:1'), out: o.out, w, h, fps: o.fps, quality: o.quality, motion: o.motion, lossy: o.lossy, fast: o.fast, loop: o.loop };
}
/** The first moments measured, then the whole length in proportion. */
const SAMPLE = 1.5;
export const phoneGif: GifEncoder = {
  async encode(o, io) { await phoneFrames(await plan(o, io)); },
  async estimate(o, io) {
    const len = Math.max(0.04, o.end - o.start); const part = Math.min(SAMPLE, len); let out = '';
    try {
      out = await io.temp(`kt-gifest-${o.id.replace(/[^\w-]/g, '')}.gif`, ''); const ask = await plan({ ...o, out, id: `${o.id}-est` }, io, o.start + part);
      const r = await phoneFrames(ask); return r.bytes ? Math.round((r.bytes * len) / part) : null;
    } catch { return null; } finally { if (out) await io.remove(out).catch(() => undefined); }
  },
};
/** «frames → GIF» on a phone: the pictures in order, one every 1/fps s. */
export async function phoneFromStills(o: StillsGif, io: CaptureIO): Promise<{ out: string; bytes: number; frames: number }> {
  if (!plug()) throw new Error('unavailable');
  const C = await import('./clipPlan'); const first = await io.probe(o.files[0]).catch(() => null); const [w, h] = C.imagesSize(first?.width ?? 0, first?.height ?? 0, o.maxWidth); if (!w || !h) throw new Error('unavailable');
  const list = await io.temp(`kt-fg-${o.id}.txt`, C.imagesList(o.files, o.fps));
  try { return await phoneFrames({ id: o.id, args: C.imagesFramesArgs(list, o.fps, w, h), out: o.out, w, h, fps: o.fps, quality: o.quality, motion: o.motion, lossy: o.lossy, fast: o.fast, loop: o.loop }); } finally { await io.remove(list).catch(() => undefined); }
}

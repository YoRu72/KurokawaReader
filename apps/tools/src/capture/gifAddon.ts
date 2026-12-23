// Capture — GIFs by the High-quality GIF add-on: a separate open-source program from its own pack («gif», packs.ts),
// run by the app as a program of its own (never part of it). Behind the engine's GifEncoder, chosen by the setting
// «GIF engine» (Automatic: the add-on when it is installed / Built-in / Add-on):
// - a computer: the shell's kt:gifAddon (vtgifpack.rs) plans and runs both stages itself (burnplan.rs pack_*);
// - a phone: this page plans them with the twin (clipPlan.ts packPngArgs / packArgs / packDiskNeed) and the plugin's
//   gifPack runs them (KtPacks: ffmpeg writes PNG frames into the cache, the add-on's program encodes them).
// Both refuse a run the disk cannot hold («space:<need>:<free>»), cancel the running program's tree, and remove the
// work folder whatever happens.
import type { GifEncoder, GifAsk } from './job';
import type { CaptureIO } from './io';
import { gifRequest, type StillsGif } from './gifShell';
import { getSettings } from '../settings';
import { ktPlugin } from '../native';

export type GifEngine = 'auto' | 'builtin' | 'addon';
export const gifEngine = (): GifEngine => { const e = getSettings().capture?.gifEngine; return e === 'builtin' || e === 'addon' ? e : 'auto'; };

type Reply = { code: number; log?: string; out?: string; bytes?: number; frames?: number; cancelled?: boolean };
type Desk = { gifAddon?(o: Record<string, unknown>): Promise<Reply>; gifAddonCancel?(id: string): Promise<void> };
type Plug = { gifPack?(o: Record<string, unknown>): Promise<Reply>; gifPackCancel?(o: { id: string }): Promise<void> };
const desk = (): Desk | null => { const d = window.kurokawaTools as unknown as Desk | undefined; return typeof d?.gifAddon === 'function' ? d : null; };
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return typeof p?.gifPack === 'function' ? p : null; };

/** Whether the add-on can run here now: a host that runs it and the pack installed. */
export async function addonInstalled(): Promise<boolean> {
  if (!desk() && !plug()) return false;
  const { statusKept } = await import('../packs'); const st = await statusKept().catch(() => null);
  return !!st?.gif?.version;
}
/** What makes a GIF here: the add-on, the app's own encoder, or — a phone's build without it — ffmpeg's palette,
 *  which knows a frame rate, a width and a loop count and nothing else («basic»). */
export type GifMaker = 'addon' | 'builtin' | 'basic';
/** The engine a GIF is made with now: «addon» when chosen or (Automatic) installed; the app's own otherwise. */
export async function engineNow(): Promise<GifMaker> {
  if (gifEngine() !== 'builtin' && (await addonInstalled())) return 'addon';
  if (window.kurokawaTools || !ktPlugin()) return 'builtin';
  return (await (await import('./gifPhone')).phoneGifHere()) ? 'builtin' : 'basic';
}

/** A refusal or failure in words the user reads (the disk, the frame cap, the add-on missing). */
export async function addonReason(log: string): Promise<string> {
  const { t, formatBytes } = await import('../i18n');
  const sp = /^space:(\d+):(\d+)/.exec(log); if (sp) return t('gifAddonNoSpace', { need: formatBytes(Number(sp[1])), free: formatBytes(Number(sp[2])) });
  const fr = /^frames:(\d+):(\d+)/.exec(log); if (fr) return t('gifAddonTooMany', { n: fr[1], max: fr[2] });
  if (/^pack:gif/.test(log)) return t('gifAddonMissing');
  return log;
}
const fail = async (r: Reply): Promise<never> => { throw new Error(r.cancelled || r.code === 255 ? 'cancelled' : await addonReason(r.log || `gif ${r.code}`)); };

/** The phone's plan for one GIF: stage 1's ffmpeg list (frames into «{work}»), the need on the disk, stage 2's list. */
export async function phonePlan(o: GifAsk, io: CaptureIO): Promise<Record<string, unknown>> {
  const C = await import('./clipPlan');
  let { srcW = 0, srcH = 0 } = o; if (!srcW || !srcH) { const p = await io.probe(o.src).catch(() => null); srcW = p?.width ?? 0; srcH = p?.height ?? 0; }
  const q = { input: o.src, out: o.out, a: o.start, b: o.end, output: 'gif' as const, shape: o.shape ?? 'original', cropPos: o.cropPos ?? 0.5, srcW, srcH, res: 'keep' as const, quality: o.quality ?? 'balanced', mute: true, subs: 'none' as const, copy: false, gifFps: o.fps, gifWidth: o.width };
  const [w, h] = C.gifFrameSize(q); const n = C.packFrameCount(o.end - o.start, o.fps);
  return { id: o.id, frames: C.packPngArgs(C.gifFramesArgs(q, 'pipe:1'), '{work}'), need: C.packDiskNeed(w || o.width, h || Math.round(o.width * 9 / 16), n), maxFrames: C.PACK_MAX_FRAMES, count: n,
    pack: C.packArgs({ fps: o.fps, width: w || o.width, quality: o.quality ?? 'balanced', motion: o.motion, lossy: o.lossy, fast: !!o.fast, loop: o.loop ?? 0, out: o.out }, []), out: o.out };
}

export const addonGif: GifEncoder = {
  async encode(o, io) {
    const d = desk(); if (d && io.kind === 'pc') { const r = await d.gifAddon!({ ...gifRequest(o), kind: 'video' }); if (!r || typeof r.code !== 'number') throw new Error('unavailable'); if (r.code !== 0) await fail(r); return; }
    const p = plug(); if (p && io.kind === 'android') { const r = await p.gifPack!(await phonePlan(o, io)); if (!r || typeof r.code !== 'number') throw new Error('unavailable'); if (r.code !== 0) await fail(r); return; }
    throw new Error('unavailable');
  },
  async estimate(o, io) { const d = desk(); if (!d || io.kind !== 'pc') return null; const r = await d.gifAddon!({ ...gifRequest(o), kind: 'video', id: `${o.id}-est`, estimate: true }).catch(() => null); return r && r.code === 0 && typeof r.bytes === 'number' ? r.bytes : null; },
};
/** «frames → GIF» by the add-on (a computer: kt:gifAddon with the pictures; a phone: the plugin with the twin's plan). */
export async function addonFromStills(o: StillsGif): Promise<{ out: string; bytes: number; frames: number }> {
  const d = desk();
  if (d) { const r = await d.gifAddon!({ ...o, kind: 'stills', quality: o.quality ?? 'balanced', loop: o.loop ?? 0 }); if (!r || typeof r.code !== 'number') throw new Error('unavailable'); if (r.code !== 0) await fail(r); return { out: r.out ?? o.out, bytes: r.bytes ?? 0, frames: r.frames ?? 0 }; }
  const p = plug(); if (!p) throw new Error('unavailable');
  const C = await import('./clipPlan'); const { captureIO } = await import('./io'); const io = captureIO();
  const first = await io.probe(o.files[0]).catch(() => null); const [w, h] = C.imagesSize(first?.width ?? 0, first?.height ?? 0, o.maxWidth); if (!w) throw new Error('the first picture could not be read');
  const list = await io.temp(`kt-gifpack-${o.id}.txt`, C.imagesList(o.files, o.fps)); const n = C.packFrameCount(o.files.length / Math.max(1, o.fps), o.fps);
  const r = await p.gifPack!({ id: o.id, frames: C.packPngArgs(C.imagesFramesArgs(list, o.fps, w, h), '{work}'), need: C.packDiskNeed(w, h, n), maxFrames: C.PACK_MAX_FRAMES, count: n,
    pack: C.packArgs({ fps: o.fps, width: w, quality: o.quality ?? 'balanced', motion: o.motion, lossy: o.lossy, fast: !!o.fast, loop: o.loop ?? 0, out: o.out }, []), out: o.out });
  if (!r || typeof r.code !== 'number') throw new Error('unavailable'); if (r.code !== 0) await fail(r);
  return { out: r.out ?? o.out, bytes: r.bytes ?? 0, frames: r.frames ?? 0 };
}
export const cancelAddon = (id: string): Promise<void> => { const d = desk(); if (d?.gifAddonCancel) return d.gifAddonCancel(id).catch(() => undefined); const p = plug(); return p?.gifPackCancel ? p.gifPackCancel({ id }).catch(() => undefined) : Promise.resolve(); };

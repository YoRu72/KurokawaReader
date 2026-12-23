// GIF — a project made into a file: the page's one plan (plan.ts) handed to whichever encoder is chosen here — the
// High-quality add-on, the app's own (the shell on a computer, the plugin on a phone: the same code), or ffmpeg's
// palette on a phone's build without it — and the size told beforehand from its first moments. A film or a moving
// WebP is made from the same plan by ffmpeg, where this ffmpeg has an encoder for it (filmEncoder).
import { captureIO, scanMedia, type CaptureIO, type SubPlan } from '../capture/io';
import { packArgs, packDiskNeed, packPngArgs, PACK_MAX_FRAMES } from '../capture/clipPlan';
import { addonReason, engineNow, type GifMaker } from '../capture/gifAddon';
import { lookAsk } from '../capture/gifLook';
import { listen } from '../capture/clipExport';
import { ktPlugin } from '../native';
import { overlayFiles } from './overlay';
import { filmArgs, orderedList, paletteArgs, passOf, planGif, REVERSE_MEMORY, type GifPlan } from './plan';
import { MAX_FRAMES, tooMany, type Format, type GifProject } from './project';
import { workFolder, type Work } from './work';

export interface Made { out: string; bytes: number; frames: number; w: number; h: number; /** Which encoder; «film»: ffmpeg's own for a film or a WebP. */ maker: GifMaker | 'film' }
type Reply = { code: number; log?: string; out?: string; bytes?: number; frames?: number; cancelled?: boolean };
type Desk = { gif?(o: Record<string, unknown>): Promise<Reply>; gifAddon?(o: Record<string, unknown>): Promise<Reply> };
type Plug = { gifPack?(o: Record<string, unknown>): Promise<Reply> };

const stopped = new Set<string>();
/** A running job stopped, whichever stage it is at. */
export async function cancelMake(id: string): Promise<void> { stopped.add(id); await captureIO().cancel(id).catch(() => undefined); }
const check = (id: string): void => { if (stopped.has(id)) throw new Error('cancelled'); };
/** ffmpeg's own last words, without its banner or its counters. */
const lastLine = (log: string): string => log.split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l && !/^(frame=|size=|\w+=\S*$|video:|Conversion failed)/.test(l)).pop()?.slice(0, 300) ?? '';
const failed = (r: Reply | null | undefined): Error => new Error(!r ? 'unavailable' : r.cancelled || r.code === 255 ? 'cancelled' : lastLine(r.log ?? '') || `gif ${r.code}`);

/* ---------- films and moving WebPs ---------- */
const FILMS: Record<Exclude<Format, 'gif'>, string[]> = { webp: ['libwebp_anim', 'libwebp'], mp4: ['libx264'] };
const films = new Map<string, Promise<string | null>>();
/** The encoder this ffmpeg has for a format, found by making a tiny one; null: none, and the format is not offered. */
export function filmEncoder(format: Exclude<Format, 'gif'>, io: CaptureIO = captureIO()): Promise<string | null> {
  let q = films.get(format); if (q) return q; if (io.kind === 'web') return Promise.resolve(null);
  q = (async () => {
    const c = document.createElement('canvas'); c.width = c.height = 32; c.getContext('2d')!.fillRect(0, 0, 32, 32); const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')); if (!b) return null; const id = `gifenc-${format}`; const work = await workFolder(io, id);
    try {
      const png = await work.put('a.png', new Uint8Array(await b.arrayBuffer())); const raw = ['-y', '-hide_banner', '-nostdin', '-loop', '1', '-t', '0.4', '-i', png, '-an', '-r', '5', '-pix_fmt', 'rgba'];
      for (const e of FILMS[format]) if ((await io.ff(filmArgs(raw, io.join(work.dir, `t.${format}`), format, e, 'small', 0), id).catch(() => null))?.code === 0) return e; return null;
    } finally { await work.drop(); }
  })(); films.set(format, q); q.then((e) => { if (!e) films.delete(format); }, () => films.delete(format)); return q;
}

/** One plan encoded to `out` by `maker`; «unavailable» where that encoder cannot be reached. */
async function encode(p: GifProject, plan: GifPlan, args: string[], out: string, maker: GifMaker, id: string, io: CaptureIO): Promise<Reply> {
  const l = lookAsk(p.look); const look = { quality: l.quality, motion: l.motion, lossy: l.lossy, fast: l.fast, loop: l.loop }; const ask = { id, kind: 'frames', args, w: plan.w, h: plan.h, fps: plan.fps, len: plan.len, out, ...look };
  if (maker === 'basic') { const r = await io.ff(paletteArgs(args, out, l.loop), id); return { ...r, bytes: 0, frames: plan.frames }; }
  if (io.kind === 'pc') {
    const d = window.kurokawaTools as unknown as Desk; const f = maker === 'addon' ? d.gifAddon : d.gif; const r = f ? await f.call(d, ask) : null;
    if (!r || typeof r.code !== 'number') throw new Error('unavailable'); return r;
  }
  if (maker === 'builtin') { const r = await (await import('../capture/gifPhone')).phoneFrames({ ...ask, quality: l.quality }); return { code: 0, ...r }; }
  const g = ktPlugin() as unknown as Plug | null; if (!g?.gifPack) throw new Error('unavailable');
  return g.gifPack({ id, frames: packPngArgs(args, '{work}'), need: packDiskNeed(plan.w, plan.h, plan.frames), maxFrames: PACK_MAX_FRAMES, count: plan.frames, pack: packArgs({ fps: plan.fps, width: plan.w, out, ...look }, []), out });
}

export interface MakeOptions { subs?: SubPlan | null; /** 0–1. */ onProgress?(share: number): void; /** Only the first moments, for the size. */ sample?: number }
/** The project's GIF written to `out` («» with `sample`: into the job's own folder, gone with it). */
export async function makeGif(p: GifProject, id: string, out: string, o: MakeOptions = {}, io: CaptureIO = captureIO()): Promise<Made> {
  if (io.kind === 'web') throw new Error('web'); const many = tooMany(p); if (many) throw new Error(await addonReason(`frames:${many}:${MAX_FRAMES}`));
  const film = p.format === 'gif' ? null : await filmEncoder(p.format, io); if (p.format !== 'gif' && !film) throw new Error('unavailable'); stopped.delete(id);
  let work: Work | null = null; let plan = planGif(p, { sample: o.sample }); let part = 0; let share = 1; const off = o.onProgress ? await listen((e) => {
    // (The phone's add-on tells a share, not seconds, once it encodes.)
    if (e.id !== id || !Number.isFinite(e.time)) return; const of = (e as { stage?: string }).stage === 'gif' && io.kind === 'android' ? 0.5 + e.time / 2 : e.time / plan.len; o.onProgress!(Math.min(0.99, part + share * Math.max(0, Math.min(1, of))));
  }) : () => undefined;
  try {
    work = await workFolder(io, `gif-${id}`); check(id); const over = await overlayFiles(p, passOf(p, o.sample), work, () => check(id));
    plan = planGif(p, { sample: o.sample, subs: o.subs, over, memory: REVERSE_MEMORY[io.kind === 'pc' ? 'pc' : 'phone'] }); check(id); let args = await work.fill(plan.args, plan.files);
    if (plan.pre) {
      share = 0.5; const r = await io.ff(await work.fill(plan.pre.args, plan.files), id); check(id); if (r.code !== 0) throw failed(r); part = 0.5;
      const names = (await io.names(work.dir)).filter((n) => /^frame\d+\.png$/.test(n)).sort(); if (!names.length) throw new Error('no frame decoded'); const at = work.dir;
      args = await work.fill(plan.args, [{ token: '{order}', name: 'order.txt', text: orderedList(names.map((n) => io.join(at, n)), p.play) }]); check(id);
    }
    const file = out || io.join(work.dir, `sample.${p.format}`);
    if (film && p.format !== 'gif') {
      const l = lookAsk(p.look); const f = await io.ff(filmArgs(args, file, p.format, film, p.look.quality, l.loop), id); if (f.code !== 0) { if (out) await io.remove(out).catch(() => undefined); check(id); throw failed(f); } check(id);
      const bytes = (await io.read(file))?.length ?? 0; if (!bytes) throw new Error('nothing was written'); if (out && io.kind === 'android') await scanMedia([out]).catch(() => undefined); o.onProgress?.(1); return { out: file, bytes, frames: plan.frames, w: plan.w, h: plan.h, maker: 'film' };
    }
    const first = await engineNow(); let r: Reply | null = null; let maker = first;
    for (const m of [first, 'builtin', 'basic'] as GifMaker[]) {
      if (r || (m !== first && (first === 'basic' || (first === 'builtin' && m === 'builtin')))) continue; maker = m;
      try { r = await encode(p, plan, args, file, m, id, io); } catch (e) { if ((e as Error).message !== 'unavailable') throw e; } check(id);
    }
    if (!r) throw new Error('unavailable');
    if (r.code !== 0 && maker === 'basic' && out) await io.remove(out).catch(() => undefined);
    if (r.code !== 0) throw maker === 'addon' && /^(space|frames|pack):/.test(r.log ?? '') ? new Error(await addonReason(r.log!)) : failed(r);
    let bytes = r.bytes ?? 0; if (!bytes) bytes = (await io.read(file))?.length ?? 0; if (!bytes) throw new Error('no GIF was written');
    if (out && io.kind === 'android') await scanMedia([out]).catch(() => undefined);
    o.onProgress?.(1); return { out: file, bytes, frames: r.frames || plan.frames, w: plan.w, h: plan.h, maker };
  } finally { off(); stopped.delete(id); await work?.drop(); }
}
/** The size it will have, measured on its first moments; null when it cannot be told (or was overtaken). */
export async function guessSize(p: GifProject, id: string, o: { subs?: SubPlan | null } = {}, io: CaptureIO = captureIO()): Promise<number | null> {
  try { const whole = planGif(p).frames; const s = 1.5; const n = Math.min(whole, planGif(p, { sample: s }).frames); const r = await makeGif(p, id, '', { ...o, sample: s }, io); return Math.round((r.bytes * whole) / n); } catch { return null; }
}

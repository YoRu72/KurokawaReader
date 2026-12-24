// Capture — the editor's exports: segments made into MP4 / MKV / GIF clips (or stills and a grid, by the engine), run
// in the section's queue (one at a time, progress, a pause between segments, cancel), what they saved added to the
// episode's results and the gallery.
// - A computer: its shell plans and runs each clip (vtburn.rs: the encoders it has, hardware first; burned-in
//   subtitles drawn by libass with the video's fonts, the user's and the app's Arabic fallback). A shell without that
//   (an older one) gets the same lists from this page's twin of the planner (clipPlan.ts), run through its ffmpeg.
// - A phone: the twin's lists run by the ffmpeg pack (software encoders), the subtitles none or kept as a track —
//   never burned in. MKV too: the pack's ffmpeg writes Matroska itself (a copy of the streams into another box).
// - The web build: stills and grids only (no ffmpeg) — the editor says so.
// A stream copy («Fast, no re-encode») begins on the keyframe at or before A; when that keyframe is A itself and
// nothing about the picture changes, the copy is used by itself (exact and fast).
import { captureIO, type ProbeInfo, type SubPlan } from './io';
import { enqueue, subPlan, extractSub, currentGifEncoder, notePartDir, type CaptureJob, type JobResult, type Ctl } from './job';
import { canCopy, clipAttempts, concatArgs, concatList, estimateClip, cropBox, GIF_MAX, softProblem, type ClipOutput, type ClipQuality, type ClipRequest, type ClipRes, type ClipShape, type ClipSubsMode } from './clipPlan';
import { unique, safePart } from './naming';
import { segTime, type Segment } from './segments';
import { getLib, sourceOf, sectionRecipe, trackJob, runEpisode } from './live';
import { findEp } from './library';
import type { Pick } from './types';
import { ktPlugin } from '../native';
import { hear } from '../nativeHear';
import { t } from '../i18n';
import { cleanLook, lookAsk, type GifLook } from './gifLook';

export type ExportOutput = ClipOutput | 'stills' | 'grid';
export interface ExportSpec {
  output: ExportOutput;
  /** Several segments: one file each (false) or joined into one (MP4 / MKV only). */
  join: boolean;
  shape: ClipShape; cropPos: number; res: ClipRes; quality: ClipQuality; mute: boolean;
  subs: ClipSubsMode;
  /** A subtitle file chosen to burn in (a video with none of its own). */
  subFile?: string;
  /** «Fast, no re-encode»: a stream copy from the keyframe at or before A. */
  fast: boolean;
  /** Where (empty: the downloads folder on a computer, Movies/KUROKAWACLIPS on a phone). */
  dest: string;
  gifFps: number; gifWidth: number;
  /** GIF: its look (quality, the Advanced fold); fps and width mirror gifFps / gifWidth. */
  gifLook?: GifLook;
  /** Stills: how many over the segments. */
  stills: number;
}
export const DEFAULT_SPEC: ExportSpec = { output: 'mp4', join: false, shape: 'original', cropPos: 0.5, res: 'keep', quality: 'balanced', mute: false, subs: 'none', fast: false, dest: '', gifFps: 12, gifWidth: 480, stills: 6 };
/** The spec's GIF look (an older spec — fps and width only — given the rest's defaults). */
export const specLook = (s: ExportSpec): GifLook => cleanLook({ ...(s.gifLook ?? {}), fps: s.gifLook?.fps ?? s.gifFps, width: s.gifLook?.width ?? s.gifWidth });
export type Platform = 'pc' | 'android' | 'web';
export const platform = (): Platform => captureIO().kind;
/** What each platform can make. */
export const outputsFor = (p: Platform): ExportOutput[] => (p === 'web' ? ['stills', 'grid'] : ['mp4', 'mkv', 'gif', 'stills', 'grid']);
/** The subtitle choices for an output: burned in on a computer only. */
export function subsFor(p: Platform, o: ExportOutput): ClipSubsMode[] {
  if (p === 'web' || o === 'stills' || o === 'grid') return ['none'];
  if (o === 'gif') return p === 'pc' ? ['none', 'burn'] : ['none'];
  return p === 'pc' ? ['none', 'soft', 'burn'] : ['none', 'soft'];
}
/** The spec made to fit the platform (a choice it cannot make put back to one it can). */
export function fitSpec(s: ExportSpec, p: Platform): ExportSpec {
  const outs = outputsFor(p); const output = outs.includes(s.output) ? s.output : outs[0];
  const subs = subsFor(p, output).includes(s.subs) ? s.subs : 'none';
  return { ...s, output, subs, join: s.join && (output === 'mp4' || output === 'mkv'), fast: s.fast && output !== 'gif' && subs !== 'burn' };
}

/* ---- facts of a file, read once ---- */
const probes = new Map<string, Promise<ProbeInfo>>();
export function probeOf(src: string): Promise<ProbeInfo> { let p = probes.get(src); if (!p) { p = captureIO().probe(src); probes.set(src, p); p.catch(() => probes.delete(src)); } return p; }
const textSub = (codec: string) => /ass|ssa|subrip|srt|webvtt|mov_text|text/i.test(codec);

/** The request for one segment (or the first of a joined group). */
export function requestFor(src: string, seg: { a: number; b: number }, s: ExportSpec, probe: ProbeInfo, out: string): ClipRequest {
  const output = (s.output === 'stills' || s.output === 'grid' ? 'mp4' : s.output) as ClipOutput;
  const sub0 = probe.subs[0]; const b = output === 'gif' ? Math.min(seg.b, seg.a + GIF_MAX) : seg.b;
  return { input: src, out, a: seg.a, b, output, shape: s.shape, cropPos: s.cropPos, srcW: probe.width, srcH: probe.height, res: s.res, quality: s.quality, mute: s.mute || output === 'gif',
    subs: s.subs, softTrack: s.subs === 'soft' && sub0 ? 0 : undefined, softText: sub0 ? textSub(sub0.codec) : undefined, copy: false, gifFps: s.gifFps, gifWidth: s.gifWidth };
}
/** A segment's rough size. */
export function estimateFor(seg: { a: number; b: number }, s: ExportSpec, probe: ProbeInfo | null, fileBytes = 0): number {
  if (!probe) return 0; if (s.output === 'stills' || s.output === 'grid') return 0;
  const q = requestFor('', seg, s, probe, ''); const copy = s.fast && canCopy(q);
  return estimateClip({ ...q, copy }, probe.fps, fileBytes && probe.duration ? (fileBytes * 8) / probe.duration : undefined);
}
/** What a kept subtitle cannot do here, as a string key ('' when it can). */
export function softNote(s: ExportSpec, probe: ProbeInfo | null): '' | 'capEdSoftNone' | 'capEdSoftPictureMp4' {
  if (s.subs !== 'soft' || !probe) return ''; const sub0 = probe.subs[0]; if (!sub0) return 'capEdSoftNone';
  return softProblem(s.output === 'mkv' ? 'mkv' : 'mp4', textSub(sub0.codec)) ? 'capEdSoftPictureMp4' : '';
}
/** Whether «Fast, no re-encode» can be offered for these choices (nothing about the picture changes). */
export function fastPossible(s: ExportSpec, probe: ProbeInfo | null): boolean {
  if (!probe || s.output === 'gif' || s.output === 'stills' || s.output === 'grid') return false;
  return canCopy(requestFor('', { a: 0, b: 1 }, s, probe, ''));
}
/** The keyframe a copy of the segment begins on (at or before A), or null when it cannot be read. */
export async function keyframeFor(src: string, a: number): Promise<number | null> { try { const { keyframeBefore } = await import('../player/cut'); return await keyframeBefore(src, a); } catch { return null; } }

/* ---- the shells ---- */
type Prog = { id: string; time: number; size?: number; speed?: number; done?: boolean };
type Desk = { burn?(o: Record<string, unknown>): Promise<{ code: number; log: string; encoder?: string; args?: string[]; out?: string; cancelled?: boolean; tried?: string[] }>; burnCancel?(id: string): Promise<void>; burnEncoders?(): Promise<{ listed: string[]; order: string[] }>; onFfmpegProgress?(cb: (p: Prog) => void): () => void; ffmpegCancel(id: string): Promise<void>; clipsDir?(): Promise<{ dir: string }> };
type Plug = { addListener(ev: string, cb: (p: Prog) => void): unknown; clipsDir(): Promise<{ dir: string }>; mediaScan?(o: { path: string }): Promise<void> };
const desk = (): Desk | null => (captureIO().kind === 'pc' ? (window.kurokawaTools as unknown as Desk) : null);
const plug = (): Plug | null => (captureIO().kind === 'android' ? (ktPlugin() as unknown as Plug) : null);
/** The run's progress heard from the shell (exported for the tests). */
export async function listen(fn: (p: Prog) => void): Promise<() => void> {
  const d = desk(); if (d?.onFfmpegProgress) return d.onFfmpegProgress(fn);
  // (The phone's bridge answers addListener with a promise or with the handle itself: both are taken.)
  const p = plug(); if (p?.addListener) { const h = await hear(p, 'ffmpegProgress', fn); return () => h.remove(); }
  return () => undefined;
}
/** The folder clips go to by default. */
export async function clipsDir(): Promise<string> {
  const io = captureIO(); if (io.kind === 'android') return (await plug()!.clipsDir()).dir; return io.defaultDir();
}

/* ---- names ---- */
const extOfOut = (o: ExportOutput) => (o === 'mkv' ? 'mkv' : o === 'gif' ? 'gif' : 'mp4');
/** A clip's file name: the episode's, the segment's name or its times. */
export function clipStem(file: string, segs: Segment[], idx: number): string {
  const base = file.replace(/\.[^.]+$/, ''); const s = segs[0];
  const label = s.name ? s.name : `${segTime(s.a)}-${segTime(segs[segs.length - 1].b)}`.replace(/:/g, '.');
  void idx; return safePart(`${base} ${segs.length > 1 ? `${label} +${segs.length - 1}` : label}`) || 'clip';
}

/* ---- the run ---- */
export interface ExportRun { job: CaptureJob; files: () => string[] }
/** The segments exported as asked (queued behind other runs): the job, or null when nothing can be made here. */
export function exportClips(epId: string, segsIn: Segment[], specIn: ExportSpec): CaptureJob | null {
  const ep = findEp(getLib(), epId); if (!ep || !segsIn.length) return null;
  const p = platform(); const spec = fitSpec(specIn, p); const segs = segsIn.slice().sort((x, y) => x.a - y.a);
  if (spec.output === 'stills' || spec.output === 'grid') return stillsFrom(epId, segs, spec);
  if (p === 'web') return null;
  const recipe = sectionRecipe(); let runId = '';
  const job = enqueue(sourceOf(ep), recipe, { task: (j, c) => { runId = `${j.id}-clip`; return clipTask(j, c, epId, segs, spec, runId); }, onCancel: () => { const d = desk(); if (d?.burnCancel) void d.burnCancel(runId).catch(() => undefined); void captureIO().cancel(runId).catch(() => undefined); } });
  trackJob(epId, job); return job;
}
/** Stills or a grid over the segments: the engine's own run, with the frames spread over them. */
function stillsFrom(epId: string, segs: Segment[], spec: ExportSpec): CaptureJob | null {
  const total = segs.reduce((t, s) => t + (s.b - s.a), 0); const n = Math.max(1, Math.min(60, spec.stills)); const picks: Pick[] = [];
  for (const s of segs) { const k = Math.max(1, Math.round((n * (s.b - s.a)) / Math.max(0.001, total))); for (let i = 0; i < k && picks.length < n; i++) picks.push({ t: Math.round((s.a + ((i + 0.5) * (s.b - s.a)) / k) * 1000) / 1000, scene: -1, bucket: picks.length, reason: 'manual' }); }
  const r = sectionRecipe(); return runEpisode(epId, { recipe: { ...r, mode: 'pick', stills: spec.output === 'stills', grid: spec.output === 'grid', gifs: false, count: picks.length, dest: spec.dest || r.dest }, picks, toDest: !!spec.dest });
}

async function clipTask(job: CaptureJob, c: Ctl, epId: string, segs: Segment[], spec: ExportSpec, runId: string): Promise<JobResult> {
  const io = captureIO(); const ep = findEp(getLib(), epId); if (!ep) throw new Error('gone');
  const src = ep.src; const probe = await probeOf(src); const phone = io.kind === 'android'; const d = desk();
  const dir = spec.dest || await clipsDir(); await io.mkdir(dir).catch(() => undefined);
  // (A clip is written as «name.kt-part.ext» here: the folder recorded, so an export killed with the app is swept at the next start.)
  if (io.kind !== 'web') notePartDir(dir);
  const taken = new Set((await io.names(dir)).map((x) => x.toLowerCase()));
  const groups: Segment[][] = spec.join && segs.length > 1 && spec.output !== 'gif' ? [segs] : segs.map((s) => [s]);
  const lens = groups.map((g) => g.reduce((t, s) => t + Math.max(0, (spec.output === 'gif' ? Math.min(s.b, s.a + GIF_MAX) : s.b) - s.a), 0)); const total = Math.max(0.1, lens.reduce((a, b) => a + b, 0));
  let doneLen = 0; let curLen = 1; let curPart = '';
  const off = await listen((pr) => { if (pr.id !== runId) return; c.progress('clip', (doneLen + Math.min(curLen, Math.max(0, pr.time || 0))) / total); });
  const made: string[] = []; const files: string[] = []; const spans: { a: number; b: number; name?: string }[][] = []; const encoders: string[] = []; const parts: string[] = [];
  try {
    // The subtitles to burn in: for the shell, the text and the fonts handed over; for the page's own lists, the ASS
    // and its fonts folder made here (the same as the stills' — Arabic in missing fonts given Uthman Taha Naskh).
    let burnText = ''; let fontPaths: string[] = []; let fallback = ''; let fallbackFamily = ''; let plan: SubPlan | null = null;
    if (spec.subs === 'burn') {
      if (d?.burn && spec.output !== 'gif') ({ burnText, fontPaths, fallback, fallbackFamily } = await burnInputs(io, src, spec, probe, job.id, made));
      else { plan = await subPlan(io, sourceOf(ep), { ...sectionRecipe(), subs: 'drawn', subFile: spec.subFile }, probe, job.id, made); if (!plan) throw new Error(t('capEdNoSubtitle')); }
      if (d?.burn && spec.output !== 'gif' && !burnText) throw new Error(t('capEdNoSubtitle'));
    }
    for (let gi = 0; gi < groups.length; gi++) {
      if (c.isCancelled()) throw new Error('cancelled'); await c.waitIfPaused(); if (c.isCancelled()) throw new Error('cancelled');
      const g = groups[gi]; curLen = lens[gi];
      const name = unique(clipStem(ep.name, g, gi), extOfOut(spec.output), taken); const out = io.join(dir, name);
      const part = out.replace(/(\.[^.]+)$/, '.kt-part$1'); curPart = d?.burn && spec.output !== 'gif' ? '' : part;
      if (spec.output === 'gif') {
        const s0 = g[0];
        await currentGifEncoder().encode({ src, start: s0.a, end: Math.min(s0.b, s0.a + GIF_MAX), out: part, subs: io.kind === 'pc' ? plan : null, id: runId, index: gi, shape: spec.shape, cropPos: spec.cropPos, srcW: probe.width, srcH: probe.height, ...lookAsk(specLook(spec)) }, io, made);
        if (c.isCancelled()) { await io.remove(part).catch(() => undefined); throw new Error('cancelled'); }
        files.push(await io.rename(part, name)); encoders.push('gif');
      } else {
        const req = requestFor(src, g[0], spec, probe, out);
        // (A copy when it can be one: asked for, or — nothing changing — when A is a keyframe itself.)
        if (canCopy(req) && g.length === 1) { const kf = await keyframeFor(src, g[0].a); const frame = 1 / (probe.fps || 24); if (kf !== null && kf <= g[0].a + 0.01 && (spec.fast || g[0].a - kf <= frame * 0.6)) { req.copy = true; req.a = kf; } }
        else if (spec.fast && canCopy(req)) req.copy = true;
        if (d?.burn) {
          const r = await d.burn({ id: runId, ...req, segments: g.map((s) => ({ a: s.a, b: s.b })), join: g.length > 1, assText: burnText || undefined, fonts: fontPaths, fallbackFont: fallback || undefined, fallbackFamily: fallbackFamily || undefined });
          // (Cancelled while the shell was putting the finished clip in its place: a run called off leaves nothing. The name was free before it.)
          if (c.isCancelled() && !r.cancelled && r.code === 0) await io.remove(r.out || out).catch(() => undefined);
          if (r.cancelled || c.isCancelled()) throw new Error('cancelled');
          if (r.code !== 0) throw new Error(r.log || `ffmpeg ${r.code}`);
          files.push(r.out || out); encoders.push(r.encoder ?? '');
        } else {
          if (plan) { req.ass = plan.assPath; req.fontsDir = plan.fontsDir; }
          const enc = await runPlanned(io, req, g, part, phone, runId, c, made, parts); if (c.isCancelled()) throw new Error('cancelled'); encoders.push(enc);
          files.push(await io.rename(part, name));
        }
      }
      curPart = ''; taken.add(name.toLowerCase()); spans.push(g.map((s) => ({ a: s.a, b: s.b, name: s.name })));
      doneLen += lens[gi]; c.progress('clip', doneLen / total);
      void plug()?.mediaScan?.({ path: files[files.length - 1] }).catch(() => undefined);
    }
    c.progress('finish', 1);
    return { dir, files, count: files.length, spans, encoders };
  } catch (e) {
    // (Nothing half-made left: the clip being written — the shell removes its own —, the parts of a join.)
    if (curPart) await io.remove(curPart).catch(() => undefined);
    throw e;
  } finally {
    off(); for (const p of [...made, ...parts]) await io.remove(p).catch(() => undefined);
  }
}

/** The page's own lists run in turn (an encoder that fails → the next); several segments made alike, then joined. */
async function runPlanned(io: ReturnType<typeof captureIO>, req: ClipRequest, g: Segment[], part: string, phone: boolean, id: string, c: Ctl, made: string[], parts: string[]): Promise<string> {
  const pc = io.kind === 'pc'; let available: string[] | null = null;
  if (pc && !req.copy) { const d = desk(); const r = await d?.burnEncoders?.().catch(() => null); if (r?.listed) available = r.listed; }
  const runAttempts = async (q: ClipRequest, only?: string): Promise<string> => {
    let why = ''; for (const [enc, args] of clipAttempts(q, available, phone)) {
      if (only && enc !== only) continue; if (c.isCancelled()) throw new Error('cancelled');
      const r = await io.ff(args, id).catch((e: unknown) => ({ code: -1, log: String((e as Error)?.message ?? e) }));
      if (r.code === 0) return enc; await io.remove(q.out).catch(() => undefined); if (c.isCancelled()) throw new Error('cancelled');
      const { ffmpegReason } = await import('../player/clipJob'); why = ffmpegReason(r.log) || `ffmpeg ${r.code}`;
    }
    throw new Error(why || 'ffmpeg');
  };
  if (g.length === 1) return runAttempts({ ...req, out: part });
  let used = ''; const ps: string[] = [];
  for (let k = 0; k < g.length; k++) { const p = part.replace(/(\.[^.]+)$/, `.${k}$1`); ps.push(p); parts.push(p); used = await runAttempts({ ...req, a: g[k].a, b: g[k].b, out: p }, used || undefined); }
  const list = await io.temp(`${id}-parts.txt`, concatList(ps)); made.push(list);
  const r = await io.ff(concatArgs(list, part, req.output), id); if (r.code !== 0) throw new Error(c.isCancelled() ? 'cancelled' : 'concat');
  return used;
}

/** For the shell: the subtitle text to burn in (the file's own text track, or the chosen file), the user's fonts it
 *  names and the app's Arabic fallback, written to temporary files. */
async function burnInputs(io: ReturnType<typeof captureIO>, src: string, spec: ExportSpec, probe: ProbeInfo, id: string, made: string[]): Promise<{ burnText: string; fontPaths: string[]; fallback: string; fallbackFamily: string }> {
  let ass = '';
  if (spec.subFile) {
    const b = await io.read(spec.subFile); if (b) { const S = await import('../player/subs'); const text = S.decodeSubtitle(b);
      if (/\.(ass|ssa)$/i.test(spec.subFile)) ass = text; else { const { cuesToStyledAss } = await import('../player/clipArgs'); ass = cuesToStyledAss(S.parseCues(text, /\.vtt$/i.test(spec.subFile) ? 'vtt' : 'srt'), { font: '', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'none' }, probe.height || 1080); } }
  }
  if (!ass && probe.subs.some((x) => textSub(x.codec))) { const tmp = await io.temp(`cap-${id}-own.ass`, ''); made.push(tmp); ass = (await extractSub(io, src, tmp, id)) ?? ''; }
  if (!ass) return { burnText: '', fontPaths: [], fallback: '', fallbackFamily: '' };
  const fontPaths: string[] = [];
  try { const F = await import('../player/fonts'); const lib = await F.fontFiles(F.fontsUsed(ass)); const { fontFileName } = await import('../player/fontFileName'); for (const [fam, b] of Object.entries(lib)) { const p = await io.tempBytes(`${fontFileName(fam)}.ttf`, b, `clipfonts-${id}`); made.push(p); fontPaths.push(p); } } catch { /* none of the user's */ }
  // (The face for missing fonts: the user's, the placeholder, the app's own — subFallback.ts; never a system font.)
  let fallback = '', fallbackFamily = ''; try { const SB = await import('../player/subFallback'); const fb = await SB.fallbackFile(SB.dialogueText(ass)); fallback = await io.tempBytes(fb.name, fb.bytes, `clipfonts-${id}`); fallbackFamily = fb.family; made.push(fallback); } catch { /* none */ }
  // (The Latin companion handed over with the fonts: Uthman has no Latin letters.)
  try { const FS = await import('../player/fontSources'); const lp = await io.tempBytes(FS.LATIN_FILE, await FS.latinFileBytes(), `clipfonts-${id}`); made.push(lp); fontPaths.push(lp); } catch { /* none */ }
  return { burnText: ass, fontPaths, fallback, fallbackFamily };
}
/** Whether a shape is cut (for the panel's crop-position control). */
export const shaped = (s: ExportSpec, probe: ProbeInfo | null): boolean => !!probe && !!cropBox(s.shape, s.cropPos, probe.width, probe.height);

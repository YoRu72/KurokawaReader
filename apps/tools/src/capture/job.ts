// Capture — one run of a recipe on one video, and the queue of runs (one at a time; each with its progress, paused
// or cancelled between frames; it goes on while the player is closed). A STREAM is accepted at any time: its run
// waits — «waits for the download to finish» — and starts by itself once the file is whole, never scanning a part.
// What it writes goes first into a staging folder (or «.kt-part» names), renamed into place only at the end: a
// cancelled or failed run leaves nothing behind.
import type { Chapter, CueLite, Pick, GifMoment, ScanResult, PickOptions, GifOptions } from './types';
import type { Recipe } from './recipe';
import type { Cue } from '../player/subs';
import type { SubStyle, SecondLook } from '../player/clipArgs';
import { captureIO, scanMedia, workDir, type CaptureIO, type FrameAsk, type ProbeInfo, type SubPlan } from './io';
import { scanVideo, scanKey } from './scan';
import { pickStills, pickGifMoments, nearest, freshStills, freshGifs, seenSlots, seenGifSlots, nextSeed } from './pick';
import { batchNames, folderName, parseEpisode, safePart, unique } from './naming';
import { headerLine } from './grid';
import { assCues } from './analyze';
import { lookAsk } from './gifLook';
import { overallOf, skipSaved } from './runcheck';
export { overallOf, skipSaved };

export interface CaptureSource {
  /** A path (PC, Android) or an address the web view plays (web build). */
  src: string;
  /** The video file's name. */
  name: string;
  size?: number; mtime?: number;
  meta?: { show?: string; ep?: string };
  /** The subtitle shown in the player (drawn in when asked): an ASS file's text, or plain lines in the player's look. */
  subtitle?: { ass?: string; cues?: Cue[]; delay?: number; style?: SubStyle; name?: string; /** The page's second line shown with it. */ second?: SecondLook };
  /** Font files that come with the subtitle (a pack's, the torrent's): bytes by file name. */
  fonts?: Record<string, Uint8Array>;
  chapters?: Chapter[];
  /** A stream: whether the file is whole now, and a way to hear when it becomes so. */
  stream?: { complete(): boolean; onComplete(fn: () => void): () => void };
}
export type JobState = 'waiting' | 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled';
export type Phase = 'scan' | 'pick' | 'stills' | 'grid' | 'gifs' | 'clip' | 'finish';
export interface JobResult { dir: string; files: string[]; count: number; zip?: Blob; skipped?: string[]; /** Clips: the segments each file was made from. */ spans?: { a: number; b: number; name?: string }[][]; /** Clips: the encoder that made each (the computer's report). */ encoders?: string[] }
export interface CaptureJob {
  id: string; source: CaptureSource; recipe: Recipe; state: JobState; phase: Phase; progress: number; error?: string; result?: JobResult;
  /** The whole run's share done, 0–1, never going back (the phases weighted by what the recipe asks); 1 once done. */ overall?: number;
  /** A clip export (the editor's), not a capture run. */ kind?: 'capture' | 'clip';
  picks?: Pick[]; gifs?: GifMoment[]; /** All frames: the estimate the user agreed to. */ estimate?: AllEstimate;
  /** The moments the episode already has (not made again by this run). */ skip?: { gifs: { start: number; end: number }[]; stills: number[] };
  /** Tools 0.25.1: made in the app's working storage (auto-save off) — nothing written to the gallery or the chosen folder. */ work?: boolean;
  on(fn: (j: CaptureJob) => void): () => void; cancel(): void; pause(): void; resume(): void;
}
export interface PreparedPicks { scan: ScanResult; picks: Pick[]; gifs: GifMoment[]; probe: ProbeInfo; /** The lines read (the subtitle shown, or the file's own text track): the scene map's speech track. */ cues: CueLite[] }

export const pickOptions = (r: Recipe, seed: number): PickOptions => ({ skipRanges: r.skipRanges, dropDupes: r.dropDupes, rejectBad: r.rejectBad, random: r.random, seed });
export const gifOptions = (r: Recipe, seed: number, cues: CueLite[]): GifOptions => ({ ...pickOptions(r, seed), minLen: r.gif.minLen, maxLen: r.gif.maxLen, byLine: r.gif.byLine, cues });
export const sourceCues = (s: CaptureSource): CueLite[] => (s.subtitle?.ass ? assCues(s.subtitle.ass) : (s.subtitle?.cues ?? []).map((c) => ({ start: c.start + (s.subtitle?.delay ?? 0), end: c.end + (s.subtitle?.delay ?? 0), text: c.text })));
const keyOf = (s: CaptureSource) => scanKey(s.src, s.size, s.mtime);

/** The scan (cached) and the proposed picks, for the preview. */
export async function prepare(s: CaptureSource, r: Recipe, seed: number, o: { id: string; onProgress?(p: number): void; isCancelled?(): boolean; waitIfPaused?(): Promise<void> }, io: CaptureIO = captureIO()): Promise<PreparedPicks> {
  const probe = await io.probe(s.src); let cues = sourceCues(s);
  // (No subtitle shown, but the file has a text track: its lines read too — sung lines mark the opening and ending.)
  if (!cues.length && io.kind !== 'web' && probe.subs.some((x) => /ass|ssa|subrip|srt|webvtt|mov_text/i.test(x.codec))) {
    const tmp = await io.temp(`cap-${o.id}-cues.ass`, '').catch(() => ''); const txt = tmp ? await extractSub(io, s.src, tmp, o.id).catch(() => null) : null; if (tmp) await io.remove(tmp).catch(() => undefined);
    if (txt) cues = assCues(txt);
  }
  const scan = await scanVideo(io, s.src, keyOf(s), { id: o.id, probe, chapters: s.chapters ?? probe.chapters, cues, onProgress: (d) => o.onProgress?.(d), isCancelled: o.isCancelled, waitIfPaused: o.waitIfPaused });
  const picks = r.stills || r.grid ? pickStills(scan, r.count, pickOptions(r, seed)) : [];
  const gifs = r.gifs && io.kind !== 'web' ? pickGifMoments(scan, r.gifCount, gifOptions(r, seed, cues)) : [];
  return { scan, picks, gifs, probe, cues };
}
/** Small pictures of the picks (the preview's grid), one by one as they come. */
export async function previewTiles(s: CaptureSource, picks: Pick[], width: number, each: (i: number, img: Uint8Array) => void, o: { id: string; isCancelled?(): boolean }, io: CaptureIO = captureIO()): Promise<void> {
  for (let i = 0; i < picks.length; i++) { if (o.isCancelled?.()) return; const r = await io.frame(s.src, picks[i].t, { width: 0, format: 'jpg', quality: 80, tile: width }, `${o.id}-tile`).catch(() => null); if (r?.tile) each(i, r.tile); }
}

/** The default font's bytes as a TrueType file (libass's FreeType may not read woff2). */
export const UTHMAN = (): Promise<Uint8Array> => import('../player/fontSources').then((m) => m.bundledFileBytes());
/** The subtitles to draw in: the ASS (the player's, or a plain one turned into ASS in the player's look, or the chosen
 *  file), Arabic in missing fonts given Uthman Taha Naskh, written beside its fonts — the video's attachments, the
 *  pack's, the user's library — for libass. */
export async function subPlan(io: CaptureIO, s: CaptureSource, r: Recipe, probe: ProbeInfo, id: string, made: string[]): Promise<SubPlan | null> {
  let ass = s.subtitle?.ass ? (s.subtitle.delay ? (await import('../player/subs')).shiftAss(s.subtitle.ass, s.subtitle.delay) : s.subtitle.ass) : '';
  // (A styled subtitle as the viewer's ASS mode shows it.)
  if (ass && s.subtitle?.style) ass = (await import('../player/clipArgs')).assInStyle(ass, s.subtitle.style);
  const h0 = probe.height || 1080;
  if (!ass && s.subtitle?.cues?.length) {
    const { cuesToStyledAss } = await import('../player/clipArgs'); const st: SubStyle = s.subtitle.style ?? { font: '', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'none' };
    const by = (cs: Cue[]) => cs.map((c) => ({ ...c, start: c.start + (s.subtitle?.delay ?? 0), end: c.end + (s.subtitle?.delay ?? 0) }));
    ass = cuesToStyledAss(by(s.subtitle.cues), st, h0, { w0: probe.width || undefined, second: s.subtitle.second ? { ...s.subtitle.second, cues: by(s.subtitle.second.cues) } : undefined });
  }
  if (!ass && r.subFile) {
    const b = await io.read(r.subFile); if (b) { const S = await import('../player/subs'); const text = S.decodeSubtitle(b); if (/\.(ass|ssa)$/i.test(r.subFile)) ass = text; else { const { cuesToStyledAss } = await import('../player/clipArgs'); ass = cuesToStyledAss(S.parseCues(text, /\.vtt$/i.test(r.subFile) ? 'vtt' : 'srt'), { font: '', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'none' }, h0); } }
  }
  if (!ass && probe.subs.some((x) => /ass|ssa|subrip|srt|webvtt|mov_text/i.test(x.codec))) {
    // (The video's own first text track, read out of the file.)
    const tmp = await io.temp(`cap-${id}-own.ass`, ''); made.push(tmp);
    const b = await extractSub(io, s.src, tmp, id); if (b) ass = b;
  }
  if (!ass) return null;
  const F = await import('../player/fonts'); const { assDefaultFont } = await import('./clipPlan');
  // (One face per script for the lines whose font is missing — subFallback.ts; never a system font.)
  const sub = `capfonts-${id}`; const SB = await import('../player/subFallback'); const st = SB.scriptTexts(ass);
  const arF = await SB.fallbackFile(st.ar || '\u0639\u0631\u0628\u064a').catch(() => null); const otF = await SB.fallbackFile(st.other || 'Latin').catch(() => null); const fb = st.ar.length > st.other.length ? arF : otF;
  const first = await io.tempBytes(arF?.name ?? 'KT-Uthman.ttf', arF?.bytes ?? (await UTHMAN().catch(() => new Uint8Array(0))), sub); made.push(first);
  if (otF && otF.name !== arF?.name) made.push(await io.tempBytes(otF.name, otF.bytes, sub));
  try { const FS = await import('../player/fontSources'); made.push(await io.tempBytes(FS.LATIN_FILE, await FS.latinFileBytes(), sub)); } catch { /* without the Latin companion */ }
  const dir = first.replace(/[\\/][^\\/]*$/, '');
  const have = new Set<string>();
  for (const p of await io.dumpFonts(s.src, probe.fonts, dir, id)) { made.push(p); const b = await io.read(p); if (b) for (const f of F.familyNames(b)) have.add(f); }
  for (const [name, b] of Object.entries(s.fonts ?? {})) { made.push(await io.tempBytes(name.replace(/[\\/]/g, '_'), b, sub)); for (const f of F.familyNames(b)) have.add(f); }
  const used = F.fontsUsed(ass).filter((x) => !have.has(x.toLowerCase()) && ![...have].some((h) => h.toLowerCase() === x.toLowerCase()));
  try { const lib = await F.fontFiles(used); const { fontFileName } = await import('../player/fontFileName'); for (const [fam, b] of Object.entries(lib)) { made.push(await io.tempBytes(`${fontFileName(fam)}.ttf`, b, sub)); have.add(fam); } } catch { /* none */ }
  // (Every line whose font is not here — Latin too — in the default font; the shell's rule too, burnplan.rs.)
  const miss = F.fontsUsed(ass).filter((x) => ![...have].some((h) => h.toLowerCase() === x.toLowerCase())); const lined = arF && otF ? SB.lineFaces(ass, miss, (a) => (a ? arF : otF).family) : ass;
  for (const f of [arF, otF]) if (f) have.add(f.family); const fixed = assDefaultFont(lined, have, fb?.family).ass; const assPath = await io.temp(`cap-${id}.ass`, fixed); made.push(assPath);
  return { assPath, fontsDir: dir };
}
export async function extractSub(io: CaptureIO, src: string, out: string, id: string): Promise<string | null> {
  const host = ((window.kurokawaTools as unknown as Partial<FfRun> | undefined)?.ffmpeg ? window.kurokawaTools : (await import('../native')).ktPlugin()) as unknown as Partial<FfRun> | null;
  if (!host?.ffmpeg) return null; const r = await host.ffmpeg({ id: `${id}-sub`, args: ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', src, '-map', '0:s:0', '-c:s', 'ass', '-f', 'ass', out] }).catch(() => null);
  if (!r || r.code !== 0) return null; const b = await io.read(out); return b ? new TextDecoder().decode(b) : null;
}

/** One still made again (the section's swap, nudge, a pick added by hand): the frame at `t` written to `out` as the
 *  recipe asks — its width, format, quality, the subtitles drawn in —, nothing temporary left behind. The web build
 *  gives its bytes back instead. `tile`: also a small JPEG of that width. */
export async function renderStill(s: CaptureSource, r: Recipe, t: number, out: string, id: string, o: { tile?: number } = {}, io: CaptureIO = captureIO()): Promise<{ bytes?: Uint8Array; tile?: Uint8Array }> {
  const made: string[] = []; const web = io.kind === 'web';
  try {
    const probe = await io.probe(s.src);
    if (web) (await import('./webSubs')).setWebCues(r.subs === 'drawn' ? sourceCues(s) : []);
    const plan = r.subs === 'drawn' && !web ? await subPlan(io, s, r, probe, id, made).catch(() => null) : null;
    return await io.frame(s.src, t, { width: r.width, format: r.format, quality: r.quality, subs: plan, out: web ? undefined : out, tile: o.tile || undefined }, `${id}-f`);
  } finally { for (const p of made) await io.remove(p).catch(() => undefined); }
}

/** One GIF made again («Pick again», Tools 0.24.4): the moment `g` written to `out` as the recipe asks (its width,
 *  rate and look, the subtitles drawn in on a computer), with the same encoder a run uses. */
export async function renderGif(s: CaptureSource, r: Recipe, g: { start: number; end: number }, out: string, id: string, io: CaptureIO = captureIO()): Promise<void> {
  const made: string[] = [];
  try {
    const probe = await io.probe(s.src); const plan = r.subs === 'drawn' && io.kind === 'pc' ? await subPlan(io, s, r, probe, id, made).catch(() => null) : null;
    await gifEncoder.encode({ src: s.src, start: g.start, end: g.end, out, ...(r.gif.look ? lookAsk(r.gif.look) : {}), width: r.gif.width, fps: r.gif.fps, subs: plan, id: `${id}-gif`, index: 0 }, io, made);
  } finally { for (const p of made) await io.remove(p).catch(() => undefined); }
}
/** A batch's grid drawn again from its stills' moments (after «Pick again»): the first sheet's bytes (a grid of more
 *  sheets than one keeps only its first in the batch's place). */
export async function renderGrid(s: CaptureSource, r: Recipe, times: number[], scan: ScanResult | null, id: string, io: CaptureIO = captureIO()): Promise<Uint8Array | null> {
  const made: string[] = [];
  try {
    const probe = await io.probe(s.src); const plan = r.subs === 'drawn' && io.kind !== 'web' ? await subPlan(io, s, r, probe, id, made).catch(() => null) : null;
    const tileW = Math.max(160, Math.min(960, Math.ceil(r.grid_.width / Math.max(1, r.grid_.cols)))); const items: { image: Uint8Array; label: string; color?: [number, number, number] }[] = [];
    const ask: FrameAsk = { width: r.width, format: 'jpg', quality: 80, subs: plan, tile: tileW }; const got: (Uint8Array | undefined)[] = times.map(() => undefined);
    // (Many to each run; a run that cannot be made: one by one, a moment that fails left out, as before.)
    try { await takeStills(io, s.src, times, () => ask, `${id}-f`, null, (i, f) => { got[i] = f.tile; }); }
    catch { for (let i = 0; i < times.length; i++) got[i] = (await io.frame(s.src, times[i], ask, `${id}-f`).catch(() => null))?.tile; }
    times.forEach((t, i) => { const tile = got[i]; if (tile) items.push({ image: tile, label: timeLabel(t), color: scan ? scan.samples[nearest(scan, t)]?.color : undefined }); });
    if (!items.length) return null; const { drawGrid } = await import('./gridDraw'); const ep = { ...parseEpisode(s.name), ...(s.meta ?? {}) } as { show: string; ep: string };
    const aspect = probe.width && probe.height ? probe.width / probe.height : 16 / 9;
    const sheets = await drawGrid(items, aspect, r.grid_, headerLine({ show: ep.show, ep: ep.ep, width: probe.width, height: probe.height, duration: scan?.duration ?? probe.duration, file: s.name }));
    return sheets[0]?.bytes ?? null;
  } finally { for (const p of made) await io.remove(p).catch(() => undefined); }
}

/** Exact frames at `ts`, each asked as `ask(i)` gives; `each` told of every one as it comes (in no set order). Where
 *  the platform takes several in one ffmpeg run, a few to each run — two runs at once on a computer —, else one by
 *  one; paused or cancelled between runs. */
export async function takeStills(io: CaptureIO, src: string, ts: number[], ask: (i: number) => FrameAsk, id: string, c: { isCancelled(): boolean; waitIfPaused(): Promise<void> } | null, each: (i: number, f: { tile?: Uint8Array; bytes?: Uint8Array }) => void): Promise<void> {
  const stop = () => !!c?.isCancelled();
  if (!io.frames || ts.length < 2) {
    for (let i = 0; i < ts.length; i++) { if (stop()) throw new Error('cancelled'); await c?.waitIfPaused(); each(i, await io.frame(src, ts[i], ask(i), id)); }
    return;
  }
  const size = io.kind === 'pc' ? 8 : 4, lanes = io.kind === 'pc' ? 2 : 1; const batches: number[][] = [];
  for (let i = 0; i < ts.length; i += size) batches.push(Array.from({ length: Math.min(size, ts.length - i) }, (_, k) => i + k));
  let next = 0; let failed: unknown = null;
  const lane = async (lid: string) => {
    while (next < batches.length && !failed) {
      if (stop()) throw new Error('cancelled'); await c?.waitIfPaused(); if (failed) return;
      const b = batches[next++]; const r = await io.frames!(src, b.map((i) => ({ t: ts[i], o: ask(i) })), lid, stop);
      b.forEach((i, k) => each(i, r[k] ?? {}));
    }
  };
  const runs = await Promise.allSettled(Array.from({ length: Math.min(lanes, batches.length) }, (_, k) => lane(k ? `${id}${k + 1}` : id).catch((e) => { failed ??= e; throw e; })));
  void runs; if (failed) throw failed;
}

/* ---------- All frames ---------- */
export interface AllEstimate { count: number; bytes: number; a: number; b: number; spans: { a: number; b: number }[]; confirm: boolean; phoneOk: boolean }
/** The stretches to take: the segment (or the whole episode) less the marked ranges when they are skipped. */
function allSpans(a: number, b: number, skip: { start: number; end: number }[]): { a: number; b: number }[] {
  let out = [{ a, b }]; for (const r of skip) out = out.flatMap((x) => (r.end <= x.a || r.start >= x.b ? [x] : [{ a: x.a, b: Math.max(x.a, r.start) }, { a: Math.min(x.b, r.end), b: x.b }]).filter((y) => y.b - y.a > 0.05));
  return out;
}
/** Before an «All frames» run: how many pictures, roughly how big (a few short stretches decimated to measure). */
export async function estimateAll(s: CaptureSource, r: Recipe, io: CaptureIO = captureIO()): Promise<AllEstimate> {
  const A = await import('./allframes'); const probe = await io.probe(s.src);
  const a = r.range?.a ?? 0, b = Math.min(r.range?.b ?? probe.duration, probe.duration || Infinity);
  let skip: { start: number; end: number }[] = [];
  if (r.skipRanges && !r.range) { const prep = await prepare(s, { ...r, stills: false, grid: false, gifs: false }, 1, { id: `capest${Date.now().toString(36)}` }, io).catch(() => null); skip = prep ? prep.scan.ranges.map((x) => (x.source === 'detected' ? { start: x.start - 6, end: x.end + 6 } : x)) : []; }
  const spans = allSpans(a, b, skip); const total = spans.reduce((t, x) => t + x.b - x.a, 0);
  const samples: { kept: number; total: number }[] = [];
  if (r.allDistinct) for (const sp of A.sampleSpans(spans[0]?.a ?? a, spans[spans.length - 1]?.b ?? b)) { const res = await io.ff(A.sampleArgs(s.src, sp, true), `capest-${Date.now().toString(36)}`).catch(() => null); if (res) samples.push({ kept: A.parseShowinfo(res.log).length, total: Math.round((sp.b - sp.a) * (probe.fps || 24)) }); }
  const count = A.estimateCount(0, total, probe.fps || 24, r.allDistinct, samples);
  const w = r.width > 0 && r.width < probe.width ? r.width : probe.width; const h = probe.width ? Math.round((probe.height * w) / probe.width) : probe.height;
  const bytes = A.estimateBytes(count, w, h, r.format);
  return { count, bytes, a, b, spans, confirm: A.needsConfirm(count, bytes), phoneOk: A.phoneAllowed(r.allDistinct, a, r.range ? b : Infinity) };
}
async function runAll(job: CaptureJob, c: Ctl, io: CaptureIO, written: string[]): Promise<JobResult> {
  const made: string[] = []; try { return await runAllIn(job, c, io, written, made); } finally { for (const p of made) await io.remove(p).catch(() => undefined); }
}
async function runAllIn(job: CaptureJob, c: Ctl, io: CaptureIO, written: string[], made: string[]): Promise<JobResult> {
  const A = await import('./allframes'); const r = job.recipe; const s = job.source;
  if (io.kind === 'web') throw new Error('web');
  const probe = await io.probe(s.src); const est = job.estimate ?? await estimateAll(s, r, io);
  const dir = r.dest || await io.defaultDir(); const batch = folderName(r.folder.mode, s.name, r.folder.custom, await io.names(dir));
  const staging = io.join(dir, `.${batch}.kt-part`); notePartDir(dir); await io.mkdir(staging); written.push(staging);
  const chunks = est.spans.flatMap((sp) => A.chunkPlan(sp.a, sp.b, probe.fps || 24)); chunks.forEach((x, i) => { x.folder = String(i + 1).padStart(Math.max(3, String(chunks.length).length), '0'); });
  const ext = r.format; let n = 0; const total = Math.max(est.count, 1);
  for (let i = 0; i < chunks.length; i++) {
    if (c.isCancelled()) throw new Error('cancelled'); await c.waitIfPaused();
    const ch = chunks[i]; const sub = io.join(staging, ch.folder); await io.mkdir(sub);
    const tf = await io.temp(`cap-${job.id}-${ch.folder}.times`, ''); made.push(tf);
    const res = await io.ff(A.allFramesArgs(s.src, ch, { distinct: r.allDistinct, format: r.format, quality: r.quality, width: r.width, srcWidth: probe.width }, io.join(sub, `f%05d.${ext}`), tf), `${job.id}-f`);
    if (res.code !== 0) { if (c.isCancelled()) throw new Error('cancelled'); throw new Error((res.log || 'ffmpeg').split('\n').slice(-2).join(' ').slice(0, 300)); }
    const tb = await io.read(tf); const times = A.parseTimes(tb ? new TextDecoder().decode(tb) : '');
    for (let k = 0; k < times.length; k++) { if (c.isCancelled()) throw new Error('cancelled'); n++; await io.rename(io.join(sub, `f${String(k + 1).padStart(5, '0')}.${ext}`), A.allFrameName(s.name, n, total, times[k], ext)).catch(() => undefined); }
    c.progress('stills', (i + 1) / chunks.length);
  }
  c.progress('finish', 0); const placed = await io.rename(staging, batch); written.length = 0; c.progress('finish', 1);
  return { dir: placed, files: [placed], count: n };
}

/* ---------- GIFs: one small interface, so another encoder can take the place of ffmpeg's ---------- */
export interface GifAsk { src: string; start: number; end: number; out: string; width: number; fps: number; /** Subtitles to draw in (a computer only), or null. */ subs: SubPlan | null; id: string; index: number;
  /** The editor's shape (cut out of the picture) and the source's size; none: the whole picture. */ shape?: import('./clipPlan').ClipShape; cropPos?: number; srcW?: number; srcH?: number;
  /** The app's own encoder's settings (ffmpeg's path takes none of them): quality (colours, dithering), motion quality
   *  and lossy LZW 0–100 (the quality's own when not given), «fast», loop (0 for ever, -1 once, n more times). */
  quality?: 'small' | 'balanced' | 'best'; motion?: number; lossy?: number; fast?: boolean; loop?: number }
export interface GifEncoder { encode(o: GifAsk, io: CaptureIO, made: string[]): Promise<void>; /** The size in bytes, measured on a sample (when the encoder can). */ estimate?(o: GifAsk, io: CaptureIO): Promise<number | null> }
type FfRun = { ffmpeg(o: { id: string; args: string[] }): Promise<{ code: number; log: string }> };
/** The player's own GIF cut (clipArgs: a palette made for the clip), with the subtitles drawn in first when asked. */
export const ffmpegGif: GifEncoder = {
  async encode(o, io, made) {
    // (The editor's planner — the same lists as the computer's shell — with the subtitles drawn at the file's own
    // times, so no shifted copy of them is needed; the shape cut out first when one is asked.)
    void made; const { clipArgsFor } = await import('./clipPlan');
    const args = clipArgsFor({ input: o.src, out: o.out, a: o.start, b: o.end, output: 'gif', shape: o.shape ?? 'original', cropPos: o.cropPos ?? 0.5, srcW: o.srcW ?? 0, srcH: o.srcH ?? 0, res: 'keep', quality: 'balanced', mute: true, subs: o.subs ? 'burn' : 'none', ass: o.subs?.assPath, fontsDir: o.subs?.fontsDir, copy: false, gifFps: o.fps, gifWidth: o.width }, '');
    const lp = args.indexOf('-loop'); if (lp >= 0) args[lp + 1] = String(o.loop ?? 0);
    const host = (io.kind === 'pc' ? window.kurokawaTools : (await import('../native')).ktPlugin()) as unknown as FfRun;
    const res = await host.ffmpeg({ id: o.id, args }); if (res.code !== 0) throw new Error((res.log || 'gif').split('\n').slice(-2).join(' ').slice(0, 300));
  },
};
/** The default, by the setting «GIF engine» (gifAddon.ts): the High-quality GIF add-on when it is chosen or —
 *  Automatic — installed (a computer's shell, a phone's plugin); else, on a computer whose shell has the app's own
 *  encoder (vtgif.rs), or on a phone whose build has the Rust core (gifPhone.ts), that one (loaded when first used);
 *  elsewhere — the web build, an older shell, a build without the core — ffmpeg's palette path above. «Add-on» chosen but not installed: the add-on is offered (its download card) first. */
export const autoGif: GifEncoder = {
  async encode(o, io, made) {
    if (io.kind !== 'web') {
      const A = await import('./gifAddon'); const eng = A.gifEngine();
      if (eng === 'addon' && !(await A.addonInstalled())) { const P = await import('../packs'); const { t } = await import('../i18n'); if (P.packNames().includes('gif')) await P.ensurePacks(['gif'], t('gifAddonWhy')); }
      if (eng !== 'builtin' && (await A.addonInstalled())) { try { return await A.addonGif.encode(o, io, made); } catch (e) { if ((e as Error).message !== 'unavailable') throw e; } }
    }
    if (io.kind === 'android') { const F = await import('./gifPhone'); try { return await F.phoneGif.encode(o, io, made); } catch (e) { if ((e as Error).message === 'unavailable') return ffmpegGif.encode(o, io, made); throw e; } }
    const S = io.kind === 'pc' ? await import('./gifShell') : null; if (!S?.shellGifAvailable()) return ffmpegGif.encode(o, io, made);
    try { await S.shellGif.encode(o, io, made); } catch (e) { if ((e as Error).message === 'unavailable') return ffmpegGif.encode(o, io, made); throw e; }
  },
  async estimate(o, io) {
    if (io.kind === 'android') { const A = await import('./gifAddon'); return (await A.engineNow()) === 'builtin' ? (await import('./gifPhone')).phoneGif.estimate!(o, io) : null; }
    if (io.kind === 'pc') { const A = await import('./gifAddon'); if ((await A.engineNow()) === 'addon' && A.addonGif.estimate) { const b = await A.addonGif.estimate(o, io); if (b !== null) return b; } }
    const S = io.kind === 'pc' ? await import('./gifShell') : null; return S?.shellGifAvailable() && S.shellGif.estimate ? S.shellGif.estimate(o, io) : null;
  },
};
let gifEncoder: GifEncoder = autoGif;
/** Another GIF encoder put in. */
export function setGifEncoder(e: GifEncoder): void { gifEncoder = e; }
export const currentGifEncoder = (): GifEncoder => gifEncoder;

/* ---------- leftovers ---------- */
const PART_DIRS = 'kt.capture.partDirs';
/** A folder a run stages in («.<batch>.kt-part», «name.kt-part.ext»), recorded for the sweep below (the last 20). */
export function notePartDir(dir: string): void {
  try { const xs = (JSON.parse(localStorage.getItem(PART_DIRS) ?? '[]') as string[]).filter((x) => x !== dir); xs.push(dir); localStorage.setItem(PART_DIRS, JSON.stringify(xs.slice(-20))); } catch { /* no storage: no sweep */ }
}
// («name.kt-part.0.mp4»: a join's segments.)
const isPart = (name: string): boolean => /^\..+\.kt-part$/.test(name) || /\.kt-part(\.\d+)?\.[a-z0-9]+$/i.test(name);
/** What a run the app did not see end (killed, crashed) left behind — its staging folder or «.kt-part» files —
 *  removed from the folders runs recorded, never while a run is under way; nothing else is touched. The count. */
export async function sweepParts(io: CaptureIO = captureIO()): Promise<number> {
  if (io.kind === 'web') return 0; let dirs: string[] = [];
  try { dirs = JSON.parse(localStorage.getItem(PART_DIRS) ?? '[]') as string[]; } catch { return 0; }
  const busy = () => jobs.some((j) => ['waiting', 'queued', 'running', 'paused'].includes(j.state)); let n = 0;
  for (const d of dirs) {
    if (busy()) return n;
    for (const name of (await io.names(d)).filter(isPart)) { if (busy()) return n; await io.remove(io.join(d, name)).then(() => { n++; }, () => undefined); }
  }
  return n;
}

/* ---------- the queue ---------- */
const jobs: CaptureJob[] = []; const watchers = new Set<(all: CaptureJob[]) => void>(); let running: CaptureJob | null = null;
export const captureJobs = (): CaptureJob[] => jobs.slice();
export function onCaptureJobs(fn: (all: CaptureJob[]) => void): () => void { watchers.add(fn); return () => watchers.delete(fn); }
const tell = () => { for (const w of watchers) w(jobs.slice()); keepAlive(); };
/* A phone: a foreground service while the queue has work (KtService.Capture), so a run goes on with the screen off or
   in another app; its notification brought up to date once a second at most, gone with the last run. */
let kaOn = false, kaAt = 0, kaTimer: ReturnType<typeof setTimeout> | null = null, kaChain: Promise<void> = Promise.resolve();
type KeepAlive = { captureKeepAlive?(o: { on: boolean; title: string; text: string; pct: number; channel: string }): Promise<void> };
function keepAlive(): void {
  const busy = jobs.filter((j) => ['waiting', 'queued', 'running', 'paused'].includes(j.state)); const on = busy.length > 0;
  if (!on && !kaOn) return;
  if (on && kaOn && Date.now() - kaAt < 1000) { kaTimer ??= setTimeout(() => { kaTimer = null; keepAlive(); }, 1000); return; }
  if (!on && kaTimer) { clearTimeout(kaTimer); kaTimer = null; }
  kaAt = Date.now(); kaOn = on; const cur = busy.find((j) => j.state === 'running') ?? busy[0];
  const text = cur ? cur.source.name + (busy.length > 1 ? ` (+${busy.length - 1})` : '') : ''; const pct = cur ? Math.round((cur.overall ?? 0) * 100) : 0;
  kaChain = kaChain.then(async () => {
    if (captureIO().kind !== 'android') return;
    const pl = (await import('../native')).ktPlugin() as unknown as KeepAlive | null; if (!pl?.captureKeepAlive) return;
    const { t } = await import('../i18n'); await pl.captureKeepAlive({ on, title: t('capKeepAlive'), text, pct, channel: t('capSection') });
  }).catch(() => undefined);
}
let seq = 0;
/** A run queued. `picks`/`gifs`: the ones chosen in the preview (else picked anew from the scan). */
export type JobTask = (job: CaptureJob, c: Ctl) => Promise<JobResult>;
export function enqueue(source: CaptureSource, recipe: Recipe, o: { picks?: Pick[]; gifs?: GifMoment[]; seed?: number; estimate?: AllEstimate; skip?: CaptureJob['skip']; work?: boolean; onWaitEnd?(): void; /** Another run in the same queue (the editor's clips), with its own cancel. */ task?: JobTask; onCancel?(): void } = {}): CaptureJob {
  const subs = new Set<(j: CaptureJob) => void>(); let cancelled = false, paused = false; let wake: (() => void) | null = null; let unhook: (() => void) | null = null;
  const job: CaptureJob = {
    id: `cap${Date.now().toString(36)}${(seq++).toString(36)}`, source, recipe, state: 'queued', phase: o.task ? 'clip' : 'scan', progress: 0, picks: o.picks, gifs: o.gifs, estimate: o.estimate, skip: o.skip, work: o.work && !o.task ? true : undefined, kind: o.task ? 'clip' : 'capture',
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    cancel() { cancelled = true; unhook?.(); if (job.state === 'waiting' || job.state === 'queued') set('cancelled'); else { o.onCancel?.(); void captureIO().cancel(`${job.id}-scan`); void captureIO().cancel(`${job.id}-scan2`); void captureIO().cancel(`${job.id}-f`); void captureIO().cancel(`${job.id}-f2`); void captureIO().cancel(`${job.id}-gif`); } wake?.(); },
    pause() { if (job.state === 'running') { paused = true; set('paused'); } },
    resume() { if (paused) { paused = false; set('running'); wake?.(); } },
  };
  const set = (st: JobState) => { job.state = st; if (st === 'done') { job.overall = 1; job.progress = 1; } for (const f of subs) f(job); tell(); if (st === 'done' || st === 'failed' || st === 'cancelled') { if (running === job) running = null; queueMicrotask(next); } };
  const ctl = { isCancelled: () => cancelled, waitIfPaused: () => (paused && !cancelled ? new Promise<void>((res) => { wake = () => { wake = null; res(); }; }) : Promise.resolve()), progress: (ph: Phase, p: number) => {
    // (A phase's news after the run ended is not told: an end is final.)
    if (job.state === 'done' || job.state === 'failed' || job.state === 'cancelled') return;
    job.phase = ph; job.progress = Math.max(0, Math.min(1, p)); job.overall = Math.max(job.overall ?? 0, overallOf(recipe, ph, job.progress, o.task ? 'clip' : 'capture')); for (const f of subs) f(job); tell(); } };
  (job as CaptureJob & { _run?: () => Promise<void> })._run = async () => {
    set('running');
    try { job.result = o.task ? await o.task(job, ctl) : await runJob(job, ctl, o.seed ?? nextSeed()); set(cancelled ? 'cancelled' : 'done'); }
    catch (e) { if (cancelled || /cancel/i.test(String((e as Error)?.message))) set('cancelled'); else { job.error = String((e as Error)?.message ?? e); set('failed'); } }
  };
  jobs.push(job); while (jobs.length > 30) { const k = jobs.findIndex((j) => ['done', 'failed', 'cancelled'].includes(j.state)); if (k < 0) break; jobs.splice(k, 1); }
  if (source.stream && !source.stream.complete()) { job.state = 'waiting'; unhook = source.stream.onComplete(() => { unhook?.(); unhook = null; if (cancelled) return; o.onWaitEnd?.(); job.state = 'queued'; tell(); for (const f of subs) f(job); next(); }); }
  tell(); queueMicrotask(next); return job;
}
function next(): void {
  if (running) return; const j = jobs.find((x) => x.state === 'queued'); if (!j) return; running = j;
  void (j as CaptureJob & { _run?: () => Promise<void> })._run?.();
}

export type Ctl = { isCancelled(): boolean; waitIfPaused(): Promise<void>; progress(ph: Phase, p: number): void };
async function runJob(job: CaptureJob, c: Ctl, seed: number): Promise<JobResult> {
  const io = captureIO(); const r = job.recipe; const s = job.source; const made: string[] = []; const written: string[] = [];
  const ok = await io.ready(); if (!ok.ok) throw new Error(ok.why ?? 'unavailable');
  if (r.mode === 'all') { const w: string[] = []; try { return await runAll(job, c, io, w); } catch (e) { for (const p of w) await io.remove(p).catch(() => undefined); throw e; } }
  let staging = ''; let finalDir = ''; let stagingIsFolder = false;
  const cleanup = async () => { for (const p of written) await io.remove(p).catch(() => undefined); if (stagingIsFolder && staging) await io.remove(staging).catch(() => undefined); };
  try {
    const prep = await prepare(s, r, seed, { id: job.id, onProgress: (p) => c.progress('scan', p), isCancelled: c.isCancelled, waitIfPaused: c.waitIfPaused }, io);
    c.progress('pick', 1);
    // (A run again: the picks on a moment the episode has had are put in fresh places first (Tools 0.24.4); a slot with
    // nothing fresh left is dropped — never «the best again», which may stand a second from a saved one —, then
    // whatever still falls on a saved moment is left out as before.)
    let first = prep.picks, firstG = prep.gifs;
    if (job.skip && !job.picks && first.length) { const redo = seenSlots(prep.scan, first, job.skip.stills); if (redo.length) { const f = freshStills(prep.scan, first, redo, pickOptions(r, seed), job.skip.stills, seed); first = f.picks.filter((_, i) => !f.stale.includes(i)).sort((a, b) => a.t - b.t); } }
    if (job.skip && !job.gifs && firstG.length) { const redo = seenGifSlots(prep.scan, firstG, job.skip.gifs); if (redo.length) { const f = freshGifs(prep.scan, firstG, redo, gifOptions(r, seed, prep.cues), job.skip.gifs, seed); firstG = f.gifs.filter((_, i) => !f.stale.includes(i)).sort((a, b) => a.start - b.start); } }
    const fresh = skipSaved(job.picks ? [] : first, job.gifs ? [] : firstG, job.skip, prep.probe.fps);
    const picks = (job.picks ?? fresh.picks).filter((p) => !p.off); const gifs = r.gifs && io.kind !== 'web' ? (job.gifs ?? fresh.gifs) : [];
    job.picks = picks; job.gifs = gifs;
    const ep = { ...parseEpisode(s.name), ...(s.meta ?? {}) } as { show: string; ep: string };
    const ctx = { name: s.name, custom: r.naming.custom, show: ep.show, ep: ep.ep, date: new Date().toISOString().slice(0, 10) };
    const web = io.kind === 'web'; const zipFiles: { name: string; bytes: Uint8Array }[] = [];
    // Where: the chosen folder (or the default), a new folder for this batch in it when asked.
    // (Tools 0.25.1: auto-save off — the app's working storage, a folder per run; the user saves what he wants later.)
    const work = !!job.work && !web; let dir = web ? '' : work ? await workDir() : (r.dest || await io.defaultDir()); if (work) await io.mkdir(dir).catch(() => undefined);
    let existing: string[] = web ? [] : await io.names(dir);
    let batchFolder = '';
    if (!web && (r.folder.make || work)) {
      batchFolder = folderName(r.folder.mode, s.name, r.folder.custom, existing); finalDir = io.join(dir, batchFolder);
      staging = io.join(dir, `.${batchFolder}.kt-part`); await io.mkdir(staging); stagingIsFolder = true; existing = [];
    } else finalDir = dir;
    if (!web) notePartDir(dir);
    if (web && r.folder.make) batchFolder = folderName(r.folder.mode, s.name, r.folder.custom);
    const ext = r.format; const names = batchNames(r.naming, picks.map((p) => p.t), ext, ctx, existing);
    const taken = new Set<string>([...existing, ...names].map((x) => x.toLowerCase()));
    const plan = r.subs === 'drawn' && !web ? await subPlan(io, s, r, prep.probe, job.id, made).catch(() => null) : null;
    if (web && r.subs === 'drawn') { const W = await import('./webSubs'); W.setWebCues(sourceCues(s)); } else if (web) (await import('./webSubs')).setWebCues([]);
    const at = (name: string) => (stagingIsFolder ? io.join(staging, name) : io.join(finalDir, name.replace(/(\.[^.]+)$/, '.kt-part$1')));
    // The stills (and the grid's tiles from the same decode).
    const tileW = r.grid ? Math.max(160, Math.min(960, Math.ceil(r.grid_.width / Math.max(1, r.grid_.cols)))) : 0;
    const tiles: (Uint8Array | null)[] = picks.map(() => null); const outputs: { staged: string; name: string }[] = [];
    const outOf = (i: number) => (r.stills && !web ? at(names[i]) : undefined); let got = 0;
    // (Each still's place counted as written before its run: a run stopped half-way leaves none of its batch behind.)
    for (let i = 0; i < picks.length; i++) { const out = outOf(i); if (out) written.push(out); }
    await takeStills(io, s.src, picks.map((p) => p.t), (i) => ({ width: r.width, format: r.format, quality: r.quality, subs: plan, tile: tileW || undefined, out: outOf(i) }), `${job.id}-f`, c, (i, f) => {
      if (web && r.stills && f.bytes) zipFiles.push({ name: names[i], bytes: f.bytes });
      tiles[i] = f.tile ?? null; c.progress('stills', ++got / picks.length);
    });
    for (let i = 0; i < picks.length; i++) { const out = outOf(i); if (out) outputs.push({ staged: out, name: names[i] }); }
    // The grid.
    if (r.grid && tiles.some(Boolean)) {
      c.progress('grid', 0); const { drawGrid } = await import('./gridDraw');
      const items = picks.map((p, i) => ({ image: tiles[i] ?? new Uint8Array(0), label: timeLabel(p.t), color: prep.scan.samples[nearest(prep.scan, p.t)]?.color })).filter((x) => x.image.length);
      const aspect = prep.probe.width && prep.probe.height ? prep.probe.width / prep.probe.height : 16 / 9;
      const sheets = await drawGrid(items, aspect, r.grid_, headerLine({ show: ep.show, ep: ep.ep, width: prep.probe.width, height: prep.probe.height, duration: prep.scan.duration, file: s.name }));
      const gstem = safePart(`${s.name.replace(/\.[^.]+$/, '')} grid`) || 'grid';
      for (let k = 0; k < sheets.length; k++) {
        const name = unique(sheets.length > 1 ? `${gstem} ${k + 1}` : gstem, r.grid_.format, taken);
        if (web) zipFiles.push({ name, bytes: sheets[k].bytes }); else { const p = at(name); await io.write(p, sheets[k].bytes); written.push(p); outputs.push({ staged: p, name }); }
        c.progress('grid', (k + 1) / sheets.length);
      }
    }
    // GIF moments: the player's own GIF cut (clipArgs), the subtitles drawn in on a computer only.
    if (gifs.length && !web) {
      const gnames = batchNames({ ...r.naming }, gifs.map((g) => g.start), 'gif', ctx, [...taken]);
      for (let i = 0; i < gifs.length; i++) {
        if (c.isCancelled()) throw new Error('cancelled'); await c.waitIfPaused(); const g = gifs[i]; const p = at(gnames[i]); taken.add(gnames[i].toLowerCase());
        await gifEncoder.encode({ src: s.src, start: g.start, end: g.end, out: p, ...(r.gif.look ? lookAsk(r.gif.look) : {}), width: r.gif.width, fps: r.gif.fps, subs: io.kind === 'pc' ? plan : null, id: `${job.id}-gif`, index: i }, io, made);
        written.push(p); outputs.push({ staged: p, name: gnames[i] }); c.progress('gifs', (i + 1) / gifs.length);
      }
    }
    if (c.isCancelled()) throw new Error('cancelled');
    // Into place.
    c.progress('finish', 0);
    if (web) {
      const { zipStore } = await import('./zip'); const prefix = batchFolder ? `${batchFolder}/` : '';
      const zip = new Blob([zipStore(zipFiles.map((f) => ({ name: prefix + f.name, bytes: f.bytes }))) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
      return { dir: '', files: zipFiles.map((f) => prefix + f.name), count: zipFiles.length, zip };
    }
    const files: string[] = [];
    if (stagingIsFolder) { const placed = await io.rename(staging, batchFolder); stagingIsFolder = false; written.length = 0; for (const o of outputs) files.push(io.join(placed, o.name)); finalDir = placed; }
    else { for (const o of outputs) { files.push(await io.rename(o.staged, o.name)); written.splice(written.indexOf(o.staged), 1); } }
    c.progress('finish', 1); if (!work) void scanMedia(files);
    return { dir: finalDir, files, count: files.length };
  } catch (e) { await cleanup(); throw e; }
  finally { for (const p of made) await io.remove(p).catch(() => undefined); }
}
/** A short label for a time (the grid's tiles, the preview): «12:34», «1:02:34». */
export const timeLabel = (t: number): string => { const x = Math.max(0, Math.floor(t)); const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = x % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

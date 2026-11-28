// Capture — a clip's export plan (the editor's MP4 / MKV / GIF): pure, no page, no ffmpeg. This is the page-side
// twin of the PC shell's Rust planner (desktop-tauri/src-tauri/src/burnplan.rs): for the same request both give the
// same ffmpeg argument lists, checked against one shared table of cases (tests/data/burnplan-cases.txt) by
// tests/cliplogic.cjs here and by `rustc --test burnplan.rs` there. The phone runs these lists itself (its ffmpeg pack,
// software encoders, never burned-in subtitles); the computer's shell plans and runs its own.
//
// The order of the picture's filters: the subtitles drawn on the whole frame at the file's own times (so a line shows
// where and when it did in the episode), then the shape cut out of it, then the size brought down (never up).

export type ClipOutput = 'mp4' | 'mkv' | 'gif';
export type ClipShape = 'original' | '16:9' | '9:16' | '1:1' | '4:5';
export type ClipRes = 'keep' | '1080' | '720' | '480';
export type ClipQuality = 'small' | 'balanced' | 'best';
export type ClipSubsMode = 'none' | 'soft' | 'burn';

export interface ClipRequest {
  input: string; out: string;
  /** The segment, in seconds of the file. With `copy`, `a` is the keyframe the copy begins on. */
  a: number; b: number;
  output: ClipOutput;
  shape: ClipShape;
  /** Where the shape is cut from: 0 = left/top, 0.5 = middle, 1 = right/bottom. */
  cropPos: number;
  /** The source picture's size (from the probe). */
  srcW: number; srcH: number;
  res: ClipRes; quality: ClipQuality;
  mute: boolean;
  subs: ClipSubsMode;
  /** burn: the ASS file and its fonts folder (the computer only). */
  ass?: string; fontsDir?: string;
  /** soft: the file's own subtitle track (its number among the subtitle streams) and whether it is text. */
  softTrack?: number; softText?: boolean;
  /** Stream copy (nothing re-encoded). Only when nothing about the picture changes — see `canCopy`. */
  copy: boolean;
  gifFps: number; gifWidth: number;
}

const r3 = (x: number): string => (Math.round(Math.max(0, x) * 1000) / 1000).toFixed(3);
const even = (x: number): number => Math.max(2, Math.round(x / 2) * 2);
/** A path as a filter graph's option wants it (libass's `ass=` filter). */
export const filterPath = (p: string): string => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/,/g, '\\,').replace(/;/g, '\\;');

const RATIO: Record<Exclude<ClipShape, 'original'>, [number, number]> = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:5': [4, 5] };
/** The shape cut out of a w×h picture: [width, height, x, y], or null when the picture already has it. */
export function cropBox(shape: ClipShape, pos: number, w: number, h: number): [number, number, number, number] | null {
  if (shape === 'original' || !(w > 0 && h > 0)) return null;
  const [rw, rh] = RATIO[shape]; const p = Math.min(1, Math.max(0, Number.isFinite(pos) ? pos : 0.5));
  if (Math.abs(w * rh - h * rw) <= Math.max(w, h) * 0.004 * rh) return null;
  if (w * rh > h * rw) { const cw = Math.min(w - (w % 2), even((h * rw) / rh)); const ch = h - (h % 2); return [cw, ch, Math.round((w - cw) * p), 0]; }
  const ch = Math.min(h - (h % 2), even((w * rh) / rw)); const cw = w - (w % 2); return [cw, ch, 0, Math.round((h - ch) * p)];
}
/** The picture's size after the shape: [w, h]. */
export function shapedSize(shape: ClipShape, pos: number, w: number, h: number): [number, number] { const c = cropBox(shape, pos, w, h); return c ? [c[0], c[1]] : [w, h]; }
/** The scale filter bringing the shorter side down to `res` (never up), or '' when it is already that small. */
export function scaleFilter(res: ClipRes, w: number, h: number): string {
  if (res === 'keep' || !(w > 0 && h > 0)) return ''; const n = Number(res); const short = Math.min(w, h);
  if (short <= n) return '';
  return w >= h ? `scale=-2:${n}:flags=lanczos` : `scale=${n}:-2:flags=lanczos`;
}
/** The size the clip comes out at. */
export function outSize(q: Pick<ClipRequest, 'shape' | 'cropPos' | 'srcW' | 'srcH' | 'res'>): [number, number] {
  const [w, h] = shapedSize(q.shape, q.cropPos, q.srcW, q.srcH); if (q.res === 'keep') return [w, h];
  const n = Number(q.res); const short = Math.min(w, h); if (!(short > n)) return [w, h];
  return w >= h ? [even((w * n) / h), n] : [n, even((h * n) / w)];
}
/** libass on the whole frame, at the file's own times: the frames (counted from 0 after the seek) moved back to
 *  where they are in the file for the subtitles, then to 0 again. Complex shaping (HarfBuzz) asked outright. */
export function burnFilters(q: Pick<ClipRequest, 'a' | 'ass' | 'fontsDir'>): string[] {
  if (!q.ass) return [];
  return [`setpts=PTS+${r3(q.a)}/TB`, `ass='${filterPath(q.ass)}'${q.fontsDir ? `:fontsdir='${filterPath(q.fontsDir)}'` : ''}:shaping=complex`, 'setpts=PTS-STARTPTS'];
}
/** The picture's filters in order (subtitles, shape, size), without the pixel format. */
export function pictureFilters(q: ClipRequest): string[] {
  const f: string[] = []; if (q.subs === 'burn') f.push(...burnFilters(q));
  const c = cropBox(q.shape, q.cropPos, q.srcW, q.srcH); if (c) f.push(`crop=${c[0]}:${c[1]}:${c[2]}:${c[3]}`);
  const [w, h] = shapedSize(q.shape, q.cropPos, q.srcW, q.srcH); const s = scaleFilter(q.res, w, h); if (s) f.push(s);
  return f;
}

/* ---------- encoders ---------- */
/** The H.264 encoders tried, best first: the computer's hardware ones, then x264, then ffmpeg's own MPEG-4 (always there). */
export const PC_ENCODERS = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_videotoolbox', 'libx264', 'mpeg4'];
/** A phone: software only (the pack's programs; its hardware encoder is not asked for here). */
export const PHONE_ENCODERS = ['libx264', 'mpeg4'];
/** The encoder names in `ffmpeg -encoders` (video ones). */
export function parseEncoders(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) { const m = /^\s*V[A-Z.]{5}\s+(\S+)/.exec(line); if (m && m[1] !== '=') out.push(m[1]); }
  return out;
}
/** The encoders to try in turn, from what the ffmpeg reports (unknown: x264 then MPEG-4). */
export function encoderOrder(available: string[] | null, phone: boolean): string[] {
  const want = phone ? PHONE_ENCODERS : PC_ENCODERS; if (!available || !available.length) return ['libx264', 'mpeg4'];
  const have = new Set(available); const xs = want.filter((e) => have.has(e)); if (!xs.includes('mpeg4')) xs.push('mpeg4');
  return xs;
}
export const isHardware = (enc: string): boolean => /_(nvenc|qsv|amf|videotoolbox|mediacodec|vaapi)$/.test(enc);
/** One encoder's quality arguments. */
export function encoderArgs(enc: string, q: ClipQuality): string[] {
  const k = q === 'small' ? 0 : q === 'balanced' ? 1 : 2;
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', enc, '-preset', 'p5', '-rc', 'vbr', '-cq', String([30, 24, 19][k]), '-b:v', '0'];
    case 'h264_qsv': return ['-c:v', enc, '-preset', 'medium', '-global_quality', String([30, 24, 19][k])];
    case 'h264_amf': return ['-c:v', enc, '-quality', 'balanced', '-rc', 'cqp', '-qp_i', String([30, 24, 19][k]), '-qp_p', String([32, 26, 21][k])];
    case 'h264_videotoolbox': return ['-c:v', enc, '-q:v', String([45, 60, 75][k])];
    case 'mpeg4': return ['-c:v', enc, '-q:v', String([8, 5, 3][k])];
    default: return ['-c:v', 'libx264', '-preset', k === 0 ? 'veryfast' : 'medium', '-crf', String([28, 23, 18][k])];
  }
}
/** The pixel format an encoder is given (hardware ones take NV12 best). */
export const pixFmt = (enc: string): string => (enc === 'h264_qsv' || enc === 'h264_videotoolbox' || enc === 'h264_amf' ? 'nv12' : 'yuv420p');

/* ---------- the argument lists ---------- */
/** How far after its keyframe a copy is asked to begin (seconds). */
export const COPY_LEAD = 0.25;
const MUXER: Record<ClipOutput, string> = { mp4: 'mp4', mkv: 'matroska', gif: 'gif' };
/** Whether a stream copy can do it: nothing about the picture changes (no shape, no smaller size, no drawn
 *  subtitles) and the output is a video file. (Whether A is on a keyframe is the caller's: it moves A to one.) */
export function canCopy(q: Pick<ClipRequest, 'output' | 'shape' | 'cropPos' | 'srcW' | 'srcH' | 'res' | 'subs' | 'softText'>): boolean {
  if (q.output === 'gif' || q.subs === 'burn') return false;
  if (cropBox(q.shape, q.cropPos, q.srcW, q.srcH)) return false;
  const [w, h] = shapedSize(q.shape, q.cropPos, q.srcW, q.srcH); if (scaleFilter(q.res, w, h)) return false;
  if (q.subs === 'soft' && q.output === 'mp4' && q.softText === false) return false;
  return true;
}
/** Why a kept subtitle cannot go in the chosen box ('' when it can): MP4 carries text only (mov_text). */
export function softProblem(output: ClipOutput, softText: boolean | undefined): '' | 'picture-mp4' | 'gif' {
  if (output === 'gif') return 'gif'; if (output === 'mp4' && softText === false) return 'picture-mp4'; return '';
}
/** The argument list of one attempt with encoder `enc` (ignored for a copy and a GIF). */
export function clipArgsFor(q: ClipRequest, enc: string): string[] {
  // (A copy begins on the keyframe `a`; asked a little after it — a container's index, with reordered frames, lands
  // on the keyframe before when asked at its very time — and its length counted from there, so it still ends at b.)
  const ss = q.copy ? q.a + COPY_LEAD : q.a; const len = Math.max(0.04, q.b - ss);
  // (A GIF: its length read as an INPUT option — palettegen gives its palette only at the end of its input, so with
  // the length on the output side ffmpeg read the whole rest of the file before writing a frame.)
  const args = q.output === 'gif' ? ['-y', '-hide_banner', '-nostdin', '-ss', r3(ss), '-t', r3(len), '-i', q.input] : ['-y', '-hide_banner', '-nostdin', '-ss', r3(ss), '-i', q.input, '-t', r3(len)];
  const soft = q.subs === 'soft' && q.softTrack !== undefined && !softProblem(q.output, q.softText);
  if (q.output === 'gif') {
    const pre = q.subs === 'burn' ? burnFilters(q) : []; const c = cropBox(q.shape, q.cropPos, q.srcW, q.srcH); if (c) pre.push(`crop=${c[0]}:${c[1]}:${c[2]}:${c[3]}`);
    const [w] = shapedSize(q.shape, q.cropPos, q.srcW, q.srcH); const gw = Math.min(q.gifWidth, w || q.gifWidth);
    pre.push(`fps=${q.gifFps}`, `scale=${even(gw)}:-2:flags=lanczos`, 'split[s0][s1]');
    args.push('-map', '0:v:0', '-an', '-sn', '-vf', `${pre.join(',')};[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0');
  } else if (q.copy) {
    args.push('-map', '0:v:0'); if (!q.mute) args.push('-map', '0:a:0?');
    if (soft) args.push('-map', `0:s:${q.softTrack}`, ...(q.output === 'mkv' ? ['-map', '0:t?'] : []));
    args.push('-c', 'copy'); if (soft && q.output === 'mp4') args.push('-c:s', 'mov_text');
    if (q.mute) args.push('-an'); if (!soft) args.push('-sn');
    args.push('-avoid_negative_ts', 'make_zero');
  } else {
    const vf = [...pictureFilters(q), `format=${pixFmt(enc)}`];
    args.push('-map', '0:v:0'); if (!q.mute) args.push('-map', '0:a:0?');
    if (soft) args.push('-map', `0:s:${q.softTrack}`, ...(q.output === 'mkv' ? ['-map', '0:t?'] : []));
    args.push('-vf', vf.join(','), ...encoderArgs(enc, q.quality));
    if (!q.mute) args.push(...(q.output === 'mkv' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k'])); else args.push('-an');
    if (soft) args.push('-c:s', q.output === 'mp4' ? 'mov_text' : 'copy', ...(q.output === 'mkv' ? ['-c:t', 'copy'] : [])); else args.push('-sn');
  }
  if (q.output === 'mp4') args.push('-movflags', '+faststart');
  args.push('-progress', 'pipe:1', '-nostats', '-f', MUXER[q.output], q.out);
  return args;
}
/** Every attempt in turn: [encoder, its arguments] (one for a copy and a GIF). */
export function clipAttempts(q: ClipRequest, available: string[] | null, phone: boolean): [string, string[]][] {
  if (q.copy || q.output === 'gif') return [[q.copy ? 'copy' : 'gif', clipArgsFor(q, '')]];
  return encoderOrder(available, phone).map((e) => [e, clipArgsFor(q, e)]);
}
/** The app's own GIF encoder (the PC shell's gifenc.rs, fed by vtgif.rs): the frames' size — the shape's width held
 *  to the GIF's width (never up), even numbers — or [0, 0] when the source's size is not known (the shell asks). */
export function gifFrameSize(q: Pick<ClipRequest, 'shape' | 'cropPos' | 'srcW' | 'srcH' | 'gifWidth'>): [number, number] {
  const [w, h] = shapedSize(q.shape, q.cropPos, q.srcW, q.srcH); if (!w || !h) return [0, 0];
  const gw = even(Math.min(q.gifWidth, w)); return [gw, even((h * gw) / w)];
}
/** …and the frames it is fed: the segment decoded with the subtitles drawn in (at the file's own times) and the shape
 *  cut out, at the GIF's rate and size, as raw RGBA written to `raw` («pipe:1»: the shell reads them as they come, so
 *  no progress lines there — the frames read are the progress). The Rust twin: burnplan::gif_frames_args. */
export function gifFramesArgs(q: ClipRequest, raw: string): string[] {
  const len = Math.max(0.04, q.b - q.a); const args = ['-y', '-hide_banner', '-nostdin', '-ss', r3(q.a), '-i', q.input, '-t', r3(len)];
  const vf = q.subs === 'burn' ? burnFilters(q) : []; const c = cropBox(q.shape, q.cropPos, q.srcW, q.srcH); if (c) vf.push(`crop=${c[0]}:${c[1]}:${c[2]}:${c[3]}`);
  const [gw, gh] = gifFrameSize(q); vf.push(`fps=${q.gifFps}`, gw ? `scale=${gw}:${gh}:flags=lanczos` : `scale=${even(q.gifWidth)}:-2:flags=lanczos`);
  args.push('-map', '0:v:0', '-an', '-sn', '-vf', vf.join(','), '-pix_fmt', 'rgba', '-nostats', '-f', 'rawvideo', raw);
  return args;
}
/** «frames → GIF» from still pictures (the shell's twin: burnplan::images_list / images_size / images_frames_args):
 *  ffmpeg's concat list — each picture 1/fps s, the last one twice —, the frames' size (the first picture's, held to
 *  `maxW`, never up) and the arguments (each fitted, letterboxed, raw RGBA on stdout). */
export function imagesList(files: string[], fps: number): string {
  const d = (1 / Math.max(1, fps)).toFixed(6); const q = (f: string) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'\n`;
  return `ffconcat version 1.0\n${files.map((f) => `${q(f)}duration ${d}\n`).join('')}${files.length ? q(files[files.length - 1]) : ''}`;
}
export function imagesSize(w: number, h: number, maxW: number): [number, number] { if (!w || !h) return [0, 0]; const gw = even(Math.min(Math.max(16, maxW), w)); return [gw, even((h * gw) / w)]; }
export function imagesFramesArgs(list: string, fps: number, w: number, h: number): string[] {
  return ['-y', '-hide_banner', '-nostdin', '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v:0', '-an', '-sn', '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${Math.max(1, fps)}`, '-pix_fmt', 'rgba', '-nostats', '-f', 'rawvideo', 'pipe:1'];
}
/** Joined segments: their parts (made alike) put one after another without re-encoding. */
export function concatArgs(list: string, out: string, output: ClipOutput): string[] {
  return ['-y', '-hide_banner', '-nostdin', '-f', 'concat', '-safe', '0', '-i', list, '-map', '0', '-c', 'copy', ...(output === 'mp4' ? ['-movflags', '+faststart'] : []), '-progress', 'pipe:1', '-nostats', '-f', MUXER[output], out];
}
/** The concat demuxer's list file. */
export const concatList = (parts: string[]): string => parts.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';

/* ---------- sizes ---------- */
const BPP: Record<ClipQuality, number> = { small: 0.045, balanced: 0.085, best: 0.16 };
/** A rough size in bytes: picture by pixels × frames × a quality's bits per pixel (a copy: the file's own rate), sound at 160 kb/s. */
export function estimateClip(q: Pick<ClipRequest, 'a' | 'b' | 'output' | 'shape' | 'cropPos' | 'srcW' | 'srcH' | 'res' | 'quality' | 'mute' | 'copy' | 'gifFps' | 'gifWidth'>, fps: number, fileRate?: number): number {
  const len = Math.max(0, q.b - q.a); if (!len) return 0;
  if (q.output === 'gif') { const [w, h] = shapedSize(q.shape, q.cropPos, q.srcW, q.srcH); const gw = Math.min(q.gifWidth, w || q.gifWidth); const gh = w ? (gw * h) / w : gw * 0.5625; return Math.round(gw * gh * q.gifFps * len * 0.11); }
  if (q.copy && fileRate) return Math.round((fileRate / 8) * len);
  const [w, h] = outSize(q); const pic = (w * h * (fps || 24) * len * BPP[q.quality]) / 8;
  return Math.round(pic + (q.mute ? 0 : (160_000 / 8) * len));
}
/** GIFs are held to this length (seconds): longer ones grow past what a GIF is for. */
export const GIF_MAX = 15;

/* ---------- the Arabic fallback in an ASS (the Rust twin's ass_arabic_fallback) ---------- */
export const FALLBACK_FAMILY = 'KFGQPC Uthman Taha Naskh';
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
/** Arabic text whose font is missing drawn in `family`, and ONLY Arabic text: a style used by Arabic lines alone has its
 *  font changed; a style shared with other lines is copied (« KT-AR» added to its name) and only the Arabic lines moved
 *  to the copy; an Arabic line's own \fn naming a missing font changed. `have`: the families present (any case). */
export function assArabicOnly(ass: string, have: Iterable<string>, family = FALLBACK_FAMILY): { ass: string; changed: string[] } {
  const hv = new Set([...have].map((x) => x.toLowerCase().trim())); hv.add(family.toLowerCase());
  const missing = (f: string) => { const x = f.trim(); return !!x && !hv.has(x.replace(/^@/, '').trim().toLowerCase()); };
  const lines = ass.split(/\r?\n/); let sFmt: string[] = []; let dFmt: string[] = [];
  const ar = new Set<string>(), other = new Set<string>();
  const textOf = (l: string) => { const p = l.slice(l.indexOf(':') + 1).split(','); const ti = dFmt.indexOf('text'); return { p, at: ti >= 0 ? ti : 9 }; };
  const plain = (s: string) => s.replace(/\{[^}]*\}/g, '');
  let inStyles = false;
  for (const l of lines) {
    if (/^\[/.test(l)) inStyles = /^\[v4\+? styles\]/i.test(l.trim());
    if (/^Format:/i.test(l)) { const f = l.slice(7).split(',').map((x) => x.trim().toLowerCase()); if (inStyles) sFmt = f; else dFmt = f; }
    else if (/^Dialogue:/i.test(l)) { const { p, at } = textOf(l); const si = dFmt.indexOf('style'); const st = (p[si >= 0 ? si : 3] ?? '').trim().toLowerCase(); (ARABIC.test(plain(p.slice(at).join(','))) ? ar : other).add(st); }
  }
  const changed = new Set<string>(); const copies = new Set<string>(); const out: string[] = [];
  for (const l of lines) {
    if (/^Style:/i.test(l)) {
      const p = l.slice(6).split(','); const name = p[0].trim().toLowerCase(); const fi = sFmt.indexOf('fontname'); const at = fi >= 0 ? fi : 1; const f = (p[at] ?? '').trim();
      if (ar.has(name) && missing(f)) {
        changed.add(f); const q = p.slice(); q[at] = (p[at].startsWith(' ') ? ' ' : '') + family;
        if (other.has(name)) { copies.add(name); out.push(l); q[0] = `${p[0]} KT-AR`; out.push('Style:' + q.join(',')); continue; }
        out.push('Style:' + q.join(',')); continue;
      }
      out.push(l); continue;
    }
    if (/^Dialogue:/i.test(l)) {
      const { p, at } = textOf(l); const text = p.slice(at).join(','); if (!ARABIC.test(plain(text))) { out.push(l); continue; }
      const si = dFmt.indexOf('style'); const sAt = si >= 0 ? si : 3; const head = p.slice(0, at);
      if (copies.has((head[sAt] ?? '').trim().toLowerCase())) head[sAt] = `${head[sAt]} KT-AR`;
      const fixed = text.replace(/\\fn([^\\}]*)/g, (m, f: string) => (missing(f) ? (changed.add(f.trim()), `\\fn${family}`) : m));
      out.push(`${l.slice(0, l.indexOf(':') + 1)}${head.join(',')},${fixed}`); continue;
    }
    out.push(l);
  }
  return { ass: out.join('\n'), changed: [...changed] };
}

/* ---------- the High-quality GIF add-on: a separate program the shell (vtgifpack.rs) or the phone (KtPacks) runs ----------
   Stage 1: ffmpeg writes the frames as numbered PNG files into a work folder of their own (packPngArgs: the built-in
   encoder's stage-1 list with its tail changed); stage 2: the add-on's program encodes them (packArgs). The Rust twin:
   burnplan.rs PACK_FLAGS / pack_args / pack_png_args / pack_disk_need / pack_progress — the same table of cases,
   tests/data/gifpack-cases.txt. */
/** The ONE flag table (our setting → the add-on's flag), checked against the program's help in pack-gif.yml. */
export const PACK_FLAGS: Readonly<Record<'fps' | 'width' | 'quality' | 'motion' | 'lossy' | 'fast' | 'loop' | 'out', string>> = { fps: '--fps', width: '--width', quality: '--quality', motion: '--motion-quality', lossy: '--lossy-quality', fast: '--fast', loop: '--repeat', out: '-o' };
/** The most frames one run hands over (one argument each: a Windows command line holds 32 767 characters). */
export const PACK_MAX_FRAMES = 1500;
export const PACK_PATTERN = 'frame%06d.png';
export const packFrameName = (n: number): string => `frame${String(n).padStart(6, '0')}.png`;
export interface PackAsk { fps: number; width: number; quality: ClipQuality; /** 0–100; none: the add-on's own. */ motion?: number; /** The lossy AMOUNT (0 lossless) — the add-on is given 100 − it. */ lossy?: number; fast: boolean; /** 0 for ever, -1 once, n more times. */ loop: number; out: string }
const clampI = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(x)));
export const packQuality = (q: string): number => (q === 'small' ? 70 : q === 'best' ? 100 : 90);
/** Stage 2's arguments: the flags in the table's order, then the frames (relative to the work folder) in order. */
export function packArgs(a: PackAsk, frames: string[]): string[] {
  const v = [`${PACK_FLAGS.fps}=${clampI(a.fps, 1, 50)}`, `${PACK_FLAGS.width}=${clampI(a.width, 16, 4096)}`, `${PACK_FLAGS.quality}=${packQuality(a.quality)}`];
  if (a.motion !== undefined && a.motion !== null) v.push(`${PACK_FLAGS.motion}=${clampI(a.motion, 1, 100)}`);
  if (a.lossy !== undefined && a.lossy !== null) v.push(`${PACK_FLAGS.lossy}=${Math.max(1, 100 - clampI(a.lossy, 0, 100))}`);
  if (a.fast) v.push(PACK_FLAGS.fast);
  v.push(`${PACK_FLAGS.loop}=${clampI(a.loop, -1, 65535)}`, PACK_FLAGS.out, a.out, ...frames);
  return v;
}
/** Stage 1 for the add-on: a built-in stage-1 list with its raw-RGBA tail changed to numbered PNGs in `dir`. */
export function packPngArgs(raw: string[], dir: string): string[] {
  const cut = raw.lastIndexOf('-pix_fmt'); const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return [...(cut < 0 ? raw : raw.slice(0, cut)), '-pix_fmt', 'rgba', '-progress', 'pipe:1', '-nostats', '-start_number', '1', '-f', 'image2', `${dir.replace(/[\\/]+$/, '')}${sep}${PACK_PATTERN}`];
}
export const packFrameCount = (len: number, fps: number): number => Math.ceil(Math.max(0, len) * Math.max(1, fps)) + 1;
/** What the work folder may take (every frame as large as raw RGBA, the GIF beside them, 16 MiB to spare). */
export const packDiskNeed = (w: number, h: number, frames: number): number => frames * (w * h * 4 + 1024) + frames * w * h + 16 * 1024 * 1024;
export const packFits = (free: number, need: number): boolean => free > 0 && free >= need;
/** The add-on's progress from a line of its output («12/40», «Frame 12 / 40», «12 of 40»), the last such pair. */
export function packProgress(line: string): [number, number] | null {
  let best: [number, number] | null = null; const re = /(?<!\d)(\d{1,9}) *(?:\/|of) *(\d{1,9})/g; let m: RegExpExecArray | null;
  while ((m = re.exec(line))) { const n = Number(m[1]), d = Number(m[2]); if (d > 0 && n <= d) best = [n, d]; re.lastIndex = m.index + m[1].length; }
  return best;
}
/** The run's work folder (`<temp>/kt-gifpack-<id>`), and what is removed after it whatever happens: that folder only. */
export function packWorkDir(temp: string, id: string): string {
  const safe = [...id].map((c) => (/[A-Za-z0-9_-]/.test(c) ? c : '_')).slice(0, 80).join(''); const sep = temp.includes('\\') && !temp.includes('/') ? '\\' : '/';
  return `${temp.replace(/[\\/]+$/, '')}${sep}kt-gifpack-${safe || 'run'}`;
}
export function packCleanup(work: string, out: string): string[] {
  const o = out.replace(/\\/g, '/'); const w = work.replace(/\\/g, '/');
  return !w || o.startsWith(`${w.replace(/\/+$/, '')}/`) ? [] : [work];
}

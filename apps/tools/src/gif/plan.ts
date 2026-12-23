// GIF — a project (project.ts) as ffmpeg's work: one list of arguments that ends in raw RGBA frames on its output, the
// GIF's exact pictures in the order they are shown. The page plans for every platform — the computer's shell, the
// phone's plugin and both encoders take this list as it is —, so there is one planner and nothing to keep in step.
//
// The filters, in order: the moments (a seek, or the clock moved for a source that cannot be sought), subtitles, the
// crop, the mirror and the turn, the speed, the frame rate and the exact number of pictures, the size, the ends melted
// into each other, the pictures left out and held, the room for the bars, what lies over it, then the direction.
//
// What lies over it — texts, shapes, pictures, the bars' words — is one see-through picture for each picture of the way
// forward, drawn by the page (overlay.ts) and read as a list: whatever the page can draw is laid over in one step, with
// one filter every ffmpeg has. It comes before the direction, so a caption stays with its moment backwards too.
//
// Running backwards needs every picture at once: ffmpeg's `reverse` keeps them in memory. When that would be too much
// for the device the pictures go through a folder instead (`pre`), and are read back in the order wanted.
import { burnFilters, imagesList, packPngArgs } from '../capture/clipPlan';
import { cropPx, framesOf, isWhole, momentOf, sizes, wayOf, type Format, type Frames, type GifProject, type GifSource } from './project';

/** A text file a plan needs beside ffmpeg (a list of pictures): written where `token` stands in the arguments. */
export interface PlanFile { token: string; name: string; text: string }
export interface GifPlan {
  w: number; h: number; fps: number; /** The pictures it gives. */ frames: number; /** Its length, s. */ len: number;
  files: PlanFile[];
  /** ffmpeg's arguments: raw RGBA on «pipe:1». With `pre`, `{order}` stands for the list orderedList gives. */ args: string[];
  /** The pictures written to a folder («{work}») first: the arguments, and how many there will be. */ pre: { args: string[]; frames: number } | null;
}
export interface PlanOptions {
  /** Only the first moments, forward (the size measured on them), in seconds of the GIF. */ sample?: number;
  /** What lies over each picture of the way forward (passOf(p).seq): a picture file as large as the GIF for each. */ over?: string[];
  /** Subtitles drawn into the picture (Capture's plan for them). */ subs?: { assPath: string; fontsDir: string } | null;
  /** The most memory `reverse` may take, in bytes. */ memory?: number;
}
/** What running backwards may keep in memory: a phone ends an app that takes much more. */
export const REVERSE_MEMORY = { phone: 128 * 1024 * 1024, pc: 768 * 1024 * 1024 } as const;

const r3 = (n: number): string => String(Math.round(n * 1000) / 1000);
const r6 = (n: number): string => String(Math.round(n * 1e6) / 1e6);
const START = ['-y', '-hide_banner', '-nostdin']; const LIST = ['-f', 'concat', '-safe', '0', '-i'];
const RAW = ['-pix_fmt', 'rgba', '-nostats', '-f', 'rawvideo', 'pipe:1'];

const listed = (files: string[]): string => imagesList(files, 25);
/** Which picture of a `frames` source is on at each of these moments, as ffmpeg's list: one entry for each. (The list
 *  reader's own clock ticks 25 times a second for pictures, too coarse for their times; so the times are worked out
 *  here and the pictures only counted there.) */
export function picturesAt(src: GifSource, moments: number[]): string {
  const files = src.files ?? []; const ends: number[] = []; let t = 0; files.forEach((_, i) => { t += (src.ms?.[i] ?? 100) / 1000; ends.push(t); });
  let k = 0; return listed(moments.map((m) => { if (k > 0 && m < ends[k - 1]) k = 0; while (k < files.length - 1 && ends[k] <= m + 1e-6) k++; return files[k]; }));
}
/** The frame rate, so that each picture is the one on the screen at that moment: the last that had begun. (A file's
 *  times are rounded, often to the millisecond: a picture due within 2 ms counts as begun, or every other one would be
 *  the one before.) `speed`: the clock run faster or slower first. */
const paced = (rate: number, speed = 1): string => `settb=AVTB,setpts=(PTS-0.002/TB)${speed === 1 ? '' : `/${r6(speed)}`},fps=${r6(rate)}:start_time=0:round=up`;
/** …and exactly `n` of them: a source a moment shorter than it says holds its last picture. */
const pick = (rate: number, n: number, speed = 1): string[] => [paced(rate, speed), `tpad=stop=${Math.ceil(rate)}:stop_mode=clone`, `trim=end_frame=${n}`];
type At = (rate: number, n: number, speed?: number) => string[];
/** The input, what brings its picture to w×h as seen, and what picks its pictures from the first moment on. */
function opened(src: GifSource, a: number, b: number, moments: () => number[], o: PlanOptions): { input: string[]; vf: string[]; at: At; files: PlanFile[] } {
  const fit = src.stretch ? [`scale=${src.w}:${src.h}`, 'setsar=1'] : [];
  if (src.kind === 'frames') return { input: [...LIST, '{list}'], files: [{ token: '{list}', name: 'list.txt', text: picturesAt(src, moments()) }], at: (rate, n) => ['settb=AVTB', `setpts=N/(${r6(rate)}*TB)`, `trim=end_frame=${n}`],
    vf: [`scale=${src.w}:${src.h}:force_original_aspect_ratio=decrease:flags=lanczos`, `pad=${src.w}:${src.h}:(ow-iw)/2:(oh-ih)/2:color=black`, 'setsar=1'] };
  // (An animated picture is short and cannot be sought: read from its start, its clock moved. What shows through it is
  // white — `replace` paints the whole picture, transparency and all.)
  if (src.kind === 'gif') return { input: ['-i', src.path ?? ''], files: [], at: pick, vf: ['format=rgba,split[k0][k1];[k0]drawbox=t=fill:color=white:replace=1[k2];[k2][k1]overlay=format=rgb', ...(a > 0 ? ['settb=AVTB', `setpts=PTS-${r6(a)}/TB`] : [])] };
  return { input: ['-ss', r3(a), '-t', r3(Math.max(0.04, b - a)), '-i', src.path ?? ''], files: [], at: pick, vf: [...(o.subs ? burnFilters({ a, ass: o.subs.assPath, fontsDir: o.subs.fontsDir }) : []), ...fit] };
}

/** The pictures of one pass forward as the plan takes them: all of them, or a sample's first few just as they come. */
export function passOf(p: GifProject, sample?: number): Frames {
  const f = framesOf(p); if (!sample) return f; const n = Math.max(1, Math.min(f.n, Math.round(sample * f.fps))); const seq = Array.from({ length: n }, (_, i) => i); return { n, fps: f.fps, seq, order: seq, soft: 0, len: n / f.fps };
}
/** The last `m` of `n` pictures melted into the first `m`: n − m are left. (Told by their time: the filter's own count
 *  begins at 0 in one ffmpeg and at 1 in another.) */
const melt = (v: string, n: number, m: number, fps: number): string => `;${v}split=3[m0][m1][m2];[m0]trim=start_frame=${m}:end_frame=${n - m},setpts=PTS-STARTPTS[m3];[m1]trim=start_frame=${n - m},setpts=PTS-STARTPTS[m4];[m2]trim=end_frame=${m},setpts=PTS-STARTPTS[m5];[m4][m5]blend=all_expr='A+(B-A)*(T*${fps}+1)/${m + 1}'[m6];[m3][m6]concat=n=2:v=1:a=0`;
/** Pictures left out and held: from what is there (`from`…) to `seq`, as filters. A held picture's follower comes later
 *  and the frame rate fills the time between with it. */
function edits(seq: number[], from: number, n: number, fps: number): string[] {
  const times = new Map<number, number>(); for (const k of seq) times.set(k, (times.get(k) ?? 0) + 1); const gone: number[] = [], held: [number, number][] = []; let at = 0;
  for (let k = from; k < n; k++) { const c = times.get(k) ?? 0; if (!c) gone.push(k - from); else { if (c > 1) held.push([at, c - 1]); at++; } }
  if (!gone.length && !held.length) return []; const later = held.map(([k, c]) => `+${c}*gt(N,${k})`).join('');
  return [...(gone.length ? [`select='not(${gone.map((k) => `eq(n,${k})`).join('+')})'`] : []), 'settb=AVTB', `setpts='(N${later})/(${fps}*TB)'`, ...(held.length ? [`fps=${fps}:start_time=0:round=near`, `tpad=stop=${Math.max(...held.map((x) => x[1])) + 1}:stop_mode=clone`, `trim=end_frame=${seq.length}`] : [])];
}
/** The project's plan. */
export function planGif(p: GifProject, o: PlanOptions = {}): GifPlan {
  const pass = passOf(p, o.sample); const { fps, n, soft } = pass; const S = sizes(p); const play = o.sample ? 'forward' : p.play; const count = pass.seq.length;
  const end = o.sample ? Math.min(p.b, momentOf(p, n)) : p.b; const src = opened(p.src, p.a, end, () => Array.from({ length: n }, (_, i) => momentOf(p, i)), o);
  const vf = [...src.vf]; const [cw, ch, cx, cy] = cropPx(p); const steady = `setpts=N/(${fps}*TB)`;
  if (!isWhole(p) || cw !== p.src.w || ch !== p.src.h) vf.push(`crop=${cw}:${ch}:${cx}:${cy}`);
  if (p.flipH) vf.push('hflip'); if (p.flipV) vf.push('vflip'); if (p.turn === 90) vf.push('transpose=1'); if (p.turn === 180) vf.push('hflip', 'vflip'); if (p.turn === 270) vf.push('transpose=2');
  // (The number of pictures exactly: a source a moment shorter than it says holds its last picture.)
  vf.push(...src.at(fps, n, p.speed), `scale=${S.pw}:${S.ph}:flags=lanczos+accurate_rnd+full_chroma_int`, 'format=rgb24');
  let g = `[0:v:0]${vf.join(',')}[v]`; let v = '[v]'; const then = [...edits(pass.seq, soft, n, fps), ...(S.h !== S.ph ? [`pad=${S.w}:${S.h}:0:${S.top}:color=0x${(p.bars.top.on ? p.bars.top : p.bars.bottom).color.slice(1)}`] : [])];
  if (soft) { g += `${melt(v, n, soft, fps)},${[steady, ...then].join(',')}[v1]`; v = '[v1]'; } else if (then.length) { g += `;${v}${then.join(',')}[v1]`; v = '[v1]'; }
  const files = [...src.files];
  if (o.over) {
    // (Each picture over it begins half a picture before the one it lies on, so that no rounding pairs it with a neighbour.)
    files.push({ token: '{over}', name: 'over.txt', text: listed(o.over) });
    g += `;[1:v:0]format=rgba,settb=AVTB,setpts=N/(${fps}*TB)[q0];${v}settb=AVTB,setpts=(N+0.5)/(${fps}*TB)[q1];[q1][q0]overlay=x=0:y=0:format=rgb:eof_action=repeat,trim=end_frame=${count}[q2]`; v = '[q2]';
  }
  const input = [...START, ...src.input, ...(o.over ? [...LIST, '{over}'] : [])]; const frames = wayOf(pass.seq, play).length;
  const base = { w: S.w, h: S.h, fps, frames, len: frames / fps, files };
  if (play !== 'forward' && count > 1 && count * S.w * S.h * 3 > (o.memory ?? REVERSE_MEMORY.phone)) return { ...base, pre: { frames: count, args: packPngArgs([...input, '-filter_complex', `${g};${v}${steady}[out]`, '-map', '[out]', '-an', '-r', String(fps), ...RAW], '{work}') },
    args: [...START, ...LIST, '{order}', '-map', '0:v:0', '-an', '-vf', steady, '-r', String(fps), '-frames:v', String(frames), ...RAW] };
  g += play === 'reverse' && count > 1 ? `;${v}reverse,${steady}[out]`
    : play === 'pingpong' && count > 2 ? `;${v}split[f0][f1];[f1]trim=start_frame=1,reverse,trim=start_frame=1,setpts=PTS-STARTPTS[f2];[f0]setpts=PTS-STARTPTS[f3];[f3][f2]concat=n=2:v=1:a=0,${steady}[out]`
      : `;${v}${steady}[out]`;
  return { ...base, pre: null, args: [...input, '-filter_complex', g, '-map', '[out]', '-an', '-r', String(fps), ...RAW] };
}
/** The pictures `pre` wrote (as found in the folder, in order) listed in the order the GIF shows them. */
export function orderedList(paths: string[], play: GifProject['play']): string { return listed(wayOf(paths, play)); }

/** The same pictures made into a GIF by ffmpeg alone, with a palette of its own: where there is no other encoder. */
export function paletteArgs(raw: string[], out: string, loop: number): string[] {
  const i = raw.indexOf('-filter_complex'); const tail = 'split[q0][q1];[q0]palettegen=stats_mode=diff[q2];[q1][q2]paletteuse=dither=sierra2_4a'; const cut = raw.lastIndexOf('-pix_fmt'); const head = raw.slice(0, cut); const end = ['-loop', String(loop), '-progress', 'pipe:1', '-nostats', '-f', 'gif', out];
  if (i < 0) { const v = head.indexOf('-vf'); head[v + 1] += `,${tail}`; } else head[i + 1] = `${head[i + 1].replace(/\[out\]$/, '')},${tail}[out]`;
  return [...head, ...end];
}

/** The same pictures as a short film or a moving WebP, by an encoder this ffmpeg has. `loop`: as a GIF's (0 for ever, -1
 *  once, n more times); a film has none. */
export function filmArgs(raw: string[], out: string, format: Exclude<Format, 'gif'>, encoder: string, quality: 'small' | 'balanced' | 'best', loop: number): string[] {
  const k = ['small', 'balanced', 'best'].indexOf(quality); const head = raw.slice(0, raw.lastIndexOf('-pix_fmt')); const end = ['-progress', 'pipe:1', '-nostats'];
  if (format === 'webp') return [...head, '-c:v', encoder, '-pix_fmt', 'yuv420p', '-quality', String([55, 75, 90][k]), '-compression_level', '4', '-loop', String(loop === 0 ? 0 : loop < 0 ? 1 : loop + 1), ...end, '-f', 'webp', out];
  return [...head, '-c:v', encoder, ...(encoder === 'libx264' ? ['-preset', 'medium', '-crf', String([28, 22, 17][k])] : ['-q:v', String([9, 5, 3][k])]), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...end, '-f', 'mp4', out];
}

/* ---------- the preview's pictures: the source as it is, small, at an even rate ---------- */
export interface PreviewPlan { args: string[]; files: PlanFile[]; /** The first moment, the pictures a second, how many. */ from: number; rate: number; count: number }
export const PREVIEW_MAX = 600; export const PREVIEW_NAME = 'p%05d.jpg'; export const previewName = (i: number): string => `p${String(i).padStart(5, '0')}.jpg`;
/** A stretch of the source as small JPEGs («{work}»), neither cropped nor turned: the canvas does those as they change. */
export function planPreview(src: GifSource, from: number, to: number, side: number, o: PlanOptions = {}): PreviewPlan {
  const len = Math.max(0.04, to - from); const rate = Math.max(2, Math.min(25, src.fps > 5 ? Math.round(src.fps * 1000) / 1000 : 10, PREVIEW_MAX / len)); const count = Math.max(1, Math.round(len * rate));
  const s = opened(src, from, to, () => Array.from({ length: count }, (_, i) => from + i / rate), o); const k = Math.min(1, side / Math.max(src.w, src.h)); const ev = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  const vf = [...s.vf, ...s.at(rate, count), `scale=${ev(src.w)}:${ev(src.h)}:flags=bilinear`, 'format=yuvj420p'];
  return { from, rate, count, files: s.files, args: [...START, ...s.input, '-filter_complex', `[0:v:0]${vf.join(',')}[out]`, '-map', '[out]', '-an', '-r', r6(rate), '-q:v', '4', '-start_number', '0', '-nostats', '-f', 'image2', `{work}/${PREVIEW_NAME}`] };
}

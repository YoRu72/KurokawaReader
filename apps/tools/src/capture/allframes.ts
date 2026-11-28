// Capture — «All frames» (pure): every frame of the episode or of a segment, or, with «Exclude repetitive» on (the
// default), one still for every visually distinct frame — held and doubled animation frames and still shots
// collapse to one (ffmpeg's mpdecimate at the full frame rate). Cut into chunks of at most 1,000 frames, each in a
// numbered sub-folder; each frame named by its number and time. Before it starts: an estimate (count and rough size),
// one confirm when it is large. On a phone only with «Exclude repetitive» on, or a segment of two minutes at most.
import type { StillFormat } from './recipe';
import { timeToken } from './naming';

export const PER_FOLDER = 1000;
export const PHONE_MAX_ALL = 120;
/** Roughly how many bytes a pixel takes in each format (anime at the qualities Capture uses). */
const BPP: Record<StillFormat, number> = { jpg: 0.3, png: 1.6, webp: 0.18 };

export interface AllChunk { index: number; a: number; b: number; folder: string }
/** The range cut so no chunk can hold more than `max` frames (at `fps`), each with its sub-folder's name. */
export function chunkPlan(a: number, b: number, fps: number, max = PER_FOLDER): AllChunk[] {
  const len = Math.max(0, b - a); const step = Math.max(1, Math.floor((max - 1) / Math.max(1, fps))); const out: AllChunk[] = [];
  const n = Math.max(1, Math.ceil(len / step)); const pad = Math.max(3, String(n).length);
  for (let i = 0; i < n; i++) { const x = a + i * step; out.push({ index: i, a: x, b: Math.min(b, x + step), folder: String(i + 1).padStart(pad, '0') }); }
  return out;
}
/** ffmpeg's arguments for one chunk: its frames (distinct only, or all) as numbered pictures in `dir`, each frame's time in the log (showinfo). */
export function allFramesArgs(src: string, c: { a: number; b: number }, o: { distinct: boolean; format: StillFormat; quality: number; width: number; srcWidth: number }, pattern: string, timesFile: string): string[] {
  const w = o.width > 0 && o.srcWidth > 0 && o.width < o.srcWidth ? o.width : 0;
  const pix = o.format === 'png' ? 'rgb24' : o.format === 'jpg' ? 'yuvj420p' : 'yuv420p';
  // (Each kept frame's time written to a file of its own — a log can be cut short; the file is whole.)
  const vf = [o.distinct ? 'mpdecimate' : '', 'metadata=mode=add:key=kt:value=1', `metadata=mode=print:file='${timesFile.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'")}'`, w ? `scale=${w}:-2:flags=lanczos` : '', `format=${pix}`].filter(Boolean).join(',');
  const enc = o.format === 'png' ? ['-c:v', 'png'] : o.format === 'jpg' ? ['-c:v', 'mjpeg', '-q:v', String(Math.max(2, Math.min(31, Math.round(31 - (o.quality / 100) * 29))))] : ['-c:v', 'libwebp', '-quality', String(o.quality)];
  return ['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-y', '-ss', c.a.toFixed(3), '-to', c.b.toFixed(3), '-copyts', '-i', src, '-an', '-sn', '-dn', '-vf', vf, '-fps_mode', 'vfr', ...enc, '-f', 'image2', '-start_number', '1', pattern];
}
/** The times of the frames written, from the metadata filter's file («frame:0 pts:600 pts_time:600.016», in order). */
export function parseTimes(text: string): number[] { const out: number[] = []; for (const m of text.matchAll(/^frame:\s*(\d+)\s+pts:\s*-?\d+\s+pts_time:\s*(-?[\d.]+)/gm)) out[Number(m[1])] = Number(m[2]); return out.filter((x) => x !== undefined); }
/** The times of the frames, from showinfo's lines in ffmpeg's log (the estimate's short runs). */
export function parseShowinfo(log: string): number[] {
  const out: number[] = []; for (const m of log.matchAll(/Parsed_showinfo[^\n]*?\bn:\s*(\d+)[^\n]*?\bpts_time:\s*(-?[\d.]+)/g)) out[Number(m[1])] = Number(m[2]);
  return out.filter((x) => x !== undefined);
}
/** A frame's name: the episode file's, its number (padded to the whole run) and its time (with the frame's milliseconds). */
export function allFrameName(file: string, n: number, total: number, t: number, ext: string): string {
  const pad = Math.max(4, String(Math.max(1, total)).length); const ms = String(Math.floor((Math.max(0, t) % 1) * 1000)).padStart(3, '0');
  return `${file.replace(/\.[^./\\]+$/, '')} ${String(n).padStart(pad, '0')} ${timeToken(t)}${ms}.${ext}`;
}
/** The count to expect: every frame, or the distinct share measured on short samples (kept / decoded frames). */
export function estimateCount(a: number, b: number, fps: number, distinct: boolean, samples: { kept: number; total: number }[] = []): number {
  const all = Math.max(0, Math.round((b - a) * fps)); if (!distinct) return all;
  const k = samples.reduce((s, x) => s + x.kept, 0), n = samples.reduce((s, x) => s + x.total, 0);
  return Math.round(all * (n ? Math.min(1, k / n) : 0.45));
}
export function estimateBytes(count: number, width: number, height: number, format: StillFormat): number { return Math.round(count * Math.max(1, width * height) * BPP[format]); }
/** Asked once before starting: more than 2,000 pictures or 2 GB. */
export const needsConfirm = (count: number, bytes: number): boolean => count > 2000 || bytes > 2 * 1024 ** 3;
/** A phone may run it only with «Exclude repetitive» on, or on a segment of two minutes at most. */
export const phoneAllowed = (distinct: boolean, a: number, b: number): boolean => distinct || b - a <= PHONE_MAX_ALL + 1e-6;
/** Where the estimate's samples are taken: three short stretches in the range (or the range itself when short). */
export function sampleSpans(a: number, b: number, len = 15): { a: number; b: number }[] {
  if (b - a <= len * 3) return [{ a, b }];
  return [0.25, 0.5, 0.75].map((f) => { const x = a + (b - a) * f - len / 2; return { a: x, b: x + len }; });
}
/** The estimate's ffmpeg arguments for one stretch: decimated at a small size, nothing written. */
export const sampleArgs = (src: string, s: { a: number; b: number }, distinct: boolean): string[] => ['-hide_banner', '-nostdin', '-v', 'info', '-ss', s.a.toFixed(3), '-to', s.b.toFixed(3), '-copyts', '-i', src, '-an', '-sn', '-dn', '-vf', `${distinct ? 'mpdecimate,' : ''}showinfo`, '-fps_mode', 'vfr', '-f', 'null', '-'];

// The ffmpeg arguments of a clip (cut.ts's sheet) and the rules around them: pure — no page, no ffmpeg — so the tests
// check the lists for each choice, and tests/cutmatrix.cjs runs them for real on made-up videos and probes every result.
// Rules (CUT1): MP4 by default, MKV when asked or when MP4 cannot hold the streams; a fast cut begins on the keyframe
// at or before A, and is re-encoded instead when that keyframe is unknown or far before a short clip; every stream
// ends with the picture (a kept subtitle is the clip's own file, cut to the clip, never the film's whole track); only
// the fonts the clip's lines use are carried; the result is probed before it is called done (clipVerdict).
import { parseCues, cuesToSrt, type Cue } from './subs';
import { readAssHead, stylePatches, type ReaderStyle, type StylePatch } from './assStyle';
import type { AssMode } from './subPrefs';

const fmt = (s: number) => { s = Math.max(0, s); const h0 = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return `${String(h0).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.toFixed(3).padStart(6, '0')}`; };
/* ---------- the ffmpeg arguments of a clip (pure: the tests check the lists for each subtitle choice) ---------- */
/** None, burnt into the picture (exact mode), or kept as a track (fast mode too). */
export type ClipSubs = 'none' | 'burn' | 'soft';
/** The container of a video clip. */
export type ClipBox = 'mp4' | 'mkv';
/** What the clip is for: to share (plays everywhere) or the original format. */
export type ClipTarget = 'share' | 'original';
/** A stream of the source as ffprobe tells it (its index in the file, its kind, its codec; a font's file name). */
/** A stream of the source as ffprobe tells it (its index in the file, its kind, its codec; for the «works
 *  everywhere» check its profile, pixel format, level, size, pixel shape, sound channels; a font's file name). */
export interface ClipStream { index: number; type: string; codec: string; filename?: string; profile?: string; pixFmt?: string; level?: number; width?: number; height?: number; sar?: string; channels?: number }
/** ffprobe's JSON → the streams the planner reads. */
export function clipStreams(probe: unknown): ClipStream[] {
  const p = probe as { streams?: Record<string, unknown>[] } | null;
  return (p?.streams ?? []).map((s) => ({ index: Number(s.index), type: String(s.codec_type ?? ''), codec: String(s.codec_name ?? ''), filename: (s.tags as Record<string, string> | undefined)?.filename, profile: s.profile as string | undefined, pixFmt: s.pix_fmt as string | undefined, level: s.level as number | undefined, width: s.width as number | undefined, height: s.height as number | undefined, sar: s.sample_aspect_ratio as string | undefined, channels: s.channels as number | undefined }));
}
export interface ClipPlan {
  input: string; a: number; b: number; /** Where the cut really begins (a keyframe at or before A in fast mode). */ from: number; out: string;
  /** Fast mode: that keyframe's decoding time (keyframeAt), when known. */ fromDts?: number;
  kind: 'video' | 'audio' | 'gif'; mode: 'fast' | 'exact'; subs: ClipSubs; mute: boolean;
  res: '' | '1080' | '720' | '480'; codec: 'h264' | 'hevc'; quality: number; gifWidth: number; gifFps: number;
  android: boolean; headers?: Record<string, string>;
  /** A video's container (MP4 unless MKV was asked or needed). */ box?: ClipBox;
  /** The source's streams when probed: the video codec (HEVC tagged hvc1 in MP4) and whether MP4 holds them all. */ streams?: ClipStream[];
  /** burn: the `ass=` filter, escaped. */ burnFilter?: string;
  /** soft: the clip's own subtitle file (already shifted to its start and cut to its length: clipAss / clipCues), or —
   *  a subtitle made of pictures only, in MKV — the file's own track copied (its number among the subtitle streams). */
  softFile?: string; softTrack?: number; softTitle?: string; softLang?: string;
  /** «share» (default): a clip that plays everywhere (clipArgs: H.264/AAC MP4, one picture, one sound); «original»: the
   *  streams as they are, in MP4 or MKV. */ target?: ClipTarget;
  /** The sound track to take (its number among the file's sound tracks: the one being listened to). */ audioTrack?: number;
  /** Original format: every sound track instead of the one listened to. */ keepAll?: boolean;
  /** soft, MKV: the video's own fonts to carry (their stream indexes: only those the clip's lines use) and font files of the app's. */
  keepFonts?: number[]; attach?: { path: string; mime: string }[];
  /** «Remove this part» / «Remove both»: the whole video (a = 0, b = its end, re-encoded) without these stretches. */
  remove?: [number, number][];
}
/** The stretches to leave out, as a `select` expression: sorted, merged where they touch, none empty. */
export function removeExpr(ranges: [number, number][]): string {
  const rs = ranges.filter(([x, y]) => y > x).map(([x, y]) => [Math.max(0, x), y] as [number, number]).sort((p, q) => p[0] - q[0]);
  const m: [number, number][] = []; for (const r of rs) { const l = m[m.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else m.push([...r]); }
  return m.map(([x, y]) => `between(t,${x.toFixed(3)},${y.toFixed(3)})`).join('+');
}
/** How long the video is once those stretches are left out. */
export function keptLength(duration: number, ranges: [number, number][]): number {
  const e = removeExpr(ranges); if (!e) return duration;
  const cut = [...e.matchAll(/between\(t,([\d.]+),([\d.]+)\)/g)].reduce((s0, m) => s0 + Math.max(0, Math.min(duration, Number(m[2])) - Math.min(duration, Number(m[1]))), 0);
  return Math.max(0, duration - cut);
}
/** The file's extension: a sound clip M4A, a GIF, else the container. */
export function clipOutExt(kind: ClipPlan['kind'], box: ClipBox = 'mp4'): string { return kind === 'audio' ? 'm4a' : kind === 'gif' ? 'gif' : box; }
/** A subtitle made of pictures (Blu-ray PGS, DVD VobSub, DVB): MP4 cannot carry it, so it is kept only in MKV. */
export const pictureSub = (codec?: string): boolean => !!codec && /pgs|dvd_sub|dvb_sub|vobsub|xsub/i.test(codec);
/** What MP4 holds as it is (checked by a real mux in tests/cutmatrix.cjs). */
export const MP4_VIDEO = ['h264', 'hevc', 'av1', 'vp9', 'mpeg4'];
export const MP4_AUDIO = ['aac', 'mp3', 'ac3', 'eac3', 'opus', 'flac', 'alac', 'mp2'];
const mainVideo = (streams?: ClipStream[]) => streams?.find((s) => s.type === 'video' && !/png|mjpeg|bmp|gif/.test(s.codec));
/** The sound track the clip takes: the one being listened to (its number among the sound tracks), else the first. */
const audioOf = (streams: ClipStream[] | undefined, n = 0) => { const a = (streams ?? []).filter((s) => s.type === 'audio'); return a[n] ?? a[0]; };
/** «Works everywhere» (the default target, a clip to share): H.264 8-bit 4:2:0, Baseline/Main/High, level ≤ 4.2, at
 *  most 1080 lines, square pixels, even sizes — such a picture is copied; any other is converted to it. */
export function shareVideoOk(v?: ClipStream): boolean {
  if (!v || v.codec !== 'h264') return false;
  if (v.pixFmt && !/^yuvj?420p$/.test(v.pixFmt)) return false;
  if (v.profile && !/^(constrained baseline|baseline|main|high)$/i.test(v.profile)) return false;
  if (v.level !== undefined && v.level > 42) return false; if ((v.height ?? 0) > 1080) return false;
  if (v.sar && !/^(1:1|0:1|N\/A)$/.test(v.sar)) return false; if ((v.width ?? 0) % 2 || (v.height ?? 0) % 2) return false;
  return true;
}
/** …and its sound copied only when it is AAC-LC or MP3 in stereo or mono; any other becomes AAC stereo. */
export const shareAudioOk = (a?: ClipStream): boolean => !!a && ((a.codec === 'aac' && (!a.profile || /^LC$/i.test(a.profile))) || a.codec === 'mp3') && (a.channels ?? 2) <= 2;
/** Whether an MP4 can hold this clip's streams (the original-format target): copied ones (fast) by their codecs;
 *  re-encoded ones always; a subtitle of pictures never. Unknown streams → undefined (the MP4 is tried, MKV after it). */
export function mp4Holds(streams: ClipStream[] | undefined, mode: ClipPlan['mode'], mute: boolean, picSub = false, audioTrack?: number): boolean | undefined {
  if (picSub) return false; if (mode === 'exact') return true; if (!streams?.length) return undefined;
  const v = mainVideo(streams); if (v && !MP4_VIDEO.includes(v.codec)) return false;
  if (mute) return true; const a = audioTrack === undefined ? streams.filter((s) => s.type === 'audio') : [audioOf(streams, audioTrack)].filter(Boolean) as ClipStream[];
  return a.every((s) => MP4_AUDIO.includes(s.codec));
}
export type ClipWhy = 'keyUnknown' | 'keyFar' | 'mkvStreams' | 'shareConvert';
/** How a clip is really made from what was asked: the mode (fast turned exact when the keyframe before A is unknown,
 *  or more than 2 s before a clip of 30 s or less — most of it would be picture before A —, or, for the «works
 *  everywhere» target, when the picture is not one that plays everywhere), where it begins, the container (MKV when
 *  MP4 cannot hold the original streams), and why, for the card's line. */
export function decideClip(o: { kind: ClipPlan['kind']; mode: ClipPlan['mode']; box: ClipBox; a: number; b: number; keyframe: number | null | undefined; streams?: ClipStream[]; mute: boolean; picSub?: boolean; target?: ClipTarget; audioTrack?: number; keepAll?: boolean; res?: ClipPlan['res'] }): { mode: ClipPlan['mode']; from: number; box: ClipBox; why: ClipWhy[] } {
  const why: ClipWhy[] = []; let mode = o.mode; let from = o.a; let box = o.box; const share = (o.target ?? 'share') === 'share';
  if (share) box = 'mp4';
  if (o.kind === 'video' && mode === 'fast' && share && o.streams?.length) { const v = mainVideo(o.streams); if (!shareVideoOk(v) || (o.res && (v?.height ?? 0) > Number(o.res))) { mode = 'exact'; why.push('shareConvert'); } }
  if (o.kind === 'video' && mode === 'fast') {
    const kf = o.keyframe; if (kf === null || kf === undefined || !(kf <= o.a + 0.05)) { mode = 'exact'; why.push('keyUnknown'); }
    else if (o.a - kf > 2 && o.b - o.a <= 30) { mode = 'exact'; why.push('keyFar'); } else from = Math.min(o.a, kf);
  }
  if (o.kind === 'video' && !share && box === 'mp4' && mp4Holds(o.streams, mode, o.mute, o.picSub, o.keepAll ? undefined : o.audioTrack ?? 0) === false) { box = 'mkv'; why.push('mkvStreams'); }
  return { mode, from, box, why };
}
/** ffmpeg's list of the packets from 12 s before `t` to just after it (framecrc into `out`), to find the keyframe at or
 *  before `t` (keyframeFromCrc). `start0`: the file's own start time (an MPEG-TS often begins at 1.4 s). */
export function keyframeArgs(input: string, t: number, out: string, headers?: Record<string, string>, start0 = 0): string[] {
  const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error'];
  if (headers) for (const [k, v] of Object.entries(headers)) args.push('-headers', `${k}: ${v}\r\n`);
  args.push(...netArgs(input));
  // (-copyts: the file's own times, so the end is given as a time too)
  args.push('-ss', String(Math.max(0, t - 12)), '-copyts', '-i', input, '-to', String(t + 0.6 + start0), '-map', '0:v:0', '-c', 'copy', '-f', 'framecrc', out);
  return args;
}
/** From framecrc's text: the latest keyframe time at or before `t` (both on the player's clock: the file's start
 *  time taken off). */
export function keyframeFromCrc(text: string, t: number, start0 = 0): number | null { return keyframeAt(text, t, start0)?.pts ?? null; }
/** The same keyframe's showing time and its decoding time (earlier when frames are reordered: a copy begun on the
 *  output side drops packets by their decoding time, so it must begin at that one). */
export function keyframeAt(text: string, t: number, start0 = 0): { pts: number; dts: number } | null {
  const tb = /#tb 0:\s*(\d+)\/(\d+)/.exec(text); if (!tb) return null; const unit = Number(tb[1]) / Number(tb[2]);
  let best: { pts: number; dts: number } | null = null;
  for (const line of text.split('\n')) {
    if (!/^0,/.test(line) || /F=0x/i.test(line) && !/F=0x0*1\b/i.test(line)) continue;
    const f = line.split(',').map((x) => x.trim()); const pts = Number(f[2]), dts = Number(f[1]); if (!Number.isFinite(pts)) continue;
    const s = pts * unit - start0; if (s <= t + 0.05 && (best === null || s > best.pts)) best = { pts: s, dts: Number.isFinite(dts) ? Math.min(s, dts * unit - start0) : s };
  }
  return best;
}
/** A network input: ffmpeg reconnects after a dropped connection and gives up after two minutes with no data (a
 *  stream whose part is not there yet), instead of waiting for ever. */
const netArgs = (input: string): string[] => (/^https?:/i.test(input) ? ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '10', '-rw_timeout', '120000000'] : []);
/** The file's own text subtitle track from a minute before the clip to its end, at the file's own times (-copyts), as
 *  ASS (an ASS track, copied) or SRT (any other text track) — then cut to the clip by clipAss / clipCues. (A line that
 *  began more than a minute before the clip and still shows is lost.) */
export function subTrackArgs(input: string, track: number, codec: string, from: number, b: number, out: string, headers?: Record<string, string>): string[] {
  const ass = /^(ass|ssa)$/.test(codec); const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error'];
  if (headers) for (const [k, v] of Object.entries(headers)) args.push('-headers', `${k}: ${v}\r\n`);
  args.push(...netArgs(input), '-ss', String(Math.max(0, from - 60)), '-copyts', '-to', String(b), '-i', input, '-map', `0:s:${track}`, '-c:s', ass ? 'copy' : 'srt', '-f', ass ? 'ass' : 'srt', out);
  return args;
}
/** ASS times of a Dialogue line (H:MM:SS.cc). */
const assTime = (s: string): number => { const m = /(\d+):(\d{2}):(\d{2})[.,](\d{1,3})/.exec(s); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : NaN; };
const assFmt = (s: number) => { s = Math.max(0, s); const cs = Math.round(s * 100); const h0 = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), sec = Math.floor((cs % 6000) / 100), c = cs % 100; return `${h0}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(c).padStart(2, '0')}`; };
/** An ASS script for the clip: its events moved by `shift` seconds, those wholly outside [0, len] left out and the
 *  rest cut to it — so the track ends with the picture. The header (styles, fonts) is kept as it is. */
export function clipAss(text: string, shift: number, len: number): string {
  let cols: string[] | null = null;
  return text.replace(/\r\n?/g, '\n').split('\n').flatMap((line) => {
    if (/^Format:/i.test(line) && /Start/i.test(line)) { cols = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); return [line]; }
    const m = /^(Dialogue|Comment):\s*(.*)$/i.exec(line); if (!m) return [line];
    const c = cols ?? ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    const si = c.indexOf('start'), ei = c.indexOf('end'); const parts = m[2].split(','); if (si < 0 || ei < 0 || parts.length < c.length) return [line];
    const s = assTime(parts[si]) + shift, e = assTime(parts[ei]) + shift;
    if (!(e > 0) || !(s < len) || !(e > s)) return [];
    parts[si] = assFmt(Math.max(0, s)); parts[ei] = assFmt(Math.min(len, e));
    return [`${m[1]}: ${parts.slice(0, c.length - 1).join(',')},${parts.slice(c.length - 1).join(',')}`];
  }).join('\n');
}
/** Cues for the clip: moved by `shift`, those outside [0, len] left out, the rest cut to it. */
export function clipCues(cues: Cue[], shift: number, len: number): Cue[] {
  return cues.map((c) => ({ ...c, start: Math.max(0, c.start + shift), end: Math.min(len, c.end + shift) })).filter((c) => c.end > c.start && c.end > 0 && c.start < len);
}
/** Cues that never overlap (MP4's text track shows one sample at a time: two lines at once become one cue with both). */
export function flattenCues(cues: Cue[]): Cue[] {
  const edges = [...new Set(cues.flatMap((c) => [c.start, c.end]))].sort((x, y) => x - y); const out: Cue[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const s = edges[i], e = edges[i + 1]; const on = cues.filter((c) => c.start <= s && c.end >= e); if (!on.length) continue;
    const text = on.map((c) => c.text).join('\n'); const last = out[out.length - 1];
    if (last && last.end === s && last.text === text) last.end = e; else out.push({ start: s, end: e, text, top: on.every((c) => c.top) || undefined });
  }
  return out;
}
/** The clip's subtitle file from a subtitle's text: ASS kept as ASS for MKV (cut to the clip); for MP4 — and any
 *  other text — SRT with lines that never overlap. */
export function clipSubText(text: string, isAss: boolean, shift: number, len: number, box: ClipBox): { text: string; ext: 'ass' | 'srt' } {
  if (isAss && box === 'mkv') return { text: clipAss(text, shift, len), ext: 'ass' };
  const cues = clipCues(parseCues(text, isAss ? 'ass' : /^WEBVTT/.test(text.replace(/^﻿/, '')) ? 'vtt' : 'srt'), shift, len);
  return { text: cuesToSrt(box === 'mp4' ? flattenCues(cues) : cues), ext: 'srt' };
}
/** The font families an ASS script's events use: the styles its Dialogue lines name, and every \fn in them. */
export function assFontsUsed(text: string): string[] {
  const styles = new Map<string, string>(); const used = new Set<string>(); const fonts = new Set<string>(); let sCols: string[] = []; let eCols: string[] = []; let sect = '';
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const sec = /^\[(.+)\]\s*$/.exec(line.trim()); if (sec) { sect = sec[1].toLowerCase(); continue; }
    if (/^Format:/i.test(line)) { const c = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); if (sect.includes('styles')) sCols = c; else eCols = c; continue; }
    if (/^Style:/i.test(line)) { const p = line.slice(6).split(','); const i = sCols.indexOf('fontname'), n = sCols.indexOf('name'); styles.set((p[n >= 0 ? n : 0] ?? '').trim().toLowerCase(), (p[i >= 0 ? i : 1] ?? '').trim().replace(/^@/, '')); continue; }
    const d = /^Dialogue:\s*(.*)$/i.exec(line); if (!d) continue;
    const c = eCols.length ? eCols : ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text']; const p = d[1].split(',');
    used.add((p[c.indexOf('style')] ?? 'default').trim().replace(/^\*/, '').toLowerCase() || 'default');
    for (const m of p.slice(c.length - 1).join(',').matchAll(/\\fn@?([^\\}]+)/g)) if (m[1].trim()) fonts.add(m[1].trim());
    for (const m of p.slice(c.length - 1).join(',').matchAll(/\\r([^\\}]+)/g)) used.add(m[1].trim().toLowerCase());
  }
  for (const s of used) { const f = styles.get(s); if (f) fonts.add(f); }
  return [...fonts];
}
/** Which of the video's own fonts the clip needs: those whose family names (read from the files) — or, when a file
 *  could not be read, its file name — match a family the clip's lines use. Their stream indexes. */
export function pickFonts(used: string[], files: { index: number; filename?: string; families?: string[] }[]): number[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); const want = new Set(used.map(norm).filter(Boolean));
  return files.filter((f) => (f.families?.length ? f.families.some((x) => want.has(norm(x))) : [...want].some((w) => norm((f.filename ?? '').replace(/\.[^.]+$/, '')).startsWith(w)))).map((f) => f.index);
}
/** ffmpeg's own words on a file (`ffmpeg -hide_banner -i file`, its log) as ffprobe's JSON — for a shell whose ffmpeg
 *  has no ffprobe beside it (the computer's pack): the length, the start, and each stream's kind, codec, profile, pixel
 *  format, size, pixel shape, channels and a font's file name. */
export function probeFromFfmpegLog(log: string): { format: { duration?: string; start_time?: string }; streams: Record<string, unknown>[] } | null {
  const d = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)(?:,\s*start:\s*(-?[\d.]+))?/.exec(log); const streams: Record<string, unknown>[] = [];
  const lines = log.split(/\r?\n/); let cur: Record<string, unknown> | null = null;
  for (const l of lines) {
    const m = /^\s*Stream #\d+:(\d+)(?:\[[^\]]*\])?(?:\([^)]*\))?:\s*(Video|Audio|Subtitle|Attachment|Data):\s*(.*)$/.exec(l);
    if (m) {
      const [, idx, kind, rest] = m; const codec = (/^([\w-]+)/.exec(rest)?.[1] ?? '').toLowerCase(); const profile = /^[\w-]+\s*\(([^)]*)\)/.exec(rest)?.[1];
      cur = { index: Number(idx), codec_type: kind.toLowerCase(), codec_name: codec, ...(profile && !/^\w{4} \/ 0x/.test(profile) ? { profile: profile.replace(/\s*\/.*$/, '') } : {}) };
      if (kind === 'Video') { const f = rest.split(/,\s*(?![^(]*\))/); const pf = /^(\w+)/.exec(f[1]?.trim() ?? '')?.[1]; if (pf) cur.pix_fmt = pf; const wh = /\b(\d{2,5})x(\d{2,5})\b/.exec(rest); if (wh) { cur.width = Number(wh[1]); cur.height = Number(wh[2]); } const sar = /SAR (\d+:\d+)/.exec(rest); if (sar) cur.sample_aspect_ratio = sar[1]; }
      if (kind === 'Audio') { const ch = /,\s*(mono|stereo|[\d.]+(?:\(\w+\))?|\d+ channels)\s*,/.exec(rest)?.[1] ?? ''; const n = ch === 'mono' ? 1 : ch === 'stereo' ? 2 : /channels/.test(ch) ? Number(ch.split(' ')[0]) : /^(\d+)\.(\d+)/.test(ch) ? Number(ch.split('.')[0]) + Number(ch.split('.')[1][0]) : undefined; if (n) cur.channels = n; }
      streams.push(cur); continue;
    }
    const fn = /^\s+filename\s*:\s*(.+)$/.exec(l); if (fn && cur) cur.tags = { ...(cur.tags as object ?? {}), filename: fn[1].trim() };
    if (/^\S/.test(l)) cur = null;
  }
  if (!d && !streams.length) return null;
  return { format: d ? { duration: String(Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])), ...(d[4] ? { start_time: d[4] } : {}) } : {}, streams };
}
/** Is the clip as it should be? ffprobe's JSON of the result against what was cut: something to play (a picture for
 *  a video or GIF, sound for a sound clip), as long as the range (a stream cut short — not downloaded yet — or a
 *  file that says it is longer than what plays are refused). */
export function clipVerdict(probe: unknown, want: { kind: ClipPlan['kind']; len: number }): { ok: true } | { ok: false; why: 'empty' | 'short' | 'long'; got: number } {
  const p = probe as { format?: { duration?: string }; streams?: { codec_type?: string; duration?: string; tags?: Record<string, string> }[] } | null;
  const streams = p?.streams ?? []; const dur = Number(p?.format?.duration ?? NaN);
  const need = want.kind === 'audio' ? 'audio' : 'video'; if (!streams.some((s) => s.codec_type === need) || !(dur > 0)) return { ok: false, why: 'empty', got: Number.isFinite(dur) ? dur : 0 };
  const tol = 0.5 + want.len * 0.05;
  if (dur < want.len - tol) return { ok: false, why: 'short', got: dur };
  if (dur > want.len + tol) return { ok: false, why: 'long', got: dur };
  return { ok: true };
}
/** An SRT turned into MP4's text track in a small MP4 of its own, so the clip copies it (a copied track is timed with
 *  the picture; one encoded in the same run is not moved with the clip's output-side start). */
export function subMovArgs(srt: string, out: string): string[] { return ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-i', srt, '-map', '0:0', '-c:s', 'mov_text', '-f', 'mp4', out]; }
/** Every attempt's full argument list, in the order to try them: one per encoder for a re-encode; a copy to MP4 whose
 *  streams are not known is followed by the same copy to MKV. The output file is each list's last item. */
export function clipArgs(o: ClipPlan): string[][] {
  const pre: string[] = ['-y', '-hide_banner', '-nostdin'];
  if (o.headers) for (const [k, v] of Object.entries(o.headers)) pre.push('-headers', `${k}: ${v}\r\n`);
  pre.push(...netArgs(o.input));
  // (A copy is read from a few seconds before its keyframe and begun at it on the output side: ffmpeg then drops the
  // picture until that keyframe and the sound before it, so both begin together — a seek straight to the keyframe
  // lands after it in a file with no index (MPEG-TS) or before it by a coarse index, and the sound began seconds
  // before the picture. A re-encode is seeked exactly.)
  const fast = o.kind === 'video' && o.mode === 'fast'; const pre0 = fast ? Math.max(0, o.from - 5) : o.from;
  pre.push('-ss', fmt(pre0), '-to', fmt(o.b), '-i', o.input);
  const outSs = fast ? ['-ss', Math.max(0, Math.min(o.from, o.fromDts ?? o.from) - pre0 - 0.002).toFixed(3)] : [];
  const tail = (out: string) => ['-progress', 'pipe:1', '-nostats', out];
  const aN = o.audioTrack ?? 0; const aac = ['-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k'];
  if (o.kind === 'audio') return [[...pre, '-vn', '-map', `0:a:${aN}`, ...aac, '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', ...tail(o.out)]];
  if (o.kind === 'gif') return [[...pre, '-an', '-vf', `fps=${o.gifFps},scale=${o.gifWidth}:-2:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0', ...tail(o.out)]];
  const share = (o.target ?? 'share') === 'share';
  const soft = !share && o.subs === 'soft' && (!!o.softFile || o.softTrack !== undefined);
  const burn = o.subs === 'burn' && !!o.burnFilter && o.mode === 'exact';
  const len = (o.b - o.from).toFixed(3); const vcodec = mainVideo(o.streams)?.codec;
  const build = (box: ClipBox, enc: string[]): string[] => {
    const aCut = o.remove?.length && o.kind === 'video' && o.mode === 'exact' && !o.mute ? ['-af', `aselect='not(${removeExpr(o.remove)})',asetpts=N/SR/TB`] : [];
    const mp4 = box === 'mp4'; const out = o.out.replace(/\.[^./\\]+$/, '') + '.' + box; const args = [...pre];
    // (The clip's own subtitle file begins at the clip's 0 and is copied, so a fast cut reads it as late as the
    // output-side start moves the picture.)
    if (soft && o.softFile) args.push(...(fast ? ['-itsoffset', (o.from - pre0).toFixed(3)] : []), '-i', o.softFile);
    // One picture; the sound being listened to (every sound track only when asked, original format); nothing else.
    args.push('-map', '0:V:0'); if (!o.mute) args.push('-map', !share && o.keepAll ? '0:a?' : `0:a:${aN}?`);
    if (soft) args.push('-map', o.softFile ? '1:0' : `0:s:${o.softTrack}`);
    const fonts = soft && !mp4; if (fonts) for (const i of o.keepFonts ?? []) args.push('-map', `0:${i}`);
    if (o.mode === 'fast') args.push('-c:v', 'copy'); else args.push(...enc);
    // (Sound is copied only with a copied picture — a re-encode is cut exactly, a copied sound would begin at the
    // keyframe before A —; to share only AAC-LC/MP3 stereo is copied, any other made AAC stereo.)
    args.push(...aCut);
    if (!o.mute) { const a = audioOf(o.streams, aN); args.push(...(o.mode === 'fast' && (share ? shareAudioOk(a) : !mp4 || !a || MP4_AUDIO.includes(a.codec)) ? ['-c:a', 'copy'] : share ? aac : ['-c:a', 'aac', '-b:a', '192k'])); }
    if (fonts) args.push('-c:t', 'copy');
    if (soft) args.push('-c:s', 'copy'); else args.push('-sn');
    args.push('-dn');
    if (mp4 && (o.mode === 'fast' ? vcodec === 'hevc' : /hevc|x265/.test(enc[enc.indexOf('-c:v') + 1] ?? ''))) args.push('-tag:v', 'hvc1');
    if (o.mute) args.push('-an');
    // (A font needs its file name and type: written again, since the source's tags are not copied.)
    if (fonts) { (o.keepFonts ?? []).forEach((idx, i) => { const fn = o.streams?.find((x) => x.index === idx)?.filename ?? `font${i}.ttf`; args.push(`-metadata:s:t:${i}`, `filename=${fn}`, `-metadata:s:t:${i}`, `mimetype=${/\.otf$/i.test(fn) ? 'application/vnd.ms-opentype' : 'application/x-truetype-font'}`); });
      const n0 = (o.keepFonts ?? []).length; (o.attach ?? []).forEach((f, i) => args.push('-attach', f.path, `-metadata:s:t:${n0 + i}`, `mimetype=${f.mime}`)); }
    // (None of the source's tags — its title, its encoder — and no chapters: the film's would run past the clip.)
    args.push('-map_metadata', '-1', '-map_chapters', '-1');
    if (soft) { if (o.softTitle) args.push('-metadata:s:s:0', `title=${o.softTitle}`); if (o.softLang) args.push('-metadata:s:s:0', `language=${o.softLang}`); args.push('-disposition:s:0', 'default'); }
    // (No negative times; every stream stops at the clip's length.)
    args.push('-avoid_negative_ts', 'make_zero', ...outSs, '-t', len);
    if (mp4) args.push('-movflags', '+faststart');
    return [...args, ...tail(out)];
  };
  const box: ClipBox = share ? 'mp4' : o.box === 'mkv' || (soft && o.softTrack !== undefined) ? 'mkv' : 'mp4';
  // (An MP4 copy of streams not known is followed by the same copy to MKV — not with a kept subtitle, whose MP4 track MKV cannot copy.)
  if (o.mode === 'fast') return box === 'mp4' && !share && !soft && mp4Holds(o.streams, 'fast', o.mute, false, o.keepAll ? undefined : aN) === undefined ? [build('mp4', []), build('mkv', [])] : [build(box, [])];
  // (Never made larger than the source; at most 1080 lines and square pixels to share.)
  const vf: string[] = []; const cap = share ? Math.min(1080, Number(o.res || 1080)) : o.res ? Number(o.res) : 0;
  // (Stretches left out: the words burnt in first, on the video's own clock; then the frames and sound of those
  // stretches dropped and the rest closed up.)
  const cutOut = o.kind === 'video' && o.remove?.length ? removeExpr(o.remove) : '';
  if (cutOut) { if (burn) vf.push(o.burnFilter!); vf.push(`select='not(${cutOut})'`, 'setpts=N/FRAME_RATE/TB'); }
  if (cap) vf.push(`scale=-2:'min(${cap},ih)'`); if (share) vf.push('setsar=1'); if (burn && !cutOut) vf.push(o.burnFilter!);
  const encCodec = share ? 'h264' : o.codec;
  const mbps = Math.round(Math.max(1.5, 14 - o.quality * 0.4) * (o.res === '480' ? 0.35 : o.res === '720' ? 0.6 : 1));
  const x264 = share ? ['-profile:v', 'high', '-level:v', '4.1'] : [];
  // (The encoders to try in turn: on a phone its own (MediaCodec, which most phones take only in NV12), then x264,
  // then ffmpeg's built-in MPEG-4 — one of them is always there.)
  const encoders = o.android
    ? [['-vf', [...vf, 'format=nv12'].join(','), '-c:v', encCodec === 'hevc' ? 'hevc_mediacodec' : 'h264_mediacodec', '-bitrate_mode', 'vbr', '-b:v', `${mbps}M`, '-g', '60'],
      ['-vf', [...vf, 'format=yuv420p'].join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(o.quality), ...x264, '-g', '60'],
      ['-vf', [...vf, 'format=yuv420p'].join(','), '-c:v', 'mpeg4', '-q:v', '3']]
    : [['-vf', [...vf, 'format=yuv420p'].join(','), '-c:v', encCodec === 'hevc' ? 'libx265' : 'libx264', '-preset', 'medium', '-crf', String(o.quality), ...(encCodec === 'hevc' ? [] : x264), '-g', '60']];
  return encoders.map((enc) => build(box, enc));
}
/** A path inside an ffmpeg filter's option (ass='…'): forward slashes, and the filter's own specials escaped — a
 *  Windows drive's colon (C\:/…), quotes, brackets, commas, semicolons. Pure (tests/clipargs.cjs: Windows paths, Arabic folders). */
export const escFilterPath = (p: string): string => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/,/g, '\\,').replace(/;/g, '\\;');
/** Cues moved by `by` seconds, those that end before the clip left out. */
export const shiftCues = (cues: Cue[], by: number): Cue[] => cues.map((c) => ({ ...c, start: c.start + by, end: c.end + by })).filter((c) => c.end > 0);
/** How the player draws a plain subtitle (cut.ts's CutJob style; player.ts subLookNow). The optional fields are the
 *  rest of the viewer's settings; left out, the page's look with the app's Latin face. */
export interface SubStyle { font: string; size: number; color: string; outline: string; outlineWidth: number; bold: boolean; italic: boolean; pos: number; background: string;
  /** The box's opacity, 0–1 (the player's «Background opacity»). */ bgOpacity?: number;
  /** The whole line's opacity 0.2–1 («Text opacity») and the box's colour; left out, opaque and black. */ opacity?: number; boxColor?: string;
  /** (REX) The text colour's and the outline colour's own opacity, 0–1 (times `opacity`); left out, solid. */ colorAlpha?: number; outlineAlpha?: number;
  /** Where the lines sit across, as seen on the picture (the page's right-to-left mirror already resolved). */ align?: 'left' | 'center' | 'right';
  /** mpv's sub-spacing (letter spacing, in its 720-line units); the page's line spacing has no ASS field. */ spacing?: number;
  /** Who draws the track in the player: the page's own lines (CSS; a loaded SRT/VTT) or mpv (the file's own text track). */ by?: 'page' | 'mpv';
  /** The picture's height on screen in CSS px: the page's sizes are pixels there (its font size clamped 15–84 px). */ viewH?: number;
  /** ASS size per CSS em of the font (fontCell): libass sizes a face by its OS/2 win ascent + descent, the page by its em. */ cell?: number;
  /** How a styled (ASS) track takes the style (subPrefs assMode): kept, resized, or in the viewer's look. */ assMode?: AssMode;
}
/** A second subtitle drawn with the main one (S9: the page's second line): its cues, its place, its size against the main. */
export interface SecondLook { cues: Cue[]; place: 'top' | 'above' | 'pos'; scale: number; /** Its own place ('pos'): 0 the top to 150, the page's top edge at that share of the picture (anime.css --sub2-pos, at most 95 %). */ pos?: number }
const bgr = (hex: string, alpha = '00') => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); return m ? `&H${alpha}${m[3]}${m[2]}${m[1]}&`.toUpperCase() : `&H${alpha}FFFFFF&`; };
const alphaOf = (opacity: number) => Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255).toString(16).padStart(2, '0').toUpperCase();
/** Inter's (the app's Latin face) win box per em — measured: libass at 143 draws Inter's 100-unit em. */
export const INTER_CELL = 1.43;
/** A TrueType/OpenType font's ASS size per em ((usWinAscent + usWinDescent) / unitsPerEm), or null when unread. */
export function fontCell(b: Uint8Array): number | null {
  if (b.length < 12) return null; const v = new DataView(b.buffer, b.byteOffset, b.byteLength); const n = v.getUint16(4); const at: Record<string, number> = {};
  for (let i = 0; i < n && 12 + i * 16 + 16 <= b.length; i++) { const o = 12 + i * 16; at[String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])] = v.getUint32(o + 8); }
  if (at.head === undefined || at['OS/2'] === undefined || at['OS/2'] + 78 > b.length || at.head + 20 > b.length) return null;
  const upm = v.getUint16(at.head + 18); const win = v.getUint16(at['OS/2'] + 74) + v.getUint16(at['OS/2'] + 76);
  return upm && win ? Math.round((win / upm) * 1000) / 1000 : null;
}
/** The fields of the plain lines' ASS styles for a picture h0 × w0, as the player shows them. The page (anime.css .kt-subs,
 *  .kt-cue): an em of 5.8 % of the picture's height × size (15–84 px on screen), the line's foot 5 % + the lift above the
 *  bottom, 4 % from each side, a stroke (none: 0.6 × width, half of it outside) or a glow and drop shadow (shadow) or a
 *  box (padding 1 × 8 px), bold or not (libass would make the page's 600 of a regular file a heavy false bold); its second line at the top (5 %) or right above. mpv (KtMpv.java,
 *  imp.rs: sub-font-size 32, sub-margin-y 12, of 720): sub-scale, sub-pos, sub-border-size, sub-shadow-offset 1.4, the
 *  box of sub-back-color, sub-align-x and sub-spacing. Pure (tests/sublook.cjs). */
export function plainLook(st: SubStyle, h0: number, w0 = Math.round((h0 * 16) / 9)) {
  const box = st.background === 'box'; const shadow = st.background === 'shadow'; const ow = Math.max(0, st.outlineWidth);
  const ax = st.align === 'left' ? 1 : st.align === 'right' ? 3 : 2; const r1 = (x: number) => Math.round(x * 10) / 10;
  const op = st.opacity ?? 1; const a01 = (v: number | undefined) => (v == null ? 1 : Math.max(0, Math.min(1, v)));
  const boxColour = bgr(st.boxColor || '#000000', alphaOf((st.bgOpacity ?? 0.6) * op)); const primary = bgr(st.color, alphaOf(op * a01(st.colorAlpha))); const edge = bgr(st.outline, alphaOf(op * a01(st.outlineAlpha)));
  /** The second line's text: the page draws it at .92 of the line's opacity (anime.css .kt-cue2). */ const primary2 = bgr(st.color, alphaOf(0.92 * op * a01(st.colorAlpha)));
  if (st.by === 'mpv') {
    const u = h0 / 720; const pos = Math.max(0, Math.min(150, st.pos));
    return { size: r1(32 * u * Math.min(4, Math.max(0.4, st.size / 100))), bold: st.bold ? -1 : 0, outline: r1(ow * u), shadow: shadow ? r1(1.4 * u) : 0, blur: 0,
      borderStyle: box ? 3 : 1, primary, outlineColour: box ? boxColour : edge, back: '&H80000000&', alignment: ax, marginX: Math.round(25 * u),
      marginV: Math.max(0, Math.round(h0 - (h0 - 12 * u) * (pos / 100))), topMarginV: Math.round(12 * u), spacing: r1(Math.max(-10, Math.min(10, st.spacing ?? 0)) * u), primary2, second: (sc: number) => r1(32 * u * Math.min(4, Math.max(0.4, st.size / 100)) * sc) };
  }
  // (Screen pixels to the picture's: by the picture's height on screen when known, else as if it were 720 tall.)
  const px = st.viewH && st.viewH > 0 ? h0 / st.viewH : h0 / 720; const k = st.size / 100;
  const em = st.viewH && st.viewH > 0 ? Math.min(84, Math.max(15, st.viewH * 0.058 * k)) * px : h0 * 0.058 * k;
  const em2 = (sc: number) => (st.viewH && st.viewH > 0 ? Math.min(96, Math.max(11, st.viewH * 0.058 * k * sc)) * px : h0 * 0.058 * k * sc);
  const cell = st.cell && st.cell > 0.5 && st.cell < 4 ? st.cell : INTER_CELL;
  return { size: r1(em * cell), bold: st.bold ? -1 : 0, outline: r1(box ? 4 * px : shadow ? ow * px * 0.5 : ow * px * 0.3), shadow: shadow ? r1(2 * px) : 0, blur: shadow ? r1(ow * px * 0.5) : 0,
    borderStyle: box ? 3 : 1, primary, outlineColour: box ? boxColour : edge, back: '&H33000000&', alignment: ax, marginX: Math.round(w0 * 0.04),
    marginV: Math.round(h0 * (0.05 + Math.max(0, 100 - st.pos) / 100)), topMarginV: Math.round(h0 * 0.05), spacing: 0, primary2, second: (sc: number) => r1(em2(sc) * cell) };
}
/** The player's look as libass's force_style (a burnt SRT/VTT). */
export function forceStyle(st: SubStyle, h0: number, w0?: number): string {
  const L = plainLook(st, h0, w0);
  return [st.font ? `FontName=${st.font.replace(/[,:']/g, '')}` : '', `FontSize=${L.size}`, `PrimaryColour=${L.primary}`, `OutlineColour=${L.outlineColour}`, `BackColour=${L.back}`, `Outline=${L.outline}`, `Shadow=${L.shadow}`, `BorderStyle=${L.borderStyle}`, `Bold=${L.bold}`, `Italic=${st.italic ? -1 : 0}`, `Spacing=${L.spacing}`, `Alignment=${L.alignment}`, `MarginL=${L.marginX}`, `MarginR=${L.marginX}`, `MarginV=${L.marginV}`].filter(Boolean).join(',');
}
/** A plain subtitle as ASS in the player's look (its font, size, colours, outline or box, place, alignment), for a
 *  track burnt in or kept in the clip; `second`, the second line shown with it (the page's), drawn as the player does. */
export function cuesToStyledAss(cues: Cue[], st: SubStyle, h0: number, o: { w0?: number; second?: SecondLook } = {}): string {
  const f = (s: number) => { s = Math.max(0, s); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return `${hh}:${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`; };
  const w0 = o.w0 && o.w0 > 0 ? o.w0 : Math.round((h0 * 16) / 9); const L = plainLook(st, h0, w0); const font = (st.font || 'sans-serif').replace(/,/g, ' ');
  const row = (name: string, size: number, align: number, mv: number, primary = L.primary) => `Style: ${name},${font},${size},${primary},&H000000FF&,${L.outlineColour},${L.back},${L.bold},${st.italic ? -1 : 0},0,0,100,100,${L.spacing},0,${L.borderStyle},${L.outline},${L.shadow},${align},${L.marginX},${L.marginX},${mv},-1`;
  const sec = o.second?.cues.length ? o.second : null;
  const styles = [row('Default', L.size, L.alignment, L.marginV), row('Top', L.size, L.alignment + 6, L.topMarginV)];
  // (Its own place: the top row with its top edge that share down the picture, as the page puts .kt-subs.top.)
  if (sec) { const high = sec.place !== 'above'; const mv = sec.place === 'pos' ? Math.round(h0 * Math.min(0.95, Math.max(0, (sec.pos ?? 10) / 100))) : high ? L.topMarginV : L.marginV;
    styles.push(row('Second', L.second(sec.scale), high ? L.alignment + 6 : L.alignment, mv, L.primary2)); }
  const pre = L.blur ? `{\\blur${L.blur}}` : '';
  const text = (s: string) => s.replace(/\r/g, '').replace(/<\/?(b|i|u)>/gi, (m0) => ({ '<b>': '{\\b1}', '</b>': '{\\b0}', '<i>': '{\\i1}', '</i>': '{\\i0}', '<u>': '{\\u1}', '</u>': '{\\u0}' } as Record<string, string>)[m0.toLowerCase()] ?? '').replace(/<[^>]+>/g, '').replace(/\n/g, '\\N');
  // (With a second line the page puts all the main lines in the bottom box. Its lines come after the main ones: libass
  // moves a later line clear of an earlier one, so «above» stacks it over the main line as the page does.)
  const dial = (c: Cue, style: string) => `Dialogue: 0,${f(c.start)},${f(c.end)},${style},,0,0,0,,${pre}${text(c.text)}`;
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${w0}`, `PlayResY: ${h0}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding', ...styles, '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...cues.map((c) => dial(c, c.top && !sec ? 'Top' : 'Default')), ...(sec ? sec.cues.map((c) => dial(c, 'Second')) : []), ''].join('\n');
}
/** A styled (ASS) subtitle as the player shows it with the viewer's style (assStyle.ts stylePatches, the page's model of
 *  mpv's sub-ass-override): 'no' — as it is; 'scale' — the dialogue styles resized and moved; 'force' — the dialogue in
 *  the viewer's size, colours, outline or box, bold, italic and alignment. Signs and typesetting are never touched. */
export function assInStyle(text: string, st: SubStyle): string {
  const mode = st.assMode ?? 'no'; if (mode === 'no') return text;
  const rs: ReaderStyle = { size: st.size, pos: st.pos, color: st.color, outline: st.outline, outlineWidth: st.outlineWidth, background: st.background === 'box' || st.background === 'shadow' ? st.background : 'none', bgOpacity: st.bgOpacity ?? 0.6, bold: st.bold, italic: st.italic, font: '', align: st.align, opacity: st.opacity, boxColor: st.boxColor, colorAlpha: st.colorAlpha, outlineAlpha: st.outlineAlpha };
  const patches = stylePatches(readAssHead(text), rs, mode); if (!Object.keys(patches).length) return text;
  // (libass holds a colour as 0xRRGGBBAA; a style line as &HAABBGGRR.)
  const colour = (n: number) => { const x = (n >>> 0).toString(16).padStart(8, '0').toUpperCase(); return `&H${x.slice(6, 8)}${x.slice(4, 6)}${x.slice(2, 4)}${x.slice(0, 2)}`; };
  const cols: Record<string, string> = { FontName: 'fontname', FontSize: 'fontsize', PrimaryColour: 'primarycolour', OutlineColour: 'outlinecolour', BackColour: 'backcolour', Bold: 'bold', Italic: 'italic', BorderStyle: 'borderstyle', Outline: 'outline', Shadow: 'shadow', MarginV: 'marginv', Alignment: 'alignment' };
  let section = ''; let fmt: string[] = ['name', 'fontname', 'fontsize', 'primarycolour', 'secondarycolour', 'outlinecolour', 'backcolour', 'bold', 'italic', 'underline', 'strikeout', 'scalex', 'scaley', 'spacing', 'angle', 'borderstyle', 'outline', 'shadow', 'alignment', 'marginl', 'marginr', 'marginv', 'encoding'];
  return text.split(/\r?\n/).map((line) => {
    const t0 = line.trim(); const s = /^\[(.+)\]$/.exec(t0); if (s) { section = s[1].toLowerCase(); return line; }
    if (!/styles/.test(section)) return line;
    if (/^Format:/i.test(t0)) { fmt = t0.slice(7).split(',').map((x) => x.trim().toLowerCase()); return line; }
    if (!/^Style:/i.test(t0)) return line;
    const v = t0.slice(6).split(','); const p = patches[(v[fmt.indexOf('name')] ?? '').trim()]; if (!p) return line;
    for (const [k, val] of Object.entries(p) as [keyof StylePatch, string | number][]) { const i = fmt.indexOf(cols[k]); if (i >= 0 && i < v.length) v[i] = /Colour$/.test(k) ? colour(val as number) : String(val); }
    return 'Style: ' + v.map((x) => x.trim()).join(',');
  }).join('\n');
}

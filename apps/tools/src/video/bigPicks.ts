// The few big choices of a video page: Best, 4K, 1440p, 1080p, 720p, a small file, sound only — only those the page has,
// each with the very streams it fetches (src/downloads/formatPick.ts), its size, and whether this device plays it well.
// Pure (tests/videopicks.cjs compares the streams with what yt-dlp itself takes).
import { pickAudio, pickVideo, shortSide, videoPlan, weigh, type DeviceVideo, type Picked, type Stream } from '../downloads/formatPick';
import { AUDIO_FORMATS, type AudioFormat, type VideoOptions } from '../downloads/videoArgs';
import type { VideoInfo } from './ytdlp';

export interface Size { bytes: number; about: boolean }
export interface Big {
  key: 'best' | 'h' | 'least' | 'audio';
  /** The usual size it stands for (2160, 1080…; what is kept as the reader's wish) and the page's own height for it (a film's 804). */
  std: number; height: number;
  /** Its name: «2160p60», by the picture's class: a wide film of 1920 × 804 is a 1080p one. */
  label: string; dims: string; fps?: number; codec: string; hdr: boolean; plays: boolean; picked: Picked; size: Size | null;
}
const STD = [4320, 2160, 1440, 1080, 720, 480, 360, 240, 144];
/** The ones shown at once; the others stand under «More». */
const FRONT = new Set([2160, 1440, 1080, 720]);

/** A picture's class, as sites name it: a wide film cut to 804 lines is still 1920 across, «1080p». */
export function classOf(s: Pick<Stream, 'w' | 'h'> | undefined): number {
  const min = shortSide(s); const short = Number.isFinite(min) ? min : 0; const long = Math.max(s?.w ?? 0, s?.h ?? 0); if (!short || !s?.w || !s.h) return short;
  const wide = Math.round(long * 9 / 16); const near = STD.find((x) => Math.abs(x - wide) <= x * 0.03);
  return s.w > s.h && wide > short && near ? near : short;
}
export const classLabel = (p: Picked | null | undefined): string => { const c = classOf(p?.video) || p?.height || 0; return c ? `${c}p${p?.fps && p.fps > 30 ? Math.round(p.fps) : ''}` : ''; };
const FAMILY: [string, keyof DeviceVideo, RegExp][] = [['AV1', 'av1', /^av0?1/i], ['VP9', 'vp9', /^vp0?9/i], ['H.265', 'hevc', /^([hx]265|he?vc?|hvc)/i], ['H.264', 'h264', /^([hx]264|avc)/i]];
const SOUND: [string, RegExp][] = [['AAC', /^(mp4a|aac)/i], ['Opus', /^opus/i], ['Vorbis', /^(vorbis|ogg)/i], ['MP3', /^mp3/i], ['FLAC', /^flac/i], ['AC-3', /^(e-?)?ac-?3/i]];
export const codecOf = (s: Stream | undefined): string => FAMILY.find(([, , re]) => re.test(s?.v ?? ''))?.[0] ?? '';
export const soundOf = (s: Stream | undefined): string => SOUND.find(([, re]) => re.test(s?.a ?? ''))?.[0] ?? '';
export const isHdr = (s: Stream | undefined): boolean => /HDR|HLG|DV/i.test(s?.hdr ?? '');
/** Whether this device's hardware shows a stream (up to 1080p anything shows without it; not known: yes). */
export function playsWell(s: Stream | undefined, device: DeviceVideo | null): boolean {
  const side = Math.max(s?.w ?? 0, s?.h ?? 0); if (!s || !device || side <= 1920) return true;
  const f = FAMILY.find(([, , re]) => re.test(s.v ?? ''))?.[1]; return !f || (device[f] ?? 0) >= side;
}
/** What a choice takes, with its size. */
export const planned = (o: VideoOptions, i: Pick<VideoInfo, 'streams' | 'sortBy'>, device: DeviceVideo | null): Picked | null => {
  if (!i.streams?.length) return null;
  if (o.mode === 'audio') { const a = pickAudio(i.streams, o.audio, i.sortBy); return a ? { audio: a, height: 0 } : null; }
  return pickVideo(i.streams, videoPlan(o, device), i.sortBy);
};

/** The usual sizes a page has a picture for: each with the page's own height for it. */
export function sizesOf(i: Pick<VideoInfo, 'streams'>): { std: number; height: number }[] {
  const seen = new Map<number, { cls: number; height: number }>();
  for (const s of i.streams ?? []) { if (!s.v || s.v === 'none') continue; const cls = classOf(s); if (!cls) continue; const std = [...STD].reverse().find((x) => cls <= x * 1.03) ?? 4320; const had = seen.get(std); if (!had || cls > had.cls) seen.set(std, { cls, height: shortSide(s) }); }
  return [...seen].map(([std, x]) => ({ std, height: x.height })).sort((a, b) => b.std - a.std);
}

export interface BigPicks { front: Big[]; /** The other sizes (8K, 480p and below). */ more: Big[] }
export function bigPicks(i: VideoInfo, o: VideoOptions, device: DeviceVideo | null): BigPicks {
  const as = (key: Big['key'], std: number, height: number, opts: VideoOptions): Big | null => {
    const picked = planned(opts, i, device); if (!picked || (key !== 'audio' && !picked.video)) return null; const s = picked.video;
    return { key, std, height, label: classLabel(picked), dims: s?.w && s.h ? `${s.w} × ${s.h}` : '', fps: picked.fps, codec: key === 'audio' ? soundOf(picked.audio ?? picked.video) : codecOf(s), hdr: isHdr(s), plays: playsWell(s, device), picked, size: key === 'audio' ? soundSize(opts, picked, i.duration) : weigh(picked, i.duration) };
  };
  const v = { ...o, mode: 'video' as const, least: false }; const front: Big[] = []; const more: Big[] = [];
  const best = as('best', 0, 0, { ...v, height: 0 }); if (best) front.push(best);
  const same = (a: Big | null, b: Big) => !!a && a.picked.video?.id === b.picked.video?.id;
  for (const { std, height } of sizesOf(i)) { const b = as('h', std, height, { ...v, height }); if (!b || same(best, b) || (best && classOf(best.picked.video) === classOf(b.picked.video))) continue; (FRONT.has(std) ? front : more).push(b); }
  // (A small file is worth a row only when it is smaller than everything above it.)
  const small = sizesOf(i).filter((x) => x.std <= 480)[0] ?? null; const least = small && as('least', 480, small.height, { ...v, height: small.height, fps60: false, least: true });
  if (least && !front.some((b) => same(least, b))) front.push(least);
  const audio = as('audio', 0, 0, { ...o, mode: 'audio' }); if (audio) front.push(audio);
  return { front, more };
}
/** Which of them a kept wish means on this page: the wished size, else the next one below it, else the best. */
export function matching(p: BigPicks, o: VideoOptions): Big | null {
  const all = [...p.front, ...p.more]; const by = (k: Big['key']) => all.find((b) => b.key === k) ?? null;
  if (o.mode === 'audio') return by('audio') ?? by('best'); if (o.least) return by('least') ?? by('best'); if (!o.height) return by('best');
  const best = by('best'); if (best && classOf(best.picked.video) <= o.height * 1.03) return best;
  return all.filter((b) => b.key === 'h' && b.std <= o.height).sort((a, b) => b.std - a.std)[0] ?? all.filter((b) => b.key === 'h').sort((a, b) => a.std - b.std)[0] ?? best;
}

/* ---------- sound ---------- */
const kbps = (o: VideoOptions, a: Stream | undefined): number => (o.audio === 'mp3' ? (o.mp3Rate === 'vbr' ? 245 : Number(o.mp3Rate)) : o.audio === 'flac' ? 0.65 * 2 * 16 * (a?.asr ?? 48000) / 1000 : o.audio === 'wav' ? 2 * 16 * (a?.asr ?? 48000) / 1000 : 0);
/** What a sound file weighs: the stream's own size as it is, bitrate × length once converted. */
export function soundSize(o: VideoOptions, p: Picked | null, seconds?: number): Size | null {
  const a = p?.audio ?? p?.video; const k = kbps(o, a); const alone = !!p?.audio && !!a?.a && (!a.v || a.v === 'none');
  const asIs = o.audio === 'original' || (o.audio === 'm4a' && soundOf(a) === 'AAC') || (o.audio === 'opus' && soundOf(a) === 'Opus');
  if (asIs) return alone ? weigh(p, seconds) : seconds && a?.abr ? { bytes: Math.round(a.abr * 125 * seconds), about: true } : null;
  const rate = k || (o.audio === 'opus' || o.audio === 'm4a' ? 128 : 0); return rate && seconds ? { bytes: Math.round(rate * 125 * seconds), about: true } : null;
}
export function soundPicks(i: VideoInfo, o: VideoOptions): { format: AudioFormat; size: Size | null; asIs: boolean; codec: string }[] {
  return AUDIO_FORMATS.map((format) => { const x = { ...o, mode: 'audio' as const, audio: format }; const p = planned(x, i, null); const c = soundOf(p?.audio ?? p?.video); return { format, size: soundSize(x, p, i.duration), asIs: format === 'original' || (format === 'm4a' && c === 'AAC') || (format === 'opus' && c === 'Opus'), codec: c }; });
}

/* ---------- a list's size, from its length alone ---------- */
const TYPICAL: [number, number][] = [[2160, 13000], [1440, 7000], [1080, 2800], [720, 1500], [480, 750], [0, 450]];
/** About what `seconds` of a list weigh at the wished size (its pages are not read one by one for this). */
export function guess(o: VideoOptions, seconds: number): number {
  const rate = o.mode === 'audio' ? kbps(o, undefined) || 130 : o.least ? 550 : (TYPICAL.find(([h]) => (o.height || 1080) >= h)?.[1] ?? 450) + 130;
  return Math.round(rate * 125 * seconds);
}

// What a choice takes from the page that was read: the picture's true size and the file's, for the sheet and the task
// (the same plan the arguments are written from — src/downloads/formatPick.ts — with this device's decoders).
import { pickAudio, pickVideo, videoPlan, type CodecFamily, type DeviceVideo, type Picked, type Stream } from '../downloads/formatPick';
import type { VideoOptions } from '../downloads/videoArgs';
import { deviceKnown } from './device';
import type { VideoInfo } from './ytdlp';

/** The streams a choice takes (null: the page did not say what it has). */
export function pickFor(o: VideoOptions, i: VideoInfo): Picked | null {
  if (!i.streams?.length) return null;
  if (o.mode === 'audio') { const a = pickAudio(i.streams, o.audio, i.sortBy); return a ? { audio: a, height: 0, ...(a.size ?? a.about ? { size: a.size ?? a.about } : {}) } : null; }
  return pickVideo(i.streams, videoPlan(o, deviceKnown()), i.sortBy);
}
const FAMILY: [CodecFamily, RegExp][] = [['av1', /^av0?1/i], ['vp9', /^vp0?9/i], ['hevc', /^([hx]265|he?vc?|hvc)/i], ['h264', /^([hx]264|avc)/i]];
/** H.264: what every phone, television and browser plays. */
export const everywhere = (s: Stream | undefined): boolean => FAMILY[3][1].test(s?.v ?? '');
/** Whether this device's hardware shows a stream (a size anything shows without it is always yes; a computer: always yes). */
export function plays(s: Stream | undefined, device: DeviceVideo | null = deviceKnown()): boolean {
  const side = Math.max(s?.w ?? 0, s?.h ?? 0); if (!s || !device || side <= 1920) return true;
  const f = FAMILY.find(([, re]) => re.test(s.v ?? ''))?.[0]; return !f || (device[f] ?? 0) >= side;
}
/** «2160p60»: a picture's size as the sites write it. */
export const sizeName = (p: Picked | null, digits: (s: string) => string = String): string => (p?.height ? digits(`${p.height}`) + 'p' + (p.fps && p.fps > 30 ? digits(String(Math.round(p.fps))) : '') : '');

// The engine a source plays on: mpv (Android, the mpv pack) or the web view's own <video>; the element made for it,
// and mpv's options from the player's settings (the decoder, buffering — buffer.ts —, the reader's own mpv.conf last).
// Which engine a source gets is engineRule.ts's (views/player.ts asks it).
import { getSettings } from '../settings';
import { h } from '../ui/dom';
import { memoryOf, type PlayerPrefs } from './prefs';
import { mpvVideo, type MpvControl } from './mpv';
import { clampBuffer, mpvBufferOptions } from './buffer';
import type { PlayerSource } from './source';

/** Two-letter language codes and the three-letter ones files often carry (mpv matches either). */
export const ISO3: Record<string, string> = { ar: 'ara', en: 'eng', ja: 'jpn', fr: 'fre,fra', de: 'ger,deu', es: 'spa', it: 'ita', pt: 'por', ru: 'rus', zh: 'chi,zho', ko: 'kor', tr: 'tur', fa: 'per,fas', ur: 'urd', hi: 'hin', id: 'ind', ms: 'may,msa', th: 'tha', vi: 'vie', nl: 'dut,nld', pl: 'pol', uk: 'ukr', sv: 'swe', he: 'heb' };
/** Languages as mpv's list: each code and its three-letter forms. */
export const mpvLangs = (ls: string[]): string => ls.flatMap((l) => [l, ISO3[l] ?? '']).filter(Boolean).join(',');
/** The decoder's choices as mpv's options. */
export const mpvExtra = (P: PlayerPrefs): Record<string, string> => {
  // (hw: MediaCodec through the GPU (copy) — the safe path; direct: MediaCodec straight to the surface with the «embed» vo (no subtitles drawn by mpv, the fastest on weak phones); sw: software.)
  const o: Record<string, string> = { hwdec: P.hwdec === 'sw' ? 'no' : P.hwdec === 'direct' ? 'mediacodec' : 'mediacodec-copy', deband: P.deband ? 'yes' : 'no', 'audio-channels': P.audioChannels === 'stereo' ? 'stereo' : 'auto-safe', vo: P.hwdec === 'direct' ? 'mediacodec_embed' : P.gpuNext ? 'gpu-next' : 'gpu', 'volume-max': '200' };
  // (The reader's own mpv.conf lines, «key=value», last — they win over the choices above; comments and blanks skipped.)
  for (const line of (P.mpvConf ?? '').split('\n')) { const l = line.trim(); if (!l || l.startsWith('#')) continue; const i = l.indexOf('='); if (i <= 0) { o[l] = 'yes'; continue; } o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  return o;
};
export const nativePlatformIs = (p: string): boolean => { const c = (window as unknown as { Capacitor?: { getPlatform?(): string } }).Capacitor; const k = (window as unknown as { kurokawaTools?: unknown }).kurokawaTools; return p === 'desktop' ? !!k : p === 'web' ? !k && (!c || c.getPlatform?.() === 'web') : c?.getPlatform?.() === p; };

/** The element the player drives: mpv's stand-in for a <video> (mpv.ts), or the web view's own. */
export function makeVideo(src: PlayerSource, P: PlayerPrefs, key: string): { video: HTMLVideoElement; mpv: MpvControl | null } {
  // (mpv when it is here — every codec, the file's own subtitles —, else the web view's <video>; the player is the same.)
  const slang = mpvLangs(getSettings().subLangs ?? []);
  const video = (src.engine === 'mpv' ? mpvVideo(src.localPath ?? src.url, { start: src.startAt ? src.startAt : memoryOf(key)?.pos && P.resume === 'always' ? memoryOf(key)!.pos : 0, slang, alang: mpvLangs(P.audioLangs), speed: P.defaultSpeed, headers: src.headers, extra: { ...mpvBufferOptions(clampBuffer(getSettings().playerBuffer, 'phone', (navigator as Navigator & { deviceMemory?: number }).deviceMemory)), ...mpvExtra(P) } }) : h('video', { playsinline: true, preload: 'auto', class: 'kt-video', crossorigin: 'anonymous' })) as HTMLVideoElement;
  return { video, mpv: (video as HTMLVideoElement & { _mpv?: MpvControl })._mpv ?? null };
}

// The engine a source plays on: mpv (Android, the mpv pack) or the web view's own <video>; the element made for it,
// and mpv's options from the player's settings (the decoder, buffering — buffer.ts —, the reader's own mpv.conf last).
// Which engine a source gets is engineRule.ts's (views/player.ts asks it).
import { mpvLangList } from './langPrefs';
import { getSettings } from '../settings';
import { h } from '../ui/dom';
import { memoryOf, type PlayerPrefs } from './prefs';
import { mpvVideo, type MpvControl } from './mpv';
import { clampBuffer, mpvBufferOptions } from './buffer';
import { mpvDecoding, openOptionsOnly, highBitrate } from './mpvOptions';
import type { PlayerSource } from './source';

/** Two-letter language codes and the three-letter ones files often carry (mpv matches either). */
export const ISO3: Record<string, string> = { ar: 'ara', en: 'eng', ja: 'jpn', fr: 'fre,fra', de: 'ger,deu', es: 'spa', it: 'ita', pt: 'por', ru: 'rus', zh: 'chi,zho', ko: 'kor', tr: 'tur', fa: 'per,fas', ur: 'urd', hi: 'hin', id: 'ind', ms: 'may,msa', th: 'tha', vi: 'vie', nl: 'dut,nld', pl: 'pol', uk: 'ukr', sv: 'swe', he: 'heb' };
/** Languages as mpv's list: each code and its three-letter forms. */
/** mpv's slang/alang: each language with its three-letter forms, in the reader's order (langPrefs.ts). */
export const mpvLangs = (ls: string[]): string => mpvLangList(ls).join(',');
/** The decoder's choices as mpv's options (mpvOptions.ts: the decoding settings, checked), the sound's, and the
 *  reader's own mpv.conf last. `softwareOnce`: this open decodes in software (a decode failure's retry). */
export const mpvExtra = (P: PlayerPrefs, opt: { softwareOnce?: boolean } = {}): Record<string, string> => {
  // (A computer's mpv — the shell's, mpvwin.rs — takes the computer's decoding choices.)
  const desk = typeof window !== 'undefined' && !!(window as unknown as { kurokawaTools?: unknown }).kurokawaTools;
  const o: Record<string, string> = { ...mpvDecoding(desk ? 'pc' : 'android', P, opt), 'audio-channels': P.audioChannels === 'stereo' ? 'stereo' : 'auto-safe', 'volume-max': '200',
    // (PLY2) Plain subtitles belong to the picture: mpv's default (sub-use-margins=yes) puts them in the black bars —
    // on an upright phone the bottom of the screen, under the controls. The user's Position as sub-pos (100 = bottom).
    'sub-use-margins': 'no', 'sub-ass-force-margins': 'no', 'sub-pos': String(Math.max(0, Math.min(150, Math.round(P.subPos ?? 100)))) };
  // (The reader's own mpv.conf lines, «key=value», last — they win over the choices above; comments and blanks skipped.)
  // (Only names the phone's mpv takes at open — mpvOptions.ts MPV_OPEN_OPTIONS —: any other is dropped here, not sent.)
  for (const line of (P.mpvConf ?? '').split('\n')) { const l = line.trim(); if (!l || l.startsWith('#')) continue; const i = l.indexOf('='); if (i <= 0) { o[l] = 'yes'; continue; } o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  // (A computer's mpv also takes the timing to the screen's rate, «video-sync» — the phone sets its screen's mode instead.)
  return desk && o['video-sync'] ? { ...openOptionsOnly(o), 'video-sync': o['video-sync'] } : openOptionsOnly(o);
};
export const nativePlatformIs = (p: string): boolean => { const c = (window as unknown as { Capacitor?: { getPlatform?(): string } }).Capacitor; const k = (window as unknown as { kurokawaTools?: unknown }).kurokawaTools; return p === 'desktop' ? !!k : p === 'web' ? !k && (!c || c.getPlatform?.() === 'web') : c?.getPlatform?.() === p; };

/** The element the player drives: mpv's stand-in for a <video> (mpv.ts), or the web view's own. */
export function makeVideo(src: PlayerSource, P: PlayerPrefs, key: string, before?: () => Promise<Record<string, string>>): { video: HTMLVideoElement; mpv: MpvControl | null } {
  // (mpv when it is here — every codec, the file's own subtitles —, else the web view's <video>; the player is the same.)
  const slang = mpvLangs(getSettings().subLangs ?? []);
  const video = (src.engine === 'mpv' ? mpvVideo(src.localPath ?? src.url, { start: src.startAt ? src.startAt : memoryOf(key)?.pos && P.resume === 'always' ? memoryOf(key)!.pos : 0, slang, alang: mpvLangs(P.audioLangs), speed: P.defaultSpeed, headers: src.headers, extra: { ...(memoryOf(key)?.subsHidden ? { sid: 'no' } : {}), ...mpvBufferOptions(clampBuffer(getSettings().playerBuffer, 'phone', (navigator as Navigator & { deviceMemory?: number }).deviceMemory)), ...mpvExtra(P, { softwareOnce: !!src.softwareDecode }) }, matchRefresh: !!P.matchRefresh, conf: P.mpvConf, before, highBitrate: highBitrate({ size: src.task?.files.find((f) => f.index === (src.fileIndex ?? 0))?.size, title: src.name }) }) : h('video', { playsinline: true, preload: 'auto', class: 'kt-video', crossorigin: 'anonymous' })) as HTMLVideoElement;
  return { video, mpv: (video as HTMLVideoElement & { _mpv?: MpvControl })._mpv ?? null };
}

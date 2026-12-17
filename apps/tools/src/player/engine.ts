// The engine a source plays on: mpv (Android: in the APK; Windows: with the program) or, in a shell without it, the web view's own <video>; the element made for it,
// and mpv's options from the player's settings (the decoder, buffering — buffer.ts —, the reader's own mpv.conf last).
// Which engine a source gets is views/player.ts's: mpv where the shell has it, else (dev shells, tests) the web view.
import { mpvLangList } from './langPrefs';
import { mpvChannels } from './audioChannels';
import { phoneVolumeMax } from './audioPreset';
import { getSettings } from '../settings';
import { h } from '../ui/dom';
import type { PlayerPrefs, VideoMemory } from './prefs';
import { mpvStart } from './nextRules';
import { mpvVideo, type MpvControl, type PcOpen } from './mpv';
import { clampBuffer, mpvBufferOptions } from './buffer';
import { mpvDecoding, openOptionsOnly, highBitrate, pcVideo } from './mpvOptions';
import { mpvSubProps } from './assStyle';
import { phoneRows } from './subStyle';
import { secondRows } from './secondSub';
import { subPrefs } from './subPrefs';
import { svpFor } from './svpRule';
import { cleanSubFps, subtitleFpsToMpvValue } from './subFps';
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
  const o: Record<string, string> = { ...mpvDecoding(desk ? 'pc' : 'android', P, opt), 'audio-channels': mpvChannels(P.audioChannels), 'volume-max': desk ? '600' : String(phoneVolumeMax(P.volumeBoost)),
    // (PLY2) Plain subtitles belong to the picture: mpv's default (sub-use-margins=yes) puts them in the black bars —
    // on an upright phone the bottom of the screen, under the controls. The user's Position as sub-pos (100 = bottom).
    'sub-use-margins': 'no', 'sub-ass-force-margins': 'no',
    // (The subtitle file's frame rate — subFps.ts —; «auto» is set once the video's rate is known, subtitles.ts.)
    'sub-fps': String(subtitleFpsToMpvValue(cleanSubFps(P.subFps), null)) };
  // (A1: the phone's subtitle style before the file loads — the same rows written live, subtitles.ts applySubStyle.)
  if (!desk) for (const [k, v] of phoneStyleRows(P)) o[k] = typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
  else { o['sub-pos'] = String(Math.max(0, Math.min(150, Math.round(P.subPos ?? 100)))); o['sub-ass-override'] = subPrefs().assMode; o['sub-codepage'] = (P.subCodepage ?? '').trim() || 'auto'; }
  // (The reader's own mpv.conf lines, «key=value», last — they win over the choices above; comments and blanks skipped.)
  // (Only names the phone's mpv takes at open — mpvOptions.ts MPV_OPEN_OPTIONS —: any other is dropped here, not sent.)
  for (const line of (P.mpvConf ?? '').split('\n')) { const l = line.trim(); if (!l || l.startsWith('#')) continue; const i = l.indexOf('='); if (i <= 0) { o[l] = 'yes'; continue; } o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  // (A computer's mpv also takes the timing to the screen's rate, «video-sync» — the phone sets its screen's mode instead —
  // and the reader's subtitle encoding, of the phone's style rows the only one a computer's page does not draw itself.)
  return desk ? { ...openOptionsOnly(o, false), ...(o['video-sync'] ? { 'video-sync': o['video-sync'] } : {}), 'sub-codepage': o['sub-codepage'] } : openOptionsOnly(o, true);
};
/** (The phone's mpv) what it is made with — its profile and Vulkan —, read once when mpv starts (KtMpv.ensure; not
 *  mpv options of a file); only what differs from the start of before. */
export function phoneStart(P: Pick<PlayerPrefs, 'mpvProfile' | 'vulkan'>): Record<string, string> {
  if (typeof window !== 'undefined' && (window as unknown as { kurokawaTools?: unknown }).kurokawaTools) return {};
  return { ...(P.mpvProfile && P.mpvProfile !== 'fast' ? { 'kt-profile': P.mpvProfile } : {}), ...(P.vulkan ? { 'kt-vulkan': 'true' } : {}) };
}
/** (A1) The phone's subtitle style as mpv's rows: the shared look (assStyle.ts) and the phone's own (subStyle.ts). */
export function phoneStyleRows(P: PlayerPrefs, o: { sdh?: boolean; assScale?: number | null } = {}): [string, string | number | boolean][] {
  const sp = subPrefs();
  return [
    ...mpvSubProps({ size: P.subSize, pos: P.subPos, color: P.subColor, outline: P.subOutline, outlineWidth: P.subOutlineWidth, background: P.subBackground, bgOpacity: P.subBgOpacity / 100, bold: P.subBold, italic: P.subItalic, font: '', align: sp.align, opacity: (P.subOpacity ?? 100) / 100, boxColor: P.subBoxColor, colorAlpha: (P.subColorAlpha ?? 255) / 255, outlineAlpha: (P.subOutlineAlpha ?? 255) / 255, shadow: P.subShadow, justify: sp.justify, scaleByWindow: sp.scaleByWindow }, sp.assMode, { sdh: !!o.sdh, assScale: o.assScale }),
    ...phoneRows({ subPos: P.subPos, subForceLtr: !!P.subForceLtr, subCodepage: P.subCodepage ?? '', align: sp.align, spacing: sp.spacing }),
    ...secondRows(sp.second, P.subPos, P.subSize),
  ];
}
export const nativePlatformIs = (p: string): boolean => { const c = (window as unknown as { Capacitor?: { getPlatform?(): string } }).Capacitor; const k = (window as unknown as { kurokawaTools?: unknown }).kurokawaTools; return p === 'desktop' ? !!k : p === 'web' ? !k && (!c || c.getPlatform?.() === 'web') : c?.getPlatform?.() === p; };

/** (A computer's shell) HDR, RTX and the flip mode (Windows only for the last ones); none on the phone. */
export function pcOpen(P: PlayerPrefs, anime = false): PcOpen | undefined {
  const k = (window as unknown as { kurokawaTools?: { os?: string } }).kurokawaTools; if (!k) return undefined;
  const windows = /^win/.test(k.os ?? ''); const v = pcVideo(P, windows); const dev = (P.audioDevice ?? '').trim();
  // (The chosen output from the start; checked against mpv's list once loaded — mpvAudioOut.ts —, the system's when gone.)
  const line = dev && !/[\r\n]/.test(dev) ? `audio-device=${dev}` : null;
  const sh = P.shaders ?? {}; const anyShader = !!P.anime4k || Object.values(sh).some((x) => x?.on);
  const shaderPlan = anyShader ? async () => { const st = (await (await import('../packs')).status().catch(() => null)) as { shaders?: { version: string | null; dir?: string } } | null; const dir = st?.shaders?.version ? st.shaders.dir : null; if (!dir) return null;
    return (await import('./shaderCatalog')).shaderPlan(dir, { anime4k: !!P.anime4k, anime4kMode: P.anime4kMode ?? 'A', anime4kTier: P.anime4kTier ?? 'hq', hdrTone: P.hdrTone, hdrGamut: P.hdrGamut, anime4kAnimeOnly: P.anime4kAnimeOnly !== false, shaders: sh, hdrToSdr: v.hdrToSdr, rtxHdr: v.rtxHdr }, !!anime); } : undefined;
  // (SVP — svp.ts —: its filter and the decoder it needs as this file's options, which win over the decoding ones.)
  const svp = svpFor(P, anime);
  return { ...v, lines: [...v.lines, ...(line ? [line] : []), ...(svp?.lines ?? [])], audioDevice: dev, windows, shaderPlan, cacheDir: (P.mpvCacheDir ?? '').trim(), ...(svp ? { svpOptions: svp.options, svp: true } : {}) };
}
/** Buffering for this mpv: a computer's ranges on a computer (its shell), a phone's on a phone. */
function bufferOpen(): Record<string, string> {
  const plat = nativePlatformIs('desktop') ? 'pc' : 'phone'; const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return mpvBufferOptions(clampBuffer(getSettings().playerBuffer, plat, mem), plat, mem);
}
/** The element the player drives: mpv's stand-in for a <video> (mpv.ts), or the web view's own. */
export function makeVideo(src: PlayerSource, P: PlayerPrefs, mem: VideoMemory | undefined, before?: () => Promise<Record<string, string>>, paused = false): { video: HTMLVideoElement; mpv: MpvControl | null } {
  // (mpv when it is here — every codec, the file's own subtitles —, else the web view's <video>; the player is the same.)
  const slang = mpvLangs(getSettings().subLangs ?? []);
  // (The title's original language before the reader's audio languages, when asked: found while the fonts are put in place, 2.5 s at most.)
  const original = P.audioOriginal && src.engine === 'mpv' ? async (): Promise<Record<string, string>> => {
    const m = src.task?.meta ?? src.meta; if (!m) return {}; const O = await import('./originalAudio');
    const lang = await Promise.race([O.resolveOriginalLanguage({ anilistId: m.anilistId, imdbId: m.imdbId, series: m.season != null || m.episode != null }, (getSettings().pluginTmdbKey ?? '').trim(), async (u) => (await import('../http')).request(u)), new Promise<null>((r) => setTimeout(() => r(null), 2500))]);
    return lang ? { alang: mpvLangs(O.audioLanguageOrder(P.audioLangs, null, lang)) } : {};
  } : undefined;
  const opening = original ? async () => { const [a, b] = await Promise.all([before ? before().catch(() => ({})) : {}, original().catch(() => ({}))]); return { ...a, ...b }; } : before;
  const video = (src.engine === 'mpv' ? mpvVideo(src.localPath ?? src.url, { paused, start: mpvStart({ startAt: src.startAt, mem, resume: P.resume, autoResumeAsk: P.autoResumeAsk }), slang, alang: mpvLangs(P.audioLangs), speed: P.defaultSpeed, headers: src.headers, extra: { ...(mem?.subsHidden ? { sid: 'no' } : {}), ...bufferOpen(), ...mpvExtra(P, { softwareOnce: !!src.softwareDecode }), ...phoneStart(P) }, matchRefresh: !!P.matchRefresh, conf: P.mpvConf, before: opening, highBitrate: highBitrate({ size: src.task?.files.find((f) => f.index === (src.fileIndex ?? 0))?.size, title: src.name }), pc: pcOpen(P, !!(src.meta ?? src.task?.meta)?.anilistId) }) : h('video', { playsinline: true, preload: 'auto', class: 'kt-video', crossorigin: 'anonymous' })) as HTMLVideoElement;
  return { video, mpv: (video as HTMLVideoElement & { _mpv?: MpvControl })._mpv ?? null };
}

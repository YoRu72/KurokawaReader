// The decoding settings (Settings → Player → «Decoding») as mpv's options, with no page in them (tested alone): one
// mapping for both mpvs the app drives — the phone's own (the Android engine, libmpv) and mpv on a computer (started
// by the shell, desktop/extcmd.cjs and its Rust twin) —, each value checked against a closed list: a value the
// platform has no use for, or one not known, is dropped, never passed on as it is. With every setting at its
// default the options are exactly the ones used before these settings existed (the phone: hardware decoding with a
// copy back, the usual renderer, no debanding; the computer: nothing added — the shell's own «hwdec=auto-safe»).
// (A computer's HDR, RTX and line-free choices go to the shell as the open's own fields — pcVideo — not as options.)
import type { PlayerPrefs } from './prefs';

export type MpvPlatform = 'android' | 'pc';
/** Hardware decoding: Auto (safe) — the default —, hardware first, hardware with a copy back, software only; «direct»
 *  is the phone's hardware-first (MediaCodec straight to the screen). */
export type Hwdec = PlayerPrefs['hwdec'];
export const HWDEC_CHOICES: Record<MpvPlatform, Hwdec[]> = { android: ['hw', 'direct', 'sw'], pc: ['hw', 'hwfirst', 'hwcopy', 'sw'] };

/** The decoding settings and their defaults (PlayerPrefs keys). */
export type DecodingKey = 'hwdec' | 'decodeRetrySw' | 'mpvAssRes' | 'mpvAssScale' | 'gpuNext' | 'yuv420p' | 'matchRefresh' | 'deband' | 'hdrToSdr' | 'displayPanel' | 'rtxHdr' | 'rtxVsr' | 'd3d11Flip' | 'hdrDisplay' | 'mpvQuality' | 'toneMapping' | 'sdrBoost' | 'pcRenderer' | 'motionInterp' | 'mpvSeparate' | 'mpvMonitor';
export type Decoding = Pick<PlayerPrefs, DecodingKey>;
export const DECODING_DEFAULTS: Decoding = { hwdec: 'hw', decodeRetrySw: true, mpvAssRes: 'screen', mpvAssScale: false, gpuNext: false, yuv420p: false, matchRefresh: false, deband: false, hdrToSdr: true, displayPanel: 'auto', rtxHdr: false, rtxVsr: false, d3d11Flip: true, hdrDisplay: false, mpvQuality: 'balanced', toneMapping: '', sdrBoost: false, pcRenderer: 'gpu-next', motionInterp: false, mpvSeparate: false, mpvMonitor: '' };
export const DECODING_KEYS = Object.keys(DECODING_DEFAULTS) as DecodingKey[];
/** The rows each platform shows (the phone's retry in software is its in-app mpv's recovery; a computer's mpv runs on its own). */
export const DECODING_ROWS: Record<MpvPlatform, DecodingKey[]> = {
  android: ['hwdec', 'decodeRetrySw', 'mpvAssRes', 'mpvAssScale', 'gpuNext', 'yuv420p', 'matchRefresh', 'deband', 'toneMapping'],
  pc: ['hwdec', 'mpvAssRes', 'mpvAssScale', 'pcRenderer', 'yuv420p', 'matchRefresh', 'motionInterp', 'deband', 'mpvQuality', 'hdrToSdr', 'toneMapping', 'displayPanel', 'sdrBoost', 'hdrDisplay', 'rtxHdr', 'rtxVsr', 'd3d11Flip', 'mpvSeparate', 'mpvMonitor'],
};
/** (A computer) the rows Windows alone shows: RTX Video needs NVIDIA's D3D11 video processor; the flip mode is D3D11's;
 *  the display's HDR switch is Windows' DisplayConfig; the separate window and its screen are the Windows shell's. */
export const PC_WINDOWS_ROWS: DecodingKey[] = ['hdrDisplay', 'rtxHdr', 'rtxVsr', 'd3d11Flip', 'mpvSeparate', 'mpvMonitor'];

/** Every option and value this mapping may give, per platform: anything else is dropped. */
export const MPV_ALLOWED: Record<MpvPlatform, Record<string, string[]>> = {
  android: {
    hwdec: ['mediacodec-copy', 'mediacodec', 'no'], vo: ['gpu', 'gpu-next,gpu', 'gpu-next', 'mediacodec_embed'], deband: ['no', 'yes'],
    'sub-ass-override': ['force'], 'blend-subtitles': ['video'], 'sub-ass-scale-with-window': ['yes'], vf: ['format=yuv420p'],
  },
  pc: {
    hwdec: ['auto', 'auto-copy', 'no'], vo: ['gpu-next,gpu', 'gpu'], deband: ['yes'],
    'sub-ass-override': ['force'], 'blend-subtitles': ['video'], 'sub-ass-scale-with-window': ['yes'], vf: ['format=yuv420p'], 'video-sync': ['display-resample'],
  },
};
/** Only what the list allows (a key and its value both known). */
export function allowedOnly(plat: MpvPlatform, o: Record<string, unknown>): Record<string, string> {
  const ok = MPV_ALLOWED[plat]; const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === 'string' && Object.prototype.hasOwnProperty.call(ok, k) && ok[k].includes(v)) out[k] = v;
  return out;
}

/** Every option the phone's in-app mpv takes when a file opens (KtMpv.java's OPEN_OPTIONS holds the same pairs — a
 *  test reads the Java and compares): the name and the value it goes back to when a file does not send it, so one
 *  turned off does not linger from the last file (null: left as it is — always sent, or set by the player while it
 *  plays; «=base»: the value mpv was started with). vo is the native side's own (it changes only with a surface);
 *  start and paused are per file. Anything else sent at open is dropped, here and there. Properties set while
 *  playing (af, audio-delay, volume, sub-delay…) go through mpv's property setter, any name. */
export const MPV_OPEN_OPTIONS: Record<string, string | null> = {
  // where it starts and what it picks (mpv.ts)
  aid: 'auto', sid: 'auto', alang: '', slang: '', speed: '1', volume: null, 'user-agent': 'libmpv', 'http-header-fields': '',
  // the decoding (above)
  hwdec: null, deband: null, vf: '', 'video-sync': 'audio', 'sub-ass-override': 'scale', 'blend-subtitles': 'no', 'sub-ass-scale-with-window': 'no',
  // the sound (engine.ts: up to 200 %, the channels)
  'audio-channels': null, 'volume-max': '130',
  // buffering (buffer.ts)
  cache: '=base', 'cache-secs': '1000', 'demuxer-readahead-secs': '1', 'demuxer-max-bytes': '=base', 'demuxer-max-back-bytes': '=base', 'cache-pause-initial': '=base', 'cache-pause-wait': '=base',
  // (PLY2) the subtitle fonts folder and family, before the file loads (subFont.ts mpvOpenFonts)
  'sub-fonts-dir': null, 'sub-font': null, 'sub-ass-style-overrides': 'Encoding=-1', 'sub-font-provider': 'auto',
  // (PLY2) plain subtitles inside the picture, at the user's Position (engine.ts mpvExtra)
  'sub-use-margins': 'no', 'sub-ass-force-margins': 'no', 'sub-pos': '100',
  // the subtitle file's frame rate (subFps.ts; 0: the video's)
  'sub-fps': '0',
  // (A1) the subtitle style, before the file loads and written again live (assStyle.ts mpvSubProps, subStyle.ts phoneRows;
  // always sent, so nothing to go back to) — the reader's own mpv.conf lines of these names pass too
  'sub-scale': null, 'sub-color': null, 'sub-border-color': null, 'sub-border-size': null, 'sub-back-color': null, 'sub-border-style': null, 'sub-shadow-offset': null,
  'sub-bold': null, 'sub-italic': null, 'secondary-sub-pos': null, 'secondary-sub-scale': null, 'sub-align-x': null, 'sub-spacing': null, 'sub-vsfilter-bidi-compat': null, 'sub-codepage': null,
};
export const MPV_OPEN_KEYS = Object.keys(MPV_OPEN_OPTIONS);
/** The style names only the phone takes at open (a computer's shell keeps its own list). */
export const PHONE_STYLE_OPEN_KEYS = MPV_OPEN_KEYS.slice(MPV_OPEN_KEYS.indexOf('sub-scale'));
/** Only the options the phone's mpv takes at open (the reader's own mpv.conf lines go through this too); `phone` false:
 *  without the phone's style names. */
export function openOptionsOnly(o: Record<string, string>, phone = true): Record<string, string> {
  const out: Record<string, string> = {}; for (const [k, v] of Object.entries(o)) if (k === 'vo' || (MPV_OPEN_KEYS.includes(k) && (phone || !PHONE_STYLE_OPEN_KEYS.includes(k)))) out[k] = v; return out;
}

/** The settings read leniently: a value of the wrong kind is its default. */
export function decodingOf(p: Partial<Record<DecodingKey, unknown>> | undefined): Decoding {
  const x = p ?? {}; const d = DECODING_DEFAULTS; const b = (k: DecodingKey) => (typeof x[k] === 'boolean' ? (x[k] as boolean) : (d[k] as boolean));
  const hw = x.hwdec; const hwdec: Hwdec = hw === 'hw' || hw === 'hwfirst' || hw === 'hwcopy' || hw === 'sw' || hw === 'direct' ? hw : d.hwdec;
  return { hwdec, decodeRetrySw: b('decodeRetrySw'), mpvAssRes: x.mpvAssRes === 'video' ? 'video' : 'screen', mpvAssScale: b('mpvAssScale'), gpuNext: b('gpuNext'), yuv420p: b('yuv420p'), matchRefresh: b('matchRefresh'), deband: b('deband'),
    hdrToSdr: b('hdrToSdr'), displayPanel: x.displayPanel === 'oled' || x.displayPanel === 'lcd' ? x.displayPanel : 'auto', rtxHdr: b('rtxHdr'), rtxVsr: b('rtxVsr'), d3d11Flip: b('d3d11Flip'), hdrDisplay: b('hdrDisplay'),
    mpvQuality: x.mpvQuality === 'performance' || x.mpvQuality === 'quality' ? x.mpvQuality : 'balanced', toneMapping: (TONE_MAPPINGS as unknown[]).includes(x.toneMapping) ? x.toneMapping as Decoding['toneMapping'] : '', sdrBoost: b('sdrBoost'), pcRenderer: x.pcRenderer === 'gpu' ? 'gpu' : 'gpu-next', motionInterp: b('motionInterp'), mpvSeparate: b('mpvSeparate'), mpvMonitor: typeof x.mpvMonitor === 'string' ? x.mpvMonitor : '' };
}
/** (A computer) the picture profiles as mpv.conf lines: lighter work for a weak PC, mpv's own, or sharper scaling and
 *  smoother gradients for a strong graphics card. */
export const QUALITY_LINES: Record<Decoding['mpvQuality'], string[]> = {
  balanced: [],
  performance: ['scale=bilinear', 'cscale=bilinear', 'dscale=bilinear', 'dither=no', 'deband=no', 'vd-lavc-fast=yes', 'interpolation=no', 'hdr-compute-peak=no'],
  quality: ['scale=ewa_lanczossharp', 'cscale=ewa_lanczossharp', 'dscale=mitchell', 'deband=yes', 'deband-iterations=2', 'dither-depth=auto', 'correct-downscaling=yes', 'linear-downscaling=yes', 'sigmoid-upscaling=yes', 'hdr-compute-peak=yes'],
};
/** The HDR curves offered ('' : mpv's own choice). */
export const TONE_MAPPINGS: Decoding['toneMapping'][] = ['', 'bt.2390', 'hable', 'mobius', 'reinhard', 'spline'];
/** (A computer) what the shell takes at open beside the options: HDR mapped to SDR, RTX Video HDR (never with the
 *  mapping: it makes SDR into HDR), RTX Super Resolution, the flip mode off while mapping; and mpv.conf lines put
 *  before the reader's own (an OLED panel's infinite contrast while mapping). RTX, the flip mode and the separate window
 *  (on the screen kept by its id) on Windows only. */
export function pcVideo(p: Partial<Record<DecodingKey, unknown>> | undefined, windows: boolean): { hdrToSdr: boolean; rtxHdr: boolean; rtxVsr: boolean; d3d11Flip: boolean; hdrDisplay: boolean; sdrBoost: boolean; separate: boolean; monitor: string; lines: string[] } {
  const d = decodingOf(p); const lines: string[] = [...QUALITY_LINES[d.mpvQuality]];
  if (d.displayPanel === 'oled' && d.hdrToSdr) lines.push('target-contrast=inf');
  if (d.toneMapping) lines.push(`tone-mapping=${d.toneMapping}`);
  if (d.sdrBoost) lines.push('inverse-tone-mapping=yes');
  // (Frames made between frames: timed to the screen's rate, mpv's interpolation with the oversample filter.)
  if (d.motionInterp) lines.push('video-sync=display-resample', 'interpolation=yes', 'tscale=oversample');
  return { sdrBoost: d.sdrBoost, hdrToSdr: d.hdrToSdr, rtxHdr: windows && d.rtxHdr && !d.hdrToSdr, rtxVsr: windows && d.rtxVsr, d3d11Flip: windows && d.d3d11Flip, hdrDisplay: windows && d.hdrDisplay && !d.hdrToSdr, separate: windows && d.mpvSeparate, monitor: windows && d.mpvSeparate ? d.mpvMonitor : '', lines };
}
/** The hardware decoding a platform takes: a choice it does not offer is its default. */
export const hwdecFor = (plat: MpvPlatform, v: Hwdec): Hwdec => (HWDEC_CHOICES[plat].includes(v) ? v : 'hw');
/** The settings at their defaults for this platform (only the rows it shows count). */
export const decodingIsDefault = (plat: MpvPlatform, p: Partial<Record<DecodingKey, unknown>> | undefined): boolean => {
  const d = decodingOf(p); return DECODING_ROWS[plat].every((k) => (k === 'hwdec' ? hwdecFor(plat, d.hwdec) === DECODING_DEFAULTS.hwdec : d[k] === DECODING_DEFAULTS[k]));
};

/** The decoding settings as mpv's options. `softwareOnce`: this open only, software decoding (a decode failure's
 *  retry). The phone's map always holds hwdec, vo and deband (as it always has); the computer's only what differs
 *  from mpv's own defaults and the shell's «auto-safe». */
export function mpvDecoding(plat: MpvPlatform, p: Partial<Record<DecodingKey, unknown>> | undefined, o: { softwareOnce?: boolean } = {}): Record<string, string> {
  const d = decodingOf(p); const hw = o.softwareOnce ? 'sw' : hwdecFor(plat, d.hwdec); const out: Record<string, string> = {};
  if (plat === 'android') {
    // (Auto (safe): MediaCodec with a copy back — filters, screenshots and subtitles all work; direct: MediaCodec
    // straight to the screen with its own output — the fastest, mpv draws nothing on it; software.)
    const direct = hw === 'direct';
    out.hwdec = hw === 'sw' ? 'no' : direct ? 'mediacodec' : 'mediacodec-copy';
    out.deband = d.deband ? 'yes' : 'no';
    // (The newer renderer, falling back to the usual one by itself when it cannot start: mpv takes the first that does.)
    // (Vulkan — mpv started on it, KtMpv.ensure — draws with the newer renderer only; Anime4K's shaders need the usual
    // one on OpenGL (they fail on the newer one there); hdr-toys needs the newer one.)
    const x = p as { vulkan?: unknown; anime4k?: unknown; shaders?: Record<string, { on?: boolean } | undefined> } | undefined;
    out.vo = direct ? 'mediacodec_embed' : x?.vulkan === true ? 'gpu-next' : x?.anime4k === true ? 'gpu' : x?.shaders?.['hdr-toys']?.on || d.gpuNext ? 'gpu-next,gpu' : 'gpu';
    if (!direct && d.yuv420p) out.vf = 'format=yuv420p';
  } else {
    if (hw === 'hwfirst') out.hwdec = 'auto'; else if (hw === 'hwcopy') out.hwdec = 'auto-copy'; else if (hw === 'sw') out.hwdec = 'no';
    if (d.deband) out.deband = 'yes';
    // (The compatible renderer when chosen; else mpv's newer one — the shell's own gpu-next.)
    if (d.pcRenderer === 'gpu') out.vo = 'gpu'; else if (d.gpuNext) out.vo = 'gpu-next,gpu';
    if (d.yuv420p) out.vf = 'format=yuv420p';
    // (mpv on a computer cannot change the screen's mode: it times the frames to the screen's own rate instead.)
    if (d.matchRefresh) out['video-sync'] = 'display-resample';
  }
  if (d.mpvAssRes === 'video') out['blend-subtitles'] = 'video';
  if (d.mpvAssScale) out['sub-ass-scale-with-window'] = 'yes';
  return allowedOnly(plat, out);
}
const PC_ORDER = ['hwdec', 'vo', 'deband', 'vf', 'video-sync', 'sub-ass-override', 'blend-subtitles', 'sub-ass-scale-with-window'];
/** The computer's options as command-line arguments, in a fixed order (the shell checks each against its own list). */
export function pcMpvArgs(p: Partial<Record<DecodingKey, unknown>> | undefined): string[] {
  const o = mpvDecoding('pc', p); return PC_ORDER.filter((k) => k in o).map((k) => `--${k}=${o[k]}`);
}
/** Every argument the computer's mapping can give (the shell's list must hold exactly these). */
export const PC_ALLOWED_ARGS: string[] = PC_ORDER.flatMap((k) => (MPV_ALLOWED.pc[k] ?? []).map((v) => `--${k}=${v}`));
/** The one argument with a value of the page's: the subtitle font on a computer's mpv (`--sub-font=<family>`) — a
 *  family name, printable, at most 128 characters, no «=» needed; the shells apply this same rule (extcmd.cjs
 *  mpvArgOk, relaylogic.rs mpv_arg_ok). Its folder goes as `fontsDirs` (the shell makes mpv's one flat folder). */
export const SUB_FONT_ARG = /^--sub-font=[^\u0000-\u001f\u007f]{1,128}$/;
export function pcFontArgs(family: string): string[] { const a = `--sub-font=${family.trim()}`; return family.trim() && SUB_FONT_ARG.test(a) ? [a] : []; }

/** The phone's picture filter with the 10-bit to 8-bit conversion kept first (the mirroring filters after it). */
export function mpvVf(p: Partial<Record<DecodingKey, unknown>> | undefined, others: string[]): string {
  const d = mpvDecoding('android', p); return [d.vf ?? '', ...others, (p as { debanding?: unknown } | undefined)?.debanding === 'cpu' ? DEBAND_CPU_VF : ''].filter(Boolean).join(',');
}

/** The CPU debanding filter (another player's), labelled so it can be taken out again on its own. */
export const DEBAND_CPU_VF = '@deband:gradfun=radius=12';

/** A display mode, as the phone lists them. */
export interface DisplayMode { id: number; w: number; h: number; hz: number }
/** The phone's display mode for a video's frame rate: the same size as the one in use, the rate a whole multiple of
 *  the video's (within 0.5 %), the lowest such; none (null) when the rate is unknown or none fits, or the one in use
 *  fits already. */
export function refreshModeFor(fps: number, modes: DisplayMode[], current: DisplayMode | null): DisplayMode | null {
  if (!isFinite(fps) || fps < 10 || fps > 200 || !modes.length) return null;
  const same = modes.filter((m) => !current || (m.w === current.w && m.h === current.h));
  const fits = (hz: number) => { const k = Math.round(hz / fps); return k >= 1 && Math.abs(hz - k * fps) / hz < 0.005; };
  if (current && fits(current.hz)) return null;
  const best = same.filter((m) => fits(m.hz)).sort((a, b) => a.hz - b.hz)[0];
  return best ?? null;
}

/** (A computer) a big source — 12 GB or more, or named 4K / 2160p / UHD / remux —: the shell gives mpv its larger
 *  cache and read-ahead for it. */
export function highBitrate(o: { size?: number | null; title?: string | null }): boolean {
  if (typeof o.size === 'number' && o.size >= 12 * 1024 ** 3) return true;
  return /(?:^|[^a-z0-9])(?:2160p?|4320p?|4k|8k|uhd|remux)(?:[^a-z0-9]|$)/i.test(o.title ?? '');
}

const RISKY = /^(scripts?|load-script|input-ipc-server|input-conf|input-cmdlist|ytdl-raw-options)$/i;
/** The reader's mpv.conf read as mpv would: lines it can take, lines it cannot, and the keys that load code or open a
 *  door (scripts, an IPC server, input files, yt-dlp's raw options). */
export function validateMpvConf(raw: string): { valid: number; skipped: number; risky: string[] } {
  let valid = 0, skipped = 0; const risky: string[] = [];
  for (const line of raw.split('\n')) {
    const l = line.trim(); if (!l || l.startsWith('#')) continue;
    const body = l.replace(/^--/, ''); const key = body.split('=')[0].trim();
    if (/^[a-z0-9-]+(=.*)?$/i.test(body) && key) { valid++; if (RISKY.test(key)) risky.push(key); } else skipped++;
  }
  return { valid, skipped, risky };
}

// The Player add-on's engine on Android — mpv (libmpv, the library itself), from the mpv
// pack — made to look to the player like the <video> it was written for: an element with currentTime, duration,
// paused, play(), pause(), playbackRate, volume, muted, buffered, the media events and the audio tracks, each
// one turned into mpv's properties and commands (KtMpv on the native side). So every control, gesture, subtitle
// drawn by the page and the rest of the player work on it unchanged, while mpv plays what the web view cannot:
// AC-3, E-AC-3, DTS, TrueHD, HEVC, 10-bit, the file's own subtitles (ASS by libass), every Matroska feature.
import { ktPlugin } from '../native';
import { t } from '../i18n';
import { refreshModeFor, type DisplayMode } from './mpvOptions';
import { fmtTime } from './source';
import { deskPlug, trackRect, type MpvRect } from './mpvDesk';

export interface MpvTrack { id: number; type: 'video' | 'audio' | 'sub'; title?: string; lang?: string; codec?: string; selected: boolean; external?: boolean; default?: boolean; /** The container's forced flag (signs only). */ forced?: boolean; channels?: number; /** An added file's address (mpv's external-filename). */ file?: string; /** Its stream in the file (mpv's ff-index). */ ffIndex?: number }
type Ev = { prop?: string; value?: unknown; event?: string; reason?: string; error?: string; log?: string; level?: string; on?: boolean; closed?: boolean };
type Plug = {
  mpvAvailable?(): Promise<{ available: boolean; bundled?: boolean }>;
  /** (A computer's shell also takes the source's headers as they are — the user agent apart — and the reader's own
   *  mpv.conf lines, `extra`, as mpvwin.rs reads them.) */
  mpvOpen(o: { url: string; options: Record<string, string | boolean>; headers?: Record<string, string>; extra?: string; highBitrate?: boolean } & Partial<PcOpen>): Promise<void>;
  mpvCommand(o: { args: string[] }): Promise<void>;
  mpvSet(o: { name: string; value: string }): Promise<void>;
  mpvGet(o: { name: string }): Promise<{ value: string | null }>;
  mpvClose(): Promise<void>;
  /** (A computer) the sound outputs mpv sees (a short-lived mpv asks when none plays). */
  mpvAudioDevices?(): Promise<{ devices: { name: string; description: string }[] }>;
  /** How often the place is sent (ms): PERF1, lower while the controls are hidden. */
  mpvTimeRate?(o: { ms: number }): Promise<void>;
  mpvShot?(o: { name: string; subs: boolean; dir?: string }): Promise<MpvShot>;
  /** (A computer) the frame on screen as a data URL, saved nowhere. */
  mpvFrame?(o: { subs: boolean; format: 'png' | 'jpg' }): Promise<{ url: string }>;
  /** The screen's modes and the one in use; a mode asked for (0: the system's own again). */
  displayModes?(): Promise<{ modes: DisplayMode[]; current: number }>; setDisplayMode?(o: { id: number }): Promise<void>;
  /** (A computer) the video's place on the page: the shell puts mpv's window there, under the page. */
  mpvRect?(o: MpvRect): Promise<void>;
  /** (Windows) mpv's own window (the separate window) brought to the front. */
  mpvWindowFront?(): Promise<void>;
  /** (Android, Windows) a video in a box of the page: its place, the part shown, whether it shows (mpvBox.ts). */
  mpvBox?(o: import('./mpvBox').BoxRect & { /** (Windows) the player's own picture taken into a box, or given back to the page. */ corner?: boolean }): Promise<void>;
  /** (Windows) picture in picture: mpv's window into the shell's floating window, and back. */
  mpvPipEnter?(o: { w: number; h: number }): Promise<void>; mpvPipExit?(o: { show: boolean }): Promise<void>;
  addListener(ev: 'mpv', fn: (e: Ev) => void): Promise<{ remove(): void }>;
};
/** (A computer) the shell's own open fields (mpvOptions.ts pcVideo); `lines` go before the reader's mpv.conf. */
export interface PcOpen { /** (SVP — svpRule.ts —) this file's options, over the decoding ones; on. */ svpOptions?: Record<string, string>; svp?: boolean; hdrToSdr: boolean; /** SDR made brighter (inverse-tone-mapping): taken off again for an HDR source. */ sdrBoost?: boolean; rtxHdr: boolean; rtxVsr: boolean; d3d11Flip: boolean; /** (Windows) the display switched to HDR for an HDR video. */ hdrDisplay?: boolean; shaders?: string[]; lines?: string[]; /** (shaderCatalog.ts) the chosen shaders and the options they need, read when the file opens. */ shaderPlan?: () => Promise<{ shaders: string[]; lines: string[] } | null>; /** The sound output ('' : the system's). */ audioDevice?: string; /** The playback cache's folder ('' : the app's). */ cacheDir?: string; windows?: boolean; /** (Windows) mpv in a window of its own, on the screen kept by this id ('' : the main window's). */ separate?: boolean; monitor?: string }
/** The phone's plugin, or a computer's shell (mpvDesk.ts: the same methods). */
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return p?.mpvAvailable ? p : deskPlug(); };

/** Whether mpv is here (Android: shipped in the APK, or the repair pack; a computer's shell with libmpv-2.dll found),
 *  and why not when the shell says. `bundled`: an Android shell whose APK ships mpv — mpv is then its only player. */
export async function mpvProbe(): Promise<{ available: boolean; reason?: string; bundled?: boolean }> { const p = plug(); if (!p) return { available: false }; try { const r = (await p.mpvAvailable!()) as { available: boolean; reason?: string; bundled?: boolean }; return { available: !!r.available, reason: r.reason, bundled: r.bundled === true }; } catch (e) { return { available: false, reason: String((e as Error).message ?? e) }; } }
export async function mpvAvailable(): Promise<boolean> { return (await mpvProbe()).available; }
/** (A computer) the sound outputs mpv can play on (none where the shell cannot say). */
export async function mpvAudioDevices(): Promise<{ name: string; description: string }[]> { try { return (await plug()?.mpvAudioDevices?.())?.devices ?? []; } catch { return []; } }

/** (A1) mpv's last log lines (its errors, libass's font choices) for the fonts' «Copy details». */
const logLines: string[] = [];
const keepLog = (l: string): void => { logLines.push(l.slice(0, 300)); if (logLines.length > 80) logLines.splice(0, logLines.length - 80); };
export const mpvLogLines = (): string[] => [...logLines];
/** Where a saved frame went: its name as the phone keeps it, and its address there (a content uri, or a path). */
export interface MpvShot { name: string; uri?: string; path?: string; mime?: string }
export interface MpvControl {
  tracks(): MpvTrack[];
  /** Whether mpv has told its track list yet (until then tracks() is empty, not «no tracks»). */
  tracksKnown(): boolean;
  setTrack(type: 'audio' | 'sub', id: number | 'no'): void;
  /** Added and selected; the same file added before taken away first (no second copy in the list). */
  addSub(urlOrData: string, title?: string, isData?: boolean, lang?: string): void;
  set(name: string, value: string | number | boolean): void;
  /** A property read now (null: none, or mpv not answering). */
  get(name: string): Promise<string | null>;
  command(...args: string[]): void;
  /** The same, awaited (rejected when mpv refuses). */
  exec(...args: string[]): Promise<void>; put(name: string, value: string): Promise<void>;
  /** A frame saved, with the subtitles on it or not: resolved with where it went, rejected with the reason. */
  screenshot(o: { subs: boolean; name: string; dir?: string }): Promise<MpvShot>;
  /** The frame on screen as a data URL (for the page to draw on), rejected where mpv cannot give it. */
  frame(o: { subs: boolean; format: 'png' | 'jpg' }): Promise<string>;
  onTracks(fn: () => void): void;
  /** (runAss.ts) A plain track drawn instead from its per-run ASS: added, kept out of tracks(), and chosen in its place;
   *  while it is on, sub-ass-override=force so the reader's plain style applies. `rawSid`: mpv's own sid. */
  addRunsFor(ass: string, orig: MpvTrack): void; rawSid(): number;
  /** The line mpv shows now (its sub-text; '' between lines) — the subtitles window's. */
  subText(): string;
  /** (PLY2) The subtitle tracks on in mpv's two slots as mpv says them (0: none). */
  sid(): number; secondarySid(): number;
  /** Let go; resolved once mpv has (a stream it read can then be ended). */
  close(): Promise<void>;
  /** How often mpv tells its place (ms); sent only when it changes. */
  timeRate(ms: number): void;
  /** (Windows) whether mpv's picture can go into the floating window; whether it is there now; there or back. */
  canPip(): boolean; inPip(): boolean; pip(on: boolean): Promise<void>;
  /** (Windows) The picture over the page in the player's small card, the app browsed around it; and back under the page. */ canCorner(): boolean; corner(on: boolean): Promise<void>;
  /** (Windows) mpv plays in a window of its own (the player here is its remote); that window to the front. */
  separate(): boolean; front(): Promise<void>;
}

/** The box playing now (Capture's editor): let go — not closed: the player now owns mpv — when the player opens. */
let liveBox: (() => void) | null = null;
/** An element that plays `url` through mpv, behaving as a <video> for the player. */
export function mpvVideo(url: string, opts: { /** In a box of the page (Capture's editor): drawn over the page there only, the page left opaque (mpvBox.ts); fires «kt-mpv-taken» when the player takes mpv. */ box?: boolean; /** Opened paused. */ paused?: boolean; /** (A computer) the reader's own mpv.conf lines, as typed. */ conf?: string; start?: number; alang?: string; slang?: string; speed?: number; headers?: Record<string, string>; extra?: Record<string, string>; /** The screen's rate matched to the video (Android 6+, a mode the screen has). */ matchRefresh?: boolean; /** (PLY2) Awaited before the open: more options (the subtitle fonts folder and family, put in place first). */ before?: () => Promise<Record<string, string>>; /** (A computer) a big source: the shell's larger cache. */ highBitrate?: boolean; /** (A computer) HDR, RTX, the flip mode, shaders. */ pc?: PcOpen } = {}): HTMLVideoElement & { _mpv: MpvControl } {
  const p = plug()!; const el = document.createElement('div'); el.className = 'kt-video kt-mpv-video';
  if (!opts.box) liveBox?.();
  /** A seek asked by the page and not finished yet (mpv's «restart» ends it): its target, and when it was asked. */
  let seekTo: number | null = null, seekAt = 0;
  let time = 0, duration = NaN, paused = true, speed = opts.speed ?? 1, volume = 1, muted = false, ended = false, cache = 0, w = 0, h = 0, ready = 0, waiting = false, seeking = false;
  let error: { code: number; message: string } | null = null; let tracks: MpvTrack[] = []; let tracksKnown = false; let sidNow = 0; let subTextNow = ''; let svpGone = false; let secNow = 0; let lastTime = 0; let rateNow = 200; let loaded = false; const trackFns: (() => void)[] = [];
  const fire = (type: string) => el.dispatchEvent(new Event(type));
  const set = (name: string, value: string | number | boolean) => { void p.mpvSet({ name, value: typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value) }).catch(() => undefined); };
  const command = (...args: string[]) => { void p.mpvCommand({ args }).catch(() => undefined); };
  const playingNow = () => { if (!paused && !waiting && !seeking) fire('playing'); };
  let busyWas = false; const busyNow = () => { const b = waiting || seeking; if (b !== busyWas) { busyWas = b; fire('kt-busy'); } };
  // (A seek mpv refused or never finished — no playback-restart comes for it —: ended here, or the ring stayed for good.)
  const seekDone = () => { if (seekTo === null && !seeking) return; seekTo = null; if (seeking) { seeking = false; fire('seeked'); } busyNow(); };
  // (Android sends no end-file reason: a file mpv gave up on before it loaded is its «start» then «end» with no «loaded»;
  // told as an error after a moment — a playlist's redirect starts the next entry at once —, with mpv's last error line.)
  let started = false; let endTimer = 0; let lastErr = '';
  let sub: { remove(): void } | null = null;
  /** (A computer) the sound output followed (mpvAudioOut.ts), and mpv's device list until it is there. */
  /** Run tracks (runAss.ts): their id → the plain track they stand for; one being added; the override before force. */
  const runOf = new Map<number, number>(); let runPending: { file: string; orig: number } | null = null; let overrideWas: string | null = null;
  const forRun = (orig: number): number | undefined => { for (const [k, v] of runOf) if (v === orig) return k; return undefined; };
  const runOverride = () => { const on = runOf.has(sidNow); if (on && overrideWas === null) { void control.get('sub-ass-override').then((w) => { overrideWas = w ?? 'scale'; }); set('sub-ass-override', 'force'); } else if (!on && overrideWas !== null) { set('sub-ass-override', overrideWas); overrideWas = null; } };
  let audioOut: { devicesChanged(json: string): void; stop(): void } | null = null; let devList: string | null = null;
  /** (A computer) mpv's window kept on this element's place. */
  let rects: { force(): void; stop(): void } | null = null; let closed = false;
  /** (mpv.close() and then removeAttribute('src') both close: mpv told once — a second close reached the next file's open on Android.) */
  let closing: Promise<void> | null = null;
  /** (Windows) mpv's picture in the floating window (the shell says so: { event: 'pip', on }). */
  let pipOn = false;
  /** (Windows) mpv in a window of its own: the page stays opaque and sends no rectangle. */
  const sep = !!(opts.pc?.windows && opts.pc.separate);
  // (Where the picture is: under the page on the player's place, or over it — a box, the player's card in the corner.)
  let cornerOn = false; let opened = false;
  const track = async (): Promise<void> => {
    opened = true; if (closed || rects) return;
    if (opts.box || cornerOn) { if (!p.mpvBox) return; const card = !opts.box; const B = await import('./mpvBox'); if (closed || rects || (card && !cornerOn)) return; rects = B.trackBox(el, (r) => p.mpvBox!(card ? { ...r, corner: true } : r), () => { if (!card && !paused) set('pause', true); }); }
    else if (p.mpvRect && !sep) rects = trackRect(el, (r) => p.mpvRect!(r));
  };
  // (The screen's rate: a mode whose rate is a whole multiple of the video's, asked once the file is loaded; the
  // system's own again when the player closes.)
  let refreshAsked = false; let refreshSet = false;
  const matchRate = async () => {
    try {
      if (!p.displayModes || !p.setDisplayMode) return;
      const fps = Number((await p.mpvGet({ name: 'container-fps' })).value); const { modes, current } = await p.displayModes();
      const m = refreshModeFor(fps, modes, modes.find((x) => x.id === current) ?? null);
      if (m) { await p.setDisplayMode({ id: m.id }); refreshSet = true; }
    } catch { /* the screen keeps its rate */ }
  };
  const onEv = (e: Ev) => {
    if (e.log) { keepLog(e.log); { const pre = e.log.split(': ')[0]; if (started && !loaded && !pre.includes('ass')) lastErr = e.log.slice(pre.length + 2).trim(); }
      // (SVP's filter could not start: taken off, the video plays on without smoothing, and the reader told once.)
      if (opts.pc?.svp && !svpGone) void import('./svpRule').then((R) => { if (svpGone || !R.svpFailed(e.log!, e.level)) return; svpGone = true; command('vf', 'remove', `@${R.SVP_LABEL}`); window.dispatchEvent(new CustomEvent('kt-svp-failed')); });
      return; }
    if (e.error) { error = { code: 4, message: e.error === 'persistent-event-errors' ? t('mpvNoResponse') : e.error }; fire('error'); return; }
    if (e.event === 'start') { started = true; lastErr = ''; window.clearTimeout(endTimer); return; }
    if (e.event === 'loaded') { window.clearTimeout(endTimer); rects?.force(); if (!loaded && opts.pc) void import('./mpvAudioOut').then((a) => { if (closed || audioOut) return; audioOut = a.watchAudioOut(control, { device: opts.pc?.audioDevice ?? '', windows: !!opts.pc?.windows, live: () => loaded && !closed }); if (devList !== null) audioOut.devicesChanged(devList); }).catch(() => undefined);
      // (SDR made brighter toward HDR: never an HDR source — its PQ / HLG read once the decoder says it.)
      if (!loaded && opts.pc?.sdrBoost) { const gate = () => void control.get('video-dec-params/gamma').then((g) => { if (g === 'pq' || g === 'hlg') set('inverse-tone-mapping', 'no'); }); gate(); window.setTimeout(gate, 1500); }
      if (!loaded && (opts.pc?.rtxHdr || opts.pc?.rtxVsr)) void import('./rtxVideo').then((r) => r.applyRtxVideo(control, { hdr: !!opts.pc?.rtxHdr, vsr: !!opts.pc?.rtxVsr })).catch(() => undefined); if (opts.matchRefresh && !refreshAsked) { refreshAsked = true; void matchRate(); } loaded = true; window.setTimeout(() => void resync('loaded'), 0); if (!watch) watch = window.setInterval(() => void watchdog(), 1000); ready = 4; if (isFinite(duration)) fire('loadedmetadata'); fire('loadeddata'); fire('canplay'); return; }
    if (e.event === 'geom') { rects?.force(); return; }
    // (The floating window: the player's own state follows — its «kt-pip» look — and the page stays opaque meanwhile,
    // nothing under it; back, the picture is put on the page's rectangle again.)
    // (The separate window's Escape, Q or close: the player hears it and closes, as its own Back.)
    if (e.event === 'window' && e.closed) { if (!closed) window.dispatchEvent(new CustomEvent('kt-mpv-window-closed')); return; }
    if (e.event === 'pip') { const on = e.on === true; if (on === pipOn || closed) return; pipOn = on; document.documentElement.classList.toggle('kt-mpv-away', on); window.dispatchEvent(new CustomEvent('ktpip', { detail: on })); if (!on) rects?.force(); return; }
    if (e.event === 'restart') { seekTo = null; if (seeking) { seeking = false; fire('seeked'); } busyNow(); playingNow(); return; }
    if (e.event === 'end' && e.reason === undefined && started && !loaded && !closed && !error) { const why = lastErr; window.clearTimeout(endTimer); endTimer = window.setTimeout(() => { if (!loaded && !closed && !error) onEv({ error: why || t('stateFailed') }); }, 1500); return; }
    if (e.event === 'end' && loaded && !ended) { /* (keep-open: eof-reached says it) */ return; }
    const v = e.value;
    switch (e.prop) {
      // (CUT1: while a seek asked here is under way, mpv still says the place before it — its events and the watchdog's
      // read-back — for as long as the seek takes (seconds on a stream); that old place is not taken, or A/B marks set
      // then landed on the old place: «The end must come after the start». Given up after 15 s.)
      case 'time-pos': if (typeof v === 'number') { if (seekTo !== null && Math.abs(v - seekTo) > 0.5 && performance.now() - seekAt < 15000) break; time = v; const now = performance.now(); if (now - lastTime > 150) { lastTime = now; fire('timeupdate'); } } break;
      case 'duration': if (typeof v === 'number' && v > 0) { const first = !isFinite(duration); duration = v; fire('durationchange'); if (first && loaded) fire('loadedmetadata'); } break;
      case 'pause': if (typeof v === 'boolean' && v !== paused) { paused = v; fire(v ? 'pause' : 'play'); if (!v) playingNow(); } break;
      // (0.26.7: «waiting» only for real waits; when both end — data there, the seek landed — «kt-busy» says so, also while
      // paused, so the ring never stays on a paused picture. mpv's own seeking=no (not only playback-restart) ends a seek.)
      case 'paused-for-cache': case 'seeking': { const b = v === true || v === 'yes'; if (e.prop === 'seeking') { if (b && !seeking) { seeking = true; fire('seeking'); } else if (!b && seeking && seekTo === null) { seeking = false; fire('seeked'); } } else waiting = b; if (b) fire('waiting'); busyNow(); if (!b) playingNow(); break; }
      case 'speed': if (typeof v === 'number') { speed = v; fire('ratechange'); } break;
      case 'volume': if (typeof v === 'number') { volume = Math.max(0, v / 100); fire('volumechange'); } break;
      case 'mute': if (typeof v === 'boolean') { muted = v; fire('volumechange'); } break;
      // (A network stream that stopped short — the connection dropped, the address expired —: mpv plays what it holds and
      // says eof; an error then — recovery asks again at the last good place —, never the episode's end.)
      case 'eof-reached': if (v === true && !ended && /^https?:/i.test(url) && mpvEarlyEnd(time, duration)) { if (!error) { error = { code: 2, message: t('streamEndedEarly', { t: fmtTime(time) }) }; fire('error'); } break; }
        if (v === true && !ended) { ended = true; paused = true; fire('ended'); } else if (v === false) ended = false; break;
      case 'sub-text': subTextNow = typeof v === 'string' ? v : ''; break;
      case 'demuxer-cache-time': if (typeof v === 'number') { cache = v; fire('progress'); } break;
      // (PLY2) mpv's own word on which subtitles are on: the sheet mirrors it.
      case 'sid': case 'secondary-sid': { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0; if (e.prop === 'sid') { sidNow = n; runOverride(); } else secNow = n; for (const f of trackFns) f(); fire('tracks'); break; }
      case 'audio-device-list': if (typeof v === 'string') { devList = v; audioOut?.devicesChanged(v); } break;
      case 'video-params/w': if (typeof v === 'number') { w = v; fire('resize'); } break;
      case 'video-params/h': if (typeof v === 'number') { h = v; fire('resize'); } break;
      case 'track-list': if (typeof v === 'string') { tracksKnown = true; try { tracks = (JSON.parse(v) as { id: number; type: string; title?: string; lang?: string; codec?: string; selected?: boolean; external?: boolean; default?: boolean; forced?: boolean; 'demux-channel-count'?: number; 'external-filename'?: string; 'ff-index'?: number }[]).filter((t) => t.type === 'video' || t.type === 'audio' || t.type === 'sub').map((t) => ({ id: t.id, type: t.type as MpvTrack['type'], title: t.title, lang: t.lang, codec: t.codec, selected: !!t.selected, external: t.external, default: t.default, forced: t.forced, channels: t['demux-channel-count'], file: t['external-filename'], ffIndex: t['ff-index'] })); if (runPending) { const nt = tracks.find((x) => x.type === 'sub' && x.file === runPending!.file); if (nt) { runOf.set(nt.id, runPending.orig); runPending = null; runOverride(); } } } catch { /* left */ } for (const f of trackFns) f(); fire('tracks'); } break;
    }
  };
  void Promise.resolve(p.addListener('mpv', onEv)).then((s) => { sub = s; });
  // (PLY2) The state READ back, never only heard: after the load (an event lost before the page listened, or dropped
  // after a track or font change, left «0:00 / --:-- / Play» while the picture ran), and by a watchdog — every second
  // while the file is open, mpv's place compared with the screen's; a difference, or a length / track list never heard,
  // reads everything again (and says so once in the log).
  let resyncing = false; let watch = 0; let saidOnce = false;
  const num = (v: string | null) => (v === null || v === '' ? null : Number(v));
  const resync = async (why: string) => {
    if (resyncing || !p.mpvGet) return; resyncing = true;
    try {
      const g = async (n: string) => (await p.mpvGet({ name: n }).catch(() => ({ value: null }))).value;
      const [d, tp, pa, tl, sd, ss, vw, vh, pc] = await Promise.all([g('duration'), g('time-pos'), g('pause'), tracksKnown && why !== 'loaded' ? Promise.resolve(null) : g('track-list'), g('sid'), g('secondary-sid'), g('video-params/w'), g('video-params/h'), g('paused-for-cache')]);
      // (A «paused for cache» whose end was never heard: read back, so the ring does not stay.)
      if (pc === 'no' && waiting) onEv({ prop: 'paused-for-cache', value: false });
      // (The picture's size too: the page places its subtitles and controls by it.)
      const wn = num(vw), hn = num(vh); if (wn && wn !== w) onEv({ prop: 'video-params/w', value: wn }); if (hn && hn !== h) onEv({ prop: 'video-params/h', value: hn });
      const dn = num(d); if (dn !== null && dn > 0 && dn !== duration) onEv({ prop: 'duration', value: dn });
      const tn = num(tp); if (tn !== null && isFinite(tn)) { lastTime = 0; onEv({ prop: 'time-pos', value: tn }); }
      if (pa === 'yes' || pa === 'no') onEv({ prop: 'pause', value: pa === 'yes' });
      if (tl) onEv({ prop: 'track-list', value: tl });
      if (sd !== null && Number(sd || 0) !== sidNow) onEv({ prop: 'sid', value: sd });
      if (ss !== null && Number(ss || 0) !== secNow) onEv({ prop: 'secondary-sid', value: ss });
      if (why !== 'loaded' && !saidOnce) { saidOnce = true; console.info(`[mpv] state read again (${why})`); }
    } finally { resyncing = false; }
  };
  const watchdog = async () => {
    if (!loaded || !p.mpvGet) return;
    if (seekTo !== null && performance.now() - seekAt > 15000) seekDone();
    const v = num((await p.mpvGet({ name: 'time-pos' }).catch(() => ({ value: null }))).value);
    if (!isFinite(duration) || !tracksKnown) { void resync('missing'); return; }
    if (v !== null && Math.abs(v - time) > 0.75) void resync(paused ? 'paused-but-moving' : 'time');
    else if (waiting || (seeking && seekTo === null)) void resync('waiting');
  };
  // (Audio tracks as a <video> lists them: the player's sound menu and its «b» key work on them as they are.)
  const audioTracks = new Proxy({} as Record<string | number, unknown>, {
    get(_t, k) {
      const a = tracks.filter((x) => x.type === 'audio');
      if (k === 'length') return a.length;
      const i = typeof k === 'string' && /^\d+$/.test(k) ? Number(k) : -1; if (i < 0 || i >= a.length) return undefined;
      const tr = a[i];
      return { get enabled() { return tr.selected; }, set enabled(b: boolean) { if (b) set('aid', tr.id); }, label: tr.title ?? '', language: tr.lang ?? '', id: String(tr.id), kind: 'main' };
    },
  });
  const control: MpvControl = {
    tracks: () => (runOf.size ? tracks.filter((x) => !runOf.has(x.id)).map((x) => (x.type === 'sub' && forRun(x.id) === sidNow && sidNow ? { ...x, selected: true } : x)) : tracks),
    rawSid: () => sidNow, subText: () => subTextNow,
    addRunsFor: (ass, orig) => { const file = `memory://${ass}`; runPending = { file, orig: orig.id }; command('sub-add', file, 'select', orig.title ?? '', ...(orig.lang ? [orig.lang] : [])); },
    tracksKnown: () => tracksKnown,
    sid: () => (runOf.get(sidNow) ?? sidNow) || (tracks.find((x) => x.type === 'sub' && x.selected && x.id !== secNow && !runOf.has(x.id))?.id ?? 0), secondarySid: () => secNow,
    setTrack: (type, id) => set(type === 'audio' ? 'aid' : 'sid', type === 'sub' && typeof id === 'number' ? forRun(id) ?? id : id),
    addSub: (u, title, isData, lang) => { const src = isData ? `memory://${u}` : u; const prior = tracks.filter((x) => x.type === 'sub' && x.external && x.file === src).map((x) => x.id);
      void (async () => { for (const id of prior) await p.mpvCommand({ args: ['sub-remove', String(id)] }).catch(() => undefined); await p.mpvCommand({ args: ['sub-add', src, 'select', title ?? '', ...(lang ? [lang] : [])] }).catch(() => undefined); })(); },
    set, command: (...a) => command(...a),
    exec: (...args) => p.mpvCommand({ args }), put: (name, value) => p.mpvSet({ name, value }),
    get: async (n) => { try { return (await p.mpvGet({ name: n })).value ?? null; } catch { return null; } },
    screenshot: (o) => (p.mpvShot ? p.mpvShot({ name: o.name, subs: o.subs, ...(o.dir ? { dir: o.dir } : {}) }) : Promise.reject(new Error('mpvShot'))),
    frame: (o) => (p.mpvFrame ? p.mpvFrame(o).then((r) => r.url) : Promise.reject(new Error('mpvFrame'))),
    onTracks: (fn) => { trackFns.push(fn); },
    timeRate: (ms) => { if (ms === rateNow) return; rateNow = ms; void p.mpvTimeRate?.({ ms }).catch(() => undefined); },
    canPip: () => !!(opts.pc?.windows && !sep && p.mpvPipEnter && p.mpvPipExit), inPip: () => pipOn,
    canCorner: () => !!(opts.pc?.windows && !sep && !opts.box && p.mpvBox && p.mpvRect),
    corner: async (on) => { if (on === cornerOn || closed) return; cornerOn = on; rects?.stop(); rects = null; if (!opened) return; if (!on) { const n = { left: 0, top: 0, width: 0, height: 0 }; await p.mpvBox!({ ...n, clipLeft: 0, clipTop: 0, clipWidth: 0, clipHeight: 0, dpr: 1, radius: 0, show: false, corner: false }).catch(() => undefined); } await track(); },
    separate: () => sep, front: () => (p.mpvWindowFront ? p.mpvWindowFront() : Promise.resolve()),
    pip: async (on) => { if (!p.mpvPipEnter || !p.mpvPipExit || on === pipOn) return; if (on) await p.mpvPipEnter({ w: w || 16, h: h || 9 }); else await p.mpvPipExit({ show: false }); },
    close: () => { if (closing) return closing; closed = true; window.clearTimeout(endTimer); if (pipOn) { pipOn = false; document.documentElement.classList.remove('kt-mpv-away'); } sub?.remove(); audioOut?.stop(); audioOut = null; rects?.stop(); rects = null; window.clearInterval(watch); watch = 0; if (refreshSet) { refreshSet = false; void p.setDisplayMode?.({ id: 0 }).catch(() => undefined); } return (closing = p.mpvClose().catch(() => undefined)); },
  };
  Object.defineProperties(el, {
    currentTime: { get: () => time, set: (v: number) => { if (!isFinite(v)) return; time = Math.max(0, v); ended = false; seeking = true; seekTo = time; seekAt = performance.now(); fire('seeking'); busyNow(); const mine = seekAt; void p.mpvCommand({ args: ['seek', time.toFixed(3), 'absolute'] }).catch(() => { if (seekAt === mine) seekDone(); }); fire('timeupdate'); } },
    duration: { get: () => duration }, paused: { get: () => paused }, ended: { get: () => ended }, seeking: { get: () => seeking },
    playbackRate: { get: () => speed, set: (v: number) => { speed = v; set('speed', v); fire('ratechange'); } },
    defaultPlaybackRate: { get: () => 1, set: () => undefined },
    volume: { get: () => volume, set: (v: number) => { volume = Math.max(0, v); set('volume', Math.round(volume * 100)); fire('volumechange'); } },
    muted: { get: () => muted, set: (v: boolean) => { muted = !!v; set('mute', muted); fire('volumechange'); } },
    preservesPitch: { get: () => true, set: (v: boolean) => set('audio-pitch-correction', !!v) },
    ktWaiting: { get: () => waiting || seeking },
    videoWidth: { get: () => w }, videoHeight: { get: () => h }, readyState: { get: () => ready }, error: { get: () => error },
    buffered: { get: () => ({ length: cache > 0 ? 1 : 0, start: () => 0, end: () => Math.max(time, cache) }) },
    currentSrc: { get: () => url }, src: { get: () => url, set: () => undefined },
    audioTracks: { get: () => audioTracks },
    disableRemotePlayback: { get: () => true, set: () => undefined },
    play: { value: () => { ended = false; set('pause', false); return Promise.resolve(); } },
    pause: { value: () => { set('pause', true); } },
    load: { value: () => undefined },
    requestPictureInPicture: { value: () => Promise.reject(new Error('mpv')) },
    _mpv: { value: control },
  });
  const removeAttr = el.removeAttribute.bind(el);
  el.removeAttribute = (n: string) => { if (n === 'src') control.close(); else removeAttr(n); };
  const o: Record<string, string | boolean> = { paused: !!opts.paused, ...(opts.box ? { box: true } : {}) };
  if (opts.start && opts.start > 1) o.start = String(opts.start);
  if (opts.alang) o.alang = opts.alang; if (opts.slang) o.slang = opts.slang; if (opts.speed && opts.speed !== 1) o.speed = String(opts.speed);
  // (The phone's mpv takes the headers as one option; a computer's shell takes them as they are — the user agent as
  // mpv's own option, the rest escaped — with the reader's mpv.conf lines.)
  const desk = !(ktPlugin() as unknown as Plug | null)?.mpvAvailable; const hdrs = opts.headers && Object.keys(opts.headers).length ? opts.headers : undefined;
  if (hdrs && !desk) o['http-header-fields'] = Object.entries(hdrs).map(([k, v]) => `${k}: ${v.replace(/,/g, '\\,')}`).join(',');
  Object.assign(o, opts.extra ?? {});
  const pc = opts.pc; for (const [k, v] of Object.entries(pc?.svpOptions ?? {})) o[k] = v;
  // (The shaders chosen — shaderCatalog.ts, from the shaders pack's folder —: their list, and the options they need before the reader's mpv.conf.)
  const moreOf = (plan: { shaders: string[]; lines: string[] } | null) => { const conf = [...(pc?.lines ?? []), ...(plan?.lines ?? []), ...(opts.conf?.trim() ? [opts.conf] : [])].join('\n'); const shaders = [...(pc?.shaders ?? []), ...(plan?.shaders ?? [])]; return desk ? { ...(hdrs ? { headers: hdrs } : {}), ...(conf ? { extra: conf } : {}), ...(opts.highBitrate ? { highBitrate: true } : {}),
    ...(pc ? { ...(pc.cacheDir ? { cacheDir: pc.cacheDir } : {}), hdrToSdr: pc.hdrToSdr, rtxHdr: pc.rtxHdr, rtxVsr: pc.rtxVsr, d3d11Flip: pc.d3d11Flip, hdrDisplay: !!pc.hdrDisplay, ...(shaders.length ? { shaders } : {}), ...(sep ? { separate: true, monitor: pc.monitor ?? '' } : {}) } : {}) } : {}; };
  if (!opts.box && !sep) document.documentElement.classList.add('kt-mpv-on');
  else if (opts.box) {
    // (Let go when the player takes mpv: its events no longer ours, nothing sent, mpv not closed under the player.)
    let taken = false; const release = () => { if (closed) return; closed = true; taken = true; if (liveBox === release) liveBox = null; sub?.remove(); rects?.stop(); rects = null; window.clearInterval(watch); watch = 0; paused = true; fire('pause'); fire('kt-mpv-taken'); };
    // (The page left — reloaded, closed —: mpv let go with it, or its window would stay over the next page.)
    const gone = () => { void control.close(); }; window.addEventListener('pagehide', gone);
    liveBox = release; const close0 = control.close; control.close = () => { window.removeEventListener('pagehide', gone); if (liveBox === release) liveBox = null; return taken ? Promise.resolve() : close0(); };
  }
  const planned = pc?.shaderPlan ? pc.shaderPlan().catch(() => null) : Promise.resolve(null);
  void (opts.before ? opts.before().catch(() => ({})) : Promise.resolve({})).then(async (fonts) => p.mpvOpen({ url, options: { ...o, ...fonts }, ...moreOf(await planned) })).then(async () => {
    // (The place's rate is mpv's own setting, kept from the last file — the last player hid its controls at 500 ms —: this element's sent.)
    void p.mpvTimeRate?.({ ms: rateNow }).catch(() => undefined);
    // (A box first: a Capacitor plugin answers every name, so «has mpvRect» says nothing on a phone.)
    await track(); }).catch((e) => { error = { code: 4, message: String((e as Error).message ?? e) }; fire('error'); });
  return el as unknown as HTMLVideoElement & { _mpv: MpvControl };
}
/** mpv's chapter-list (its JSON text) as the player's chapters, in order: each to the next one's start, the last to
 *  the end (`duration`). */
export function mpvChapters(json: string | null, duration: number): { start: number; end: number; title: string }[] {
  let list: unknown; try { list = JSON.parse(json || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const c = (list as Record<string, unknown>[]).map((x) => ({ title: typeof x.title === 'string' ? x.title : '', start: typeof x.time === 'number' ? x.time : NaN }))
    .filter((x) => Number.isFinite(x.start) && x.start >= 0).sort((a, b) => a.start - b.start);
  return c.map((x, i) => ({ ...x, end: i + 1 < c.length ? c[i + 1].start : duration })).filter((x) => x.end > x.start);
}
/** Whether mpv's end at `pos` of `dur` came too soon to be the video's end (a stream that stopped short). */
export function mpvEarlyEnd(pos: number, dur: number): boolean { return isFinite(dur) && dur > 0 && isFinite(pos) && dur - pos > 8; }
/** The page made opaque again once mpv is let go. */
export function mpvDone(): void { document.documentElement.classList.remove('kt-mpv-on', 'kt-mpv-away'); }

// Recovery wired to a running player (the rules are recovery.ts's): a sample once a second, the first frame and the
// errors told, and each step carried out — playback asked for, a retry at the last good place, the other engine,
// the next source, the outside mpv, the failure screen. A quiet toast says what happened at each step.
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { getSettings } from '../settings';
import { nativePlatform } from '../native';
import { Recovery, REC, nextStep, decodeFailure, noteTried, triedFor, forgetTried, detailsText, type Fail, type Step } from './recovery';
import { showFailure } from './failScreen';
import { fmtTime, type PlayerSource } from './source';
import type { MpvControl } from './mpv';
import { getPrefs } from './prefs';
import { hwdecFor } from './mpvOptions';
import { clearDecodingChanged, decodingSuspect, resetDecoding } from './decodingState';

export interface RecoverHost {
  src: PlayerSource; video: HTMLVideoElement; mpv: MpvControl | null; key: string;
  gone(): boolean;
  /** A web-view stream's guard (streamGuard.ts) runs: its network rules first. */
  guarded: boolean;
  /** The guard's own «ask again» (Retry on the failure screen), when there is a guard. */
  guardRetry(): boolean;
  /** This player closed to open `next` (no return to the page). */
  reopen(next: PlayerSource): void;
  /** This player closed quietly (the next source took over). */
  closeQuiet(): void;
  /** This player left (Back). */
  leave(): void;
  /** The outside player, chosen without asking (`auto`) or asked. */
  openWith(auto: boolean): Promise<void>;
  /** Spinner and status line. */
  setBusy(on: boolean): void;
}
export interface Recover { onError(): boolean; fail(why: string): boolean; extOffer(why: string): boolean; lastGood(): number; stop(leaving: boolean): void }

const SOUND_EXT = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|wma|alac|ape)$/i;
const isLoopback = (u: string): boolean => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//i.test(u);
const engineName = (e: 'mpv' | 'web'): string => (e === 'mpv' ? 'mpv' : t('playerEngineWeb'));

export function attachRecovery(o: RecoverHost): Recover {
  const { src, video, mpv, key } = o; const plat = nativePlatform(); const engine: 'mpv' | 'web' = mpv ? 'mpv' : 'web';
  const torrent = src.task?.kind === 'torrent' && src.task.state !== 'done';
  const network = !src.localPath && /^https?:/i.test(src.url) && !(isLoopback(src.url) && src.task?.state === 'done');
  const R = new Recovery({ now: () => Date.now(), startupMs: src.startup?.ms, network, torrent, guarded: o.guarded, retriesUsed: src.retries, startAt: src.startAt, black: getPrefs().recoverBlack, stuck: getPrefs().recoverStuck });
  let mpvHere = engine === 'mpv'; let extMpv = false; let stopped = false; let screen: { close(): void } | null = null;
  if (plat === 'android' && !mpvHere) void import('./mpv').then((m) => m.mpvAvailable()).then((v) => { mpvHere = v; }).catch(() => undefined);
  if (plat === 'desktop' && getSettings().recoverExternal !== false) void import('./external/run').then((m) => m.pcPlayer()).then((p) => { extMpv = p.caps?.id === 'mpv'; }).catch(() => undefined);
  let waiting = false;
  // (A computer's mpv says «playing» before any picture: its first frame is the picture's size known — mpv's
  // video-params —, or a file with no picture. None: the start's «no frame» failure, then software, then the failure screen.)
  const deskMpv = plat === 'desktop' && !!mpv;
  const pictured = () => !deskMpv || video.videoWidth > 0 || SOUND_EXT.test(src.localPath ?? src.name ?? '') || (mpv!.tracksKnown() && !mpv!.tracks().some((x) => x.type === 'video'));
  const onWaiting = () => { waiting = true; }; const onPlaying = () => { waiting = false; if (!R.started && pictured()) { R.frame(); if (engine === 'mpv') clearDecodingChanged(); } };
  const onCanPlay = () => { waiting = false; };
  const onPicture = () => { if (!R.started && !video.paused && pictured()) onPlaying(); };
  video.addEventListener('waiting', onWaiting); video.addEventListener('playing', onPlaying); video.addEventListener('canplay', onCanPlay);
  if (deskMpv) { video.addEventListener('resize', onPicture); video.addEventListener('tracks', onPicture); }
  const buffered = () => { let e = 0; try { for (let i = 0; i < video.buffered.length; i++) e = Math.max(e, video.buffered.end(i)); } catch { /* none */ } return e; };
  // (The picture's size and the length checked on the web view only; a sound file has no picture.)
  const sizes = !mpv && !SOUND_EXT.test(src.localPath ?? src.name ?? '');
  const timer = window.setInterval(() => { if (stopped || o.gone()) return; run(R.tick({ pos: video.currentTime || 0, buffered: buffered(), readyState: video.readyState, paused: video.paused, waiting, hidden: document.hidden, offline: !navigator.onLine,
    ...(sizes ? { w: video.videoWidth, h: video.videoHeight, dur: Number.isNaN(video.duration) ? 0 : video.duration || 0 } : {}) })); }, 1000);

  function run(s: Step): void {
    if (!s || stopped || o.gone()) return;
    if (s.do === 'kick') { void video.play().catch(() => undefined); return; }
    if (s.do === 'retry') { retry(s.at, s.n, s.of); return; }
    chain(s.fail);
  }
  function retry(at: number, n: number, of: number): void {
    noteTried(key, { what: 'retry', label: t('recoverRetryN', { n, of, t: fmtTime(at) }) });
    toast(t('recoverRetrying', { n, of }), 'info', 3000);
    if (mpv) { o.reopen({ ...src, startAt: at > 1 ? at : src.startAt, retries: n }); return; }
    // (The web view: the same address asked again, from the last good place.)
    o.setBusy(true); const u = video.currentSrc || src.url; video.src = u; video.load();
    video.addEventListener('loadedmetadata', () => { if (at > 0.5) video.currentTime = at; void video.play().catch(() => undefined); }, { once: true });
  }
  const whyOf = (f: Fail): string => f.kind === 'stall' ? t('recoverWhyStall', { n: REC.stallMs / 1000 }) : f.kind === 'cap' ? t('recoverWhyCap', { n: REC.capMs / 1000 }) : f.kind === 'frame' ? t('recoverWhyFrame') : f.kind === 'startup' ? t('streamNoStart') : f.why || t('stateFailed');
  function chain(f: Fail): void {
    if (stopped || o.gone()) return;
    const why = whyOf(f); const at = R.lastGood;
    const step = nextStep({ platform: plat === 'android' ? 'android' : plat === 'desktop' ? 'desktop' : 'web', engine, switched: !!src.switched, switchOn: getSettings().engineSwitchOnError !== false, mpvHere, canFallback: !!src.startup, codecError: false, canConvert: false, converted: false, extMpv, extOn: getSettings().recoverExternal !== false, extTried: !!src.extTried,
      softwareRetry: engine === 'mpv' && decodeFailure(f) && getPrefs().decodeRetrySw !== false && !src.softwareDecode && !src.swTried && hwdecFor(plat === 'desktop' ? 'pc' : 'android', getPrefs().hwdec) !== 'sw' });
    noteTried(key, { what: R.started ? 'retry' : 'start', label: t('recoverOn', { name: engineName(engine) }), why });
    if (step === 'software') {
      noteTried(key, { what: 'software', label: t('recoverSoftwareTo') });
      toast(t('recoverSoftware'), 'info', 4000);
      o.reopen({ ...src, startAt: at > 1 ? at : src.startAt, softwareDecode: true, swTried: true, retries: 0 }); return;
    }
    if (step === 'engine') {
      const next = engine === 'mpv' ? 'web' : 'mpv';
      noteTried(key, { what: 'engine', label: t('recoverEngineTo', { name: engineName(next) }) });
      toast(t('recoverEngine', { name: engineName(next) }), 'info', 4000);
      o.reopen({ ...src, engine: next, startAt: at > 1 ? at : src.startAt, switched: true, retries: 0 }); return;
    }
    if (step === 'source') {
      noteTried(key, { what: 'source', label: t('recoverSourceNext') });
      if (src.startup!.fail(why)) { o.closeQuiet(); return; }
    }
    if (step === 'external') {
      noteTried(key, { what: 'external', label: t('recoverExternalTo', { name: 'mpv' }) });
      toast(t('recoverExternalNow', { name: 'mpv' }), 'info', 4000); void o.openWith(true); return;
    }
    final(why, !R.started);
  }
  function final(why: string, startup: boolean): void {
    if (screen || stopped) return; o.setBusy(false);
    const canExt = plat === 'desktop' || plat === 'android';
    const go = src.another;
    screen = showFailure({ why, tried: triedFor(key), startup,
      retry: () => { screen = null; forgetTried(key); if (o.guarded && o.guardRetry()) { R.reset(); return; } o.reopen({ ...src, startAt: R.lastGood > 1 ? R.lastGood : src.startAt, retries: 0, switched: false, extTried: false, softwareDecode: false, swTried: false }); },
      leave: () => { screen = null; o.leave(); },
      another: go || src.after ? () => { screen = null; const hadAfter = !!src.after; o.leave(); if (go && !hadAfter) go(); } : undefined,
      external: canExt ? () => { screen = null; void o.openWith(false); } : undefined,
      // (A decoding setting changed since a video last played, and this one never started on mpv (or after leaving it):
      // put them all back, try again on mpv.)
      resetDecoding: plat === 'android' && (engine === 'mpv' || !!src.switched) && startup && decodingSuspect('android') ? () => { screen = null; forgetTried(key); resetDecoding(); toast(t('decodingResetDone')); o.reopen({ ...src, engine: 'mpv', startAt: R.lastGood > 1 ? R.lastGood : src.startAt, retries: 0, switched: false, extTried: false, softwareDecode: false, swTried: false }); } : undefined,
      details: () => detailsText({ name: src.name, url: src.url, engine: engineName(engine), why, tried: triedFor(key), at: R.lastGood }) });
  }
  return {
    /** A media error: true when recovery took it (the player's own handling then stays out). */
    onError(): boolean {
      if (stopped || o.gone() || R.done) return false;
      // (mpv: all its errors are recovery's. The web view: an auto-picked source's start; the rest is the stream
      // guard's (the network) or the file's (a picture or sound it cannot decode: converted, or said).)
      if (mpv || (src.startup && !R.started)) { run(R.error(video.error?.message || t('stateFailed'))); return true; }
      return false;
    },
    /** A failure another part could not mend (the stream guard's): the chain from here. */
    fail(why: string): boolean { if (stopped || o.gone()) return false; if (R.done) return true; R.done = true; chain({ kind: 'error', why, startup: !R.started }); return true; },
    /** A computer's file the web view cannot play and could not convert: the outside mpv, when that is the next step. */
    extOffer(why: string): boolean {
      if (stopped || plat !== 'desktop' || !extMpv || src.extTried || getSettings().recoverExternal === false) return false;
      noteTried(key, { what: 'convert', label: t('recoverConverted'), why });
      noteTried(key, { what: 'external', label: t('recoverExternalTo', { name: 'mpv' }) });
      toast(t('recoverExternalNow', { name: 'mpv' }), 'info', 4000); void o.openWith(true); return true;
    },
    lastGood: () => R.lastGood,
    stop(leaving: boolean): void {
      stopped = true; window.clearInterval(timer); screen?.close(); screen = null;
      video.removeEventListener('waiting', onWaiting); video.removeEventListener('playing', onPlaying); video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('resize', onPicture); video.removeEventListener('tracks', onPicture);
      if (leaving) forgetTried(key);
    },
  };
}

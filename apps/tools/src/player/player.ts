// The video player (the Player add-on): the browser's decoder with the controls and gestures of another player's and
// another player's around it.
//   Gestures — taps (each side's and the middle's double tap chosen: seek, play/pause, chapter, nothing; seeks
//   adding up while tapped again), swipes for seek / volume / brightness (sides swappable, the swipe's reach
//   set), a long press for speed (a swipe while held changing it, the speed remembered), pinch zoom and pan.
//   Controls — a seek bar with previews of the time under the finger, chapters, bookmarks and the A/B marks; the
//   remaining time; a clock; how long they stay; a lock.
//   Playback — speed presets and fine steps, frame steps at the video's own rate, A/B repeat, repeat one / all,
//   shuffle, a playlist, jump to a time, bookmarks, a sleep timer, the position remembered, the next file, closing
//   at the end, picture-in-picture, casting where the system offers it, the system's media controls.
//   Picture — aspect modes, crop ratios, rotation and mirroring, filters (brightness, contrast, saturation, hue,
//   gamma, sharpness, colour temperature) and presets of them, the ambient glow, screenshots.
//   Sound — volume past 100%, another player's 10-band equaliser and its presets, loudness evened out, mono, balance, the
//   sound delayed against the picture, the video's audio S.tracks where the browser lists them.
//   Subtitles — SRT/VTT/ASS (libass when bundled), size, colours, outline, background, italic, position, a second
//   track on top, delay, timing stretched, line by line seeking, another player's two-tap sync, files beside the video,
//   the Subtitles add-on's search, preferred languages.
//   And: openings/endings skipped (the skip-times service, chapters), the episode marked watched on AniList, the A/B range cut to
//   a file through ffmpeg, another player.
import { DEFAULT_SUB_FONT } from './fontResolve';
import { floatStrip, type Strip } from './floatStrip';
import * as AB from './abStrip';
import * as KT from './keyTable';
import { getSettings } from '../settings';
import { h, icon, iconButton, toast, pickButton, onLongPress, closeSheets, perFrame } from '../ui/dom';
import { standing } from '../ui/over';
import { zoomOf } from '../ui/zoomOf';
import { t, localDigits, formatBytes } from '../i18n';
import { offerUndo } from '../ui/undo';
import { makeControls, customLabel } from './controls';
import { phoneChrome, type PhoneChrome } from './chrome/phone';
import { nextStop, decoderTag } from './layout';
import { mpvCommands } from './customCmd';
import { pcChrome } from './pc/chrome';
import { chromeVis } from './chromeVis';
import { pcHud } from './pc/hud';
import { phoneHud } from './phone/hud';
import { slideToUnlock } from './phone/unlock';
import { openSpeedMenu } from './pc/speedMenu';
import { openAudioMenu, type AudioHost } from './pc/audioMenu';
import { closePop, dismissedJustNow } from './pc/popover';
import { type PlayerApi, type SleepMode } from './core';
import type { Task } from '../engine/types';
import * as Q from '../library/queue';
import { getPrefs, updatePrefs, isPhone, memoryOf, remember, history, historyFrom, DEFAULT_FILTERS, type PlayerPrefs, type Bookmark, type TapAction } from './prefs';
import { subPrefs, setSubPrefs } from './subPrefs';
import { rgbA, textOpacity, avoidBlockedAudio, blockWords } from './subLook';
import { parseCues, cuesAt, sniffFormat, decodeSubtitle, createAssRenderer, langOfTrack, cuesToSrt, type Cue, type AssRenderer } from './subs';
import { request } from '../http';
import { ktPlugin } from '../native';
import { pushLayer } from '../ui/backstack';
import { siblingFiles, readLocal } from './files';
import { fileSegs, setFileSegs, onSegs, segKey, pressA, pressB, type AbState, type Segment } from '../capture/segments';
import { SoundGraph, EQ_FREQS, EQ_PRESETS, presetValues } from './audio';
import { AUDIO_PRESETS, BOOST_MAX, BOOST_MAX_PC_MPV, BOOST_MAX_PHONE_MPV, phoneVolumeMax, clampBoost, graphNeeded, mpvAudio, titleAudio, rememberTitleAudio, matchTrack, type AudioPreset } from './audioPreset';
import { Picture, FILTER_PRESETS, CROPS } from './vfx';
import * as PM from './picMath';
import { zoomBody, aspectBlock, allAspects, type PictureHost } from './menu/picture';
import { SeekPreview } from './thumbs';
import { drawSegMarks, drawChapterTicks, chapterAt } from './seekMarks';
import { labelKey, skipKindOf } from './segments';
import { SpriteSheets, SPRITE, canMakePreviews, mayMakeNow } from './seekSprite';
import { Track } from '../ui/drag';
import { mpvDone, mpvChapters, type MpvControl } from './mpv';
import { fmtTime, keysOf, memoryOfSource, parseTime, titleKeyOf, VIDEO_EXT, type PlayerSource } from './source';
import { castTakes } from '../cast/active';
import { castHere, find as findTvs, found as foundTvs } from '../cast/bridge';
import { downloadLine } from './dlLine';
import { mediaSessionOn, mediaSessionOff } from './mediaSession';
import { subtitlesPart, type Subtitles } from './subtitles';
import { keepPlace, startChoice, resumePill, type PlaceNow } from './resume';
import * as SD from './seekDrag';
import { waveBar } from './waveBar';
import { attachRecovery } from './recoverHost';
import { attachSkip, type SkipHost } from './skipHost';
import { shownRate } from './shownRate';
import { attachNext, type NextHost } from './nextHost';
import { attachPauseOverlay, type PauseOverlay } from './pauseOverlay';
import { watchedAt as watchedPoint, cardAt, preloadDue, carriedSleep } from './nextRules';
import { nextPrefs } from './skipPrefs';
import type { Chapter } from './chapterKinds';
import { makeVideo, nativePlatformIs, mpvExtra, ISO3 } from './engine';
import { grabVideo, shrink as shrinkFrame, saveFrame as keepCwFrame, frameDays } from '../library/cwFrames';
import { channelsOf, mpvChannels } from './audioChannels';
import { busyGate } from './busy';
import * as GM from './gestureMath';
import { TapEngine } from './tapEngine';
import { deviceLevels, playerBrightness, type PlayerBrightness } from './deviceLevels';
import * as AP from './androidPlay';
import { valueSlider, fmt as sliderFmt } from '../ui/valueSlider';
import { openMenu } from './menu/host';
import { menuCards, type MenuCard } from '../views/menuCards';
export { parseTime, type PlayerSource } from './source';
export { mpvExtra } from './engine';

/** A sleep timer going on into the next video (the next episode, the same one in another engine). */
let sleepCarry: { at: number; mins: number; ends: number; made: number } | null = null;
/** When the player last handed over to the next video (the next file, a reopen, recovery): that one plays on whatever
 *  «Play when opened» says — the choice is for a video the reader opens. */
let handedOverAt = 0;
/** (C26) The next file opened from the mini bar (its buttons, or the end of one) opens in the mini bar too. */
let miniCarry = false;
// (The brightness a finger set, taken along to the next episode or a reload; not to a player opened later.)
let brightCarry: { v: number; at: number } | null = null;
export function openPlayer(src: PlayerSource): void {
  // (A television plays what is opened while it is cast to — src/cast/run.ts.)
  if (castTakes(src)) return;
  // (C26: a player playing on behind the mini bar gives way to the new one — one mpv, one sound.)
  document.querySelectorAll('.player-view.kt-player.kt-mini').forEach((el) => el.dispatchEvent(new CustomEvent('kt-close', { detail: 'replaced' })));
  const P = getPrefs(); const { key, urlKey, altKey } = keysOf(src);
  historyFrom(!!src.forCaller);
  const mem = memoryOf(key) ?? (altKey ? memoryOf(altKey) : undefined) ?? (key !== urlKey ? memoryOf(urlKey) : undefined);
  const openPaused = !P.autoplayOnOpen && Date.now() - handedOverAt > 60_000; handedOverAt = 0;
  const { video, mpv } = makeVideo(src, P, mem, () => import('./subFont').then((m) => m.mpvOpenFonts()), openPaused);   // (PLY2: fonts folder + family before the load)
  // (The tracking services the profile is signed into, told what plays — sync/scrobble.ts; never in playback's way.)
  let scr: { watched(): void; close(): void } | null = null;
  // (Parental controls' daily limit, when the profile has one: the seconds played counted, the player closed once it is
  // reached and the lock shown — views/parental.ts.)
  let curf: { close(): void } | null = null;
  if (localStorage.getItem('kt.parental')) void import('../views/parental').then((m) => { if (!playerGone) curf = m.attachCurfew(video, () => close()); }).catch(() => undefined);
  { const sm = src.task?.meta ?? src.meta; if (sm?.imdbId) void import('../sync/playerHook').then((m) => { if (!playerGone) scr = m.attachScrobble(video, sm); }).catch(() => undefined); }
  // (A media server's video: the server told how far it got and when it is watched. Jellyfin/Emby from the Videos page
  // carry src.server (src/video/mediaServer.ts); the rest — Plex, and a server copy played from a title's page — only
  // the task meta's srv (src/media/report.ts). One or the other, never both: no video reported twice.)
  let srvRep: { watched?(): void; close(): void } | null = null;
  { const sm = src.task?.meta ?? src.meta;
    if (src.server) { const sp = src.server; void import('../video/mediaServer').then((m) => { if (!playerGone) srvRep = m.attachServerReport(video, sp); }).catch(() => undefined); }
    else if (sm?.srv) void import('../media/report').then((m) => { if (!playerGone) srvRep = m.attachServerReport(video, sm); }).catch(() => undefined); }
  // (Recovery — recoverHost.ts, the rules in recovery.ts —: the start watched, errors and stalls retried at the last
  // good place, then the next source, the outside mpv, or the failure screen. Its error listener
  // is the first one: what it takes, the stream guard and the file's own handling do not see.)
  const guarded = !mpv && !src.localPath && /^https?:/i.test(src.url);
  const rec = attachRecovery({ src, video, mpv, key, guarded, openedPaused: openPaused, gone: () => playerGone,
    guardRetry: () => { if (!guard) return false; guard.retry(); return true; },
    reopen: (next) => { goingOn = true; close(); openPlayer(next); }, closeQuiet: () => { goingOn = true; close(); }, leave: () => close(),
    openWith: () => openWith(), setBusy: (on) => { if (on) setBusy(); else unbusy(); } });
  video.addEventListener('error', (e) => { if (rec.onError()) e.stopImmediatePropagation(); });
  const stage = h('div', { class: 'kt-stage' }, video, h('canvas', { class: 'kt-ass' }), h('div', { class: 'kt-subs' }), h('div', { class: 'kt-subs top' }));
  const assCanvas = stage.querySelector('.kt-ass') as HTMLCanvasElement; const subBox = stage.querySelector('.kt-subs:not(.top)') as HTMLElement; const subTop = stage.querySelector('.kt-subs.top') as HTMLElement;
  // (The end — the next episode's card or a film's post-play screen: nextHost.ts —; the skip button: skipHost.ts.
  // Both made once the player's root exists.)
  let nextH: NextHost | null = null; let skipH: SkipHost | null = null; let pauseOv: PauseOverlay | null = null;
  // (The play queue — library/queue.ts —: what plays as a queue key; what was watched since queued leaves it. Its
  // neighbours drive the previous/next buttons where there is no playlist: the item after the one playing first, else —
  // not queued — the next episode, then the queue's first item. At the natural end the item after starts.)
  const qx = ((m) => (m?.anilistId ? { kind: 'anime' as const, mid: String(m.anilistId), season: 1, episode: m.episode } : m?.imdbId ? { kind: 'tv' as const, mid: m.imdbId, season: m.season, episode: m.episode } : null))(src.task?.meta ?? src.meta);
  if (qx) Q.setPlaying(qx, history());
  const qNav = (): { prev: Q.QueueItem | null; next: Q.QueueItem | null; inQ: boolean } => { if (!qx || (src.playlist?.length ?? 0) > 1) return { prev: null, next: null, inQ: false }; const n = Q.navOf(qx); return { ...n, next: n.next && getPrefs().shuffle ? Q.randomOther(qx) ?? n.next : n.next, inQ: !!Q.itemOf(qx) }; };
  const playQueued = (it: Q.QueueItem) => void import('../library/queuePlay').then((P) => P.playItem(it, () => { goingOn = true; close(); }));
  const nextEpisode = () => { const n = qNav(); if (n.next && (n.inQ || !nextH?.canNext())) playQueued(n.next); else nextH?.goNext(); };
  // (src/streams/preload.ts leadMs: streaming through debrid, 90 s before the end so the next episode's links are prepared in time.)
  let sourcesAsked = false; const preLead = (getSettings().addons.includes('debrid') && getSettings().streamPick?.streamDebridCached !== false ? 90_000 : Math.min(30_000, Math.max(10_000, (Number(getSettings().streamPick?.streamAutoPlayTimeoutSeconds ?? 3) || 0) * 1000))) / 1000;
  // (Everything the player hangs on the window or the document is taken off in one place when it closes.)
  const offs: (() => void)[] = []; const listen = <K extends string>(target: EventTarget, type: K, fn: (e: never) => void, opts?: AddEventListenerOptions) => { target.addEventListener(type, fn as EventListener, opts); offs.push(() => target.removeEventListener(type, fn as EventListener, opts)); };
  // (A look some seconds from now, dropped with the player: a timer left running would keep the whole closed player with it.)
  const later = (fn: () => void, ms: number): void => { const id = window.setTimeout(fn, ms); offs.push(() => window.clearTimeout(id)); };
  // ---- state
  let controlsOn = true; let locked = false; let speed = P.defaultSpeed; let zoom = 1; let panX = 0, panY = 0; /** (REX) each axis stretched alone; the picture's size on screen at 100 % (the pan's unit on the page). */ let scaleX = 1, scaleY = 1; let picW = 0, picH = 0; let aspect = (P.rememberAspect !== false ? mem?.aspect : undefined) ?? P.aspect; let abA: number | null = null, abB: number | null = null; /** (PL1) The marks loop only when set as the A/B loop (the «a» key / the tools' A/B); the strip's A and B mark a range without looping. */ let abLoops = false;
  let repeat = P.repeat; let rotate = 0; let flipH = false, flipV = false; let crop = ''; let marks: Bookmark[] = mem?.marks ?? [];
  let sound: SoundGraph | null = null; let preview: SeekPreview | null = null; let boost = 1; let brightness = P.rememberBrightness ? P.brightness : 1; const carry = carriedSleep(sleepCarry, Date.now()); let sleepAt = carry?.at ?? 0; let sleepMins = carry?.mins ?? 0; let sleepEnds = carry?.ends ?? 0; sleepCarry = null; let watchedSent = false; let fps = 0; let pictureOff = false;
  /** (C26) The player hidden behind the mini bar, the video going on. */
  let mini = false; let mpvUnder = false; let miniUi: { remove(): void } | null = null; const startMini = miniCarry; miniCarry = false;
  let graphFailed = false;
  // (A computer's mpv goes to 600 %, as its volume-max; the phone's mpv to 300 % — its volume-max follows the boost
  // setting, applySound —; the web view's graph to 200 %.)
  const volCeil = mpv && nativePlatformIs('desktop') ? BOOST_MAX_PC_MPV : mpv ? BOOST_MAX_PHONE_MPV : BOOST_MAX;
  const volMax = () => (graphFailed ? 1 : Math.min(volCeil, 1 + Math.max(0, getPrefs().volumeBoost) / 100));
  // ---- chrome: the bars around the picture (a phone's chrome/phone.ts, a computer's pc/chrome.ts) made once the API is
  // there; the big play/pause, the flash, the gesture indicators (phone/hud.ts) and the unlock button are the player's own.
  let endsAt = false;
  // (C34: a button of the reader's own — its tap's action, or held its hold's; an mpv command line sent as mpv's input.conf reads it.)
  const runCustom = (b0: PlayerPrefs['customButtons'][number], held = false) => { const b = held && b0.hold ? b0.hold : b0;
    if (b.act === 'seek') seekBy(b.v ?? 10); else if (b.act === 'speed') { setSpeed(speed === (b.v ?? 1) ? 1 : (b.v ?? 1)); speedShown(); } else if (b.act === 'jump') seekTo(b.v ?? 0); else if (b.act === 'ab') abPress(); else if (b.act === 'shot') screenshot(); else if (b.act === 'sub') S.cycleSub(); else if (b.act === 'audio') cycleAudio();
    else if (b.act === 'mpv') { if (!mpv) { flashText(t('cbMpvNone')); return; } for (const c of mpvCommands(b.cmd ?? '')) mpv.command(...c); flashText(b0.title || (b.cmd ?? '')); } else S.subLine(1); };
  const pcUi = document.documentElement.classList.contains('pc');
  // (The middle: the flash, the waiting ring and — a phone — the centre cluster of the chrome; only the cluster's own
  // buttons take a tap — the rest of the middle stays the stage's, for taps, double-taps and swipes.)
  const centre = h('div', { class: 'kt-centre' });
  // (Locked: a tap, Back or Escape shows «Slide to unlock» — phone/unlock.ts —, gone again 2 s later.)
  const unlocker = slideToUnlock(() => lock(false));
  const root = h('div', { class: 'player-view kt-player', role: 'dialog', 'aria-label': src.name }, stage, centre);
  // (A computer: the volume and speed cards at the top, the held speed's pill — pc/hud.ts —; its menus by their buttons.)
  const hud = pcUi ? pcHud(root) : null;
  // (The gestures' indicators: the swipe-seek card, the double-tap ovals, the held speed's pill — phone/hud.ts.)
  // (SVP's filter could not start — mpv.ts —: said once; mpv plays on without smoothing. While it runs SVP Manager is needed.)
  listen(window, 'kt-svp-failed', () => flashText(t('svpFailedToast'), true));
  // (Your own button pictures changed — Settings or the player's own panel —: the bars drawn again.)
  listen(window, 'kt-player-icons', () => { drawTools(); chrome.paintPlay?.(!video.paused); });
  if (mpv && getPrefs().svp) void (window as unknown as { kurokawaTools?: { svpEnsureRunning?(): Promise<boolean> } }).kurokawaTools?.svpEnsureRunning?.().catch(() => undefined);
  const phHud = phoneHud(root, () => getPrefs().doubleTapArea / 100); offs.push(() => phHud.dispose());
  const anchorOf = (id: string): HTMLElement | null => [...root.querySelectorAll<HTMLElement>(`.kt-top [data-ctl="${id}"], .kt-bottom [data-ctl="${id}"]`)].find((b) => !b.classList.contains('pcx-out')) ?? null;
  /** The speed now shown: a computer's card, a phone's flash. */
  const speedShown = (long = false) => { if (hud) hud.speed(speed); else flashText(`${localDigits(speed)}×`, long); };
  /** The volume now shown: a computer's card, a phone's level at the side. */
  const volShown = () => { if (hud) hud.volume(video.volume * boost, video.muted, volMax()); else showLevel('vol', video.volume * boost); };
  function setSleep(m: SleepMode) { sleepAt = typeof m === 'number' ? Date.now() + m * 60000 : 0; sleepMins = typeof m === 'number' ? m : 0; sleepEnds = m === 'ep2' ? 2 : m === 'ep' ? 1 : 0; drawTools(); }
  // (The player's API — core.ts —: what the control registry, controls.ts, and the chrome act through.)
  const api: PlayerApi = { src, video, mpv, root, listen,
    toggle: () => toggle(), playTap: () => { const resuming = video.paused; toggle(); showControls(); if (resuming) vis.resumeHide(); }, seekBy: (dt) => seekBy(dt), seekTo: (s) => seekTo(s), setSpeed: (v) => setSpeed(v), speed: () => speed,
    frameStep: (d) => frameStep(d), setVolume: (v) => setVolume(v), repeat: () => repeat, setRepeat: (m) => { repeat = m; updatePrefs({ repeat }); },
    lock: (on) => lock(on), fullscreen: () => fullscreen(), pip: () => pip(), cycleOrientation: () => cycleOrientation(),
    canPip: () => nativePip() || !!mpv?.canPip() || ('pictureInPictureEnabled' in document && document.pictureInPictureEnabled && !mpv),
    cycleAspect: () => cycleAspect(), silence: () => { const on = !getPrefs().skipSilence; updatePrefs({ skipSilence: on }); quietNow(); flashText(t(on ? 'silenceOn' : 'silenceOff')); api.redraw(); }, aspectName: () => aspectName(aspect), ambientTick: () => ambientTick(),
    aspects: () => allAspects(), aspect: () => aspect, aspectLabel: (a) => aspectName(a as PlayerPrefs['aspect']), setAspect: (a) => { aspect = a as PlayerPrefs['aspect']; applyAspect(); flashText(aspectName(aspect)); remember(key, { aspect }); },
    zoomLevel: () => zoom, zoomStep: (d) => panStep(d), clipLast: () => clipLast(), reload: () => reloadAt(),
    flip: (axis) => { if (axis === 'h') flipH = !flipH; else flipV = !flipV; applyTransform(); }, flipped: (axis) => (axis === 'h' ? flipH : flipV),
    chapters: () => chapters, addBookmark: () => addBookmark(),
    abMarks: () => abMarks(), abPress: () => abPress(), markerOn: () => markerOn(), abStripOn: () => !!abStrip, toggleAbStrip: (on) => toggleAbStrip(on),
    fabTap: () => fabTap(), framePad: () => (framePad ? padMode : null), toggleFramePad: (on, mode) => toggleFramePad(on, mode),
    frameStripOn: () => !!frameStrip, toggleFrameStrip: (on) => toggleFrameStrip(on), saveFrame: () => saveFrame(),
    statsOn: () => !!statsOff || statsWant, toggleStats: () => toggleStats(), sleepOn: () => !!sleepAt || !!sleepEnds,
    sleep: () => ({ mode: sleepEnds === 2 ? 'ep2' : sleepEnds ? 'ep' : sleepAt ? sleepMins : 'off', remainingMs: sleepAt ? Math.max(0, sleepAt - Date.now()) : null }), setSleep: (m) => setSleep(m),
    flash: (text, long) => flashText(text, long), redraw: () => drawTools(),
    close: () => (pcUi ? backPress() : leaveAsk()), canMini: () => phoneUi() || canCorner(), neighbour: (d) => neighbour(d), nextEpisode: () => nextEpisode(), queuePrev: () => { const p = qNav().prev; if (p) playQueued(p); }, queued: () => Q.queue().length > 0, rotateTurn: () => rotateTurn(), mini: () => void miniOn(),
    toggleTimeEnd: () => { const p = getPrefs(); if (p.showRemaining && !endsAt) { endsAt = true; } else { endsAt = false; updatePrefs({ showRemaining: !p.showRemaining }); } onTime(); },
    level: () => video.volume * boost, volMax: () => volMax(), holdChrome: (on, by = 'popover') => vis.hold(by, on), batchCount: () => batchFiles().length, runCustom: (b, held) => runCustom(b, held),
    decoder: () => hwNow, resetZoom: () => { zoom = 1; panX = panY = 0; applyTransform(); flashText(`${t('toolZoom')}: ${localDigits(100)}%`); },
    backgroundNow: () => backgroundNow(), nextChapter: () => nextChapter(),
    editLayout: () => { if (pcUi) ctl.layoutSheet(); else void import('./layoutEditor').then((m) => m.openLayoutEditor({ api, ctl, chrome: chrome as PhoneChrome })); },
    sheet: (id, at) => { switch (id) {
      case 'chapters': case 'bookmarks': stopsSheet(); break; case 'speed': if (pcUi) openSpeedMenu(api, anchorOf('speed')); else phoneSpeed('speed'); break; case 'decoder': decoderSheet(); break;
      case 'zoom': zoomSheet(); break; case 'audio': if (pcUi) pcAudio(); else phoneAudio(); break; case 'subs': void S.subsSheet(at); break; case 'sleep': if (pcUi) openSpeedMenu(api, anchorOf('speed')); else phoneSpeed('sleep'); break;
      case 'quality': qualitySheet(); break; case 'cut': void cutSheet(); break; case 'capture': void captureSheet(); break; case 'jump': jumpSheet(); break;
      case 'info': infoSheet(); break; case 'shortcuts': shortcutsSheet(); break; case 'fab': fabChooser(); break;
      case 'batch': if (pcUi) episodesPanel(); else batchSheet(); break; case 'more': moreSheet(at); break;
      case 'episodes': episodesPanel(); break; case 'streams': streamsPanel(); break;
      case 'queue': void import('../views/queueSheet').then((X) => X.queueSheet({ leave: () => { goingOn = true; close(); } })); break;
      // (C7: the holds' shortcuts; C8: the title's playlist.)
      case 'aspect': aspectSheet(); break; case 'filters': videoSheet(true); break; case 'skipLen': skipLenSheet(); break; case 'subDelay': void S.subsSheet(at, 'delay'); break;
      case 'audioDelay': if (pcUi) pcAudio(); else phoneAudio(); window.setTimeout(() => document.querySelector('.sheet .kt-vs-audiodelay')?.scrollIntoView({ block: 'center' }), 350); break;
      // (A folder's queue or a playlist: its queue sheet — order, take out, count — on a computer too; a show's episodes there.)
      case 'playlist': if (!pcUi || (src.playlist?.length ?? 0) > 1) playlistMenu(); else episodesPanel(); break;
    } } };
  // (C19: the decoder in use, as mpv says it once a picture plays — the bar's decoder chip.)
  let hwNow = '';
  const paintDecoder = () => { if (!mpv || playerGone) return; void mpv.get('hwdec-current').then((v) => { const k = decoderTag(v as string | null); if (k !== hwNow) { hwNow = k; ctl.paint('decoder'); } }).catch(() => undefined); };
  listen(video, 'playing', () => window.setTimeout(paintDecoder, 400));
  /** (C9/G16) The next chapter (else the next bookmark): there, its name said. */
  function nextChapter() { const at = nextStop(video.currentTime, chapters, marks); if (at === null) { flashText(t('noNextChapter')); return; } seekTo(at); const c = chapters.find((x) => Math.abs(x.start - at) < 0.01); flashText(c?.title || fmtTime(at)); }
  /** (C7) The background button held: playing on in the background (switched on if it was off), the app put away. */
  function backgroundNow() {
    if (!getPrefs().backgroundPlay) { updatePrefs({ backgroundPlay: true }); drawTools(); }
    const App = (window.Capacitor?.Plugins as { App?: { minimizeApp?(): unknown } } | undefined)?.App;
    if (App?.minimizeApp) { try { void Promise.resolve(App.minimizeApp()).catch(() => undefined); } catch { /* none */ } } else flashText(t('backgroundOn'));
  }
  /** (C7) The aspect's choices (the aspect button held). */
  function aspectSheet() {
    const sh = openMenu(t('aspectRatio'), { id: 'aspect' });
    sh.body.append(h('div', { class: 'dest-list' }, ...allAspects().map((a) => h('button', { type: 'button', class: 'dest-row' + (aspect === a ? ' on' : ''), 'aria-pressed': String(aspect === a), onclick: () => { aspect = a; applyAspect(); remember(key, { aspect }); ctl.paint('aspect'); sh.close(); flashText(aspectName(a)); } }, icon('aspect'), h('span', { class: 'grow' }, aspectName(a))))));
  }
  /** (C7, REX's CustomSkipDurationSheet) How far the skip button jumps (the skip button held). */
  function skipLenSheet() {
    const sh = openMenu(t('skipLenTitle'), { id: 'skiplen' }); const box = h('div', { class: 'chips' });
    const draw = () => box.replaceChildren(...[5, 10, 15, 20, 30, 45, 60, 85, 90, 120].map((n) => h('button', { type: 'button', class: 'chip' + (getPrefs().skipAmount === n ? ' on' : ''), 'aria-pressed': String(getPrefs().skipAmount === n), onclick: () => set(n) }, `${localDigits(n)} s`)));
    const set = (n: number) => { updatePrefs({ skipAmount: n }); ctl.paint('skip'); draw(); val.value = String(n); };
    const val = h('input', { type: 'number', min: '1', max: '600', step: '1', dir: 'ltr', value: String(getPrefs().skipAmount), 'aria-label': t('skipLenTitle'), style: { width: '6em' } }) as HTMLInputElement;
    draw();
    sh.body.append(box, h('div', { class: 'row' }, h('span', null, t('skipLenOwn')), val, h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const n = Math.round(Number(val.value)); if (!isFinite(n) || n < 1 || n > 600) { toast(t('cbBad'), 'error'); return; } set(n); } }, t('skipLenSet'))));
  }
  const ctl = makeControls(api);
  const chrome = (pcUi ? pcChrome : phoneChrome)(api, ctl);
  const { top, bottom, title, clock, seek: bar, timeNow, timeEnd, playBtn, nextEpBtn } = chrome;
  root.append(top, bottom, unlocker.el); if (chrome.centre) centre.append(chrome.centre);
  // ---- a download coming while it plays (a stream): its slim line under the title row (dlLine.ts).
  if (src.task && !src.localPath && src.task.state !== 'done') downloadLine(top, src.task, () => playerGone, offs);
  {
    const m = src.task?.meta ?? src.meta;
    // (The pause overlay — pauseOverlay.ts —: not over a sheet, a card, a locked screen or a recovery screen.)
    if (getSettings().playerPauseOverlay !== false) pauseOv = attachPauseOverlay({ root, video, src, compact: !document.documentElement.classList.contains('pc'), busy: () => locked || scrubbing || !!nextH?.cardUp() || !!document.querySelector('.sheet, .pcx-pop, .kt-fail-tried, .kt-player.kt-start, .kt-postplay, .kt-next') });
    // (The content advisory — advisory.ts —: off unless turned on; once the title first plays.)
    if (getPrefs().advisoryToast) void import('./advisory').then((a) => { if (!playerGone) offs.push(a.attachAdvisory({ root, video, src, gone: () => playerGone })); }).catch(() => undefined);
    nextH = attachNext({ root, video, src, segments: () => skipH?.segments() ?? [], sleepStop: () => sleepEnds === 1 || !!(qx && Q.after(qx)) || Q.stopAtEnd(), leave: () => { if (sleepEnds === 2) sleepEnds = 1; markLeft(true); goingOn = true; close(); }, close: () => close(), gone: () => playerGone, onNone: () => { nextEpBtn.hidden = !qNav().next; } });
    nextEpBtn.hidden = !nextH.canNext() && !qNav().next; if (chrome.prevQBtn) chrome.prevQBtn.hidden = !qNav().prev;
    skipH = attachSkip({ root, video, controls: () => controlsOn, scrubbing: () => scrubbing, locked: () => locked, cardUp: () => !!nextH?.cardUp(), offerNext: () => nextH?.offerNow(),
      chapters: () => Promise.race([chaptersReady, new Promise<Chapter[]>((r) => later(() => r([]), 8000))]),
      query: () => ({ key: `${m?.anilistId ? `al${m.anilistId}` : m?.imdbId ?? 'file'}:${m?.season ?? ''}:${m?.episode ?? ''}|${src.localPath ?? src.url}`, listId: m?.anilistId, episode: m?.episode, film: !m?.episode && !!(m?.anilistId || m?.imdbId), path: src.localPath, imdbId: m?.imdbId, season: m?.season }) });
    // (The intro and credits found by sound — introFind.ts —: drawn on the seek bar like the other parts.)
    // (Every known part — the file's chapters, the shared skip-times source, the sound prints, a silence — drawn on the
    // seek bar in one plain style per kind: seekMarks.ts.)
    skipH.onSegments((segs) => { const draw = () => drawSegMarks(bar, segs, video.duration || 0, (s) => t(labelKey(s))); if (video.duration) draw(); else video.addEventListener('loadedmetadata', draw, { once: true }); });
  }
  // (Improvements: the volume / brightness level at the side, the time bubble on the seek bar, and the one-time hint.)
  const levelFill = h('i', { class: 'kt-level-fill' }); const levelPct = h('b', null, ''); const levelIcon = h('span', { class: 'kt-level-icon' });
  // («Auto» under the brightness a finger set: back to the phone's own.)
  const levelAuto = h('button', { type: 'button', class: 'kt-level-auto', hidden: true, 'aria-label': t('levelAutoLabel'), onpointerdown: (e: Event) => e.stopPropagation(), onpointerup: (e: Event) => e.stopPropagation(), onclick: (e: Event) => { e.stopPropagation(); devBright?.auto(); } }, t('levelAuto'));
  const level = h('div', { class: 'kt-level', role: 'status', hidden: true }, levelIcon, h('span', { class: 'kt-level-track' }, levelFill), levelPct, levelAuto);
  const bubble = h('b', { class: 'kt-bubble', hidden: true }); const hint = h('div', { class: 'kt-hint', role: 'note', hidden: true });
  root.append(level, hint); document.body.append(root); standing();
  // (The full-screen clock — look.ts —: the time and «Ends at», kept on screen while the bars hide.)
  let fsc: import('./look').FsClock | null = null;
  void import('./look').then((m) => { if (playerGone) return; fsc = m.attachFsClock({ root, top, video, prefs: getPrefs, full: () => isFull(), gone: () => playerGone }); offs.push(() => fsc?.dispose()); }).catch(() => undefined);
  // (The bottom controls' height, so a card — the next episode's, the post-play one — always sits above them, never over.)
  const bottomRo = typeof ResizeObserver === 'function' ? new ResizeObserver(() => root.style.setProperty('--kt-bottom-h', `${bottom.offsetHeight}px`)) : null; bottomRo?.observe(bottom);
  // (The locked speed's chip sits under the top bar while the controls show: its bottom edge, phone/hud.ts.)
  const topEnd = (): void => { if (!controlsOn) return; const r0 = root.getBoundingClientRect(); let end = top.offsetTop + top.offsetHeight; for (const el of top.querySelectorAll<HTMLElement>('*')) { const r = el.getBoundingClientRect(); if (r.height && r.width) end = Math.max(end, r.bottom - r0.top); } root.style.setProperty('--kt-top-end', `${Math.round(end)}px`); };
  const topRo = typeof ResizeObserver === 'function' ? new ResizeObserver(() => topEnd()) : null; topRo?.observe(top); topRo?.observe(root); let levelTimer = 0; let hintTimer = 0; let hintWaits = false;
  // (On the back stack: Back with the screen locked only shows the unlock button; else the player closes. Its full
  // screen is a layer of its own above it — Back leaves the full screen first.)
  const unBackPlayer = pushLayer({ kind: 'player', name: 'player', on: () => root.isConnected && !mini, back: () => { if (locked) { unlocker.show(); return true; } backPress(); return true; } });
  let unBackFull: (() => void) | null = null;
  // (The full screen: on a phone the player's own — the system bars away —; on a computer the browser's, else the own —
  // one layer on the back stack either way.)
  let pseudoFull = false; let wasFull = false;
  const isFull = () => document.fullscreenElement === root || pseudoFull;
  const onFullChange = () => {
    const on = isFull(); root.classList.toggle('kt-full', on);
    fsc?.refresh();
    // (The button draws what it will do: the corners out to enter, in to leave.)
    chrome.paintFull(on);
    if (on && !unBackFull) unBackFull = pushLayer({ kind: 'fullscreen', name: 'player full screen', on: () => root.isConnected, back: () => { void exitFull(); return true; } });
    else if (!on && unBackFull) { unBackFull(); unBackFull = null; }
    if (wasFull && !on) afterFull(); wasFull = on;
  };
  listen(document, 'fullscreenchange', onFullChange);
  // ---- the phone's turn («Rotate for full screen», phones only): turned sideways while playing, the full screen;
  // turned upright again, out of it. A full screen left while sideways (Back, the button) is not opened again until the
  // phone has been upright once. The button picks the turn from the video's shape — wide: either landscape side, as
  // the phone's sensor has it; tall: portrait —, given back when the full screen ends.
  const landscape = matchMedia('(orientation: landscape)');
  let autoFull = false; let turnedByButton = false; let armed = !landscape.matches;
  const rotateOn = () => isPhone() && getPrefs().autoRotateFull !== false;
  const onTurn = () => {
    if (!root.isConnected || !rotateOn()) return;
    if (!landscape.matches) { armed = true; if (autoFull && isFull()) void exitFull(); return; }
    if (armed && !isFull() && !locked) { armed = false; autoFull = true; void enterFull(); }
  };
  listen(landscape, 'change', onTurn);
  function afterFull() {
    autoFull = false; armed = !landscape.matches;
    if (turnedByButton) { turnedByButton = false; void turnScreen(prefTurn()).catch(() => undefined); }
  }
  // (Android's direct decoder draws none of mpv's picture tools: left for the copying one while any is on, said once.)
  let swapSaid = false; const pic = new Picture(video, root, { directChosen: () => !!mpv && nativePlatformIs('android') && getPrefs().hwdec === 'direct', onSwap: (on) => { if (on && !swapSaid) { swapSaid = true; toast(t('picDirectSwap'), 'info', 7000); } } });
  const wake = navigator.wakeLock && P.keepScreenOn ? navigator.wakeLock.request('screen').catch(() => null) : null;
  // (The phone: its web view has no wake lock, so the screen slept mid-video — kept awake by the app's window while the
  // video plays, let go at pause and when the player closes.)
  const keepPlug = ktPlugin() as unknown as { keepScreen?(o: { on: boolean }): Promise<void> } | null;
  const keepAwake = (on: boolean) => { if (P.keepScreenOn || !on) void keepPlug?.keepScreen?.({ on }).catch(() => undefined); };
  for (const ev of ['play', 'playing'] as const) listen(video, ev, () => { if (!mini) keepAwake(true); });
  // («Keep the screen on while paused»: kept on at a pause too; let go at the end.)
  listen(video, 'pause', () => { if (!getPrefs().keepScreenPaused || video.ended) keepAwake(false); }); listen(video, 'ended', () => keepAwake(false));
  // (The system bars away while the player is up, as chosen; back when it closes.)
  const barsPlug = ktPlugin() as unknown as { systemBars?(o: { mode: 'both' | 'status' | 'show' }): Promise<void> } | null; if (P.immersive !== 'none') void barsPlug?.systemBars?.({ mode: P.immersive === 'status' ? 'status' : 'both' }).catch(() => undefined);
  // (The screen's turn: the phone's own when the app is on one — the web view's lock does not always let go —, else the
  // browser's; put back to what the phone does by itself when the player closes.)
  // (0.27.1: «device» — the phone's sensor as the system allows it, while the player is up —; «auto» — the app's own turn
  // given back —; `release`: a lock of the rotate button lets go once the phone is held that way — KtPlugin.orientation.)
  const turnScreen = async (to: AP.TurnWord | 'auto', release = false): Promise<void> => {
    const n = ktPlugin() as unknown as { orientation?(o: { to: string; release?: boolean }): Promise<void> } | null;
    if (n?.orientation) { await n.orientation(release ? { to, release } : { to }); return; }
    const o = screen.orientation as ScreenOrientation & { lock?(x: string): Promise<void>; unlock?(): void };
    const w = to === 'auto' ? null : AP.webLock(to); if (!w) o.unlock?.(); else await o.lock!(w);
  };
  // («Turn the screen»: as the phone is held (the default), always sideways (either way), or — «As the video» — sideways
  // for a wide video and upright for a tall one once its size is known: the phone's mpv tells «loadedmetadata» before
  // the picture's size, so a size still 0×0 waits for the first «resize».)
  // (C20, REX Player's choices: one way only, either way of a side, the video's shape, or «Smart» — the way the reader
  // turned this video last, kept with its memory —; a turn by the rotate button wins over the shape until the next file.)
  let manualTurn: 'landscape' | 'portrait' | null = null;
  const prefTurn = (): AP.TurnWord => AP.turnFor(getPrefs().orientation, AP.tallOf(video.videoWidth, video.videoHeight) ?? false, mem?.turn, manualTurn) ?? 'landscape';
  if ((P.orientation === 'video' || P.orientation === 'smart') && !(P.orientation === 'smart' && mem?.turn)) {
    let turned = false; const byShape = (): void => { if (turned || playerGone || manualTurn || !(video.videoWidth > 0 && video.videoHeight > 0)) return; turned = true; void turnScreen(prefTurn()).catch(() => undefined); };
    listen(video, 'loadedmetadata', byShape); listen(video, 'resize', byShape);
  } else void turnScreen(prefTurn()).catch(() => undefined);
  /** A turn by hand: kept for the file (and with its memory, «Smart»). */
  const turnedByHand = (to: 'landscape' | 'portrait' | null) => { manualTurn = to; if (to && getPrefs().orientation === 'smart') remember(key, { turn: to }); };
  const clockTick = () => { clock.textContent = new Date().toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' }); };
  // (Battery: the clock and the ambient light tick only while the video plays on a visible page; paused or hidden, no
  // timer runs — the clock is set again when it shows.)
  let firstFrameTimer = 0;
  const firstFrame = new Promise<void>((ok) => { const done = () => { window.clearTimeout(firstFrameTimer); video.removeEventListener('playing', done); ok(); }; video.addEventListener('playing', done); firstFrameTimer = window.setTimeout(done, 4000); });
  clockTick(); let clockTimer = 0;
  const gateTimers = () => { const live = !video.paused && !document.hidden && !playerGone; window.clearInterval(clockTimer); clockTimer = 0; if (live) { clockTick(); clockTimer = window.setInterval(clockTick, 20000); ambientTick(); } else window.clearInterval(ambTimer); };
  video.addEventListener('play', gateTimers); video.addEventListener('pause', gateTimers); listen(document, 'visibilitychange', gateTimers);

  // ---- playback
  if (src.headers && Object.keys(src.headers).length) toast(t('playerHeadersNote'));
  // (mpv that cannot start here — the file refused —: recovery's chain; never the web view.)
  if (!mpv) video.src = src.url; video.preservesPitch = P.pitchCorrection; video.playbackRate = speed;
  // (mpv: what is set once a file is in — debanding, the phone's shaders, curve, mpv.conf lines and scripts,
  // engineLive.ts — and the audio files added to this video before, extTracks.ts.)
  const isAnime = !!(src.meta ?? src.task?.meta)?.anilistId;
  if (mpv) video.addEventListener('loadedmetadata', () => { void import('./engineLive').then((E) => E.afterLoad(mpv, { anime: isAnime, w: video.videoWidth, h: video.videoHeight })); if (mem?.extAudio?.length) void import('./extTracks').then((X) => X.reattachAudio(mpv, key)); }, { once: true });
  video.addEventListener('loadedmetadata', () => {
    timeEnd.textContent = fmtTime(video.duration); applyAspect(); applyTransform(false); drawMarks();  /* (not kept: the video's own picture is read back below, not written over) */
    { const sc = startChoice({ startAt: src.startAt, mem, duration: video.duration, resume: P.resume, autoResumeAsk: P.autoResumeAsk, mpv: !!mpv }); if (sc.seek !== undefined) video.currentTime = sc.seek;
      // (Where it starts said in a pill, never a question in its way: «Restart», or «Resume» when it started over.)
      if (sc.resumed !== undefined || sc.offer !== undefined) offs.push(resumePill(root, { ...sc, seek: (s) => { seekTo(s); showControls(); }, top: () => Math.max(12, top.getBoundingClientRect().bottom + 8) })); }
    // («Precise seeking»: every seek on its exact frame, the drags' too — else mpv's own, exact for a jump to a time.)
    if (mpv && P.preciseSeek) mpv.set('hr-seek', 'yes');
    if (mem?.speed) setSpeed(mem.speed); S.restoreTiming();
    restorePicture();
    if (openPaused) { video.pause(); showControls(); } else void video.play().catch(() => undefined);
    // (A torrent watched while it comes, on a phone: its length told, so the download keeps ~30 s of it ahead.)
    if (src.task?.kind === 'torrent' && Number.isFinite(video.duration) && video.duration > 0) { const f = src.task.files.find((g) => g.index === (src.fileIndex ?? 0)); void import('../native').then(({ ktPlugin }) => (ktPlugin() as unknown as { streamHint?(o: { id: string; fileIndex: number; duration: number; size: number }): Promise<void> } | null)?.streamHint?.({ id: src.task!.id, fileIndex: src.fileIndex ?? 0, duration: video.duration, size: f?.size ?? 0 }).catch(() => undefined)); }
    measureFps(); void checkSound(); window.setTimeout(() => void S.autoSubs(), 4000);
  }, { once: true });
  video.addEventListener('timeupdate', onTime); video.addEventListener('progress', drawBuffer);
  // (Said once, the first time a video plays: what the picture answers to — the touches on a phone, the keys on a computer.)
  const hintSeen = () => { try { return localStorage.getItem('kt.player.hint') === '1'; } catch { return true; } };
  const dismissHint = () => { window.clearTimeout(hintTimer); if (!hint.hidden) hint.hidden = true; };
  if (!hintSeen()) video.addEventListener('playing', () => { if (playerGone || hintSeen() || locked) return; try { localStorage.setItem('kt.player.hint', '1'); } catch { /* none */ } hint.textContent = t(phoneUi() ? 'playerHintTouch' : 'playerHintKeys'); hintWaits = true; hintAside(); }, { once: true });
  /** The hint never over a float nor under one: moved beside them, else it waits until they close (then its 7 s). */
  function hintAside() {
    if (!hint.textContent || playerGone) return; hint.style.left = hint.style.right = '';
    const fl = [...root.querySelectorAll<HTMLElement>('.kt-fstrip, .kt-framepad')].map((x) => x.getBoundingClientRect()).filter((q) => q.width);
    const hits = () => { if (hint.hidden) return false; const a = hint.getBoundingClientRect(); return fl.some((q) => a.left < q.right && a.right > q.left && a.top < q.bottom && a.bottom > q.top); };
    const show = () => { hint.hidden = false; if (!hits()) return true; const r = root.getBoundingClientRect(); const z = zoomOf(hint); const left = (Math.min(...fl.map((q) => q.left)) - r.left) / z;
      if (left - 36 >= 240) { hint.style.left = '24px'; hint.style.right = `${r.width / z - left + 12}px`; if (!hits()) return true; }
      hint.style.left = hint.style.right = ''; hint.hidden = true; return false; };
    if (!hintWaits && hint.hidden) return;
    if (show()) { if (hintWaits) { hintWaits = false; window.clearTimeout(hintTimer); hintTimer = window.setTimeout(dismissHint, 7000); } }
    else if (!hintWaits) { hintWaits = true; window.clearTimeout(hintTimer); }
  }

  const paintPlay = (on: boolean) => { if (chrome.paintPlay) { chrome.paintPlay(on); return; } playBtn.replaceChildren(icon(on ? 'pause' : 'play')); playBtn.setAttribute('aria-label', t(on ? 'pause' : 'play')); };
  video.addEventListener('play', () => { paintPlay(true); vis.playChanged(); });
  video.addEventListener('pause', () => { paintPlay(false); vis.playChanged(); });
  video.addEventListener('ended', () => {
    // (A stream that stopped short — the time jumped to the end with no seek — is not the end: streamGuard.ts.)
    if (guard?.earlyEnd()) return;
    if (sleepEnds === 1) { sleepEnds = 0; markWatched(true); toast(t('sleepTimerDone')); close(); return; }
    if (sleepEnds === 2) sleepEnds = 1;
    if (repeat === 'one') { video.currentTime = 0; void video.play(); return; }
    markWatched(true);
    const list = src.playlist ?? []; const i = list.findIndex((x) => x.url === src.url);
    if (list.length && (getPrefs().autoplayNext || repeat === 'all') && (i + 1 < list.length || repeat === 'all' || getPrefs().shuffle)) { neighbour(1, true); return; }
    // (The play queue's item after this one starts — any other one with shuffle on —, before the next episode's card.)
    { const qn = qx ? (getPrefs().shuffle && Q.itemOf(qx) ? Q.randomOther(qx) : Q.after(qx)) : null; if (qn) { playQueued(qn); return; } }
    if (Q.stopAtEnd()) { Q.setStopAtEnd(false); toast(t('queueStopped')); close(); return; }
    // (The next episode's card counts down over the last picture, or offers the list: the end is its.)
    if (nextH?.ended()) { showControls(); return; }
    if (getPrefs().closeAtEnd) { close(); return; }
    showControls();
  });
  // (A stream's network trouble — a dropped connection, an expired address, offline — is streamGuard.ts's; what is
  // left is the file's.)
  video.addEventListener('error', () => { if (guard?.onError()) return; fileError(); });
  function fileError() { const err = video.error; if (!mpv && !converted && !pictureTried && (err?.code === 4 || err?.code === 3)) { void import('./transcode').then(async (T) => { if (T.canConvert()) { const c = await import('./compat'); const pr = await c.probe(src.url).catch(() => null); if (pr) tracksFound = pr; if (await startPicture(T.pictureProblem(pr?.video) ?? (pr?.video?.codec ?? '?').toUpperCase(), Math.max(0, pr?.audio.findIndex((a) => a.isDefault) ?? 0), pr?.duration)) return; } const why = await fetch(src.url, { method: 'HEAD' }).then((r) => (r.ok ? '' : `HTTP ${r.status}`), (e2: unknown) => String((e2 as Error).message ?? e2)).catch(() => '');
        if (why) toast(t('playerSourceFailed', { why }), 'error', 8000); else problem(err?.code === 3 ? 'damaged' : 'format', err?.message); showControls(); }); return; } if (err?.code === 4 || err?.code === 3) problem(err.code === 3 ? 'damaged' : 'format', err.message); else toast(t('stateFailed'), 'error', 7000); showControls(); }
  // (Never a silent black screen: a file with no audio track, or whose picture does not decode, is said plainly —
  // health.ts, loaded after the first frame.)
  let healthOff: (() => void) | null = null;
  video.addEventListener('playing', () => { if (healthOff || playerGone) return; healthOff = () => undefined; void import('./health').then((H) => { if (playerGone) return; healthOff = H.watchHealth(video, { name: src.localPath ?? src.name, sound: () => ({ busy: soundChecking || !!beside || !!converted, tracks: tracksFound ? tracksFound.audio.length : null }), pictureBusy: () => !!converted || soundChecking, mpvTracks: mpv ? () => (mpv.tracksKnown() ? mpv.tracks() : null) : undefined, onNoAudio: (k) => notice(k === 'none' ? t('fileNoAudio') : t('fileNoSound')), onNoPicture: () => problem('damaged') }); }); });
  // (A small notice over the picture, under the top bar: told for a few seconds, the video goes on.)
  let noticeTimer = 0;
  function notice(text: string) { let el = root.querySelector<HTMLElement>('.kt-notice'); if (!el) { el = h('div', { class: 'kt-notice', role: 'status' }); root.append(el); } el.textContent = text; el.hidden = false; window.clearTimeout(noticeTimer); noticeTimer = window.setTimeout(() => { el!.hidden = true; }, 6000); }
  function problem(kind: 'damaged' | 'format', detail?: string) {
    const tk = src.task; const again = tk && ((tk.kind === 'http' && tk.source.url) || (tk.kind === 'torrent' && tk.source.magnet)) ? () => void redownload(tk) : undefined;
    void import('./health').then((H) => H.problemSheet(kind, { openWith: () => void openWith(), redownload: kind === 'damaged' ? again : undefined, detail: detail || undefined }));
  }
  async function redownload(tk: Task) {
    const E = await import('../engine'); const name = E.displayName(tk);
    const { confirmSheet } = await import('../ui/askFirst'); if (!(await confirmSheet(t('redownload'), [t('confirmRedownload', { name })], t('redownload'), false))) return;
    try { const eng = E.getEngine(); goingOn = true; close(); await eng.remove(tk.id, true); await eng.add({ source: tk.source, dir: tk.dir, name: tk.kind === 'http' ? name : undefined, meta: tk.meta }); toast(t('taskAdded', { name })); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  }
  // Waiting (torrentplayer's honest status): after a moment, why — what the swarm gives now, from how many peers.
  const waitLine = h('div', { class: 'kt-wait', role: 'status', 'aria-live': 'polite', hidden: true }); centre.append(waitLine); let waitTimer = 0;
  const waitTick = async () => {
    if (!centre.classList.contains('busy') || playerGone) { waitLine.hidden = true; return; }
    const tk = src.task; let down = 0, peers: number | undefined;
    // (PLY2: the swarm is named only while the bytes come from it — a stream of a torrent still active whose file is not
    // whole yet; a file played from the disk, or one that just completed, never says «Waiting for peers».)
    let live = !!tk && tk.kind === 'torrent' && !src.localPath;
    if (live && tk) { const { getEngine } = await import('../engine'); const x = (await getEngine().list().catch(() => [] as Task[])).find((y) => y.id === tk.id); const { fileComplete } = await import('./source'); if (!x || fileComplete(x, src.fileIndex ?? 0) || x.state === 'paused' || x.state === 'failed') live = false; }
    if (playerGone || !centre.classList.contains('busy')) { waitLine.hidden = true; return; }
    if (!live && tk?.kind === 'torrent' && !src.localPath) { waitLine.textContent = guard?.line() ?? t('waitBuffering'); waitLine.hidden = false; fitWait(); waitTimer = window.setTimeout(() => void waitTick(), 1000); return; }
    if (live && tk?.kind === 'torrent') {
      const d = window.kurokawaTools as unknown as { streamStats?(o: { id: string }): Promise<{ down: number; peers: number } | null> } | undefined;
      const st = await d?.streamStats?.({ id: tk.id }).catch(() => null);
      if (st) { down = st.down; peers = st.peers; } else { const { getEngine } = await import('../engine'); const x = (await getEngine().list().catch(() => [] as Task[])).find((y) => y.id === tk.id); if (x) { down = x.downSpeed; peers = x.peers; } }
      waitLine.textContent = guard?.line() ?? (peers === 0 ? t('waitNoPeers') : t('waitSwarm', { speed: t('perSecond', { n: formatBytes(down) }), n: localDigits(peers ?? 0) }));
    } else waitLine.textContent = guard?.line() ?? (pctNow ? t('loadingPct', { n: localDigits(pctNow) }) : t('waitBuffering'));
    waitLine.hidden = false; fitWait(); waitTimer = window.setTimeout(() => void waitTick(), 1000);
  };
  // (0.26.7) The words under the ring are drawn only where they stay above the subtitle zone: else screen readers only.
  const fitWait = () => { waitLine.classList.remove('sr'); const cs = getComputedStyle(root); const vt = parseFloat(cs.getPropertyValue('--vr-t')) || 0, vh = parseFloat(cs.getPropertyValue('--vr-h')) || root.clientHeight; const rr = root.getBoundingClientRect(); const r = waitLine.getBoundingClientRect(); if (r.bottom > rr.top + vt + vh * 0.6 || r.top < rr.top + vt - 1) waitLine.classList.add('sr'); };
  // (How much is loaded while mpv waits for data — its cache-buffering-state, 1–99 % —: in the ring, and «Loading 42%»
  // for screen readers; asked twice a second while the ring shows.)
  const pctEl = h('b', { class: 'kt-loadpct', 'aria-hidden': 'true', hidden: true }); centre.append(pctEl); let pctNow = 0; let pctTimer = 0;
  const pctTick = async () => {
    pctTimer = 0; if (!mpv || playerGone || !centre.classList.contains('busy')) { pctNow = 0; pctEl.hidden = true; return; }
    const v = Math.round(Number(await mpv.get('cache-buffering-state').catch(() => null)));
    if (playerGone || !centre.classList.contains('busy')) { pctNow = 0; pctEl.hidden = true; return; }
    pctNow = v >= 1 && v <= 99 ? v : 0; pctEl.hidden = !pctNow; if (pctNow) pctEl.textContent = `${localDigits(pctNow)}%`;
    pctTimer = window.setTimeout(() => void pctTick(), 500);
  };
  const pctStop = () => { window.clearTimeout(pctTimer); pctTimer = 0; pctNow = 0; pctEl.hidden = true; };
  const setBusy = () => { if (centre.classList.contains('busy')) return; centre.classList.add('busy'); clearTimeout(waitTimer); waitTimer = window.setTimeout(() => void waitTick(), 1500); if (mpv && !pctTimer) pctTimer = window.setTimeout(() => void pctTick(), 250); };
  const unbusy = () => { gate.stop(); centre.classList.remove('busy'); clearTimeout(waitTimer); waitLine.hidden = true; pctStop(); };
  // (0.26.7) One ring, only while playback really waits for data (mpv: paused for cache, or a seek until it lands —
  // never a paused picture whose data is there), after BUSY_DELAY so a short wait does not flicker, gone at once when
  // it ends; the words under it are for screen readers (and the first moments before any picture), never drawn over
  // the subtitles (styles: .kt-centre.busy, .kt-wait).
  const waitsNow = (): boolean => { const k = (video as unknown as { ktWaiting?: boolean }).ktWaiting; return k === undefined ? true : k; };
  const gate = busyGate({ show: setBusy, hide: () => { centre.classList.remove('busy'); clearTimeout(waitTimer); waitLine.hidden = true; pctStop(); } });
  video.addEventListener('waiting', () => { if (waitsNow()) gate.set(true); });
  video.addEventListener('kt-busy', () => gate.set(waitsNow()));
  const settled = () => { if (!mpv || !waitsNow()) unbusy(); };
  video.addEventListener('playing', settled); video.addEventListener('canplay', settled); video.addEventListener('seeked', settled);
  // (A stream — not a file on this device, not mpv's —: the spinner from the first moment, its trouble watched.)
  let guard: import('./streamGuard').Guard | null = null;
  if (!mpv && !src.localPath && /^https?:/i.test(src.url)) {
    setBusy();
    void import('./streamGuard').then((G) => {
      if (playerGone) return;
      const tk = src.task;
      const renew = src.renew ?? (tk ? async () => { const { getEngine } = await import('../engine'); const e = getEngine(); if (!e.streamUrl) throw new Error('no stream'); return e.streamUrl(tk.id, src.fileIndex ?? 0); } : undefined);
      guard = G.guardStream({ video, busy: () => centre.classList.contains('busy'), setBusy: (on) => { if (on) setBusy(); else unbusy(); }, notice, url: () => src.url, setUrl: (u) => { src.url = u; }, renew, torrent: tk?.kind === 'torrent', back: () => close(), another: src.another || src.after ? () => { const go = src.another; const hadAfter = !!src.after; close(); if (go && !hadAfter) go(); } : undefined, fileError, fmt: fmtTime, fail: (why) => rec.fail(why), quietMs: G.quietOf(getPrefs().stallWait) });
    });
  }
  // (A stream's watches — the wake after a sleep, the «taking a while» and «does this look right?» pill, a stub —:
  // streamWatch.ts, loaded for a stream only.)
  let watch: import('./streamWatch').StreamWatch | null = null;
  if (!src.localPath && /^https?:/i.test(src.url)) void import('./streamWatch').then((W) => {
    if (playerGone) return; const m = src.task?.meta ?? src.meta; const known = !!(m?.anilistId || m?.imdbId);
    watch = W.watchStream({ root, video, src, gone: () => playerGone, stream: true,
      network: !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/i.test(src.url),
      pickAnother: known || src.another ? () => streamsPanel() : null,
      // (The web view's stream: its guard asks again from where it was; mpv: opened again there, when it was playing.)
      reconnect: (at) => { if (guard) { guard.retry(); return; } if (video.paused) return; goingOn = true; close(); openPlayer({ ...src, startAt: at > 1 ? at : src.startAt, retries: 0 }); },
      // (A stub: an auto-picked stream fails over to the next; else the switcher, or the page's own list.)
      stub: () => { if (src.startup?.fail('stub')) { goingOn = true; close(); return; } video.pause(); if (known) streamsPanel(); else if (src.another) { const go = src.another; close(); go(); } },
      top: () => Math.max(12, top.getBoundingClientRect().bottom + 8) });
  });
  let lastSavedAt = -99;
  function onTime() {
    // (Nothing read while there is no video — the close's or a stream's new request emptied it: its 0 is not a place.)
    if (playerGone || video.readyState < 1) return;
    const d = video.duration || 0, c = video.currentTime;
    if (mpv) syncMpvAb(); else if (abLoops && abA !== null && abB !== null && c >= abB) video.currentTime = abA;
    paintTime(c, d);
    S.drawSubs(c);
    if (Math.abs(c - lastSavedAt) >= 5 || c < lastSavedAt) { lastSavedAt = c; void import('./returnTo').then((r) => r.touchPlayerOpen()); keepPlace(key, placeAt(c, d), src); }
    // (A stream's place as played — not a jump to the end where its data stopped short.)
    // (A place reached by the seek bar or a swipe while it is held is not played: neither watched nor the card's time.)
    const seeking = scrubbing || gesture === 'seek';
    if (d && P.markWatched && !watchedSent && !seeking && (guard ? guard.played() : c) >= watchedPoint(d, skipH?.segments() ?? [], P.watchedAt)) markWatched(false);
    // (The next episode's streams asked for shortly before the end, when that is set — src/streams/preload.ts.)
    skipH?.tick(c); if (!seeking) nextH?.tick(c, d);
    if (d && !sourcesAsked && preloadDue(c, d, cardAt(d, skipH?.segments() ?? [], nextPrefs()), preLead)) { sourcesAsked = true; const m = src.task?.meta ?? src.meta; if (m?.episode && getSettings().streamPick?.preloadNextEpisodeSources === true) void import('../streams/preload').then((x) => x.preloadNextSources(m)).catch(() => undefined); }
    // (Halfway through an episode the next one starts coming — only when the user switched that on: streams/ahead.ts.)
    if (d && !preloadSent && c / d >= 0.5) { preloadSent = true; const m = src.task?.meta ?? src.meta; if (m?.episode && (m.anilistId || m.imdbId) && getSettings().animePreloadNext === true) void import('../streams/ahead').then((x) => x.fetchNext(m)).catch(() => undefined); }
    if (sleepAt && Date.now() >= sleepAt) { video.pause(); sleepAt = 0; sleepMins = 0; toast(t('sleepTimerDone')); }
  }
  // (PERF1: the time, the seek bar and its spoken value drawn only while the controls show — they are painted again
  // the moment they come back (showControls) — and each written only when it changed: no style, layout or attribute
  // work at every timeupdate under a picture nobody's controls cover.)
  const playedEl = bar.querySelector('.kt-played') as HTMLElement; const knobEl = bar.querySelector('.kt-knob') as HTMLElement; const painted = { now: '', end: '', pct: '', max: '', val: '' };
  function paintTime(c = video.currentTime, d = video.duration || 0, force = false) {
    if (!controlsOn && !force) return;
    // (While the bar is dragged on a phone, the time follows the place dragged to, not the coarse seeks behind it.)
    if (scrubbing && scrubTo !== null && !pcUi) c = scrubTo;
    const now = fmtTime(c); if (now !== painted.now) { painted.now = now; timeNow.textContent = now; }
    // (The time left — seekDrag.ts remaining —: at the playback speed and up to the A/B loop's B, «Remaining time at the
    // playback speed»; else the file's own.)
    if (d) { const left = (adjust: boolean) => SD.remaining({ pos: c, duration: d, speed: shownRate(video) || 1, adjust, loopEnd: abLoops && abA !== null ? abB : null });
      // («Ends at» is a clock: always at the speed.)
      const end = endsAt ? t('endsAt', { t: new Date(Date.now() + left(true) * 1000).toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' }) }) : getPrefs().showRemaining ? `−${fmtTime(left(getPrefs().speedRemaining))}` : fmtTime(d); if (end !== painted.end) { painted.end = end; timeEnd.textContent = end; } }
    const pct = d ? `${Math.round(((chrome.pcSeek ? chrome.pcSeek.shownAt(c) : c) / d) * 10000) / 100}%` : '0'; if (pct !== painted.pct) { painted.pct = pct; if (d) playedEl.style.width = pct; knobEl.style.insetInlineStart = pct; }
    if (d) { const max = String(Math.round(d)); if (max !== painted.max) { painted.max = max; bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', max); } const val = String(Math.round(c)); if (val !== painted.val) { painted.val = val; bar.setAttribute('aria-valuenow', val); bar.setAttribute('aria-valuetext', now); } }
  }
  function drawBuffer() { const d = video.duration; if (!d || !controlsOn) return; let end = 0; for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 0.1 && video.buffered.end(i) > end) end = video.buffered.end(i); (bar.querySelector('.kt-buf') as HTMLElement).style.width = `${(end / d) * 100}%`; }
  const toggle = () => { if (video.paused) void video.play(); else video.pause(); };
  const setSpeed = (v: number) => { speedLocked = false; phHud.chip(null); speed = Math.max(0.1, Math.min(8, Math.round(v * 100) / 100)); video.playbackRate = speed; ctl.paint('speed'); };
  const seekTo = (s: number) => { video.currentTime = Math.max(0, Math.min(video.duration || Infinity, s)); };
  const seekBy = (dt: number, quiet = false) => { seekTo(video.currentTime + dt); if (!quiet) flashText(`${dt > 0 ? '+' : '−'}${localDigits(Math.abs(Math.round(dt)))}s`); };
  /** One frame on or back, at the video's own rate (measured as it plays; 30 until known). */
  const frameStep = (n: number) => { video.pause(); if (mpv) { mpv.command(n > 0 ? 'frame-step' : 'frame-back-step'); flashText(`${n > 0 ? '+' : '−'}1 ${t('frameShort')}`); return; } seekTo(video.currentTime + n / (fps || 30)); flashText(`${n > 0 ? '+' : '−'}1 ${t('frameShort')}`); };
  function measureFps() {
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?(cb: (now: number, m: { mediaTime: number; presentedFrames: number }) => void): number };
    // (mpv: the file's own rate, once it is open.)
    if (mpv) { void mpv.get('container-fps').then((f) => { const r = Number(f); if (r > 5 && r < 145) fps = r; }); return; }
    if (!v.requestVideoFrameCallback) return; let last: { t: number; f: number } | null = null; const rates: number[] = [];
    const cb = (_n: number, m: { mediaTime: number; presentedFrames: number }) => { if (last && m.presentedFrames > last.f && m.mediaTime > last.t) { const r = (m.presentedFrames - last.f) / (m.mediaTime - last.t); if (r > 5 && r < 145) rates.push(r); } last = { t: m.mediaTime, f: m.presentedFrames }; if (rates.length < 40 && root.isConnected) v.requestVideoFrameCallback!(cb); else if (rates.length) { rates.sort((a, b) => a - b); fps = Math.round(rates[rates.length >> 1] * 1000) / 1000; } };
    v.requestVideoFrameCallback(cb);
  }
  /** A word said for a moment at the top of the picture (the gestures' pill, phone/hud.ts). */
  function flashText(s: string, long = false) { phHud.say(s, long ? 1400 : 700); }
  /** Leaving: an episode past its watched point is marked though the last tick had not come yet; and one left for the
   *  next from its end card (`next`) is finished, however late the watched point is set. */
  function markLeft(next = false): void {
    const d = video.duration; if (!P.markWatched || watchedSent || !(d > 0)) return;
    const c = guard ? guard.played() : video.currentTime; const segs = skipH?.segments() ?? []; const due = next ? cardAt(d, segs, nextPrefs()) : null;
    if (video.ended || c >= watchedPoint(d, segs, P.watchedAt) || (due !== null && c >= due)) markWatched(false);
  }
  let preloadSent = false;
  function markWatched(end: boolean) { if (watchedSent) return; watchedSent = true; scr?.watched(); srvRep?.watched?.(); remember(key, { watched: true }); void import('../downloads/episodeCache').then((c) => c.noteWatched(src.task)); const m = src.task?.meta ?? src.meta; if (m?.anilistId && m.episode) void import('../anime/progress').then((p) => p.markWatched(m.anilistId!, m.episode!, m.title)); if (m?.imdbId) void import('../tv/library').then((l) => l.markWatched(m.imdbId!, m.season, m.episode)); void end; }
  function neighbour(dir: number, auto = false) {
    const list = src.playlist ?? []; const i = list.findIndex((x) => x.url === src.url);
    let nx = getPrefs().shuffle && dir > 0 && list.length > 1 ? list.filter((x) => x.url !== src.url)[Math.floor(Math.random() * (list.length - 1))] : list[i + dir];
    if (!nx && repeat === 'all' && list.length) nx = dir > 0 ? list[0] : list[list.length - 1];
    if (!nx && dir > 0 && !auto && nextH?.canNext()) { nextH.goNext(); return; }
    if (!nx) { if (!auto) toast(t(dir > 0 ? 'noNextFile' : 'noPreviousFile')); else showControls(); return; }
    openItem(nx, list, dir > 0 ? 1 : -1);
  }
  const playAt = (item: PlayerSource) => openItem(item, src.playlist ?? []);
  /** A playlist's file opened; a download's file still coming asked for its stream only now (views/player.ts playTaskFile).
   *  `dir` (the next or the previous one): a queue's file whose address cannot be had is skipped for the one after it
   *  in that direction, and said — the player stops only when none can be had. */
  function openItem(it: PlayerSource, list: PlayerSource[], dir: 0 | 1 | -1 = 0) {
    miniCarry = mini; goingOn = true; close();
    const after = src.after, another = src.another; const cur = src.url;
    // (A library folder's queue — views/videosLocal.ts —, a server folder's — views/videos.ts —: each file's address
    // asked for only when it plays.)
    const lazyOf = (x: PlayerSource) => (x.url.startsWith('kt-lazy:') && x.resolve ? x.resolve : x.url.startsWith('kt-local:') && x.localPath ? () => import('./files').then((F) => F.localFileUrl(x.localPath!)) : null);
    // (Those skipped are said once the next one opens — one by its name, several by their number.)
    const skipped: string[] = [];
    const saySkipped = () => { if (skipped.length) toast(skipped.length === 1 ? t('plSkipped', { name: skipped[0] }) : t('plSkippedN', { n: localDigits(skipped.length) }), 'info', 4000); };
    const start = (x: PlayerSource): void => {
      const lazy = lazyOf(x);
      if (lazy) {
        void lazy().catch(() => null).then((u) => {
          if (u) { const n = { ...x, url: u }; saySkipped(); openPlayer({ ...n, playlist: list.map((y) => (y === x ? n : y)), after, another }); return; }
          // (The one after it in the same direction — round to the other end with «Repeat all» —, never the one left.)
          skipped.push(x.name); let k = list.indexOf(x) + dir; if (repeat === 'all' && list.length) k = (k + list.length) % list.length;
          const nx = dir && k >= 0 && k < list.length && skipped.length < list.length && list[k].url !== cur ? list[k] : null;
          if (!nx) { toast(t(dir ? 'plNoneOpens' : 'playerCantPlay'), 'error'); if (dir) after?.(); return; }
          start(nx);
        }); return;
      }
      saySkipped();
      if (!(x.task && !x.localPath && x.url.startsWith('stream:/'))) { openPlayer({ ...x, playlist: list, after, another }); return; }
      void import('../engine').then((E) => E.getEngine().streamUrl?.(x.task!.id, x.fileIndex ?? 0)).catch(() => null).then((u) => {
        if (!u) { toast(t('stateFailed'), 'error'); after?.(); return; }
        const n = { ...x, url: u }; openPlayer({ ...n, playlist: list.map((y) => (y === x ? n : y)), after, another });
      });
    };
    start(it);
  }

  // ---- the system's media controls (desktop keys, a notification where the browser shows one): mediaSession.ts
  let sessionOff: (() => void) | null = null;
  // (A computer's shell: the taskbar's progress and buttons, the cover as the window's icon, mpv's system media
  // controls, Discord — deskSession.ts, loaded only where the shell has them.)
  let deskOff: (() => void) | null = null; let deskGone = false;
  {
    const list = src.playlist ?? []; const at = list.findIndex((x) => x.url === src.url); const m = src.task?.meta ?? src.meta;
    const hasNext = list.length > 1 ? at + 1 < list.length || repeat === 'all' || !!getPrefs().shuffle : !!(m?.episode && (m.anilistId || m.imdbId)) || !!qNav().next;
    const hasPrev = list.length > 1 ? at > 0 || repeat === 'all' : !!qNav().prev;
    // (C30, G24 — REX Player's: what previous and next do, the headset's and the lock screen's: the file before or
    // after (as before, the play queue's too), a seek by the double tap's amount, a chapter, play or pause, nothing.)
    const trackNext = () => { const n = qNav(); if (list.length > 1) neighbour(1); else if (n.next && (n.inQ || !nextH?.canNext())) playQueued(n.next); else nextH?.offerNow(); };
    const trackPrev = () => { const p = qNav().prev; if (list.length <= 1 && p) playQueued(p); else neighbour(-1); };
    const runMedia = (which: 'next' | 'previous') => {
      const p = getPrefs(); const r = AP.mediaRun(which, which === 'next' ? p.mediaNext : p.mediaPrev, { track: which === 'next' ? hasNext : hasPrev, chapters: chapters.length > 1 });
      if (r.kind === 'track') { if (which === 'previous') trackPrev(); else trackNext(); }
      else if (r.kind === 'seek') seekBy(r.dir * getPrefs().doubleTapSeek); else if (r.kind === 'chapter') chapterStep(r.dir); else if (r.kind === 'playpause') toggle();
    };
    const cycleRepeat = () => { const n = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off'; api.setRepeat(n); flashText(t(n === 'off' ? 'repeatOff' : n === 'all' ? 'repeatAll' : 'repeatOne')); drawTools(); };
    const ctl = { seekBy: (dt: number) => seekBy(dt), seekTo, stop: () => close(), step: P.doubleTapSeek,
      next: AP.mediaOffers(P.mediaNext ?? 'track', hasNext) ? () => runMedia('next') : undefined, previous: AP.mediaOffers(P.mediaPrev ?? 'track', hasPrev) ? () => runMedia('previous') : undefined,
      extras: { background: () => bgNow(), repeat: () => repeat, cycleRepeat, shuffle: () => !!getPrefs().shuffle, queue: Q.shuffles(list.length, !!qx),
        toggleShuffle: () => { updatePrefs({ shuffle: !getPrefs().shuffle }); flashText(getPrefs().shuffle ? t('shuffleOn') : t('shuffleOff')); drawTools(); }, frame: () => frameArt() } };
    const keys = getSettings().playerMediaKeys !== false;
    if (keys) sessionOff = mediaSessionOn(src, video, ctl);
    if (typeof (window.kurokawaTools as unknown as { playbar?: unknown } | undefined)?.playbar === 'function') void import('./deskSession').then((d) => { if (!deskGone) deskOff = d.deskSessionOn(src, video, ctl, keys); }).catch(() => undefined);
  }
  /** (C27) A small frame of the video for the lock screen and the notification (no cover known): mpv's, or the page's own picture. */
  async function frameArt(): Promise<string | null> {
    if (audioOnly() || playerGone) return null;
    let img: CanvasImageSource; let w = video.videoWidth, hh = video.videoHeight;
    if (mpv) { const d = await mpv.frame({ subs: false, format: 'jpg' }); const im = new Image(); im.src = d; await im.decode(); img = im; w = im.naturalWidth; hh = im.naturalHeight; } else img = video;
    if (!(w > 0 && hh > 0)) return null; const k = Math.min(1, 320 / Math.max(w, hh));
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(hh * k); c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    try { return c.toDataURL('image/jpeg', 0.8); } catch { return null; }
  }
  // (Away from the app: paused, unless playing on in the background was chosen or the picture floats.)
  // (The phone's floating window is this page: the video goes on there. «ktleft»: the app's own word that it was left
  // — the screen off, another app in front, the floating window closed —, heard even when the page is not told it is hidden.)
  // (C24: by kind, REX Player's — everything, sound files only, videos only —; the mini bar plays on whatever the choice.)
  function audioOnly(): boolean {
    const nm = src.localPath ?? src.name; if (AP.isAudioOnly(nm, 1, 1, false)) return true;
    // (mpv: no video track at all once its tracks are known — its picture's size comes a moment after the load.)
    if (mpv) return mpv.tracksKnown() && !mpv.tracks().some((x) => x.type === 'video');
    return AP.isAudioOnly(nm, video.videoWidth, video.videoHeight, video.readyState >= 1);
  }
  function bgNow(): boolean { return mini || AP.bgPlays(getPrefs(), audioOnly()); }
  const leftPause = () => { if (!bgNow() && !document.pictureInPictureElement && !video.paused) video.pause(); else if (!video.paused && !root.classList.contains('kt-pip')) pictureAway(true); };
  const onHidden = () => { if (document.visibilityState !== 'hidden') { if (!mini) pictureAway(false); return; } saveNow(); if (!root.classList.contains('kt-pip')) leftPause(); };
  listen(document, 'visibilitychange', onHidden); listen(window, 'ktleft', () => { saveNow(); leftPause(); });
  // (A computer's shell: paused when the window is minimised or loses the focus and played on when it is back, as
  // chosen in Settings → Window — winActivity.ts, loaded only where the shell tells the window's state.)
  let winActOff: (() => void) | null = null; let winActGone = false;
  if ((window.kurokawaTools as unknown as { onWindowActivity?: unknown } | undefined)?.onWindowActivity) void import('./winActivity').then((m) => { if (!winActGone) winActOff = m.pauseOnInactive(video, () => root.classList.contains('kt-pip') || !!document.pictureInPictureElement || !!mpv?.separate()); }).catch(() => undefined);
  // (C25, REX Player's: mpv's picture decoding off while nothing shows it — playing on in the background, the mini bar —
  // and back on return; a sound file's cover is left as it is.)
  let vidBefore: string | null = null;
  function pictureAway(off: boolean): void {
    if (!mpv) return;
    if (off) { if (vidBefore !== null || audioOnly()) return; vidBefore = ''; void mpv.get('vid').then((v) => { if (vidBefore !== '' || playerGone) return; if (!v || v === 'no' || v === 'false') { vidBefore = null; return; } vidBefore = v; mpv.set('vid', 'no'); }); return; }
    const was = vidBefore; vidBefore = null; if (was) mpv.set('vid', was);
  }

  // (The place kept the moment the page is hidden or going away — the app killed, the tab shut — not only every few seconds.)
  function placeAt(pos: number, duration: number): PlaceNow { return { pos, duration, speed, sub: S.current?.id, subDelay: S.subDelay }; }
  function saveNow() { if (!playerGone && video.currentTime > 0) keepPlace(key, placeAt(video.currentTime, video.duration)); }
  listen(window, 'pagehide', saveNow);
  // ---- controls visibility
  let scrubbing = false; let handlesHeld = 0; let scrubFrom = 0;
  // (When the bars show and hide — chromeVis.ts —: a computer's timings and holds, a phone's «Controls hide after».)
  const vis = chromeVis({ pc: pcUi, root, listen, playing: () => !video.paused && !mpv?.separate(), locked: () => locked, pip: () => root.classList.contains('kt-pip'),
    phoneMs: () => Math.max(1, getPrefs().controlsTimeout) * 1000, keyboardPauseShows: () => getPrefs().keyboardPauseShowsControls !== false,
    show: () => { const was = controlsOn; controlsOn = true; if (!was && !playerGone && video.readyState >= 1) { paintTime(); drawBuffer(); } if (!was) window.setTimeout(() => { try { if (controlsOn && !playerGone) { topEnd(); subHintSoon(); } } catch { /* the player still being built */ } }, 400); if (!was) mpv?.timeRate(200); root.classList.remove('hide-ui'); skipH?.tick(video.currentTime); },
    hide: () => { if (mpv?.separate()) return; controlsOn = false; root.classList.add('hide-ui'); hidePreview(); skipH?.tick(video.currentTime); mpv?.timeRate(500); } });
  const showControls = () => vis.wake();
  /** (The timer never hides them while paused on a phone; a tap does — `byTap`.) */
  const hideControls = (byTap = false) => vis.hide(byTap);
  function lock(on: boolean) { locked = on; root.classList.toggle('locked', on); if (on) { root.classList.add('hide-ui'); unlocker.show(); } else showControls(); }
  if (pcUi) vis.wake(); else vis.schedule();
  // («Show controls when a video starts» off: once it plays, the picture alone — a tap or the pointer brings them.)
  if (!P.controlsOnPlay) listen(video, 'playing', () => { if (!locked && !scrubbing && !video.paused && !playerGone) hideControls(true); }, { once: true });

  // ---- seek bar (with previews of the time under the finger)
  // (Not for a torrent still coming: each preview would fetch pieces far from where it plays.)
  // (A local file's preview pictures — seekSprite.ts —, made in the background a little after playback starts.)
  // (A stream — a link, not a file here — has its frames asked for on hover instead: streamFrames.ts.)
  const canPreview = () => getPrefs().seekPreview && !(src.task?.kind === 'torrent' && src.task.state !== 'done') && (src.localPath ? canMakePreviews(src.localPath) : /^https?:/i.test(src.url) && canMakePreviews(src.url));
  let sheets: import('./thumbs').PreviewSource | null = null;
  const ensurePreview = (): SeekPreview => { if (!preview) { preview = new SeekPreview(sheets, fmtTime, () => (video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9), chrome.pcSeek ? chrome.pcSeek.chapterLine : chapterName); bar.parentElement!.append(preview.el); } return preview; };
  // (An HDR picture — mpv says PQ or HLG — tone-mapped in its previews, or they come out grey and washed.)
  video.addEventListener('playing', () => window.setTimeout(async () => { if (playerGone || sheets || !canPreview() || !(video.duration > 0)) return; const hdr = !!mpv && /^(pq|hlg)$/.test((await mpv.get('video-dec-params/gamma').catch(() => null)) ?? ''); if (playerGone || sheets) return; if (src.localPath) { const sp = new SpriteSheets(src.localPath, video.duration, hdr); sheets = sp; void sp.start(video.currentTime, mayMakeNow); } else if (Number.isFinite(video.duration)) { const m = await import('./streamFrames').catch(() => null); if (!m || playerGone || sheets) return; const sf = new m.StreamFrames(src.url, src.headers, video.duration, hdr, mayMakeNow); sheets = sf; sf.onReady(() => { if (hoverX !== null && !playerGone) previewAt(hoverX); }); } if (preview) { preview.dispose(); preview = null; } }, 2000), { once: true });
  // (No picture to show — a stream coming, one that needs headers, the setting off —: the time alone, in a bubble over the bar.)
  // (A stream's frames are asked for on hover: until one is made — and when none can be — the time alone, as before, in
  // the pill (a computer) or the bubble; a made picture then swaps in where the pointer or the finger still is.)
  let hoverX: number | null = null;
  const pictureFor = (tm: number) => !!src.localPath || !!sheets?.at(tm);
  function hidePreview() { hoverX = null; preview?.hide(); bubble.hidden = true; chrome.pcSeek?.pill(null); }
  // (The chapter under the pointer or the finger, named in the pill — only while the file has chapters.)
  const chapterName = (tm: number) => chapterAt(chapters, tm, (n) => t('chapterN', { n: localDigits(n) }));
  function bubbleAt(clientX: number, t: number) { if (!video.duration) return; if (chrome.pcSeek) { chrome.pcSeek.pill(clientX, t); return; } if (!bubble.isConnected) bar.append(bubble); const r = bar.getBoundingClientRect(); bubble.hidden = false; bubble.textContent = fmtTime(t); { const name = chapterName(t); if (name) bubble.append(h('span', { class: 'kt-pill-chap', dir: 'auto' }, name)); } const w = bubble.offsetWidth || 56; bubble.style.left = `${Math.max(0, Math.min(r.width - w, clientX - r.left - w / 2))}px`; }
  const previewAt = (clientX: number) => { if (!video.duration) return; if (chrome.pcSeek?.onDot(clientX)) { hidePreview(); return; } hoverX = clientX; const f = fracAt(clientX); if (!canPreview() || !pictureFor(f * video.duration)) { preview?.hide(); bubbleAt(clientX, f * video.duration); return; } bubble.hidden = true; chrome.pcSeek?.pill(null); const rr = bar.parentElement!.getBoundingClientRect(); ensurePreview().show(f * video.duration, clientX - rr.left, rr.width); };
  const fracAt = (clientX: number) => { const r = bar.getBoundingClientRect(); const rtl = getComputedStyle(bar).direction === 'rtl'; let f = (clientX - r.left) / r.width; if (rtl) f = 1 - f; return Math.max(0, Math.min(1, f)); };
  // (A tap within 8 px of a bookmark lands on it: seekDrag.ts.)
  const tapTime = (clientX: number) => SD.snapToBookmark(fracAt(clientX) * video.duration, marks.map((m) => m.t), bar.getBoundingClientRect().width, video.duration);
  const seekToX = (clientX: number) => { if (video.duration) seekTo(tapTime(clientX)); };
  /** Where time `tm` is on the bar, as a clientX (the preview follows the place, not the finger, in a relative drag). */
  const xAt = (tm: number) => { const r = bar.getBoundingClientRect(); const f = video.duration ? Math.max(0, Math.min(1, tm / video.duration)) : 0; return r.left + (getComputedStyle(bar).direction === 'rtl' ? 1 - f : f) * r.width; };
  // (0.26.7) While the thumb is dragged: the place follows with a few coarse seeks at most (as a sideways swipe);
  // let go, an exact seek to where it was left.
  // (A phone — another player's seek bar —: a tap seeks when the finger lifts (or never, «Seek only by dragging»); a drag
  // counts from where playback was («Drag from where playback is», the default) or follows the finger; the video
  // waits while it is dragged; let go near where the drag began — «Release to cancel» — and it goes back there. A
  // computer's bar seeks where it is clicked and dragged, as before.)
  let scrubTo: number | null = null; let scrubX0 = 0; let scrubDragged = false; let scrubMoves = 0; let scrubCancel = false; let scrubPlayed = false;
  const scrubSeek = (clientX: number) => {
    const d = video.duration; if (!d) return; const P2 = getPrefs();
    scrubTo = pcUi || !P2.seekRelative ? fracAt(clientX) * d : SD.relativeTo(scrubFrom, clientX - scrubX0, bar.getBoundingClientRect().width, d, getComputedStyle(bar).direction === 'rtl');
    dragSeek.ask(scrubTo); scrubMoves++;
    scrubCancel = !pcUi && SD.inCancelZone({ on: P2.seekReleaseCancel, to: scrubTo, from: scrubFrom, duration: d, moves: scrubMoves });
    bar.classList.toggle('kt-cancel', scrubCancel);
  };
  const previewSoon = perFrame(previewAt); offs.push(previewSoon.cancel);
  const cancelNote = h('div', { class: 'kt-cancel-note', role: 'status', hidden: true }, t('seekCancelNow'));
  const cancelSaid = (on: boolean) => { if (on === !cancelNote.hidden) return; if (on) { root.querySelector('.kt-resume-pill')?.remove(); if (!cancelNote.isConnected) root.append(cancelNote); cancelNote.style.top = `${Math.max(12, top.getBoundingClientRect().bottom + 8)}px`; } cancelNote.hidden = !on; };
  // (The «Wavy» look: the played part a moving wave, flat at a pause and while dragged — waveBar.ts.)
  const wave = waveBar({ bar, root, video, dragging: () => scrubbing || gesture === 'seek', reduce: () => getPrefs().reduceMotion }); offs.push(() => wave.dispose());
  bar.addEventListener('pointerdown', (e) => { if (locked || scrubbing) return; previewSoon.cancel(); scrubbing = true; scrubFrom = video.currentTime; scrubX0 = e.clientX; scrubDragged = false; scrubMoves = 0; scrubCancel = false; scrubPlayed = false; bar.setPointerCapture(e.pointerId); bar.classList.add('kt-pressed');
    if (pcUi) { seekToX(e.clientX); previewAt(e.clientX); } e.stopPropagation(); showControls(); vis.hold('scrub', true); });
  bar.addEventListener('pointermove', (e) => {
    if (!scrubbing) { if (e.pointerType === 'mouse') previewSoon(e.clientX); return; }
    if (!pcUi && !scrubDragged) { if (Math.abs(e.clientX - scrubX0) < SD.DRAG_SLOP_PX) return; scrubDragged = true; bar.classList.add('kt-dragging'); scrubPlayed = !video.paused; if (scrubPlayed) video.pause(); }
    // («Release to cancel» in a pill under the top bar — the preview may cover the middle —, gone once the place leaves the zone.)
    scrubSeek(e.clientX); if (scrubCancel) phHud.pill(null); else flashText(fmtTime(scrubTo ?? video.currentTime)); previewSoon(scrubTo !== null ? xAt(scrubTo) : e.clientX); cancelSaid(scrubCancel);
    if (scrubTo !== null && !pcUi) paintTime(scrubTo, video.duration || 0);
  });
  // (A cancel — the browser took the finger — puts the video back where it was; a release leaves it where it was dragged.)
  const endScrub = (e: Event) => {
    if (!scrubbing) return; scrubbing = false; previewSoon.cancel(); hidePreview(); dragSeek.drop(); bar.classList.remove('kt-pressed', 'kt-dragging', 'kt-cancel'); cancelSaid(false);
    if (e.type === 'pointercancel') seekTo(scrubFrom);
    else if (!pcUi && !scrubDragged) { if (!getPrefs().seekNoTap) seekToX((e as PointerEvent).clientX); }
    else if (scrubCancel) { seekTo(scrubFrom); flashText(fmtTime(scrubFrom)); }
    else if (scrubTo !== null) { seekTo(scrubTo); chrome.pcSeek?.landed(scrubTo); }
    if (scrubPlayed) void video.play().catch(() => undefined);
    scrubTo = null; scrubCancel = false; scrubPlayed = false; vis.hold('scrub', false); };
  bar.addEventListener('pointerup', endScrub); bar.addEventListener('pointercancel', endScrub); bar.addEventListener('pointerleave', () => { vis.hold('seek', false); if (!scrubbing) { previewSoon.cancel(); hidePreview(); } });
  // (A computer: the bars held open while the pointer is on the seek bar.)
  bar.addEventListener('pointerenter', (e) => { if (pcUi && e.pointerType === 'mouse') vis.hold('seek', true); });
  // (Arrow keys on the focused bar are the window's own — one step size everywhere, not a second seek on top of it.)
  // A and B dragged along the bar (the frame shown as they move); a long press on «A/B» opens the clip sheet.
  for (const which of ['a', 'b'] as const) {
    const mk = bar.querySelector(`.kt-mark.${which}`) as HTMLElement;
    mk.addEventListener('pointerdown', (e) => { if (locked) return; e.stopPropagation(); e.preventDefault(); mk.setPointerCapture(e.pointerId); video.pause(); handlesHeld++; vis.hold('handles', true); const was = [abA, abB];
      const mv = (ev: PointerEvent) => { if (!video.duration) return; const d = video.duration; const v = Math.max(0, Math.min(d, fracAt(ev.clientX) * d));
        // (Inside the video, A always before B — 0.2 s apart, or half the room left when there is less.)
        if (which === 'a' && abB !== null) abA = Math.max(0, Math.min(v, abB - Math.min(0.2, abB / 2))); else if (which === 'a') abA = v; else if (abA !== null) abB = Math.min(d, Math.max(v, abA + Math.min(0.2, (d - abA) / 2))); else abB = v; seekTo(which === 'a' ? abA! : abB!); flashText(`${which.toUpperCase()} ${fmtTime(which === 'a' ? abA! : abB!)}`); syncAb(); };
      const up = (ev: Event) => { mk.removeEventListener('pointermove', mv); mk.removeEventListener('pointerup', up); mk.removeEventListener('pointercancel', up); handlesHeld = Math.max(0, handlesHeld - 1); if (ev.type === 'pointercancel') { [abA, abB] = was; syncAb(); } vis.hold('handles', handlesHeld > 0); };
      mk.addEventListener('pointermove', mv); mk.addEventListener('pointerup', up); mk.addEventListener('pointercancel', up); });
  }

  // ---- gestures on the stage
  const EDGE = 28; const phoneUi = (): boolean => !document.documentElement.classList.contains('pc');
  let pressTimer = 0; let pressing = false; let heldSpeed = 0; let gesture: 'none' | 'seek' | 'volume' | 'bright' | 'pinch' | 'speed' | 'subdrag' | 'subpinch' | 'multi' = 'none'; let speedStart = 1; let lastCtrlTap = 0; let start = { x: 0, y: 0, t: 0, vol: 1, br: 1, at: 0 }; const pts = new Map<number, { x: number; y: number }>(); let pinchPrev = 0; let pinchMid = { x: 0, y: 0 }; let pinchAt = 0; let pinchOn = false; let pinchPan = { x: 0, y: 0 }; let zoomLog = 0; let moved = false; let edgeStart = false; let track = new Track(0, 0);
  let seekAcc = { side: 0, total: 0, timer: 0 }; let tapBase: number | null = null; let rampTimer = 0; let heldBase = 0; let subSeek: 'off' | 'armed' | 'done' = 'off';
  // (A9) The held speed locked (kept after the finger lifts); four fingers tapped together; the subtitle mpv draws under the finger.
  let speedLocked = false; let lockHintTimer = 0; let four: { at: number; from: Map<number, { x: number; y: number }> } | null = null; let subHit = false; let subG = { p0: 0, s0: 0, d0: 0 };
  // (REX port) Which line the finger has — the main one or mpv's second, a picture subtitle or text —, its lines and
  // scale for the drag's limit; whether the held speed was changed by a swipe (only then kept).
  let subWho: { second: boolean; bitmap: boolean; lines: number; scale: number } = { second: false, bitmap: false, lines: 1, scale: 1 }; let holdSwiped = false;
  /** The phone felt (the system's touch-feedback setting decides): a long press, or a tick. */
  const haptic = (kind: 'long' | 'tick'): void => { if (phoneUi()) void (ktPlugin() as unknown as { haptic?(o: { kind: string }): Promise<void> } | null)?.haptic?.({ kind }).catch(() => undefined); };
  /** The rate moved to `to` in a few quick steps (no stutter of the sound's filters). */
  const rampRate = (to: number): void => { window.clearTimeout(rampTimer); const steps = GM.rampSteps(video.playbackRate || speed, to); const next = (): void => { video.playbackRate = steps.shift()!; if (steps.length) rampTimer = window.setTimeout(next, GM.RAMP_STEP_MS); }; next(); };
  /** «Swipe up to lock», after 2 s of holding, the first three times only. */
  const lockHintSoon = (): void => { window.clearTimeout(lockHintTimer); if (hud || speedLocked || getPrefs().speedLockHints >= GM.LOCK_HINTS) return; lockHintTimer = window.setTimeout(() => { if (!pressing || speedLocked) return; updatePrefs({ speedLockHints: getPrefs().speedLockHints + 1 }); phHud.pill(`${localDigits(heldSpeed)}× ⇆\n${t('speedLockHint')}`); }, GM.LOCK_HINT_AFTER_MS); };
  /** Whether a touch at (`x`, `y`) starts on a line mpv draws (asked as the finger lands): the main text line, else a
   *  picture subtitle's usual place (PGS, VobSub — no text to measure), else mpv's second line. */
  function probeSub(x: number, y: number): void {
    const P0 = getPrefs(); if (!mpv || !phoneUi() || !S.subOn() || (P0.subDragOn !== true && P0.subPinch === false)) return; const m = mpv; const r = stage.getBoundingClientRect(); const cs = getComputedStyle(root); const vrT = parseFloat(cs.getPropertyValue('--vr-t')) || 0, vrH = parseFloat(cs.getPropertyValue('--vr-h')) || r.height;
    const names = ['sub-text', 'sub-pos', 'sub-scale', 'current-tracks/sub/codec', 'sub-start', 'secondary-sid', 'secondary-sub-text', 'secondary-sub-pos', 'secondary-sub-scale'];
    void Promise.all(names.map((n) => m.get(n).catch(() => null))).then(([tx, pos, sc, codec, st, sid2, tx2, pos2, sc2]) => {
      if (!pts.size) return; const yy = y - r.top, xx = x - r.left; const inBox = (b: { top: number; bottom: number } | null) => !!b && yy >= b.top && yy <= b.bottom;
      const p1 = Number(pos ?? P0.subPos), s1 = Number(sc ?? P0.subSize / 100); const l1 = GM.subLines(tx);
      if (l1 && inBox(GM.subBox({ lines: l1, pos: p1, scale: s1, vrT, vrH }))) { subWho = { second: false, bitmap: false, lines: l1, scale: s1 }; subHit = true; return; }
      if (!l1 && GM.isBitmapCodec(codec) && st != null) { const b = GM.bitmapSubBox(p1, s1, vrT, vrH, r.width); if (b && inBox(b) && xx >= b.left && xx <= b.right) { subWho = { second: false, bitmap: true, lines: 2, scale: s1 }; subHit = true; return; } }
      const l2 = GM.subLines(tx2); const s2 = Number(sc2 ?? 1);
      if (Number(sid2 ?? 0) > 0 && l2 && inBox(GM.subBox({ lines: l2, pos: Number(pos2 ?? 0), scale: s2, vrT, vrH }))) { subWho = { second: true, bitmap: false, lines: l2, scale: s2 }; subHit = true; }
    }).catch(() => undefined);
  }
  /** (REX port) The grabbed text line shown as held: mpv's box behind it, tinted, a little padding — and the other text
   *  line hidden meanwhile (mpv has one style for both); all put back as it was when the finger lifts. Nothing for a
   *  picture subtitle, which takes no box. */
  let grabWas: [string, string][] | null = null;
  function grabOn(): void {
    if (!mpv || grabWas || subWho.bitmap) return; const m = mpv; grabWas = [];
    const other = subWho.second ? 'sub-visibility' : 'secondary-sub-visibility';
    void Promise.all(['sub-border-style', 'sub-back-color', 'sub-shadow-offset', other].map((n) => m.get(n).catch(() => null))).then((v) => {
      if (!grabWas) return; const was = grabWas;
      ['sub-border-style', 'sub-back-color', 'sub-shadow-offset'].forEach((n, i) => { if (v[i] != null) was.push([n, v[i]!]); });
      if (v[3] != null && v[3] !== 'no') { was.push([other, v[3]]); m.set(other, 'no'); }
      m.set('sub-border-style', 'background-box'); m.set('sub-back-color', '#66808080'); m.set('sub-shadow-offset', 4);
    });
  }
  function grabOff(): void { const was = grabWas; grabWas = null; if (!mpv || !was) return; for (const [n, v] of was) mpv.set(n, v); }
  /** The drag's lowest place now — it follows the scale a pinch changes. */
  const subLimit = (scale: number): number => { const cs = getComputedStyle(root); const vrH = parseFloat(cs.getPropertyValue('--vr-h')) || stage.clientHeight; return GM.subMaxPos({ lines: subWho.lines, scale, vrT: parseFloat(cs.getPropertyValue('--vr-t')) || 0, vrH, H: stage.clientHeight }); };
  /** The second line's place and size as they are (dragged, or by its «where»). */
  const secondNow = (): { pos: number; scale: number } => { const s2 = subPrefs().second; return { pos: typeof s2.pos === 'number' ? s2.pos : s2.place === 'top' ? 0 : Math.max(0, Math.min(100, Math.round(getPrefs().subPos) - 8)), scale: s2.scale }; };
  /** (REX port) «You can move the subtitle», the first three times the controls show with a subtitle on, until it has been dragged once. */
  const subHintSoon = (): void => { const P0 = getPrefs(); if (hud || !phoneUi() || P0.subDragOn !== true || P0.subDragged || P0.subPosHints >= GM.LOCK_HINTS || !S.subOn()) return; updatePrefs({ subPosHints: P0.subPosHints + 1 }); phHud.pill(t('subDragHint'), 3000); };
  /** (REX port) The locked speed's chip, kept on screen; a tap on it lets the speed go back to the one set. */
  const lockChip = (): void => { if (!speedLocked) { phHud.chip(null); return; } phHud.chip(`${localDigits(video.playbackRate || heldSpeed)}× · ${t('speedLocked')}`, () => { speedLocked = false; phHud.chip(null); rampRate(speed); phHud.pill(`${localDigits(speed)}×`, 700); haptic('tick'); }, t('speedLockReset')); };
  stage.addEventListener('pointerdown', (e) => {
    dismissHint();
    if (locked) { unlocker.show(); return; }
    if (!pts.size) { const r0 = stage.getBoundingClientRect(); tapDownAt = performance.now(); tapMulti = false; tapEng.down(tapDownAt, e.clientX - r0.left, e.clientY - r0.top, tapEnv()); }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size > 1) tapMulti = true; stage.setPointerCapture(e.pointerId); moved = false;
    // (The screen's own edges belong to the system's Back gesture: a drag that starts there seeks nothing, changes no volume.)
    edgeStart = pts.size === 1 && (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE);
    if (pts.size === 2 && gesture === 'seek') { seekEnd(null); hidePreview(); gesture = 'none'; (stage as HTMLElement & { _seekTo?: number })._seekTo = undefined; }
    // (Four fingers down together, no menu over the picture: More, when they lift without moving.)
    if (pts.size === 4 && phoneUi() && getPrefs().fourFingerMore !== false && !document.querySelector('.sheet')) { four = { at: performance.now(), from: new Map(pts) }; window.clearTimeout(pressTimer); gesture = 'none'; return; }
    if (four) return;
    if (pts.size === 2 && subHit && phoneUi() && getPrefs().subPinch !== false) { const [a, b] = [...pts.values()]; const n2 = secondNow(); subG = { p0: subWho.second ? n2.pos : getPrefs().subPos, s0: subWho.second ? Math.round(n2.scale * 100) : getPrefs().subSize, d0: Math.hypot(a.x - b.x, a.y - b.y) }; gesture = 'subpinch'; window.clearTimeout(pressTimer); haptic('tick'); grabOn(); return; }
    if (pts.size === 2 && getPrefs().pinchZoom) { const [a, b] = [...pts.values()]; pinchPrev = Math.hypot(a.x - b.x, a.y - b.y); pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; pinchAt = performance.now(); pinchOn = false; pinchPan = { x: Math.abs(panX) > PM.maxPan(zoom) ? panX : 0, y: Math.abs(panY) > PM.maxPan(zoom) ? panY : 0 }; zoomLog = Math.log2(PM.clampZoom(zoom)); gesture = 'pinch'; window.clearTimeout(pressTimer); return; }
    // (Another finger no gesture of two takes: the touch is ignored until every finger lifts — the first finger's drag is
    // not measured from it; a running pinch goes on.)
    if (pts.size > 1) { window.clearTimeout(pressTimer); if ((gesture === 'pinch' && pts.size > 2) || gesture === 'subpinch') return; if (gesture === 'subdrag') grabOff(); if (gesture === 'volume' || gesture === 'bright') level.classList.remove('active'); gesture = 'multi'; return; }
    start = { x: e.clientX, y: e.clientY, t: video.currentTime, vol: video.volume * boost, br: brightness, at: performance.now() }; gesture = 'none'; track = new Track(e.clientX, e.clientY);
    // (KEYS1, a computer: Ctrl + drag up/down = the speed — up faster, down slower, 1× held near the start; no selection, no seek, no tap.)
    if (e.ctrlKey && e.pointerType === 'mouse' && !phoneUi() && pts.size === 1) { e.preventDefault(); gesture = 'speed'; speedStart = speed; window.clearTimeout(pressTimer); return; }
    subSeek = 'off'; subHit = false; if (pts.size === 1) probeSub(e.clientX, e.clientY);
    // (A still touch, held while playing: the speed ramps to the held one; the finger must stay within 10 px.)
    // (Off in the settings: a held finger does nothing. The speed it starts from: the one kept for this video, «Per video».)
    if (getPrefs().holdSpeedOn !== false) pressTimer = window.setTimeout(() => { const q = [...pts.values()][0]; if (moved || pts.size !== 1 || !q || Math.hypot(q.x - start.x, q.y - start.y) >= GM.LONG_PRESS_STILL_PX || video.paused) return; pressing = true; holdSwiped = false; const P0 = getPrefs(); const mult = (P0.holdSpeedMemory === 'video' ? memoryOf(key)?.holdSpeed : undefined) ?? P0.longPressSpeed; heldSpeed = heldBase = speedLocked ? video.playbackRate : speed * mult; rampRate(heldSpeed); phHud.chip(null); if (P0.holdPill !== false) { if (hud) hud.hold(heldSpeed); else phHud.pill(`${localDigits(heldSpeed)}×${P0.holdSwipeSpeed ? ' ⇆' : ''}`); } else phHud.pill(null); root.classList.add('holding'); haptic('long'); lockHintSoon(); }, GM.LONG_PRESS_MS);
  });
  stage.addEventListener('pointermove', (e) => {
    if (locked) return; const p = pts.get(e.pointerId); if (!p) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (four) { const f0 = four.from.get(e.pointerId); if (f0 && Math.hypot(e.clientX - f0.x, e.clientY - f0.y) > GM.FOUR_TAP_SLOP) four = null; return; }
    if (gesture === 'subpinch') { if (pts.size === 2) { const [a, b] = [...pts.values()]; const sz0 = GM.subPinchSize(subG.s0, Math.hypot(a.x - b.x, a.y - b.y), subG.d0);
        // (mpv's second line: its own size against the main one, 0.4–1.4, kept with the dual subtitles' choices.)
        if (subWho.second) { const sz = Math.max(40, Math.min(140, sz0)); if (Math.abs(sz / 100 - secondNow().scale) > 0.001) { mpv?.set('secondary-sub-scale', Math.round(getPrefs().subSize * sz / 100) / 100); setSubPrefs({ second: { ...subPrefs().second, scale: sz / 100 } }); } phHud.pill(`${localDigits(sz)}%`, 900); }
        else { if (sz0 !== getPrefs().subSize) { updatePrefs({ subSize: sz0 }); S.applySubStyle(); } phHud.pill(`${localDigits(sz0)}%`, 900); } } return; }
    if (gesture === 'subdrag') { const vh = parseFloat(getComputedStyle(root).getPropertyValue('--vr-h')) || stage.clientHeight;
      // (Held so the whole line stays on the stage and a finger's strip of it above the bottom — the limit follows the size.)
      const pos = GM.subDragPosIn(subG.p0, e.clientY - start.y, vh, subLimit(subWho.second ? secondNow().scale * getPrefs().subSize / 100 : getPrefs().subSize / 100));
      if (subWho.second) { if (pos !== secondNow().pos) { mpv?.set('secondary-sub-pos', pos); setSubPrefs({ second: { ...subPrefs().second, pos } }); } }
      else if (pos !== getPrefs().subPos) { updatePrefs({ subPos: pos }); S.applySubStyle(); }
      phHud.pill(`${t('subPosition')} ${localDigits(pos)}%`, 900); return; }
    if (gesture === 'pinch' && pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // (Once the fingers have settled and moved apart or together: the zoom follows the distance frame by frame —
      // down to 50 %, up to 800 % —, and (REX) the picture follows the fingers' midpoint, held inside the screen.)
      if (!pinchOn) { if (performance.now() - pinchAt < GM.PINCH_SETTLE_MS || Math.abs(d - pinchPrev) <= GM.PINCH_START_PX) { pinchMid = mid; return; } pinchOn = true; }
      zoomLog = GM.pinchZoom(zoomLog, d, pinchPrev); pinchPrev = d; zoom = PM.snapZoom(2 ** zoomLog);
      const follow = getPrefs().panZoomed !== false; const sz = picSize(); // (A slider's offset past the limit as the pinch began — out of a camera cut-out — is kept, not snapped back to the centre.)
      panX = follow ? PM.panBy(panX, mid.x - pinchMid.x, sz.w, zoom, pinchPan.x) : PM.clampPan(panX, zoom, pinchPan.x); panY = follow ? PM.panBy(panY, mid.y - pinchMid.y, sz.h, zoom, pinchPan.y) : PM.clampPan(panY, zoom, pinchPan.y); pinchMid = mid;
      applyTransform(false); phHud.pill(`${localDigits(Math.round(zoom * 100))}%`, 1000); return; }
    if (gesture === 'multi') return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y; track.add(e.clientX, e.clientY);
    if (gesture === 'speed') {
      if (Math.abs(dy) > 4) moved = true;
      let v = speedStart * Math.pow(2, -dy / 150); v = Math.max(0.25, Math.min(4, Math.round(v * 20) / 20)); if (Math.abs(v - 1) < 0.08) v = 1;
      if (v !== speed) setSpeed(v); speedShown(true); return;
    }
    // Held for speed: a swipe sideways steps through the presets (the whole width about 31 of them), a tick for each.
    if (pressing) { const turn = GM.lockTurn(dy, speedLocked); if (turn) { speedLocked = turn === 'lock'; haptic('long'); window.clearTimeout(lockHintTimer); phHud.pill(`${localDigits(heldSpeed)}×\n${t(speedLocked ? 'speedLocked' : 'speedUnlocked')}`); }
      if (getPrefs().holdSwipeSpeed) { const v = GM.presetSpeed(heldBase, dx, stage.getBoundingClientRect().width); if (v !== heldSpeed) { heldSpeed = v; holdSwiped = true; window.clearTimeout(rampTimer); video.playbackRate = v; haptic('tick'); if (getPrefs().holdPill !== false || speedLocked) { if (hud) hud.hold(v); else phHud.pill(`${localDigits(v)}× ⇆${speedLocked ? `\n${t('speedLocked')}` : ''}`); } } } return; }
    // (A sideways swipe begun in the top or bottom quarter with a subtitle on: the line before or the next one, once.)
    if (subSeek === 'armed') { if (Math.abs(dx) > GM.SUB_SEEK_PX) { subSeek = 'done'; S.subLine(dx > 0 ? -1 : 1); haptic('long'); } return; }
    if (subSeek === 'done') return;
    if (!moved && Math.hypot(dx, dy) > 18) { moved = true; window.clearTimeout(pressTimer); }
    if (!moved) return;
    if (edgeStart && gesture === 'none') return;
    const r = stage.getBoundingClientRect(); const left = start.x < r.left + r.width / 2; const volSide = getPrefs().swapSides ? left : !left;
    // (0.26.7, gestureMath.ts: 20 px and one axis leading by 1.5× before a drag is classed; a sideways one seeks once it
    // is 30 px long, flat enough and past 100 ms; a vertical one that starts on an edge or a bar is the system's.)
    if (gesture === 'none' && subHit && getPrefs().subDragOn === true && Math.abs(dy) >= GM.AXIS_PX && Math.abs(dx) * GM.SUB_CLAIM < Math.abs(dy) * 2) { gesture = 'subdrag'; subG = { p0: subWho.second ? secondNow().pos : getPrefs().subPos, s0: getPrefs().subSize, d0: 0 }; window.clearTimeout(pressTimer); haptic('long'); grabOn(); if (!getPrefs().subDragged) updatePrefs({ subDragged: true }); return; }
    if (gesture === 'none') { const axis = GM.axisOf(dx, dy); if (zoom > 1 && e.pointerType === 'touch' && getPrefs().panZoomed !== false) gesture = 'pinch'; else if (axis === 'x') { if (GM.seekStarts(dx, dy, performance.now() - start.at) && phoneUi() && getPrefs().subtitleSwipe !== false && GM.inSubSeekZone(start.y - r.top, r.height) && S.subOn()) { subSeek = 'armed'; return; } if (!getPrefs().swipeSeek) gesture = 'none'; else if (GM.seekStarts(dx, dy, performance.now() - start.at)) { gesture = 'seek'; seekBegin(); } else return; } else if (axis === 'y') { gesture = !phoneUi() || GM.nearEdge(start.x - r.left, start.y - r.top, r.width, r.height) ? 'none' : volSide ? (getPrefs().swipeVolume ? 'volume' : 'none') : (getPrefs().swipeBrightness ? 'bright' : 'none'); if (gesture === 'volume' || gesture === 'bright') levelsBegin(gesture); else if (gesture === 'none') { edgeStart = true; return; } } else return; }
    if (gesture === 'pinch' && getPrefs().panZoomed !== false) { const sz = picSize(); panX = PM.panBy(panX, e.clientX - p.x, sz.w, zoom); panY = PM.panBy(panY, e.clientY - p.y, sz.h, zoom); applyTransform(false); }
    else if (gesture === 'seek') { const to = GM.seekTarget(start.t, dx, video.duration || 0, getPrefs().swipeSensitivity); if (phoneUi()) phHud.seek(to, start.t, video.duration || 0, chapterOf(to)); else flashText(localDigits(GM.seekText(to, start.t)), true); (stage as HTMLElement & { _seekTo?: number })._seekTo = to; dragSeek.ask(to); const pic = canPreview() && pictureFor(to); if (!pic && video.duration) { showControls(); const br0 = bar.getBoundingClientRect(); const f0 = to / video.duration; preview?.hide(); hoverX = br0.left + (getComputedStyle(bar).direction === 'rtl' ? 1 - f0 : f0) * br0.width; bubbleAt(hoverX, to); } if (pic) { bubble.hidden = true; hoverX = null; showControls(); const rr = bar.parentElement!.getBoundingClientRect(); const br = bar.getBoundingClientRect(); const f = video.duration ? to / video.duration : 0; const rtl = getComputedStyle(bar).direction === 'rtl'; ensurePreview().show(to, (br.left - rr.left) + (rtl ? 1 - f : f) * br.width, rr.width); } }
    else if (gesture === 'volume' && dev && volDrag) { devMove(e.clientY); showDevVol(left); }
    else if (gesture === 'volume') { const v = Math.max(0, Math.min(volMax(), start.vol - dy / (r.height * 0.6) * 1.5)); setVolume(v); showLevel('vol', v, left); }
    else if (gesture === 'bright' && devBright?.here) devBright.move(e.clientY);
    else if (gesture === 'bright') { brightness = Math.max(0.2, Math.min(1.6, start.br - dy / (r.height * 0.6) * 1.2)); applyFilters(); showLevel('bright', brightness, left); if (getPrefs().rememberBrightness) updatePrefs({ brightness }); }
  });
  // (0.26.7) The phone's own volume and brightness (deviceLevels.ts): the media stream's steps — the keys and the system
  // panel move the same indicator —, the boost (the player's own volume above 100 %) only on top of a full device,
  // and the window's brightness from the device's level, given back to the system when the player closes. A computer
  // keeps the player's own volume and has no brightness control.
  const dev = phoneUi() && nativePlatformIs('android') ? deviceLevels() : null; const DEV_BRIGHT = 'kt.player.deviceBrightness';
  let devVol: GM.Vol | null = null; let volDrag: ReturnType<typeof GM.volumeDrag> | null = null; let devBright: PlayerBrightness | null = null;
  const boostCap = (): number => Math.max(0, Math.round((volMax() - 1) * 100));
  // (Started once the player is built: the volume and the filters it touches are set up further down.)
  if (dev) queueMicrotask(() => { if (playerGone) return;
    // (Taken over only when the phone really answers — a build without the bridge keeps the player's own levels.)
    void dev.volume().then((v) => { if (playerGone || typeof v?.step !== 'number' || !(v.max > 0)) return; devVol = { step: v.step, max: v.max, boost: 100 }; setVolume(1); }).catch(() => undefined);
    // (REX port: «Brightness at start» — a fixed level each time the player opens, when none is remembered.)
    const carried = brightCarry && Date.now() - brightCarry.at < 120_000 ? brightCarry.v : null; brightCarry = null;
    devBright = playerBrightness(dev, { carried, startAt: getPrefs().startBrightness ?? -1, gone: () => playerGone, ready: () => { brightness = 1; applyFilters(); }, show: showBright,
      kept: () => { try { const v = localStorage.getItem(DEV_BRIGHT); return getPrefs().rememberBrightness && v ? Number(v) : null; } catch { return null; } },
      keep: (v) => { if (!getPrefs().rememberBrightness) return; try { if (v === null) localStorage.removeItem(DEV_BRIGHT); else localStorage.setItem(DEV_BRIGHT, String(v)); } catch { /* full */ } } });
    // (0.27.1: a change the player did not make — the hardware keys, another app — is only followed, not drawn: Android
    // shows its own volume panel for it, and the player's card beside it made two panels at once.)
    const unwatch = dev.watch((v) => { if (playerGone || !devVol) return; devVol = { ...devVol, step: v.step, max: v.max, boost: v.step < v.max ? 100 : devVol.boost }; if (devVol.boost === 100 && video.volume * boost > 1) setVolume(1); });
    offs.push(unwatch, () => devBright?.leave());
  });
  function levelsBegin(g: 'volume' | 'bright'): void { if (!dev) return; if (g === 'volume' && devVol) volDrag = GM.volumeDrag(devVol, start.y, boostCap()); if (g === 'bright') devBright?.begin(start.y); }
  function devMove(y: number): void { if (!dev || !volDrag || !devVol) return; const r = volDrag.move(y); if (r.step !== devVol.step) dev.setVolume(r.step); if (r.boost !== devVol.boost) setVolume(r.boost / 100); devVol = r; }
  // (C31, REX Player's: the phone's volume keys, while the player shows, move this card — the device's steps, then the
  // boost — and Android's own panel stays away: MainActivity takes them when told the player is up.)
  const keysPlug = ktPlugin() as unknown as { playerKeys?(o: { on: boolean }): Promise<void> } | null;
  function playerKeys(on: boolean): void { if (nativePlatformIs('android')) void keysPlug?.playerKeys?.({ on }).catch(() => undefined); }
  listen(window, 'ktvolkey', (e: CustomEvent<number>) => {
    if (mini || playerGone) return; const dir = Math.sign(Number(e.detail)) || 0; if (!dir) return;
    if (dev && devVol) { const r = AP.volumeKey(devVol, dir, boostCap()); if (r.step !== devVol.step) dev.setVolume(r.step); if (r.boost !== devVol.boost) setVolume(r.boost / 100); devVol = r; showDevVol(!!getPrefs().swapSides); }
    else { setVolume(Math.max(0, Math.min(volMax(), video.volume * boost + dir * 0.05))); showLevel('vol', video.volume * boost, !!getPrefs().swapSides); }
  });
  queueMicrotask(() => { if (!playerGone && !mini) playerKeys(true); });
  function showDevVol(right = true): void { if (!devVol) return; const L = GM.volumeLabel(devVol); showLevel('vol', devVol.step / Math.max(1, devVol.max) + L.boost / 100, right, 1 + boostCap() / 100, L.boost ? `${t('volBoost')} +${localDigits(L.boost)}%` : `${localDigits(L.pct)}%\n${localDigits(L.steps)}`); }
  // (0.26.7) A sideways swipe seeks live as the finger moves — the picture paused meanwhile, a few coarse (keyframe)
  // seeks at most, exact ones for a short video —, lands exactly where it is let go and plays on; a second finger or a
  // cancelled touch puts it back where it began.
  const remoteSrc = !src.localPath && /^https?:/i.test(src.url) && !/^https?:\/\/(127\.0\.0\.1|localhost)/i.test(src.url);
  // («Precise seeking»: the drags land on exact frames too.)
  const dragMode = () => (getPrefs().preciseSeek ? 'exact' : GM.dragSeekMode(video.duration || 0));
  const coarseSeek = (tt: number) => { if (mpv) mpv.command('seek', tt.toFixed(3), `absolute+${dragMode()}`); else { const v = video as HTMLVideoElement & { fastSeek?(t: number): void }; if (v.fastSeek && dragMode() === 'keyframes') v.fastSeek(tt); else video.currentTime = tt; } };
  const dragSeek = GM.coalescer(coarseSeek, remoteSrc ? GM.COALESCE_REMOTE_MS : GM.COALESCE_LOCAL_MS);
  let seekWasPlaying = false;
  function seekBegin(): void { seekWasPlaying = !video.paused; if (seekWasPlaying) video.pause(); }
  /** The chapter a time is in, as n/N and its name (two chapters or more). */
  const chapterOf = (tm: number): { n: number; of: number; title: string } | null => { if (chapters.length < 2) return null; const i = chapters.findIndex((c) => tm >= c.start && tm < c.end); return i < 0 ? null : { n: i + 1, of: chapters.length, title: chapters[i].title || '' }; };
  function seekEnd(to: number | null): void { phHud.seekDone(); dragSeek.drop(); seekTo(to ?? start.t); if (seekWasPlaying) void video.play().catch(() => undefined); seekWasPlaying = false; }
  let bigTimer = 0;
  /** The brightness the finger sets, on the side opposite it; null: «Auto», the phone's own again. */
  function showBright(v: number | null): void { showLevel('bright', v ?? 0, getPrefs().swapSides ? false : true, 1, v === null ? t('levelAuto') : undefined); level.classList.toggle('auto', v === null); }
  /** The level drawn at the side of the picture while it changes (volume past the full mark and brightness too), for a
   *  moment: on the side opposite the finger (a physical side, not mirrored in Arabic; REX Player's place), at the
   *  screen's edge, 56 px wide and vertically centred, clear of the centre buttons (0.27.1). `right`: drawn at the right edge. */
  function showLevel(kind: 'vol' | 'bright', v: number, right = true, maxIn?: number, note?: string) {
    const fixed = kind === 'bright' && !!devBright?.here && devBright.fixed !== null; levelAuto.hidden = !fixed; level.classList.toggle('with-auto', fixed); level.classList.remove('auto');
    const max = maxIn ?? (kind === 'vol' ? volMax() : 1.6); const shown = video.muted && kind === 'vol' ? 0 : v;
    levelFill.style.height = `${Math.max(0, Math.min(100, (shown / max) * 100))}%`; levelPct.textContent = note ?? `${localDigits(Math.round(shown * 100))}%`;
    levelIcon.replaceChildren(icon(kind === 'bright' ? 'brightness' : shown === 0 ? 'volumeOff' : 'volume')); level.classList.toggle('left', !right); level.classList.toggle('over', kind === 'vol' && shown > 1);
    // (REX port, «Level bar grows under the finger»: wider while the swipe goes on, springing back as it ends.)
    const bounce = !!getPrefs().levelBounce && (gesture === 'volume' || gesture === 'bright'); level.classList.toggle('bounce', bounce); if (bounce) { window.clearTimeout(levelSpring); level.classList.add('active'); }
    level.hidden = false; window.clearTimeout(levelTimer); levelTimer = window.setTimeout(() => { level.hidden = true; }, fixed ? 2500 : 1000);   // (longer while «Auto» can be tapped)
  }
  /** The big button shown for a moment over hidden controls (a tap that played or paused). */
  const flashBig = () => { root.classList.add('big-flash'); window.clearTimeout(bigTimer); bigTimer = window.setTimeout(() => root.classList.remove('big-flash'), 700); };
  const runTap = (a: TapAction, side: number, shown = side) => {
    if (a === 'playpause') { toggle(); flashBig(); return; }
    if (a === 'chapter') { chapterStep(side < 0 ? -1 : 1); return; }
    // (The playlist's video before or after; mpv's own key — MBTN_LEFT_DBL, MBTN_MID_DBL, MBTN_RIGHT_DBL — for a binding
    // in mpv.conf's input lines.)
    if (a === 'next' || a === 'prev') { neighbour(a === 'next' ? 1 : -1); return; }
    if (a === 'custom') { mpv?.command('keypress', side < 0 ? 'MBTN_LEFT_DBL' : side > 0 ? 'MBTN_RIGHT_DBL' : 'MBTN_MID_DBL'); return; }
    if (a !== 'seek' && a !== 'subseek') return;
    const dir = side < 0 ? -1 : 1; const P0 = getPrefs(); const pos = video.currentTime || 0; const dur = video.duration || 0;
    if (seekAcc.side !== side || tapBase === null) { window.clearTimeout(seekAcc.timer); seekAcc = { side, total: 0, timer: 0 }; tapBase = pos; }
    const was = pos;
    // (The subtitle line before or after — the jump it made counted —; a plain seek with no subtitles.)
    if (a === 'subseek' && S.subOn()) { S.subLine(dir); window.setTimeout(() => { if (playerGone) return; seekAcc.total += Math.round((video.currentTime || 0) - was); tapShow(shown); }, 120); }
    else {
      // Seeks add up while the same side is tapped again (+10, +20, +30…) — not past the start or the end, where nothing is added.
      const step = P0.doubleTapSeek * dir; seekAcc.total = GM.dtapTotal(seekAcc.total, step, pos, dur); seekBy(step, true); tapShow(shown);
    }
    window.clearTimeout(seekAcc.timer); seekAcc.timer = window.setTimeout(() => { phHud.taps(shown, null); seekAcc = { side: 0, total: 0, timer: 0 }; tapBase = null; }, 800);
  };
  /** The double tap's feedback, in the look chosen; for «time at the top», where it lands from where the taps began.
   *  Nothing while nothing was added (at 0:00 going back, at the end going on). */
  const tapShow = (shown: number): void => { const P0 = getPrefs(); if (!seekAcc.total) { phHud.taps(shown, null); return; } const d = video.duration || 0; const to = Math.max(0, (tapBase ?? 0) + seekAcc.total); phHud.taps(shown, seekAcc.total, { look: P0.dtapLook ?? 'capsule', time: P0.dtapTime !== false, to: d > 0 ? Math.min(d, to) : to }); };
  // (REX port, tapEngine.ts) What a tap does to the controls and which zone's action it runs; a waiting toggle («Instant
  // controls» off) made when its window closes.
  let tapDownAt = 0; let tapWait = 0; let tapDone = false; /** A second finger came down during this touch: not a tap. */ let tapMulti = false;
  // (REX port, «Gestures over menus»: the menu's shade lets touches through to the picture — the subtitle dragged, the
  // volume set while its menu is open; a tap on the picture closes the menu. styles/anime.css .kt-gp.)
  const syncGp = (): void => { root.classList.toggle('kt-gp', !!getPrefs().gesturesInPanels && phoneUi()); standing(); }; syncGp();
  const tapEnv = () => ({ chromeShown: controlsOn, panelOpen: !!document.querySelector('.sheet') });
  const tapEng = new TapEngine({
    show: () => showControls(), hide: () => hideControls(true),
    action: (region, single) => {
      const P0 = getPrefs(); const a = region < 0 ? P0.tapLeft : region > 0 ? P0.tapRight : P0.tapCentre; const shown = P0.reverseDoubleTap && phoneUi() ? -region : region;
      // (One tap in the middle that plays: the controls go again as it plays, as before.)
      if (single && a === 'playpause') { const resuming = video.paused; toggle(); flashBig(); if (resuming) vis.resumeHide(); return; }
      runTap(a, region, shown);
    },
  }, () => { const r = stage.getBoundingClientRect(); const P0 = getPrefs(); const ph = phoneUi(); return { width: r.width, height: r.height, areaPct: P0.doubleTapArea, reverse: P0.reverseDoubleTap && ph, instantCentre: P0.singleTap === 'playpause', instantSides: ph && P0.singleTapSides, seekLeft: P0.tapLeft === 'seek' || P0.tapLeft === 'subseek', seekRight: P0.tapRight === 'seek' || P0.tapRight === 'subseek', instantControls: P0.instantControls !== false }; });
  const tapLater = (): void => { window.clearTimeout(tapWait); const at = tapEng.nextDeadline(); if (at !== null) tapWait = window.setTimeout(() => { if (!playerGone) tapEng.tick(performance.now(), tapEnv()); }, Math.max(0, at - performance.now()) + 5); };
  let levelSpring = 0;
  const endPointer = (e: PointerEvent) => { tapDone = false; if ((gesture === 'volume' || gesture === 'bright') && pts.size <= 1) { window.clearTimeout(levelSpring); levelSpring = window.setTimeout(() => level.classList.remove('active'), 150); } endPointerIn(e); if (!tapDone && !pts.size) tapEng.up(performance.now(), tapEnv(), false); };
  const endPointerIn = (e: PointerEvent) => {
    // (A cancel — the browser took the finger, the system's Back gesture began — is not a release: no seek is made, no tap counted; a held speed goes back.)
    const cancelled = e.type === 'pointercancel'; pts.delete(e.pointerId); window.clearTimeout(pressTimer);
    if (four) { if (pts.size === 0) { const ok = !cancelled && performance.now() - four.at < GM.FOUR_TAP_MS * 2; four = null; moved = false; if (ok) { haptic('tick'); api.sheet('more'); } } return; }
    if (gesture === 'subdrag' || gesture === 'subpinch') { if (pts.size === 0) { gesture = 'none'; moved = false; grabOff(); if (subWho.second) window.dispatchEvent(new Event('kt-subsprefs')); } return; }
    if (subSeek !== 'off') { subSeek = 'off'; moved = false; return; }
    if (pressing) { pressing = false; root.classList.remove('holding'); window.clearTimeout(lockHintTimer);
      // (Kept only when a swipe changed it: for every video, or for this one; «Reset» keeps nothing.)
      const P0 = getPrefs(); const ratio = heldSpeed && speed ? Math.round((heldSpeed / speed) * 100) / 100 : 0;
      if (holdSwiped && ratio && !cancelled) { if (P0.holdSpeedMemory === 'global') updatePrefs({ longPressSpeed: ratio }); else if (P0.holdSpeedMemory === 'video') remember(key, { holdSpeed: ratio }); }
      // (Locked: the held speed stays, its chip on screen — a tap on it, or a hold and a swipe down, lets it go —; else
      // back to the speed set, in a few steps.)
      if (speedLocked && !cancelled) { if (hud) hud.hold(null); else phHud.pill(null); lockChip(); return; }
      speedLocked = false; phHud.chip(null); rampRate(speed); if (hud) hud.hold(null); else if (P0.holdPill !== false) phHud.pill(`${localDigits(speed)}×`, 700); else phHud.pill(null); return; }
    if (gesture === 'multi') { if (pts.size === 0) { gesture = 'none'; moved = false; edgeStart = false; } return; }
    if (cancelled) { if (gesture === 'seek') { hidePreview(); (stage as HTMLElement & { _seekTo?: number })._seekTo = undefined; seekEnd(null); } if (gesture === 'pinch' && pts.size === 0) keepPicture(); if (gesture !== 'pinch' || pts.size === 0) gesture = 'none'; moved = false; edgeStart = false; return; }
    if (gesture === 'seek') { const to = (stage as HTMLElement & { _seekTo?: number })._seekTo; seekEnd(to ?? null); gesture = 'none'; hidePreview(); return; }
    if (gesture === 'speed') { gesture = 'none'; if (!moved && !cancelled) { const now0 = Date.now(); if (now0 - lastCtrlTap < 350) { setSpeed(1); speedShown(); lastCtrlTap = 0; } else lastCtrlTap = now0; } moved = false; return; }
    if (gesture === 'pinch') { if (pts.size === 0) { gesture = 'none'; keepPicture(); } return; }
    if (gesture !== 'none') { gesture = 'none'; return; }
    if (moved || locked) return;
    // (A computer's mouse — another player's stage —: a click plays or pauses at once (or, as set, shows or hides the
    // bars), two go full screen (dblclick, below); not the click that closed a menu.)
    if (hud && e.pointerType === 'mouse') { if (e.button !== 0 || dismissedJustNow()) return; if (getPrefs().pcClick === 'controls') { if (vis.visible()) vis.hide(true); else vis.wake(); return; } const resuming = video.paused; toggle(); if (resuming) vis.resumeHide(); return; }
    // Taps (tapEngine.ts): one shows or hides the controls as it lifts; two do what each zone was given (a third, a
    // fourth… keep seeking); with «single tap» on, one runs the zone's action. With «Gestures over menus» on, a tap on
    // the picture closes the menu instead.
    tapDone = true; const sheetUp = [...document.querySelectorAll<HTMLElement>('.sheet-scrim')].pop();
    if (sheetUp && getPrefs().gesturesInPanels && phoneUi()) { tapEng.up(performance.now(), tapEnv(), false); sheetUp.click(); return; }
    tapEng.up(performance.now(), tapEnv(), !tapMulti && !pts.size && performance.now() - tapDownAt < GM.LONG_PRESS_MS); tapLater();
  };
  stage.addEventListener('pointerup', endPointer); stage.addEventListener('pointercancel', endPointer);
  // (A computer's wheel over the picture: the volume ±5 % a notch, the card at the top shown — another player's stage.)
  stage.addEventListener('wheel', (e) => { if (locked) return; e.preventDefault(); if (hud && !e.ctrlKey) { if (e.metaKey || !e.deltaY) return; video.muted = false; setVolume(Math.round(Math.max(0, Math.min(volMax(), video.volume * boost + (e.deltaY < 0 ? 0.05 : -0.05))) * 100) / 100); volShown(); return; } if (e.ctrlKey) { zoom = PM.snapZoom(zoom - e.deltaY / 500); panX = PM.clampPan(panX, zoom); panY = PM.clampPan(panY, zoom); applyTransform(); } else { setVolume(Math.max(0, Math.min(volMax(), (video.volume * boost) - e.deltaY / 1000))); showLevel('vol', video.volume * boost); } showControls(); }, { passive: false });

  if (hud) stage.addEventListener('dblclick', (e) => { if (locked || (e.target as Element).closest('.kt-subs')) return; void fullscreen(); });
  // ---- picture: aspect, crop, rotation, mirroring, zoom, filters
  // (The pan is mpv's unit — a share of the zoomed picture —, so it is kept per video and as a default whatever the
  // screen; a gesture holds it inside the screen (picMath.ts), the sliders may move the picture past an edge.)
  function applyTransform(keep = true) { zoom = PM.snapZoom(zoom); assCanvas.style.transform = pic.transform({ rotate, flipH, flipV, zoom, panX, panY, crop, scaleX, scaleY, size: picSize(), fill: aspect === 'fill' }); if (keep) keepPicture(); }
  /** The picture's size on screen at 100 % (its bars left out). */
  function picSize(): { w: number; h: number } { if (picW && picH) return { w: picW, h: picH }; const r = stage.getBoundingClientRect(); return PM.fitted(r.width, r.height, (video.videoWidth || 16) / (video.videoHeight || 9)); }
  /** This video's picture as it was left — zoom and pan, the axes' stretch, turn, mirror, crop —; with no zoom or pan of
   *  its own, the default ones (REX's «Set as default»). */
  function restorePicture() { const D = getPrefs(); const own = !!mem && ((mem.zoom ?? 1) !== 1 || !!mem.panX || !!mem.panY);
    zoom = PM.snapZoom(own ? mem!.zoom ?? 1 : D.defaultZoom ?? 1); panX = own ? mem!.panX ?? 0 : D.defaultPanX ?? 0; panY = own ? mem!.panY ?? 0 : D.defaultPanY ?? 0;
    scaleX = D.advancedZoom ? PM.clampScale(mem?.scaleX ?? D.defaultScaleX ?? 1) : 1; scaleY = D.advancedZoom ? PM.clampScale(mem?.scaleY ?? D.defaultScaleY ?? 1) : 1;
    if (mem) { rotate = (mem.rotate ?? 0) as typeof rotate; flipH = !!mem.flipH; flipV = !!mem.flipV; crop = mem.crop ?? ''; }
    if (zoom !== 1 || panX || panY || scaleX !== 1 || scaleY !== 1 || rotate || flipH || flipV || crop) applyTransform(false); }
  // (Kept once a pinch or a pan ends, not at each move: the whole memory is read and written each time.)
  function keepPicture() { remember(key, { zoom, panX, panY, scaleX, scaleY, rotate, flipH, flipV, crop }); }
  function applyFilters() { pic.apply(getPrefs().filters, brightness, getPrefs().filterPreset); }
  applyFilters();
  // ---- sound: volume past 100%, the equaliser and the rest (the audio graph made when first needed)
  // (Normal at ≤ 100 % with nothing else: no graph made — or, made already, the sound straight through it. Android's
  // mpv: the preset as its audio filter, the volume up to 200 %, the delay its own. No audio graph here at all: the
  // element's own volume, never past 100 %, and playback goes on.)
  const titleKey = titleKeyOf(src); const tAudio = titleAudio(titleKey); let delayNow = tAudio?.delay ?? P.audioDelay; let mpvAf = ''; let mpvChan = mpvChannels(P.audioChannels); let mpvVolMax = phoneVolumeMax(P.volumeBoost);
  const others = () => { const p = getPrefs(); return p.eqOn || p.normalize || p.mono || p.balance !== 0 || delayNow > 0; };
  const soundNeeded = () => graphNeeded({ preset: getPrefs().audioPreset ?? 'normal', gain: boost, others: others() });
  // («Skip silences» — silence.ts —: loaded once the switch is on; `quietAf`: mpv asked to measure the level.)
  let quiet: import('./silence').SilencePlay | null = null; let quietAsked = false; let quietAf = false;
  const holding = (): boolean => pressing || hold.on || speedLocked;
  function quietNow(): void {
    if (quiet) { quiet.refresh(); return; } if (!getPrefs().skipSilence || quietAsked || playerGone) return; quietAsked = true;
    void import('./silence').then((m) => { if (playerGone) return; quiet = m.playSilences({ root, video, get: mpv ? (n) => mpv.get(n) : null, path: src.localPath, speed: () => speed, held: holding, scrubbing: () => scrubbing || gesture === 'seek', before: memoryOf(key)?.quietSaved,
      track: () => { const a = audioTracks(); if (a) for (let k = 0; k < a.length; k++) if (a[k].enabled) return k; return 0; }, level: (on) => { if (on === quietAf) return; quietAf = on; applySound(); },
      jump: (to) => { if (skipH) skipH.jump(to); else video.currentTime = to; }, marks: (q) => skipH?.setSilences(q), none: () => toast(`${t('skipSilence')}: ${t('silenceNone')}`) }); }).catch(() => { quietAsked = false; });
  }
  function applySound() {
    const p = getPrefs();
    if (mpv) { const m = mpvAudio({ preset: p.audioPreset ?? 'normal', volume: video.volume, eq: { on: p.eqOn, bands: p.eq, pre: p.eqPreamp }, normalize: p.normalize, mono: p.mono, balance: p.balance, swap: channelsOf(p.audioChannels) === 'swap', level: quietAf }); if (m.af !== mpvAf) { mpvAf = m.af; mpv.set('af', m.af); } mpv.set('audio-delay', delayNow);
      // (The channels and — the phone — the boost's ceiling, live: set only when they change, mpv opens its output again for the first.)
      const ch = mpvChannels(p.audioChannels); if (ch !== mpvChan) { mpvChan = ch; mpv.set('audio-channels', ch); }
      if (!nativePlatformIs('desktop')) { const vm = phoneVolumeMax(p.volumeBoost); if (vm !== mpvVolMax) { mpvVolMax = vm; mpv.set('volume-max', vm); if (video.volume * 100 > vm) setVolume(vm / 100); } }
      return; }
    if (!sound && (!soundNeeded() || graphFailed)) return;
    try { sound ??= new SoundGraph(video); sound.apply({ eqOn: p.eqOn, eq: p.eq, eqPreamp: p.eqPreamp, normalize: p.normalize, mono: p.mono, balance: p.balance, audioDelay: delayNow, gain: boost, preset: p.audioPreset ?? 'normal' }); } catch { sound = null; graphFailed = true; if (boost > 1) { boost = 1; video.volume = 1; } }
  }
  function setVolume(v: number) { v = clampBoost(v, volCeil); if (mpv) { video.volume = v; boost = 1; applySound(); return; } if (v > 1 && !graphFailed) { video.volume = 1; boost = v; } else { video.volume = Math.min(1, v); boost = 1; } applySound(); }
  function setPreset(v: AudioPreset) { updatePrefs({ audioPreset: v }); applySound(); }
  function setDelay(v: number) { delayNow = Math.max(mpv ? -100 : 0, Math.min(mpv ? 100 : 5, v)); rememberTitleAudio(titleKey, { delay: delayNow }); applySound(); }
  video.addEventListener('play', () => sound?.resume());
  applySound();
  // (The audio track remembered for this title, chosen again when the tracks are known; a choice made is kept.)
  type ATL = { length: number; [i: number]: { enabled: boolean; label: string; language: string } };
  const trackList = (a: ATL) => Array.from({ length: a.length }, (_x, i) => ({ lang: a[i].language || '', label: a[i].label || '' }));
  let trackRestored = false;
  // (S14) None remembered: a track chosen by itself whose name holds a «Never auto-select» word (a commentary) is
  // swapped for another of its language, else the best of the reader's (subLook.ts avoidBlockedAudio).
  const avoidBlocked = (a: ATL) => { trackRestored = true; const words = getPrefs().trackBlockWords; if (!words?.length) return;
    let cur = -1; for (let k = 0; k < a.length; k++) if (a[k].enabled) cur = k; const i = avoidBlockedAudio(trackList(a), cur, blockWords(words), getPrefs().audioLangs ?? []); if (i >= 0 && !a[i].enabled) for (let k = 0; k < a.length; k++) a[k].enabled = k === i; };
  const restoreTrack = () => { if (trackRestored) return; const a = (video as HTMLVideoElement & { audioTracks?: ATL }).audioTracks; if (!a || a.length < 2) return; if (!tAudio?.track) { avoidBlocked(a); return; } trackRestored = true; const i = matchTrack(tAudio.track, trackList(a)); if (i >= 0 && !a[i].enabled) for (let k = 0; k < a.length; k++) a[k].enabled = k === i; };
  const keepTrack = (i: number) => { const a = (video as HTMLVideoElement & { audioTracks?: ATL }).audioTracks; if (!a || i < 0 || i >= a.length) return; trackRestored = true; rememberTitleAudio(titleKey, { track: { lang: a[i].language || '', label: a[i].label || '', i } });
    // (An added audio file — extTracks.ts — comes back chosen next time only while it is the one picked: another track picked, it comes back unchosen; picked again, chosen again. Its title is the place's decoded name.)
    const ext = mpv ? memoryOf(key)?.extAudio : undefined; if (ext?.length) { const label = a[i].label || ''; void import('./extTracks').then((X) => { const m = memoryOf(key); const p = ext.find((q) => X.placeName(q) === label) ?? ''; if ((m?.extAudioOn ?? '') !== p) remember(key, { extAudioOn: p }); }); } };
  if (mpv) mpv.onTracks(restoreTrack); else video.addEventListener('loadedmetadata', restoreTrack);

  // ---- keyboard (desktop): a video site's and another player's keys
  // (PL1: one key table — keyTable.ts — for every player key: the reader may change any of them in Settings → Player →
  // Shortcuts; the physical key is matched, so any keyboard layout works.)
  let printDown = 0;
  let userKeys: ((e: KeyboardEvent) => boolean) | null = null;
  if (mpv && (P.inputConf ?? '').trim()) void import('./mpvInput').then((M) => { userKeys = M.bindKeys(P.inputConf ?? '', mpv); });
  // (A computer: the play key — Space — held 350 ms plays at 2× (the speed set, when faster) until it is let go; let go
  // sooner, it plays or pauses then — another player's hold. The window losing focus lets go.)
  const hold = { code: '', timer: 0, on: false };
  const releaseHold = (): 'tap' | 'held' => { hold.code = ''; if (hold.timer) { window.clearTimeout(hold.timer); hold.timer = 0; return 'tap'; } if (hold.on) { hold.on = false; video.playbackRate = speed; hud?.hold(null); } return 'held'; };
  listen(window, 'blur', () => { if (hold.code) releaseHold(); });
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected || mini) return;
    if (e.type === 'keyup' && hold.code && e.code === hold.code) { e.preventDefault(); if (releaseHold() === 'tap' && !locked) toggle(); return; }
    if ((e.target as HTMLElement).closest('.sheet, .pcx-pop, .pcx-epd, .pcx-sw, .pcx-sb-wrap, .pcx-sb-menu, input, textarea, [contenteditable="true"]')) return;
    const k = e.key;
    // (Locked: no key does anything, as no touch does; Escape only shows the unlock button, like Back.)
    if (locked) { if (k === 'Escape') { e.preventDefault(); unlocker.show(); (unlocker.el.querySelector('button') as HTMLElement | null)?.focus(); } return; }
    if (skipH?.key(e)) return;
    // (The reader's input.conf — mpvInput.ts —: a key it binds runs mpv's command instead of the player's own.)
    if (userKeys && e.type === 'keydown' && userKeys(e)) { e.preventDefault(); return; }
    if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(k)) return;   // (undo-redo) Ctrl+Z / Ctrl+Y: Undo and Redo (ui/undo.ts); z alone stays the subtitle delay
    // (PrintScreen: often kept by the system on its way down — then only its key-up comes; one run either way.)
    const combo = KT.comboOf(e); if (!combo) return;
    if (/PrintScreen$/.test(combo)) { if (e.type === 'keyup' && Date.now() - printDown < 600) return; if (e.type === 'keydown') printDown = Date.now(); }
    else if (e.type === 'keyup') { if (/^Digit\d$/.test(combo)) jumpMarks(false); return; }
    // (keys-android, REX Player's: a TV remote's or a controller's Up, Down and centre move between the on-screen controls
    // — the first press shows them — unless given a job in Shortcuts; Left and Right seek by the double tap's amount.)
    if (e.type === 'keydown' && AP.dpadPasses(combo, KT.loadKeys(), !pcUi && nativePlatformIs('android'))) { if (!controlsOn || root.classList.contains('hide-ui')) { e.preventDefault(); showControls(); } return; }
    const act = KT.actionFor(combo, KT.loadKeys()); if (!act) return;
    if (hud && act === 'playPause') { e.preventDefault(); if (e.repeat || hold.code) return; hold.code = e.code; hold.timer = window.setTimeout(() => { hold.timer = 0; hold.on = true; video.playbackRate = Math.max(2, speed); hud.hold(video.playbackRate); }, 350); return; }
    // (A computer: a key shows no bars — a play or pause by key does, as set: chromeVis.ts.)
    if (runKey(act, e)) { e.preventDefault(); if (!pcUi) showControls(); else if (act === 'seekPercent') jumpMarks(true); }
  };
  // (A computer: the 0–9 marks over the seek bar while a digit is held, and 1.6 s after — another player's jump marks.)
  let jumpT = 0;
  function jumpMarks(on: boolean) {
    const sk = chrome.pcSeek; if (!sk) return; window.clearTimeout(jumpT);
    if (on) { vis.hold('jump', true); sk.marks(true); return; }
    jumpT = window.setTimeout(() => { sk.marks(false); vis.hold('jump', false); }, 1600);
  }
  /** One player action by its key-table id; false when it does nothing here. */
  function runKey(act: string, e: KeyboardEvent): boolean {
    switch (act) {
      case 'playPause': toggle(); break;
      case 'subPrev': S.subLine(-1); break; case 'subNext': S.subLine(1); break;
      // (A computer: the seek buttons' steps — their menu sets them —; a phone's keyboard the double tap's.)
      case 'seekFwd': seekBy(pcUi ? getPrefs().seekStepFwd : P.doubleTapSeek); break; case 'seekBack': seekBy(-(pcUi ? getPrefs().seekStepBack : P.doubleTapSeek)); break;
      case 'seekFwdLong': seekBy(getPrefs().seekStepLong); break; case 'seekBackLong': seekBy(-getPrefs().seekStepLong); break;
      case 'seekFwdShort': seekBy(getPrefs().seekStepShort); break; case 'seekBackShort': seekBy(-getPrefs().seekStepShort); break;
      case 'volUp': setVolume(Math.min(volMax(), video.volume * boost + 0.05)); volShown(); break;
      case 'volDown': setVolume(Math.max(0, video.volume * boost - 0.05)); volShown(); break;
      case 'volUpBig': setVolume(Math.min(volMax(), video.volume * boost + 0.5)); volShown(); break; case 'volDownBig': setVolume(Math.max(0, video.volume * boost - 0.5)); volShown(); break;
      case 'fullscreen': void fullscreen(); break; case 'mute': video.muted = !video.muted; volShown(); break;
      case 'frameFwd': frameStep(1); break; case 'frameBack': frameStep(-1); break;
      case 'speedUp': setSpeed(speed + 0.25); if (hud) speedShown(); break; case 'speedDown': setSpeed(speed - 0.25); if (hud) speedShown(); break; case 'speedUpFine': setSpeed(speed + 0.05); if (hud) speedShown(); break; case 'speedDownFine': setSpeed(speed - 0.05); if (hud) speedShown(); break; case 'speedReset': setSpeed(1); if (hud) speedShown(); break;
      case 'close': if (isFull()) void exitFull(); else if (pcUi) backPress(); else leaveAsk(); break;
      case 'abLoop': abPress(); break; case 'setA': markA(); break; case 'setB': markB(); break; case 'clearAb': abClear(); break; case 'abStrip': toggleAbStrip(); break;
      case 'savePicture': void saveFrame(); break; case 'savePictureClean': void saveFrame({ subs: false }); break;
      case 'shotSheet': toggleFrameStrip(false); toggleFramePad(true, 'shot'); break; case 'frameStrip': toggleFrameStrip(); break;
      case 'clipMark': clipMark(); break;
      case 'toggleShotSubs': updatePrefs({ frameSubs: getPrefs().frameSubs !== true }); window.dispatchEvent(new Event('kt-subsprefs')); flashText(getPrefs().frameSubs ? t('frameSubsOn') : t('frameSubsOff')); break;
      case 'toggleClipSubs': updatePrefs({ clipSubs: getPrefs().clipSubs !== true }); window.dispatchEvent(new Event('kt-subsprefs')); flashText(getPrefs().clipSubs ? t('stripClipSubsOn') : t('stripClipSubsOff')); break; case 'captureScenes': void captureSheet(); break;
      // (KEYS1) the audio delay ±50 ms, the zoom ±10 % (and back to 100 %), the chapters — mpv's keys.
      case 'audioDelayPlus': case 'audioDelayMinus': setDelay(Math.round((delayNow + (act === 'audioDelayPlus' ? 0.05 : -0.05)) * 100) / 100); flashText(`${t('audioDelay')}: ${localDigits(Math.round(delayNow * 1000))} ms`); break;
      case 'zoomIn': case 'zoomOut': zoom = PM.snapZoom(Math.round((zoom + (act === 'zoomIn' ? 0.1 : -0.1)) * 100) / 100); panX = PM.clampPan(panX, zoom); panY = PM.clampPan(panY, zoom); applyTransform(); flashText(`${localDigits(Math.round(zoom * 100))}%`); break;
      case 'panUp': case 'panDown': void panStep(act === 'panUp' ? 1 : -1); break;
      case 'clipLast': clipLast(); break;
      case 'rtxHdr': case 'rtxVsr': case 'hdrToSdr': if (mpv) void import('./quick').then((q) => { if (q.rtxHere(api)) q.rtxToggle(api, act as 'rtxHdr', reloadAt); }); break;
      case 'zoomReset': zoom = 1; panX = 0; panY = 0; applyTransform(); flashText(`${localDigits(100)}%`); break;
      case 'chapterNext': case 'chapterPrev': if (!chapters.length) return false; chapterStep(act === 'chapterNext' ? 1 : -1); break;
      case 'nextSub': S.cycleSub(); break; case 'prevSub': S.prevSub(); break; case 'toggleSubs': void S.toggleSubs(); break; case 'nextAudio': cycleAudio(); break; case 'prevAudio': cycleAudio(-1); break; case 'crop': cycleCrop(); break;
      case 'rotate': rotate = ((rotate + 90) % 360) as 0; applyTransform(); flashText(`${localDigits(rotate)}°`); break;
      case 'subDelayMinus': S.nudgeSub(-0.1); break; case 'subDelayPlus': S.nudgeSub(0.1); break; case 'subDelayMinusFine': S.nudgeSub(-0.05); break; case 'subDelayPlusFine': S.nudgeSub(0.05); break; case 'syncHeard': void S.liveKey('heard'); break; case 'syncSeen': void S.liveKey('open'); break;
      case 'next': if (!src.playlist?.length && (nextH?.canNext() || qNav().next)) nextEpisode(); else neighbour(1); break; case 'prev': { const p = qNav().prev; if (!src.playlist?.length && p) playQueued(p); else neighbour(-1); } break; case 'showTime': flashText(`${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`, true); break;
      case 'info': infoSheet(); break; case 'bookmark': addBookmark(); break; case 'help': shortcutsSheet(); break; case 'undoSkip': if (!skipH?.undo()) return false; break;
      case 'home': seekTo(0); break; case 'end': seekTo((video.duration || 1) - 1); break;
      case 'seekPercent': { const d = /^(Digit|Numpad)(\d)$/.exec(e.code); if (!d || !video.duration) return false; seekTo(video.duration * Number(d[2]) / 10); break; }
      // (Another player's keys: the skip button's own press, the panels, the window, the stream itself.)
      case 'skipSegment': if (e.code === 'Enter' && document.activeElement?.closest('button, a, input, select, [role=button]')) return false; if (!skipH?.skip()) return false; break;
      case 'episodes': episodesPanel(); break; case 'streams': streamsPanel(); break;
      case 'pip': if (!api.canPip()) return false; void pip(); break; case 'lock': lock(true); break; case 'stats': toggleStats(); break;
      case 'aspect': cycleAspect(); break; case 'editLayout': api.editLayout(); break; case 'gif': void cutSheet(undefined, undefined, 'gif'); break;
      case 'sleepEnd': { const on = !!sleepEnds; setSleep(on ? 'off' : 'ep'); toast(on ? t('pcxSleepOff') : t('sleepTimerEnd')); break; }
      case 'download': void downloadThis(); break; case 'reload': reloadAt(); break; case 'restartStream': void restartStream(); break;
      default: return false;
    }
    return true;
  }
  /** Ctrl+T: the first press marks the clip's start (A, the A/B strip shown), the second its end and opens the clip
   *  export with that range — the scissors' own flow. */
  function clipMark() {
    if (abA === null || abB !== null) { abA = null; abB = null; abState = { pending: null }; if (!abStrip) toggleAbStrip(true); abSetA(); return; }
    abSetB(true); if (abB !== null) void cutSheet();
  }
  listen(window, 'keydown', onKey); listen(window, 'keyup', onKey);

  // ---- A/B, aspect, screenshot, pip, fullscreen
  function abPress() { if (abA === null) { abA = video.currentTime; flashText(`A ${fmtTime(abA)}`); } else if (abB === null) { const r = AB.setB(abMarks(), video.currentTime); if (!r.ok) { flashText(t('abBAfterA')); return; } abA = r.marks.a; abB = r.marks.b; abLoops = true; flashText(`A ${fmtTime(abA ?? 0)} · B ${fmtTime(abB ?? 0)}`); ctl.paint('ab'); } else { abA = abB = null; ctl.paint('ab'); flashText(t('abOff')); } drawMarks(); abStrip?.refresh(); }
  // (A-B repeat on mpv: its own ab-loop-a/-b — the jump at B exact, never late —; the page's jump in onTime only for the <video>.)
  let abSent = '';
  function syncMpvAb() { if (!mpv) return; const on = abLoops && abA !== null && abB !== null; const k = on ? `${abA}|${abB}` : ''; if (k === abSent) return; abSent = k; mpv.set('ab-loop-a', on ? abA! : 'no'); mpv.set('ab-loop-b', on ? abB! : 'no'); }
  function drawMarks() {
    syncMpvAb();
    const d = video.duration || 1; const a = bar.querySelector('.kt-mark.a') as HTMLElement, b = bar.querySelector('.kt-mark.b') as HTMLElement; a.hidden = abA === null; b.hidden = abB === null; if (abA !== null) a.style.insetInlineStart = `${(abA / d) * 100}%`; if (abB !== null) b.style.insetInlineStart = `${(abB / d) * 100}%`;
    const rg = bar.querySelector('.kt-abrange') as HTMLElement; rg.hidden = abA === null || abB === null; if (abA !== null && abB !== null) { rg.style.insetInlineStart = `${(abA / d) * 100}%`; rg.style.width = `${((abB - abA) / d) * 100}%`; }
    bar.querySelectorAll('.kt-bm').forEach((x) => x.remove()); if (video.duration) for (const m of marks) bar.append(h('i', { class: 'kt-bm', title: m.label, style: { insetInlineStart: `${(m.t / d) * 100}%` } }));
    drawSegBar();
  }
  // ---- the floating A|B marker (Capture's segments): A where a scene starts, B where it ends → a segment of this
  // file's list (the one the Capture editor and the clip sheet use), shown as a range on the seek bar; A again before
  // B moves the start. A small pill, dragged where it suits (kept), bigger on a phone; hidden with the controls unless
  // a mark is pending. Keys on a computer: I and O. Shown on a computer by default, on a phone once switched on.
  const segSrc = src.localPath ?? src.url; let abState: AbState = { pending: null }; let segList: Segment[] = fileSegs(segSrc);
  const markerOn = () => { const m = getPrefs().abMarker ?? 'auto'; return m === 'on' || (m === 'auto' && document.documentElement.classList.contains('pc')); };
  const editable = !!src.localPath || /^blob:/.test(src.url);
  // (PL1: the A|B pill became the A/B strip — floatStrip.ts, the same component as the frame strip: A · clear · B · the
  // clip. Its A and B are the player's A/B loop's marks AND Capture's segment, so there is one A/B; its place starts
  // where the pill was left.)
  let abStrip: Strip | null = null;
  const abMarks = (): AB.AbMarks => ({ a: abA, b: abB });
  const syncAb = () => { ctl.paint('ab'); drawMarks(); abStrip?.el.classList.toggle('pending', abA !== null && abB === null); abStrip?.refresh(); };
  /** A set here (again: moved). `quiet`: from the strip (its own label shows the time). */
  function abSetA(quiet = false) { abLoops = false; const m = AB.setA(abMarks(), video.currentTime); abA = m.a; abB = m.b; abState = pressA(abState, video.currentTime); if (!quiet) flashText(`A ${fmtTime(abA ?? 0)}`); syncAb(); }
  /** B set here: only after A (else refused — the strip shakes); the segment kept for Capture too. */
  function abSetB(quiet = false) {
    const r = AB.setB(abMarks(), video.currentTime); if (!r.ok) { abStrip?.shake('b'); flashText(t(abA === null ? 'abNeedA' : 'abBAfterA')); return; }
    const swapped = r.marks.a !== abA; abA = r.marks.a; abB = r.marks.b; if (!quiet || swapped) flashText(swapped ? `A ${fmtTime(abA ?? 0)} · B ${fmtTime(abB ?? 0)}` : `B ${fmtTime(abB ?? 0)}`);
    // (Swapped: the segment is made from the two places in order.)
    if (swapped) abState = pressA({ pending: null }, abA ?? 0);
    const s2 = pressB(abState, swapped ? abB ?? 0 : video.currentTime, segList, video.duration || 0); if (s2.added) { abState = s2.state; segList = s2.segs; setFileSegs(segSrc, segList); segDone(s2.added); }
    syncAb();
  }
  function abClear() { const r = AB.clearAb(abMarks()); abA = abB = null; abState = { pending: null }; syncAb(); if (r.close) toggleAbStrip(false); else flashText(t('abOff')); }
  function toggleAbStrip(on = !abStrip) {
    abRo?.disconnect(); abRo = null; abStrip?.remove(); abStrip = null; drawTools(); if (!on) { layFloats(); return; }
    abStrip = floatStrip(root, { key: 'ab', label: t('abStrip'), legacyPos: AB.LEGACY_AB_POS, cls: 'kt-abpill', dir: 'ltr', home: (w, hh) => floatPlan(w, hh).ab ?? null, items: [
      { id: 'a', text: 'A', cls: 'kt-ab-a', label: t('abSetA'), run: () => abSetA(true), on: () => abA !== null, sub: () => (abA !== null ? fmtTime(abA) : '') },
      { id: 'clear', icon: 'close', label: t('abClearStrip'), run: () => abClear() },
      { id: 'b', text: 'B', cls: 'kt-ab-b', label: t('abSetB'), run: () => abSetB(true), on: () => abB !== null, sub: () => (abB !== null ? fmtTime(abB) : '') },
      subsItem('clip'),
      { id: 'cut', icon: 'scissors', label: t('toolCut'), disabled: () => !AB.canCut(abMarks()), run: () => void cutSheet() },
    ] });
    syncAb(); layFloats();
    // (Its times shown under A and B make it taller: the pair laid out again, never into the controls.)
    if (typeof ResizeObserver === 'function') { let hh = 0; abRo = new ResizeObserver(() => { const n = abStrip?.el.offsetHeight ?? 0; if (n && n !== hh) { hh = n; layFloats(); } }); abRo.observe(abStrip.el); }
  }
  let abRo: ResizeObserver | null = null;
  function drawSegBar() {
    bar.querySelectorAll('.kt-segr, .kt-segp').forEach((x) => x.remove()); const d = video.duration; if (!d || !isFinite(d)) return;
    segList.forEach((s, i) => bar.append(h('i', { class: 'kt-segr', 'data-n': String(i + 1), title: `${t('abSegN', { n: localDigits(i + 1) })} ${fmtTime(s.a)}–${fmtTime(s.b)}`, style: { insetInlineStart: `${(s.a / d) * 100}%`, width: `${((s.b - s.a) / d) * 100}%` } })));
    if (abState.pending !== null) bar.append(h('i', { class: 'kt-segp', style: { insetInlineStart: `${(abState.pending / d) * 100}%` } }));
  }
  const markA = () => abSetA(); const markB = () => abSetB();
  /** The new segment's card: open it in the editor, or save it as a clip now. */
  function segDone(sg: Segment) {
    root.querySelector('.kt-abdone')?.remove(); const n = segList.findIndex((x) => x.id === sg.id) + 1;
    const el = h('div', { class: 'kt-abdone', role: 'status' }, h('span', { class: 'grow' }, h('b', null, t('abSegAdded', { n: localDigits(n) })), ' ', h('bdi', { dir: 'ltr' }, `${fmtTime(sg.a)}–${fmtTime(sg.b)}`)),
      editable ? h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'open-editor', onclick: () => { el.remove(); const name = src.name; close(); void import('../capture/live').then((L) => L.openInEditor(segSrc, name)); } }, t('abOpenEditor')) : null,
      h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'save-clip', onclick: () => { el.remove(); void cutSheet(undefined, sg); } }, t('abSaveClip')),
      iconButton('close', t('close'), () => el.remove()));
    root.append(el); window.setTimeout(() => el.remove(), 9000);
  }
  offs.push(onSegs((k) => { if (k === segKey(segSrc)) { segList = fileSegs(segSrc); drawSegBar(); } }));
  if (markerOn()) requestAnimationFrame(() => { if (!playerGone && !abStrip) toggleAbStrip(true); });
  listen(window, 'kt-abmarker', () => toggleAbStrip(markerOn()));

  // (REX's ratios — 16:10, 32:9, 2.35:1, 2.39:1 too — and the reader's own, each forced on the picture: menu/picture.ts.)
  function cycleAspect() { const all = allAspects(); aspect = all[(all.indexOf(aspect) + 1) % all.length]; applyAspect(); flashText(aspectName(aspect)); remember(key, { aspect }); }
  const aspectName = (a: PlayerPrefs['aspect']) => (a === 'fit' ? t('aspectFit') : a === 'fill' ? t('aspectFill') : a === 'stretch' ? t('aspectStretch') : localDigits(a));
  function applyAspectMpv(): boolean { if (!mpv) return false; mpv.set('keepaspect', aspect !== 'stretch'); mpv.set('panscan', aspect === 'fill' ? 1 : 0); mpv.set('video-aspect-override', /^\d/.test(aspect) ? aspect : 'no'); applyTransform(false); return true; }
  // Where the picture is on the screen (its bars left out): the subtitles are placed and sized in it.
  function layoutPicture() {
    const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return;
    const vw = video.videoWidth || 0, vh = video.videoHeight || 0; let w = r.width, hh = r.height;
    if (vw && vh && aspect !== 'fill' && aspect !== 'stretch') { const ar = PM.ratioOf(aspect) || vw / vh; if (r.width / r.height > ar) w = r.height * ar; else hh = r.width / ar; }
    const l = (r.width - w) / 2, tp = (r.height - hh) / 2; const st = root.style;
    picW = w; picH = hh; st.setProperty('--vr-l', `${l}px`); st.setProperty('--vr-t', `${tp}px`); st.setProperty('--vr-w', `${w}px`); st.setProperty('--vr-h', `${hh}px`); st.setProperty('--vr-b', `${r.height - tp - hh}px`);
  }
  const stageRo = new ResizeObserver(() => layoutPicture()); stageRo.observe(stage); video.addEventListener('resize', () => layoutPicture()); video.addEventListener('loadedmetadata', () => layoutPicture());
  function applyAspect() { layoutPicture(); if (applyAspectMpv()) { ctl.paint('aspect'); return; } video.style.objectFit = aspect === 'fill' ? 'cover' : aspect === 'stretch' ? 'fill' : 'contain'; video.style.aspectRatio = ''; video.style.width = video.style.height = ''; if (/^\d/.test(aspect)) { const [w, hh] = aspect.split(':').map(Number); const r = stage.getBoundingClientRect(); const stageR = r.width / r.height, want = w / hh; if (want > stageR) { video.style.width = '100%'; video.style.height = `${(stageR / want) * 100}%`; } else { video.style.height = '100%'; video.style.width = `${(want / stageR) * 100}%`; } video.style.objectFit = 'fill'; } ctl.paint('aspect'); applyTransform(false); }
  /** The fine zoom (another player's panscan steps): a fortieth of a stop at a time, for an ultrawide's black bars. */
  // (quick.ts loaded on the first step — the shapes' panel waits for it —, then used at once.)
  let quickMod: typeof import('./quick') | null = null;
  function panStep(d: number): Promise<void> | void { if (!quickMod) return import('./quick').then((q) => { quickMod = q; if (!playerGone) panStep(d); }); zoom = quickMod.zoomStep(zoom, d); panX = PM.clampPan(panX, zoom); panY = PM.clampPan(panY, zoom); applyTransform(); flashText(`${localDigits((zoom * 100).toFixed(1))}%`); }
  /** «Clip the last seconds»: the last N seconds made into a clip at once — with or without the subtitle on, asked. */
  function clipLast() {
    const secs = getPrefs().clipLastSecs || 30;
    void import('./quick').then((q) => { const r = q.lastRange(video.currentTime, secs); if (!r) { flashText(t('clipLastShort')); return; }
      const ownSub = !!mpv && mpv.tracks().some((x) => x.type === 'sub' && !x.external && x.selected);
      q.clipLastChoose(api, { secs, subs: !!S.current || ownSub, anchor: anchorOf('cliplast'), run: (burn) => void cutSheet(undefined, undefined, undefined, { ...r, burn }) }); });
  }
  function cycleCrop() { crop = CROPS[(CROPS.indexOf(crop) + 1) % CROPS.length]; applyTransform(); flashText(crop ? `${t('cropTo')} ${localDigits(crop)}` : t('cropOff')); }
  // ---- saved frames: the camera opens the «Save frame» pad; S and a long press on the camera save at once, with the
  // choices remembered there (subtitles drawn on or not, PNG or JPG). Said «saved» only once it really is, with its name.
  const shotExt = (): 'png' | 'jpg' => (getPrefs().frameFormat === 'jpg' ? 'jpg' : 'png');
  const shotName = (ext: string) => { const s0 = video.currentTime; const hh = Math.floor(s0 / 3600), m = Math.floor((s0 % 3600) / 60), sec = Math.floor(s0 % 60), ms = Math.floor((s0 % 1) * 1000); return `${src.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'frame'} ${hh ? `${hh}.` : ''}${String(m).padStart(2, '0')}.${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}.${ext}`; };
  const shotFail = (e: unknown) => toast(t('frameSaveFailed', { why: String((e as Error)?.message ?? e).slice(0, 200) || '?' }), 'error', 8000);
  let shotBusy = false;
  /** The viewer's subtitle settings as a burnt subtitle takes them (clipArgs.ts SubStyle, plainLook): all of them — the
   *  box's opacity, the alignment as the page mirrors it, mpv's spacing, the styled-subtitle mode, the picture's size on
   *  screen — with the font's own proportions (fontCell: libass and the page size a font differently); `by` says who
   *  draws the track: the page (a loaded subtitle) or mpv (the file's own); the page's second line with its place. */
  async function subLookNow(by: 'page' | 'mpv' = 'page'): Promise<{ style: import('./clipArgs').SubStyle; second?: import('./clipArgs').SecondLook }> {
    const P = getPrefs(); const sp = subPrefs(); const fam = P.subFont || DEFAULT_SUB_FONT; const pc = document.documentElement.classList.contains('pc');
    const align = by === 'mpv' ? sp.align : !pc ? 'center' : document.documentElement.dir === 'rtl' && sp.align !== 'center' ? (sp.align === 'left' ? 'right' : 'left') : sp.align;
    let cell: number | undefined;
    try { const [C, FR] = await Promise.all([import('./clipArgs'), import('./fontResolve')]); const b = fam === FR.UTHMAN_SUB_FONT ? await (await import('./fontSources')).bundledFileBytes() : (await (await import('./fonts')).fontFiles([fam]))[fam]; cell = (b && C.fontCell(b)) || undefined; } catch { /* Inter's, then */ }
    const viewH = parseFloat(getComputedStyle(root).getPropertyValue('--vr-h')) || undefined;
    const style = { font: fam, size: P.subSize, color: P.subColor, outline: P.subOutline, outlineWidth: P.subOutlineWidth, bold: P.subBold, italic: P.subItalic, pos: P.subPos, background: P.subBackground, bgOpacity: P.subBgOpacity / 100, opacity: (P.subOpacity ?? 100) / 100, boxColor: P.subBoxColor, colorAlpha: (P.subColorAlpha ?? 255) / 255, outlineAlpha: (P.subOutlineAlpha ?? 255) / 255, align, spacing: sp.spacing, by, viewH, cell, assMode: sp.assMode };
    const two = by === 'page' ? S.secondary : null;
    return { style, ...(two?.cues.length ? { second: { cues: two.cues, place: sp.second.place, scale: sp.second.scale, ...(sp.second.place === 'pos' ? { pos: sp.second.pos ?? 10 } : {}) } } : {}) };
  }
  /** (The line on screen over its frame, as a picture to share: quoteNow.ts.) */
  async function quoteCardNow(): Promise<void> {
    if (shotBusy) return; shotBusy = true; video.pause(); const at = video.currentTime;
    try {
      const Q = await import('./quoteNow'); const frame = mpv ? await (await fetch(await mpv.frame({ subs: false, format: 'jpg' }))).blob() : await frameBlob(false, 'jpg'); if (!frame) throw new Error(t('screenshotFailed'));
      const text = S.current?.cues.length ? Q.lineAt(S.current.cues, at - S.subDelay) : mpv?.subText() ?? ''; toggleFramePad(false); await Q.quoteNow({ src, frame, text, at });
    } catch (e) { shotFail(e); } finally { shotBusy = false; }
  }
  async function saveFrame(o: { subs?: boolean; quiet?: () => void } = {}): Promise<void> {
    if (shotBusy) return; const subs = o.subs ?? getPrefs().frameSubs === true; const ext = shotExt(); const name = shotName(ext);
    // (mpv draws its own subtitles — an ASS track, the file's — into its picture; a plain line the page draws itself
    // is put on mpv's frame here, as for the web view.)
    const mpvOwn = !!mpv && !(subs && S.current && !S.current.ass);
    // (A computer: <download folder>/Screenshots/<Show>/, then the card — pc/shot.ts.)
    const desk = window.kurokawaTools as unknown as import('./pc/shot').ShotDesk | undefined;
    if (pcUi && desk?.saveBytes) {
      shotBusy = true;
      try {
        const blob = mpvOwn ? await (await fetch(await mpv!.frame({ subs, format: ext }))).blob() : await frameBlob(subs, ext); if (!blob) throw new Error(t('screenshotFailed'));
        await (await import('./pc/shot')).savePcShot(root, desk, src, blob, name); o.quiet?.();
      } catch (e) { shotFail(e); } finally { shotBusy = false; }
      return;
    }
    if (mpvOwn) {
      shotBusy = true;
      try {
        // (A12: in Pictures/Kurokawa/<Show>, then the card a computer shows — «Saved to <Show>» and Open.)
        const SH = await import('./pc/shot'); const show = SH.shotShow(src);
        const r = await mpv.screenshot({ subs, name, dir: show });
        const pl = ktPlugin() as unknown as { openWith?(o: { path?: string; url?: string; mime: string; title: string }): Promise<void> } | null;
        const where = r.path ? { path: r.path } : r.uri ? { url: r.uri } : null;
        if (o.quiet) o.quiet(); else SH.shotCard(root, { show, open: pl?.openWith && where ? () => pl.openWith!({ ...where, mime: r.mime ?? 'image/*', title: r.name }).catch(shotFail) : undefined });
      } catch (e) { shotFail(e); } finally { shotBusy = false; }
      return;
    }
    shotBusy = true;
    try {
      const blob = await frameBlob(subs, ext); if (!blob) throw new Error(t('screenshotFailed'));
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      if (o.quiet) o.quiet(); else toast(t('frameSavedName', { name }));
    } catch { toast(t('screenshotFailed'), 'error'); } finally { shotBusy = false; }
  }
  /** The frame on screen as a picture, at the VIDEO's own size. With the subtitles (PL1): through the app's ffmpeg when
   *  it is here — libass drawing the styled subtitle at that moment, with the same fonts the player resolved (the
   *  video's, beside it, the folder, the computer, the default), Arabic shaped, at the video's resolution —, else
   *  composed here: the frame, then the subtitle layer once its fonts are loaded. */
  async function frameBlob(subs: boolean, ext: 'png' | 'jpg'): Promise<Blob | null> {
    if (subs && S.current && (src.localPath || /^https?:\/\/(127\.0\.0\.1|localhost)/.test(src.url))) {
      try { const b = await ffmpegFrame(ext); if (b) return b; } catch { /* composed here, then */ }
    }
    const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; if (!c.width || !c.height) return null;
    const g = c.getContext('2d')!;
    if (mpv) { const img = new Image(); img.src = await mpv.frame({ subs: false, format: 'png' }); await img.decode(); g.drawImage(img, 0, 0, c.width, c.height); }
    else { g.filter = video.style.filter.replace(/url\([^)]*\)/g, '') || 'none'; g.drawImage(video, 0, 0); g.filter = 'none'; }
    // (The subtitles only when asked: an ASS track as libass drew it, in its own fonts; an SRT in the player's look,
    // its font loaded first.)
    if (subs) { if (S.ass) g.drawImage(assCanvas, 0, 0, c.width, c.height); else { await (await import('./subFont')).ensureFace(getPrefs().subFont || DEFAULT_SUB_FONT); await document.fonts.ready; drawCuesOn(g, c.width, c.height); } }
    if (ext === 'jpg') { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); }
    return new Promise((res) => c.toBlob(res, ext === 'jpg' ? 'image/jpeg' : 'image/png', 0.92));
  }
  /** The frame with its subtitle burnt in by ffmpeg (Capture's still route: renderStill — its fonts folder made by
   *  the same resolver), read back; null when there is no ffmpeg here. */
  async function ffmpegFrame(ext: 'png' | 'jpg'): Promise<Blob | null> {
    const [{ captureIO }, J, R] = await Promise.all([import('../capture/io'), import('../capture/job'), import('../capture/recipe')]); const io = captureIO(); if (io.kind === 'web') return null;
    const cur = S.current!; const at = video.currentTime; const id = `shot-${Date.now()}`;
    const fonts: Record<string, Uint8Array> = {}; for (let i = 0; i < S.packFonts.length; i++) { try { fonts[`pack-font-${i}.ttf`] = new Uint8Array(await (await fetch(S.packFonts[i])).arrayBuffer()); } catch { /* gone */ } }
    const source = { src: src.localPath ?? src.url, name: src.name, fonts, subtitle: { name: cur.name, ass: cur.ass ? (await import('./subFont')).styledText(cur.ass) : undefined, cues: cur.cues, delay: S.subDelay, ...(await subLookNow()) } };
    const out = await io.temp(`${id}.${ext}`, '');
    try {
      const r = await J.renderStill(source, { ...R.DEFAULT_RECIPE, subs: 'drawn', width: 0, format: ext, quality: 92 }, at, out, id, {}, io);
      const b = r.bytes ?? await io.read(out); return b && b.length > 100 ? new Blob([b as Uint8Array<ArrayBuffer>], { type: ext === 'jpg' ? 'image/jpeg' : 'image/png' }) : null;
    } finally { await io.remove(out).catch(() => undefined); }
  }
  // ---- PL1: the floating frame strip (floatStrip.ts): a frame back · the picture saved with the sheet's choices (a
  // tick on the strip, no toast over the picture) · a frame on · close; held, the camera opens the full sheet.
  let frameStrip: Strip | null = null;
  /** (PL1) The strips' subtitles toggles: pictures (the sheet's «With subtitles», one stored value) and clips (the clip
   *  sheet's «Burnt into the picture»), each told to the other controls live. Disabled, with the reason, when no
   *  subtitle can be drawn; then saving goes on without. */
  const picSubsWhy = (): string => (S.current || (mpv && mpv.tracks().some((x) => x.type === 'sub' && x.selected)) ? '' : t('stripNoSubs'));
  const clipSubsWhy = (): string => (!S.current ? t(mpv && mpv.tracks().some((x) => x.type === 'sub' && x.selected) ? 'stripSubsPicture' : 'stripNoSubs') : '');
  const subsItem = (which: 'pic' | 'clip'): import('./floatStrip').StripItem => {
    const why = which === 'pic' ? picSubsWhy : clipSubsWhy; const on = () => (which === 'pic' ? getPrefs().frameSubs === true : getPrefs().clipSubs === true);
    return { id: 'subs', icon: 'subtitles', cls: 'kt-fs-subs', label: t('stripWithSubs'), disabled: () => !!why(), pressed: () => !why() && on(),
      title: () => why() || (on() ? t('stripWithSubs') : t('stripWithoutSubs')),
      run: () => { updatePrefs(which === 'pic' ? { frameSubs: !on() } : { clipSubs: !on() }); window.dispatchEvent(new Event('kt-subsprefs')); } };
  };
  listen(window, 'kt-subsprefs', () => { frameStrip?.refresh(); abStrip?.refresh(); const sw = root.querySelector<HTMLInputElement>('.kt-shotpad .kt-fp-switch input'); if (sw) sw.checked = getPrefs().frameSubs === true; });
  function toggleFrameStrip(on = !frameStrip) {
    frameStrip?.remove(); frameStrip = null; if (on) { video.pause();
      const st: Strip = floatStrip(root, { key: 'frames', label: t('floatControls'), dir: 'ltr', items: [
        { id: 'back', icon: 'rewind', label: t('frameBack'), repeat: true, run: () => frameStep(-1) },
        { id: 'shot', icon: 'camera', label: t('frameSave'), run: () => void saveFrame({ subs: !picSubsWhy() && getPrefs().frameSubs === true, quiet: () => st.tick('shot') }), hold: () => { toggleFrameStrip(false); toggleFramePad(true, 'shot'); } },
        { id: 'fwd', icon: 'fastForward', label: t('frameForward'), repeat: true, run: () => frameStep(1) },
        subsItem('pic'),
        { id: 'close', icon: 'close', label: t('floatClose'), run: () => toggleFrameStrip(false) },
      ] }); frameStrip = st; }
    drawTools(); layFloats();
  }
  /** The camera: the «Save frame» pad on the video. */
  function screenshot() { toggleFramePad(true, 'shot'); }
  /** The lines on screen now (an SRT/VTT the page draws, and its second line) painted onto a saved frame as the page
   *  draws them (anime.css .kt-subs, .kt-cue): the picture's on-screen pixels scaled to the frame's — the size, the
   *  stroke or glow and shadow or box at its opacity, the weight, the place, the alignment and line spacing on a computer. */
  function drawCuesOn(g: CanvasRenderingContext2D, w: number, hh: number): void {
    if (!S.current || S.current.ass) return; const tm = (video.currentTime - S.subDelay) / S.speedNow(); const now = cuesAt(S.current.cues, tm); const two = S.secondary;
    const now2 = two ? cuesAt(two.cues, tm) : []; if (!now.length && !now2.length) return;
    const P = getPrefs(); const sp = subPrefs(); const pc = document.documentElement.classList.contains('pc');
    const viewH = parseFloat(getComputedStyle(root).getPropertyValue('--vr-h')) || 0; const px = viewH > 0 ? hh / viewH : hh / 720; const k = P.subSize / 100;
    const em = (sc = 1) => (viewH > 0 ? Math.min(sc === 1 ? 84 : 96, Math.max(sc === 1 ? 15 : 11, viewH * 0.058 * k * sc)) * px : hh * 0.058 * k * sc);
    const al = !pc ? 'center' : document.documentElement.dir === 'rtl' && sp.align !== 'center' ? (sp.align === 'left' ? 'right' : 'left') : sp.align;
    const x = al === 'left' ? w * 0.04 : al === 'right' ? w * 0.96 : w / 2; const ow = Math.max(0, P.subOutlineWidth) * px;
    g.save(); g.direction = 'inherit'; g.textAlign = al; g.textBaseline = 'bottom'; g.lineJoin = 'round';
    // (The text's and the outline's own opacity — the colour cards' alpha, as subtitles.ts's --sub-color and --sub-outline.)
    const fill = rgbA(P.subColor, (P.subColorAlpha ?? 255) / 255); const edge = rgbA(P.subOutline, (P.subOutlineAlpha ?? 255) / 255); const a0 = textOpacity(P.subOpacity);
    const line = (ln: string, y: number, size: number, two2: boolean) => {
      g.globalAlpha = two2 ? 0.92 * a0 : a0; // (anime.css .kt-cue2: the second line at .92 of the line's opacity)
      g.font = `${P.subItalic ? 'italic ' : ''}${P.subBold ? '800' : '600'} ${size}px "${P.subFont || DEFAULT_SUB_FONT}", 'KT Uthman', 'Inter', sans-serif`;
      // (The page's edges — anime.css .kt-cue —: the box in its colour, padded .18 / .5 em and rounded .25 em; the
      // outline's ring as a stroke twice its width under the fill; the shadow background's glow in the outline's colour
      // (its width, 1.5 × its width) and the drop shadow of «Shadow offset».)
      if (P.subBackground === 'box') { const m = g.measureText(ln).width; const l0 = al === 'left' ? x : al === 'right' ? x - m : x - m / 2; const py = size * 0.18, pxx = size * 0.5; g.fillStyle = rgbA(P.subBoxColor, P.subBgOpacity / 100); g.beginPath(); g.roundRect(l0 - pxx, y - size * 1.2 - py, m + 2 * pxx, size * 1.2 + 2 * py, size * 0.25); g.fill(); }
      if (P.subBackground === 'none' && ow > 0) { g.lineWidth = ow * 2; g.strokeStyle = edge; g.strokeText(ln, x, y - size * 0.12); }
      g.fillStyle = fill;
      // (Each shadow cast by a solid copy of the line drawn off the picture — a shadow's offset is in the picture's own
      // pixels —, so a see-through text colour neither fades its shadows nor is painted over itself: CSS text-shadow.)
      if (P.subBackground === 'shadow') { const dy = (P.subShadow ?? 1.4) * 1.43 * px; const far = hh * 4; g.fillStyle = '#000'; for (const [c0, b0, oy] of [[edge, ow, 0], [edge, ow * 1.5, 0], ['rgb(0 0 0 / .8)', 3 * px, dy]] as [string, number, number][]) { g.shadowColor = c0; g.shadowBlur = b0; g.shadowOffsetY = oy + far; g.fillText(ln, x, y - size * 0.12 - far); } g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; g.fillStyle = fill; }
      g.fillText(ln, x, y - size * 0.12);
    };
    // (Each line 1.2 em tall, its text's foot 0.12 em above the line's; the lines of a cue upward from the foot of the box.)
    const block = (ls: [string, number, boolean][], foot: number) => { let y = foot; for (const [ln, size, two2] of [...ls].reverse()) { line(ln, y, size, two2); y -= size * 1.2 + (pc ? sp.spacing * px : 0) + 2 * px; } };
    const split = (cs: typeof now, size: number, two2 = false): [string, number, boolean][] => cs.flatMap((c) => S.plain(c.text).split('\n').map((l) => [l, size, two2] as [string, number, boolean]));
    const main = split(two ? now : now.filter((c) => !c.top), em()); const topOnes = two ? split(now2, em(sp.second.scale), true) : split(now.filter((c) => c.top), em());
    const foot = hh - hh * (0.05 + Math.max(0, 100 - P.subPos) / 100);
    if (two && sp.second.place === 'above') block([...topOnes, ...main], foot);
    else {
      block(main, foot);
      // (The top row 5 % down; the second line at its own place with its top edge that share down — anime.css [data-sub2='pos'].)
      if (topOnes.length) { const tall = topOnes.reduce((a2, [, sz]) => a2 + sz * 1.2 + 2 * px, 0); const top0 = two && sp.second.place === 'pos' ? hh * Math.min(0.95, Math.max(0, (sp.second.pos ?? 10) / 100)) : hh * 0.05; block(topOnes, top0 + tall); }
    }
    g.restore();
  }
  // (The floating window: on a phone the whole app shrinks around the player — the web view has none of its own —;
  // elsewhere the browser's own. Left playing, the app goes into it by itself when the setting says.)
  type PipRect = { w: number; h: number; rx: number; ry: number; rw: number; rh: number };
  type PipPlug = { pip?(o: PipRect & { actions: boolean; playing: boolean }): Promise<{ ok: boolean }>; pipAuto?(o: PipRect & { on: boolean; actions: boolean; playing: boolean }): Promise<void> };
  const pipPlug = (): PipPlug | null => (ktPlugin() as unknown as PipPlug | null);
  const nativePip = (): boolean => !!pipPlug()?.pip;
  // (C22, REX Player's: the window's shape from mpv's display size — an anamorphic video's real width —, and where the
  // picture is on screen, so the system shrinks it from there.)
  let dispW = 0, dispH = 0;
  if (mpv) { const disp = () => void Promise.all([mpv.get('video-out-params/dw'), mpv.get('video-out-params/dh')]).then(([w, hh]) => { dispW = Number(w) || 0; dispH = Number(hh) || 0; if (!video.paused) pipArm(true); }).catch(() => undefined); listen(video, 'loadedmetadata', disp); listen(video, 'resize', disp); }
  const dims = () => { const sh = AP.pipShape(dispW, dispH, video.videoWidth, video.videoHeight); const r = stage.getBoundingClientRect(); return { ...sh, ...AP.fittedRect(r, sh.w / sh.h, window.devicePixelRatio || 1) }; };
  async function pip() {
    if (nativePip()) {
      // (The controls gone before the window shrinks — not caught in its first frames —, REX's.)
      controlsOn = false; root.classList.add('hide-ui'); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      try { const r = await pipPlug()!.pip!({ ...dims(), actions: true, playing: !video.paused }); if (!r?.ok) toast(t('pipFailed'), 'error'); } catch { toast(t('pipFailed'), 'error'); } return; }
    // (Windows: mpv's own window moved into the shell's floating one — the same mpv, nothing reopened.)
    if (mpv?.canPip()) { try { await mpv.pip(!mpv.inPip()); } catch { toast(t('pipFailed'), 'error'); } return; }
    try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.requestPictureInPicture(); } catch { toast(t('pipFailed'), 'error'); }
  }
  // (S17) The browser's floating window: the line on screen copied in while it is open, when asked (pipSubs.ts).
  if (!mpv) { let stopPip: (() => void) | null = null;
    const pipText = (): string => { const page = [subTop, subBox].map((b) => (b.innerText || '').trim()).filter(Boolean).join('\n'); if (page || !S.current?.ass) return page; return cuesAt(S.current.cues, (video.currentTime - S.subDelay) / S.speedNow()).map((c) => S.plain(c.text)).join('\n'); };
    listen(video, 'enterpictureinpicture', () => { if (getPrefs().subShowInPip !== false) void import('./pipSubs').then((m) => { stopPip?.(); stopPip = m.startPipSubs(video, pipText); }); });
    listen(video, 'leavepictureinpicture', () => { stopPip?.(); stopPip = null; }); }
  const pipArm = (on: boolean) => { if (nativePip()) void pipPlug()!.pipAuto?.({ on: on && !mini && getPrefs().pipOnLeave !== false, ...dims(), actions: true, playing: !video.paused }).catch(() => undefined); };
  // (A11) The floating window's buttons (KtPlugin pipParams): back 10 s, play or pause, on 10 s.
  listen(window, 'ktpipaction', (e: CustomEvent<string>) => { if (!root.classList.contains('kt-pip')) return; if (e.detail === 'toggle') toggle(); else if (e.detail === 'back') seekBy(-10, true); else if (e.detail === 'fwd') seekBy(10, true); });
  // (Windows, mpv in the floating window: where the picture was, a card that says so and brings it back.)
  let pipNote: HTMLElement | null = null;
  // (Only there: a phone's floating window IS this page, so a card there would cover the picture it floats — androdrive.)
  const notePip = (on: boolean) => { pipNote?.remove(); pipNote = null; if (!on || !mpv?.canPip()) return;
    const back = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'pip-back', onclick: (ev: Event) => { ev.stopPropagation(); void mpv!.pip(false).catch(() => undefined); } }, t('mpvPipBring'));
    pipNote = h('div', { class: 'kt-pipnote', role: 'status', onpointerdown: (ev: Event) => ev.stopPropagation(), onclick: (ev: Event) => ev.stopPropagation(), ondblclick: (ev: Event) => ev.stopPropagation() }, h('p', {}, t('mpvPipHere')), back); root.append(pipNote); };
  // (Windows, mpv in a window of its own: this player is its remote — its controls stay, a card where the picture
  // would be names the window and brings it to the front; that window's Escape, Q or close is this player's Back.)
  if (mpv?.separate()) {
    root.classList.add('kt-separate');
    const front = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'window-front', onclick: (ev: Event) => { ev.stopPropagation(); void mpv.front().catch(() => undefined); } }, t('mpvSepFront'));
    root.append(h('div', { class: 'kt-pipnote kt-sepnote', role: 'status', onpointerdown: (ev: Event) => ev.stopPropagation(), onclick: (ev: Event) => ev.stopPropagation(), ondblclick: (ev: Event) => ev.stopPropagation() }, h('p', {}, t('mpvSepHere')), front));
    listen(window, 'kt-mpv-window-closed', () => { if (!playerGone) close(); });
  }
  // (C22: floating, the window's brightness given back to the system — a dim window after a swipe otherwise —, a level
  // set by the finger put back on return; back, the controls only when it is paused.)
  const onPipChange = (e: Event) => { const on = !!(e as CustomEvent<boolean>).detail; root.classList.toggle('kt-pip', on); notePip(on);
    if (on) { controlsOn = false; root.classList.add('hide-ui'); hidePreview(); closeSheets(); devBright?.away(true); }
    else { if (!mini) devBright?.away(false); if (AP.controlsAfterPip(video.paused)) showControls(); } };
  window.addEventListener('ktpip', onPipChange);
  video.addEventListener('play', () => pipArm(true)); video.addEventListener('pause', () => pipArm(false));
  // (C26: a file opened from the mini bar goes on there.)
  if (startMini) queueMicrotask(() => void miniOn());
  async function fullscreen() {
    if (isFull()) { await exitFull(); return; }
    if (rotateOn()) { const tall = video.videoHeight > video.videoWidth * 1.05; turnedByButton = true; autoFull = false; void turnScreen(tall ? 'portrait' : 'landscape').catch(() => undefined); }
    await enterFull();
  }
  async function enterFull() {
    // (A phone: the player covers the screen already — its full screen is the system bars away, so the sheets opened
    // over it still show (the browser's own full screen hides all but the player); a computer: the browser's.)
    const own = () => { pseudoFull = true; void barsPlug?.systemBars?.({ mode: 'both' }).catch(() => undefined); onFullChange(); };
    if (isPhone()) { own(); return; }
    try { await root.requestFullscreen(); } catch { own(); }
  }
  async function exitFull() {
    if (pseudoFull) { pseudoFull = false; if (getPrefs().immersive === 'none') void barsPlug?.systemBars?.({ mode: 'show' }).catch(() => undefined); onFullChange(); return; }
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* not ours */ }
  }
  const remote = (video as HTMLVideoElement & { remote?: { prompt(): Promise<void>; state: string } }).remote;
  async function cast() { try { await remote!.prompt(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } }

  // ---- subtitles (subtitles.ts)
  let playerGone = false; let goingOn = false; // (goingOn: closed only to open the next file or another engine — no return to the page.)
  quietNow(); // (Here, not with the sound: it asks playerGone.)
  let replaced = false; // (Another app handed in a new video — player/handedIn.ts —: this one goes quietly, its caller's answer is the new one's.)
  const S: Subtitles = subtitlesPart({ P, src, video, mpv, root, title, subBox, subTop, assCanvas, key, mem, firstFrame, gone: () => playerGone, flashText, seekTo, drawCustom: () => chrome.drawCustom(), api, ...(pcUi ? { anchor: () => anchorOf('subs-menu') ?? anchorOf('subs') } : {}) }); offs.push(() => S.dispose());
  // ---- sound sheet: S.tracks, volume, the equaliser, evening out, mono, balance, delay
  type AT = { length: number; [i: number]: { enabled: boolean; label: string; language: string; id: string } };
  const audioTracks = () => (video as HTMLVideoElement & { audioTracks?: AT }).audioTracks;
  function cycleAudio(dir = 1) { const a = audioTracks(); if (!a || a.length < 2) { flashText(t('audioOneTrack')); return; } let i = 0; for (let k = 0; k < a.length; k++) if (a[k].enabled) i = k; const n = (i + dir + a.length) % a.length; for (let k = 0; k < a.length; k++) a[k].enabled = k === n; keepTrack(n); flashText(a[n].label || a[n].language || `#${n + 1}`); }
  // ---- sound the decoder cannot play: turned into AAC by ffmpeg and played beside the video (./compat)
  let beside: import('./compat').SoundBeside | null = null; let tracksFound: import('./compat').Probe | null = null;
  // (While the sound is being settled — the probe, the sound beside starting — no verdict on it: health.ts waits.)
  let soundChecking = false;
  async function checkSound() { soundChecking = true; try { await checkSound1(); } finally { soundChecking = false; } }
  async function checkSound1() {
    const c = await import('./compat'); if (mpv || !c.compatHere() || playerGone) return;
    // (Whatever ffprobe says: a video playing a few seconds with not one frame drawn has a picture this view cannot decode.)
    const pic = () => { if (playerGone || converted) return; void import('./transcode').then((T) => { if (T.noPicture(video)) void noPictureHere(); }); };
    later(pic, 5000); later(pic, 11000);
    tracksFound = await c.probe(src.url).catch(() => null); if (playerGone) return;
    // (A picture this web view will not decode: the computer's ffmpeg turns it, sound and all, into one it does.)
    const T = await import('./transcode'); const why = T.pictureProblem(tracksFound?.video);
    if (why && T.canConvert()) { const pick = tracksFound!.audio.findIndex((a) => a.isDefault); await startPicture(why, Math.max(0, pick), tracksFound!.duration); return; }
    if (tracksFound?.audio.length) {
      const pick = tracksFound.audio.find((a) => a.isDefault) ?? tracksFound.audio[0];
      if (!c.audioPlayable(pick.codec)) await startBeside(pick.index, pick.codec);
      return;
    }
    // (No answer from ffprobe: a video playing for a few seconds with no sound decoded is taken as one.)
    const check = () => { if (playerGone || beside) return; const n = (video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount; if (n === 0 && video.currentTime > 3 && !video.paused) void startBeside(0, ''); };
    later(check, 6000); later(check, 12000);
  }
  // ---- a picture the web view cannot decode: converted by the computer's ffmpeg (./transcode), or mpv on a phone
  let converted: import('./transcode').Converted | null = null; let pictureTried = false;
  async function startPicture(why: string, track: number, duration?: number): Promise<boolean> {
    if (converted || pictureTried || playerGone) return !!converted; pictureTried = true;
    const T = await import('./transcode'); const packs = await import('../packs');
    if (packs.packsHere() && !(await packs.ensurePacks(['ffmpeg'], t('packWhyPlayerPicture')))) { toast(t('playerNoPicture', { codec: why }), 'error', 7000); return false; }
    const base = await T.videoBase(); if (!base || playerGone) return false;
    const at = Number.isFinite(video.currentTime) ? video.currentTime : 0; const was = !video.paused || video.autoplay;
    const d = duration ?? (Number.isFinite(video.duration) ? video.duration : 0);
    beside?.stop(); beside = null; video.muted = false;
    converted = new T.Converted(video, base, src.localPath ?? src.url, track, d); converted.start(src.startAt && at < 1 ? src.startAt : at, was || true);
    flashText(t('playerPictureConverted', { codec: why }), true); return true;
  }
  /** Playing, and not one frame drawn: converted on a computer; on a phone, mpv (its pack fetched if need be). */
  async function noPictureHere() {
    if (converted || playerGone) return;
    if ((await import('./transcode')).canConvert()) { await startPicture(tracksFound?.video ? (await import('./transcode')).pictureProblem(tracksFound.video) ?? '?' : '?', 0, tracksFound?.duration); return; }
    const { nativePlatform } = await import('../native'); if (nativePlatform() !== 'android' || pictureTried) return; pictureTried = true;
    const at = video.currentTime; const packs = await import('../packs');
    if (!(await packs.ensurePacks(['mpv'], t('packWhyMpv')))) return;
    const { mpvAvailable } = await import('./mpv'); if (!(await mpvAvailable()) || playerGone) return;
    toast(t('playerSwitchMpv')); goingOn = true; close(); openPlayer({ ...src, engine: 'mpv', startAt: at });
  }
  async function startBeside(track: number, codec: string) {
    const c = await import('./compat'); const packs = await import('../packs');
    if (packs.packsHere() && !(await packs.ensurePacks(['ffmpeg'], t('packWhyPlayerSound')))) { toast(t('playerNoSound', { codec: codec.toUpperCase() }), 'error', 6000); return; }
    let base: string | null = null; try { base = await c.audioBase(src.url); } catch { base = null; }
    if (!base || playerGone) return;
    beside?.stop(); beside = new c.SoundBeside(video, src.url, track, base);
    flashText(t('playerSoundBeside', { codec: (codec || '?').toUpperCase() }), true);
  }
  /** A phone's audio menu (menu/audio.ts): the tracks and the delay there; the sound's own rows here — the presets,
   *  the volume past 100 %, the equaliser, evening out, mono, the balance. */
  const phoneAudio = () => void import('./menu/audio').then((M) => M.phoneAudioMenu(audioHost, { mpv: !!mpv, extras: soundExtras }));
  function soundExtras(): Node[] {
    const p = getPrefs();
    const vol = h('input', { type: 'range', class: 'kt-vol-boost', min: '0', max: String(Math.round(volMax() * 100)), step: '1', 'aria-label': t('volume'), value: String(Math.round(video.volume * boost * 100)), oninput: () => { setVolume(Number(vol.value) / 100); volOut.textContent = `${localDigits(vol.value)}%`; } }) as HTMLInputElement;
    const volOut = h('b', { class: 'kt-vs-val', dir: 'ltr' }, `${localDigits(Math.round(video.volume * boost * 100))}%`);
    // The equaliser: ten sliders (−20…+20 dB), a preamp, another player's presets.
    const eqBox = h('div', { class: 'kt-eq kt-join' });
    const drawEq = () => { const q = getPrefs(); eqBox.replaceChildren(...EQ_FREQS.map((f, i) => { const r = h('input', { type: 'range', min: '-20', max: '20', step: '0.5', value: String(q.eq[i]), 'aria-label': `${f} Hz`, oninput: (e: Event) => { const eq = [...getPrefs().eq] as PlayerPrefs['eq']; eq[i] = Number((e.target as HTMLInputElement).value); updatePrefs({ eq, eqOn: true, eqPreset: 'custom' }); onSw.checked = true; presetBtn.setValue('custom'); applySound(); } }); const bv = h('small', { class: 'kt-eq-val', dir: 'ltr' }, sliderFmt.signed(q.eq[i])); r.addEventListener('input', () => { bv.textContent = sliderFmt.signed(Number(r.value)); }); return h('label', { class: 'kt-eq-band' }, bv, r, h('small', null, f >= 1000 ? `${localDigits(f / 1000)}k` : localDigits(f))); })); };
    const onSw = h('input', { type: 'checkbox', role: 'switch', checked: p.eqOn, onchange: () => { updatePrefs({ eqOn: onSw.checked }); applySound(); } }) as HTMLInputElement;
    const presetNames: [string, string][] = [...Object.keys(EQ_PRESETS).map((k) => [k, t(`eq_${k}` as 'eq_flat')] as [string, string]), ['custom', t('eqCustom')]];
    const presetBtn = pickButton(t('eqPreset'), presetNames, p.eqPreset, (v) => { const pv = presetValues(v); if (pv) { updatePrefs({ ...pv, eqOn: true, eqPreset: v }); onSw.checked = true; preS.set(pv.eqPreamp); drawEq(); applySound(); } }, t('close'));
    // (0.26.7) The preamp and the balance with their values (ui/slider.ts valueSlider), as every slider of the player.
    const preS = valueSlider({ label: t('eqPreamp'), min: -20, max: 20, step: 0.5, value: p.eqPreamp, def: 0, format: (v) => sliderFmt.signed(v, ' dB'), onInput: (v) => { updatePrefs({ eqPreamp: v }); applySound(); } });
    drawEq();
    const sw = (label: string, k: 'normalize' | 'mono', hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: p[k], onchange: (e: Event) => { updatePrefs({ [k]: (e.target as HTMLInputElement).checked }); applySound(); } }));
    const balS = valueSlider({ label: t('audioBalance'), min: -100, max: 100, step: 5, value: p.balance, def: 0, format: (v) => sliderFmt.signed(v), onInput: (v) => { updatePrefs({ balance: v }); applySound(); } });
    // (The sound presets: four equal buttons in a row — two rows of two on a narrow phone —, the one on pressed.)
    const presetRow = h('div', { class: 'kt-presets', role: 'group', 'aria-label': t('audioPresetTitle') }, ...AUDIO_PRESETS.map((k) => h('button', { type: 'button', class: 'btn tonal small kt-preset', 'data-preset': k, 'aria-pressed': String((getPrefs().audioPreset ?? 'normal') === k), onclick: (e: Event) => { setPreset(k); for (const b of presetRow.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, t(`audioPreset_${k}` as 'audioPreset_normal'))));
    return [h('h4', null, t('audioPresetTitle')), h('p', { class: 'src kt-preset-hint' }, t('audioPresetHint')), presetRow, h('label', { class: 'field' }, h('span', { class: 'row' }, h('span', null, t('volume'), h('small', { class: 'src' }, t('volumeBoostHint', { n: localDigits(Math.round(volMax() * 100)) }))), volOut), vol),
      h('h4', null, t('equalizer')), h('label', { class: 'row switch-row' }, h('span', null, t('eqOn')), onSw), h('div', { class: 'row' }, h('span', null, t('eqPreset')), presetBtn), preS.el, eqBox,
      sw(t('normalizeAudio'), 'normalize', t('normalizeAudioHint')), sw(t('monoAudio'), 'mono'),
      balS.el];
  }
  /** Every sound setting back to its start, with Undo. */
  function resetSound() { const p0 = getPrefs(); const was = { eqOn: p0.eqOn, eq: [...p0.eq] as typeof p0.eq, eqPreamp: p0.eqPreamp, eqPreset: p0.eqPreset, normalize: p0.normalize, mono: p0.mono, balance: p0.balance, audioPreset: p0.audioPreset, skipSilence: p0.skipSilence, silenceWay: p0.silenceWay, silenceSpeed: p0.silenceSpeed, silenceDb: p0.silenceDb, silenceMin: p0.silenceMin }; const wasDelay = delayNow; const flat = () => { updatePrefs({ eqOn: false, eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], eqPreamp: 0, eqPreset: 'flat', normalize: false, mono: false, balance: 0, audioPreset: 'normal', skipSilence: false, silenceWay: 'fast', silenceSpeed: 2.5, silenceDb: -30, silenceMin: 1.5 }); setDelay(0); quietNow(); }; flat(); offerUndo(t('soundReset'), () => { updatePrefs({ ...was, eq: [...was.eq] as typeof was.eq }); setDelay(wasDelay); quietNow(); }, flat, { scope: 'player' }); }
  /** A track ffprobe found: played by the browser, or turned into sound beside the picture. */
  function pickProbed(x: import('./compat').Probe['audio'][number]) { const a = audioTracks(); if (converted) { converted.setTrack(x.index); return; } void import('./compat').then((c) => { if (c.audioPlayable(x.codec) && !beside && a && a.length > x.index) { for (let k = 0; k < a.length; k++) a[k].enabled = k === x.index; } else if (beside) beside.restart(x.index); else void startBeside(x.index, x.codec); }); }
  /** A track the browser lists, kept for this title. */
  function pickTrack(i: number) { const a = audioTracks(); if (!a) return; for (let k = 0; k < a.length; k++) a[k].enabled = k === i; keepTrack(i); }
  /** The tracks as found (ffprobe's when the browser cannot play or list them all), the one playing marked. */
  function audioRows() {
    const a = audioTracks();
    if (tracksFound && tracksFound.audio.length > 1 && (beside || converted || !a || a.length < 2)) return tracksFound.audio.map((x) => ({ id: `p${x.index}`, title: x.title ?? '', lang: x.lang ?? '', codec: x.codec.toUpperCase(), channels: x.channels ? `${localDigits(x.channels)}ch` : '', isDefault: !!x.isDefault, selected: converted ? converted.track === x.index : beside ? beside.track === x.index : !!x.isDefault }));
    if (a && a.length) return Array.from({ length: a.length }, (_x, i) => ({ id: `b${i}`, title: a[i].label || '', lang: a[i].language || '', codec: '', channels: '', isDefault: false, selected: a[i].enabled }));
    return a ? [] : null;
  }
  // ---- a computer's audio menu (pc/audioMenu.ts): the sheet's tracks, delay and sound beside the button
  const audioHost: AudioHost = {
    tracks: audioRows,
    select: (id) => { const n = Number(id.slice(1)); if (id[0] === 'p') { const x = tracksFound?.audio.find((y) => y.index === n); if (x) pickProbed(x); } else pickTrack(n); },
    delay: () => delayNow, setDelay: (v) => setDelay(v), setPreset: (v) => setPreset(v), applySound: () => applySound(), resetSound: () => resetSound(),
    silence: { changed: () => { quietNow(); api.redraw(); }, now: () => ({ saved: quiet?.saved() ?? memoryOf(key)?.quietSaved ?? 0, none: root.dataset.silenceBy === 'none' }) },
    // (mpv: the channels live, an audio file added and remembered, the delay made the default — audioExtras.ts.)
    extras: mpv ? { delay: () => delayNow, setDelay: (v) => setDelay(v), channels: () => channelsOf(getPrefs().audioChannels), setChannels: (c) => { updatePrefs({ audioChannels: c }); applySound(); },
      addAudio: async () => (await import('./extTracks')).addAudioFile(mpv, key), setDefaultDelay: () => updatePrefs({ audioDelay: delayNow }) } : undefined,
  };
  const pcAudio = () => openAudioMenu(api, audioHost, anchorOf('audio-menu') ?? anchorOf('audio'));

  // ---- picture sheet: rotation, mirroring, crop, zoom, filters and their presets
  function videoSheet(toFilters = false) {
    const sh = openMenu(t('videoSection')); const engineAt = h('div', { class: 'kt-engine-video' });
    const chips = <T extends string | number>(items: [T, string][], cur: () => T, set: (v: T) => void) => { const box = h('div', { class: 'chips' }); const draw = () => box.replaceChildren(...items.map(([v, l]) => h('button', { type: 'button', class: 'chip small' + (cur() === v ? ' on' : ''), onclick: () => { set(v); draw(); } }, l))); draw(); return box; };
    const zoomS = valueSlider({ label: t('zoomLevel'), min: PM.ZOOM_MIN * 100, max: PM.ZOOM_MAX * 100, step: 5, value: Math.round(zoom * 100), def: 100, format: sliderFmt.pct, typed: true, onInput: (v) => { zoom = v / 100; applyTransform(); } });
    const sliders = h('div', { class: 'kt-filters' });
    if (toFilters) window.setTimeout(() => sliders.scrollIntoView({ block: 'start' }), 350);
    const drawSliders = () => { const f = getPrefs().filters; const s = (label: string, k: keyof PlayerPrefs['filters'], min: number, max: number) => { const out = h('b', { class: 'kt-vs-val', dir: 'ltr' }, localDigits(f[k])); return h('label', { class: 'field' }, h('span', { class: 'row' }, h('span', null, label), out), h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(f[k]), oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); updatePrefs({ filters: { ...getPrefs().filters, [k]: v } }); out.textContent = localDigits(v); applyFilters(); } })); };
      sliders.replaceChildren(s(t('filterBrightness'), 'brightness', 30, 200), s(t('filterContrast'), 'contrast', 30, 200), s(t('filterSaturation'), 'saturation', 0, 300), s(t('filterHue'), 'hue', -180, 180), s(t('filterGamma'), 'gamma', 30, 300), s(t('filterSharpness'), 'sharpness', -100, 100), s(t('filterTemperature'), 'temperature', -100, 100)); };
    drawSliders();
    const presetItems: [string, string][] = [['', t('filterNone')], ...Object.keys(FILTER_PRESETS).map((k) => [k, t(`fx_${k}` as 'fx_vivid')] as [string, string])];
    // (REX: each look said in a line — the one chosen, under the chips.)
    const lookText = () => { const k = getPrefs().filterPreset; return k && k in FILTER_PRESETS ? t(`fxd_${k}` as 'fxd_vivid') : ''; }; const lookHint = h('small', { class: 'hint kt-look-hint' }, lookText());
    sh.body.append(
      h('h4', null, t('rotation')), chips<number>([[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']].map(([v, l]) => [v as number, localDigits(l as string)]), () => rotate, (v) => { rotate = v as 0; applyTransform(); }),
      h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip small' + (flipH ? ' on' : ''), onclick: (e: Event) => { flipH = !flipH; (e.currentTarget as HTMLElement).classList.toggle('on', flipH); applyTransform(); } }, t('flipH')), h('button', { type: 'button', class: 'chip small' + (flipV ? ' on' : ''), onclick: (e: Event) => { flipV = !flipV; (e.currentTarget as HTMLElement).classList.toggle('on', flipV); applyTransform(); } }, t('flipV'))),
      h('h4', null, t('aspectRatio')), aspectBlock(picHost),
      h('h4', null, t('cropTo')), chips<string>(CROPS.map((c) => [c, c ? localDigits(c) : t('cropOff')]), () => crop, (v) => { crop = v; applyTransform(); }),
      zoomS.el,
      h('h4', null, t('filterPresets')), chips<string>(presetItems, () => getPrefs().filterPreset, (v) => { updatePrefs({ filterPreset: v }); applyFilters(); lookHint.textContent = lookText(); }), lookHint,
      h('h4', null, t('videoFilters')), sliders, engineAt);
    // (mpv: debanding and Anime4K live — menu/engineVideo.ts, loaded apart.)
    if (mpv) void import('./menu/engineVideo').then((M) => { if (engineAt.isConnected) engineAt.replaceChildren(...M.engineVideoRows(mpv, { anime: isAnime, w: () => video.videoWidth, h: () => video.videoHeight })); });
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { const p0 = getPrefs(); const was = { filters: { ...p0.filters }, filterPreset: p0.filterPreset, brightness, rotate, flipH, flipV, crop, zoom, panX, panY, scaleX, scaleY }; const plain = () => { updatePrefs({ filters: { ...DEFAULT_FILTERS }, filterPreset: '' }); brightness = 1; rotate = 0; flipH = flipV = false; crop = ''; zoom = 1; panX = panY = 0; scaleX = scaleY = 1; applyFilters(); applyTransform(); }; plain(); sh.close();
      offerUndo(t('pictureReset'), () => { updatePrefs({ filters: { ...was.filters }, filterPreset: was.filterPreset }); ({ brightness, rotate, flipH, flipV, crop, zoom, panX, panY, scaleX, scaleY } = was); applyFilters(); applyTransform(); }, plain, { scope: 'player' }); } }, t('reset')));
  }

  // ---- speed, bookmarks, jump, playlist, more
  /** A phone's speed and sleep-timer menu (menu/speed.ts). */
  const phoneSpeed = (at: 'speed' | 'sleep') => void import('./menu/speed').then((M) => M.phoneSpeedMenu(api, at));
  function addBookmark() { const tm = video.currentTime; marks = [...marks.filter((m) => Math.abs(m.t - tm) > 1), { t: tm, label: fmtTime(tm) }].sort((a, b) => a.t - b.t); remember(key, { marks }); drawMarks(); flashText(`🔖 ${fmtTime(tm)}`); }
  /** The chapters and the bookmarks in one list by time (another player's sheet): «Add bookmark here» at its head, the
   *  stop playing now lit; a bookmark held (or right-clicked) is renamed or deleted. */
  function stopsSheet() {
    const sh = openMenu(t('toolChaptersBookmarks'), { id: 'stops' }); const list = h('div', { class: 'dest-list kt-stops' });
    const draw = () => {
      const stops = SD.mergeStops(chapters, marks); const on = SD.activeStop(stops, video.currentTime);
      const add = h('button', { type: 'button', class: 'dest-row kt-stop-add', onclick: () => { addBookmark(); draw(); } }, icon('bookmarkAdd'), h('span', { class: 'name grow' }, t('bookmarkAddHere')), h('small', { class: 'src', dir: 'ltr' }, fmtTime(video.currentTime)));
      list.replaceChildren(add, ...stops.map((st, i) => {
        const row = h('button', { type: 'button', class: `dest-row kt-stop ${st.kind}${i === on ? ' on' : ''}`, 'data-kind': st.kind, onclick: () => { seekTo(st.at); sh.close(); } },
          st.kind === 'bookmark' ? icon('bookmark') : h('span', { class: 'ep-num' }, localDigits(st.index + 1)),
          h('span', { class: 'name grow', dir: 'auto' }, st.title || (st.kind === 'chapter' ? t('chapterN', { n: localDigits(st.index + 1) }) : fmtTime(st.at))), h('small', { class: 'src', dir: 'ltr' }, fmtTime(st.at)));
        if (st.kind === 'bookmark') { const m = marks[st.index]; onLongPress(row, () => editBookmark(m, draw)); }
        return row; }),
        h('p', { class: 'hint' }, t(marks.length ? 'bookmarkHoldHint' : 'bookmarksNone')));
      list.querySelector<HTMLElement>('.kt-stop.on')?.scrollIntoView?.({ block: 'nearest' });
    };
    draw(); sh.body.append(list);
  }
  /** A bookmark's name changed, or the bookmark deleted (with Undo). */
  function editBookmark(m: Bookmark, redraw: () => void) {
    const sh = openMenu(t('bookmarkName'), { id: 'bookmark-edit', stack: true }); const input = h('input', { type: 'text', dir: 'auto', value: m.label, 'aria-label': t('bookmarkName') }) as HTMLInputElement;
    const put = (l: Bookmark[]) => { marks = [...l]; remember(key, { marks }); drawMarks(); redraw(); };
    const save = () => { m.label = input.value.trim() || fmtTime(m.t); put(marks); sh.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    sh.body.append(input);
    sh.actions.append(h('button', { type: 'button', class: 'btn text kt-bm-del', onclick: () => { const was = [...marks]; const left = marks.filter((x) => x !== m); put(left); sh.close(); offerUndo(t('bookmarkRemoved', { t: m.label }), () => put(was), () => put(left), { scope: 'player' }); } }, icon('trash'), t('delete')),
      h('button', { type: 'button', class: 'btn primary', onclick: save }, t('rename')));
    setTimeout(() => input.select(), 50);
  }
  function jumpSheet() {
    const sh = openMenu(t('jumpToTime')); const input = h('input', { type: 'text', dir: 'ltr', inputmode: 'numeric', placeholder: '1:23:45', value: fmtTime(video.currentTime).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) }) as HTMLInputElement;
    const go = () => { const s = parseTime(input.value); if (s === null || !(s >= 0)) { toast(t('jumpBad'), 'error'); return; } seekTo(s); sh.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    sh.body.append(h('p', { class: 'src' }, t('jumpHint', { d: fmtTime(video.duration) })), input); sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: go }, t('jumpGo'))); setTimeout(() => input.select(), 50);
  }
  /** The playlist (menu/playlist.ts). */
  const playlistMenu = () => void import('./menu/playlist').then((M) => M.playlistMenu(src, (it) => playAt(it)));
  // ---- the other files of a torrent (another app's picker): when the file chosen for an episode was the wrong one, any
  // video of the release played instead — it is fetched first, the one left behind stops downloading.
  function batchFiles(): Task['files'] {
    const tk = src.task; if (!tk || tk.kind !== 'torrent') return [];
    return tk.files.filter((f) => VIDEO_EXT.test(f.path));
  }
  /** The release's videos in episode order, each with its episode (as guessed), its line of facts and whether it plays. */
  async function batchList(): Promise<{ index: number; name: string; episode?: number; tags: string; cur: boolean; done: boolean }[]> {
    const tk0 = src.task; if (!tk0) return [];
    const [{ guess }, ts] = await Promise.all([import('../views/pickFiles'), import('../engine').then((E) => E.getEngine().list()).catch(() => [] as Task[])]);
    const tk = ts.find((x) => x.id === tk0.id) ?? tk0; const files = tk.files.filter((f) => VIDEO_EXT.test(f.path));
    const g = new Map(guess({ name: tk.name, files: files.map((f) => ({ index: f.index, path: f.path, size: f.size })) } as never).map((x) => [x.index, x]));
    const ordered = [...files].sort((a, b) => (g.get(a.index)?.episode ?? 1e9) - (g.get(b.index)?.episode ?? 1e9) || a.path.localeCompare(b.path, undefined, { numeric: true }));
    return ordered.map((f) => { const x = g.get(f.index); const done = f.size > 0 && f.done >= f.size;
      return { index: f.index, name: f.path.split('/').pop() ?? f.path, episode: x?.episode, cur: f.index === src.fileIndex, done,
        tags: [x?.episode !== undefined ? t('episodeN', { n: localDigits(x.episode) }) : '', x?.extra ? t('pickExtra') : '', formatBytes(f.size), done ? t('fileFinished') : f.done ? `${Math.floor((f.done / f.size) * 100)}%` : ''].filter(Boolean).join(' · ') }; });
  }
  function batchSheet() {
    if (!src.task) return; const sh = openMenu(t('batchFiles'));
    sh.body.append(h('p', { class: 'hint' }, t('batchFilesHint')));
    const rows = h('div', { class: 'dest-list' });
    void batchList().then((l) => rows.replaceChildren(...l.map((f) => h('button', { type: 'button', class: 'dest-row' + (f.cur ? ' on' : ''), 'aria-current': f.cur ? 'true' : undefined, onclick: () => { sh.close(); if (!f.cur) void switchTo(f.index); } }, icon(f.cur ? 'play' : 'film'), h('span', { class: 'grow' }, h('span', { dir: 'auto', class: 'pick-name' }, f.name), h('small', { class: 'src' }, f.tags))))));
    sh.body.append(rows);
  }
  // ---- a computer's episodes drawer and stream switcher (pc/episodes.ts, pc/streams.ts), loaded when first opened
  const metaNow = () => src.task?.meta ?? src.meta;
  const epLabel = (season: number | undefined, ep: number | undefined) => (ep === undefined ? '' : season ? `S${localDigits(season)} · E${localDigits(String(ep).padStart(2, '0'))}` : t('episodeN', { n: localDigits(ep) }));
  /** Rows: the playlist's files; else the torrent's videos; else this episode and the next one (a known show). */
  async function episodeRows(): Promise<import('./pc/episodes').EpRow[]> {
    const list = src.playlist ?? []; const m = metaNow();
    if (list.length > 1) return list.map((it, i) => { const seen = memoryOfSource(it);
      const pct = seen?.pos && seen.duration ? Math.round((seen.pos / seen.duration) * 100) : 0;
      return { key: it.url, label: localDigits(i + 1), title: it.name, facts: seen?.watched ? t('pcxEpWatched') : pct ? `${localDigits(pct)}%` : '', current: it.url === src.url, watched: !!seen?.watched, play: () => playAt(it) }; });
    if (batchFiles().length > 1) return (await batchList()).map((f) => ({ key: String(f.index), label: f.episode !== undefined ? localDigits(f.episode) : '–', title: f.name, facts: f.tags, current: f.cur, play: () => void switchTo(f.index) }));
    if (!m?.episode || !(m.anilistId || m.imdbId)) return queueRows();
    const N = await import('../streams/nextUp'); const n = await N.nextOf(m);
    const rows: import('./pc/episodes').EpRow[] = [{ key: 'now', label: epLabel(m.season, m.episode), title: m.title || src.name, thumb: m.cover, current: true, play: () => undefined }];
    if (n) rows.push({ key: 'next', label: epLabel(n.w.season, n.w.episode), title: n.label, thumb: n.thumb, current: false, play: () => N.goNext(n, () => { goingOn = true; close(); }) });
    return [...rows, ...await queueRows()];
  }
  /** «Up next in queue»: the play queue's items after the one playing (all of them when it is not queued). */
  async function queueRows(): Promise<import('./pc/episodes').EpRow[]> {
    const l = Q.queue(); const it = qx ? Q.itemOf(qx) : null; const from = it ? l.findIndex((x) => x.id === it.id) + 1 : 0; if (from >= l.length) return [];
    const { queueSub } = await import('../views/queueSheet');
    return l.slice(from).map((x) => ({ key: `q:${x.id}`, label: x.episode !== undefined ? epLabel(x.kind === 'tv' ? x.season : undefined, x.episode) : '', title: x.name, thumb: x.poster, facts: `${t('queueUpNext')} · ${queueSub(x)}`, current: false, play: () => playQueued(x) }));
  }
  /** A known show's seasons (seasons.ts) as the drawer's rows — not for a playlist or a torrent's videos; none when the
   *  title data cannot be had within 4 s (the rows above then: this episode and the next). The drawer shows these in
   *  place of episodeRows(), so «Up next in queue» follows each season's episodes here too. */
  async function seasonRows(): Promise<import('./pc/episodes').EpisodesHost['seasons']> {
    const m = metaNow(); if ((src.playlist?.length ?? 0) > 1 || batchFiles().length > 1 || !m?.episode || !(m.anilistId || m.imdbId)) return undefined;
    const S = await import('./seasons');
    const L = await Promise.race([S.seasonList(m).catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), 4000))]); if (!L) return undefined;
    return { list: L.seasons, current: L.current, rows: async (id) => (await L.episodes(id)).map((e): import('./pc/episodes').EpRow => ({
      key: `${e.season ?? ''}:${e.episode}`, label: epLabel(e.season, e.episode), title: e.title, facts: e.facts, thumb: e.thumb, watched: e.watched, upcoming: e.upcoming,
      current: e.episode === m.episode && (e.season === undefined || e.season === m.season),
      play: () => { goingOn = true; close(); void L.target(e).then((w) => import('../streams/autoplay').then((A) => A.watchAuto(w))).catch((err) => toast(String((err as Error).message ?? err), 'error')); },
      streams: () => streamsFor(() => L.target(e), false, `${t('scStreams')} · ${epLabel(e.season, e.episode)}`) })).concat(await queueRows()) };
  }
  /** The episodes: a computer's drawer (pc/episodes.ts), a phone's sheet (phone/episodeSheet.ts) — the same host. */
  function episodesPanel() {
    const m = metaNow(); const known = !!(m?.anilistId || m?.imdbId);
    void seasonRows().catch(() => undefined).then((seasons) => {
      if (playerGone) return;
      const host: import('./pc/episodes').EpisodesHost = { show: m?.title || src.task?.name || src.name, now: [epLabel(m?.season, m?.episode), src.name].filter(Boolean).join(' · '),
        rows: episodeRows, restart: () => { seekTo(0); void video.play(); }, streams: known ? () => streamsPanel() : undefined, seasons,
        queue: (src.playlist?.length ?? 0) > 1 ? () => playlistMenu() : undefined };
      if (pcUi) void import('./pc/episodes').then((X) => X.openEpisodes(api, host)); else void import('./phone/episodeSheet').then((X) => X.openPhoneEpisodes(host));
    });
  }
  /** What plays now, as the sources are asked for it; null when it is no known title. */
  async function targetNow() {
    const m = metaNow();
    if (m?.anilistId && m.episode) return (await import('../anime/watch')).animeWatchTarget(m.anilistId, m.episode);
    if (m?.imdbId) return (await import('../views/tvTitle')).tvWatchTarget(m.imdbId, m.season, m.episode);
    return null;
  }
  /** The stream switcher for what plays (pc/streams.ts on a computer, phone/streamSheet.ts on a phone). */
  const streamsPanel = () => streamsFor(targetNow, true);
  /** The switcher for `target`: what plays now (its stream marked, its place kept for the one that takes over), or
   *  another episode from the episodes list. */
  function streamsFor(target: () => Promise<import('../streams/autoplay').WatchTarget | null>, now: boolean, title?: string) {
    const m = metaNow();
    const host: import('./pc/streams').StreamsHost = { target,
      current: now ? { hash: m?.hash, fileIdx: m?.fileIdx, url: src.url } : {},
      // (Played in place: the place kept under the episode's own key too, so the stream that takes over starts there.)
      pick: (w, s, session) => {
        if (now) { const online = keysOf({ url: '', name: '', meta: m }).key; if (m && online !== key && video.currentTime > 5) keepPlace(online, placeAt(video.currentTime, video.duration)); }
        goingOn = true; close(); void import('../streams/autoplay').then((A) => A.play(w, s, undefined, { auto: false, session }));
      },
      another: now && src.another ? () => { const go = src.another!; close(); go(); } : undefined,
    };
    if (pcUi) void import('./pc/streams').then((X) => X.openStreams(api, host)); else void import('./phone/streamSheet').then((X) => X.openPhoneStreams(host, { title }));
  }
  /** The same source opened again where it is (Ctrl+Alt+R). */
  function reloadAt() { toast(t('pcxReloading'), 'info', 2000); const at = video.currentTime; goingOn = true; close(); openPlayer({ ...src, startAt: at > 1 ? at : src.startAt, retries: 0 }); }
  /** A torrent stream's engine started again — the download paused and resumed, its peers asked afresh —, then the
   *  stream opened again where it was (Ctrl+Alt+S). */
  async function restartStream() {
    const tk = src.task; if (tk?.kind !== 'torrent' || src.localPath) { toast(t('pcxTorrentOnly')); return; }
    toast(t('pcxRestarting'), 'info', 3000); const at = video.currentTime;
    const { getEngine } = await import('../engine'); const eng = getEngine();
    await eng.pause(tk.id).catch(() => undefined); await eng.resume(tk.id).catch(() => undefined); await eng.reannounce?.(tk.id).catch(() => undefined);
    const url = (await eng.streamUrl?.(tk.id, src.fileIndex ?? 0).catch(() => undefined)) ?? src.url; if (playerGone) return;
    goingOn = true; close(); openPlayer({ ...src, url, startAt: at > 1 ? at : src.startAt, retries: 0 });
  }
  /** What plays downloaded (D): a stream's own download kept, an online address added to the downloads. */
  async function downloadThis() {
    const tk = src.task;
    if (tk) { const K = await import('./streamKeep'); K.unmark(tk.id); toast(t('pcxDownloadKept')); return; }
    if (src.localPath || !/^https?:/i.test(src.url) || /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(src.url)) { toast(t('pcxDownloadCant')); return; }
    const { getEngine } = await import('../engine');
    try { await getEngine().add({ source: src.headers ? { url: src.url, headers: src.headers } : { url: src.url }, name: src.name, meta: src.meta }); toast(t('pcxDownloadStarted', { name: src.name })); }
    catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  }
  async function switchTo(index: number) {
    const tk = src.task; if (!tk) return; const { getEngine } = await import('../engine'); const eng = getEngine();
    const live = (await eng.list().catch(() => [] as Task[])).find((x) => x.id === tk.id) ?? tk;
    if (eng.setFiles) await eng.setFiles(live.id, live.files.map((f) => (f.index === index ? 2 : f.priority === 2 && f.done < f.size ? 0 : f.priority) as 0 | 1 | 2)).catch(() => undefined);
    const fresh = (await eng.list().catch(() => [] as Task[])).find((x) => x.id === tk.id) ?? live;
    close(); const { playTaskFile } = await import('../views/player'); await playTaskFile({ ...fresh, files: fresh.files.map((f) => (f.index === index ? { ...f, priority: 2 as const } : f)) }, index);
  }
  function drawTools() {
    const P2 = getPrefs(); chrome.drawTools();
    root.classList.toggle('seek-below', !!P2.seekBelowButtons); root.classList.toggle('glass', !!P2.glassControls); root.classList.toggle('reduce-motion', !!P2.reduceMotion); root.classList.toggle('always-dark', P2.alwaysDark !== false);
  }
  let toolsSize = ''; const resizeTools = perFrame(() => { const k = `${window.innerWidth}x${window.innerHeight}`; if (k === toolsSize) return; toolsSize = k; drawTools(); }); offs.push(resizeTools.cancel);
  listen(window, 'resize', resizeTools); requestAnimationFrame(() => { if (!playerGone) drawTools(); });
  // (The subtitles lifted over the control bar by its real height, whatever the layout gives it.)
  const barRo = new ResizeObserver(() => { root.style.setProperty('--kt-bottom-h', `${bottom.getBoundingClientRect().height / zoomOf(bottom)}px`); }); barRo.observe(bottom);
  /** Frame by frame (another player's frame navigation): a frame back or on, ten at a time, the frame's number and time,
   *  saved as a picture, made A or B of the cut. */
  // ---- another player's floating frame controls: on the video while switched on — a frame back, the frame saved, a frame
  // on, A, clear, B and cut —, so stepping through frames needs no menu each time (the full sheet: a tap on the time).
  let framePad: HTMLElement | null = null; let padPaint: (() => void) | null = null; let padMode: 'frames' | 'shot' = 'frames'; let repeatTimer = 0;
  const stopRepeat = () => { window.clearTimeout(repeatTimer); window.clearInterval(repeatTimer); repeatTimer = 0; };
  /** The pad on the video: `frames` (another player's frame controls) or `shot` — the «Save frame» pad: a frame back or on
   *  (held: on and on), a second back or on, the exact time, the subtitles drawn on or not, PNG or JPG, the picture
   *  saved, or a clip begun at this frame. The paused video itself is the preview. */
  function toggleFramePad(on = !framePad, mode: 'frames' | 'shot' = 'frames') {
    stopRepeat(); framePad?.remove(); framePad = null; if (padPaint) video.removeEventListener('seeked', padPaint); padPaint = null; drawTools(); if (!on) { layFloats(); return; }
    padMode = mode; video.pause(); const rate = () => fps || 30;
    const info = h('button', { type: 'button', class: 'kt-fp-info', dir: 'ltr', title: t('toolFrames'), onclick: () => frameSheet() });
    const paint = () => { const at = `${fmtTime(video.currentTime)}.${String(Math.floor((video.currentTime % 1) * 1000)).padStart(3, '0')}`; frameInfo((f) => { info.textContent = `${at} · ${f}`; }); };
    const step = (n: number) => { video.pause(); if (mpv && Math.abs(n) === 1) { mpv.command(n > 0 ? 'frame-step' : 'frame-back-step'); window.setTimeout(paint, 250); return; } seekTo(Math.max(0, video.currentTime + n / rate())); window.setTimeout(paint, 200); };
    const btn = (ic: string, label: string, fn: () => void, text?: string) => { const b = h('button', { type: 'button', class: 'kt-fp-btn', 'aria-label': label, title: label, onclick: (e: Event) => { e.stopPropagation(); fn(); } }, text ? h('b', null, text) : icon(ic)); return b; };
    if (mode === 'shot') {
      // (Held: a step at once, then on and on until let go; a key's Enter or Space is a single step.)
      const held = (ic: string, label: string, fn: () => void, text?: string) => { const b = h('button', { type: 'button', class: 'kt-fp-btn', 'aria-label': label, title: label, onclick: (e: MouseEvent) => { e.stopPropagation(); if (!e.detail) fn(); } }, text ? h('b', null, text) : icon(ic));
        b.addEventListener('pointerdown', (e) => { e.stopPropagation(); stopRepeat(); fn(); repeatTimer = window.setTimeout(() => { repeatTimer = window.setInterval(fn, 110); }, 420); });
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(ev, stopRepeat); return b; };
      const secStep = (d: number) => { video.pause(); seekTo(Math.max(0, video.currentTime + d)); window.setTimeout(paint, 200); };
      const subsSw = h('input', { type: 'checkbox', checked: getPrefs().frameSubs === true, 'aria-label': t('frameSubsSwitch'), onchange: () => { updatePrefs({ frameSubs: subsSw.checked }); window.dispatchEvent(new Event('kt-subsprefs')); } }) as HTMLInputElement;
      const seg = h('div', { class: 'kt-fp-seg', role: 'group', 'aria-label': t('frameFormat') });
      const drawSeg = () => seg.replaceChildren(...(['png', 'jpg'] as const).map((f) => h('button', { type: 'button', class: 'kt-fp-segbtn' + (shotExt() === f ? ' on' : ''), 'aria-pressed': String(shotExt() === f), onclick: (e: Event) => { e.stopPropagation(); updatePrefs({ frameFormat: f }); drawSeg(); } }, f.toUpperCase())));
      drawSeg();
      framePad = h('div', { class: 'kt-framepad kt-shotpad', role: 'group', 'aria-label': t('frameSaveTitle'), onpointerdown: (e: Event) => e.stopPropagation(), onclick: (e: Event) => e.stopPropagation() },
        h('div', { class: 'kt-fp-head' }, h('b', { class: 'kt-fp-title grow' }, t('frameSaveTitle')), info, btn('close', t('close'), () => toggleFramePad(false))),
        h('div', { class: 'kt-fp-row kt-fp-nav', dir: 'ltr' }, held('', t('back1s'), () => secStep(-1), '−1s'), held('rewind', t('frameBack'), () => step(-1)), held('fastForward', t('frameForward'), () => step(1)), held('', t('forward1s'), () => secStep(1), '+1s')),
        h('label', { class: 'switch-row kt-fp-switch' }, h('span', null, t('frameSubsSwitch'), h('small', null, t('frameSubsSwitchHint'))), subsSw),
        h('div', { class: 'kt-fp-line' }, h('span', null, t('frameFormat')), seg),
        h('div', { class: 'kt-fp-acts' },
          h('button', { type: 'button', class: 'btn primary small', onclick: (e: Event) => { e.stopPropagation(); void saveFrame(); } }, icon('camera'), h('span', null, t('frameSavePicture'))),
          // (PL1: «Make a clip from here» left to the bar's scissors; in its place the floating frame strip.)
          h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'float', onclick: (e: Event) => { e.stopPropagation(); toggleFramePad(false); toggleFrameStrip(true); } }, icon('railFloat'), h('span', null, t('floatControls')))),
        // (Many at once — the episode's main scenes as pictures, a grid, GIFs: Capture, the single picture's neighbour.)
        h('button', { type: 'button', class: 'btn tonal small kt-fp-capture', onclick: (e: Event) => { e.stopPropagation(); toggleFramePad(false); void captureSheet(); } }, icon('grid'), h('span', null, t('capTitle'))),
        h('button', { type: 'button', class: 'btn tonal small kt-fp-capture kt-fp-quote', onclick: (e: Event) => { e.stopPropagation(); void quoteCardNow(); } }, icon('images'), h('span', null, t('qcTitle'))),
        h('small', { class: 'kt-fp-hint' }, t('frameQuickHint')));
      root.append(framePad); paint(); padPaint = paint; video.addEventListener('seeked', paint); drawTools(); layFloats(); return;
    }
    const back = btn('rewind', t('frameBack'), () => step(-1)); const fwd = btn('fastForward', t('frameForward'), () => step(1));
    onLongPress(back, () => step(-10)); onLongPress(fwd, () => step(10));
    // (Saved frames with the subtitles on them — in their own fonts — or the picture alone: off unless turned on here.)
    const subsBtn = btn('subtitles', t('frameWithSubs'), () => { const on = !(getPrefs().frameSubs === true); updatePrefs({ frameSubs: on }); subsBtn.classList.toggle('on', on); subsBtn.setAttribute('aria-pressed', String(on)); flashText(on ? t('frameSubsOn') : t('frameSubsOff')); });
    subsBtn.classList.toggle('on', getPrefs().frameSubs === true); subsBtn.setAttribute('aria-pressed', String(getPrefs().frameSubs === true));
    framePad = h('div', { class: 'kt-framepad', dir: 'ltr', onpointerdown: (e: Event) => e.stopPropagation(), onclick: (e: Event) => e.stopPropagation() },
      info,
      h('div', { class: 'kt-fp-row' }, back, btn('camera', t('frameSave'), () => void saveFrame()), fwd, subsBtn, btn('close', t('close'), () => toggleFramePad(false))));
    root.append(framePad); paint(); padPaint = paint; video.addEventListener('seeked', paint); drawTools(); layFloats();
  }
  // ---- the bar's «Frame navigation and A/B» tool (one button for the two floating pieces, each as it was): a tap opens
  // what was last chosen — frame navigation (the pad), the A/B strip, or both — and closes what is open; the chooser
  // (held, right-clicked, or the first tap before any choice) picks it.
  type FabMode = 'frames' | 'ab' | 'both';
  const padOn = () => !!framePad && padMode === 'frames';
  /** The chooser's pick: its pieces opened, the other one closed if open. */
  function fabOpen(mode: FabMode) {
    if (mode !== 'ab') { if (!padOn()) toggleFramePad(true, 'frames'); } else if (padOn()) toggleFramePad(false);
    if (mode !== 'frames') { if (!abStrip) toggleAbStrip(true); } else if (abStrip) toggleAbStrip(false);
  }
  /** A tap toggles exactly the remembered pieces: all of them showing → they close; else the missing ones open. A piece
   *  opened another way (Trim's «A/B trimming», a key, the computer's A/B marker) and not in the choice stays. */
  function fabTap() {
    const m = getPrefs().fabMode; if (!m) { fabChooser(); return; }
    const pad = m !== 'ab', ab = m !== 'frames';
    if ((!pad || padOn()) && (!ab || !!abStrip)) { if (pad) toggleFramePad(false); if (ab) toggleAbStrip(false); return; }
    if (pad && !padOn()) toggleFramePad(true, 'frames'); if (ab && !abStrip) toggleAbStrip(true);
  }
  function fabChooser() {
    const cur = getPrefs().fabMode; const sh = openMenu(t('toolFramesAb'));
    sh.body.append(h('div', { class: 'dest-list kt-fab-modes', role: 'radiogroup', 'aria-label': t('toolFramesAb') }, ...([['frames', t('fabFrames'), 'stepFwd'], ['ab', t('fabAb'), 'repeat'], ['both', t('fabBoth'), 'frameAb']] as [FabMode, string, string][]).map(([m, l, ic]) =>
      h('button', { type: 'button', class: 'dest-row' + (cur === m ? ' on' : ''), role: 'radio', 'aria-checked': String(cur === m), 'data-mode': m, onclick: () => { sh.close(); updatePrefs({ fabMode: m }); fabOpen(m); } }, icon(ic), h('span', { class: 'grow' }, l), cur === m ? icon('check') : h('span')))),
      h('p', { class: 'hint' }, t('fabHint')));
  }
  /** Where the frame pad and the A/B strip (not placed by hand) go: small floats at the bottom right of the video in
   *  every language, stacked upward from just above the bottom controls — the strip lowest, the pad on it, a pair — and
   *  above the corner stack (skip, undo, up next) with 8 px between; a piece that would cover the subtitle line goes
   *  above it. No room upward: side by side. Root coordinates. */
  function floatPlan(sw = abStrip?.el.offsetWidth ?? 0, sh = abStrip?.el.offsetHeight ?? 0): { pad?: { x: number; y: number }; ab?: { x: number; y: number } } {
    // (In the controls' own CSS px: the window's measures divided by their zoom — the interface size, pcwide.css.)
    const z = zoomOf(bottom); const q0 = root.getBoundingClientRect(); const r = { width: q0.width / z, height: q0.height / z }; const cs = getComputedStyle(root); const v = (n: string) => Math.max(0, parseFloat(cs.getPropertyValue(n)) || 0);
    // (Laid-out places, not the hidden controls' slid ones.)
    const yIn = (e: HTMLElement) => { let y = 0; for (let x: HTMLElement | null = e; x && x !== root; x = x.offsetParent as HTMLElement | null) y += x.offsetTop; return y; };
    const tops = [...top.children].filter((x): x is HTMLElement => x instanceof HTMLElement && !!x.offsetHeight);
    const y0 = Math.max(8 + v('--safe-top'), ...tops.map((x) => yIn(x) + x.offsetHeight)) + 8;
    let lim = (bottom.offsetHeight ? yIn(bottom) : r.height - v('--safe-bottom')) - 8;
    // (The corner stack where it sits with the controls shown.)
    const stack = root.querySelector<HTMLElement>('.kt-pillstack'); if (stack?.offsetHeight) lim = Math.min(lim, r.height - bottom.offsetHeight - 12 - stack.offsetHeight - 8);
    const right = r.width - 12 - v('--safe-right'), left = 8 + v('--safe-left');
    const cue = [...root.querySelectorAll<HTMLElement>('.kt-cue')].map((x) => x.getBoundingClientRect()).filter((q) => q.height).map((q) => ({ l: (q.left - q0.left) / z, r: (q.right - q0.left) / z, t: (q.top - q0.top) / z, b: (q.bottom - q0.top) / z }));
    type B = { w: number; h: number }; type P = { x: number; y: number };
    const pieces = [padOn() && framePad ? { w: framePad.offsetWidth, h: framePad.offsetHeight } : null, abStrip && sw && !abStrip.placed() ? { w: sw, h: sh } : null];
    // (One pair: the strip lowest, the pad on it, right edges aligned, its bottom at `bot` — or side by side along one line.)
    const lay = (side: boolean, bot: number): (P | null)[] => {
      let y = bot, x = right; const out: (P | null)[] = [null, null];
      for (const i of [1, 0]) { const b = pieces[i]; if (!b) continue; out[i] = { x: x - b.w, y: (side ? bot : y) - b.h }; if (side) x -= b.w + 8; else y -= b.h + 8; }
      return out;
    };
    const over = (o: (P | null)[]) => cue.filter((q) => o.some((p, i) => p && p.x < q.r && p.x + pieces[i]!.w > q.l && p.y < q.b && p.y + pieces[i]!.h > q.t));
    const fits = (o: (P | null)[]) => o.every((p, i) => !p || (p.y >= y0 && p.x >= left && p.y + pieces[i]!.h <= lim + 0.5));
    const above = (side: boolean) => { const o = lay(side, lim); const q = over(o); return q.length ? lay(side, Math.min(...q.map((c) => c.t)) - 8) : o; };
    // (Clear of the subtitle line at the bottom; else the pair above the line; else at the bottom all the same. The line
    // itself never moves for the pair — 0.27.1: a sign or karaoke stays where the file puts it.)
    const plans: (P | null)[][] = [lay(false, lim), lay(true, lim), above(false), above(true)];
    const best = plans.find((o) => fits(o) && !over(o).length) ?? lay(false, lim);
    const at = (p: P | null, i: number) => (p ? { x: Math.max(left, p.x), y: Math.max(8, Math.min(p.y, r.height - pieces[i]!.h - 8)) } : undefined);
    return { pad: at(best[0], 0), ab: at(best[1], 1) };
  }
  /** The pad and the strip put in their places (again: opened, closed, the screen turned or resized); the first-run
   *  hint moved aside or waiting. */
  function layFloats() {
    requestAnimationFrame(() => {
      if (playerGone) return;
      const p = floatPlan(); if (framePad && padMode === 'frames' && p.pad) { framePad.style.inset = 'auto'; framePad.style.left = `${p.pad.x}px`; framePad.style.top = `${p.pad.y}px`; }
      abStrip?.place(); hintAside();
      // (The corner stack coming or going — a skip pill, the up-next card —: laid out again.)
      const st = root.querySelector<HTMLElement>('.kt-pillstack'); if (st && !stackRo && typeof ResizeObserver === 'function') { stackRo = new ResizeObserver(() => { if (framePad || abStrip) layFloats(); }); stackRo.observe(st); offs.push(() => { stackRo?.disconnect(); abRo?.disconnect(); }); }
    });
  }
  let stackRo: ResizeObserver | null = null;
  listen(window, 'resize', () => layFloats());
  /** The frame's number and the count, as «frame n / total»: mpv's own estimates (REX: right on variable-rate files),
   *  else the time × the measured rate; said at once, then again with mpv's numbers. */
  function frameInfo(say: (s: string) => void) {
    const base = { time: video.currentTime, duration: video.duration || 0, fps: fps || 30 };
    const out = (n?: number | null, c?: number | null) => { const f = PM.frameCount({ ...base, number: n, count: c }); say(`${t('frameShort')} \u2066${localDigits(f.n)}${f.total ? ` / ${localDigits(f.total)}` : ''}\u2069`); }; // (the numbers isolated: «n / total» never turned round by an Arabic word beside it)
    const num = (x: string | null) => (x === null || x === '' ? null : Number(x));
    out(); if (mpv) void Promise.all([mpv.get('estimated-frame-number'), mpv.get('estimated-frame-count')]).then(([n, c]) => { if (!playerGone) out(num(n), num(c)); }).catch(() => undefined);
  }
  function frameSheet() {
    video.pause(); const sh = openMenu(t('toolFrames'), { onClose: () => video.removeEventListener('seeked', paint) }); const rate = () => fps || 30;
    const info = h('p', { class: 'kt-frame-info', dir: 'ltr' }); const paint = () => { const at = `${fmtTime(video.currentTime)}.${String(Math.floor((video.currentTime % 1) * 1000)).padStart(3, '0')}`; frameInfo((f) => { info.textContent = `${at} · ${f} · ${localDigits(Math.round(rate() * 100) / 100)} fps`; }); };
    const step = (n: number) => { if (mpv && Math.abs(n) === 1) { mpv.command(n > 0 ? 'frame-step' : 'frame-back-step'); window.setTimeout(paint, 250); return; } seekTo(Math.max(0, video.currentTime + n / rate())); window.setTimeout(paint, 200); };
    const b = (label: string, fn: () => void, cls = 'chip') => h('button', { type: 'button', class: cls, onclick: fn }, label);
    sh.body.append(info, h('div', { class: 'kt-frame-row', dir: 'ltr' }, b('−10', () => step(-10)), b('−1', () => step(-1)), b('+1', () => step(1)), b('+10', () => step(10))),
      h('div', { class: 'row-actions wrap' },
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => void saveFrame() }, icon('camera'), t('frameSave')),
        h('label', { class: 'row switch-row' }, h('span', null, t('frameWithSubs')), h('input', { type: 'checkbox', checked: getPrefs().frameSubs === true, onchange: (e: Event) => updatePrefs({ frameSubs: (e.target as HTMLInputElement).checked }) })),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { abA = video.currentTime; flashText(`A ${fmtTime(abA)}`); drawMarks(); } }, t('framePointA')),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { abSetB(); } }, t('framePointB')),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void cutSheet(); } }, icon('scissors'), t('toolCut'))));
    paint(); video.addEventListener('seeked', paint); offs.push(() => video.removeEventListener('seeked', paint));
  }
  /** The decoder (mpv): hardware, hardware with copying, software — the file opened again at the same place. */
  function decoderSheet() {
    const sh = openMenu(t('toolDecoder'));
    if (!mpv) { sh.body.append(h('p', { class: 'hint' }, t('decoderWebOnly'))); return; }
    const now = h('small', { class: 'src' }); void mpv.get('hwdec-current').then((v) => { now.textContent = `${t('decoderNow')}: ${v && v !== 'no' ? v : t('decoderSoftware')}`; });
    const choose = (v: PlayerPrefs['hwdec']) => { updatePrefs({ hwdec: v }); const ex = mpvExtra(getPrefs()); mpv.set('vo', ex.vo); mpv.set('hwdec', ex.hwdec); pic.recheck(); sh.close(); flashText(v === 'sw' ? t('decoderSoftware') : v === 'direct' ? t('decoderDirect') : t('decoderHw')); window.setTimeout(paintDecoder, 800); };
    sh.body.append(now, h('div', { class: 'dest-list' }, ...([['hw', t('decoderHw'), t('decoderHwHint')], ['direct', t('decoderDirect'), t('decoderDirectHint')], ['sw', t('decoderSoftware'), t('decoderSoftwareHint')]] as [PlayerPrefs['hwdec'], string, string][]).map(([v, l, d]) => h('button', { type: 'button', class: 'dest-row' + (getPrefs().hwdec === v ? ' on' : ''), onclick: () => choose(v) }, icon('chip'), h('span', { class: 'grow' }, h('span', null, l), h('small', { class: 'src', style: { display: 'block' } }, d))))));
    // (The phone's mpv: the reader's Lua scripts — on, a binding run, a message sent — menu/engineVideo.ts.)
    if (!nativePlatformIs('desktop')) sh.body.append(h('button', { type: 'button', class: 'dest-row kt-lua-open', onclick: () => { sh.close(); void import('./menu/engineVideo').then((M) => M.luaPanel(mpv)); } }, icon('note'), h('span', { class: 'grow' }, h('span', null, t('luaTitle')), h('small', { class: 'src' }, getPrefs().luaOn ? t('luaPanelHint') : t('luaOffHint')))));
  }
  /** The screen's turn: as the phone is held, landscape, portrait — kept locked so. */
  function cycleOrientation() {
    const next = orientLock === 'any' ? 'landscape' : orientLock === 'landscape' ? 'portrait' : 'any'; orientLock = next; turnedByHand(next === 'any' ? null : next);
    void turnScreen(next === 'any' ? 'device' : next).catch(() => toast(t('rotationUnavailable'), 'error'));
    flashText(next === 'any' ? t('orientationAuto') : next === 'landscape' ? t('orientationLandscape') : t('orientationPortrait'));
  }

  let orientLock: 'any' | 'landscape' | 'portrait' = 'any';
  /** The phone's rotate button: upright ↔ sideways, locked so (sideways, «Rotate for full screen» takes the full screen as a turn of the phone would). */
  function rotateTurn() {
    const next = landscape.matches ? 'portrait' : 'landscape'; orientLock = next; turnedByHand(next);
    // (Following the device: the lock lets go once the phone is held this way, and the sensor turns the player again.)
    void turnScreen(next, getPrefs().orientation === 'auto').catch(() => toast(t('rotationUnavailable'), 'error'));
    flashText(next === 'landscape' ? t('orientationLandscape') : t('orientationPortrait'));
  }
  /** The picture's zoom (and its pan put back). */
  /** The zoom sheet (REX's): menu/picture.ts. */
  function zoomSheet() { const sh = openMenu(t('toolZoom'), { id: 'zoom' }); zoomBody(sh, picHost); }
  const picHost: PictureHost = {
    framing: () => ({ zoom, panX, panY, scaleX, scaleY }),
    setFraming: (f) => { if (f.zoom !== undefined) zoom = PM.clampZoom(f.zoom); if (f.panX !== undefined) panX = f.panX; if (f.panY !== undefined) panY = f.panY; if (f.scaleX !== undefined) scaleX = PM.clampScale(f.scaleX); if (f.scaleY !== undefined) scaleY = PM.clampScale(f.scaleY); applyTransform(); },
    aspect: () => aspect, setAspect: (a) => { aspect = a; applyAspect(); remember(key, { aspect }); }, aspectName: (a) => aspectName(a), get phone() { return phoneUi(); },
  };
  /** The stream's qualities (an online stream's variants, as mpv lists them), or that there is only one. */
  function qualitySheet() {
    const sh = openMenu(t('toolQuality'));
    const vids = mpv ? mpv.tracks().filter((x) => x.type === 'video') : [];
    if (vids.length < 2) { sh.body.append(h('p', { class: 'hint' }, video.videoHeight ? t('qualityOnly', { q: `\u2066${localDigits(video.videoWidth)}×${localDigits(video.videoHeight)}\u2069` }) : t('qualityOnlyUnknown'))); return; }
    sh.body.append(h('div', { class: 'dest-list' }, ...vids.map((x) => h('button', { type: 'button', class: 'dest-row' + (x.selected ? ' on' : ''), onclick: () => { mpv!.set('vid', x.id); sh.close(); } }, icon('hq'), h('span', { class: 'grow' }, x.title || `#${x.id}`), h('small', { class: 'src' }, (x.codec ?? '').toUpperCase())))));
  }
  // ---- the playback stats over the picture (stats.ts, loaded the first time they are shown)
  let statsOff: (() => void) | null = null; let statsWant = false;
  function toggleStats() {
    if (statsOff || statsWant) { statsWant = false; statsOff?.(); statsOff = null; drawTools(); return; }
    statsWant = true; drawTools();
    void import('./stats').then((m) => {
      if (!statsWant || playerGone) return; statsWant = false;
      const key = KT.keysOf(KT.loadKeys()).stats.map(KT.comboLabel).join(' / ');
      const subName = () => { if (mpv) { const x = mpv.tracks().find((y) => y.type === 'sub' && y.selected); return x ? x.title || x.lang || `#${x.id}` : null; } return S.current ? S.current.name : null; };
      const audioName = () => { if (mpv) { const y = mpv.tracks().find((z) => z.type === 'audio' && z.selected); return y ? y.title || y.lang || `#${y.id}` : null; } const x = (audioRows() ?? []).find((y) => y.selected); return x ? x.title || x.lang || null : null; };
      statsOff = m.openStats(root, { video, engine: () => (mpv ? 'mpv' : beside ? 'webff' : 'web'), fps: () => fps, mpvGet: mpv ? (n) => mpv.get(n) : null, audio: audioName, sub: subName, level: () => video.volume * boost, key,
        // (The page chosen in Settings → Player → Recovery & stats; the keys page lists the reader's real keys.)
        page: getPrefs().statsPage, keys: () => { const tbl = KT.keysOf(KT.loadKeys()); return KT.KEY_ACTIONS.filter((x) => tbl[x.id].length).map((x) => [x.id === 'seekPercent' ? '0–9' : tbl[x.id].map(KT.comboLabel).join(' / '), t(x.label as 'scPlayPause')] as [string, string]); } });
      drawTools();
    });
  }
  /** The keys, as a list (a computer's keyboard). */
  /** The «?» list: the reader's real keys, from the one key table, by group. */
  function shortcutsSheet() {
    // (KEYS1: the same table, groups and names as Settings → Shortcuts; the mouse's Ctrl + drag said under it.)
    KT.setKeyWords({ Space: t('kbSpace') }); const sh = openMenu(t('shortcutsTitle')); const tbl = KT.keysOf(KT.loadKeys());
    for (const g of KT.KEY_GROUPS) sh.body.append(h('h4', null, t(`scGroup_${g}` as 'scGroup_playback')), h('div', { class: 'info-list' }, ...KT.KEY_ACTIONS.filter((x) => x.group === g && tbl[x.id].length).map((x) => h('div', { class: 'row' }, h('kbd', { dir: 'ltr' }, x.id === 'seekPercent' ? '0–9' : tbl[x.id].map(KT.comboLabel).join(' / ')), h('span', null, t(x.label as 'scPlayPause'))))));
    sh.body.append(h('p', { class: 'hint' }, t('scCtrlDragHint')));
  }
  drawTools();
  // (Settings → Player → Recovery & stats: the stats shown as the video opens.)
  if (getPrefs().statsAtOpen) toggleStats();
  /** More, in cards (views/menuCards.ts), at its button on a computer: the picture, the sound, the episodes and the sleep
   *  timer as tiles; how it plays (what is on or off stays open under the finger); its marks; where to send it; the rest. */
  function moreSheet(at?: Event) {
    const sh = openMenu(src.name, { id: 'more', size: 'tall', at }); const M = menuCards(sh); const P2 = getPrefs(); const mt = metaNow(); const n = src.playlist?.length ?? 0;
    const top = M.card(undefined, 'top');
    top.tile('images', t('videoSection'), () => videoSheet(), { on: !!(rotate || crop || P2.filterPreset) });
    top.tile('volume', t('audioSection'), () => (pcUi ? pcAudio() : phoneAudio()), { on: !!P2.eqOn });
    if (n > 1) top.tile('list', t('playlist'), () => playlistMenu()); else if (batchFiles().length > 1) top.tile('list', t('episodes'), () => (pcUi ? episodesPanel() : batchSheet())); else if (mt?.episode && (mt.anilistId || mt.imdbId)) top.tile('list', t('episodes'), () => episodesPanel());
    top.tile('timer', t('sleepTimer'), () => (pcUi ? openSpeedMenu(api, anchorOf('speed')) : phoneSpeed('sleep')), { on: !!sleepAt || !!sleepEnds });

    const play = M.card(t('mgPlayback'), 'playback');
    if (mt?.anilistId || mt?.imdbId || src.another) play.row('swap', t('scStreams'), () => streamsPanel());
    if (n > 1 && batchFiles().length > 1) play.row('folder', t('batchFiles'), () => (pcUi ? episodesPanel() : batchSheet()), { value: localDigits(batchFiles().length) });
    play.choice('repeat', t('repeatMode'), [['off', t('rpOff')], ['one', t('rpOne')], ['all', t('rpAll')]], () => repeat, (v) => { repeat = v; updatePrefs({ repeat: v }); drawTools(); });
    if (Q.shuffles(n, !!qx)) play.toggle('shuffle', t('shuffleOn'), () => getPrefs().shuffle, (v) => { updatePrefs({ shuffle: v }); drawTools(); });
    if (!mpv) play.toggle('ambience', t('ambientMode'), () => getPrefs().ambient, (v) => { updatePrefs({ ambient: v }); ambientTick(); drawTools(); });
    play.toggle('headphones', t('pictureOff'), () => pictureOff, (v) => { pictureOff = v; root.classList.toggle('picture-off', v); }, { act: 'picture-off' });

    const mk = M.card(t('mgMarks'), 'marks');
    mk.row('chapters', t('toolChaptersBookmarks'), () => stopsSheet(), { value: [chapters.length, marks.length].filter(Boolean).map((x) => localDigits(x)).join(' / ') || undefined });
    mk.row('clock', t('jumpToTime'), () => jumpSheet());
    mk.row('scissors', t('cutClip'), () => void cutSheet(), abA !== null && abB !== null ? { value: `${fmtTime(abA)} – ${fmtTime(abB)}` } : { sub: t('cutClipHint') });

    const send = M.card(t('mgSend'), 'send');
    if (remote && !video.disableRemotePlayback && !castHere()) send.row('tv', t('castTo'), () => void cast());
    if (castHere() && !src.forCaller) castRow(send);
    // (Another phone or computer with the app on this network — src/remote/playOn.ts.)
    if ((window.kurokawaTools as { lanFind?: unknown } | undefined)?.lanFind || (nativePlatformIs('android') && !!(ktPlugin() as { lanFind?: unknown } | null)?.lanFind)) send.row('wifi', t('playOn'), () => void import('../remote/playOn').then((m) => m.playOnSheet({ url: src.url, name: src.name, localPath: src.localPath, headers: src.headers, meta: metaNow(), at: () => video.currentTime, pause: () => video.pause() })));
    if (canOpenWith()) send.row('playCircle', t('openWithPlayer'), () => void openWith());
    send.row('external', t('openWithSystem'), () => void import('../native').then((x) => x.openExternal(src.localPath ? `file://${src.localPath}` : src.url)));

    const rest = M.card(t('mgSettings'), 'settings');
    rest.row('grid', t('playerTools'), () => ctl.toolsSheet(at));
    if (!pcUi) rest.row('layout', t('ledOpen'), () => api.editLayout(), { cls: 'kt-edit-layout' });
    rest.row('plus', t('customButtons'), () => customSheet(), { value: P2.customButtons.length ? localDigits(P2.customButtons.length) : undefined });
    rest.row('info', t('mediaInfo'), () => infoSheet());
    rest.row('settings', t('playerSettings'), () => playerSettingsSheet());
  }
  function customSheet() { void import('./customButtons').then((m) => m.customButtonsSheet({ now: () => video.currentTime, changed: () => chrome.drawCustom() })); }
  function infoSheet() {
    const sh = openMenu(t('mediaInfo'));
    const rows: [string, string][] = [[t('fileName'), src.name], [t('resolution'), `${localDigits(video.videoWidth)}×${localDigits(video.videoHeight)}`], [t('duration'), fmtTime(video.duration)]];
    if (fps) rows.push([t('frameRate'), `${localDigits(fps)} fps`]);
    const a = audioTracks(); if (a) rows.push([t('audioTracks'), localDigits(a.length)]);
    rows.push([t('subtitlesCount'), localDigits(S.tracks.length)]);
    if (src.task?.total) rows.push([t('size'), formatBytes(src.task.total)]);
    const q = (video as HTMLVideoElement & { getVideoPlaybackQuality?(): { droppedVideoFrames: number; totalVideoFrames: number } }).getVideoPlaybackQuality?.(); if (q) rows.push([t('frames'), `${localDigits(q.totalVideoFrames)} (${t('dropped', { n: q.droppedVideoFrames })})`]);
    rows.push(['URL', src.localPath ?? src.url]);
    const dl = h('dl', { class: 'kv' }, ...rows.flatMap(([k, v]) => [h('dt', null, k), h('dd', { dir: 'auto' }, v)]));
    sh.body.append(dl);
    // (Streams and codecs from ffprobe, where it is at hand.)
    void (async () => { if (!src.localPath) return; const pr = await probe(); const st = (pr as { streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; channels?: number; sample_rate?: string; tags?: { language?: string; title?: string } }[] } | null)?.streams ?? []; if (!st.length) return; dl.append(h('dt', null, t('streams')), h('dd', { dir: 'ltr' }, st.map((s) => `${s.codec_type} · ${s.codec_name}${s.width ? ` ${s.width}×${s.height}` : ''}${s.channels ? ` ${s.channels}ch ${s.sample_rate ?? ''}` : ''}${s.tags?.language ? ` [${s.tags.language}]` : ''}`).join('\n'))); })();
  }
  function playerSettingsSheet() {
    const sh = openMenu(t('playerSettings'));
    void import('./panel').then((m) => sh.body.append(m.playerPrefsPanel((keys) => {
      if (keys.some((k) => /^sub/.test(k))) { S.applySubStyle(); delete subBox.dataset.last; S.drawSubs(video.currentTime); }
      if (keys.some((k) => ['normalize', 'mono', 'balance', 'audioDelay', 'volumeBoost', 'audioChannels'].includes(k))) applySound();
      if (keys.includes('aspect')) { aspect = getPrefs().aspect; applyAspect(); }
      if (keys.includes('showClock')) clock.hidden = !getPrefs().showClock;
      if (keys.includes('gesturesInPanels')) syncGp();
      if (keys.some((k) => ['accent', 'seekStyle', 'controlsDim', 'showTitle', 'chapterMarks', 'controlSize', 'titleScale', 'seekBounce', 'seekGlass', 'loadingCircle', 'reduceMotion'].includes(k) || /^seek(Height|Dot|Color|Buf)/.test(k))) S.applySubStyle();
      if (keys.includes('titleSeriesFirst')) chrome.paintTitle?.(); if (keys.includes('hdrBadge')) chrome.paintQuality?.();
      if (keys.some((k) => /^fsClock/.test(k))) fsc?.refresh();
      if (keys.some((k) => ['bar', 'abSeparate', 'topTools', 'portraitTools', 'playControls', 'showPrevNext', 'phoneLayout', 'ctlStyle'].includes(k))) drawTools();
      if (keys.includes('showRemaining') || keys.includes('speedRemaining')) onTime();
      // (Precise seeking, at once for the file playing.)
      if (keys.includes('preciseSeek') && mpv) mpv.set('hr-seek', getPrefs().preciseSeek ? 'yes' : 'default');
      if (keys.includes('seekStyle')) wave.restyle();
      if (keys.includes('repeat')) repeat = getPrefs().repeat;
      if (keys.includes('ambient')) ambientTick();
      if (keys.includes('skipSilence') || keys.some((k) => /^silence/.test(k))) { quietNow(); drawTools(); }
      if (keys.includes('pitchCorrection')) video.preservesPitch = getPrefs().pitchCorrection;
    })));
  }
  /** The clip sheet: on the A/B set, or (`from`: «Make a clip from here») begun at that frame, ten seconds long. */
  async function cutSheet(from?: number, seg?: Segment, kind?: 'gif', auto?: { a: number; b: number; burn: boolean }) {
    const { cutClipSheet } = await import('./cut');
    // (mpv showing the file's own subtitle track, none loaded by the page: that track, by its number among the file's.)
    const own = mpv && !S.current ? mpv.tracks().filter((x) => x.type === 'sub' && !x.external) : []; const ownAt = own.findIndex((x) => x.selected);
    const embeddedSub = ownAt >= 0 ? { index: ownAt, name: own[ownAt].title || own[ownAt].lang || `#${ownAt + 1}`, codec: own[ownAt].codec } : undefined;
    // (The trimmer works on this file's segments: the one given, else the A/B loop, else the newest segment.)
    const last = auto ? undefined : seg ?? (abA === null && from === undefined ? segList[segList.length - 1] : undefined);
    const D0 = video.duration || 0; const a0 = auto ? auto.a : last ? last.a : from !== undefined ? from : abA ?? Math.max(0, video.currentTime - 30); const b0 = auto ? auto.b : last ? last.b : from !== undefined ? (D0 ? Math.min(D0, from + 10) : from + 10) : abB ?? video.currentTime;
    await cutClipSheet({ src, a: a0, b: b0, kind, ...(auto ? { auto: { burn: auto.burn } } : {}), audioIndex: (() => { const at = audioTracks(); if (!at) return undefined; for (let k = 0; k < at.length; k++) if (at[k].enabled) return k; return undefined; })(), segments: segList, segId: last?.id, saveSeg: (id, x, y) => { segList = segList.map((q) => (q.id === id ? { ...q, a: x, b: y } : q)); setFileSegs(segSrc, segList); drawSegBar(); }, duration: video.duration, embeddedSub, subtitle: S.current ? { name: S.current.name, lang: S.current.lang, ass: S.current.ass ? (await import('./subFont')).styledText(S.current.ass) : undefined, cues: S.current.cues, delay: S.subDelay, ...(await subLookNow()) } : undefined, ownStyle: embeddedSub ? (await subLookNow('mpv')).style : undefined, skips: (skipH?.segments() ?? []).flatMap((sg) => { const k = skipKindOf(sg); return k === 'intro' || k === 'outro' ? [{ kind: k, a: sg.start, b: sg.end }] : []; }), thumbAt: sheets ? (tm: number) => { const s0 = sheets?.at(tm); return s0 ? { ...s0, tileW: SPRITE.width, tileH: 0, cols: SPRITE.cols, rows: SPRITE.rows } : null; } : undefined, video, fps: fps || undefined, setRange: (x, y) => { abA = x; abB = y; ctl.paint('ab'); drawMarks(); }, abTrim: () => { if (!abStrip) toggleAbStrip(true); } }); }

  /** Capture: the episode's main scenes taken as stills, a grid, GIFs (src/capture). A stream is captured once whole. */
  async function captureSheet() {
    const { openCapture } = await import('../capture/sheet');
    const tk = src.task; const fi = src.fileIndex ?? 0; const whole = (x?: Task) => !!x && (x.state === 'done' || x.state === 'seeding' || x.files.some((f) => f.index === fi && f.size > 0 && f.done >= f.size));
    let stream: import('../capture/job').CaptureSource['stream'];
    if (tk) {
      // (The download's state now, not as it was when the player opened.)
      const { getEngine } = await import('../engine'); const eng = getEngine(); const cur = (await eng.list().catch(() => [] as Task[])).find((y) => y.id === tk.id); let now = cur ? whole(cur) : whole(tk);
      if (!now) stream = { complete: () => now, onComplete: (fn) => { let un: (() => void) | null = eng.onChange((ts) => { if (!now && whole(ts.find((y) => y.id === tk.id))) { now = true; un?.(); un = null; fn(); } }); return () => { un?.(); un = null; }; } };
    }
    const fonts: Record<string, Uint8Array> = {}; for (let i = 0; i < S.packFonts.length; i++) { try { fonts[`pack-font-${i}.ttf`] = new Uint8Array(await (await fetch(S.packFonts[i])).arrayBuffer()); } catch { /* gone */ } }
    const capMarks = (times: number[] | null) => { bar.querySelectorAll('.kt-capmark').forEach((x) => x.remove()); const D = video.duration; if (!times || !D || !isFinite(D)) return; for (const tm of times) bar.append(h('i', { class: 'kt-capmark', 'aria-hidden': 'true', style: { left: `${Math.max(0, Math.min(100, (tm / D) * 100))}%` } })); };
    openCapture({ video, leave: () => close(), marks: capMarks, ab: abA !== null && abB !== null ? { a: abA, b: abB } : null, seek: (tm) => { video.pause(); seekTo(tm); }, hasSubtitle: !!S.current || !!(mpv && mpv.tracks().some((x) => x.type === 'sub')), source: { src: src.localPath ?? src.url, name: src.name, meta: src.meta ? { show: (src.meta as { title?: string }).title, ep: (src.meta as { episode?: number }).episode !== undefined ? String((src.meta as { episode?: number }).episode) : undefined } : undefined, chapters: chapters.length ? chapters : undefined, fonts, stream,
      subtitle: S.current ? { name: S.current.name, ass: S.current.ass ? (await import('./subFont')).styledText(S.current.ass) : undefined, cues: S.current.cues, delay: S.subDelay, ...(await subLookNow()) } : undefined } });
  }

  // ---- another player's extras: the ambient glow, chapters, skipping openings (the skip-times service), another player
  // The ambient glow: the picture's average colour spilled around it, a few times a second.
  const amb = document.createElement('canvas'); amb.width = 8; amb.height = 5; let ambTimer = 0;
  function ambientTick() { window.clearInterval(ambTimer); root.classList.toggle('ambient', getPrefs().ambient); if (!getPrefs().ambient) return; const g = amb.getContext('2d', { willReadFrequently: true }); ambTimer = window.setInterval(() => { if (!g || video.paused || !video.videoWidth) return; try { g.drawImage(video, 0, 0, 8, 5); const d = g.getImageData(0, 0, 8, 5).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; root.style.setProperty('--ambient', `rgb(${Math.round(r / n)} ${Math.round(gg / n)} ${Math.round(b / n)})`); } catch { /* a protected stream */ } }, 350); }
  ambientTick();
  // Chapters of a local file (ffprobe), marked on the bar; openings and endings among them become skips.
  let chapters: { start: number; end: number; title: string }[] = [];
  let chaptersDone: (c: Chapter[]) => void = () => undefined; const chaptersReady = new Promise<Chapter[]>((r) => { chaptersDone = r; });
  const skips: { start: number; end: number; kind: 'sponsor'; label?: string }[] = [];
  let probed: Promise<unknown> | null = null;
  const probe = () => (probed ??= (async () => {
    if (!src.localPath) return null;
    const d = window.kurokawaTools as unknown as { ffprobe?(p: string): Promise<unknown> } | undefined;
    const { ktPlugin } = await import('../native'); const kp = ktPlugin() as unknown as { ffprobe?(o: { path: string }): Promise<{ json: string }> } | null;
    try { return d?.ffprobe ? await d.ffprobe(src.localPath) : kp?.ffprobe ? JSON.parse((await kp.ffprobe({ path: src.localPath })).json) : null; } catch { return null; }
  })());
  void (async () => {
    const pr = await probe() as { chapters?: { start_time: string; end_time: string; tags?: { title?: string } }[] } | null;
    chapters = (pr?.chapters ?? []).map((c) => ({ start: Number(c.start_time), end: Number(c.end_time), title: c.tags?.title ?? '' })).filter((c) => isFinite(c.start) && c.end > c.start);
    // (No ffprobe here, or a stream: mpv's own chapter list, once the file is open.)
    if (!chapters.length && mpv) { if (video.readyState < 1) await new Promise((r) => video.addEventListener('loadeddata', r, { once: true })); if (playerGone) return; chapters = mpvChapters(await mpv.get('chapter-list'), video.duration); }
    // (Openings, recaps, credits, previews and sponsor stretches among them: skip segments — chapterKinds.ts, skipHost.ts; the
    // sponsor stretches also drawn on the bar here.)
    for (const c of chapters) { const sb = /^\[SponsorBlock\]:?\s*(.*)$/i.exec(c.title); if (sb) skips.push({ start: c.start, end: c.end, kind: 'sponsor', label: sb[1] }); }
    chaptersDone(chapters);
    chapters = chapters.filter((c) => !/^\[SponsorBlock\]/i.test(c.title));
    // (The sponsor stretches are drawn with the other parts — seekMarks.ts, from skipHost's list; the replay heatmap above
    // the bar, from yt-dlp's info.json beside the file.)
    if (src.localPath && getPrefs().heatmap) { void (async () => { const { readSidecar } = await import('../downloads/sidecars'); const raw = await readSidecar(src.localPath!.replace(/\.[^./]+$/, '') + '.info.json'); if (!raw) return; let hm: { start_time: number; end_time: number; value: number }[] = []; try { hm = (JSON.parse(raw) as { heatmap?: typeof hm }).heatmap ?? []; } catch { return; } if (!hm.length) return; const draw = () => { const dur = video.duration || 0; if (!dur) return; let heat = bar.querySelector('.kt-heat') as HTMLElement | null; if (!heat) { heat = h('div', { class: 'kt-heat' }); bar.append(heat); } heat.replaceChildren(...hm.map((x) => h('i', { style: { insetInlineStart: `${(x.start_time / dur) * 100}%`, width: `${((x.end_time - x.start_time) / dur) * 100}%`, height: `${Math.round(Math.max(0.08, Math.min(1, x.value)) * 100)}%` } }))); }; if (video.duration) draw(); else video.addEventListener('loadedmetadata', draw, { once: true }); })(); }
    const draw = () => { drawChapterTicks(bar, chapters, video.duration || 0); if (chapters.length) drawTools(); };
    if (video.duration) draw(); else video.addEventListener('loadedmetadata', draw, { once: true });
  })();
  function chapterStep(dir: number) { if (!chapters.length) { seekBy(dir * getPrefs().doubleTapSeek); return; } const c = video.currentTime; const i = chapters.findIndex((x) => c >= x.start && c < x.end); const nx = chapters[(i < 0 ? 0 : i) + dir]; if (nx) { seekTo(nx.start); flashText(nx.title || t('chapterN', { n: chapters.indexOf(nx) + 1 })); } }
  // Dragging the subtitles up or down moves them (another player's way); the position is kept. A pinch on them
  // resizes them.
  // (A swipe sideways on them goes to the next or the previous line; two fingers pinching them change their size.)
  const subPointers = new Map<number, { x: number; y: number }>(); let pinch0 = 0; let size0 = 0;
  for (const box of [subBox, subTop]) box.addEventListener('pointerdown', (e) => {
    if (locked || !(e.target as HTMLElement).closest('.kt-cue')) return; e.stopPropagation(); const r = stage.getBoundingClientRect(); const x0 = e.clientX, y0 = e.clientY; const top = box === subTop && !!S.secondary; const two = top || !!(e.target as HTMLElement).closest('.kt-cue2'); const p0 = getPrefs().subPos; box.setPointerCapture(e.pointerId);
    subPointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); let moved = false; let swiped = false;
    if (subPointers.size === 2) { const [a, b] = [...subPointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); size0 = two ? Math.round(subPrefs().second.scale * 100) : getPrefs().subSize; }
    const mv = (ev: PointerEvent) => {
      subPointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (subPointers.size >= 2 && pinch0 > 0) { const [a, b] = [...subPointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const sz = Math.max(40, Math.min(two ? 140 : 250, Math.round((size0 * d) / pinch0 / 5) * 5)); if (two) setSubPrefs({ second: { ...subPrefs().second, scale: sz / 100 } }); else updatePrefs({ subSize: sz }); S.applySubStyle(); flashText(`${localDigits(sz)}%`, true); moved = true; return; }
      const dx = ev.clientX - x0, dy = ev.clientY - y0; if (!moved && Math.abs(dx) < 8 && Math.abs(dy) < 8) return; moved = true;
      if (Math.abs(dx) > Math.abs(dy) * 1.5) { if (!swiped && Math.abs(dx) > 48 && getPrefs().subtitleSwipe !== false) { swiped = true; S.subLine(dx > 0 ? -1 : 1); } return; }
      if (swiped) return; if (top) return; const d = ((y0 - ev.clientY) / r.height) * 100; updatePrefs({ subPos: Math.max(5, Math.min(100, Math.round(p0 - d))) }); S.applySubStyle(); };
    const up = (ev: PointerEvent) => { subPointers.delete(ev.pointerId); if (subPointers.size < 2) pinch0 = 0; box.removeEventListener('pointermove', mv); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up); };
    box.addEventListener('pointermove', mv); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  });
  // Another player (another app) through Android's chooser.
  function canOpenWith() { return !!window.kurokawaTools || !!(window as unknown as { Capacitor?: { isNativePlatform?(): boolean } }).Capacitor?.isNativePlatform?.(); }
  /** A television (src/cast): the video handed over where it is with the subtitle on screen, this player closed. */
  function castTv() {
    // (A message of this player's with a button — «Subtitle added … Change» — would lie over the televisions and outlive it.)
    const quiet = () => document.querySelectorAll('.toast.with-action:not(.undo-snack)').forEach((e) => e.remove()); quiet();
    void Promise.all([import('../cast/devices'), import('../cast/subs')]).then(([D, U]) => D.castSheet((d) => {
      if (playerGone) return; const m = src.task?.meta ?? src.meta; const cur = S.current; const tr = S.tracks.filter((x) => x.cues.length); const sid = cur ? 0 : mpv?.sid() ?? 0;
      const s = { src, at: video.ended || video.duration === Infinity ? 0 : video.currentTime, dur: video.duration, watched: watchedSent, segs: skipH?.segments() ?? [], subDelay: S.subDelay,
        // (None at all here — or not read yet, a server's still on their way —: looked for as the television is told.)
        had: S.tracks.length || mpv?.tracks().some((x) => x.type === 'sub') ? { list: tr.map((x) => U.tvSub(x, S.subDelay)), on: cur ? tr.indexOf(cur) : -1, stream: sid ? mpv?.tracks().find((x) => x.type === 'sub' && x.id === sid)?.ffIndex : undefined } : undefined };
      const at = location.hash; goingOn = true; handingOver = true; close(); quiet();
      document.querySelector('.toast.with-action:not(.undo-snack)')?.remove(); // (Its «Change» is this player's, gone now.)
      void import('../cast/run').then((R) => R.castTo(d, s)); void import('./returnTo').then((r) => r.playerClosed({ watched: s.watched, meta: m, at }));
    }));
  }
  /** Its row in the More menu, with the name of the television found (a quick look as the menu opens). */
  function castRow(card: MenuCard): void {
    const at = card.row('tv', t('tvcRow'), castTv, { value: ' ', dir: 'auto' }).querySelector('.menu-val')!; const say = (l: { name: string }[]) => { at.textContent = l.length === 1 ? l[0].name : l.length ? localDigits(l.length) : ''; };
    say(foundTvs()); void findTvs((l) => say(l), 2500);
  }
  /** Another app from here (external/run.ts): the player chooser always, from where it is now; this player closed so
   *  what the other app tells back is the one «watched»; «the in-app player» brings it back at the same place. */
  let handingOver = false;
  async function openWith() {
    video.pause(); const at = video.currentTime;
    const ext = await import('./external/run'); const { serviceOf } = await import('./external/logic');
    // (An online source's subtitles go along; a file's own and the ones beside it the other player finds itself.)
    const subsNow = src.subtitles ?? [];
    // (The torrent's stream stays: the other player reads it now, and external/run.ts lets it go when that is done.)
    goingOn = true; handingOver = true; close();
    await ext.playExternally({ src: ext.sourceFor({ url: src.url, name: src.name, localPath: src.localPath, headers: src.headers, subtitles: subsNow, startAt: at > 1 ? at : undefined, key }), service: serviceOf({ taskKind: src.task?.kind, localPath: src.localPath, headers: src.headers }), key, task: src.task, fileIndex: src.fileIndex, meta: src.task?.meta ?? src.meta, alreadyWatched: watchedSent, fromPlayer: true, fallback: () => openPlayer({ ...src, startAt: at }) }, true);
  }

  // ---- closing
  /** The player left by the reader (Back, Escape, the back button): asked first when «Ask before leaving» is on (leaveConfirm.ts). */
  /** Back while the player shows (C21, C26 — REX Player's): into the floating window, or on in the mini bar, as set; else closed. */
  function backPress() {
    const d = AP.backDoes(getPrefs(), { playing: !video.paused, canPip: nativePip(), phone: phoneUi() || canCorner() });
    if (d === 'pip') void pip(); else if (d === 'mini') void miniOn(); else leaveAsk();
  }
  /** A computer keeps the picture itself, small, in the window's corner: the page's own video, and mpv where its window
   *  can stand over the page (Windows). */
  function canCorner(): boolean { return pcUi && (mpv ? mpv.canCorner() : !nativePlatformIs('android')); }
  /** The player hidden, the video going on under the mini bar (miniBar.ts): its picture decoding off, the screen and the
   *  app's turn and bars given back while the app is browsed. */
  async function miniOn() {
    const corner = canCorner(); if (mini || playerGone || !(phoneUi() || corner)) return; mini = true; devBright?.away(true); closeSheets(); closePop(); hidePreview();
    if (isFull()) await exitFull().catch(() => undefined);
    // (mpv draws under a see-through page with the app hidden — anime.css html.kt-mpv-on —: the app shown again, opaque.)
    mpvUnder = document.documentElement.classList.contains('kt-mpv-on'); document.documentElement.classList.remove('kt-mpv-on');
    root.classList.add('kt-mini'); standing();
    if (corner) { root.classList.add('kt-corner', 'hide-ui'); document.documentElement.classList.add('kt-corner-on'); void mpv?.corner(true); root.addEventListener('click', cornerTap, true); for (const ev of CORNER_QUIET) root.addEventListener(ev, cornerQuiet, true); }
    else if (video.readyState >= 1) pictureAway(true); else video.addEventListener('playing', () => { if (mini) pictureAway(true); }, { once: true }); if (!corner) keepAwake(false); pipArm(false); playerKeys(false);
    void turnScreen('auto').catch(() => undefined); void barsPlug?.systemBars?.({ mode: 'show' }).catch(() => undefined);
    const M = await import('./miniBar'); if (!mini || playerGone) return;
    const meta = (await import('./mediaSession')).sessionMeta(src); const list = src.playlist ?? []; const at = list.findIndex((x) => x.url === src.url);
    const go = (d: number) => neighbour(d);
    miniUi = M.miniBar({ title: meta.title, sub: meta.album || meta.artist, art: meta.artwork[0]?.src ?? '', video, toggle, corner, open: () => miniOff(), close: () => close(), frame: () => frameArt(),
      prev: list.length > 1 && (at > 0 || repeat === 'all') ? () => go(-1) : undefined, next: list.length > 1 ? () => go(1) : undefined });
  }
  /** In the corner the picture is one button — back to the player —: none of the stage's own taps, drags or wheel. */
  const CORNER_QUIET = ['pointerdown', 'pointerup', 'pointermove', 'dblclick', 'contextmenu', 'wheel'] as const;
  const cornerQuiet = (e: Event) => { e.stopPropagation(); if (e.type === 'contextmenu') e.preventDefault(); };
  const cornerTap = (e: Event) => { e.stopPropagation(); e.preventDefault(); miniOff(); };
  function cornerOff(): void {
    if (!root.classList.contains('kt-corner')) return; root.classList.remove('kt-corner'); document.documentElement.classList.remove('kt-corner-on');
    root.removeEventListener('click', cornerTap, true); for (const ev of CORNER_QUIET) root.removeEventListener(ev, cornerQuiet, true); void mpv?.corner(false);
  }
  /** Back from the mini bar: the player as it was. */
  function miniOff() {
    if (!mini) return; mini = false; devBright?.away(false); miniUi?.remove(); miniUi = null; root.classList.remove('kt-mini'); standing(); pictureAway(false); cornerOff(); if (mpvUnder) document.documentElement.classList.add('kt-mpv-on');
    keepAwake(!video.paused); pipArm(!video.paused); playerKeys(true); void turnScreen(prefTurn()).catch(() => undefined);
    if (P.immersive !== 'none') void barsPlug?.systemBars?.({ mode: P.immersive === 'status' ? 'status' : 'both' }).catch(() => undefined);
    showControls();
  }
  function leaveAsk() {
    if (!getPrefs().confirmLeave || playerGone) { close(); return; }
    void import('./leaveConfirm').then((L) => { if (!playerGone) L.askLeave(root, () => close(), (on) => vis.hold('panel', on)); });
  }
  /** The frame where a series' episode is left, for its «Continue watching» card (library/cwFrames.ts). Not for a file
   *  of no series, nor once watched, nor near its end. It is also kept as it plays (4 s in, then at most every 5 min,
   *  and on a pause), because mpv may already be closing when it is asked at the close: then the last one kept stays. */
  const frameWanted = (): boolean => { const fm = src.task?.meta ?? src.meta; return !!(fm?.imdbId || fm?.anilistId) && !watchedSent && !replaced && video.currentTime > 5 && !(video.duration > 0 && video.currentTime >= video.duration * 0.92) && frameDays() > 0; };
  const grabFrame = (): Promise<string | null> => (mpv ? mpv.frame({ subs: false, format: 'jpg' }).then((u) => shrinkFrame(u)).catch(() => null) : Promise.resolve(grabVideo(video)));
  let lastFrameAt = 0; let frameBusy = false;
  // (The last lines and pictures of a series' episode, for coming back to it after weeks — recapHost.ts.)
  let recap: import('./recapHost').RecapHost | null = null;
  { const rm = src.task?.meta ?? src.meta; if (rm?.episode && !src.forCaller && (rm.anilistId || rm.imdbId)) void import('./recapHost').then((R) => { if (!playerGone) recap = R.recapHost({ video, meta: rm, path: src.localPath, cues: () => (S.current?.cues.length ? { list: S.current.cues, shift: S.subDelay } : null), said: () => mpv?.subText() ?? '', outro: () => skipH?.segments().find((x) => x.kind === 'outro' || x.of === 'outro')?.start }); }).catch(() => undefined); }
  const tickFrame = async (force: boolean) => {
    if (playerGone || frameBusy || !frameWanted() || (!force && lastFrameAt && Date.now() - lastFrameAt < 300e3)) return;
    frameBusy = true; const u = await grabFrame().finally(() => { frameBusy = false; });
    if (u && !playerGone) { lastFrameAt = Date.now(); recap?.frame(u); void keepCwFrame(key, u).catch(() => undefined); }
  };
  const frameTimer = window.setInterval(() => void tickFrame(false), 60e3);
  video.addEventListener('playing', () => { if (!lastFrameAt) window.setTimeout(() => void tickFrame(false), 4000); });
  video.addEventListener('pause', () => { if (!playerGone && mpv && !video.ended) void tickFrame(true); });
  function keepFrame() {
    window.clearInterval(frameTimer); if (!frameWanted()) return;
    // (mpv's answer waited for 0.7 s at most; none: the frame kept while it played stays.)
    const url = mpv ? Promise.race([grabFrame(), new Promise<null>((r) => window.setTimeout(() => r(null), 700))]) : Promise.resolve(grabVideo(video));
    void url.then((u) => (u ? keepCwFrame(key, u) : undefined)).catch(() => undefined);
  }
  function close() {
    markLeft();
    // (The computer's live sync card and style bar go with the player — their modules are loaded when either is open.)
    if (root.querySelector('.pcx-ls')) void import('./pc/liveSync').then((m) => m.closeLiveSync());
    if (root.querySelector('.pcx-sb-wrap')) void import('./pc/subStyleBar').then((m) => m.closeStyleBar());
    closeSheets(); closePop(); keepFrame(); recap?.keep(); miniUi?.remove(); miniUi = null; mini = false; document.documentElement.classList.remove('kt-corner-on'); playerKeys(false);
    if (goingOn) handedOverAt = Date.now();
    brightCarry = goingOn && devBright?.fixed != null ? { v: devBright.fixed, at: Date.now() } : null;
    if (goingOn && (sleepAt || sleepEnds)) sleepCarry = { at: sleepAt, mins: sleepMins, ends: sleepEnds, made: Date.now() };   // (UIHUNT2: the player's sheets go with it — none left standing over the page it goes back to)
    rec.stop(!goingOn);
    scr?.close(); scr = null; srvRep?.close(); srvRep = null;
    curf?.close(); curf = null;
    if (quiet) { quiet.stop(); if (quiet.saved() >= 1) remember(key, { quietSaved: Math.round(quiet.saved()) }); quiet = null; }
    skipH?.stop(); skipH = null; nextH?.stop(); nextH = null; pauseOv?.dispose(); pauseOv = null; root.querySelectorAll('.kt-next').forEach((x) => x.remove());
    barRo.disconnect(); stageRo.disconnect(); bottomRo?.disconnect(); topRo?.disconnect(); pipArm(false); window.removeEventListener('ktpip', onPipChange);
    saveNow(); playerGone = true; for (const off of offs.splice(0)) off(); if (qx) Q.setPlaying(null, history());
    vis.stop();
    for (const id of [levelTimer, hintTimer, bigTimer, tapWait, pressTimer, rampTimer, hold.timer, waitTimer, noticeTimer, firstFrameTimer, seekAcc.timer]) window.clearTimeout(id);
    window.clearTimeout(bigTimer); stopRepeat(); if (framePad) toggleFramePad(false);
    keepPlace(key, placeAt(video.currentTime, video.duration));
    // (Opened by another app: the position and the length handed back to it, and the app steps aside.)
    if (src.forCaller && !replaced) void import('../native').then(({ ktPlugin }) => (ktPlugin() as unknown as { playerDone?(o: { position: number; duration: number; endBy: string }): Promise<void> } | null)?.playerDone?.({ position: Math.round(video.currentTime * 1000), duration: Math.round((video.duration || 0) * 1000), endBy: video.ended ? 'playback_completion' : 'user' })).catch(() => undefined);
    // (A watched episode let go now, when that is the choice — once the player has let go of its file.)
    if (watchedSent && src.task) { const tk = src.task; setTimeout(() => void import('../downloads/episodeCache').then((c) => c.afterPlayback(tk)).then((gone) => { if (gone) toast(t('episodeDeletedWatched')); }), 800); }
    guard?.stop(); guard = null; watch?.stop(); watch = null; converted?.stop(); converted = null; let streamEnd: (() => void) | null = null; if (src.task?.kind === 'torrent' && !handingOver) { const d = window.kurokawaTools as unknown as { streamDone?(o: { id: string }): Promise<unknown> } | undefined; const id = src.task.id; streamEnd = () => void d?.streamDone?.({ id }).catch(() => undefined); } if (!mpv) streamEnd?.(); window.clearInterval(ambTimer); window.clearInterval(clockTimer); video.pause(); statsOff?.(); statsOff = null; beside?.stop(); sound?.close(); if (mpv) { void mpv.close().then(() => streamEnd?.()); mpvDone(); } preview?.dispose(); sheets?.stop(); pic.dispose(); video.removeAttribute('src'); video.load(); root.remove(); standing(); unBackPlayer(); unBackFull?.(); unBackFull = null; document.removeEventListener('fullscreenchange', onFullChange); landscape.removeEventListener('change', onTurn); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); document.removeEventListener('visibilitychange', onHidden); winActGone = true; winActOff?.(); winActOff = null; deskGone = true; deskOff?.(); deskOff = null; stageRo.disconnect(); healthOff?.(); healthOff = null; window.clearTimeout(noticeTimer); S.free(); window.clearTimeout(firstFrameTimer); document.removeEventListener('visibilitychange', gateTimers); { const at = location.hash; const tk = src.task; const after = src.after; const on = goingOn; const asked = () => import('./streamKeep').then((K) => K.left(tk, on)).catch(() => undefined);
      // (The page and its sheet are put back first; the question about the episode comes over them.)
      if (on) void asked(); else void import('./returnTo').then((r) => { r.playerClosed({ watched: watchedSent, meta: src.task?.meta ?? src.meta, at }); try { after?.(); } catch { /* none */ } }).then(asked); }
    sessionOff?.(); mediaSessionOff();
    void barsPlug?.systemBars?.({ mode: 'show' }).catch(() => undefined);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); void wake?.then((w) => w?.release()); keepAwake(false); void turnScreen('auto').catch(() => undefined);
  }
  root.addEventListener('kt-close', (e) => { if ((e as CustomEvent).detail === 'replaced') goingOn = replaced = true; close(); });
  (root as HTMLElement & { _kt?: unknown })._kt = { setVolume, applySound, get soundState() { return sound ? sound.state : graphFailed ? "failed" : null; }, get delayNow() { return delayNow; }, subLine: (d: number) => S.subLine(d), liveKey: (w: 'heard' | 'open') => S.liveKey(w), get subDelay() { return S.subDelay; }, get subScale() { return S.subScale; }, get boost() { return boost; }, get subText() { const c = S.current; return c ? c.ass ?? c.cues.map((x) => x.text).join('\n') : ''; }, addBookmark, cycleCrop,
    // (The phone remote — src/remote/host.ts — drives the player through these.)
    video, toggle, seekTo, setSpeed, close, runAct: (a: string) => { runKey(a, new KeyboardEvent('keydown')); }, get speed() { return speed; }, get volMax() { return volMax(); }, get subsOn() { return !!S.current; },
    // (The Jellyfin cast target — video/jellyfinRemote.ts —: an audio track by its place among the audio tracks, a subtitle like the one asked.)
    audioTo: (i: number) => { const a = audioTracks(); if (!a || i < 0 || i >= a.length) return false; pickTrack(i); return true; }, subTo: (w: { lang?: string; titles?: string[] } | null) => S.pickLike(w),
    get hasList() { return (src.playlist?.length ?? 0) > 1 || !!nextH?.canNext() || !!metaNow()?.episode; }, get title() { return src.name; }, get detail() { const m = metaNow(); return m?.title && m.title !== src.name ? m.title : ''; } };
}

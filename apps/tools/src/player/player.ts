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
//   sound delayed against the picture, the video's audio tracks where the browser lists them.
//   Subtitles — SRT/VTT/ASS (libass when bundled), size, colours, outline, background, italic, position, a second
//   track on top, delay, timing stretched, line by line seeking, another player's two-tap sync, files beside the video,
//   the Subtitles add-on's search, preferred languages.
//   And: openings/endings skipped (the skip-times service, chapters), the episode marked watched on AniList, the A/B range cut to
//   a file through ffmpeg, another player.
import { getSettings } from '../settings';
import { h, icon, iconButton, toast, openSheet, pickButton, onLongPress, closeSheets } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { offerUndo } from '../ui/undo';
import type { Task } from '../engine/types';
import { getPrefs, updatePrefs, isPhone, memoryOf, remember, DEFAULT_FILTERS, DEFAULT_PREFS, type PlayerPrefs, type Bookmark, type TapAction } from './prefs';
import { parseCues, cuesAt, sniffFormat, decodeSubtitle, createAssRenderer, langOfTrack, cuesToSrt, type Cue, type AssRenderer } from './subs';
import { request } from '../http';
import { ktPlugin } from '../native';
import { pushLayer } from '../ui/backstack';
import { siblingFiles, readLocal } from './files';
import { fileSegs, setFileSegs, onSegs, segKey, pressA, pressB, type AbState, type Segment } from '../capture/segments';
import { SoundGraph, EQ_FREQS, EQ_PRESETS, presetValues } from './audio';
import { Picture, FILTER_PRESETS, CROPS } from './vfx';
import { SeekPreview } from './thumbs';
import { Track } from '../ui/drag';
import { mpvVideo, mpvDone, type MpvControl } from './mpv';
/** Two-letter language codes and the three-letter ones files often carry (mpv matches either). */
const ISO3: Record<string, string> = { ar: 'ara', en: 'eng', ja: 'jpn', fr: 'fre,fra', de: 'ger,deu', es: 'spa', it: 'ita', pt: 'por', ru: 'rus', zh: 'chi,zho', ko: 'kor', tr: 'tur', fa: 'per,fas', ur: 'urd', hi: 'hin', id: 'ind', ms: 'may,msa', th: 'tha', vi: 'vie', nl: 'dut,nld', pl: 'pol', uk: 'ukr', sv: 'swe', he: 'heb' };
/** The decoder's choices as mpv's options. */
export const mpvExtra = (P: PlayerPrefs): Record<string, string> => {
  // (hw: MediaCodec through the GPU (copy) — the safe path; direct: MediaCodec straight to the surface with the «embed» vo (no subtitles drawn by mpv, the fastest on weak phones); sw: software.)
  const o: Record<string, string> = { hwdec: P.hwdec === 'sw' ? 'no' : P.hwdec === 'direct' ? 'mediacodec' : 'mediacodec-copy', deband: P.deband ? 'yes' : 'no', 'audio-channels': P.audioChannels === 'stereo' ? 'stereo' : 'auto-safe', vo: P.hwdec === 'direct' ? 'mediacodec_embed' : P.gpuNext ? 'gpu-next' : 'gpu' };
  // (The reader's own mpv.conf lines, «key=value», last — they win over the choices above; comments and blanks skipped.)
  for (const line of (P.mpvConf ?? '').split('\n')) { const l = line.trim(); if (!l || l.startsWith('#')) continue; const i = l.indexOf('='); if (i <= 0) { o[l] = 'yes'; continue; } o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  return o;
};
const nativePlatformIs = (p: string): boolean => { const c = (window as unknown as { Capacitor?: { getPlatform?(): string } }).Capacitor; const k = (window as unknown as { kurokawaTools?: unknown }).kurokawaTools; return p === 'desktop' ? !!k : p === 'web' ? !k && (!c || c.getPlatform?.() === 'web') : c?.getPlatform?.() === p; };
const VIDEO_EXT = /\.(mkv|mp4|m4v|webm|avi|mov|wmv|flv|ts|m2ts|mts|mpg|mpeg|ogv|3gp)$/i;

export interface PlayerSource { url: string; name: string; task?: Task; fileIndex?: number; localPath?: string; headers?: Record<string, string>; playlist?: PlayerSource[];
  /** Which engine plays it: mpv (the Player add-on's, on Android with its pack) or the web view's own. */
  engine?: 'mpv' | 'web';
  /** The show and episode when it is not a download's (an online source): for tracking, the skip-times service, subtitles. */
  meta?: Task['meta'];
  /** Subtitles that come with an online source. */
  subtitles?: { url: string; name: string; lang?: string; isDefault?: boolean }[];
  /** Opened by another app (Android's «Kurokawa Player»): where it asked to start, and whether it wants the position back when the player closes. */
  startAt?: number; forCaller?: boolean;
  /** A stream's fresh address when the one it has expired (an online episode's server asked again). A download's
   *  stream asks the engine again by itself. */
  renew?: () => Promise<string>;
  /** Called when the player is left for good (not for the next episode): the chooser the stream was picked in is put back. */
  after?: () => void;
  /** Another stream to choose when this one fails (the chooser again). */
  another?: () => void;
  /** A stream picked by itself (src/streams/autoplay.ts): told when it does not start — an error before its first data,
   *  or no first data within `ms` —; true when the next stream is taken (this player then closes quietly). */
  startup?: { ms: number; fail: (why: string) => boolean } }
interface SubTrack { id: string; name: string; lang?: string; cues: Cue[]; ass?: string; fmt: string }

const fmtTime = (s: number): string => { if (!isFinite(s)) return '–:––'; s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return localDigits((h ? `${h}:${String(m).padStart(2, '0')}:` : `${m}:`) + String(sec).padStart(2, '0')); };
/** «1:02:03», «62:03», «3723», «1h2m3s» → seconds. */
export function parseTime(s: string): number | null {
  const x = s.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))); if (!x) return null;
  const hms = /^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?$/i.exec(x); if (hms && (hms[1] || hms[2] || hms[3])) return Number(hms[1] ?? 0) * 3600 + Number(hms[2] ?? 0) * 60 + Number(hms[3] ?? 0);
  const parts = x.split(':').map(Number); if (parts.some((n) => !isFinite(n))) return null;
  return parts.reduce((a, n) => a * 60 + n, 0);
}

export function openPlayer(src: PlayerSource): void {
  const P = getPrefs(); const urlKey = src.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, 'stream:');
  // (A stream's place is kept by what it is, not by its address — the computer's stream server puts a new session in
  // the address each open, an online source's proxy address is signed with an expiry: a download watched while it
  // comes is «stream:/<task>/<file>» (the phone's address had that form already), an online episode its show and
  // episode; the address's memory still read when there is none under the new name.)
  const sm = src.task?.meta ?? src.meta;
  const key = src.localPath ?? (src.task ? `stream:/${src.task.id}/${src.fileIndex ?? 0}` : sm && (sm.anilistId || sm.imdbId) ? `online:${sm.anilistId ?? sm.imdbId}:${sm.season ?? ''}:${sm.episode ?? ''}` : urlKey);
  // (mpv when it is here — every codec, the file's own subtitles —, else the web view's <video>; the player is the same.)
  const slang = (getSettings().subLangs ?? []).flatMap((l) => [l, ISO3[l] ?? '']).filter(Boolean).join(',');
  const video = (src.engine === 'mpv' ? mpvVideo(src.localPath ?? src.url, { start: src.startAt ? src.startAt : memoryOf(key)?.pos && P.resume === 'always' ? memoryOf(key)!.pos : 0, slang, alang: P.audioLangs.flatMap((l) => [l, ISO3[l] ?? '']).filter(Boolean).join(','), speed: P.defaultSpeed, headers: src.headers, extra: mpvExtra(P) }) : h('video', { playsinline: true, preload: 'auto', class: 'kt-video', crossorigin: 'anonymous' })) as HTMLVideoElement;
  const mpv: MpvControl | null = (video as HTMLVideoElement & { _mpv?: MpvControl })._mpv ?? null;
  // (A picked stream that does not start gives way to the next one: an error before the first data — on mpv the
  // web view is tried first, as always —, or nothing within the start-up time while the app is in front.)
  if (src.startup) {
    const su = src.startup; let first = false; let suTimer = 0;
    const giveUp = (why: string): boolean => { if (first || playerGone) return false; window.clearTimeout(suTimer); first = true; if (!su.fail(why)) return false; goingOn = true; close(); return true; };
    const arm = () => { suTimer = window.setTimeout(() => { if (document.hidden) { arm(); return; } giveUp(t('streamNoStart')); }, su.ms); };
    video.addEventListener('loadeddata', () => { first = true; window.clearTimeout(suTimer); }, { once: true });
    video.addEventListener('error', (e) => { if (mpv || first) return; if (giveUp(video.error?.message || t('stateFailed'))) e.stopImmediatePropagation(); });
    arm();
  }
  const stage = h('div', { class: 'kt-stage' }, video, h('canvas', { class: 'kt-ass' }), h('div', { class: 'kt-subs' }), h('div', { class: 'kt-subs top' }));
  const assCanvas = stage.querySelector('.kt-ass') as HTMLCanvasElement; const subBox = stage.querySelector('.kt-subs:not(.top)') as HTMLElement; const subTop = stage.querySelector('.kt-subs.top') as HTMLElement;
  const mem = memoryOf(key) ?? (key !== urlKey ? memoryOf(urlKey) : undefined);
  // (The next episode's card — src/streams/nextUp.ts —: asked for once, near the end, when «Play the next one» is on.)
  let nextAsked = false; let nextAsking = false; let nextUp: { remove(): void; live(): boolean } | null = null;
  const offerNext = () => {
    if (nextAsked || playerGone) return; nextAsked = true;
    const m = src.task?.meta ?? src.meta; const list = src.playlist ?? [];
    if (!getPrefs().autoplayNext || !m?.episode || !(m.anilistId || m.imdbId) || list.length > 1) return;
    nextAsking = true;
    void import('../streams/nextUp').then(async (N) => {
      const n = await N.nextOf(m).catch(() => null); nextAsking = false; if (playerGone) return;
      if (n) nextUp = N.nextCard(root, n, { running: () => !video.paused || video.ended, leave: () => { goingOn = true; close(); } });
      else if (video.ended && getPrefs().closeAtEnd) close();
    }).catch(() => { nextAsking = false; });
  };
  let sourcesAsked = false; const preLead = Math.min(30_000, Math.max(10_000, (Number(getSettings().streamPick?.streamAutoPlayTimeoutSeconds ?? 3) || 0) * 1000)) / 1000;
  // (Everything the player hangs on the window or the document is taken off in one place when it closes.)
  const offs: (() => void)[] = []; const listen = <K extends string>(target: EventTarget, type: K, fn: (e: never) => void, opts?: AddEventListenerOptions) => { target.addEventListener(type, fn as EventListener, opts); offs.push(() => target.removeEventListener(type, fn as EventListener, opts)); };
  // ---- state
  let controlsOn = true; let hideTimer = 0; let locked = false; let speed = P.defaultSpeed; let zoom = 1; let panX = 0, panY = 0; let aspect = (P.rememberAspect !== false ? mem?.aspect : undefined) ?? P.aspect; let abA: number | null = null, abB: number | null = null;
  let repeat = P.repeat; let rotate = 0; let flipH = false, flipV = false; let crop = ''; let marks: Bookmark[] = mem?.marks ?? [];
  let tracks: SubTrack[] = []; let current: SubTrack | null = null; let secondary: SubTrack | null = null; let subDelay = P.subDelay; let ass: AssRenderer | null = null;
  let sound: SoundGraph | null = null; let preview: SeekPreview | null = null; let boost = 1; let brightness = P.rememberBrightness ? P.brightness : 1; let sleepAt = 0; let watchedSent = false; let fps = 0; let pictureOff = false;
  // ---- chrome
  const title = h('span', { class: 'kt-title grow', dir: 'auto' }, src.name);
  const clock = h('span', { class: 'kt-clock', hidden: !P.showClock });
  const topToolBox = h('span', { class: 'kt-tools kt-top-tools' });
  const top = h('div', { class: 'kt-top' }, iconButton('back', t('back'), () => close()), title, clock, topToolBox, iconButton('subtitles', t('navSubs'), () => subsSheet()), iconButton('music', t('audioSection'), () => audioSheet()), batchFiles().length > 1 ? iconButton('list', t('batchFiles'), () => batchSheet()) : null, iconButton('more', t('more'), () => moreSheet()));
  // ---- a download coming while it plays (a stream): one slim line under the title row — percent, speed, «n of m», the
  // peers when the engine knows them — shown with the controls (hidden with them, in the picture-in-picture too);
  // finished: «Downloaded» for a moment, then gone. Numbers are isolated so they read the same in right-to-left.
  const dlLine = h('div', { class: 'kt-dl', hidden: true, role: 'status', 'aria-live': 'off' }); top.append(dlLine);
  if (src.task && !src.localPath && src.task.state !== 'done') {
    let doneAt = 0; let doneTm = 0; const tid = src.task.id;
    const num = (txt: string) => h('bdi', { dir: 'ltr' }, txt);
    const paintDl = (x: Task | undefined) => {
      if (!x || playerGone || doneAt) return;
      const total = Number.isFinite(x.total) && x.total > 0 ? x.total : 0; const got = Number.isFinite(x.done) && x.done > 0 ? (total ? Math.min(x.done, total) : x.done) : 0;
      if (x.state === 'done' || x.state === 'seeding') { doneAt = Date.now(); dlLine.replaceChildren(h('span', null, t('downloaded'))); dlLine.hidden = false; doneTm = window.setTimeout(() => { dlLine.hidden = true; }, 2500); return; }
      const parts: (HTMLElement | string)[] = [];
      if (total) parts.push(num(`${localDigits(Math.max(0, Math.min(100, Math.floor((got / total) * 100))))}%`));
      if (Number.isFinite(x.downSpeed) && x.downSpeed > 0) parts.push(num(`${formatBytes(x.downSpeed)}/s`));
      if (total) parts.push(h('span', null, ...t('dlOfTotal', { a: '\u0001', b: '\u0002' }).split(/(\u0001|\u0002)/).map((seg) => (seg === '\u0001' ? num(formatBytes(got)) : seg === '\u0002' ? num(formatBytes(total)) : seg))));
      if (x.kind === 'torrent' && typeof x.peers === 'number' && Number.isFinite(x.peers)) parts.push(h('bdi', null, t('peersN', { n: localDigits(Math.max(0, x.peers)) })));
      dlLine.replaceChildren(...parts.flatMap((el, i) => (i ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), el] : [el]))); dlLine.hidden = !parts.length;
    };
    void import('../engine').then(({ getEngine }) => { if (playerGone) return; const eng = getEngine(); void eng.list().then((ts) => paintDl(ts.find((y) => y.id === tid))).catch(() => undefined); const un = eng.onChange((ts) => paintDl(ts.find((y) => y.id === tid))); offs.push(un, () => window.clearTimeout(doneTm)); });
  }
  const timeNow = h('span', { class: 'kt-time' }, '0:00'); const timeEnd = h('button', { type: 'button', class: 'kt-time end', title: t('showRemaining'), onclick: () => { const p = getPrefs(); if (p.showRemaining && !endsAt) { endsAt = true; } else { endsAt = false; updatePrefs({ showRemaining: !p.showRemaining }); } onTime(); } }, '–:––'); let endsAt = false;
  const bar = h('div', { class: 'kt-seek', role: 'slider', tabindex: '0', 'aria-label': t('seekBar') }, h('div', { class: 'kt-buf' }), h('div', { class: 'kt-played' }), h('div', { class: 'kt-knob' }), h('i', { class: 'kt-mark a', hidden: true }), h('i', { class: 'kt-mark b', hidden: true }));
  const playBtn = iconButton('play', t('play'), () => toggle()); playBtn.classList.add('kt-play');
  const speedBtn = h('button', { type: 'button', class: 'kt-chip', onclick: () => speedSheet() }, `${localDigits(speed)}×`);
  const abBtn = h('button', { type: 'button', class: 'kt-chip', onclick: () => abPress() }, 'A/B');
  const aspectBtn = h('button', { type: 'button', class: 'kt-chip', onclick: () => cycleAspect() }, t('aspectFit'));
  const skipBtn = h('button', { type: 'button', class: 'kt-chip', title: t('skipAhead'), onclick: () => seekBy(getPrefs().skipAmount) }, `+${localDigits(P.skipAmount)}`);
  // Your own buttons (another player's custom buttons), before the built-in ones.
  const customBox = h('span', { class: 'kt-custom' }); const toolBox = h('span', { class: 'kt-tools' });
  const customLabel = (b: PlayerPrefs['customButtons'][number]) => (b.act === 'seek' ? `${(b.v ?? 0) > 0 ? '+' : '−'}${localDigits(Math.abs(b.v ?? 0))}s` : b.act === 'speed' ? `${localDigits(b.v ?? 1)}×` : b.act === 'jump' ? `→${fmtTime(b.v ?? 0)}` : b.act === 'ab' ? 'A/B' : b.act === 'shot' ? '📷' : b.act === 'sub' ? 'CC' : b.act === 'audio' ? '♪' : '⇥CC');
  const runCustom = (b: PlayerPrefs['customButtons'][number]) => { if (b.act === 'seek') seekBy(b.v ?? 10); else if (b.act === 'speed') { setSpeed(speed === (b.v ?? 1) ? 1 : (b.v ?? 1)); flashText(`${localDigits(speed)}×`); } else if (b.act === 'jump') seekTo(b.v ?? 0); else if (b.act === 'ab') abPress(); else if (b.act === 'shot') screenshot(); else if (b.act === 'sub') cycleSub(); else if (b.act === 'audio') cycleAudio(); else subLine(1); };
  const drawCustom = () => customBox.replaceChildren(...getPrefs().customButtons.map((b) => h('button', { type: 'button', class: 'kt-chip', onclick: () => runCustom(b) }, customLabel(b))));
  // The floating «Skip opening» button, shown while an opening/ending/recap is on screen.
  const skipOp = h('button', { type: 'button', class: 'kt-skip-op', hidden: true }) as HTMLButtonElement;
  // (A computer's volume, as a player there has it: the speaker to mute, a slider beside it; the wheel and ↑ ↓ too.)
  const volIcon = iconButton('volume', t('scMute'), () => { video.muted = !video.muted; paintVol(); });
  const volSlider = h('input', { type: 'range', class: 'kt-vol-slider', min: '0', max: '100', step: '1', 'aria-label': t('scVolume'), oninput: () => { video.muted = false; setVolume(Number(volSlider.value) / 100); paintVol(); } }) as HTMLInputElement;
  const volBox = h('div', { class: 'kt-vol' }, volIcon, volSlider);
  const paintVol = () => { const v = video.muted ? 0 : Math.min(1, video.volume * boost); volSlider.value = String(Math.round(v * 100)); volSlider.style.setProperty('--v', `${Math.round(v * 100)}%`); volIcon.replaceChildren(icon(v === 0 ? 'volumeOff' : 'volume')); };
  video.addEventListener('volumechange', paintVol); queueMicrotask(paintVol);
  const lockBtn = iconButton('lock', t('lockScreen'), () => lock(true)); const gridBtn = iconButton('grid', t('playerTools'), () => toolsSheet());
  const fsBtn = iconButton('fullscreen', t('fullscreen'), () => void fullscreen());
  const bottom = h('div', { class: 'kt-bottom' },
    // (Playback runs left to right in every language, as on every player: elapsed at the left, the thumb moving right, rewind · play · forward in that order.)
    h('div', { class: 'kt-row', dir: 'ltr' }, timeNow, bar, timeEnd),
    h('div', { class: 'kt-row buttons' }, lockBtn, h('span', { class: 'kt-transport', dir: 'ltr' }, src.playlist?.length ? iconButton('chevronLeft', t('previous'), () => neighbour(-1)) : null, iconButton('rewind', t('frameBack'), () => frameStep(-1)), playBtn, iconButton('fastForward', t('frameForward'), () => frameStep(1)), src.playlist?.length ? iconButton('chevronRight', t('next'), () => neighbour(1)) : null), volBox,
      h('span', { class: 'grow' }), customBox, toolBox, gridBtn, fsBtn));
  // The big round play/pause in the middle (phone and computer): shown and hidden with the controls; only its own
  // disc takes a tap — the rest of the middle stays the stage's, for taps, double-taps and swipes.
  const bigPlay = h('button', { type: 'button', class: 'kt-bigplay', 'aria-label': t('play'), title: t('play'), onclick: (e: Event) => { e.stopPropagation(); toggle(); showControls(); } }, icon('play'));
  const centre = h('div', { class: 'kt-centre' }, h('div', { class: 'kt-flash' }), bigPlay); const flash = centre.firstChild as HTMLElement;
  const ripple = h('div', { class: 'kt-ripple', hidden: true });
  const unlockBtn = iconButton('lock', t('unlock'), () => lock(false)); unlockBtn.classList.add('kt-unlock'); unlockBtn.hidden = true;
  const root = h('div', { class: 'player-view kt-player', role: 'dialog', 'aria-label': src.name }, stage, centre, ripple, top, bottom, unlockBtn, skipOp);
  // (Improvements: the volume / brightness level at the side, the time bubble on the seek bar, and the one-time hint.)
  const levelFill = h('i', { class: 'kt-level-fill' }); const levelPct = h('b', null, ''); const levelIcon = h('span', { class: 'kt-level-icon' });
  const level = h('div', { class: 'kt-level', role: 'status', hidden: true }, levelIcon, h('span', { class: 'kt-level-track' }, levelFill), levelPct);
  const bubble = h('b', { class: 'kt-bubble', hidden: true }); const hint = h('div', { class: 'kt-hint', role: 'note', hidden: true });
  root.append(level, hint); document.body.append(root); let levelTimer = 0; let hintTimer = 0;
  // (On the back stack: Back with the screen locked only shows the unlock button; else the player closes. Its full
  // screen is a layer of its own above it — Back leaves the full screen first.)
  const unBackPlayer = pushLayer({ kind: 'player', name: 'player', on: () => root.isConnected, back: () => { if (locked) { unlockBtn.hidden = false; unlockBtn.classList.remove('faded'); return true; } close(); return true; } });
  let unBackFull: (() => void) | null = null;
  // (The full screen: on a phone the player's own — the system bars away —; on a computer the browser's, else the own —
  // one layer on the back stack either way.)
  let pseudoFull = false; let wasFull = false;
  const isFull = () => document.fullscreenElement === root || pseudoFull;
  const onFullChange = () => {
    const on = isFull(); root.classList.toggle('kt-full', on);
    // (The button draws what it will do: the corners out to enter, in to leave.)
    fsBtn.replaceChildren(icon(on ? 'fullscreenExit' : 'fullscreen')); fsBtn.title = t(on ? 'fullscreenExit' : 'fullscreen'); fsBtn.setAttribute('aria-label', fsBtn.title); fsBtn.setAttribute('aria-pressed', String(on));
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
    if (turnedByButton) { turnedByButton = false; void turnScreen(getPrefs().orientation !== 'auto' ? 'landscape' : 'auto').catch(() => undefined); }
  }
  const pic = new Picture(video, root);
  const wake = navigator.wakeLock && P.keepScreenOn ? navigator.wakeLock.request('screen').catch(() => null) : null;
  // (The system bars away while the player is up, as chosen; back when it closes.)
  const barsPlug = ktPlugin() as unknown as { systemBars?(o: { mode: 'both' | 'status' | 'show' }): Promise<void> } | null; if (P.immersive !== 'none') void barsPlug?.systemBars?.({ mode: P.immersive === 'status' ? 'status' : 'both' }).catch(() => undefined);
  // (The screen's turn: the phone's own when the app is on one — the web view's lock does not always let go —, else the
  // browser's; put back to what the phone does by itself when the player closes.)
  const turnScreen = async (to: 'landscape' | 'portrait' | 'auto'): Promise<void> => {
    const n = ktPlugin() as unknown as { orientation?(o: { to: string }): Promise<void> } | null;
    if (n?.orientation) { await n.orientation({ to }); return; }
    const o = screen.orientation as ScreenOrientation & { lock?(x: string): Promise<void>; unlock?(): void };
    if (to === 'auto') o.unlock?.(); else await o.lock!(to);
  };
  if (P.orientation !== 'auto') void turnScreen('landscape').catch(() => undefined);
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
  // (mpv that cannot start here — its libraries not loading on this phone, the file refused —: the browser's player
  // takes over at once, the same file at the same place.)
  if (mpv) { let started = false; video.addEventListener('loadedmetadata', () => { started = true; }, { once: true }); video.addEventListener('error', () => { if (started || playerGone) return; toast(t('mpvFailed'), 'error', 5000); const at = video.currentTime; goingOn = true; close(); openPlayer({ ...src, engine: 'web' }); void at; }, { once: true }); }
  if (!mpv) video.src = src.url; video.preservesPitch = P.pitchCorrection; video.playbackRate = speed;
  video.addEventListener('loadedmetadata', () => {
    timeEnd.textContent = fmtTime(video.duration); applyAspect(); applyTransform(); drawMarks();
    if (src.startAt && !mpv) video.currentTime = src.startAt;
    else if (mem && mem.pos > 5 && mem.pos < video.duration - 10) { if (P.resume === 'always' && !mpv) video.currentTime = mem.pos; else if (P.resume === 'ask') askResume(mem.pos); }
    if (mem?.speed) setSpeed(mem.speed); if (mem?.subDelay) subDelay = mem.subDelay;
    // (This video's picture as it was left: zoom, turn, mirror, crop.)
    if (mem && (mem.zoom || mem.rotate || mem.flipH || mem.flipV || mem.crop)) { zoom = mem.zoom ?? 1; rotate = (mem.rotate ?? 0) as typeof rotate; flipH = !!mem.flipH; flipV = !!mem.flipV; crop = mem.crop ?? ''; applyTransform(); }
    void video.play().catch(() => undefined);
    // (A torrent watched while it comes, on a phone: its length told, so the download keeps ~30 s of it ahead.)
    if (src.task?.kind === 'torrent' && Number.isFinite(video.duration) && video.duration > 0) { const f = src.task.files.find((g) => g.index === (src.fileIndex ?? 0)); void import('../native').then(({ ktPlugin }) => (ktPlugin() as unknown as { streamHint?(o: { id: string; fileIndex: number; duration: number; size: number }): Promise<void> } | null)?.streamHint?.({ id: src.task!.id, fileIndex: src.fileIndex ?? 0, duration: video.duration, size: f?.size ?? 0 }).catch(() => undefined)); }
    measureFps(); void checkSound(); window.setTimeout(() => void autoSubs(), 4000);
  }, { once: true });
  video.addEventListener('timeupdate', onTime); video.addEventListener('progress', drawBuffer);
  // (Said once, the first time a video plays: what the picture answers to — the touches on a phone, the keys on a computer.)
  const hintSeen = () => { try { return localStorage.getItem('kt.player.hint') === '1'; } catch { return true; } };
  const dismissHint = () => { window.clearTimeout(hintTimer); if (!hint.hidden) hint.hidden = true; };
  if (!hintSeen()) video.addEventListener('playing', () => { if (playerGone || hintSeen() || locked) return; try { localStorage.setItem('kt.player.hint', '1'); } catch { /* none */ } hint.textContent = t(phoneUi() ? 'playerHintTouch' : 'playerHintKeys'); hint.hidden = false; hintTimer = window.setTimeout(dismissHint, 7000); }, { once: true });

  const paintBig = () => { const on = !video.paused; bigPlay.replaceChildren(icon(on ? 'pause' : 'play')); bigPlay.setAttribute('aria-label', on ? t('pause') : t('play')); bigPlay.title = on ? t('pause') : t('play'); bigPlay.classList.toggle('playing', on); };
  video.addEventListener('play', paintBig); video.addEventListener('pause', paintBig);
  video.addEventListener('play', () => { playBtn.replaceChildren(icon('pause')); playBtn.setAttribute('aria-label', t('pause')); scheduleHide(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'; });
  video.addEventListener('pause', () => { playBtn.replaceChildren(icon('play')); playBtn.setAttribute('aria-label', t('play')); showControls(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'; });
  video.addEventListener('ended', () => {
    // (A stream that stopped short — the time jumped to the end with no seek — is not the end: streamGuard.ts.)
    if (guard?.earlyEnd()) return;
    if (sleepAtEnd) { sleepAtEnd = false; toast(t('sleepTimerDone')); close(); return; }
    if (repeat === 'one') { video.currentTime = 0; void video.play(); return; }
    markWatched(true);
    const list = src.playlist ?? []; const i = list.findIndex((x) => x.url === src.url);
    if (list.length && (getPrefs().autoplayNext || repeat === 'all') && (i + 1 < list.length || repeat === 'all' || getPrefs().shuffle)) { neighbour(1, true); return; }
    // (The next episode's card counts down over the last picture, or offers the list: the end is its.)
    offerNext(); if (nextAsking || nextUp?.live()) { showControls(); return; }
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
    const { confirmSheet } = await import('../ui/undo'); if (!(await confirmSheet(t('redownload'), [t('confirmRedownload', { name })], t('redownload'), false))) return;
    try { const eng = E.getEngine(); goingOn = true; close(); await eng.remove(tk.id, true); await eng.add({ source: tk.source, dir: tk.dir, name: tk.kind === 'http' ? name : undefined, meta: tk.meta }); toast(t('taskAdded', { name })); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  }
  // Waiting (torrentplayer's honest status): after a moment, why — what the swarm gives now, from how many peers.
  const waitLine = h('div', { class: 'kt-wait', hidden: true }); centre.append(waitLine); let waitTimer = 0;
  const waitTick = async () => {
    if (!centre.classList.contains('busy') || playerGone) { waitLine.hidden = true; return; }
    const tk = src.task; let down = 0, peers: number | undefined;
    if (tk?.kind === 'torrent') {
      const d = window.kurokawaTools as unknown as { streamStats?(o: { id: string }): Promise<{ down: number; peers: number } | null> } | undefined;
      const st = await d?.streamStats?.({ id: tk.id }).catch(() => null);
      if (st) { down = st.down; peers = st.peers; } else { const { getEngine } = await import('../engine'); const x = (await getEngine().list().catch(() => [] as Task[])).find((y) => y.id === tk.id); if (x) { down = x.downSpeed; peers = x.peers; } }
      waitLine.textContent = guard?.line() ?? (peers === 0 ? t('waitNoPeers') : t('waitSwarm', { speed: `${formatBytes(down)}/s`, n: localDigits(peers ?? 0) }));
    } else waitLine.textContent = guard?.line() ?? t('waitBuffering');
    waitLine.hidden = false; waitTimer = window.setTimeout(() => void waitTick(), 1000);
  };
  const setBusy = () => { if (centre.classList.contains('busy')) return; centre.classList.add('busy'); clearTimeout(waitTimer); waitTimer = window.setTimeout(() => void waitTick(), 1500); };
  video.addEventListener('waiting', setBusy);
  const unbusy = () => { centre.classList.remove('busy'); clearTimeout(waitTimer); waitLine.hidden = true; };
  video.addEventListener('playing', unbusy); video.addEventListener('canplay', unbusy);
  // (A stream — not a file on this device, not mpv's —: the spinner from the first moment, its trouble watched.)
  let guard: import('./streamGuard').Guard | null = null;
  if (!mpv && !src.localPath && /^https?:/i.test(src.url)) {
    setBusy();
    void import('./streamGuard').then((G) => {
      if (playerGone) return;
      const tk = src.task;
      const renew = src.renew ?? (tk ? async () => { const { getEngine } = await import('../engine'); const e = getEngine(); if (!e.streamUrl) throw new Error('no stream'); return e.streamUrl(tk.id, src.fileIndex ?? 0); } : undefined);
      guard = G.guardStream({ video, busy: () => centre.classList.contains('busy'), setBusy: (on) => { if (on) setBusy(); else unbusy(); }, notice, url: () => src.url, setUrl: (u) => { src.url = u; }, renew, torrent: tk?.kind === 'torrent', back: () => close(), another: src.another || src.after ? () => { const go = src.another; const hadAfter = !!src.after; close(); if (go && !hadAfter) go(); } : undefined, fileError, fmt: fmtTime });
    });
  }
  let lastPosState = 0; let lastSavedAt = -99;
  function onTime() {
    // (Nothing read while there is no video — the close's or a stream's new request emptied it: its 0 is not a place.)
    if (playerGone || video.readyState < 1) return;
    const d = video.duration || 0, c = video.currentTime;
    if (abA !== null && abB !== null && c >= abB) video.currentTime = abA;
    timeNow.textContent = fmtTime(c); if (d) timeEnd.textContent = endsAt ? t('endsAt', { t: new Date(Date.now() + ((d - c) / (video.playbackRate || 1)) * 1000).toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' }) }) : getPrefs().showRemaining ? `−${fmtTime((d - c) / (video.playbackRate || 1))}` : fmtTime(d); skipCheck(c); if (d) (bar.querySelector('.kt-played') as HTMLElement).style.width = `${(c / d) * 100}%`; (bar.querySelector('.kt-knob') as HTMLElement).style.insetInlineStart = d ? `${(c / d) * 100}%` : '0';
    drawSubs(c); if (d) { bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', String(Math.round(d))); bar.setAttribute('aria-valuenow', String(Math.round(c))); bar.setAttribute('aria-valuetext', fmtTime(c)); }
    if (Math.abs(c - lastSavedAt) >= 5 || c < lastSavedAt) { lastSavedAt = c; void import('./returnTo').then((r) => r.touchPlayerOpen()); const m = src.task?.meta ?? src.meta; remember(key, { pos: c, duration: d, speed, sub: current?.id, subDelay, ...(m?.anilistId || m?.imdbId ? { anilistId: m.anilistId, imdbId: m.imdbId, season: m.season, episode: m.episode, show: m.title, cover: m.cover } : {}) }); }
    // (A stream's place as played — not a jump to the end where its data stopped short.)
    if (d && P.markWatched && !watchedSent && (guard ? guard.played() : c) / d * 100 >= P.watchedAt) markWatched(false);
    // (Halfway through an episode: the next one's best release starts coming — other apps' preload.)
    // (The next episode's streams asked for shortly before the end, when that is set — src/streams/preload.ts.)
    if (d > 60 && !nextAsked && d - c <= 20) offerNext();
    if (d && !sourcesAsked && d - c <= preLead) { sourcesAsked = true; const m = src.task?.meta ?? src.meta; if (m?.episode && getSettings().streamPick?.preloadNextEpisodeSources === true) void import('../streams/preload').then((x) => x.preloadNextSources(m)).catch(() => undefined); }
    if (d && !preloadSent && c / d >= 0.5) { preloadSent = true; const m = src.task?.meta ?? src.meta; if (m?.anilistId && m.episode && getSettings().animePreloadNext !== false) void import('../anime/watch').then((w) => w.preloadNext(m.anilistId!, m.episode!)).catch(() => undefined); }
    if (sleepAt && Date.now() >= sleepAt) { video.pause(); sleepAt = 0; toast(t('sleepTimerDone')); }
    if ('mediaSession' in navigator && d && Date.now() - lastPosState > 4000) { lastPosState = Date.now(); try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: video.playbackRate || 1 }); } catch { /* not supported */ } }
  }
  function drawBuffer() { const d = video.duration; if (!d) return; let end = 0; for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 0.1 && video.buffered.end(i) > end) end = video.buffered.end(i); (bar.querySelector('.kt-buf') as HTMLElement).style.width = `${(end / d) * 100}%`; }
  const toggle = () => { if (video.paused) void video.play(); else video.pause(); };
  const setSpeed = (v: number) => { speed = Math.max(0.1, Math.min(8, Math.round(v * 100) / 100)); video.playbackRate = speed; speedBtn.textContent = `${localDigits(speed)}×`; };
  const seekTo = (s: number) => { video.currentTime = Math.max(0, Math.min(video.duration || Infinity, s)); };
  const seekBy = (dt: number, quiet = false) => { seekTo(video.currentTime + dt); if (!quiet) flashText(`${dt > 0 ? '+' : '−'}${localDigits(Math.abs(Math.round(dt)))}s`); };
  /** One frame on or back, at the video's own rate (measured as it plays; 30 until known). */
  const frameStep = (n: number) => { video.pause(); if (mpv) { mpv.command(n > 0 ? 'frame-step' : 'frame-back-step'); flashText(`${n > 0 ? '+' : '−'}1 ${t('frameShort')}`); return; } seekTo(video.currentTime + n / (fps || 30)); flashText(`${n > 0 ? '+' : '−'}1 ${t('frameShort')}`); };
  function measureFps() {
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?(cb: (now: number, m: { mediaTime: number; presentedFrames: number }) => void): number };
    if (!v.requestVideoFrameCallback) return; let last: { t: number; f: number } | null = null; const rates: number[] = [];
    const cb = (_n: number, m: { mediaTime: number; presentedFrames: number }) => { if (last && m.presentedFrames > last.f && m.mediaTime > last.t) { const r = (m.presentedFrames - last.f) / (m.mediaTime - last.t); if (r > 5 && r < 145) rates.push(r); } last = { t: m.mediaTime, f: m.presentedFrames }; if (rates.length < 40 && root.isConnected) v.requestVideoFrameCallback!(cb); else if (rates.length) { rates.sort((a, b) => a - b); fps = Math.round(rates[rates.length >> 1] * 1000) / 1000; } };
    v.requestVideoFrameCallback(cb);
  }
  function flashText(s: string, long = false) { flash.textContent = s; flash.classList.add('on'); window.clearTimeout((flash as HTMLElement & { _t?: number })._t); (flash as HTMLElement & { _t?: number })._t = window.setTimeout(() => flash.classList.remove('on'), long ? 1400 : 700); }
  let preloadSent = false;
  function markWatched(end: boolean) { if (watchedSent) return; watchedSent = true; remember(key, { watched: true }); void import('../downloads/episodeCache').then((c) => c.noteWatched(src.task)); const m = src.task?.meta ?? src.meta; if (m?.anilistId && m.episode) void import('../anime/progress').then((p) => p.markWatched(m.anilistId!, m.episode!, m.title)); if (m?.imdbId) void import('../tv/library').then((l) => l.markWatched(m.imdbId!, m.season, m.episode)); void end; }
  function askResume(pos: number) { const sh = openSheet(t('resumeTitle'), t('close')); sh.body.append(h('p', null, t('resumeBody', { t: fmtTime(pos) }))); sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); } }, t('resumeFromStart')), h('button', { type: 'button', class: 'btn primary', onclick: () => { video.currentTime = pos; sh.close(); } }, t('resumeContinue'))); }
  function neighbour(dir: number, auto = false) {
    const list = src.playlist ?? []; const i = list.findIndex((x) => x.url === src.url);
    let nx = getPrefs().shuffle && dir > 0 && list.length > 1 ? list.filter((x) => x.url !== src.url)[Math.floor(Math.random() * (list.length - 1))] : list[i + dir];
    if (!nx && repeat === 'all' && list.length) nx = dir > 0 ? list[0] : list[list.length - 1];
    if (!nx) { if (!auto) toast(t(dir > 0 ? 'noNextFile' : 'noPreviousFile')); else showControls(); return; }
    goingOn = true; close(); openPlayer({ ...nx, playlist: list, after: src.after, another: src.another });
  }
  const playAt = (item: PlayerSource) => { goingOn = true; close(); openPlayer({ ...item, playlist: src.playlist, after: src.after, another: src.another }); };

  // ---- the system's media controls (desktop keys, a notification where the browser shows one)
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession; const m = src.task?.meta ?? src.meta;
    try { ms.metadata = new MediaMetadata({ title: src.name, artist: m?.title ?? '', album: m?.episode ? t('episodeN', { n: m.episode }) : '' }); } catch { /* old */ }
    const on = (a: MediaSessionAction, fn: MediaSessionActionHandler) => { try { ms.setActionHandler(a, fn); } catch { /* not supported */ } };
    on('play', () => void video.play()); on('pause', () => video.pause()); on('seekbackward', (d) => seekBy(-(d.seekOffset ?? P.doubleTapSeek))); on('seekforward', (d) => seekBy(d.seekOffset ?? P.doubleTapSeek)); on('seekto', (d) => { if (d.seekTime !== undefined) seekTo(d.seekTime); });
    if (src.playlist?.length) { on('previoustrack', () => neighbour(-1)); on('nexttrack', () => neighbour(1)); }
  }
  // (Away from the app: paused, unless playing on in the background was chosen or the picture floats.)
  const onHidden = () => { if (document.visibilityState === 'hidden') saveNow(); if (document.visibilityState === 'hidden' && !getPrefs().backgroundPlay && !document.pictureInPictureElement && !video.paused) video.pause(); };
  listen(document, 'visibilitychange', onHidden);

  // (The place kept the moment the page is hidden or going away — the app killed, the tab shut — not only every few seconds.)
  function saveNow() { if (!playerGone && video.currentTime > 0) remember(key, { pos: video.currentTime, duration: video.duration, speed, sub: current?.id, subDelay }); }
  listen(window, 'pagehide', saveNow);
  // ---- controls visibility
  let scrubbing = false; let handlesHeld = 0; let scrubFrom = 0;
  function showControls() { controlsOn = true; root.classList.remove('hide-ui'); scheduleHide(); }
  // (The timer never hides them while paused; a tap does — `byTap`.)
  function hideControls(byTap = false) { if ((video.paused && byTap !== true) || locked || scrubbing || handlesHeld) { if (scrubbing || handlesHeld) scheduleHide(); return; } controlsOn = false; root.classList.add('hide-ui'); hidePreview(); }
  function scheduleHide() { window.clearTimeout(hideTimer); hideTimer = window.setTimeout(hideControls, Math.max(1, getPrefs().controlsTimeout) * 1000); }
  function lock(on: boolean) { locked = on; root.classList.toggle('locked', on); unlockBtn.hidden = !on; if (on) { root.classList.add('hide-ui'); setTimeout(() => { unlockBtn.classList.add('faded'); }, 2500); } else { unlockBtn.classList.remove('faded'); showControls(); } }
  scheduleHide();

  // ---- seek bar (with previews of the time under the finger)
  // (Not for a torrent still coming: each preview would fetch pieces far from where it plays.)
  const canPreview = () => !converted && getPrefs().seekPreview && !(src.task?.kind === 'torrent' && src.task.state !== 'done') && !(src.headers && Object.keys(src.headers).length) && (!!src.localPath || /^(http:\/\/127\.0\.0\.1|blob:|file:|https?:\/\/localhost)/.test(src.url));
  // (No picture to show — a stream coming, one that needs headers, the setting off —: the time alone, in a bubble over the bar.)
  function hidePreview() { preview?.hide(); bubble.hidden = true; }
  function bubbleAt(clientX: number, t: number) { if (!video.duration) return; if (!bubble.isConnected) bar.append(bubble); const r = bar.getBoundingClientRect(); bubble.hidden = false; bubble.textContent = fmtTime(t); const w = bubble.offsetWidth || 56; bubble.style.left = `${Math.max(0, Math.min(r.width - w, clientX - r.left - w / 2))}px`; }
  const previewAt = (clientX: number) => { if (!video.duration) return; if (!canPreview()) { bubbleAt(clientX, fracAt(clientX) * video.duration); return; } if (!preview) { preview = new SeekPreview(video.currentSrc || src.url, fmtTime); bar.parentElement!.append(preview.el); } const rr = bar.parentElement!.getBoundingClientRect(); const f = fracAt(clientX); preview.show(f * video.duration, clientX - rr.left, rr.width); };
  const fracAt = (clientX: number) => { const r = bar.getBoundingClientRect(); const rtl = getComputedStyle(bar).direction === 'rtl'; let f = (clientX - r.left) / r.width; if (rtl) f = 1 - f; return Math.max(0, Math.min(1, f)); };
  const seekToX = (clientX: number) => { if (video.duration) seekTo(fracAt(clientX) * video.duration); };
  bar.addEventListener('pointerdown', (e) => { if (locked || scrubbing) return; scrubbing = true; scrubFrom = video.currentTime; bar.setPointerCapture(e.pointerId); seekToX(e.clientX); previewAt(e.clientX); e.stopPropagation(); showControls(); });
  bar.addEventListener('pointermove', (e) => { if (scrubbing) { seekToX(e.clientX); flashText(fmtTime(video.currentTime)); previewAt(e.clientX); scheduleHide(); } else if (e.pointerType === 'mouse') previewAt(e.clientX); });
  // (A cancel — the browser took the finger — puts the video back where it was; a release leaves it where the finger was.)
  const endScrub = (e: Event) => { if (!scrubbing) return; scrubbing = false; hidePreview(); if (e.type === 'pointercancel') seekTo(scrubFrom); scheduleHide(); };
  bar.addEventListener('pointerup', endScrub); bar.addEventListener('pointercancel', endScrub); bar.addEventListener('pointerleave', () => { if (!scrubbing) hidePreview(); });
  // (Arrow keys on the focused bar are the window's own — one step size everywhere, not a second seek on top of it.)
  // A and B dragged along the bar (the frame shown as they move); a long press on «A/B» opens the clip sheet.
  for (const which of ['a', 'b'] as const) {
    const mk = bar.querySelector(`.kt-mark.${which}`) as HTMLElement;
    mk.addEventListener('pointerdown', (e) => { if (locked) return; e.stopPropagation(); e.preventDefault(); mk.setPointerCapture(e.pointerId); video.pause(); handlesHeld++; const was = [abA, abB];
      const mv = (ev: PointerEvent) => { if (!video.duration) return; const v = fracAt(ev.clientX) * video.duration; if (which === 'a' && abB !== null) abA = Math.min(v, abB - 0.2); else if (which === 'a') abA = v; else if (abA !== null) abB = Math.max(v, abA + 0.2); seekTo(which === 'a' ? abA! : abB!); flashText(`${which.toUpperCase()} ${fmtTime(which === 'a' ? abA! : abB!)}`); drawMarks(); };
      const up = (ev: Event) => { mk.removeEventListener('pointermove', mv); mk.removeEventListener('pointerup', up); mk.removeEventListener('pointercancel', up); handlesHeld = Math.max(0, handlesHeld - 1); if (ev.type === 'pointercancel') { [abA, abB] = was; drawMarks(); } scheduleHide(); };
      mk.addEventListener('pointermove', mv); mk.addEventListener('pointerup', up); mk.addEventListener('pointercancel', up); });
  }
  onLongPress(abBtn, () => void cutSheet());

  // ---- gestures on the stage
  const EDGE = 28; const phoneUi = (): boolean => !document.documentElement.classList.contains('pc');
  let tapTimer = 0; let lastTap = 0; let lastTapZone = -1; let pressTimer = 0; let pressing = false; let heldSpeed = 0; let gesture: 'none' | 'seek' | 'volume' | 'bright' | 'pinch' = 'none'; let start = { x: 0, y: 0, t: 0, vol: 1, br: 1 }; const pts = new Map<number, { x: number; y: number }>(); let pinchStart = 0; let zoomStart = 1; let moved = false; let edgeStart = false; let track = new Track(0, 0);
  let seekAcc = { side: 0, total: 0, timer: 0 };
  stage.addEventListener('pointerdown', (e) => {
    dismissHint();
    if (locked) { unlockBtn.classList.remove('faded'); setTimeout(() => unlockBtn.classList.add('faded'), 2500); return; }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); stage.setPointerCapture(e.pointerId); moved = false;
    // (The screen's own edges belong to the system's Back gesture: a drag that starts there seeks nothing, changes no volume.)
    edgeStart = pts.size === 1 && (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE);
    if (pts.size === 2 && P.pinchZoom) { const [a, b] = [...pts.values()]; pinchStart = Math.hypot(a.x - b.x, a.y - b.y); zoomStart = zoom; gesture = 'pinch'; window.clearTimeout(pressTimer); return; }
    start = { x: e.clientX, y: e.clientY, t: video.currentTime, vol: video.volume * boost, br: brightness }; gesture = 'none'; track = new Track(e.clientX, e.clientY);
    pressTimer = window.setTimeout(() => { if (moved || pts.size !== 1) return; pressing = true; heldSpeed = speed * getPrefs().longPressSpeed; video.playbackRate = heldSpeed; flashText(`${localDigits(heldSpeed)}× ${getPrefs().holdSwipeSpeed ? '⇆' : ''}`, true); root.classList.add('holding'); if (navigator.vibrate) navigator.vibrate(10); }, 450);
  });
  stage.addEventListener('pointermove', (e) => {
    if (locked) return; const p = pts.get(e.pointerId); if (!p) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture === 'pinch' && pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); zoom = Math.max(1, Math.min(6, zoomStart * (d / pinchStart))); applyTransform(); flashText(`${localDigits(Math.round(zoom * 100))}%`); return; }
    const dx = e.clientX - start.x, dy = e.clientY - start.y; track.add(e.clientX, e.clientY);
    // Held for speed: a swipe sideways changes it (a quarter for each 40 px), another player's way.
    if (pressing) { if (getPrefs().holdSwipeSpeed && Math.abs(dx) > 20) { const v = Math.max(0.25, Math.min(8, Math.round((speed * getPrefs().longPressSpeed + Math.trunc(dx / 40) * 0.25) * 100) / 100)); if (v !== heldSpeed) { heldSpeed = v; video.playbackRate = v; flashText(`${localDigits(v)}×`, true); } } return; }
    if (!moved && Math.hypot(dx, dy) > 18) { moved = true; window.clearTimeout(pressTimer); }
    if (!moved) return;
    if (edgeStart && gesture === 'none') return;
    const r = stage.getBoundingClientRect(); const left = start.x < r.left + r.width / 2; const volSide = getPrefs().swapSides ? left : !left;
    if (gesture === 'none') { const axis = track.read(18, 1.2); if (zoom > 1 && e.pointerType === 'touch') gesture = 'pinch'; else if (axis === 'x') gesture = P.swipeSeek ? 'seek' : 'none'; else if (axis === 'y') gesture = !phoneUi() ? 'none' : volSide ? (P.swipeVolume ? 'volume' : 'none') : (P.swipeBrightness ? 'bright' : 'none'); else return; }
    if (gesture === 'pinch' && getPrefs().panZoomed !== false) { panX += e.movementX; panY += e.movementY; applyTransform(); }
    else if (gesture === 'seek') { const dt = (dx / r.width) * Math.min(video.duration || 600, 600) * (getPrefs().swipeSensitivity / 100); const to = Math.max(0, Math.min(video.duration || 0, start.t + dt)); flashText(`${fmtTime(to)}  (${dt >= 0 ? '+' : '−'}${fmtTime(Math.abs(dt))})`, true); (stage as HTMLElement & { _seekTo?: number })._seekTo = to; if (!canPreview() && video.duration) { showControls(); const br0 = bar.getBoundingClientRect(); const f0 = to / video.duration; bubbleAt(br0.left + (getComputedStyle(bar).direction === 'rtl' ? 1 - f0 : f0) * br0.width, to); } if (canPreview()) { if (!preview) { preview = new SeekPreview(video.currentSrc || src.url, fmtTime); bar.parentElement!.append(preview.el); } showControls(); const rr = bar.parentElement!.getBoundingClientRect(); const br = bar.getBoundingClientRect(); const f = video.duration ? to / video.duration : 0; const rtl = getComputedStyle(bar).direction === 'rtl'; preview.show(to, (br.left - rr.left) + (rtl ? 1 - f : f) * br.width, rr.width); } }
    else if (gesture === 'volume') { const v = Math.max(0, Math.min(1 + P.volumeBoost / 100, start.vol - dy / (r.height * 0.6) * 1.5)); setVolume(v); showLevel('vol', v, start.x >= r.left + r.width / 2); }
    else if (gesture === 'bright') { brightness = Math.max(0.2, Math.min(1.6, start.br - dy / (r.height * 0.6) * 1.2)); applyFilters(); showLevel('bright', brightness, start.x >= r.left + r.width / 2); if (getPrefs().rememberBrightness) updatePrefs({ brightness }); }
  });
  let bigTimer = 0;
  /** The level drawn at the side of the picture while it changes (volume past the full mark and brightness too), for a moment. */
  function showLevel(kind: 'vol' | 'bright', v: number, right = true) {
    const max = kind === 'vol' ? 1 + P.volumeBoost / 100 : 1.6; const shown = video.muted && kind === 'vol' ? 0 : v;
    levelFill.style.height = `${Math.max(0, Math.min(100, (shown / max) * 100))}%`; levelPct.textContent = `${localDigits(Math.round(shown * 100))}%`;
    levelIcon.replaceChildren(icon(kind === 'bright' ? 'brightness' : shown === 0 ? 'volumeOff' : 'volume')); level.classList.toggle('left', !right); level.classList.toggle('over', kind === 'vol' && shown > 1);
    level.hidden = false; window.clearTimeout(levelTimer); levelTimer = window.setTimeout(() => { level.hidden = true; }, 900);
  }
  /** The big button shown for a moment over hidden controls (a tap that played or paused). */
  const flashBig = () => { root.classList.add('big-flash'); window.clearTimeout(bigTimer); bigTimer = window.setTimeout(() => root.classList.remove('big-flash'), 700); };
  const runTap = (a: TapAction, side: number) => {
    if (a === 'playpause') { toggle(); flashBig(); return; }
    if (a === 'chapter') { chapterStep(side < 0 ? -1 : 1); return; }
    if (a !== 'seek') return;
    // Seeks add up while the same side is tapped again (+10, +20, +30…), shown in a ripple on that side.
    const step = (getPrefs().doubleTapSeek) * (side < 0 ? -1 : 1);
    if (seekAcc.side !== side) seekAcc = { side, total: 0, timer: 0 };
    seekAcc.total += step; seekBy(step, true);
    ripple.hidden = false; ripple.className = `kt-ripple ${side < 0 ? 'left' : 'right'}`; ripple.textContent = `${seekAcc.total > 0 ? '+' : '−'}${localDigits(Math.abs(seekAcc.total))}s`;
    window.clearTimeout(seekAcc.timer); seekAcc.timer = window.setTimeout(() => { ripple.hidden = true; seekAcc = { side: 0, total: 0, timer: 0 }; }, 800);
  };
  const endPointer = (e: PointerEvent) => {
    // (A cancel — the browser took the finger, the system's Back gesture began — is not a release: no seek is made, no tap counted; a held speed goes back.)
    const cancelled = e.type === 'pointercancel'; pts.delete(e.pointerId); window.clearTimeout(pressTimer);
    if (pressing) { pressing = false; root.classList.remove('holding'); if (getPrefs().rememberHoldSpeed && heldSpeed && speed) updatePrefs({ longPressSpeed: Math.round((heldSpeed / speed) * 100) / 100 }); video.playbackRate = speed; flashText(`${localDigits(speed)}×`); return; }
    if (cancelled) { if (gesture === 'seek') { hidePreview(); (stage as HTMLElement & { _seekTo?: number })._seekTo = undefined; } if (gesture !== 'pinch' || pts.size === 0) gesture = 'none'; moved = false; edgeStart = false; return; }
    if (gesture === 'seek') { const to = (stage as HTMLElement & { _seekTo?: number })._seekTo; if (to !== undefined) seekTo(to); gesture = 'none'; hidePreview(); return; }
    if (gesture === 'pinch') { if (pts.size === 0) gesture = 'none'; return; }
    if (gesture !== 'none') { gesture = 'none'; return; }
    if (moved || locked) return;
    // Taps: one toggles the controls; two do what each zone was given (a third, fourth… keep seeking).
    const now = Date.now(); const r = stage.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; const w = getPrefs().doubleTapArea / 100;
    // (Sides as seen: the left one goes back, the right one on — in Arabic too, as players do.)
    const zone = x < w ? -1 : x > 1 - w ? 1 : 0; const side = zone;
    const action = (z: number): TapAction => (z < 0 ? getPrefs().tapLeft : z > 0 ? getPrefs().tapRight : getPrefs().tapCentre);
    if (seekAcc.total && zone === seekAcc.side && action(zone) === 'seek') { window.clearTimeout(tapTimer); lastTap = now; runTap('seek', side); return; }
    if (now - lastTap < 300 && zone === lastTapZone) { window.clearTimeout(tapTimer); lastTap = now; runTap(action(zone), zone === 0 ? 0 : side); return; }
    lastTap = now; lastTapZone = zone; tapTimer = window.setTimeout(() => {
      // («Tap plays/pauses»: a tap in the middle plays or pauses — the big button flashes there —; a tap on either side
      // still shows or hides the controls, paused or not. Otherwise any tap shows them, or hides them, paused too.)
      if (getPrefs().singleTap === 'playpause' && zone === 0) { toggle(); flashBig(); return; }
      if (controlsOn) hideControls(true); else showControls(); }, 280);
  };
  stage.addEventListener('pointerup', endPointer); stage.addEventListener('pointercancel', endPointer);
  stage.addEventListener('wheel', (e) => { if (locked) return; e.preventDefault(); if (e.ctrlKey) { zoom = Math.max(1, Math.min(6, zoom - e.deltaY / 500)); applyTransform(); } else { setVolume(Math.max(0, Math.min(1 + P.volumeBoost / 100, (video.volume * boost) - e.deltaY / 1000))); showLevel('vol', video.volume * boost); } showControls(); }, { passive: false });

  // ---- picture: aspect, crop, rotation, mirroring, zoom, filters
  function applyTransform() { if (zoom <= 1.001) { zoom = 1; panX = 0; panY = 0; } assCanvas.style.transform = pic.transform({ rotate, flipH, flipV, zoom, panX, panY, crop }); remember(key, { zoom, rotate, flipH, flipV, crop }); }
  function applyFilters() { pic.apply(getPrefs().filters, brightness, getPrefs().filterPreset); }
  applyFilters();
  // ---- sound: volume past 100%, the equaliser and the rest (the audio graph made when first needed)
  const soundNeeded = () => { const p = getPrefs(); return boost > 1 || p.eqOn || p.normalize || p.mono || p.balance !== 0 || p.audioDelay > 0; };
  function applySound() { if (!sound && !soundNeeded()) return; try { sound ??= new SoundGraph(video); const p = getPrefs(); sound.apply({ eqOn: p.eqOn, eq: p.eq, eqPreamp: p.eqPreamp, normalize: p.normalize, mono: p.mono, balance: p.balance, audioDelay: p.audioDelay, gain: boost }); } catch { sound = null; } }
  function setVolume(v: number) { if (v > 1) { video.volume = 1; boost = v; } else { video.volume = v; boost = 1; } applySound(); }
  applySound();

  // ---- keyboard (desktop): a video site's and another player's keys
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected) return; if ((e.target as HTMLElement).closest('.sheet, input, textarea')) return;
    const k = e.key;
    // (Locked: no key does anything, as no touch does; Escape only shows the unlock button, like Back.)
    if (locked) { if (k === 'Escape') { e.preventDefault(); unlockBtn.hidden = false; unlockBtn.classList.remove('faded'); } return; }
    if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(k)) return;   // (undo-redo) Ctrl+Z / Ctrl+Y: Undo and Redo (ui/undo.ts); z alone stays the subtitle delay
    if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
    else if (e.ctrlKey && (k === 'ArrowRight' || k === 'ArrowLeft')) subLine(k === 'ArrowRight' ? 1 : -1);
    else if (k === 'ArrowRight' || k === 'l') seekBy(e.shiftKey ? 60 : P.doubleTapSeek); else if (k === 'ArrowLeft' || k === 'j') seekBy(e.shiftKey ? -60 : -P.doubleTapSeek);
    else if (k === 'ArrowUp') { setVolume(Math.min(1 + P.volumeBoost / 100, video.volume * boost + 0.05)); showLevel('vol', video.volume * boost); } else if (k === 'ArrowDown') { setVolume(Math.max(0, video.volume * boost - 0.05)); showLevel('vol', video.volume * boost); }
    else if (k === 'f') void fullscreen(); else if (k === 'm') { video.muted = !video.muted; showLevel('vol', video.volume * boost); } else if (k === '.' || k === 'e') frameStep(1); else if (k === ',') frameStep(-1);
    else if (k === '>' || k === ']' || k === '+') setSpeed(speed + (k === '+' ? 0.05 : 0.1)); else if (k === '<' || k === '[' || k === '-') setSpeed(speed - (k === '-' ? 0.05 : 0.1)); else if (k === '=') setSpeed(1);
    else if (k === 'Escape') { e.preventDefault(); if (isFull()) void exitFull(); else close(); }
    else if (k === 'a') abPress(); else if (k === 's' || k === 'S') void saveFrame(); else if (k === 'v') cycleSub(); else if (k === 'b') cycleAudio(); else if (k === 'c') cycleCrop(); else if (k === 'r') { rotate = ((rotate + 90) % 360) as 0; applyTransform(); flashText(`${localDigits(rotate)}°`); }
    else if (k === 'z' || k === 'g') nudgeSub(-0.1); else if (k === 'x' || k === 'h') nudgeSub(0.1); else if (k === 'H') syncMark('heard'); else if (k === 'J') syncMark('seen');
    else if (k === 'n') neighbour(1); else if (k === 'p') neighbour(-1); else if (k === 't') flashText(`${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`, true); else if (k === 'i' && markerOn()) markA(); else if (k === 'o' && markerOn()) markB(); else if (k === 'i' || k === 'I') infoSheet(); else if (k === 'B') addBookmark();
    else if (k === '?') shortcutsSheet(); else if (k === 'Home') seekTo(0); else if (k === 'End') seekTo((video.duration || 1) - 1); else if (/^[0-9]$/.test(k) && video.duration) seekTo(video.duration * Number(k) / 10);
    else return;
    showControls();
  };
  listen(window, 'keydown', onKey);

  // ---- A/B, aspect, screenshot, pip, fullscreen
  function abPress() { if (abA === null) { abA = video.currentTime; flashText(`A ${fmtTime(abA)}`); } else if (abB === null) { abB = Math.max(abA + 0.5, video.currentTime); flashText(`B ${fmtTime(abB)}`); abBtn.classList.add('on'); } else { abA = abB = null; abBtn.classList.remove('on'); flashText(t('abOff')); } drawMarks(); }
  function drawMarks() {
    const d = video.duration || 1; const a = bar.querySelector('.kt-mark.a') as HTMLElement, b = bar.querySelector('.kt-mark.b') as HTMLElement; a.hidden = abA === null; b.hidden = abB === null; if (abA !== null) a.style.insetInlineStart = `${(abA / d) * 100}%`; if (abB !== null) b.style.insetInlineStart = `${(abB / d) * 100}%`;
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
  const abGrip = h('span', { class: 'kt-abgrip', 'aria-hidden': 'true' });
  const abA0 = h('button', { type: 'button', class: 'kt-ab-a', 'aria-label': t('abMarkA'), title: `${t('abMarkA')} (I)`, onclick: (e: Event) => { e.stopPropagation(); markA(); } }, 'A');
  const abB0 = h('button', { type: 'button', class: 'kt-ab-b', 'aria-label': t('abMarkB'), title: `${t('abMarkB')} (O)`, onclick: (e: Event) => { e.stopPropagation(); markB(); } }, 'B');
  const abPill = h('div', { class: 'kt-abpill', role: 'group', 'aria-label': t('abMarker'), dir: 'ltr', hidden: !markerOn() }, abGrip, abA0, abB0);
  const ABPOS = 'kt.player.abpos';
  const placePill = () => { let pos: { x: number; y: number } | null = null; try { pos = JSON.parse(localStorage.getItem(ABPOS) || 'null'); } catch { /* none */ } if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) { abPill.style.left = `${Math.max(0, Math.min(0.95, pos.x)) * 100}%`; abPill.style.top = `${Math.max(0.05, Math.min(0.9, pos.y)) * 100}%`; abPill.style.insetInlineEnd = 'auto'; } };
  placePill();
  abPill.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) { e.stopPropagation(); return; }
    e.preventDefault(); e.stopPropagation(); try { abPill.setPointerCapture(e.pointerId); } catch { /* gone */ } const r0 = root.getBoundingClientRect(); const p0 = abPill.getBoundingClientRect(); const dx = e.clientX - p0.left, dy = e.clientY - p0.top;
    const mv = (m: PointerEvent) => { const x = Math.max(0, Math.min(r0.width - p0.width, m.clientX - r0.left - dx)), y = Math.max(0, Math.min(r0.height - p0.height, m.clientY - r0.top - dy)); abPill.style.left = `${(x / r0.width) * 100}%`; abPill.style.top = `${(y / r0.height) * 100}%`; abPill.style.insetInlineEnd = 'auto'; };
    const up = () => { abPill.removeEventListener('pointermove', mv); abPill.removeEventListener('pointerup', up); abPill.removeEventListener('pointercancel', up); const r = root.getBoundingClientRect(), p1 = abPill.getBoundingClientRect(); try { localStorage.setItem(ABPOS, JSON.stringify({ x: (p1.left - r.left) / r.width, y: (p1.top - r.top) / r.height })); } catch { /* private */ } };
    abPill.addEventListener('pointermove', mv); abPill.addEventListener('pointerup', up); abPill.addEventListener('pointercancel', up);
  });
  function drawSegBar() {
    bar.querySelectorAll('.kt-segr, .kt-segp').forEach((x) => x.remove()); const d = video.duration; if (!d || !isFinite(d)) return;
    segList.forEach((s, i) => bar.append(h('i', { class: 'kt-segr', 'data-n': String(i + 1), title: `${t('abSegN', { n: localDigits(i + 1) })} ${fmtTime(s.a)}–${fmtTime(s.b)}`, style: { insetInlineStart: `${(s.a / d) * 100}%`, width: `${((s.b - s.a) / d) * 100}%` } })));
    if (abState.pending !== null) bar.append(h('i', { class: 'kt-segp', style: { insetInlineStart: `${(abState.pending / d) * 100}%` } }));
  }
  function markA() { abState = pressA(abState, video.currentTime); abPill.classList.add('pending'); abA0.setAttribute('aria-pressed', 'true'); flashText(`A ${fmtTime(abState.pending ?? 0)}`); drawSegBar(); }
  function markB() {
    if (abState.pending === null) { flashText(t('abNeedA')); return; }
    const r = pressB(abState, video.currentTime, segList, video.duration || 0); if (!r.added) { flashText(t('abBAfterA')); return; }
    abState = r.state; segList = r.segs; abPill.classList.remove('pending'); abA0.removeAttribute('aria-pressed'); setFileSegs(segSrc, segList); drawSegBar();
    flashText(`B ${fmtTime(r.added.b)}`); segDone(r.added);
  }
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
  root.append(abPill);
  listen(window, 'kt-abmarker', () => { abPill.hidden = !markerOn(); });

  const ASPECTS: PlayerPrefs['aspect'][] = ['fit', 'fill', 'stretch', '16:9', '4:3', '21:9'];
  function cycleAspect() { aspect = ASPECTS[(ASPECTS.indexOf(aspect) + 1) % ASPECTS.length]; applyAspect(); flashText(aspectName(aspect)); remember(key, { aspect }); }
  const aspectName = (a: PlayerPrefs['aspect']) => (a === 'fit' ? t('aspectFit') : a === 'fill' ? t('aspectFill') : a === 'stretch' ? t('aspectStretch') : localDigits(a));
  function applyAspectMpv(): boolean { if (!mpv) return false; mpv.set('keepaspect', aspect !== 'stretch'); mpv.set('panscan', aspect === 'fill' ? 1 : 0); mpv.set('video-aspect-override', /^\d/.test(aspect) ? aspect : 'no'); return true; }
  // Where the picture is on the screen (its bars left out): the subtitles are placed and sized in it.
  function layoutPicture() {
    const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return;
    const vw = video.videoWidth || 0, vh = video.videoHeight || 0; let w = r.width, hh = r.height;
    if (vw && vh && aspect !== 'fill' && aspect !== 'stretch') { const k = /^(\d+):(\d+)$/.exec(aspect); const ar = k ? Number(k[1]) / Number(k[2]) : vw / vh; if (r.width / r.height > ar) w = r.height * ar; else hh = r.width / ar; }
    const l = (r.width - w) / 2, tp = (r.height - hh) / 2; const st = root.style;
    st.setProperty('--vr-l', `${l}px`); st.setProperty('--vr-t', `${tp}px`); st.setProperty('--vr-w', `${w}px`); st.setProperty('--vr-h', `${hh}px`); st.setProperty('--vr-b', `${r.height - tp - hh}px`);
  }
  const stageRo = new ResizeObserver(() => layoutPicture()); stageRo.observe(stage); video.addEventListener('resize', () => layoutPicture()); video.addEventListener('loadedmetadata', () => layoutPicture());
  function applyAspect() { layoutPicture(); if (applyAspectMpv()) return; video.style.objectFit = aspect === 'fill' ? 'cover' : aspect === 'stretch' ? 'fill' : 'contain'; video.style.aspectRatio = ''; video.style.width = video.style.height = ''; if (/^\d/.test(aspect)) { const [w, hh] = aspect.split(':').map(Number); const r = stage.getBoundingClientRect(); const stageR = r.width / r.height, want = w / hh; if (want > stageR) { video.style.width = '100%'; video.style.height = `${(stageR / want) * 100}%`; } else { video.style.height = '100%'; video.style.width = `${(want / stageR) * 100}%`; } video.style.objectFit = 'fill'; } aspectBtn.textContent = aspectName(aspect); }
  function cycleCrop() { crop = CROPS[(CROPS.indexOf(crop) + 1) % CROPS.length]; applyTransform(); flashText(crop ? `${t('cropTo')} ${localDigits(crop)}` : t('cropOff')); }
  // ---- saved frames: the camera opens the «Save frame» pad; S and a long press on the camera save at once, with the
  // choices remembered there (subtitles drawn on or not, PNG or JPG). Said «saved» only once it really is, with its name.
  const shotExt = (): 'png' | 'jpg' => (getPrefs().frameFormat === 'jpg' ? 'jpg' : 'png');
  const shotName = (ext: string) => { const s0 = video.currentTime; const hh = Math.floor(s0 / 3600), m = Math.floor((s0 % 3600) / 60), sec = Math.floor(s0 % 60), ms = Math.floor((s0 % 1) * 1000); return `${src.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'frame'} ${hh ? `${hh}.` : ''}${String(m).padStart(2, '0')}.${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}.${ext}`; };
  const shotFail = (e: unknown) => toast(t('frameSaveFailed', { why: String((e as Error)?.message ?? e).slice(0, 200) || '?' }), 'error', 8000);
  let shotBusy = false;
  async function saveFrame(): Promise<void> {
    if (shotBusy) return; const subs = getPrefs().frameSubs === true; const ext = shotExt(); const name = shotName(ext);
    if (mpv) {
      shotBusy = true;
      try {
        const r = await mpv.screenshot({ subs, name });
        const pl = ktPlugin() as unknown as { openWith?(o: { path?: string; url?: string; mime: string; title: string }): Promise<void> } | null;
        const where = r.path ? { path: r.path } : r.uri ? { url: r.uri } : null;
        toast(t('frameSavedName', { name: r.name }), 'info', 7000, pl?.openWith && where ? { label: t('open'), run: () => void pl.openWith!({ ...where, mime: r.mime ?? 'image/*', title: r.name }).catch(shotFail) } : undefined);
      } catch (e) { shotFail(e); } finally { shotBusy = false; }
      return;
    }
    try {
      const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; if (!c.width || !c.height) throw new Error(t('screenshotFailed'));
      const g = c.getContext('2d')!; g.filter = video.style.filter.replace(/url\([^)]*\)/g, '') || 'none'; g.drawImage(video, 0, 0);
      // (The subtitles only when asked: an ASS track as libass drew it, in its own fonts; an SRT in the player's look.)
      if (subs) { if (ass) g.drawImage(assCanvas, 0, 0, c.width, c.height); else drawCuesOn(g, c.width, c.height); }
      if (ext === 'jpg') { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); }
      c.toBlob((b) => { if (!b) { shotFail(t('screenshotFailed')); return; } const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast(t('frameSavedName', { name })); }, ext === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
    } catch { toast(t('screenshotFailed'), 'error'); }
  }
  /** The camera: the «Save frame» pad on the video. */
  function screenshot() { toggleFramePad(true, 'shot'); }
  /** The lines on screen now (an SRT/VTT the page draws) painted onto a saved frame in the player's style. */
  function drawCuesOn(g: CanvasRenderingContext2D, w: number, hh: number): void {
    if (!current || current.ass) return; const now = cuesAt(current.cues, (video.currentTime - subDelay) * getPrefs().subSpeed); if (!now.length) return;
    const P = getPrefs(); const size = Math.round((hh / 18) * (P.subSize / 100)); g.save();
    g.font = `${P.subItalic ? 'italic ' : ''}${P.subBold ? '700' : '500'} ${size}px ${P.subFont ? `"${P.subFont}", ` : ''}sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom';
    const lines = now.filter((c) => !c.top).flatMap((c) => plain(c.text).split('\n')); const topLines = now.filter((c) => c.top).flatMap((c) => plain(c.text).split('\n'));
    const paint = (ls: string[], y0: number, up: boolean) => { let y = y0; for (const ln of up ? [...ls].reverse() : ls) { if (P.subBackground === 'box') { const m = g.measureText(ln); g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(w / 2 - m.width / 2 - size * 0.3, y - size * 1.1, m.width + size * 0.6, size * 1.25); } g.lineWidth = Math.max(1, P.subOutlineWidth * (hh / 720) * 2); g.strokeStyle = P.subOutline; g.lineJoin = 'round'; if (P.subBackground !== 'none') g.strokeText(ln, w / 2, y); g.fillStyle = P.subColor; g.fillText(ln, w / 2, y); y += up ? -size * 1.25 : size * 1.25; } };
    paint(lines, hh - hh * 0.04 - (hh * 0.9 * (100 - P.subPos)) / 100, true); paint(topLines, size * 1.3 + hh * 0.03, false);
    g.restore();
  }
  // (The floating window: on a phone the whole app shrinks around the player — the web view has none of its own —;
  // elsewhere the browser's own. Left playing, the app goes into it by itself when the setting says.)
  type PipPlug = { pip?(o: { w: number; h: number }): Promise<{ ok: boolean }>; pipAuto?(o: { on: boolean; w: number; h: number }): Promise<void> };
  const pipPlug = (): PipPlug | null => (ktPlugin() as unknown as PipPlug | null);
  const nativePip = (): boolean => !!pipPlug()?.pip;
  const dims = () => ({ w: video.videoWidth || 16, h: video.videoHeight || 9 });
  async function pip() {
    if (nativePip()) { try { const r = await pipPlug()!.pip!(dims()); if (!r?.ok) toast(t('pipFailed'), 'error'); } catch { toast(t('pipFailed'), 'error'); } return; }
    try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.requestPictureInPicture(); } catch { toast(t('pipFailed'), 'error'); }
  }
  const pipArm = (on: boolean) => { if (nativePip()) void pipPlug()!.pipAuto?.({ on: on && getPrefs().pipOnLeave !== false, ...dims() }).catch(() => undefined); };
  const onPipChange = (e: Event) => { const on = !!(e as CustomEvent<boolean>).detail; root.classList.toggle('kt-pip', on); if (on) { controlsOn = false; root.classList.add('hide-ui'); hidePreview(); closeSheets(); } else showControls(); };
  window.addEventListener('ktpip', onPipChange);
  video.addEventListener('play', () => pipArm(true)); video.addEventListener('pause', () => pipArm(false));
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

  // ---- subtitles
  const subTime = (c: number) => (c - subDelay) / (getPrefs().subSpeed || 1);
  function drawSubs(c: number) {
    const tm = subTime(c);
    const render = (box: HTMLElement, tr: SubTrack | null, topOnly: boolean | null) => { if (!tr || (tr.ass && ass && tr === current)) { box.replaceChildren(); delete box.dataset.last; return; } const cs = cuesAt(tr.cues, tm).filter((x) => topOnly === null || !!x.top === topOnly); const html = cs.map((x) => x.text).join('\n'); if (box.dataset.last === html) return; box.dataset.last = html; box.replaceChildren(...cs.map((x) => h('span', { class: 'kt-cue', dir: getPrefs().subForceLtr ? 'ltr' : 'auto' }, ...x.text.split('\n').flatMap((l, i) => (i ? [h('br'), l] : [l]))))); };
    render(subBox, current, secondary ? null : false); if (secondary) render(subTop, secondary, null); else render(subTop, current, true);
    root.classList.toggle('has-sub2', !!secondary);
  }
  function applySubStyle() {
    const p = getPrefs(); const st = root.style;
    st.setProperty('--sub-size', String(p.subSize)); st.setProperty('--sub-color', p.subColor); st.setProperty('--sub-lift', String(Math.max(0, 100 - p.subPos) / 100)); st.setProperty('--sub-font', p.subFont ? `"${p.subFont}", ` : ''); if (p.subFont) void import('./subFont').then((m) => m.ensureFace(p.subFont));
    st.setProperty('--sub-outline', p.subOutline); st.setProperty('--sub-outline-w', `${p.subOutlineWidth}px`); st.setProperty('--sub-bg-a', String(p.subBgOpacity / 100)); st.setProperty('--sub2-lift', String(Math.max(0, p.sub2Pos - 10) / 100)); st.setProperty('--sub2-size', String(p.sub2Size));
    root.classList.toggle('sub-bold', p.subBold); root.classList.toggle('sub-italic', p.subItalic); root.dataset.subBg = p.subBackground;
    // (Appearance: the accent, the seek bar, the shade, the title, the marks, the size — another player's page.)
    if (p.accent) st.setProperty('--kt-accent', p.accent); else st.removeProperty('--kt-accent');
    st.setProperty('--kt-dim', String(p.controlsDim / 100)); root.dataset.seek = p.seekStyle; root.dataset.size = p.controlSize;
    title.hidden = !p.showTitle; root.classList.toggle('no-chapter-marks', !p.chapterMarks);
  }
  applySubStyle(); drawCustom();
  const nudgeSub = (d: number) => { subDelay = Math.round((subDelay + d) * 100) / 100; ass?.setOffset(-subDelay); remember(key, { subDelay }); flashText(t('subDelayNow', { s: subDelay.toFixed(1) })); };
  /** The line before or after the one on screen (another player's subtitle seek; mpv's Ctrl+arrows). */
  function subLine(dir: number) {
    const tr = current ?? secondary; if (!tr?.cues.length) { toast(t('subsNone')); return; }
    const tm = subTime(video.currentTime); const sp = getPrefs().subSpeed || 1;
    const c = dir > 0 ? tr.cues.find((x) => x.start > tm + 0.05) : [...tr.cues].reverse().find((x) => x.start < tm - 0.6);
    if (!c) return; seekTo(c.start * sp + subDelay); flashText(c.text.split('\n')[0].slice(0, 60), true);
  }
  /* ---------- subtitles translated (Google, DeepL or an AI model: the translator of Translate on screen) ---------- */
  let playerGone = false; let goingOn = false; // (goingOn: closed only to open the next file or another engine — no return to the page.)
  let translating: string | null = null; let sleepAtEnd = false;
  const plain = (s: string) => s.replace(/<\/?(b|i|u)>/gi, '');
  /** The track translated into `target` as a new track, shown at once — the lines from here on first, then the rest
   *  — with the original kept above it when asked. */
  async function translateTrack(src: SubTrack, target: string, keepOriginal: boolean, status: HTMLElement): Promise<void> {
    const { loadScreen, SCREEN_LANGS, engineReady } = await import('../screen/config'); const { translateTexts } = await import('../screen/translate');
    const cfg = loadScreen(); cfg.target = target; if (!engineReady(cfg)) cfg.engine = 'google';
    const id = `${src.id}→${target}`; if (translating === id) return; translating = id;
    const label = SCREEN_LANGS.find(([c]) => c === target)?.[1] ?? target;
    let tr = tracks.find((x) => x.id === id);
    if (!tr) { tr = { id, name: `${src.name} → ${label}`, lang: target, cues: src.cues.map((c) => ({ ...c, text: '' })), fmt: 'srt' }; tracks = [...tracks, tr]; }
    // (What was translated before — of this very subtitle — is kept on the device and taken up where it stopped.)
    const { loadSaved, saveTranslation } = await import('./subtr'); const saved = await loadSaved(src, target); if (saved) saved.forEach((tx, i) => { if (tx && tr!.cues[i] && !tr!.cues[i].text) tr!.cues[i].text = tx; });
    secondary = keepOriginal ? src : null; await useTrack(tr);
    const now = video.currentTime; const order = src.cues.map((_, i) => i).filter((i) => !tr!.cues[i].text).sort((a, b) => { const fa = src.cues[a].end >= now, fb = src.cues[b].end >= now; return fa === fb ? src.cues[a].start - src.cues[b].start : fa ? -1 : 1; });
    let done = src.cues.length - order.length;
    try {
      for (let k = 0; k < order.length && !playerGone && translating === id; k += 30) {
        const part = order.slice(k, k + 30); const out = await translateTexts(part.map((i) => plain(src.cues[i].text)), cfg);
        part.forEach((i, j) => { tr!.cues[i].text = out[j] ?? ''; }); done += part.length; void saveTranslation(src, target, tr!.cues.map((c) => c.text));
        status.textContent = t('subTrProgress', { n: localDigits(done), total: localDigits(src.cues.length) }); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime);
      }
      if (!playerGone) { status.textContent = t('subTrDone', { lang: label }); flashText(t('subTrDone', { lang: label })); void saveTranslation(src, target, tr.cues.map((c) => c.text)); }
    } catch (e) { status.textContent = /deeplKey/.test(String((e as Error).message)) ? t('scrNeedEngine') : String((e as Error).message ?? e); }
    finally { if (translating === id) translating = null; }
  }
  // another player's sync: press when a line is heard, then when its subtitle shows — the delay is the difference.
  let heardAt: number | null = null;
  function syncMark(which: 'heard' | 'seen') {
    if (which === 'heard') { heardAt = video.currentTime; flashText(t('subSyncHeard')); return; }
    if (heardAt === null) { flashText(t('subSyncFirst')); return; }
    const was = subDelay; subDelay = Math.round((subDelay + heardAt - video.currentTime) * 100) / 100; heardAt = null; ass?.setOffset(-subDelay); remember(key, { subDelay }); flashText(t('subDelayNow', { s: subDelay.toFixed(2) }), true);
    const now = subDelay; offerUndo(t('subDelayNow', { s: now.toFixed(2) }), () => setSubDelay(was), () => setSubDelay(now), { scope: 'player' });   // (undo-redo)
  }
  /** (undo-redo) The subtitle delay set outright (an Undo, the «0»), the sheet's box told when it is open. */
  function setSubDelay(v: number) { subDelay = v; ass?.setOffset(-subDelay); remember(key, { subDelay }); const box = document.querySelector<HTMLInputElement>('.kt-delay-box'); if (box) box.value = subDelay.toFixed(2); flashText(t('subDelayNow', { s: subDelay.toFixed(2) })); }
  /** The fonts the release itself brings for its styled subtitles: the video's attachments (a Matroska's), and font
   *  files in its torrent (a «Fonts» folder) once they are on the disk. */
  async function fileFonts(): Promise<string[]> {
    const out: string[] = [];
    try { const E = await import('./embedded'); if (E.canReadEmbedded() && (src.localPath || /^https?:\/\/(127\.0\.0\.1|localhost)/.test(src.url))) out.push(...await E.attachedFonts(src.localPath ?? src.url)); } catch { /* none */ }
    out.push(...packFonts);
    const tk = src.task; if (tk) { const { localPathOf } = await import('../engine/localPath'); for (const f of tk.files.filter((g) => /\.(ttf|otf|ttc|woff2?)$/i.test(g.path) && g.size > 0 && g.done >= g.size).slice(0, 80)) { const lp = localPathOf(tk, f.index); const b = lp ? await readLocal(lp).catch(() => null) : null; if (b) out.push(URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>]))); } }
    return out;
  }
  async function useTrack(tr: SubTrack | null) {
    current = tr; ass?.free(); ass = null; dropFontUrls(); subBox.replaceChildren(); subTop.replaceChildren(); delete subBox.dataset.last; delete subTop.dataset.last;
    const SF = await import('./subFont'); const styled = tr?.ass ? SF.styledText(tr.ass) : '';
    if (mpv) { await SF.mpvFont((n, v) => mpv!.set(n, v)); mpv.setTrack('sub', 'no'); if (tr?.ass && !getPrefs().subAssOverride) { mpv.addSub(styled, tr.name, true); assCanvas.hidden = true; remember(key, { sub: tr.id }); return; } }
    // (Start first: the styled-subtitle renderer, its fonts and the fonts in the video wait for the first frame.)
    if (tr?.ass && !getPrefs().subAssOverride && !mpv) { await firstFrame; if (current !== tr || playerGone) return; }
    if (tr?.ass && !getPrefs().subAssOverride) { const own = await import('./fonts').then((m) => m.availableFor(styled)).catch(() => ({})); const ff = await fileFonts();
      // (No fonts in the video nor the torrent, and Arabic lines: Uthman Taha Naskh for whatever font they name that is not here.)
      const uth = !ff.length && !getPrefs().subFont && /[\u0600-\u06FF]/.test(styled) ? { name: 'kt uthman', url: new URL((await import('../assets/fonts/UthmanTN1.woff2')).default, new URL('assets/', document.baseURI)).href } : undefined;
      // (The font files made addresses for this renderer: let go with it — the pack's stay until the player closes.)
      for (const u of [...ff.filter((x) => !packFonts.includes(x)), ...Object.values(own)]) if (u.startsWith('blob:')) trackFonts.push(u);
      if (current !== tr || playerGone) { dropFontUrls(); return; }
      ass = await createAssRenderer(video, assCanvas, styled, ff, own, uth); if (ass) { ass.setOffset(-subDelay); assCanvas.hidden = false; } } else assCanvas.hidden = true;
    remember(key, { sub: tr?.id });
  }
  function cycleSub() { chosenByHand = true; if (!tracks.length) { void subsSheet(); return; } const i = current ? tracks.indexOf(current) : -1; const nx = tracks[i + 1] ?? null; void useTrack(nx); flashText(nx ? nx.name : t('subsOff')); }
  // (The subtitle in the first of the preferred languages that came is the one shown — unless one was chosen by
  // hand, or this video's own choice was remembered.)
  let chosenByHand = false;
  /** The video's own subtitles (inside the file, or the ones its source came with), by track id. */
  const ownTracks = new Set<string>();
  const langRank = (tr: SubTrack): number => { const l = langOfTrack(tr); const i = l ? getSettings().subLangs.indexOf(l) : -1; return i < 0 ? 999 : i; };
  function offer(tr: SubTrack, fallback: boolean): void {
    if (chosenByHand) return;
    if (mem?.sub && current?.id === mem.sub) return;
    if (mem?.sub === tr.id) { void useTrack(tr); return; }
    if (!current ? langRank(tr) < 999 || fallback : langRank(tr) < langRank(current)) void useTrack(tr);
  }
  async function addTrackFromBytes(name: string, bytes: Uint8Array, lang?: string): Promise<SubTrack | null> {
    // (Packed — a site's .zip, a .gz —: every subtitle in it a track, this episode's the one given back.)
    const P = await import('./subPack');
    if (P.isZip(bytes) || P.isGzip(bytes)) {
      let files: import('./subPack').SubFile[] = [];
      try { const { parseFilename } = await import('../anime/anitomy'); files = await P.unpackSubtitle(name, bytes, (src.task?.meta ?? src.meta)?.episode ?? parseFilename(src.name).episode); } catch { files = []; }
      if (!files.length) { toast(t('subsPackEmpty', { name }), 'error'); return null; }
      let first: SubTrack | null = null; for (const f of files) { const tr = await addTrackFromBytes(f.name, f.bytes, lang); first ??= tr; }
      return first;
    }
    const text = decodeSubtitle(bytes, getPrefs().subCodepage || undefined); const fmt = sniffFormat(name, text);
    if (fmt === 'unknown') { toast(t('subsUnknownFormat', { name }), 'error'); return null; }
    const tr: SubTrack = { id: `${name}:${bytes.length}`, name, lang, cues: parseCues(text, fmt), fmt, ass: fmt === 'ass' ? text : undefined };
    tracks = [...tracks.filter((x) => x.id !== tr.id), tr];
    // (Its translations made before, kept on the device: tracks of their own, there without a connection.)
    void import('./subtr').then(async ({ savedTargets, loadSaved }) => { const { SCREEN_LANGS } = await import('../screen/config'); for (const target of await savedTargets(tr)) { const texts = await loadSaved(tr, target); if (!texts || tracks.some((x) => x.id === `${tr.id}→${target}`)) continue; const label = SCREEN_LANGS.find(([c]) => c === target)?.[1] ?? target; tracks = [...tracks, { id: `${tr.id}→${target}`, name: `${tr.name} → ${label}`, lang: target, cues: tr.cues.map((c, i) => ({ ...c, text: texts[i] ?? '' })), fmt: 'srt' }]; } });
    return tr;
  }
  async function loadSubtitleUrl(url: string, name: string, lang?: string) { try { const r = await request(url, { binary: true }); if (r.status >= 400) throw new Error(`HTTP ${r.status}`); const bytes = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)); const tr = await addTrackFromBytes(name, bytes, lang); if (tr) { await useTrack(tr); toast(t('subsLoaded', { name })); } } catch (e) { toast(String((e as Error).message ?? e), 'error'); } }
  // Subtitles that came with an online source: the default one (or the only one) turned on.
  void (async () => { const subs = src.subtitles ?? []; for (const sb of subs.slice(0, 12)) { try { const r = await request(sb.url, { binary: true }); if (r.status >= 400) continue; const tr = await addTrackFromBytes(sb.name, Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)), sb.lang); if (tr) { ownTracks.add(tr.id); offer(tr, !!sb.isDefault || subs.length === 1); } } catch { /* one missing */ } } })();
  // The subtitles inside the file itself (a Matroska's SRT/ASS tracks), read out by ffmpeg for the page's player.
  void (async () => { if (mpv || !src.localPath) return; const { canReadEmbedded, embeddedSubs } = await import('./embedded'); if (!canReadEmbedded()) return; let n = 0; await embeddedSubs(src.localPath, (e) => { void addTrackFromBytes(e.name, e.bytes, e.lang).then((tr) => { if (tr && !playerGone) { n++; ownTracks.add(tr.id); offer(tr, e.isDefault || n === 1); } }); }); })();
  // A subtitle file (or a site's .zip) dropped onto the player, on a computer: loaded and turned on.
  root.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; root.classList.add('kt-drop'); } });
  root.addEventListener('dragleave', (e) => { if (e.target === root || !root.contains(e.relatedTarget as Node)) root.classList.remove('kt-drop'); });
  root.addEventListener('drop', (e) => {
    root.classList.remove('kt-drop'); const fs = [...(e.dataTransfer?.files ?? [])].filter((f) => /\.(srt|ass|ssa|vtt|sub|zip|gz)$/i.test(f.name)); if (!fs.length) return; e.preventDefault();
    void (async () => { let last: SubTrack | null = null; for (const f of fs.slice(0, 8)) last = (await addTrackFromBytes(f.name, new Uint8Array(await f.arrayBuffer()))) ?? last; if (last) { chosenByHand = true; await useTrack(last); toast(t('subsLoaded', { name: last.name })); } })();
  });
  // The torrent's own subtitle files, for a video watched while it comes (torrentplayer's matching): the same name
  // (Show.mkv → Show.en.srt), a «Subs»/«Subtitles» folder beside it, or any when the torrent has a single video —
  // read through the stream, so they come before the rest of the torrent.
  void (async () => {
    const tk = src.task; if (!tk || tk.kind !== 'torrent' || src.localPath || tk.files.length < 2) return;
    const me = tk.files.find((f) => f.index === (src.fileIndex ?? 0)); if (!me) return;
    const stem = (p0: string) => (p0.split('/').pop() ?? p0).replace(/\.[^.]+$/, '').toLowerCase(); const dirOf = (p0: string) => (p0.includes('/') ? p0.slice(0, p0.lastIndexOf('/')) : '');
    const vids = tk.files.filter((f) => /\.(mkv|mp4|m4v|webm|avi|mov|ts)$/i.test(f.path)).length; const myStem = stem(me.path); const myDir = dirOf(me.path);
    const subs = tk.files.filter((f) => /\.(srt|ass|ssa|vtt)$/i.test(f.path)).filter((f) => { const n = stem(f.path); const d = dirOf(f.path); const inSubs = /(^|\/)(subs?|subtitles?|subz)(\/|$)/i.test(d.slice(myDir.length)) && d.startsWith(myDir); return n === myStem || n.startsWith(`${myStem}.`) || (inSubs && (n.includes(myStem) || vids === 1 || d.toLowerCase().endsWith(myStem))) || (vids === 1 && (d === myDir || inSubs)); }).slice(0, 8);
    if (!subs.length) return;
    const { getEngine } = await import('../engine'); const eng = getEngine(); if (!eng.streamUrl) return;
    for (const f of subs) {
      if (playerGone) return;
      try { const u = await eng.streamUrl(tk.id, f.index); const r = await fetch(u, { signal: AbortSignal.timeout(60000) }); if (!r.ok) continue; const b = new Uint8Array(await r.arrayBuffer()); const tr = await addTrackFromBytes(f.path.split('/').pop()!, b); if (tr) offer(tr, subs.length === 1); } catch { /* the next */ }
    }
  })();
  // Subtitles beside a local file (same base name) are offered first.
  void (async () => { if (!src.localPath) return; const list = (await siblingFiles(src.localPath)).filter((x) => /\.(srt|ass|ssa|vtt)$/i.test(x)).slice(0, 8); for (const f of list) { const b = await readLocal(f); if (b) { const tr = await addTrackFromBytes(f.split(/[\\/]/).pop()!, b); if (tr) offer(tr, list.length === 1); } } })();

  // The show's subtitle pack (./subPacks): this episode's file loaded by itself — the one chosen by hand for it, else
  // the match — before the online search, which then leaves it be; every candidate a track to switch to.
  let trackFonts: string[] = []; const dropFontUrls = () => { for (const u of trackFonts) URL.revokeObjectURL(u); trackFonts = []; };
  let packFonts: string[] = []; let packInfo: { key: string; want: import('./subMatch').Want; scan: import('./subPacks').PackScan; file?: import('./subPacks').PackFile; cands: import('./subPacks').PackFile[]; manual: boolean; ranked: import('./subPacks').PickResult['ranked']; guess: boolean } | null = null;
  const packTracks = new Map<string, import('./subPacks').PackFile>();
  /** The cue spans read of the pack's files loaded so far (by ./subPacks packFileId), for the tie-break by length. */
  const packSpans = new Map<string, { first: number; last: number }>();
  const showMeta = async () => { const { parseFilename } = await import('../anime/anitomy'); const m = src.task?.meta ?? src.meta; const parsed = parseFilename(src.name); return { key: (await import('./subPacks')).showKey(m ?? { title: parsed.title }), episode: m?.episode ?? parsed.episode, season: m?.season ?? parsed.season, title: m?.title ?? parsed.title }; };
  const pickExtra = (title?: string): import('./subPacks').PickExtra => ({ videoName: (src.localPath ?? src.name).split(/[\\/]/).pop(), duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined, titles: title ? [title] : undefined, spans: packSpans });
  async function packFile(f: import('./subPacks').PackFile, also: import('./subPacks').PackFile[] = []): Promise<SubTrack | null> {
    const PK = await import('./subPacks'); let mine: SubTrack | null = null;
    if (/\.(ass|ssa)$/i.test(f.path) && !packFonts.length && packInfo) for (const ft of packInfo.scan.fonts.slice(0, 80)) { const b = await PK.readPackFile(ft).catch(() => null); if (b) packFonts.push(URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>]))); }
    for (const c of [f, ...also.filter((x) => x !== f)].slice(0, 12)) { const b = await PK.readPackFile(c).catch(() => null); if (!b) continue; const tr = await addTrackFromBytes(c.path.split('/').pop() ?? c.path, b); if (tr) { packTracks.set(tr.id, c); if (tr.cues.length) packSpans.set(PK.packFileId(c), { first: tr.cues[0].start, last: Math.max(...tr.cues.map((x) => x.end)) }); if (c === f) mine = tr; } }
    return mine;
  }
  const trackOfPack = (f: import('./subPacks').PackFile): SubTrack | null => { for (const [id, pf] of packTracks) if (pf === f) return tracks.find((x) => x.id === id) ?? null; return null; };
  async function packSubs(): Promise<void> {
    const PK = await import('./subPacks'); const s = await showMeta(); const p = PK.packOf(s.key); if (!s.key || !p?.on || (s.episode === undefined && !p.movie)) return;
    // (A film's pack: no episode — its best file by title, year and language, the others beside it as languages.)
    const want = p.movie ? { episode: 0 } : PK.wantFor(p, s.season, s.episode!); let scan: import('./subPacks').PackScan;
    try { scan = await PK.scanPack(p); } catch (e) { toast(t('packUnreadable', { name: String((e as Error).message ?? e) }), 'error'); return; }
    const langs = getSettings().subLangs;
    let r: Omit<NonNullable<typeof packInfo>, 'key' | 'want' | 'scan'> = p.movie ? { ...PK.movieFileFor(p, scan, (src.task?.meta ?? src.meta)?.title ?? p.title ?? '', undefined, langs), ranked: [], guess: false } : PK.fileFor(p, scan, want, langs, pickExtra(s.title ?? p.title));
    packInfo = { key: s.key, want, scan, ...r };
    if (!r.file) { if (s.episode !== undefined) toast(t('packNoEpisode', { n: localDigits(s.episode) })); return; }
    let tr = await packFile(r.file, r.cands); if (playerGone) return;
    // (The candidates read: their cue spans against the video's length break a tie.)
    if (!p.movie && !r.manual && r.cands.length > 1) {
      if (!(video.duration > 0)) await new Promise<void>((ok) => { const done = () => { video.removeEventListener('loadedmetadata', done); window.clearTimeout(tm); ok(); }; const tm = window.setTimeout(done, 4000); video.addEventListener('loadedmetadata', done); });
      const r2 = PK.fileFor(p, scan, want, langs, pickExtra(s.title ?? p.title)); if (r2.file && r2.file !== r.file) { r = r2; tr = trackOfPack(r2.file) ?? (await packFile(r2.file)); } else r = { ...r, ranked: r2.ranked, guess: r2.guess };
      packInfo = { key: s.key, want, scan, ...r };
    }
    if (!tr || playerGone) return;
    chosenByHand = true; await useTrack(tr);
    if (r.guess) toast(t('packGuess'), 'info', 8000, { label: t('packGuessChange'), run: () => void subsSheet().then(() => document.querySelector('.sheet .kt-pack')?.scrollIntoView({ block: 'start' })) });
  }
  const packRun: Promise<void> | null = packSubs().catch(() => undefined);
  /** A pack file chosen in the subtitles sheet (or null: back to automatic): kept for this episode, what it teaches
   *  kept for the next ones, and loaded at once (with the pack's fonts). */
  async function packChose(f: import('./subPacks').PackFile | null): Promise<void> {
    if (!packInfo) return; const PK = await import('./subPacks'); const { pickedByHand } = await import('../views/subPackSheet');
    const asked = pickedByHand(packInfo.key, packInfo.want, f); const p = PK.packOf(packInfo.key); if (!p) return;
    const s = await showMeta(); const r = PK.fileFor(p, packInfo.scan, PK.wantFor(p, packInfo.want.season, packInfo.want.episode), getSettings().subLangs, pickExtra(s.title ?? p.title)); packInfo = { ...packInfo, ...r };
    if (!r.file) return; const tr = trackOfPack(r.file) ?? (await packFile(r.file)); if (tr) { chosenByHand = true; await useTrack(tr); if (!asked) toast(t('subsLoaded', { name: tr.name })); } // (the learned shift's toast left on screen)
  }
  /** The pack section of the subtitles list: every file of the show's sources, grouped by source, this episode's pick
   *  marked with why, the episodes near this one first, a filter past twelve; one tap loads a file (a correction). */
  async function packRows(close: () => void): Promise<HTMLElement> {
    const PK = await import('./subPacks'); const SM = await import('../views/subPackSheet'); const s = await showMeta(); const p = PK.packOf(s.key);
    const box = h('div', { class: 'kt-pack' }, h('h4', null, t('packPlayerFiles')));
    const reload = async () => { close(); packInfo = null; chosenByHand = false; await packSubs(); };
    const addRow = h('div', { class: 'row-actions wrap' },
      h('button', { type: 'button', class: 'btn tonal small pack-pick-folder', onclick: async () => { if (s.key && (await SM.addSource(s.key, s.title ?? '', 'folder'))) await reload(); } }, icon('folder'), p ? t('packAddFolder') : t('packFolder')),
      h('button', { type: 'button', class: 'btn tonal small pack-pick-archive', onclick: async () => { if (s.key && (await SM.addSource(s.key, s.title ?? '', 'archive'))) await reload(); } }, icon('archive'), p ? t('packAddArchive') : t('packArchive')));
    if (!p || !s.key) { box.append(h('p', { class: 'hint' }, t('packNone')), addRow); return box; }
    if (!packInfo) { try { await packRun; } catch { /* */ } }
    const pi = packInfo; let scan: import('./subPacks').PackScan | null = pi?.scan ?? null;
    if (!scan) { try { scan = await PK.scanPack(p); } catch { box.append(h('p', { class: 'src' }, t('packUnreadable', { name: p.path })), addRow); return box; } }
    const E = pi?.want.episode; const rankOf = (f: import('./subPacks').PackFile) => pi?.ranked.find((x) => x.file === f);
    const epText = (f: import('./subPacks').PackFile) => (f.episode !== undefined && !f.batch && !f.special ? (f.season !== undefined ? `S${localDigits(String(f.season).padStart(2, '0'))}E${localDigits(String(f.episode).padStart(2, '0'))}` : localDigits(f.episode)) : '');
    if (pi?.file) box.append(h('div', { class: 'dest-row pack-picked on' }, icon('subtitles'), h('span', { class: 'grow' }, h('b', null, t('packPicked')), h('span', { class: 'name', dir: 'auto' }, pi.file.path.split('/').pop() ?? pi.file.path), h('small', { class: 'src pack-why' }, SM.reasonText(rankOf(pi.file), pi.manual))), pi.manual ? h('button', { type: 'button', class: 'btn text small pack-auto', onclick: () => { close(); void packChose(null); } }, icon('undo'), t('packAuto')) : null));
    else if (pi && !p.movie) box.append(h('p', { class: 'src pack-this' }, t('packNoEpisode', { n: localDigits(E ?? 0) })));
    const list = h('div', { class: 'dest-list pack-files' }); const q = h('input', { type: 'search', class: 'search-input pack-filter', dir: 'auto', placeholder: t('packFilter'), 'aria-label': t('packFilter'), oninput: () => draw() }) as HTMLInputElement;
    const srcs = PK.sourcesOf(p); const files = scan.files;
    const near = (f: import('./subPacks').PackFile) => (E !== undefined && f.episode !== undefined && !f.batch && !f.special ? Math.abs(f.episode - E) : 1e6);
    const row = (f: import('./subPacks').PackFile) => h('button', { type: 'button', class: 'dest-row pack-file' + (f === pi?.file ? ' on' : ''), dataset: { path: f.path }, onclick: () => { close(); void packChose(f); } }, icon(rankOf(f) ? 'subtitles' : 'file'), h('span', { class: 'grow' }, h('span', { class: 'name', dir: 'auto' }, f.path.split('/').pop() ?? f.path), f === pi?.file ? h('small', { class: 'src' }, t('packPicked')) : f.path.includes('/') ? h('small', { class: 'src', dir: 'auto' }, f.path.replace(/\/[^/]*$/, '')) : null), epText(f) ? h('span', { class: 'chip small' + (near(f) === 0 ? ' on' : '') }, epText(f)) : null);
    const draw = () => {
      const w = q.value.trim().toLowerCase(); const out: HTMLElement[] = [];
      for (const src0 of srcs) {
        const mine = files.filter((f) => f.src.path === src0.path && (!w || f.path.toLowerCase().includes(w)));
        if (!mine.length) continue;
        const byNear = [...mine].sort((a, b) => Math.min(near(a), 3) - Math.min(near(b), 3) || a.path.localeCompare(b.path, undefined, { numeric: true }));
        const close2 = byNear.filter((f) => near(f) <= 2); const rest = byNear.filter((f) => near(f) > 2);
        if (srcs.length > 1) out.push(h('h5', { class: 'pack-src-head', dir: 'auto' }, SM.sourceName(src0)));
        if (close2.length && rest.length) out.push(h('small', { class: 'src pack-near-head' }, t('packNearby')));
        out.push(...close2.slice(0, 200).map(row)); if (rest.length && close2.length) out.push(h('small', { class: 'src pack-near-head' }, t('packOtherEps')));
        out.push(...rest.slice(0, 300).map(row));
      }
      list.replaceChildren(...(out.length ? out : [h('p', { class: 'empty small' }, t('noResults'))]));
    };
    box.append(...(files.length > 12 ? [q] : []), list, addRow); draw();
    return box;
  }

  async function subsSheet() {
    const subFontRows = (await import('./subFont')).fontRows(() => { applySubStyle(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); if (current?.ass || mpv) void useTrack(current); });
    const sh = openSheet(t('navSubs'), t('close')); const p = getPrefs();
    const list = h('div', { class: 'dest-list' }, h('label', { class: 'dest-row' + (!current ? ' on' : '') }, h('input', { type: 'radio', name: 'kt-sub', checked: !current, onchange: () => { chosenByHand = true; void useTrack(null); } }), icon('close'), h('span', { class: 'name' }, t('subsOff'))),
      ...tracks.map((tr) => h('label', { class: 'dest-row' + (current === tr ? ' on' : '') }, h('input', { type: 'radio', name: 'kt-sub', checked: current === tr, onchange: () => { chosenByHand = true; void useTrack(tr); const pf = packTracks.get(tr.id); if (pf && packInfo && pf !== packInfo.file) void packChose(pf); } }), icon('subtitles'), h('span', { class: 'name', dir: 'auto' }, tr.name), h('small', { class: 'src' }, `${tr.fmt.toUpperCase()}${tr.lang ? ` · ${tr.lang}` : ''}`), iconButton(secondary === tr ? 'bookmark' : 'bookmarkAdd', t('subsSecondary'), () => { secondary = secondary === tr ? null : tr; toast(secondary ? t('subsSecondaryOn', { name: tr.name }) : t('subsSecondaryOff')); drawSubs(video.currentTime); }))));
    // (mpv: the subtitles inside the file — every one it carries, text or picture —, chosen here; the preferred
    // languages are picked by themselves when the file opens.)
    if (mpv) { const inFile = mpv.tracks().filter((x) => x.type === 'sub' && !x.external); if (inFile.length) list.append(h('h4', null, t('subsInVideo')), ...inFile.map((x) => h('label', { class: 'dest-row' + (x.selected && !current ? ' on' : '') }, h('input', { type: 'radio', name: 'kt-sub', checked: x.selected && !current, onchange: () => { chosenByHand = true; void useTrack(null).then(() => mpv.setTrack('sub', x.id)); } }), icon('subtitles'), h('span', { class: 'name', dir: 'auto' }, x.title || x.lang || `#${x.id}`), h('small', { class: 'src' }, [(x.codec ?? '').toUpperCase(), x.lang].filter(Boolean).join(' · '))))); }
    const fileIn = h('input', { type: 'file', ...(ktPlugin() ? {} : { accept: '.srt,.ass,.ssa,.vtt,.sub,.txt,.zip,.gz' }), hidden: true, onchange: async () => { const f = fileIn.files?.[0]; if (!f) return; const bytes = new Uint8Array(await f.arrayBuffer()); const tr = await addTrackFromBytes(f.name, bytes); if (tr) { await useTrack(tr); sh.close(); } void offerFrom(f, bytes); } }) as HTMLInputElement;
    const actions = h('div', { class: 'row-actions wrap' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => fileIn.click() }, icon('upload'), t('subsFromFile')),
      h('button', { type: 'button', class: 'btn tonal small sub-find-btn', onclick: () => { sh.close(); void findSubs(); } }, icon('search'), t('subsFind')),
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void voiceSheet(); } }, icon('mic'), t('voiceSubs')),
      ...(ktPlugin() ? [h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void localSubs(); } }, icon('folder'), t('subsOnPhone'))] : []));
    const delay = h('input', { type: 'number', class: 'kt-delay-box', step: '0.05', value: subDelay.toFixed(2), style: { width: '6em' }, onchange: () => { subDelay = Number(delay.value) || 0; ass?.setOffset(-subDelay); remember(key, { subDelay }); } }) as HTMLInputElement;
    const nudge = (d: number) => { nudgeSub(d); delay.value = subDelay.toFixed(2); };
    const size = h('input', { type: 'range', min: '40', max: '250', step: '5', value: String(p.subSize), oninput: () => { updatePrefs({ subSize: Number(size.value) }); applySubStyle(); } });
    const pos = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(p.subPos), oninput: () => { updatePrefs({ subPos: Number(pos.value) }); applySubStyle(); } });
    const color = h('input', { type: 'color', value: p.subColor, oninput: () => { updatePrefs({ subColor: color.value }); applySubStyle(); } });
    const outline = h('input', { type: 'color', value: p.subOutline, oninput: () => { updatePrefs({ subOutline: outline.value }); applySubStyle(); } });
    const sw = (label: string, k: 'subBold' | 'subItalic' | 'subForceLtr', after?: () => void) => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', checked: p[k], onchange: (e: Event) => { updatePrefs({ [k]: (e.target as HTMLInputElement).checked }); applySubStyle(); after?.(); } }));
    // (A second line above — another track, or the original of a translation — and the translation itself.)
    const second = current ? h('div', { class: 'row' }, h('span', null, t('subSecond'), h('small', { class: 'src' }, t('subSecondHint'))), pickButton(t('subSecond'), [['', t('subsOff')], ...tracks.filter((x) => x !== current).map((x) => [x.id, x.name] as [string, string])], secondary?.id ?? '', (v) => { secondary = tracks.find((x) => x.id === v) ?? null; delete subTop.dataset.last; delete subBox.dataset.last; drawSubs(video.currentTime); }, t('close'))) : null;
    // (The track as a file of its own — a translation kept, or a file's inner subtitle taken out —, and the
    // translation shown with its original or by itself, or the original alone, in one tap.)
    const exportRow = current?.cues.length ? h('div', { class: 'row-actions wrap' },
      h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const { saveText } = await import('../native'); const nm = `${current!.name.replace(/\.(srt|ass|ssa|vtt)$/i, '')}.srt`; await saveText(nm, cuesToSrt(current!.cues), 'application/x-subrip'); toast(t('subSaved', { name: nm })); } }, icon('download'), t('subExport')),
      ...(current!.id.includes('→') ? [h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const orig = tracks.find((x) => current!.id.startsWith(x.id + '→')); if (!orig) return; if (secondary === orig) { secondary = null; } else { secondary = orig; } delete subTop.dataset.last; delete subBox.dataset.last; drawSubs(video.currentTime); sh.close(); } }, icon('subtitles'), secondary && current!.id.startsWith(secondary.id + '→') ? t('subTrOnlyTranslation') : t('subTrWithOriginal')),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const orig = tracks.find((x) => current!.id.startsWith(x.id + '→')); if (orig) { chosenByHand = true; secondary = null; void useTrack(orig); sh.close(); } } }, icon('undo'), t('subTrShowOriginal'))] : [])) : null;
    const trBox = h('div', { class: 'sub-tr' });
    if (current?.cues.length) void (async () => {
      const { loadScreen, saveScreen, SCREEN_LANGS } = await import('../screen/config'); const cfg = loadScreen(); const status = h('small', { class: 'src sub-tr-status', 'aria-live': 'polite' });
      let target = cfg.target; let keep = true; const src = current!;
      trBox.append(h('h4', null, t('subTr')), h('p', { class: 'hint' }, t('subTrHint', { engine: cfg.engine === 'deepl' ? 'DeepL' : cfg.engine === 'ai' ? t('scrEngineAi') : 'Google' }), ' ', t('subTrSavedNote')),
        h('div', { class: 'row' }, h('span', null, t('scrTo')), pickButton(t('scrTo'), SCREEN_LANGS, target, (v) => { target = v; const c = loadScreen(); c.target = v; saveScreen(c); }, t('close'))),
        h('label', { class: 'row switch-row' }, h('span', null, t('subTrKeep')), h('input', { type: 'checkbox', checked: true, onchange: (e: Event) => { keep = (e.target as HTMLInputElement).checked; } })),
        h('button', { type: 'button', class: 'btn tonal', onclick: () => void translateTrack(src.id.includes('→') ? (tracks.find((x) => src.id.startsWith(x.id + '→')) ?? src) : src, target, keep, status) }, icon('translate'), t('subTrGo')), status);
    })();
    const packBox = await packRows(() => sh.close()); const autoBox = autoRows(() => sh.close());
    // (The video has its own subtitles: other ones on demand — the same search, nothing applied by itself.)
    if (ownLangs().count && autoState?.state !== 'looking' && getSettings().addons.includes('subtitles')) list.append(h('button', { type: 'button', class: 'dest-row kt-auto-get', onclick: () => { sh.close(); void runAuto(false).then(() => { if (!playerGone) void subsSheet().then(() => document.querySelector('.sheet .kt-auto')?.scrollIntoView({ block: 'start' })); }); } }, icon('search'), h('span', { class: 'name' }, t('subGetOther'))));
    sh.body.append(list, ...(autoBox ? [autoBox] : []), packBox, fileIn, actions, ...(exportRow ? [exportRow] : []), ...(second ? [second] : []), trBox,
      h('h4', null, t('subTiming')),
      h('div', { class: 'row' }, h('span', null, t('subDelay'), h('small', { class: 'src' }, t('subDelayHint'))), h('div', { class: 'progress-ctl' }, iconButton('minus', t('less'), () => nudge(-0.1)), delay, iconButton('plus', t('more'), () => nudge(0.1)),
        // (undo-redo) Back to no delay in one tap, and Undo for it.
        h('button', { type: 'button', class: 'btn text small kt-delay-zero', title: t('subDelayZero'), 'aria-label': t('subDelayZero'), onclick: () => { const was = subDelay; if (!was) return; setSubDelay(0); offerUndo(t('subDelayZeroed'), () => setSubDelay(was), () => setSubDelay(0), { scope: 'player' }); } }, localDigits(0)))),
      h('div', { class: 'row' }, h('span', null, t('subSync'), h('small', { class: 'src' }, t('subSyncHint'))), h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => syncMark('heard') }, icon('speak'), t('subSyncHeardBtn')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { syncMark('seen'); delay.value = subDelay.toFixed(2); } }, icon('eye'), t('subSyncSeenBtn')))),
      h('div', { class: 'row' }, h('span', null, t('subLineSeek')), h('div', { class: 'row-actions' }, iconButton('chevronLeft', t('subPrevLine'), () => subLine(-1)), iconButton('chevronRight', t('subNextLine'), () => subLine(1)))),
      h('div', { class: 'row' }, h('span', null, t('subSpeed'), h('small', { class: 'src' }, t('subSpeedHint'))), pickButton(t('subSpeed'), [['1', '1×'], ['0.959', '25 → 23.976'], ['1.043', '23.976 → 25'], ['0.96', '25 → 24'], ['1.042', '24 → 25'], ['0.999', '24 → 23.976'], ['1.001', '23.976 → 24']], String(p.subSpeed), (v) => { updatePrefs({ subSpeed: Number(v) }); drawSubs(video.currentTime); }, t('close'))),
      h('h4', null, t('subsStyle')),
      h('label', { class: 'field' }, h('span', null, t('subSize')), size), h('label', { class: 'field' }, h('span', null, t('subPosition')), pos),
      h('div', { class: 'row' }, h('span', null, t('subColor')), color), h('div', { class: 'row' }, h('span', null, t('subOutlineColor')), outline),
      h('div', { class: 'row' }, h('span', null, t('subBackground')), pickButton(t('subBackground'), [['none', t('subBgNone')], ['shadow', t('subBgShadow')], ['box', t('subBgBox')]], p.subBackground, (v) => { updatePrefs({ subBackground: v }); applySubStyle(); }, t('close'))),
      ...subFontRows, sw(t('subBold'), 'subBold'), sw(t('subItalic'), 'subItalic'), sw(t('subForceLtr'), 'subForceLtr', () => { delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); }),
      h('label', { class: 'row switch-row' }, h('span', null, t('subAssOverride'), h('small', { class: 'src' }, t('subAssOverrideHint'))), h('input', { type: 'checkbox', checked: p.subAssOverride, onchange: (e: Event) => { updatePrefs({ subAssOverride: (e.target as HTMLInputElement).checked }); void useTrack(current); } })),
      h('div', { class: 'row' }, h('span', null, t('subCodepage')), pickButton(t('subCodepage'), [['', t('subCodepageAuto')], ['windows-1256', 'Windows-1256 (Arabic)'], ['utf-8', 'UTF-8'], ['windows-1252', 'Windows-1252'], ['windows-1251', 'Windows-1251'], ['shift_jis', 'Shift_JIS'], ['euc-kr', 'EUC-KR'], ['gbk', 'GBK'], ['big5', 'Big5'], ['windows-1254', 'Windows-1254']], p.subCodepage, (v) => updatePrefs({ subCodepage: v }), t('close'))));
  }
  /** A subtitle loaded «From a file» that is one of a show's set — a .zip of several episodes, or (on a computer, where
   *  the file's place is known) a file beside other numbered ones —: offered as the show's pack, in a toast. */
  async function offerFrom(f: File, bytes: Uint8Array): Promise<void> {
    const s = await showMeta(); if (!s.key) return; const { offerPack, saveToShow } = await import('../views/subPackSheet');
    const where = (f as File & { path?: string }).path || (window.kurokawaTools as unknown as { pathForFile?(f: File): string } | undefined)?.pathForFile?.(f);
    if (where) { void offerPack(s.key, /\.(zip|7z|rar)$/i.test(f.name) ? { path: where, kind: 'archive' } : { path: where.replace(/[\\/][^\\/]*$/, ''), kind: 'folder' }, s.title); return; }
    const P = await import('./subPack'); if (!P.isZip(bytes)) return;
    const files = await P.unpackSubtitle(f.name, bytes).catch(() => []); const M = await import('./subMatch'); const n = M.covered(M.packItems(files.map((x) => x.name))).length; if (n < 2) return;
    // (No place to point at — a phone's picked file —: its subtitles are kept in the show's own folder, which becomes the pack.)
    toast(t('packOffer', { n: localDigits(n) }), 'info', 9000, { label: t('packOfferYes'), run: () => void saveToShow(s.key!, s.title || f.name, files).then((dir) => toast(t('savedTo', { path: dir }))).catch((e) => toast(String((e as Error).message ?? e), 'error')) });
  }
  /** Subtitle files already on the phone for this series — beside the video, in Downloads, in any folder searched
   *  by the series' name, and inside subtitle packs (.zip) — ranked by the episode, loaded in one tap. */
  async function localSubs() {
    const pl = ktPlugin() as unknown as { filesRoots(): Promise<{ roots: { path: string; readable: boolean }[] }>; filesSearch(o: { path: string; q: string; hidden?: boolean }): Promise<{ entries: { name: string; path: string; dir: boolean; size: number; mtime: number }[] }>; filesList(o: { path: string }): Promise<{ entries: { name: string; path: string; dir: boolean; size: number; mtime: number }[] }> } | null; if (!pl) return;
    const { parseFilename } = await import('../anime/anitomy'); const m = src.task?.meta ?? src.meta; const parsed = parseFilename(src.name); const ep = m?.episode ?? parsed.episode; const title = (m?.title ?? parsed.title ?? '').trim();
    const sh = openSheet(t('subsOnPhone'), t('close')); const q = h('input', { type: 'search', value: title, dir: 'auto', placeholder: t('subsOnPhoneHint') }) as HTMLInputElement; const list = h('div', { class: 'sub-list' }); const status = h('p', { class: 'src' });
    sh.body.append(h('div', { class: 'row' }, q, h('button', { type: 'button', class: 'btn tonal small', onclick: () => void run() }, icon('search'), t('search'))), status, list);
    const isSub = (n: string) => /\.(ass|ssa|srt|vtt|sub)$/i.test(n); const isPack = (n: string) => /\.(zip|7z|rar)$/i.test(n);
    const epOf = (n: string) => parseFilename(n).episode; const words = (x: string) => x.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
    type Hit = { name: string; path: string; inside?: string; score: number; mtime: number };
    const score = (name: string, path: string): number => { const w = words(q.value); const hay = (path + '/' + name).toLowerCase(); let sc = w.filter((x) => hay.includes(x)).length * 2; if (ep !== undefined && epOf(name) === ep) sc += 10; if (src.localPath && path.startsWith(src.localPath.replace(/\/[^/]*$/, ''))) sc += 3; if (/\.ass$/i.test(name)) sc += 1; return sc; };
    const run = async () => {
      status.textContent = t('loading'); list.replaceChildren(); const hits: Hit[] = []; const seen = new Set<string>();
      try {
        const roots = (await pl.filesRoots()).roots.filter((r) => r.readable); const dirs = new Set<string>(); if (src.localPath) dirs.add(src.localPath.replace(/\/[^/]*$/, ''));
        for (const r of roots) { dirs.add(r.path); }
        // (The video's own folder first, whole; then every root searched by each word of the name and by the subtitle extensions.)
        if (src.localPath) { try { for (const e of (await pl.filesList({ path: src.localPath.replace(/\/[^/]*$/, '') })).entries) if (!e.dir && (isSub(e.name) || isPack(e.name)) && seen.add(e.path)) hits.push({ name: e.name, path: e.path, score: score(e.name, e.path) + 2, mtime: e.mtime }); } catch { /* none */ } }
        const needles = [...new Set([...words(q.value).slice(0, 3), '.ass', '.srt'])];
        for (const r of roots) for (const n of needles) { try { for (const e of (await pl.filesSearch({ path: r.path, q: n })).entries) if (!e.dir && (isSub(e.name) || (isPack(e.name) && /sub|ass|srt/i.test(e.name))) && seen.add(e.path)) hits.push({ name: e.name, path: e.path, score: score(e.name, e.path), mtime: e.mtime }); } catch { /* a root we cannot read */ } }
        // (Subtitle packs opened: their files listed as hits too, each taken out when chosen.)
        const { listArchive } = await import('../archives');
        for (const hmm of hits.filter((x) => isPack(x.name)).slice(0, 8)) { try { const info = await listArchive(hmm.path); for (const e of info.entries) if (!e.dir && isSub(e.path)) hits.push({ name: e.path.split('/').pop() ?? e.path, path: hmm.path, inside: e.path, score: score(e.path, hmm.path), mtime: hmm.mtime }); } catch { /* not readable */ } }
        const shown = hits.filter((x) => !isPack(x.name) || x.inside).sort((a, b) => b.score - a.score || b.mtime - a.mtime).slice(0, 80);
        status.textContent = shown.length ? '' : t('noResults');
        list.replaceChildren(...shown.map((x) => h('button', { type: 'button', class: 'result-row sub-row', onclick: async () => {
          try {
            let bytes: Uint8Array | null;
            if (x.inside) { const { extractArchiveJob } = await import('../archives'); const job = extractArchiveJob({ path: x.path, dest: 'cache:', only: [x.inside], replace: 'replace' }); const r = await job.done; bytes = await readLocal(`${r.dest.replace(/[\\/]$/, '')}/${x.inside}`); }
            else bytes = await readLocal(x.path);
            if (!bytes) throw new Error(t('subsCantRead')); const tr = await addTrackFromBytes(x.name, bytes); if (tr) { chosenByHand = true; await useTrack(tr); sh.close(); toast(t('subsLoaded', { name: x.name })); }
            const s = await showMeta(); const { offerPack } = await import('../views/subPackSheet'); void offerPack(s.key, x.inside ? { path: x.path, kind: 'archive' } : { path: x.path.replace(/\/[^/]*$/, ''), kind: 'folder' }, s.title);
          } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
        } }, icon(x.inside ? 'archive' : 'subtitles'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, x.name), h('small', { class: 'src', dir: 'ltr' }, (x.inside ? `${x.path.split('/').pop()} › ` : '') + x.path.replace(/\/[^/]*$/, ''))), epOf(x.name) !== undefined ? h('span', { class: 'chip small' + (epOf(x.name) === ep ? ' on' : '') }, t('episodeN', { n: epOf(x.name)! })) : null)));
      } catch (e) { status.textContent = String((e as Error).message ?? e); }
    };
    void run();
  }
  /** Subtitles for this very episode through the Subtitles add-on, loaded straight into the player — searched by the
   *  show's name as read from the file, or by your own words. */
  /** Subtitles from the voice (Whisper through Groq, OpenAI or another such service): the sound sent in parts, the
   *  lines shown as they come back, then translated into the reader's language if asked; saved as ASS or SRT. */
  let voiceRun: { stop: boolean } | null = null;
  async function voiceSheet() {
    const V = await import('./voiceSubs'); const { SCREEN_LANGS } = await import('../screen/config');
    const sh = openSheet(t('voiceSubs'), t('close')); const cfg = { ...getPrefs().voice };
    const save = () => updatePrefs({ voice: { ...cfg } });
    const P = () => V.VOICE_PRESETS[cfg.provider];
    const label = (l: string) => (l.startsWith('voice') ? t(l as 'voiceLocal') : l);
    const prov = h('select', { class: 'select', onchange: (e: Event) => { cfg.provider = (e.target as HTMLSelectElement).value as typeof cfg.provider; cfg.model = ''; cfg.base = ''; save(); drawService(); } }, ...(Object.keys(V.VOICE_PRESETS) as (keyof typeof V.VOICE_PRESETS)[]).map((k) => h('option', { value: k, selected: cfg.provider === k }, label(V.VOICE_PRESETS[k].label))));
    const keyLink = h('a', { target: '_blank', rel: 'noopener' }, t('getKey')) as HTMLAnchorElement;
    const key = h('input', { class: 'input', type: 'password', value: cfg.key, placeholder: t('apiKey'), autocomplete: 'off', onchange: (e: Event) => { cfg.key = (e.target as HTMLInputElement).value.trim(); save(); } });
    const keyRow = h('div', { class: 'row' }, h('span', null, t('apiKey'), h('small', { class: 'src' }, keyLink)), key);
    const base = h('input', { class: 'input', type: 'url', dir: 'ltr', onchange: (e: Event) => { cfg.base = (e.target as HTMLInputElement).value.trim(); save(); } }) as HTMLInputElement;
    const baseRow = h('div', { class: 'row' }, h('span', null, t('apiBase')), base);
    // (The models the service offers, each with what it gives and what it needs — the reader's own machine's memory for
    // a local server —, so the best one that fits is chosen; any other model by its name.)
    const models = h('div', { class: 'voice-models' }); const own = h('input', { class: 'input', type: 'text', dir: 'ltr', placeholder: t('voiceOwnModel'), onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) { cfg.model = v; save(); drawModels(); } } }) as HTMLInputElement;
    const dots = (n: number) => h('span', { class: 'voice-dots', 'aria-label': `${n}/5` }, ...[1, 2, 3, 4, 5].map((k) => h('i', { class: k <= n ? 'on' : '' })));
    const drawModels = () => {
      const p = P(); const cur = cfg.model || p.model; const guide = cfg.provider === 'whispercpp';
      models.replaceChildren(...p.models.map((m) => h(guide ? 'div' : 'label', { class: 'voice-model' + (!guide && cur === m.id ? ' on' : '') },
        guide ? null : h('input', { type: 'radio', name: 'kt-voice-model', checked: cur === m.id, onchange: () => { cfg.model = m.id; save(); drawModels(); } }),
        h('span', { class: 'grow' }, h('b', { dir: 'ltr' }, m.id), h('span', { class: 'voice-meta' }, h('span', null, t('voiceQuality')), dots(m.quality), h('span', null, t('voiceSpeed')), dots(m.speed)),
          h('small', { class: 'src' }, [m.need ? t('voiceNeeds', { mem: m.need }) : '', m.size ? t('voiceFile', { size: m.size }) : '', m.langs === 'en' ? t('voiceEnglishOnly') : '', m.note ? t(m.note as 'voiceNoteBest') : ''].filter(Boolean).join(' · '))))));
      own.value = cur && !p.models.some((m) => m.id === cur) ? cur : '';
    };
    const drawService = () => {
      const p = P(); keyLink.href = p.keyUrl; keyLink.hidden = !p.keyUrl; key.placeholder = p.keyless ? t('voiceKeyOptional') : t('apiKey');
      base.value = cfg.base; base.placeholder = p.base || 'https://…/v1'; baseRow.hidden = !(cfg.provider === 'custom' || cfg.provider === 'local' || cfg.provider === 'whispercpp');
      localHint.hidden = !(cfg.provider === 'local' || cfg.provider === 'whispercpp'); localHint.textContent = cfg.provider === 'whispercpp' ? t('voiceCppHint') : t('voiceLocalHint');
      ownRow.hidden = cfg.provider === 'whispercpp'; drawModels();
    };
    const localHint = h('p', { class: 'hint' }); const ownRow = h('div', { class: 'row' }, h('span', null, t('voiceOtherModel')), own);
    const langSel = (val: string, none: string, f: (v: string) => void) => h('select', { class: 'select', onchange: (e: Event) => f((e.target as HTMLSelectElement).value) }, h('option', { value: none === 'auto' ? 'auto' : '', selected: !val || val === 'auto' }, none === 'auto' ? t('scr_detect') : t('voiceNoTranslate')), ...SCREEN_LANGS.map(([c, l]) => h('option', { value: c, selected: val === c }, l)));
    const status = h('p', { class: 'hint', dir: 'auto' }); const bar = h('div', { class: 'task-bar thin', hidden: true }, h('i', { style: { width: '0%' } }));
    const go = h('button', { type: 'button', class: 'btn primary' }, icon('mic'), t('voiceStart')) as HTMLButtonElement;
    const outs = h('div', { class: 'row-actions wrap' });
    sh.body.append(h('p', { class: 'hint' }, t('voiceHint')),
      h('div', { class: 'row' }, h('span', null, t('voiceService')), prov), localHint, baseRow, keyRow, h('h4', null, t('voiceModel')), models, ownRow,
      h('div', { class: 'row' }, h('span', null, t('voiceSpoken')), langSel(cfg.lang, 'auto', (v) => { cfg.lang = v; save(); })),
      h('div', { class: 'row' }, h('span', null, t('voiceTranslate')), langSel(getPrefs().voiceTo, '', (v) => updatePrefs({ voiceTo: v }))),
      bar, status, outs);
    drawService(); sh.actions.append(go);
    go.onclick = async () => {
      if (voiceRun) { voiceRun.stop = true; return; }
      if (!cfg.key && !V.VOICE_PRESETS[cfg.provider].keyless) { status.textContent = t('voiceNeedKey'); key.focus(); return; }
      const packs = await import('../packs'); if (packs.packsHere() && !(await packs.ensurePacks(['ffmpeg'], t('packWhyVoice')))) return;
      const run = { stop: false }; voiceRun = run; go.replaceChildren(icon('close'), t('cancel')); bar.hidden = false; outs.replaceChildren();
      const id = 'voice'; const name = t('voiceTrackName');
      const tr: SubTrack = { id, name, lang: cfg.lang !== 'auto' ? cfg.lang : undefined, cues: [], fmt: 'srt' }; tracks = [...tracks.filter((x) => x.id !== id), tr];
      try {
        const source = src.localPath ?? src.url; const dur = Number.isFinite(video.duration) ? video.duration : 0; if (!dur) throw new Error(t('voiceNoLength'));
        const cues = await V.transcribe(source, dur, cfg, (done, total, phase) => { (bar.firstChild as HTMLElement).style.width = `${Math.round((done / total) * 100)}%`; status.textContent = t(phase === 'audio' ? 'voiceAudio' : 'voiceListening', { n: localDigits(Math.min(total, done + 1)), total: localDigits(total) }); }, () => run.stop || playerGone);
        if (run.stop) { status.textContent = t('cancelled'); return; }
        tr.cues = cues; await useTrack(tr);
        status.textContent = t('voiceDone', { n: localDigits(cues.length) }); flashText(t('voiceDone', { n: localDigits(cues.length) }));
        const rtl = /^(ar|fa|ur|he)/.test(cfg.lang) || cues.some((c) => /[\u0600-\u06FF]/.test(c.text));
        const { saveText } = await import('../native'); const stem = src.name.replace(/\.[^.]+$/, '');
        outs.append(h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const pth = await saveText(`${stem}.ass`, V.toAss(tr.cues, stem, rtl)); if (pth) toast(t('savedTo', { path: pth })); } }, icon('download'), t('voiceSaveAss')),
          h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const pth = await saveText(`${stem}.srt`, V.toSrt(tr.cues)); if (pth) toast(t('savedTo', { path: pth })); } }, icon('download'), t('voiceSaveSrt')));
        const to = getPrefs().voiceTo; if (to && cues.length) { const st2 = h('p', { class: 'hint', dir: 'auto' }); outs.after(st2); await translateTrack(tr, to, false, st2); }
      } catch (e) { const m = String((e as Error).message ?? e); status.textContent = m === 'voice-key' ? t('voiceBadKey') : m === 'ffmpeg-missing' ? t('voiceNoFfmpeg') : m; }
      finally { voiceRun = null; go.replaceChildren(icon('mic'), t('voiceStart')); bar.hidden = true; }
    };
  }
  async function findSubs() {
    const { findSubsSheet } = await import('../subs/findSheet'); const { parseFilename } = await import('../anime/anitomy');
    // (The words: the show's own title and episode as the app knows them — its download's or the show page's —, the
    // pack's title, and only then what the file's name says.)
    const m = src.task?.meta ?? src.meta; const parsed = parseFilename(src.name); const s = await showMeta(); const PK = await import('./subPacks'); const pk = PK.packOf(s.key);
    findSubsSheet({ title: m?.title ?? pk?.title ?? parsed.title ?? '', anilistId: m?.anilistId, imdbId: m?.imdbId, season: m?.season ?? parsed.season, askSeason: !!(m?.imdbId && m?.season !== undefined), episode: m?.episode ?? parsed.episode, videoName: (src.localPath ?? src.name).split(/[\\/]/).pop(), showKey: s.key, onGetAddon: () => close(),
      onPick: async (r, _query, done, files) => { done(); if (!files?.length) { toast(t('subsPackEmpty', { name: r.title }), 'error'); return; } let first: SubTrack | null = null; for (const f of files.slice(0, 40)) { const tr = await addTrackFromBytes(f.name, f.bytes, r.language); first ??= tr; } if (first) { chosenByHand = true; await useTrack(first); toast(t('subsLoaded', { name: first.name })); } },
      onUseForShow: s.key ? async (files, r, done) => { const { saveToShow } = await import('../views/subPackSheet'); const dir = await saveToShow(s.key!, s.title || m?.title || r.title, files); done(); toast(t('subsUsedForShow'), 'info', 6000); void dir; packInfo = null; chosenByHand = false; await packSubs(); } : undefined });
  }

  /** «Find subtitles automatically» (../subs/auto; off unless turned on): when the video has none of its own in the
   *  user's languages after a few seconds and the pack gave none, the installed sources asked in the background; the
   *  best applied only when confident (a toast says so, with «Change»), else the subtitles button shows how many were
   *  found; never over a subtitle the user chose; nothing applied once the player has closed. */
  let autoState: { state: 'looking' | 'done' | 'failed'; res?: import('../subs/auto').AutoResult } | null = null;
  const subsBtn = () => root.querySelector<HTMLElement>('.kt-top button[data-icon="subtitles"]');
  async function autoSubs(again = false) {
    await packRun?.catch(() => undefined); // (the show's subtitle pack first: what it loaded is not replaced)
    const A = await import('../subs/auto'); if (!A.autoOn() || playerGone || packInfo?.file || (autoState?.state === 'looking')) return;
    const langs = getSettings().subLangs ?? []; const mine = () => chosenByHand || (!!current && !ownTracks.has(current.id));
    // (The video has subtitles of its own: nothing searched by itself — the list offers «Get other subtitles», and when
    // none of them is in the user's languages, one quiet question, unless declined for this show.)
    const own = ownLangs();
    if (own.count) { if (!own.langs.some((l) => langs.includes(l)) && !again) void askOther(); return; }
    if (mine()) return;
    if (!(await A.networkAllows())) return;
    await runAuto(true);
  }
  /** The languages of the video's own subtitles (mpv's tracks in the file, or the ones read here). */
  function ownLangs(): { count: number; langs: string[] } {
    const inFile = mpv ? mpv.tracks().filter((x) => x.type === 'sub' && !x.external) : [];
    const mine = tracks.filter((x) => ownTracks.has(x.id));
    const fromMpv = inFile.map((x) => { const l = (x.lang ?? '').toLowerCase(); return Object.entries(ISO3).find(([k, v]) => k === l || v.split(',').includes(l))?.[0] ?? l.slice(0, 2); });
    return { count: inFile.length + mine.length, langs: [...fromMpv, ...mine.map((x) => langOfTrack(x) ?? '')].filter(Boolean) };
  }
  /** The search itself (by itself, or asked for): `apply` — the best applied when confident. */
  async function runAuto(apply: boolean): Promise<void> {
    const A = await import('../subs/auto'); const mine = () => chosenByHand || (!!current && !ownTracks.has(current.id));
    const { parseFilename } = await import('../anime/anitomy'); const m = src.task?.meta ?? src.meta; const parsed = parseFilename(src.name);
    autoState = { state: 'looking' }; refreshAuto();
    const res = await A.autoFind({ title: m?.title ?? parsed.title ?? '', anilistId: m?.anilistId, imdbId: m?.imdbId, season: m?.season ?? parsed.season, episode: m?.episode ?? parsed.episode, videoName: (m as { filename?: string } | undefined)?.filename ?? (src.localPath ?? src.name).split(/[\\/]/).pop(), videoSize: (m as { videoSize?: number } | undefined)?.videoSize, duration: video.duration > 0 ? video.duration : undefined, stop: () => playerGone || (apply && mine()) });
    if (playerGone) return;
    autoState = { state: !res.cands.length && res.errors.length && res.errors.length >= res.sources ? 'failed' : 'done', res }; refreshAuto();
    if (!apply || !res.applied || mine()) return;
    const tr = await addTrackFromBytes(res.applied.file.name, res.applied.file.bytes, res.applied.r.language); if (!tr || playerGone || mine()) return;
    await useTrack(tr); autoTrack = tr.id;
    const s = await showMeta(); if (s.key) (await import('../subs/search')).rememberApplied(s.key, m?.season ?? parsed.season, m?.episode ?? parsed.episode, res.applied.r);
    toast(t('subAutoFound'), 'info', 8000, { label: t('packGuessChange'), run: () => void subsSheet().then(() => document.querySelector('.sheet .kt-auto')?.scrollIntoView({ block: 'start' })) });
  }
  /** «No subtitle in your language — look for one?» on the subtitles button: once per episode; «Don't ask for this
   *  show» kept. */
  async function askOther(): Promise<void> {
    const s = await showMeta(); const NO = 'kt.subAutoNoAsk'; let no: string[] = []; try { no = JSON.parse(localStorage.getItem(NO) ?? '[]'); } catch { /* */ }
    if (playerGone || (s.key && no.includes(s.key)) || root.querySelector('.kt-sub-offer')) return;
    const el = h('div', { class: 'kt-sub-offer', role: 'status' }, h('span', { class: 'grow' }, t('subAskOther')),
      h('button', { type: 'button', class: 'btn tonal small kt-offer-yes', onclick: () => { el.remove(); void runAuto(true).then(() => { if (!current || ownTracks.has(current.id)) void subsSheet().then(() => document.querySelector('.sheet .kt-auto')?.scrollIntoView({ block: 'start' })); }); } }, t('subAskYes')),
      h('button', { type: 'button', class: 'btn text small kt-offer-never', onclick: () => { el.remove(); if (s.key) { try { localStorage.setItem(NO, JSON.stringify([...no, s.key].slice(-300))); } catch { /* */ } } } }, t('subAskNever')),
      iconButton('close', t('close'), () => el.remove()));
    root.append(el); window.setTimeout(() => el.remove(), 20000);
  }
  let autoTrack = '';
  /** The subtitles button's dot: how many were found when none was applied. */
  function refreshAuto(): void {
    const b = subsBtn(); if (!b) return; b.querySelector('.kt-dot')?.remove();
    const n = autoState?.state === 'done' && !autoState.res?.applied ? autoState.res?.cands.length ?? 0 : 0;
    if (n) b.append(h('span', { class: 'kt-dot', 'aria-label': t('subAutoN', { n: localDigits(n) }) }, localDigits(Math.min(n, 99))));
  }
  /** The subtitles list's «Found automatically» part: the wait, a plain failure with «Try again», and every candidate
   *  from every source (marked by source); one tap applies it (the user's choice). */
  function autoRows(close: () => void): HTMLElement | null {
    if (!autoState) return null; const box = h('div', { class: 'kt-auto' }, h('h4', null, t('subAutoTitle')));
    if (autoState.state === 'looking') box.append(h('p', { class: 'src kt-auto-wait' }, h('span', { class: 'spinner tiny' }), ' ', t('subAutoLooking')));
    else if (autoState.state === 'failed') box.append(h('p', { class: 'src kt-auto-fail' }, t('subAutoFailed', { why: autoState.res?.errors.join(' · ') ?? '' })), h('button', { type: 'button', class: 'btn tonal small kt-auto-retry', onclick: () => { close(); autoState = null; void autoSubs(true); } }, icon('refresh'), t('subsTryAgain')));
    else {
      const res = autoState.res!; if (!res.cands.length) { box.append(h('p', { class: 'src' }, t('noResults'))); return box; }
      box.append(...res.cands.slice(0, 30).map((x) => h('button', { type: 'button', class: 'dest-row kt-auto-row' + (res.applied?.r === x.r ? ' on' : ''), onclick: async () => {
        close(); try { const { fetchResult } = await import('../subs/findSheet'); const fs = await fetchResult(x.r, res.query!); const f = fs[0]; if (!f) return; const tr = await addTrackFromBytes(f.name, f.bytes, x.r.language); if (tr) { chosenByHand = true; await useTrack(tr); toast(t('subsLoaded', { name: tr.name })); } } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
      } }, h('span', { class: 'lang-badge' }, (x.r.language ?? '?').toUpperCase()), h('span', { class: 'grow' }, h('span', { class: 'name', dir: 'auto' }, x.r.title), h('small', { class: 'src' }, [x.r.site, x.pack ? t('subsBadgeSeason') : '', res.applied?.r === x.r ? t('subAutoApplied') : ''].filter(Boolean).join(' · '))))));
    }
    return box;
  }
  // ---- sound sheet: tracks, volume, the equaliser, evening out, mono, balance, delay
  type AT = { length: number; [i: number]: { enabled: boolean; label: string; language: string; id: string } };
  const audioTracks = () => (video as HTMLVideoElement & { audioTracks?: AT }).audioTracks;
  function cycleAudio() { const a = audioTracks(); if (!a || a.length < 2) { flashText(t('audioOneTrack')); return; } let i = 0; for (let k = 0; k < a.length; k++) if (a[k].enabled) i = k; const n = (i + 1) % a.length; for (let k = 0; k < a.length; k++) a[k].enabled = k === n; flashText(a[n].label || a[n].language || `#${n + 1}`); }
  // ---- sound the decoder cannot play: turned into AAC by ffmpeg and played beside the video (./compat)
  let beside: import('./compat').SoundBeside | null = null; let tracksFound: import('./compat').Probe | null = null;
  // (While the sound is being settled — the probe, the sound beside starting — no verdict on it: health.ts waits.)
  let soundChecking = false;
  async function checkSound() { soundChecking = true; try { await checkSound1(); } finally { soundChecking = false; } }
  async function checkSound1() {
    const c = await import('./compat'); if (mpv || !c.compatHere() || playerGone) return;
    // (Whatever ffprobe says: a video playing a few seconds with not one frame drawn has a picture this view cannot decode.)
    const pic = () => { if (playerGone || converted) return; void import('./transcode').then((T) => { if (T.noPicture(video)) void noPictureHere(); }); };
    window.setTimeout(pic, 5000); window.setTimeout(pic, 11000);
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
    window.setTimeout(check, 6000); window.setTimeout(check, 12000);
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
  function audioSheet() {
    const sh = openSheet(t('audioSection'), t('close')); const p = getPrefs();
    const a = audioTracks();
    // (The tracks ffprobe found, when the browser does not list them or one is played beside the video: each one
    // either played by the browser or turned into AAC beside it.)
    if (tracksFound && tracksFound.audio.length > 1 && (beside || converted || !a || a.length < 2)) { const pr = tracksFound; sh.body.append(h('h4', null, t('audioTracks')), h('div', { class: 'dest-list' }, ...pr.audio.map((x) => h('label', { class: 'dest-row' + ((beside ? beside.track === x.index : x.isDefault) ? ' on' : '') }, h('input', { type: 'radio', name: 'kt-pt', checked: converted ? converted.track === x.index : beside ? beside.track === x.index : !!x.isDefault, onchange: () => { if (converted) { converted.setTrack(x.index); return; } void import('./compat').then((c) => { if (c.audioPlayable(x.codec) && !beside && a && a.length > x.index) { for (let k = 0; k < a.length; k++) a[k].enabled = k === x.index; } else if (beside) beside.restart(x.index); else void startBeside(x.index, x.codec); }); } }), icon('music'), h('span', { class: 'grow', dir: 'auto' }, [x.title, x.lang, `${x.codec.toUpperCase()}${x.channels ? ` ${localDigits(x.channels)}ch` : ''}`].filter(Boolean).join(' · ')))))); }
    else if (a && a.length > 1) sh.body.append(h('h4', null, t('audioTracks')), h('div', { class: 'dest-list' }, ...Array.from({ length: a.length }, (_x, i) => h('label', { class: 'dest-row' + (a[i].enabled ? ' on' : '') }, h('input', { type: 'radio', name: 'kt-at', checked: a[i].enabled, onchange: () => { for (let k = 0; k < a.length; k++) a[k].enabled = k === i; } }), icon('music'), h('span', { class: 'name', dir: 'auto' }, a[i].label || `${t('audioTrack')} ${localDigits(i + 1)}`), h('small', { class: 'src' }, a[i].language || '')))));
    else sh.body.append(h('p', { class: 'src' }, a ? t('audioOneTrack') : t('audioTracksNote')));
    const vol = h('input', { type: 'range', min: '0', max: String(100 + p.volumeBoost), step: '1', value: String(Math.round(video.volume * boost * 100)), oninput: () => { setVolume(Number(vol.value) / 100); volOut.textContent = `${localDigits(vol.value)}%`; } }) as HTMLInputElement;
    const volOut = h('b', null, `${localDigits(Math.round(video.volume * boost * 100))}%`);
    // The equaliser: ten sliders (−20…+20 dB), a preamp, another player's presets.
    const eqBox = h('div', { class: 'kt-eq' });
    const drawEq = () => { const q = getPrefs(); eqBox.replaceChildren(...EQ_FREQS.map((f, i) => { const r = h('input', { type: 'range', min: '-20', max: '20', step: '0.5', value: String(q.eq[i]), 'aria-label': `${f} Hz`, oninput: (e: Event) => { const eq = [...getPrefs().eq] as PlayerPrefs['eq']; eq[i] = Number((e.target as HTMLInputElement).value); updatePrefs({ eq, eqOn: true, eqPreset: 'custom' }); onSw.checked = true; presetBtn.setValue('custom'); applySound(); } }); return h('label', { class: 'kt-eq-band' }, r, h('small', null, f >= 1000 ? `${localDigits(f / 1000)}k` : localDigits(f))); })); };
    const onSw = h('input', { type: 'checkbox', checked: p.eqOn, onchange: () => { updatePrefs({ eqOn: onSw.checked }); applySound(); } }) as HTMLInputElement;
    const presetNames: [string, string][] = [...Object.keys(EQ_PRESETS).map((k) => [k, t(`eq_${k}` as 'eq_flat')] as [string, string]), ['custom', t('eqCustom')]];
    const presetBtn = pickButton(t('eqPreset'), presetNames, p.eqPreset, (v) => { const pv = presetValues(v); if (pv) { updatePrefs({ ...pv, eqOn: true, eqPreset: v }); onSw.checked = true; pre.value = String(pv.eqPreamp); drawEq(); applySound(); } }, t('close'));
    const pre = h('input', { type: 'range', min: '-20', max: '20', step: '0.5', value: String(p.eqPreamp), oninput: () => { updatePrefs({ eqPreamp: Number(pre.value) }); applySound(); } }) as HTMLInputElement;
    drawEq();
    const sw = (label: string, k: 'normalize' | 'mono', hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', checked: p[k], onchange: (e: Event) => { updatePrefs({ [k]: (e.target as HTMLInputElement).checked }); applySound(); } }));
    const bal = h('input', { type: 'range', min: '-100', max: '100', step: '5', value: String(p.balance), oninput: () => { updatePrefs({ balance: Number(bal.value) }); applySound(); } }) as HTMLInputElement;
    const del = h('input', { type: 'number', min: '0', max: '5', step: '0.05', value: String(p.audioDelay), style: { width: '6em' }, onchange: () => { updatePrefs({ audioDelay: Math.max(0, Math.min(5, Number(del.value) || 0)) }); applySound(); } }) as HTMLInputElement;
    sh.body.append(h('label', { class: 'field' }, h('span', { class: 'row' }, h('span', null, t('volume')), volOut), vol),
      h('h4', null, t('equalizer')), h('label', { class: 'row switch-row' }, h('span', null, t('eqOn')), onSw), h('div', { class: 'row' }, h('span', null, t('eqPreset')), presetBtn), h('label', { class: 'field' }, h('span', null, t('eqPreamp')), pre), eqBox,
      sw(t('normalizeAudio'), 'normalize', t('normalizeAudioHint')), sw(t('monoAudio'), 'mono'),
      h('label', { class: 'field' }, h('span', null, t('audioBalance')), bal),
      h('div', { class: 'row' }, h('span', null, t('audioDelay'), h('small', { class: 'src' }, t('audioDelayHint'))), del));
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { const p0 = getPrefs(); const was = { eqOn: p0.eqOn, eq: [...p0.eq] as typeof p0.eq, eqPreamp: p0.eqPreamp, eqPreset: p0.eqPreset, normalize: p0.normalize, mono: p0.mono, balance: p0.balance, audioDelay: p0.audioDelay }; const flat = () => { updatePrefs({ eqOn: false, eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], eqPreamp: 0, eqPreset: 'flat', normalize: false, mono: false, balance: 0, audioDelay: 0 }); applySound(); }; flat(); sh.close(); offerUndo(t('soundReset'), () => { updatePrefs({ ...was, eq: [...was.eq] as typeof was.eq }); applySound(); }, flat, { scope: 'player' }); } }, t('reset')));
  }

  // ---- picture sheet: rotation, mirroring, crop, zoom, filters and their presets
  function videoSheet() {
    const sh = openSheet(t('videoSection'), t('close'));
    const chips = <T extends string | number>(items: [T, string][], cur: () => T, set: (v: T) => void) => { const box = h('div', { class: 'chips' }); const draw = () => box.replaceChildren(...items.map(([v, l]) => h('button', { type: 'button', class: 'chip small' + (cur() === v ? ' on' : ''), onclick: () => { set(v); draw(); } }, l))); draw(); return box; };
    const zoomR = h('input', { type: 'range', min: '100', max: '400', step: '5', value: String(Math.round(zoom * 100)), oninput: () => { zoom = Number(zoomR.value) / 100; applyTransform(); } }) as HTMLInputElement;
    const sliders = h('div');
    const drawSliders = () => { const f = getPrefs().filters; const s = (label: string, k: keyof PlayerPrefs['filters'], min: number, max: number) => { const out = h('b', null, localDigits(f[k])); return h('label', { class: 'field' }, h('span', { class: 'row' }, h('span', null, label), out), h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(f[k]), oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); updatePrefs({ filters: { ...getPrefs().filters, [k]: v } }); out.textContent = localDigits(v); applyFilters(); } })); };
      sliders.replaceChildren(s(t('filterBrightness'), 'brightness', 30, 200), s(t('filterContrast'), 'contrast', 30, 200), s(t('filterSaturation'), 'saturation', 0, 300), s(t('filterHue'), 'hue', -180, 180), s(t('filterGamma'), 'gamma', 30, 300), s(t('filterSharpness'), 'sharpness', 0, 100), s(t('filterTemperature'), 'temperature', -100, 100)); };
    drawSliders();
    const presetItems: [string, string][] = [['', t('filterNone')], ...Object.keys(FILTER_PRESETS).map((k) => [k, t(`fx_${k}` as 'fx_vivid')] as [string, string])];
    sh.body.append(
      h('h4', null, t('rotation')), chips<number>([[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']].map(([v, l]) => [v as number, localDigits(l as string)]), () => rotate, (v) => { rotate = v as 0; applyTransform(); }),
      h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip small' + (flipH ? ' on' : ''), onclick: (e: Event) => { flipH = !flipH; (e.currentTarget as HTMLElement).classList.toggle('on', flipH); applyTransform(); } }, t('flipH')), h('button', { type: 'button', class: 'chip small' + (flipV ? ' on' : ''), onclick: (e: Event) => { flipV = !flipV; (e.currentTarget as HTMLElement).classList.toggle('on', flipV); applyTransform(); } }, t('flipV'))),
      h('h4', null, t('aspectRatio')), chips<PlayerPrefs['aspect']>(ASPECTS.map((a) => [a, aspectName(a)]), () => aspect, (v) => { aspect = v; applyAspect(); remember(key, { aspect }); }),
      h('h4', null, t('cropTo')), chips<string>(CROPS.map((c) => [c, c ? localDigits(c) : t('cropOff')]), () => crop, (v) => { crop = v; applyTransform(); }),
      h('label', { class: 'field' }, h('span', null, t('zoomLevel')), zoomR),
      h('h4', null, t('filterPresets')), chips<string>(presetItems, () => getPrefs().filterPreset, (v) => { updatePrefs({ filterPreset: v }); applyFilters(); }),
      h('h4', null, t('videoFilters')), sliders);
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { const p0 = getPrefs(); const was = { filters: { ...p0.filters }, filterPreset: p0.filterPreset, brightness, rotate, flipH, flipV, crop, zoom, panX, panY }; const plain = () => { updatePrefs({ filters: { ...DEFAULT_FILTERS }, filterPreset: '' }); brightness = 1; rotate = 0; flipH = flipV = false; crop = ''; zoom = 1; panX = panY = 0; applyFilters(); applyTransform(); }; plain(); sh.close();
      offerUndo(t('pictureReset'), () => { updatePrefs({ filters: { ...was.filters }, filterPreset: was.filterPreset }); ({ brightness, rotate, flipH, flipV, crop, zoom, panX, panY } = was); applyFilters(); applyTransform(); }, plain, { scope: 'player' }); } }, t('reset')));
  }

  // ---- speed, bookmarks, jump, playlist, more
  function speedSheet() {
    const sh = openSheet(t('speed'), t('close')); const p = getPrefs(); const out = h('b', { class: 'speed-out' }, `${localDigits(speed)}×`);
    const range = h('input', { type: 'range', min: '0.25', max: '4', step: '0.05', value: String(speed), oninput: () => { setSpeed(Number(range.value)); out.textContent = `${localDigits(speed)}×`; } }) as HTMLInputElement;
    const step = (d: number) => { setSpeed(speed + d); range.value = String(speed); out.textContent = `${localDigits(speed)}×`; };
    sh.body.append(h('div', { class: 'chips' }, ...p.speedPresets.map((v) => h('button', { type: 'button', class: 'chip' + (v === speed ? ' on' : ''), onclick: () => { setSpeed(v); sh.close(); } }, `${localDigits(v)}×`))),
      h('div', { class: 'score-row' }, iconButton('minus', '−0.05', () => step(-0.05)), range, iconButton('plus', '+0.05', () => step(0.05)), out),
      h('label', { class: 'row switch-row' }, h('span', null, t('pitchCorrection')), h('input', { type: 'checkbox', checked: p.pitchCorrection, onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; updatePrefs({ pitchCorrection: on }); video.preservesPitch = on; } })));
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { updatePrefs({ defaultSpeed: speed }); toast(t('speedDefaultSet', { s: localDigits(speed) })); } }, t('speedMakeDefault')));
  }
  function addBookmark() { const tm = video.currentTime; marks = [...marks.filter((m) => Math.abs(m.t - tm) > 1), { t: tm, label: fmtTime(tm) }].sort((a, b) => a.t - b.t); remember(key, { marks }); drawMarks(); flashText(`🔖 ${fmtTime(tm)}`); }
  function bookmarksSheet() {
    const sh = openSheet(t('bookmarks'), t('close')); const list = h('div', { class: 'dest-list' });
    const draw = () => list.replaceChildren(...(marks.length ? marks.map((m, i) => h('div', { class: 'dest-row' }, h('button', { type: 'button', class: 'grow plain', onclick: () => { seekTo(m.t); sh.close(); } }, h('span', { class: 'ep-num' }, localDigits(i + 1)), h('span', { class: 'name', dir: 'auto' }, m.label), h('small', { class: 'src' }, fmtTime(m.t))),
      iconButton('pen', t('rename'), () => { const v = prompt(t('rename'), m.label); if (v !== null) { m.label = v.trim() || fmtTime(m.t); remember(key, { marks }); draw(); drawMarks(); } }), iconButton('trash', t('delete'), () => { const was = [...marks]; const put = (l: Bookmark[]) => { marks = [...l]; remember(key, { marks }); draw(); drawMarks(); }; const left = marks.filter((x) => x !== m); put(left); offerUndo(t('bookmarkRemoved', { t: m.label }), () => put(was), () => put(left), { scope: 'player' }); }))) : [h('p', { class: 'src' }, t('bookmarksNone'))]));
    draw(); sh.body.append(list); sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { addBookmark(); draw(); } }, icon('bookmarkAdd'), t('bookmarkHere', { t: fmtTime(video.currentTime) })));
  }
  function jumpSheet() {
    const sh = openSheet(t('jumpToTime'), t('close')); const input = h('input', { type: 'text', dir: 'ltr', inputmode: 'numeric', placeholder: '1:23:45', value: fmtTime(video.currentTime).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) }) as HTMLInputElement;
    const go = () => { const s = parseTime(input.value); if (s === null || !(s >= 0)) { toast(t('jumpBad'), 'error'); return; } seekTo(s); sh.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    sh.body.append(h('p', { class: 'src' }, t('jumpHint', { d: fmtTime(video.duration) })), input); sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: go }, t('jumpGo'))); setTimeout(() => input.select(), 50);
  }
  function playlistSheet() {
    const list = src.playlist ?? []; const sh = openSheet(t('playlist'), t('close'));
    sh.body.append(h('div', { class: 'dest-list' }, ...list.map((it, i) => { const seen = memoryOf(it.localPath ?? it.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, 'stream:')); return h('button', { type: 'button', class: 'dest-row' + (it.url === src.url ? ' on' : ''), onclick: () => { sh.close(); if (it.url !== src.url) playAt(it); } }, h('span', { class: 'ep-num' }, localDigits(i + 1)), h('span', { class: 'name grow', dir: 'auto' }, it.name), seen?.watched ? icon('check') : seen?.pos && seen.duration ? h('small', { class: 'src' }, `${localDigits(Math.round((seen.pos / seen.duration) * 100))}%`) : null); })));
  }
  const repeatName = () => (repeat === 'one' ? t('repeatOne') : repeat === 'all' ? t('repeatAll') : t('repeatOff'));
  // ---- the other files of a torrent (another app's picker): when the file chosen for an episode was the wrong one, any
  // video of the release played instead — it is fetched first, the one left behind stops downloading.
  function batchFiles(): Task['files'] {
    const tk = src.task; if (!tk || tk.kind !== 'torrent') return [];
    return tk.files.filter((f) => VIDEO_EXT.test(f.path));
  }
  function batchSheet() {
    const tk0 = src.task; if (!tk0) return; const sh = openSheet(t('batchFiles'), t('close'));
    sh.body.append(h('p', { class: 'hint' }, t('batchFilesHint')));
    const rows = h('div', { class: 'dest-list' });
    void Promise.all([import('../views/pickFiles'), import('../engine').then((E) => E.getEngine().list()).catch(() => [] as Task[])]).then(([{ guess }, ts]) => {
      const tk = ts.find((x) => x.id === tk0.id) ?? tk0; const files = tk.files.filter((f) => VIDEO_EXT.test(f.path));
      const g = new Map(guess({ name: tk.name, files: files.map((f) => ({ index: f.index, path: f.path, size: f.size })) } as never).map((x) => [x.index, x]));
      const ordered = [...files].sort((a, b) => (g.get(a.index)?.episode ?? 1e9) - (g.get(b.index)?.episode ?? 1e9) || a.path.localeCompare(b.path, undefined, { numeric: true }));
      rows.replaceChildren(...ordered.map((f) => { const x = g.get(f.index); const cur = f.index === src.fileIndex; const done = f.size > 0 && f.done >= f.size;
        const tags = [x?.episode !== undefined ? t('episodeN', { n: localDigits(x.episode) }) : '', x?.extra ? t('pickExtra') : '', formatBytes(f.size), done ? t('fileFinished') : f.done ? `${Math.floor((f.done / f.size) * 100)}%` : ''].filter(Boolean).join(' · ');
        return h('button', { type: 'button', class: 'dest-row' + (cur ? ' on' : ''), 'aria-current': cur ? 'true' : undefined, onclick: () => { sh.close(); if (!cur) void switchTo(f.index); } }, icon(cur ? 'play' : 'film'), h('span', { class: 'grow' }, h('span', { dir: 'auto', class: 'pick-name' }, f.path.split('/').pop()), h('small', { class: 'src' }, tags)));
      }));
    });
    sh.body.append(rows);
  }
  async function switchTo(index: number) {
    const tk = src.task; if (!tk) return; const { getEngine } = await import('../engine'); const eng = getEngine();
    const live = (await eng.list().catch(() => [] as Task[])).find((x) => x.id === tk.id) ?? tk;
    if (eng.setFiles) await eng.setFiles(live.id, live.files.map((f) => (f.index === index ? 2 : f.priority === 2 && f.done < f.size ? 0 : f.priority) as 0 | 1 | 2)).catch(() => undefined);
    const fresh = (await eng.list().catch(() => [] as Task[])).find((x) => x.id === tk.id) ?? live;
    close(); const { playTaskFile } = await import('../views/player'); await playTaskFile({ ...fresh, files: fresh.files.map((f) => (f.index === index ? { ...f, priority: 2 as const } : f)) }, index);
  }
  // ---- another player's tools: every button of its legend, those chosen on the bar (in their order), all in the grid
  type Tool = { id: string; icon: string; label: string; run: () => void; text?: string; on?: () => boolean; show?: () => boolean };
  const TOOLS: Tool[] = [
    { id: 'chapters', icon: 'chapters', label: t('toolChaptersBookmarks'), run: () => (chapters.length ? chaptersSheet() : bookmarksSheet()) },
    { id: 'speed', icon: 'gauge', label: t('playbackSpeed'), run: () => speedSheet() },
    { id: 'decoder', icon: 'chip', label: t('toolDecoder'), run: () => decoderSheet() },
    { id: 'rotation', icon: 'screenRotate', label: t('toolScreenRotation'), run: () => cycleOrientation() },
    { id: 'frames', icon: 'aperture', label: t('toolFrames'), run: () => toggleFramePad(!(framePad && padMode === 'frames')), on: () => !!framePad && padMode === 'frames' },
    { id: 'zoom', icon: 'zoomIn', label: t('toolZoom'), run: () => zoomSheet() },
    { id: 'pip', icon: 'mini', label: t('pip'), run: () => void pip(), show: () => nativePip() || ('pictureInPictureEnabled' in document && document.pictureInPictureEnabled && !mpv) },
    { id: 'aspect', icon: 'aspect', label: t('toolAspect'), run: () => cycleAspect() },
    { id: 'lock', icon: 'lock', label: t('lockScreen'), run: () => lock(true) },
    { id: 'audio', icon: 'music', label: t('audioTracks'), run: () => audioSheet() },
    { id: 'subs', icon: 'subtitles', label: t('navSubs'), run: () => void subsSheet() },
    { id: 'chapter', icon: 'bookmark', label: t('toolCurrentChapter'), run: () => { const c = chapters.find((x) => video.currentTime >= x.start && video.currentTime < x.end); if (c) flashText(c.title || fmtTime(c.start), true); if (chapters.length) chaptersSheet(); else flashText(t('noChapters')); } },
    { id: 'repeat', icon: 'repeat', label: t('repeatMode'), run: () => { repeat = repeat === 'off' ? 'one' : repeat === 'one' ? 'all' : 'off'; updatePrefs({ repeat }); flashText(repeatName()); drawTools(); }, on: () => repeat !== 'off' },
    { id: 'shuffle', icon: 'shuffle', label: t('toolShuffle'), run: () => { updatePrefs({ shuffle: !getPrefs().shuffle }); flashText(getPrefs().shuffle ? t('shuffleOn') : t('shuffleOff')); drawTools(); }, on: () => getPrefs().shuffle },
    { id: 'flipH', icon: 'flipH', label: t('toolFlipH'), run: () => { flipH = !flipH; applyTransform(); drawTools(); }, on: () => flipH },
    { id: 'flipV', icon: 'flipV', label: t('toolFlipV'), run: () => { flipV = !flipV; applyTransform(); drawTools(); }, on: () => flipV },
    { id: 'ab', icon: '', text: 'AB', label: t('toolAbLoop'), run: () => abPress(), on: () => abA !== null && abB !== null },
    { id: 'skip', icon: 'skipFwd', label: t('toolCustomSkip'), run: () => seekBy(getPrefs().skipAmount) },
    { id: 'background', icon: 'headphones', label: t('backgroundPlay'), run: () => { updatePrefs({ backgroundPlay: !getPrefs().backgroundPlay }); flashText(getPrefs().backgroundPlay ? t('backgroundOn') : t('backgroundOff')); drawTools(); }, on: () => getPrefs().backgroundPlay },
    { id: 'ambient', icon: 'ambience', label: t('ambientMode'), run: () => { updatePrefs({ ambient: !getPrefs().ambient }); ambientTick(); drawTools(); }, on: () => getPrefs().ambient },
    { id: 'sleep', icon: 'timer', label: t('sleepTimer'), run: () => sleepSheet(), on: () => !!sleepAt },
    { id: 'quality', icon: 'hq', label: t('toolQuality'), run: () => qualitySheet() },
    { id: 'cut', icon: 'scissors', label: t('toolCut'), run: () => void cutSheet() },
    { id: 'shot', icon: 'camera', label: t('screenshot'), run: () => toggleFramePad(!(framePad && padMode === 'shot'), 'shot'), on: () => !!framePad && padMode === 'shot' },
    { id: 'capture', icon: 'grid', label: t('capTool'), run: () => void captureSheet() },
    { id: 'bookmark', icon: 'bookmarkAdd', label: t('addBookmark'), run: () => addBookmark() },
    { id: 'jump', icon: 'clock', label: t('jumpToTime'), run: () => jumpSheet() },
    { id: 'info', icon: 'info', label: t('mediaInfo'), run: () => infoSheet() },
    { id: 'stats', icon: 'chart', label: t('statsOverlay'), run: () => toggleStats(), on: () => !!statsBox },
    { id: 'copyTime', icon: 'copy', label: t('copyTime'), run: () => { const at = fmtTime(video.currentTime); void navigator.clipboard?.writeText(`${src.name} — ${at}`).then(() => flashText(t('copiedTime', { t: at }))); } },
    { id: 'keys', icon: 'keyboard', label: t('shortcutsTitle'), run: () => shortcutsSheet(), show: () => nativePlatformIs('desktop') || nativePlatformIs('web') },
  ];
  const toolsHere = () => TOOLS.filter((x) => !x.show || x.show());
  function toolButton(x: Tool, withLabel = false): HTMLElement {
    // (The bar's own speed, A/B, aspect and skip buttons kept: their labels follow what they set.)
    if (!withLabel && x.id === 'speed') return speedBtn; if (!withLabel && x.id === 'ab') return abBtn; if (!withLabel && x.id === 'aspect') return aspectBtn; if (!withLabel && x.id === 'skip') return skipBtn;
    const b = h('button', { type: 'button', class: (withLabel ? 'kt-tool' : 'icon-btn') + (x.on?.() ? ' on' : ''), 'data-tool': x.id, title: x.label, 'aria-label': x.label, 'aria-pressed': x.on ? String(!!x.on()) : null, onclick: () => x.run() }, x.text ? h('b', { class: 'kt-tool-text' }, x.text) : icon(x.icon), withLabel ? h('span', null, x.label) : null);
    // (The camera held: the frame saved at once, with the pad's remembered choices.)
    if (x.id === 'shot' && !withLabel) onLongPress(b, () => void saveFrame());
    return b;
  }
  function drawTools() {
    const P2 = getPrefs(); const portrait = window.innerHeight > window.innerWidth; const ids = [...P2.bar, ...(portrait ? (P2.portraitTools ?? []) : [])];
    toolBox.replaceChildren(...ids.map((id) => toolsHere().find((x) => x.id === id)).filter((x): x is Tool => !!x).map((x) => toolButton(x)));
    topToolBox.replaceChildren(...(P2.topTools ?? []).map((id) => toolsHere().find((x) => x.id === id)).filter((x): x is Tool => !!x).map((x) => toolButton(x)));
    // (No sideways scroller in the bar: the tools that do not fit in the line are left to the tools grid, never half shown.)
    // (The strip — tools, grid, full screen — is one line: beside the transport buttons in a short landscape screen, else a line of its own.)
    if (root.isConnected) for (let n = 0; n < 24 && toolBox.lastElementChild; n++) {
      const strip = [...toolBox.children, gridBtn, fsBtn]; const ts = strip.map((c) => c.getBoundingClientRect().top); const lo = Math.min(...ts), hi = Math.max(...ts);
      const rr = toolBox.parentElement!.getBoundingClientRect(); const out = strip.some((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && (r.right > rr.right + 0.5 || r.left < rr.left - 0.5); });
      if (!out && hi - lo <= 8 && (window.innerHeight >= 420 || Math.abs(lockBtn.getBoundingClientRect().top - lo) <= 8)) break;
      toolBox.lastElementChild.remove();
    }
    root.classList.toggle('seek-below', !!P2.seekBelowButtons); root.classList.toggle('glass', !!P2.glassControls); root.classList.toggle('reduce-motion', !!P2.reduceMotion); root.classList.toggle('always-dark', P2.alwaysDark !== false);
  }
  listen(window, 'resize', drawTools); requestAnimationFrame(() => { if (!playerGone) drawTools(); });
  // (The subtitles lifted over the control bar by its real height, whatever the layout gives it.)
  const barRo = new ResizeObserver(() => { root.style.setProperty('--kt-bottom-h', `${bottom.getBoundingClientRect().height}px`); }); barRo.observe(bottom);
  /** The grid of every tool, as another player's legend shows them; and the bar's layout, chosen there. */
  function toolsSheet() {
    const sh = openSheet(t('playerTools'), t('close'));
    sh.body.append(h('div', { class: 'kt-tool-grid' }, ...toolsHere().map((x) => { const b = toolButton(x, true); b.addEventListener('click', () => sh.close()); return b; })),
      h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); layoutSheet(); } }, icon('layout'), t('playerLayout'))));
  }
  /** The player's buttons where the reader wants them: each tool on the bottom bar, the top bar or neither, in the
   *  order chosen (the grid of every tool stays a tap away). */
  function layoutSheet() {
    const sh = openSheet(t('playerLayout'), t('close')); const list = h('div', { class: 'dest-list kt-layout' });
    type Place = 'bar' | 'topTools';
    const lists = () => ({ bar: [...getPrefs().bar], topTools: [...(getPrefs().topTools ?? [])] });
    const placeOf = (id: string): Place | null => { const l = lists(); return l.bar.includes(id) ? 'bar' : l.topTools.includes(id) ? 'topTools' : null; };
    const save = (l: { bar: string[]; topTools: string[] }) => { updatePrefs({ bar: l.bar, topTools: l.topTools }); draw(); drawTools(); };
    const draw = () => { const l = lists(); const here = toolsHere(); const by = (ids: string[]) => ids.map((id) => here.find((x) => x.id === id)).filter((x): x is Tool => !!x);
      const all = [...by(l.bar), ...by(l.topTools), ...here.filter((x) => !l.bar.includes(x.id) && !l.topTools.includes(x.id))];
      list.replaceChildren(...all.map((x) => { const pl = placeOf(x.id); const arr = pl ? l[pl] : []; const i = arr.indexOf(x.id);
        const move = (d: number) => { const j = i + d; if (!pl || j < 0 || j >= arr.length) return; const n = [...arr]; [n[i], n[j]] = [n[j], n[i]]; save({ ...l, [pl]: n }); };
        const setPlace = (to: Place | null) => { const n = { bar: l.bar.filter((y) => y !== x.id), topTools: l.topTools.filter((y) => y !== x.id) }; if (to) n[to].push(x.id); save(n); };
        const seg = (to: Place, label: string) => h('button', { type: 'button', class: 'chip small' + (pl === to ? ' on' : ''), 'aria-pressed': String(pl === to), onclick: () => setPlace(pl === to ? null : to) }, label);
        return h('div', { class: 'dest-row' + (pl ? ' on' : '') },
          x.text ? h('b', { class: 'kt-tool-text' }, x.text) : icon(x.icon), h('span', { class: 'grow', dir: 'auto' }, x.label),
          h('span', { class: 'kt-place' }, seg('bar', t('layoutBottom')), seg('topTools', t('layoutTop'))),
          pl ? iconButton('arrowUp', t('moveUp'), () => move(-1)) : null, pl ? iconButton('arrowDown', t('moveDown'), () => move(1)) : null); })); };
    draw(); sh.body.prepend(h('p', { class: 'hint' }, t('playerLayoutHint2'))); sh.body.append(list);
    sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { const p0 = getPrefs(); const was = { bar: [...p0.bar], topTools: [...(p0.topTools ?? [])] }; const dflt = () => { updatePrefs({ bar: [...DEFAULT_PREFS.bar], topTools: [...(DEFAULT_PREFS.topTools ?? [])] }); draw(); drawTools(); }; dflt(); offerUndo(t('layoutReset'), () => { updatePrefs({ bar: [...was.bar], topTools: [...was.topTools] }); draw(); drawTools(); }, dflt, { scope: 'player' }); } }, t('reset')));
  }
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
    stopRepeat(); framePad?.remove(); framePad = null; if (padPaint) video.removeEventListener('seeked', padPaint); padPaint = null; drawTools(); if (!on) return;
    padMode = mode; video.pause(); const rate = () => fps || 30;
    const info = h('button', { type: 'button', class: 'kt-fp-info', dir: 'ltr', title: t('toolFrames'), onclick: () => frameSheet() });
    const paint = () => { info.textContent = `${fmtTime(video.currentTime)}.${String(Math.floor((video.currentTime % 1) * 1000)).padStart(3, '0')} · ${t('frameShort')} ${localDigits(Math.round(video.currentTime * rate()))}`; };
    const step = (n: number) => { video.pause(); if (mpv && Math.abs(n) === 1) { mpv.command(n > 0 ? 'frame-step' : 'frame-back-step'); window.setTimeout(paint, 250); return; } seekTo(Math.max(0, video.currentTime + n / rate())); window.setTimeout(paint, 200); };
    const btn = (ic: string, label: string, fn: () => void, text?: string) => { const b = h('button', { type: 'button', class: 'kt-fp-btn', 'aria-label': label, title: label, onclick: (e: Event) => { e.stopPropagation(); fn(); } }, text ? h('b', null, text) : icon(ic)); return b; };
    if (mode === 'shot') {
      // (Held: a step at once, then on and on until let go; a key's Enter or Space is a single step.)
      const held = (ic: string, label: string, fn: () => void, text?: string) => { const b = h('button', { type: 'button', class: 'kt-fp-btn', 'aria-label': label, title: label, onclick: (e: MouseEvent) => { e.stopPropagation(); if (!e.detail) fn(); } }, text ? h('b', null, text) : icon(ic));
        b.addEventListener('pointerdown', (e) => { e.stopPropagation(); stopRepeat(); fn(); repeatTimer = window.setTimeout(() => { repeatTimer = window.setInterval(fn, 110); }, 420); });
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(ev, stopRepeat); return b; };
      const secStep = (d: number) => { video.pause(); seekTo(Math.max(0, video.currentTime + d)); window.setTimeout(paint, 200); };
      const subsSw = h('input', { type: 'checkbox', checked: getPrefs().frameSubs === true, 'aria-label': t('frameSubsSwitch'), onchange: () => updatePrefs({ frameSubs: subsSw.checked }) }) as HTMLInputElement;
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
          h('button', { type: 'button', class: 'btn tonal small', onclick: (e: Event) => { e.stopPropagation(); const at = video.currentTime; toggleFramePad(false); void cutSheet(at); } }, icon('scissors'), h('span', null, t('frameClipHere')))),
        // (Many at once — the episode's main scenes as pictures, a grid, GIFs: Capture, the single picture's neighbour.)
        h('button', { type: 'button', class: 'btn tonal small kt-fp-capture', onclick: (e: Event) => { e.stopPropagation(); toggleFramePad(false); void captureSheet(); } }, icon('grid'), h('span', null, t('capTitle'))),
        h('small', { class: 'kt-fp-hint' }, t('frameQuickHint')));
      root.append(framePad); paint(); padPaint = paint; video.addEventListener('seeked', paint); drawTools(); return;
    }
    const back = btn('rewind', t('frameBack'), () => step(-1)); const fwd = btn('fastForward', t('frameForward'), () => step(1));
    onLongPress(back, () => step(-10)); onLongPress(fwd, () => step(10));
    // (Saved frames with the subtitles on them — in their own fonts — or the picture alone: off unless turned on here.)
    const subsBtn = btn('subtitles', t('frameWithSubs'), () => { const on = !(getPrefs().frameSubs === true); updatePrefs({ frameSubs: on }); subsBtn.classList.toggle('on', on); subsBtn.setAttribute('aria-pressed', String(on)); flashText(on ? t('frameSubsOn') : t('frameSubsOff')); });
    subsBtn.classList.toggle('on', getPrefs().frameSubs === true); subsBtn.setAttribute('aria-pressed', String(getPrefs().frameSubs === true));
    framePad = h('div', { class: 'kt-framepad', onpointerdown: (e: Event) => e.stopPropagation(), onclick: (e: Event) => e.stopPropagation() },
      info,
      h('div', { class: 'kt-fp-row' }, back, btn('camera', t('frameSave'), () => void saveFrame()), fwd, subsBtn, btn('close', t('close'), () => toggleFramePad(false))),
      h('div', { class: 'kt-fp-row' },
        btn('', t('framePointA'), () => { abA = video.currentTime; flashText(`A ${fmtTime(abA)}`); drawMarks(); }, 'A'),
        btn('close', t('toolAbLoop'), () => { abA = null; abB = null; abBtn.classList.remove('on'); drawMarks(); flashText(t('toolAbLoop') + ' ✕'); }),
        btn('', t('framePointB'), () => { abB = Math.max((abA ?? 0) + 0.04, video.currentTime); flashText(`B ${fmtTime(abB)}`); abBtn.classList.add('on'); drawMarks(); }, 'B'),
        btn('scissors', t('toolCut'), () => void cutSheet())));
    root.append(framePad); paint(); padPaint = paint; video.addEventListener('seeked', paint); drawTools();
  }
  function frameSheet() {
    video.pause(); const sh = openSheet(t('toolFrames'), t('close')); const rate = () => fps || 30;
    const info = h('p', { class: 'kt-frame-info', dir: 'ltr' }); const paint = () => { info.textContent = `${fmtTime(video.currentTime)}.${String(Math.floor((video.currentTime % 1) * 1000)).padStart(3, '0')} · ${t('frameShort')} ${localDigits(Math.round(video.currentTime * rate()))} · ${localDigits(Math.round(rate() * 100) / 100)} fps`; };
    const step = (n: number) => { if (mpv && Math.abs(n) === 1) { mpv.command(n > 0 ? 'frame-step' : 'frame-back-step'); window.setTimeout(paint, 250); return; } seekTo(Math.max(0, video.currentTime + n / rate())); window.setTimeout(paint, 200); };
    const b = (label: string, fn: () => void, cls = 'chip') => h('button', { type: 'button', class: cls, onclick: fn }, label);
    sh.body.append(info, h('div', { class: 'kt-frame-row', dir: 'ltr' }, b('−10', () => step(-10)), b('−1', () => step(-1)), b('+1', () => step(1)), b('+10', () => step(10))),
      h('div', { class: 'row-actions wrap' },
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => void saveFrame() }, icon('camera'), t('frameSave')),
        h('label', { class: 'row switch-row' }, h('span', null, t('frameWithSubs')), h('input', { type: 'checkbox', checked: getPrefs().frameSubs === true, onchange: (e: Event) => updatePrefs({ frameSubs: (e.target as HTMLInputElement).checked }) })),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { abA = video.currentTime; flashText(`A ${fmtTime(abA)}`); drawMarks(); } }, t('framePointA')),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { abB = Math.max((abA ?? 0) + 0.04, video.currentTime); flashText(`B ${fmtTime(abB)}`); abBtn.classList.add('on'); drawMarks(); } }, t('framePointB')),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void cutSheet(); } }, icon('scissors'), t('toolCut'))));
    paint(); video.addEventListener('seeked', paint);
  }
  /** The decoder (mpv): hardware, hardware with copying, software — the file opened again at the same place. */
  function decoderSheet() {
    const sh = openSheet(t('toolDecoder'), t('close'));
    if (!mpv) { sh.body.append(h('p', { class: 'hint' }, t('decoderWebOnly'))); return; }
    const now = h('small', { class: 'src' }); void (ktPluginMpvGet('hwdec-current')).then((v) => { now.textContent = `${t('decoderNow')}: ${v && v !== 'no' ? v : t('decoderSoftware')}`; });
    const choose = (v: PlayerPrefs['hwdec']) => { updatePrefs({ hwdec: v }); const ex = mpvExtra(getPrefs()); mpv.set('vo', ex.vo); mpv.set('hwdec', ex.hwdec); sh.close(); flashText(v === 'sw' ? t('decoderSoftware') : v === 'direct' ? t('decoderDirect') : t('decoderHw')); };
    sh.body.append(now, h('div', { class: 'dest-list' }, ...([['hw', t('decoderHw'), t('decoderHwHint')], ['direct', t('decoderDirect'), t('decoderDirectHint')], ['sw', t('decoderSoftware'), t('decoderSoftwareHint')]] as [PlayerPrefs['hwdec'], string, string][]).map(([v, l, d]) => h('button', { type: 'button', class: 'dest-row' + (getPrefs().hwdec === v ? ' on' : ''), onclick: () => choose(v) }, icon('chip'), h('span', { class: 'grow' }, h('span', null, l), h('small', { class: 'src', style: { display: 'block' } }, d))))));
  }
  const ktPluginMpvGet = async (name: string): Promise<string | null> => { const { ktPlugin } = await import('../native'); const kp = ktPlugin() as unknown as { mpvGet?(o: { name: string }): Promise<{ value: string | null }> } | null; try { return (await kp?.mpvGet?.({ name }))?.value ?? null; } catch { return null; } };
  /** The screen's turn: as the phone is held, landscape, portrait — kept locked so. */
  function cycleOrientation() {
    const next = orientLock === 'any' ? 'landscape' : orientLock === 'landscape' ? 'portrait' : 'any'; orientLock = next;
    void turnScreen(next === 'any' ? 'auto' : next).catch(() => toast(t('rotationUnavailable'), 'error'));
    flashText(next === 'any' ? t('orientationAuto') : next === 'landscape' ? t('orientationLandscape') : t('orientationPortrait'));
  }

  let orientLock: 'any' | 'landscape' | 'portrait' = 'any';
  /** The picture's zoom (and its pan put back). */
  function zoomSheet() {
    const sh = openSheet(t('toolZoom'), t('close')); const out = h('b', null, `${localDigits(Math.round(zoom * 100))}%`);
    const r = h('input', { type: 'range', min: '50', max: '400', step: '5', value: String(Math.round(zoom * 100)), oninput: () => { zoom = Number(r.value) / 100; out.textContent = `${localDigits(Math.round(zoom * 100))}%`; applyTransform(); } }) as HTMLInputElement;
    sh.body.append(h('div', { class: 'row' }, h('span', null, t('toolZoom')), out), r, h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn text small', onclick: () => { zoom = 1; panX = panY = 0; r.value = '100'; out.textContent = `${localDigits(100)}%`; applyTransform(); } }, t('reset'))));
  }
  /** The stream's qualities (an online stream's variants, as mpv lists them), or that there is only one. */
  function qualitySheet() {
    const sh = openSheet(t('toolQuality'), t('close'));
    const vids = mpv ? mpv.tracks().filter((x) => x.type === 'video') : [];
    if (vids.length < 2) { sh.body.append(h('p', { class: 'hint' }, video.videoHeight ? t('qualityOnly', { q: `${localDigits(video.videoWidth)}×${localDigits(video.videoHeight)}` }) : t('qualityOnlyUnknown'))); return; }
    sh.body.append(h('div', { class: 'dest-list' }, ...vids.map((x) => h('button', { type: 'button', class: 'dest-row' + (x.selected ? ' on' : ''), onclick: () => { mpv!.set('vid', x.id); sh.close(); } }, icon('hq'), h('span', { class: 'grow' }, x.title || `#${x.id}`), h('small', { class: 'src' }, (x.codec ?? '').toUpperCase())))));
  }
  // ---- stats for nerds: the picture, the decoder, frames dropped, the buffer ahead (mpv's own numbers with mpv)
  let statsBox: HTMLElement | null = null; let statsTimer = 0;
  function toggleStats() {
    if (statsBox) { statsBox.remove(); statsBox = null; window.clearInterval(statsTimer); drawTools(); return; }
    statsBox = h('pre', { class: 'kt-stats', dir: 'ltr' }); root.append(statsBox); drawTools();
    const tick = async () => {
      if (!statsBox) return; const lines: string[] = [];
      lines.push(`${video.videoWidth}×${video.videoHeight}  ${fps ? `${Math.round(fps * 100) / 100} fps` : ''}  ×${video.playbackRate}`);
      let ahead = 0; for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 0.1) ahead = Math.max(ahead, video.buffered.end(i) - video.currentTime);
      lines.push(`${t('statsBuffered')}: ${ahead.toFixed(1)} s`);
      if (mpv) { const g = async (n: string) => (await ktPluginMpvGet(n)) ?? '–';
        const [vc, hw, vf, drop, vbr, ac, abr] = await Promise.all(['video-codec', 'hwdec-current', 'estimated-vf-fps', 'frame-drop-count', 'video-bitrate', 'audio-codec-name', 'audio-bitrate'].map(g));
        lines.push(`video: ${vc}`, `hwdec: ${hw}  out fps: ${vf === '–' ? '–' : Number(vf).toFixed(2)}  dropped: ${drop}`, `bitrate: ${vbr === '–' ? '–' : `${Math.round(Number(vbr) / 1000)} kb/s`}`, `audio: ${ac}  ${abr === '–' ? '' : `${Math.round(Number(abr) / 1000)} kb/s`}`, 'engine: mpv');
      } else { const q = (video as HTMLVideoElement & { getVideoPlaybackQuality?(): { totalVideoFrames: number; droppedVideoFrames: number } }).getVideoPlaybackQuality?.(); if (q) lines.push(`frames: ${q.totalVideoFrames}  dropped: ${q.droppedVideoFrames}`); lines.push(`engine: ${beside ? 'web + ffmpeg sound' : 'web'}`); }
      if (statsBox) statsBox.textContent = lines.join('\n');
    };
    void tick(); statsTimer = window.setInterval(() => void tick(), 1000);
  }
  /** The keys, as a list (a computer's keyboard). */
  function shortcutsSheet() {
    const sh = openSheet(t('shortcutsTitle'), t('close'));
    const keys: [string, string][] = [['Space / K', t('play') + ' / ' + t('pause')], ['← →', t('scSeek')], ['↑ ↓', t('scVolume')], ['F', t('fullscreen')], ['M', t('scMute')], [', .', t('frameBack') + ' / ' + t('frameForward')], ['A', t('toolAbLoop')], ['S', t('screenshot')], ['V', t('scNextSub')], ['B', t('scNextAudio')], ['C', t('scCrop')], ['R', t('scRotate')], ['Z X', t('scSubDelay')], ['N P', t('next') + ' / ' + t('previous')], ['T', t('scShowTime')], ['I / O', t('abKeys')], ['Shift+I', t('mediaInfo')], ['0–9', t('scJumpPct')], ['Home / End', t('scStartEnd')], ['Esc', t('close')], ['?', t('shortcutsTitle')]];
    sh.body.append(h('div', { class: 'info-list' }, ...keys.map(([k, v]) => h('div', { class: 'row' }, h('kbd', { dir: 'ltr' }, k), h('span', null, v)))));
  }
  drawTools();
  function moreSheet() {
    const sh = openSheet(src.name, t('close'));
    const row = (ic: string, label: string, fn: () => void, extra?: string) => h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, label), extra ? h('small', { class: 'src' }, extra) : null);
    sh.body.append(h('div', { class: 'dest-list' },
      row('film', t('videoSection'), () => videoSheet(), [rotate ? `${localDigits(rotate)}°` : '', crop ? localDigits(crop) : '', getPrefs().filterPreset ? t(`fx_${getPrefs().filterPreset}` as 'fx_vivid') : ''].filter(Boolean).join(' · ') || undefined),
      row('music', t('audioSection'), () => audioSheet(), getPrefs().eqOn ? t('equalizer') : undefined),
      ...(src.playlist && src.playlist.length > 1 ? [row('list', t('playlist'), () => playlistSheet(), localDigits(src.playlist.length))] : []),
      ...(batchFiles().length > 1 ? [row('folder', t('batchFiles'), () => batchSheet(), localDigits(batchFiles().length))] : []),
      row('bookmark', t('bookmarks'), () => bookmarksSheet(), marks.length ? localDigits(marks.length) : undefined),
      row('clock', t('jumpToTime'), () => jumpSheet()),
      row('refresh', t('repeatMode'), () => { repeat = repeat === 'off' ? 'one' : repeat === 'one' ? 'all' : 'off'; updatePrefs({ repeat }); toast(repeatName()); }, repeatName()),
      ...(src.playlist && src.playlist.length > 1 ? [row('sort', getPrefs().shuffle ? t('shuffleOff') : t('shuffleOn'), () => { updatePrefs({ shuffle: !getPrefs().shuffle }); toast(getPrefs().shuffle ? t('shuffleOn') : t('shuffleOff')); })] : []),
      row('scroll', t('cutClip'), () => void cutSheet(), abA !== null && abB !== null ? `${fmtTime(abA)} – ${fmtTime(abB)}` : t('cutClipHint')),
      row('moon', t('sleepTimer'), () => sleepSheet(), sleepAt ? fmtTime((sleepAt - Date.now()) / 1000) : undefined),
      ...(chapters.length ? [row('toc', t('chapters'), () => chaptersSheet(), localDigits(chapters.length))] : []),
      row(pictureOff ? 'eye' : 'music', pictureOff ? t('pictureOn') : t('pictureOff'), () => { pictureOff = !pictureOff; root.classList.toggle('picture-off', pictureOff); }),
      row('heart', getPrefs().ambient ? t('ambientOff') : t('ambientOn'), () => { updatePrefs({ ambient: !getPrefs().ambient }); ambientTick(); }),
      ...(remote && !video.disableRemotePlayback ? [row('tv', t('castTo'), () => void cast())] : []),
      ...(canOpenWith() ? [row('external', t('openWithPlayer'), () => void openWith())] : []),
      row('plus', t('customButtons'), () => customSheet(), getPrefs().customButtons.length ? localDigits(getPrefs().customButtons.length) : undefined),
      row('info', t('mediaInfo'), () => infoSheet()),
      row('external', t('openWithSystem'), () => void import('../native').then((n) => n.openExternal(src.localPath ? `file://${src.localPath}` : src.url))),
      row('settings', t('playerSettings'), () => playerSettingsSheet())));
  }
  function customSheet() {
    const sh = openSheet(t('customButtons'), t('close')); const list = h('div', { class: 'dest-list' });
    const acts: [PlayerPrefs['customButtons'][number]['act'], string][] = [['seek', t('cbSeek')], ['speed', t('cbSpeed')], ['jump', t('cbJump')], ['ab', t('cbAb')], ['shot', t('screenshot')], ['sub', t('cbSub')], ['audio', t('cbAudio')], ['subline', t('subNextLine')]];
    const draw = () => list.replaceChildren(...(getPrefs().customButtons.length ? getPrefs().customButtons.map((b, i) => h('div', { class: 'dest-row' }, h('b', { class: 'kt-chip' }, customLabel(b)), h('span', { class: 'grow' }, acts.find((a) => a[0] === b.act)?.[1] ?? b.act), iconButton('trash', t('delete'), () => { const was = [...getPrefs().customButtons]; const l = [...was]; l.splice(i, 1); const put = (x: typeof l) => { updatePrefs({ customButtons: [...x] }); draw(); drawCustom(); }; put(l); offerUndo(t('cbRemoved', { name: customLabel(b) }), () => put(was), () => put(l), { scope: 'player' }); }))) : [h('p', { class: 'src' }, t('cbNone'))]));
    let act: PlayerPrefs['customButtons'][number]['act'] = 'seek';
    const val = h('input', { type: 'text', dir: 'ltr', value: '85', style: { width: '7em' } }) as HTMLInputElement;
    const hint = h('small', { class: 'src' }, t('cbSeekHint'));
    const pick = pickButton(t('cbAction'), acts, act, (v) => { act = v; val.hidden = !['seek', 'speed', 'jump'].includes(v); val.value = v === 'seek' ? '85' : v === 'speed' ? '1.5' : v === 'jump' ? fmtTime(video.currentTime).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) : ''; hint.textContent = v === 'seek' ? t('cbSeekHint') : v === 'speed' ? t('cbSpeedHint') : v === 'jump' ? t('cbJumpHint') : ''; }, t('close'));
    draw();
    sh.body.append(list, h('h4', null, t('cbAdd')), h('div', { class: 'row' }, h('span', null, t('cbAction')), pick), h('div', { class: 'row' }, h('span', null, t('cbValue'), hint), val));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { let v: number | undefined; if (act === 'seek' || act === 'speed') v = Number(val.value.replace(',', '.')); else if (act === 'jump') v = parseTime(val.value) ?? undefined; if (['seek', 'speed', 'jump'].includes(act) && (v === undefined || !isFinite(v) || (act === 'speed' && (v <= 0 || v > 8)))) { toast(t('cbBad'), 'error'); return; } updatePrefs({ customButtons: [...getPrefs().customButtons, { act, v }].slice(0, 8) }); draw(); drawCustom(); } }, icon('plus'), t('cbAdd')));
  }
  function sleepSheet() { const sh = openSheet(t('sleepTimer'), t('close')); sh.body.append(h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip' + (sleepAtEnd ? ' on' : ''), onclick: () => { sleepAtEnd = !sleepAtEnd; sleepAt = 0; toast(sleepAtEnd ? t('sleepAtEndSet') : t('sleepTimerOff')); sh.close(); } }, t('sleepAtEnd')), ...[0, 5, 10, 15, 30, 45, 60, 90, 120].map((m) => h('button', { type: 'button', class: 'chip', onclick: () => { sleepAt = m ? Date.now() + m * 60000 : 0; toast(m ? t('sleepTimerSet', { n: m }) : t('sleepTimerOff')); sh.close(); } }, m ? t('minutesN', { n: m }) : t('sleepTimerOff'))), h('button', { type: 'button', class: 'chip', onclick: () => { sleepAt = Date.now() + Math.max(1, (video.duration - video.currentTime) / speed) * 1000; toast(t('sleepTimerEnd')); sh.close(); } }, t('sleepTimerEnd')))); }
  function infoSheet() {
    const sh = openSheet(t('mediaInfo'), t('close'));
    const rows: [string, string][] = [[t('fileName'), src.name], [t('resolution'), `${localDigits(video.videoWidth)}×${localDigits(video.videoHeight)}`], [t('duration'), fmtTime(video.duration)]];
    if (fps) rows.push([t('frameRate'), `${localDigits(fps)} fps`]);
    const a = audioTracks(); if (a) rows.push([t('audioTracks'), localDigits(a.length)]);
    rows.push([t('subtitlesCount'), localDigits(tracks.length)]);
    if (src.task?.total) rows.push([t('size'), formatBytes(src.task.total)]);
    const q = (video as HTMLVideoElement & { getVideoPlaybackQuality?(): { droppedVideoFrames: number; totalVideoFrames: number } }).getVideoPlaybackQuality?.(); if (q) rows.push([t('frames'), `${localDigits(q.totalVideoFrames)} (${t('dropped', { n: q.droppedVideoFrames })})`]);
    rows.push(['URL', src.localPath ?? src.url]);
    const dl = h('dl', { class: 'kv' }, ...rows.flatMap(([k, v]) => [h('dt', null, k), h('dd', { dir: 'auto' }, v)]));
    sh.body.append(dl);
    // (Streams and codecs from ffprobe, where it is at hand.)
    void (async () => { if (!src.localPath) return; const pr = await probe(); const st = (pr as { streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; channels?: number; sample_rate?: string; tags?: { language?: string; title?: string } }[] } | null)?.streams ?? []; if (!st.length) return; dl.append(h('dt', null, t('streams')), h('dd', { dir: 'ltr' }, st.map((s) => `${s.codec_type} · ${s.codec_name}${s.width ? ` ${s.width}×${s.height}` : ''}${s.channels ? ` ${s.channels}ch ${s.sample_rate ?? ''}` : ''}${s.tags?.language ? ` [${s.tags.language}]` : ''}`).join('\n'))); })();
  }
  function playerSettingsSheet() {
    const sh = openSheet(t('playerSettings'), t('close'));
    void import('./panel').then((m) => sh.body.append(m.playerPrefsPanel((keys) => {
      if (keys.some((k) => /^sub/.test(k))) { applySubStyle(); delete subBox.dataset.last; drawSubs(video.currentTime); }
      if (keys.some((k) => ['normalize', 'mono', 'balance', 'audioDelay', 'volumeBoost'].includes(k))) applySound();
      if (keys.includes('aspect')) { aspect = getPrefs().aspect; applyAspect(); }
      if (keys.includes('showClock')) clock.hidden = !getPrefs().showClock;
      if (keys.some((k) => ['accent', 'seekStyle', 'controlsDim', 'showTitle', 'chapterMarks', 'controlSize'].includes(k))) applySubStyle();
      if (keys.includes('bar')) drawTools();
      if (keys.includes('showRemaining')) onTime();
      if (keys.includes('repeat')) repeat = getPrefs().repeat;
      if (keys.includes('ambient')) ambientTick();
      if (keys.includes('pitchCorrection')) video.preservesPitch = getPrefs().pitchCorrection;
    })));
  }
  /** The clip sheet: on the A/B set, or (`from`: «Make a clip from here») begun at that frame, ten seconds long. */
  async function cutSheet(from?: number, seg?: Segment) {
    const { cutClipSheet } = await import('./cut');
    // (mpv showing the file's own subtitle track, none loaded by the page: that track, by its number among the file's.)
    const own = mpv && !current ? mpv.tracks().filter((x) => x.type === 'sub' && !x.external) : []; const ownAt = own.findIndex((x) => x.selected);
    const embeddedSub = ownAt >= 0 ? { index: ownAt, name: own[ownAt].title || own[ownAt].lang || `#${ownAt + 1}`, codec: own[ownAt].codec } : undefined;
    // (The trimmer works on this file's segments: the one given, else the A/B loop, else the newest segment.)
    const last = seg ?? (abA === null && from === undefined ? segList[segList.length - 1] : undefined);
    const D0 = video.duration || 0; const a0 = last ? last.a : from !== undefined ? from : abA ?? Math.max(0, video.currentTime - 30); const b0 = last ? last.b : from !== undefined ? (D0 ? Math.min(D0, from + 10) : from + 10) : abB ?? video.currentTime;
    await cutClipSheet({ src, a: a0, b: b0, segments: segList, segId: last?.id, saveSeg: (id, x, y) => { segList = segList.map((q) => (q.id === id ? { ...q, a: x, b: y } : q)); setFileSegs(segSrc, segList); drawSegBar(); }, duration: video.duration, embeddedSub, subtitle: current ? { name: current.name, lang: current.lang, ass: current.ass ? (await import('./subFont')).styledText(current.ass) : undefined, cues: current.cues, delay: subDelay , style: { font: getPrefs().subFont, size: getPrefs().subSize, color: getPrefs().subColor, outline: getPrefs().subOutline, outlineWidth: getPrefs().subOutlineWidth, bold: getPrefs().subBold, italic: getPrefs().subItalic, pos: getPrefs().subPos, background: getPrefs().subBackground } } : undefined, video, fps: fps || undefined, setRange: (x, y) => { abA = x; abB = y; abBtn.classList.add('on'); drawMarks(); } }); }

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
    const fonts: Record<string, Uint8Array> = {}; for (let i = 0; i < packFonts.length; i++) { try { fonts[`pack-font-${i}.ttf`] = new Uint8Array(await (await fetch(packFonts[i])).arrayBuffer()); } catch { /* gone */ } }
    const P = getPrefs();
    const capMarks = (times: number[] | null) => { bar.querySelectorAll('.kt-capmark').forEach((x) => x.remove()); const D = video.duration; if (!times || !D || !isFinite(D)) return; for (const tm of times) bar.append(h('i', { class: 'kt-capmark', 'aria-hidden': 'true', style: { left: `${Math.max(0, Math.min(100, (tm / D) * 100))}%` } })); };
    openCapture({ video, marks: capMarks, ab: abA !== null && abB !== null ? { a: abA, b: abB } : null, seek: (tm) => { video.pause(); seekTo(tm); }, hasSubtitle: !!current || !!(mpv && mpv.tracks().some((x) => x.type === 'sub')), source: { src: src.localPath ?? src.url, name: src.name, meta: src.meta ? { show: (src.meta as { title?: string }).title, ep: (src.meta as { episode?: number }).episode !== undefined ? String((src.meta as { episode?: number }).episode) : undefined } : undefined, chapters: chapters.length ? chapters : undefined, fonts, stream,
      subtitle: current ? { name: current.name, ass: current.ass ? (await import('./subFont')).styledText(current.ass) : undefined, cues: current.cues, delay: subDelay, style: { font: P.subFont, size: P.subSize, color: P.subColor, outline: P.subOutline, outlineWidth: P.subOutlineWidth, bold: P.subBold, italic: P.subItalic, pos: P.subPos, background: P.subBackground } } : undefined } });
  }

  // ---- another player's extras: the ambient glow, chapters, skipping openings (the skip-times service), another player
  // The ambient glow: the picture's average colour spilled around it, a few times a second.
  const amb = document.createElement('canvas'); amb.width = 8; amb.height = 5; let ambTimer = 0;
  function ambientTick() { window.clearInterval(ambTimer); root.classList.toggle('ambient', getPrefs().ambient); if (!getPrefs().ambient) return; const g = amb.getContext('2d', { willReadFrequently: true }); ambTimer = window.setInterval(() => { if (!g || video.paused || !video.videoWidth) return; try { g.drawImage(video, 0, 0, 8, 5); const d = g.getImageData(0, 0, 8, 5).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; root.style.setProperty('--ambient', `rgb(${Math.round(r / n)} ${Math.round(gg / n)} ${Math.round(b / n)})`); } catch { /* a protected stream */ } }, 350); }
  ambientTick();
  // Chapters of a local file (ffprobe), marked on the bar; openings and endings among them become skips.
  let chapters: { start: number; end: number; title: string }[] = [];
  const skips: { start: number; end: number; kind: 'op' | 'ed' | 'recap' | 'sponsor' | 'silence'; label?: string }[] = [];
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
    for (const c of chapters) { const sb = /^\[SponsorBlock\]:?\s*(.*)$/i.exec(c.title); if (sb) { skips.push({ start: c.start, end: c.end, kind: 'sponsor', label: sb[1] }); continue; } const k = /^(op|opening|intro)\b/i.test(c.title) ? 'op' : /^(ed|ending|outro|credits)\b/i.test(c.title) ? 'ed' : /recap|previously/i.test(c.title) ? 'recap' : null; if (k) skips.push({ start: c.start, end: c.end, kind: k }); }
    chapters = chapters.filter((c) => !/^\[SponsorBlock\]/i.test(c.title));
    // (The SponsorBlock stretches drawn on the bar as coloured spans; the replay heatmap above it, from yt-dlp's info.json beside the file.)
    const drawSegs = () => { const dur = video.duration || 0; if (!dur) return; bar.querySelectorAll('.kt-sb').forEach((x) => x.remove()); for (const s of skips) if (s.kind === 'sponsor') bar.append(h('i', { class: 'kt-sb', title: s.label ?? '', style: { insetInlineStart: `${(s.start / dur) * 100}%`, width: `${((s.end - s.start) / dur) * 100}%` } })); };
    if (video.duration) drawSegs(); else video.addEventListener('loadedmetadata', drawSegs, { once: true });
    if (src.localPath && getPrefs().heatmap) { void (async () => { const { readSidecar } = await import('../downloads/sidecars'); const raw = await readSidecar(src.localPath!.replace(/\.[^./]+$/, '') + '.info.json'); if (!raw) return; let hm: { start_time: number; end_time: number; value: number }[] = []; try { hm = (JSON.parse(raw) as { heatmap?: typeof hm }).heatmap ?? []; } catch { return; } if (!hm.length) return; const draw = () => { const dur = video.duration || 0; if (!dur) return; let heat = bar.querySelector('.kt-heat') as HTMLElement | null; if (!heat) { heat = h('div', { class: 'kt-heat' }); bar.append(heat); } heat.replaceChildren(...hm.map((x) => h('i', { style: { insetInlineStart: `${(x.start_time / dur) * 100}%`, width: `${((x.end_time - x.start_time) / dur) * 100}%`, height: `${Math.round(Math.max(0.08, Math.min(1, x.value)) * 100)}%` } }))); }; if (video.duration) draw(); else video.addEventListener('loadedmetadata', draw, { once: true }); })(); }
    if (src.localPath && getPrefs().skipSilence) { void (async () => { const { silenceMap, canMapSilence } = await import('./silence'); if (!canMapSilence()) return; for (const s of await silenceMap(src.localPath!)) if (s.end - s.start >= 1.2) skips.push({ start: s.start, end: s.end, kind: 'silence' }); })(); }
    const draw = () => { const dur = video.duration || 0; if (!dur) return; bar.querySelectorAll('.kt-chapter').forEach((x) => x.remove()); for (const c of chapters.slice(1)) bar.append(h('i', { class: 'kt-chapter', style: { insetInlineStart: `${(c.start / dur) * 100}%` } })); };
    if (video.duration) draw(); else video.addEventListener('loadedmetadata', draw, { once: true });
  })();
  function chapterStep(dir: number) { if (!chapters.length) { seekBy(dir * getPrefs().doubleTapSeek); return; } const c = video.currentTime; const i = chapters.findIndex((x) => c >= x.start && c < x.end); const nx = chapters[(i < 0 ? 0 : i) + dir]; if (nx) { seekTo(nx.start); flashText(nx.title || t('chapterN', { n: chapters.indexOf(nx) + 1 })); } }
  function chaptersSheet() { const sh = openSheet(t('chapters'), t('close')); sh.body.append(h('div', { class: 'dest-list' }, ...chapters.map((c, i) => h('button', { type: 'button', class: 'dest-row' + (video.currentTime >= c.start && video.currentTime < c.end ? ' on' : ''), onclick: () => { video.currentTime = c.start; sh.close(); } }, h('span', { class: 'ep-num' }, localDigits(i + 1)), h('span', { class: 'name grow', dir: 'auto' }, c.title || t('chapterN', { n: i + 1 })), h('small', { class: 'src' }, fmtTime(c.start)))))); }
  // the skip-times service: an anime episode's opening and ending times, shared by its viewers (by MyAnimeList id and episode).
  void (async () => {
    const m = (src.task?.meta ?? src.meta) as { anilistId?: number; episode?: number } | undefined; if (!m?.anilistId || !m.episode || getPrefs().autoSkip === 'off') return;
    const { idsOf } = await import('../anilist'); const ids = await idsOf(m.anilistId).catch(() => ({} as { mal?: number })); if (!ids.mal) return;
    const len = await new Promise<number>((res) => { if (video.duration) res(video.duration); else video.addEventListener('loadedmetadata', () => res(video.duration), { once: true }); });
    try {
      const r = await request(`https://api.aniskip.com/v2/skip-times/${ids.mal}/${m.episode}?types[]=op&types[]=ed&types[]=mixed-op&types[]=mixed-ed&types[]=recap&episodeLength=${Math.round(len)}`);
      if (r.status !== 200) return; const j = JSON.parse(r.body) as { found?: boolean; results?: { interval: { startTime: number; endTime: number }; skipType: string }[] };
      for (const x of j.results ?? []) skips.push({ start: x.interval.startTime, end: x.interval.endTime, kind: /ed/.test(x.skipType) ? 'ed' : x.skipType === 'recap' ? 'recap' : 'op' });
    } catch { /* offline */ }
  })();
  const skipped = new Set<number>();
  function skipCheck(c: number) {
    const pp = getPrefs(); const modeOf = (k: typeof skips[number]['kind']) => (k === 'sponsor' ? pp.skipSponsor : k === 'silence' ? (pp.skipSilence ? 'auto' : 'off') : pp.autoSkip);
    const sk = skips.find((x) => modeOf(x.kind) !== 'off' && c >= x.start && c < x.end - (x.kind === 'silence' ? 0.3 : 1));
    if (!sk) { skipOp.hidden = true; return; }
    const i = skips.indexOf(sk); const mode = modeOf(sk.kind);
    if (sk.kind === 'silence') { if (!skipped.has(i)) { skipped.add(i); video.currentTime = sk.end - 0.2; } return; }
    const label = (did: boolean) => (sk.kind === 'sponsor' ? (did ? t('skippedSponsor') : t('skipSponsorBtn')) + (sk.label ? ` · ${sk.label}` : '') : t(did ? (sk.kind === 'op' ? 'skippedOpening' : sk.kind === 'ed' ? 'skippedEnding' : 'skippedRecap') : (sk.kind === 'op' ? 'skipOpening' : sk.kind === 'ed' ? 'skipEnding' : 'skipRecap')));
    if (mode === 'auto' && !skipped.has(i)) { skipped.add(i); video.currentTime = sk.end; flashText(label(true)); return; }
    skipOp.hidden = false; skipOp.textContent = label(false); skipOp.onclick = () => { video.currentTime = sk.end; skipOp.hidden = true; };
  }
  // Dragging the subtitles up or down moves them (another player's way); the position is kept. A pinch on them
  // resizes them.
  // (A swipe sideways on them goes to the next or the previous line; two fingers pinching them change their size.)
  const subPointers = new Map<number, { x: number; y: number }>(); let pinch0 = 0; let size0 = 0;
  for (const box of [subBox, subTop]) box.addEventListener('pointerdown', (e) => {
    if (locked || !(e.target as HTMLElement).closest('.kt-cue')) return; e.stopPropagation(); const r = stage.getBoundingClientRect(); const x0 = e.clientX, y0 = e.clientY; const top = box === subTop && !!secondary; const p0 = top ? getPrefs().sub2Pos : getPrefs().subPos; box.setPointerCapture(e.pointerId);
    subPointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); let moved = false; let swiped = false;
    if (subPointers.size === 2) { const [a, b] = [...subPointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); size0 = top ? getPrefs().sub2Size : getPrefs().subSize; }
    const mv = (ev: PointerEvent) => {
      subPointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (subPointers.size >= 2 && pinch0 > 0) { const [a, b] = [...subPointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const sz = Math.max(40, Math.min(250, Math.round((size0 * d) / pinch0 / 5) * 5)); if (top) updatePrefs({ sub2Size: sz }); else updatePrefs({ subSize: sz }); applySubStyle(); flashText(`${localDigits(sz)}%`, true); moved = true; return; }
      const dx = ev.clientX - x0, dy = ev.clientY - y0; if (!moved && Math.abs(dx) < 8 && Math.abs(dy) < 8) return; moved = true;
      if (Math.abs(dx) > Math.abs(dy) * 1.5) { if (!swiped && Math.abs(dx) > 48 && getPrefs().subtitleSwipe !== false) { swiped = true; subLine(dx > 0 !== (document.documentElement.dir === 'rtl') ? 1 : -1); } return; }
      if (swiped) return; const d = ((y0 - ev.clientY) / r.height) * 100; if (top) updatePrefs({ sub2Pos: Math.max(0, Math.min(90, Math.round(p0 - d))) }); else updatePrefs({ subPos: Math.max(5, Math.min(100, Math.round(p0 - d))) }); applySubStyle(); };
    const up = (ev: PointerEvent) => { subPointers.delete(ev.pointerId); if (subPointers.size < 2) pinch0 = 0; box.removeEventListener('pointermove', mv); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up); };
    box.addEventListener('pointermove', mv); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  });
  // Another player (another app) through Android's chooser.
  function canOpenWith() { return !!window.kurokawaTools || !!(window as unknown as { Capacitor?: { isNativePlatform?(): boolean } }).Capacitor?.isNativePlatform?.(); }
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
  function close() {
    nextUp?.remove(); nextUp = null;
    barRo.disconnect(); stageRo.disconnect(); pipArm(false); window.removeEventListener('ktpip', onPipChange);
    saveNow(); playerGone = true; for (const off of offs.splice(0)) off();
    for (const id of [levelTimer, hintTimer, bigTimer, hideTimer, tapTimer, pressTimer, waitTimer, noticeTimer, firstFrameTimer, seekAcc.timer, (flash as HTMLElement & { _t?: number })._t ?? 0]) window.clearTimeout(id);
    window.clearTimeout(bigTimer); stopRepeat(); if (framePad) toggleFramePad(false);
    remember(key, { pos: video.currentTime, duration: video.duration, speed, sub: current?.id, subDelay });
    // (Opened by another app: the position and the length handed back to it, and the app steps aside.)
    if (src.forCaller) void import('../native').then(({ ktPlugin }) => (ktPlugin() as unknown as { playerDone?(o: { position: number; duration: number; endBy: string }): Promise<void> } | null)?.playerDone?.({ position: Math.round(video.currentTime * 1000), duration: Math.round((video.duration || 0) * 1000), endBy: video.ended ? 'playback_completion' : 'user' })).catch(() => undefined);
    // (A watched episode let go now, when that is the choice — once the player has let go of its file.)
    if (watchedSent && src.task) { const tk = src.task; setTimeout(() => void import('../downloads/episodeCache').then((c) => c.afterPlayback(tk)).then((gone) => { if (gone) toast(t('episodeDeletedWatched')); }), 800); }
    guard?.stop(); guard = null; converted?.stop(); converted = null; if (src.task?.kind === 'torrent' && !handingOver) { const d = window.kurokawaTools as unknown as { streamDone?(o: { id: string }): Promise<unknown> } | undefined; void d?.streamDone?.({ id: src.task.id }).catch(() => undefined); } window.clearInterval(ambTimer); window.clearInterval(clockTimer); video.pause(); window.clearInterval(statsTimer); beside?.stop(); ass?.free(); sound?.close(); if (mpv) { mpv.close(); mpvDone(); } preview?.dispose(); pic.dispose(); video.removeAttribute('src'); video.load(); root.remove(); unBackPlayer(); unBackFull?.(); unBackFull = null; document.removeEventListener('fullscreenchange', onFullChange); landscape.removeEventListener('change', onTurn); window.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHidden); window.removeEventListener('resize', drawTools); stageRo.disconnect(); healthOff?.(); healthOff = null; window.clearTimeout(noticeTimer); dropFontUrls(); for (const u of packFonts) URL.revokeObjectURL(u); packFonts = []; window.clearTimeout(firstFrameTimer); document.removeEventListener('visibilitychange', gateTimers); { const at = location.hash; const tk = src.task; const after = src.after; const on = goingOn; const asked = () => import('./streamKeep').then((K) => K.left(tk, on)).catch(() => undefined);
      // (The page and its sheet are put back first; the question about the episode comes over them.)
      if (on) void asked(); else void import('./returnTo').then((r) => { r.playerClosed({ watched: watchedSent, meta: src.task?.meta ?? src.meta, at }); try { after?.(); } catch { /* none */ } }).then(asked); }
    if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; for (const a of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) navigator.mediaSession.setActionHandler(a, null); } catch { /* old */ } }
    void barsPlug?.systemBars?.({ mode: 'show' }).catch(() => undefined);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); void wake?.then((w) => w?.release()); void turnScreen('auto').catch(() => undefined);
  }
  root.addEventListener('kt-close', close);
  (root as HTMLElement & { _kt?: unknown })._kt = { setVolume, applySound, subLine, syncMark, get subDelay() { return subDelay; }, get boost() { return boost; }, addBookmark, cycleCrop };
}

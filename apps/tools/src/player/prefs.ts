import { pk } from '../library/profiles';
import { foldLegacy } from './subPrefs';
import { getSettings } from '../settings';
// The player's own preferences and per-video memory (position, chosen subtitle, speed, zoom, bookmarks), kept
// apart from the app's settings; the keys are other players' ideas in the app's words.
/** What a tap does in a zone: also the subtitle line before/after (a plain seek when there are none), the playlist's
 *  previous/next video, and mpv's MBTN_LEFT_DBL / MBTN_MID_DBL / MBTN_RIGHT_DBL key — bound in mpv.conf's input lines. */
export type TapAction = 'seek' | 'playpause' | 'none' | 'chapter' | 'subseek' | 'next' | 'prev' | 'custom';
/** What a media button's previous or next does: the file before or after, a seek by the double tap's amount, a chapter, play or pause, nothing. */
export type MediaKeyAct = 'track' | 'seek' | 'chapter' | 'playpause' | 'none';
/** The seek steps a computer's seek buttons offer (s). */
export const SEEK_STEP_OPTIONS = [1, 3, 5, 10, 15, 30, 60, 90] as const;
/** (C34) A button of the reader's own: what a tap does (a seek, a speed, an mpv command…), its value or command, its
 *  word on the bar, what a hold does, and whether it is shown. */
export type CustomAct = 'seek' | 'speed' | 'jump' | 'ab' | 'shot' | 'sub' | 'audio' | 'subline' | 'mpv';
export interface CustomDo { act: CustomAct; v?: number; cmd?: string }
export interface CustomBtn extends CustomDo { title?: string; hold?: CustomDo; off?: boolean }
export type EqBands = [number, number, number, number, number, number, number, number, number, number];
export interface PlayerPrefs {
  doubleTapSeek: number; swipeSeek: boolean; swipeVolume: boolean; swipeBrightness: boolean; longPressSpeed: number; pinchZoom: boolean;
  speedPresets: number[]; defaultSpeed: number;
  /** A computer's speed menu: the speeds and sleep minutes added to its lists; the wheel over its button changes the speed. */
  pcSpeeds: number[]; pcSleepMins: number[]; pcSpeedWheel: boolean; pitchCorrection: boolean; volumeBoost: number;
  subSize: number; subColor: string; subBackground: 'none' | 'shadow' | 'box'; subPos: number; subFont: string; /** (0.26.7) The Arabic placeholder font fetched by the app when missing (placeholderFont.ts). */ subFontAutoGet: boolean; /** Subtitles never drawn in a font installed on the device (any script): a missing or system-only font goes to the chosen font, the placeholder, then the app's own (off unless turned on). */ subNoSystemFonts: boolean; /** Subtitles from the voice: the speech-to-text service, its key, the spoken language; and the language to translate them into ('' none). */ voice: import('./voiceSubs').VoiceConfig; voiceTo: string; subBold: boolean; subCodepage: string; subDelay: number;
  resume: 'always' | 'ask' | 'never'; watchedAt: number; markWatched: boolean; autoplayNext: boolean; keepScreenOn: boolean; /** (C20, REX Player's choices) as the phone is held (auto), one landscape way (landscape), sideways either way (sensor), by the video's shape, the shape or the way it was last turned for that video (smart), the other landscape way, upright (one way, the other, either). */ orientation: 'auto' | 'landscape' | 'sensor' | 'video' | 'smart' | 'reverseLandscape' | 'portrait' | 'reversePortrait' | 'sensorPortrait'; /** (Phones) the player's full screen follows the phone's turn; the button's picks the video's shape. */ autoRotateFull: boolean;
  /** Fit, crop to fill, stretch, or a ratio forced on the picture («W:H», mpv's aspect override; the reader's own ratios in `customAspects`). */
  aspect: 'fit' | 'fill' | 'stretch' | `${number}:${number}`; customAspects: string[];
  sleepTimer: number;
  /** another player's extras: a skip button's amount, skipping openings/endings (the skip-times service, chapters), the picture's filters, the ambient glow, the remaining time, the double-tap zones' width (%), shuffle. */
  skipAmount: number; autoSkip: 'off' | 'button' | 'auto';
  /** sponsor-segment chapters (yt-dlp's «mark» mode): a button, skipped on their own, or left; «Skip silences» (silence.ts); the replay heatmap drawn. */
  skipSponsor: 'off' | 'button' | 'auto'; skipSilence: boolean; /** Quiet parts (silenceRules.ts SILENCE): played faster or cut out, how fast, quiet under how many dB, from how many seconds. */ silenceWay: 'fast' | 'cut'; silenceSpeed: number; silenceDb: number; silenceMin: number; heatmap: boolean; filters: { brightness: number; contrast: number; saturation: number; hue: number; gamma: number; sharpness: number; temperature: number }; ambient: boolean; showRemaining: boolean; doubleTapArea: number; shuffle: boolean;
  /** Gestures (another player's): what a double tap does on each side and in the middle, the sides swapped (volume on
   *  the left), how far a swipe seeks, a swipe while holding for speed changing it, the held speed remembered. */
  tapLeft: TapAction; tapCentre: TapAction; tapRight: TapAction; swapSides: boolean; swipeSensitivity: number; holdSwipeSpeed: boolean; rememberHoldSpeed: boolean; /** (A9) «Swipe up to lock» shown this many times (3 at most). */ speedLockHints: number; /** (A9) Four fingers tapped together open More. */ fourFingerMore: boolean;
  /** Controls: how long they stay, the seek bar's previews, a clock on top, the seek time shown while seeking. */
  controlsTimeout: number; /** A computer: a play or pause by key shows the bars (else they stay hidden). */ keyboardPauseShowsControls: boolean; /** A computer: the seek buttons' steps (s) — back, forward —, the short and the long one (their menu, the keys). */ seekStepBack: number; seekStepFwd: number; seekStepShort: number; seekStepLong: number; seekPreview: boolean; /** A phone: seek previews made on battery too (else only while charging). */ seekPreviewBattery: boolean; showClock: boolean;
  /** The floating A|B marker (Capture's segments): auto = shown on a computer, hidden on a phone until switched on. */
  abMarker?: 'auto' | 'on' | 'off';
  /** The «Frames and A/B» tool: what a tap opens (the last chosen); the old A/B button kept on the bar beside it. */
  fabMode?: 'both' | 'frames' | 'ab'; abSeparate?: boolean;
  /** another player's layout: the buttons on the bar, in their order (the rest in the tools menu). */
  bar: string[];
  /** Appearance (another player's page): the accent colour (empty: the app's), the seek bar's look, how dark the controls' shade is, the title shown, the chapter marks on the bar, the controls' size. */
  accent: string; seekStyle: 'thin' | 'thick' | 'wave' | 'simple' | 'rounded'; controlsDim: number; showTitle: boolean; chapterMarks: boolean; controlSize: 'small' | 'normal' | 'large';
  /** Decoder (mpv): hardware (MediaCodec), hardware with copying (works with filters and screenshots), software; GPU
   *  debanding; the newer renderer. */
  hwdec: 'hw' | 'hwfirst' | 'hwcopy' | 'sw' | 'direct'; deband: boolean; gpuNext: boolean;
  /** Decoding (mpvOptions.ts): a decode failure tried again once in software; styled subtitles drawn plain by mpv, at
   *  the video's resolution, scaled with the window; 10-bit pictures turned 8-bit; the screen's rate matched. */
  decodeRetrySw: boolean; mpvAssRes: 'screen' | 'video'; mpvAssScale: boolean; yuv420p: boolean; matchRefresh: boolean;
  /** (A computer's mpv) HDR mapped to SDR; the panel (OLED: the deepest blacks when mapped); Windows: NVIDIA RTX Video
   *  HDR and Super Resolution, the line-free present mode. */
  hdrToSdr: boolean; displayPanel: 'auto' | 'oled' | 'lcd'; rtxHdr: boolean; rtxVsr: boolean; d3d11Flip: boolean; /** (Windows) the display switched to HDR for an HDR video, back after (never with HDR-to-SDR). */ hdrDisplay: boolean; /** (Windows) mpv in a window of its own on a chosen screen (its id; '' : the main window's), the player its remote. */ mpvSeparate: boolean; mpvMonitor: string;
  /** (A computer's mpv) the sound output by mpv's name for it ('': the system's own). */
  audioDevice: string;
  /** (A computer's mpv) the playback cache in a folder of the reader's choosing ('': the app's cache). */
  mpvCacheDir: string;
  /** (A computer's mpv) the picture's processing (scalers, debanding), the HDR curve ('' : mpv's own), SDR made brighter on an HDR screen. */
  /** (A computer's mpv) Anime4K (its mode, its tier, anime only) and the catalogue's shaders (shaderCatalog.ts), on or off with their variant. */
  /** (A computer's mpv) SVP motion smoothing (svp.ts): on, the VapourSynth script the shell wrote, where it applies, the rate. */
  svp: boolean; svpVpy: string; svpScope: 'all' | 'anime' | 'non-anime'; svpTarget: 'double' | '48' | '60' | 'display';
  anime4k: boolean; anime4kMode: 'A' | 'B' | 'C' | 'AA' | 'BB' | 'CA'; /** light (S), fast (M, «balanced»), high (L), hq (VL). */ anime4kTier: 'hq' | 'fast' | 'light' | 'high'; anime4kAnimeOnly: boolean; shaders: Record<string, { on?: boolean; variant?: string }>;
  /** (A computer's mpv) the renderer (the newer one, or the compatible one for a card that has trouble with it); frames made between frames. */
  pcRenderer: 'gpu-next' | 'gpu'; motionInterp: boolean;
  /** Debanding (engineLive.ts): none, the CPU filter (gradfun) or the GPU's, with the GPU's iterations, threshold, range and grain. */
  debanding?: 'none' | 'cpu' | 'gpu'; debandIterations?: number; debandThreshold?: number; debandRange?: number; debandGrain?: number;
  /** (The phone's mpv) its profile and Vulkan rendering, both taken when mpv starts (KtMpv.ensure); hdr-toys' tone and gamut mapping. */
  mpvProfile?: 'fast' | 'default' | 'high-quality' | 'gpu-hq' | 'low-latency' | 'sw-fast'; vulkan?: boolean; hdrTone?: 'astra' | 'bt2390' | 'reinhard' | 'linear'; hdrGamut?: 'bottosson' | 'clip' | 'jedypod';
  /** Key bindings as mpv's input.conf (mpvInput.ts); Lua scripts the reader wrote, loaded into the phone's mpv when on (luaScripts.ts). */
  inputConf?: string; luaOn?: boolean; luaScripts?: { name: string; code: string; on: boolean }[];
  mpvQuality: 'performance' | 'balanced' | 'quality'; toneMapping: '' | 'bt.2390' | 'hable' | 'mobius' | 'reinhard' | 'spline'; sdrBoost: boolean;
  /** Audio: the preferred languages (two-letter codes, in order), the channels — every channel the file has (to a
   *  receiver or a USB DAC), as many as the output safely takes (the default), mono, stereo, stereo with left and
   *  right swapped (audioChannels.ts). */
  audioLangs: string[]; /** The title's original language before the list (originalAudio.ts; off unless turned on). */ audioOriginal: boolean; audioChannels: import('./audioChannels').AudioChannels;
  /** Subtitles fetched by themselves when the video has none in the preferred languages (the Subtitles add-on). */
  autoSubs: boolean;
  /** Saved frames carry the subtitle on screen (drawn in the player's style). */
  /** Saved frames with the subtitles drawn on (their own fonts): off unless asked. */
  frameSubs: boolean;
  /** Saved frames as PNG (exact) or JPG (smaller). */
  frameFormat?: 'png' | 'jpg';
  /** (PL1) Clips made with the A/B strip's scissors (and the clip sheet's first choice): the subtitles burnt in. */ clipSubs?: boolean;
  /** (CUT1) The clip sheet's last «Result»: to share (plays everywhere) or the original format. */ clipTarget?: 'share' | 'original';
  /** (PL1) The camera button opens the «Save frame» sheet (default) or the floating frame strip. */ shotOpens?: 'sheet' | 'strip';
  /** Playback: repeat (off, all, one), closing at the end, the brightness kept between videos, playing on in the
   *  background, chapter skip by double tap. */
  repeat: 'off' | 'all' | 'one'; closeAtEnd: boolean; rememberBrightness: boolean; brightness: number; backgroundPlay: boolean; /** (C24, REX Player's) what plays on in the background when it is on: everything, sound files only, videos only. */ backgroundKind: 'all' | 'audio' | 'video';
  /** Leaving the app while a video plays puts it in the floating window (Android). */
  pipOnLeave: boolean;
  /** (C21, C26 — REX Player's) Back while a video plays: into the floating window (Android); else, kept playing in a mini
   *  bar over the app (a phone). */
  pipOnBack: boolean; backMini: boolean;
  /** (C29, C30, G24) The headset's and Bluetooth buttons taken (off: ignored); what their previous, play and next do (and
   *  the lock screen's and the notification's previous and next). */
  mediaButtons: boolean; mediaPrev: MediaKeyAct; mediaPlay: 'playpause' | 'none'; mediaNext: MediaKeyAct;
  /** The tools an update put on the bar once (each only once, so a tool taken off stays off). */
  barAdded?: string[];
  /** (A5) The phone's button row made the other player's: the aspect, the camera and the floating window left it for the tools grid, once. */
  /** «Never use system fonts for subtitles» turned off once (mpv's font provider «auto»), so a font a styled subtitle names may come from the system; the default font stays the app's. */
  sysFontsOnce?: boolean; bgOnce?: boolean;
  /** Subtitles (other players'): italic, outline colour and width, background opacity, the second track's
   *  position and size, timing stretched (a 25 fps file on a 23.976 video), the line direction kept left-to-right. */
  subItalic: boolean; subOutline: string; subOutlineWidth: number; subBgOpacity: number; subSpeed: number;
  /** The whole line's opacity, 20–100 % (Harbor's «Text opacity»), the box's colour, the green dot on the subtitles button while one is on, and the words that keep a subtitle or audio track from being chosen by itself. */
  subOpacity: number; subBoxColor: string; /** (REX) The text's and the outline's own opacity (0–255, 255 solid; times subOpacity) and the drop shadow's offset (0–20, the shadow background). */ subColorAlpha: number; subOutlineAlpha: number; subShadow: number; subIndicator: boolean; trackBlockWords: string[]; /** (S17) The subtitle on screen copied into the browser's picture-in-picture window. */ subShowInPip: boolean; /** The subtitle file's frame rate (subFps.ts): 'default', 'auto' or a rate. */ subFps: string; subForceLtr: boolean;
  /** Audio (another player's): a 10-band equaliser and its preamp, a preset's name, loudness evened out (night mode), mono,
   *  left/right balance, the sound delayed against the picture. */
  eqOn: boolean; eq: EqBands; eqPreamp: number; eqPreset: string; /** The sound preset (audioPreset.ts). */ audioPreset: import('./audioPreset').AudioPreset; normalize: boolean; mono: boolean; balance: number; audioDelay: number;
  /** Video (another player's): rotation, mirroring, cropping; the filter preset chosen. */
  rotate: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean; crop: string; filterPreset: string;
  /** (REX) the zoom and pan a video opens with when it has none of its own (1, 0: none; the pan in mpv's unit), and each
   *  axis stretched alone («Advanced zoom»: on, and its default scales). */
  defaultZoom: number; defaultPanX: number; defaultPanY: number; advancedZoom: boolean; defaultScaleX: number; defaultScaleY: number;
  /** another player's custom buttons: your own on the bar — seek by, a speed, a time to jump to, A/B, a screenshot, the next subtitle or audio track. */
  customButtons: CustomBtn[];
  /** (C1) The phone's own layout (layout.ts: regions of capsules and lone buttons, sideways and upright apart); none —
   *  the one made from `bar`, `topTools` and `portraitTools`. (C3) The capsules' look: corners, background, border. */
  phoneLayout?: import('./layout').PhoneLayout; /** The late buttons (layout.ts LATE) the saved layout already knew. */ phoneLayoutKnows?: string[]; ctlStyle?: import('./layout').CtlStyle;
  /** (C6) The speeds a tap on the speed button steps through. (C16) Where play, previous and next sit (the centre, the
   *  bottom row, hidden), previous and next shown. (G16) A double tap on the chapter pill goes to the next chapter. */
  /** (A phone) The sleep timer's length used last and the last one of the viewer's own, in minutes (sleepRules.ts; 0: none yet). */ sleepLast: number; sleepOwn: number;
  speedCycle: number[]; playControls: 'center' | 'bottom' | 'hidden'; showPrevNext: boolean; chapterDoubleTap: boolean;
  /** another player's layout groups: the tools on the top bar's end (besides the bottom bar's `bar`), and the extra ones shown only upright (portrait). */
  topTools: string[]; portraitTools: string[]; seekBelowButtons: boolean;
  /** A computer's bars laid out per slot in the over-video editor (pcSlots.ts; none: from `bar` and `topTools`), the
   *  reader's own saved layouts, and the one in use (a shell's id or a saved one's). */
  pcSlots?: import('./pcSlots').PcPlace[]; pcProfiles?: import('./pcSlots').PcProfile[]; pcProfile?: string;
  /** Gestures: what one tap does; panning the picture when zoomed; a swipe up or down on the subtitle for the next or previous line. */
  singleTap: 'controls' | 'playpause'; panZoomed: boolean; subtitleSwipe: boolean; reverseDoubleTap: boolean;
  /** (REX port) One tap on a side runs its action (not in the top or bottom quarter); a tap shows or hides the controls
   *  as the finger lifts (off: after the double-tap window); the hold for speed on at all; how the speed a swipe chose
   *  while held is kept (reset, for every video, per video); the speed pill while held; the double-tap look (a capsule,
   *  the half ovals, or only the target time at the top) and its seconds; the subtitle dragged and pinched by touch;
   *  «you can move the subtitle» shown so far and whether it has been moved once; gestures over an open menu; the level
   *  card widening under the finger; the brightness a phone player opens with (−1: the system's / the remembered one). */
  singleTapSides: boolean; instantControls: boolean; holdSpeedOn: boolean; holdSpeedMemory: 'reset' | 'global' | 'video'; holdPill: boolean;
  dtapLook: 'capsule' | 'oval' | 'top'; dtapTime: boolean; subDragOn: boolean; subPinch: boolean; subPosHints: number; subDragged: boolean;
  gesturesInPanels: boolean; levelBounce: boolean; startBrightness: number;
  /** A computer: what a click on the picture does (a double click is full screen either way). */
  pcClick: 'playpause' | 'controls';
  /** Recovery & stats: a picture that stays black (sound, no size) and a load that never starts asked again
   *  (recovery.ts); the playback stats shown as each video opens. */
  recoverBlack: boolean; recoverStuck: boolean; statsAtOpen: boolean;
  /** How long a stalled stream is waited for before it is asked again, in seconds (recovery.ts STALL_WAIT_OPTIONS; 0: the
   *  app's own); «Does this stream look right?» once a picked stream plays (streamWatch.ts); a stream far shorter
   *  than an episode passed over (streamWatch.ts); a question before leaving the player (leaveConfirm.ts). */
  stallWait: number; streamCheck: boolean; stubCheck: boolean; confirmLeave: boolean;
  /** Playback: the aspect remembered per video; a video opened from a folder gets its folder's videos as the queue; the system bars (immersive); fewer animations; glass controls; the player always dark. */
  rememberAspect: boolean; autoQueueFolder: boolean; immersive: 'both' | 'status' | 'none'; reduceMotion: boolean; glassControls: boolean; alwaysDark: boolean;
  /** Decoder: extra mpv options, one «key=value» a line (an mpv.conf of the reader's own), applied when a video opens. */
  mpvConf: string;
  /** (Look) the full-screen clock: on, its style, its size (px), 12/24-hour, seconds, «Ends at», in a window too. */
  fsClock: boolean; fsClockStyle: 'glass' | 'minimal' | 'solid' | 'accent'; fsClockSize: number; fsClockFormat: 'system' | '12h' | '24h'; fsClockSeconds: boolean; fsClockEnds: boolean; fsClockWindowed: boolean;
  /** (Look) the seek bar's measures over its style (0: the style's own): the track's height, the dot's size and shape,
   *  the dot only under the pointer (a computer), its colour ('' the accent), the buffered part shown and its strength (%). */
  seekHeight: number; seekDot: number; seekDotShape: 'circle' | 'square' | 'hidden'; seekDotHover: boolean; seekColor: string; seekBuffered: boolean; seekBufOpacity: number;
  /** (Look) the title's size (×) and the show's name first (else the episode first). */
  titleScale: number; titleSeriesFirst: boolean;
  /** (Look) the HDR / HDR10+ / Dolby Vision chip beside the quality (a computer). */
  hdrBadge: boolean;
  /** «Clip the last seconds»: how many seconds (one press, with or without the subtitles). */
  clipLastSecs: number;
  /** The content advisory at the start of a title (its age rating and what it holds), asked of the public title
   *  database: off unless turned on. */
  advisoryToast: boolean;
  /** The seek bar on a phone (another player's): a tap does not seek (only a drag); a drag counts from where playback was,
   *  not from under the finger; let go near where it began, the video goes back there. The video pauses while dragged. */
  seekNoTap: boolean; seekRelative: boolean; seekReleaseCancel: boolean;
  /** The remaining time at the playback speed (and up to the A/B loop's B); the wavy bar's bounce; a frosted track. */
  speedRemaining: boolean; seekBounce: boolean; seekGlass: boolean;
  /** The loading circle (with how much is loaded); the controls shown as a video starts; the screen kept on while paused
   *  (a phone); a video opened playing (off: paused); seeks landing on the exact frame. */
  loadingCircle: boolean; controlsOnPlay: boolean; keepScreenPaused: boolean; autoplayOnOpen: boolean; preciseSeek: boolean;
  /** «Ask» resumes by itself and offers to restart (off: starts over and offers to resume). */
  autoResumeAsk: boolean;
  /** The stats overlay's page (stats.ts), the one shown at open when `statsAtOpen`. */
  statsPage: 'overview' | 'frames' | 'cache' | 'keys' | 'tracks' | 'system';
}
export const DEFAULT_FILTERS: PlayerPrefs['filters'] = { brightness: 100, contrast: 100, saturation: 100, hue: 0, gamma: 100, sharpness: 0, temperature: 0 };
export const DEFAULT_PREFS: PlayerPrefs = {
  doubleTapSeek: 10, swipeSeek: true, swipeVolume: true, swipeBrightness: true, longPressSpeed: 2, pinchZoom: true,
  speedPresets: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4], defaultSpeed: 1, pcSpeeds: [], pcSleepMins: [], pcSpeedWheel: true, pitchCorrection: true, volumeBoost: 100,
  subSize: 100, subColor: '#ffffff', subBackground: 'shadow', subPos: 100, subFont: '', subFontAutoGet: true, subNoSystemFonts: false, voice: { provider: 'groq', key: '', base: '', model: '', lang: 'auto' }, voiceTo: '', subBold: false, subCodepage: '', subDelay: 0,
  resume: 'always', watchedAt: 90, markWatched: true, autoplayNext: true, keepScreenOn: true, orientation: 'auto', autoRotateFull: true,
  aspect: 'fit', sleepTimer: 0,
  skipAmount: 85, autoSkip: 'button', skipSponsor: 'button', skipSilence: false, silenceWay: 'fast', silenceSpeed: 2.5, silenceDb: -30, silenceMin: 1.5, heatmap: true, filters: { ...DEFAULT_FILTERS }, ambient: false, showRemaining: false, doubleTapArea: 35, shuffle: false,
  tapLeft: 'seek', tapCentre: 'playpause', tapRight: 'seek', reverseDoubleTap: false, swapSides: false, swipeSensitivity: 100, holdSwipeSpeed: true, rememberHoldSpeed: false, speedLockHints: 0, fourFingerMore: true,
  controlsTimeout: 3.5, keyboardPauseShowsControls: true, seekStepBack: 10, seekStepFwd: 10, seekStepShort: 3, seekStepLong: 60, seekPreview: true, seekPreviewBattery: false, showClock: false,
  bar: ['skip', 'speed', 'frames', 'cut', 'aspect', 'shot', 'pip'], accent: '', seekStyle: 'thin', controlsDim: 55, showTitle: true, chapterMarks: true, controlSize: 'normal', hwdec: 'hw', deband: false, gpuNext: false, decodeRetrySw: true, mpvAssRes: 'screen', mpvAssScale: false, yuv420p: false, matchRefresh: false, hdrToSdr: true, displayPanel: 'auto', rtxHdr: false, rtxVsr: false, d3d11Flip: true, hdrDisplay: false, mpvSeparate: false, mpvMonitor: '', audioDevice: '', mpvCacheDir: '', pcRenderer: 'gpu-next', motionInterp: false, mpvQuality: 'balanced', toneMapping: '', sdrBoost: false, svp: false, svpVpy: '', svpScope: 'all', svpTarget: 'double', anime4k: false, anime4kMode: 'A', anime4kTier: 'hq', anime4kAnimeOnly: true, shaders: {}, audioLangs: [], audioOriginal: false, audioChannels: 'auto', autoSubs: false, frameSubs: false, frameFormat: 'png',
  repeat: 'off', closeAtEnd: false, rememberBrightness: false, brightness: 1, backgroundPlay: false, backgroundKind: 'all', pipOnLeave: true, pipOnBack: false, backMini: false, mediaButtons: true, mediaPrev: 'track', mediaPlay: 'playpause', mediaNext: 'track',
  topTools: ['chapters'], shotOpens: 'sheet', portraitTools: [], seekBelowButtons: false, singleTap: 'controls', singleTapSides: false, instantControls: true, holdSpeedOn: true, holdSpeedMemory: 'reset', holdPill: true, dtapLook: 'capsule', dtapTime: true, subDragOn: false, subPinch: true, subPosHints: 0, subDragged: false, gesturesInPanels: false, levelBounce: false, startBrightness: -1, pcClick: 'playpause', recoverBlack: true, recoverStuck: true, statsAtOpen: false, stallWait: 0, streamCheck: false, stubCheck: true, confirmLeave: false, panZoomed: true, subtitleSwipe: true, rememberAspect: true, autoQueueFolder: true, immersive: 'both', reduceMotion: false, glassControls: false, alwaysDark: true, mpvConf: '',
  subItalic: false, subOutline: '#000000', subOutlineWidth: 2, subBgOpacity: 60, subSpeed: 1, subOpacity: 100, subBoxColor: '#000000', subColorAlpha: 255, subOutlineAlpha: 255, subShadow: 1.4, subIndicator: true, trackBlockWords: ['commentary'], subShowInPip: true, subFps: 'default', subForceLtr: false,
  eqOn: false, eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], eqPreamp: 0, eqPreset: 'flat', audioPreset: 'normal', normalize: false, mono: false, balance: 0, audioDelay: 0,
  rotate: 0, flipH: false, flipV: false, crop: '', filterPreset: '',
  customAspects: [], defaultZoom: 1, defaultPanX: 0, defaultPanY: 0, advancedZoom: false, defaultScaleX: 1, defaultScaleY: 1,
  customButtons: [], sleepLast: 30, sleepOwn: 0, speedCycle: [1, 1.25, 1.5, 1.75, 2], playControls: 'center', showPrevNext: true, chapterDoubleTap: false,
  fsClock: false, fsClockStyle: 'glass', fsClockSize: 13, fsClockFormat: 'system', fsClockSeconds: false, fsClockEnds: true, fsClockWindowed: false,
  seekHeight: 0, seekDot: 0, seekDotShape: 'circle', seekDotHover: true, seekColor: '', seekBuffered: true, seekBufOpacity: 35,
  titleScale: 1, titleSeriesFirst: true, hdrBadge: true, clipLastSecs: 30, advisoryToast: false,
  seekNoTap: false, seekRelative: true, seekReleaseCancel: true, speedRemaining: true, seekBounce: false, seekGlass: false,
  loadingCircle: true, controlsOnPlay: true, keepScreenPaused: false, autoplayOnOpen: true, preciseSeek: false, autoResumeAsk: true, statsPage: 'overview',
};
const KEY = 'kt.player'; const MEM = (): string => pk('kt.player.memory');
// (Tools an update puts on the bar, once each.)
const NEW_ON_BAR = ['frames', 'rotation', 'pip'];
// (Frames and A/B became one tool: the A/B button left the bar once — «Separate A/B button» puts it back.)
const MERGED_AB = 'fab';
let prefs: PlayerPrefs = load();
function load(): PlayerPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlayerPrefs>;
    if (p.bar) { const had = p.barAdded ?? []; for (const id of NEW_ON_BAR) if (!had.includes(id) && !p.bar.includes(id)) p.bar = [...p.bar, id]; p.barAdded = [...new Set([...had, ...NEW_ON_BAR])]; if (!had.includes(MERGED_AB)) { p.bar = p.bar.filter((x) => x !== 'ab'); p.barAdded.push(MERGED_AB); } }
    // (A styled subtitle's named font not in the file or the app's set may come from the system — turned off
    // once; the reader may turn the rule back on. The default font for plain lines stays the app's, subFont.ts effectiveFont.)
    if (!p.sysFontsOnce) { p.subNoSystemFonts = false; p.sysFontsOnce = true; }
    // (0.27.3: leaving the app pauses the video — playing on in the background was the default and is now a choice;
    // turned off once, the reader may turn it back on.)
    if (!p.bgOnce) { p.backgroundPlay = false; p.bgOnce = true; }
    // («Skip silences» on from before its two ways: whoever had it keeps what it did, the silences cut out.)
    if (p.skipSilence && p.silenceWay === undefined) p.silenceWay = 'cut';
    // (The old «Remember the held speed» switch: on, the speed kept for every video.)
    if (p.holdSpeedMemory === undefined && p.rememberHoldSpeed) p.holdSpeedMemory = 'global';
    // (A1: the subtitle place and outline kept in mpv's ranges, subStyle.ts SUB_RANGES.)
    for (const [k, hi] of [['subPos', 150], ['subOutlineWidth', 20], ['subShadow', 20], ['subColorAlpha', 255], ['subOutlineAlpha', 255]] as const) if (typeof p[k] === 'number') p[k] = Math.max(0, Math.min(hi, p[k] as number)); if (typeof p.subOpacity === 'number') p.subOpacity = Math.max(20, Math.min(100, p.subOpacity));
    // (S9: the second track's place and size folded into the dual subtitles' prefs, subPrefs.ts; written back at once.)
    if (foldLegacy(p as Record<string, unknown>)) try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* full */ }
    return { ...DEFAULT_PREFS, ...p, filters: { ...DEFAULT_FILTERS, ...(p.filters ?? {}) } };
  } catch { return { ...DEFAULT_PREFS }; }
}
export const getPrefs = (): PlayerPrefs => prefs;
export function updatePrefs(p: Partial<PlayerPrefs>): PlayerPrefs { prefs = { ...prefs, ...p }; try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* full */ } return prefs; }
export function resetPrefs(keys: (keyof PlayerPrefs)[]): PlayerPrefs { const o: Partial<PlayerPrefs> = {}; for (const k of keys) (o as Record<string, unknown>)[k] = DEFAULT_PREFS[k]; return updatePrefs(o); }

export interface Bookmark { t: number; label: string }
export interface VideoMemory { pos: number; duration: number; sub?: string; /** (PLY2b) The subtitles last on for this video (the first, the second) and whether they are off now — T brings them back. */ subsOn?: { k: 'mpv' | 'page'; id: number | string }[]; subsHidden?: boolean; subDelay?: number; /** The subtitle's scale set by «Sync to speech» (a frame-rate ratio; 1 none), and the track it was found for. */ subScale?: number; subSyncTrack?: string; /** The track the remembered delay and scale were set on (its id; '' none). */ subTimingTrack?: string; speed?: number; zoom?: number; watched?: boolean; at: number; marks?: Bookmark[]; aspect?: PlayerPrefs['aspect']; audioDelay?: number; /** Subtitle and audio files the reader added by their place (a path or content:// address), put back when the video opens again (extTracks.ts). */ extSubs?: string[]; extAudio?: string[]; /** The added audio file that was playing. */ extAudioOn?: string; /** The added subtitle file only mpv reads (a .sup, an .idx; its path) that was on: turned on again at the next open. */ extSubOn?: string; rotate?: number; flipH?: boolean; flipV?: boolean; crop?: string; /** (REX) the pan kept with the zoom (mpv's unit), each axis' stretch. */ panX?: number; panY?: number; scaleX?: number; scaleY?: number;
  /** What the video is an episode of (Continue watching on the Anime and TV pages: how much of it is left). */
  /** (C20) The way the reader turned this video last (Orientation «Smart»). */ turn?: 'landscape' | 'portrait';
  anilistId?: number; imdbId?: string; season?: number; episode?: number; show?: string; cover?: string;
  /** (REX port) The held speed kept for this video («Per video»). */ holdSpeed?: number; /** How many times it was played. */ plays?: number; /** Seconds «Skip silences» saved in it. */ quietSaved?: number;
  /** A file on the device: its size in bytes, and the path a copy of this record was given to (contentKey.ts). */ size?: number; given?: string }
type Memory = Record<string, VideoMemory>;
const memory = (): Memory => { try { return JSON.parse(localStorage.getItem(MEM()) ?? '{}') as Memory; } catch { return {}; } };
export const memoryOf = (key: string): VideoMemory | undefined => memory()[key];
/** Every memory (read only: the tracking services' resume positions are matched to them, sync/run.ts). */
export const memories = (): Readonly<Memory> => memory();
/** The library's history settings (views/vlib.ts LibPrefs; read here without loading it). */
const libHistory = (): { historyExternal: boolean; historyMax: number } => { try { const o = JSON.parse(localStorage.getItem('kt.videos.lib') ?? '{}') as { historyExternal?: boolean; historyMax?: number }; return { historyExternal: o.historyExternal !== false, historyMax: typeof o.historyMax === 'number' ? o.historyMax : 1000 }; } catch { return { historyExternal: true, historyMax: 1000 }; } };
/** (LIB-21) The video playing came from another app (its «Open with»): kept out of the history when asked. */
let fromOtherApp = false;
export const historyFrom = (external: boolean): void => { fromOtherApp = external; };
/** The sizes of the files on the device seen since the app opened, by path (followFile.ts): kept with their records. */
export const sizes = new Map<string, number>();
export function remember(key: string, m: Partial<VideoMemory>): void {
  // (LIB-21) Nothing kept with Incognito on, nor for a video another app handed in when the library says so.
  if (getSettings().incognito) return; const lp = libHistory(); if (fromOtherApp && !lp.historyExternal) return;
  const all = memory(); const prev: VideoMemory = all[key] ?? { pos: 0, duration: 0, at: 0 };
  // (Each time a video is taken up again — nothing remembered of it for half an hour — counts as one more play: the
  // Videos page's «Most played», video/playlists.ts.)
  const now = Date.now(); all[key] = { ...prev, ...m, ...(sizes.has(key) ? { size: sizes.get(key) } : {}), at: now, plays: (prev.plays ?? 0) + (now - prev.at > 30 * 60_000 ? 1 : 0) };
  // The oldest forgotten past the number chosen in the library's settings (none: all kept).
  const cap = lp.historyMax; const keys = Object.keys(all); if (cap > 0 && keys.length > cap) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - cap)) delete all[k];
  try { localStorage.setItem(MEM(), JSON.stringify(all)); } catch { /* full */ }
}
/** A place brought from another app (sync/stremio.ts) with its own time: kept only where nothing newer is remembered
 *  for the same film or episode. */
export function bringMemory(key: string, m: Pick<VideoMemory, 'pos' | 'duration' | 'at' | 'imdbId' | 'season' | 'episode' | 'show' | 'cover'>): boolean {
  const all = memory(); const same = (x: VideoMemory) => x.imdbId === m.imdbId && x.season === m.season && x.episode === m.episode;
  if (Object.values(all).some((x) => same(x) && x.at >= m.at)) return false;
  // (Watched again there since: no longer finished here.)
  all[key] = { ...(all[key] ?? {}), ...m, watched: false };
  const cap = libHistory().historyMax; const keys = Object.keys(all); if (cap > 0 && keys.length > cap) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - cap)) delete all[k];
  try { localStorage.setItem(MEM(), JSON.stringify(all)); } catch { /* full */ } return true;
}
/** The track a video's remembered delay and scale belong to: the one they were set on, else (older memories) the one
 *  «Sync to speech» measured, else the subtitle that was chosen; undefined — nothing to go by. */
export const timingTrackOf = (m: Pick<VideoMemory, 'subTimingTrack' | 'subSyncTrack' | 'sub'> | undefined): string | undefined => m?.subTimingTrack ?? m?.subSyncTrack ?? m?.sub;
/** The same subtitle chosen again: the same track id, or a file of the same name (a file's id is «name:bytes» — the
 *  same file loaded again, or a newer copy of it). */
export function sameSubTrack(saved: string, tr: { id: string; name: string } | null): boolean {
  if (!tr) return saved === '';
  if (saved === tr.id) return true;
  const file = (id: string): string | null => { const m = /^(.*):\d+$/.exec(id); return m && !id.includes('→') ? m[1] : null; };
  const a = file(saved); return !!a && a === tr.name && file(tr.id) === tr.name;
}
/** Every remembered video, newest first (the player's history). */
export function history(): (VideoMemory & { key: string })[] { const all = memory(); return Object.entries(all).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.at - a.at); }
export function forget(key?: string): void { if (!key) { localStorage.removeItem(MEM()); return; } const all = memory(); delete all[key]; try { localStorage.setItem(MEM(), JSON.stringify(all)); } catch { /* full */ } }
/** A phone (the app on Android, or a touch screen in the phone layout) — never a computer's window: the options about
 *  turning the phone are shown there only. */
export const isPhone = (): boolean => !document.documentElement.classList.contains('pc') && (window.Capacitor?.getPlatform?.() === 'android' || matchMedia('(pointer: coarse)').matches);

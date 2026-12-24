// The player's API (PlayerApi): what openPlayer (player.ts) hands the chrome and the control registry (controls.ts) —
// typed actions and getters over the player's state, so neither reads the player's closure. Built once per player.
import type { MpvControl } from './mpv';
import type { PlayerSource } from './source';
import type { PlayerPrefs } from './prefs';
import type { AbMarks } from './abStrip';
import type { PcSeek } from './pc/seekBar';

export type RepeatMode = PlayerPrefs['repeat'];
/** The player's sheets, opened by id. `fab`: the chooser of what Frames/A-B opens. */
export type SheetId = 'chapters' | 'bookmarks' | 'speed' | 'decoder' | 'zoom' | 'audio' | 'subs' | 'sleep' | 'quality' | 'cut' | 'capture' | 'jump' | 'info' | 'shortcuts' | 'fab' | 'batch' | 'more' | 'episodes' | 'streams' | 'queue'
  /** (C7) The holds' shortcuts: the aspect's choices, the sound's and the subtitles' delay, the picture's filters, the skip button's length. */
  | 'aspect' | 'audioDelay' | 'subDelay' | 'filters' | 'skipLen' | 'playlist';
/** Off, a number of minutes, the end of this episode (`ep`) or of the next one (`ep2`). */
export type SleepMode = 'off' | 'ep' | 'ep2' | number;
export interface SleepState { mode: SleepMode; remainingMs: number | null }
export type FramePadMode = 'frames' | 'shot';
export interface PlayerChapter { start: number; end: number; title: string }

export interface PlayerApi {
  readonly src: PlayerSource; readonly video: HTMLVideoElement; readonly mpv: MpvControl | null; readonly root: HTMLElement;
  listen<K extends string>(target: EventTarget, type: K, fn: (e: never) => void, opts?: AddEventListenerOptions): void;
  // playback
  toggle(): void; /** The play button's tap: played or paused, the bars shown (and hidden again once it plays). */ playTap(): void; seekBy(dt: number): void; seekTo(s: number): void; setSpeed(v: number): void; speed(): number;
  frameStep(dir: number): void; setVolume(v: number): void;
  repeat(): RepeatMode; setRepeat(m: RepeatMode): void;
  // window
  lock(on: boolean): void; fullscreen(): Promise<void>; pip(): Promise<void>; canPip(): boolean; cycleOrientation(): void;
  // picture
  cycleAspect(): void; aspectName(): string;
  /** «Skip silences» turned on or off (silence.ts). */ silence(): void;
  /** The shapes offered, the one now, one chosen (said and kept for the video), a shape's name; the fine zoom by stops and its level. */
  aspects(): string[]; aspect(): string; setAspect(a: string): void; aspectLabel(a: string): string; zoomStep(dir: number): Promise<void> | void; zoomLevel(): number;
  /** «Clip the last seconds». */ clipLast(): void; /** The video opened again where it is (a setting mpv takes as it starts). */ reload(): void;
  flip(axis: 'h' | 'v'): void; flipped(axis: 'h' | 'v'): boolean; ambientTick(): void;
  // marks
  chapters(): PlayerChapter[]; addBookmark(): void;
  abMarks(): AbMarks; abPress(): void; markerOn(): boolean; abStripOn(): boolean; toggleAbStrip(on?: boolean): void;
  // frames and pictures
  fabTap(): void; framePad(): FramePadMode | null; toggleFramePad(on?: boolean, mode?: FramePadMode): void;
  frameStripOn(): boolean; toggleFrameStrip(on?: boolean): void; saveFrame(): Promise<void>;
  // overlays
  statsOn(): boolean; toggleStats(): void; sleepOn(): boolean;
  /** The sleep timer: off, minutes, the end of this episode, the end of the next one; its time left. */
  sleep(): SleepState; setSleep(m: SleepMode): void;
  sheet(id: SheetId, at?: Event): void; flash(text: string, long?: boolean): void;
  /** The bars drawn again (a control's state changed). */
  redraw(): void;
  // the chrome's own buttons
  close(): void; neighbour(dir: number): void; nextEpisode(): void; /** The play queue's item before the one playing (library/queue.ts). */ queuePrev(): void; /** The play queue has items. */ queued(): boolean; rotateTurn(): void; /** (C26) On in the mini bar (a phone), or small in the window's corner (a computer). */ mini(): void; canMini(): boolean; toggleTimeEnd(): void;
  /** The volume as heard (past 1 with the boost). */ level(): number; /** The loudest the volume goes (past 1 with the boost). */ volMax(): number;
  /** The bars held shown while a popover of theirs is open (a computer); a panel (the episodes, the streams) or the
   *  0–9 marks hold them too. */ holdChrome(on: boolean, by?: 'popover' | 'panel' | 'jump'): void;
  batchCount(): number; /** A button of the reader's own pressed (held: its hold's action). */ runCustom(b: CustomButton, held?: boolean): void;
  /** (C19) The decoder in use as the bar says it ('' not known). (C7) The zoom put back; the app sent to the background
   *  playing on. (C9) The next chapter (else bookmark). (C2) The live layout editor (a phone). */
  decoder(): string; resetZoom(): void; backgroundNow(): void; nextChapter(): void; editLayout(): void;
}
export type CustomButton = PlayerPrefs['customButtons'][number];

/** The bars around the picture — a phone's (chrome/phone.ts) or a computer's (pc/chrome.ts) —: the parts the player
 *  paints, and their tools placed again. */
export interface Chrome {
  top: HTMLElement; bottom: HTMLElement; title: HTMLElement; clock: HTMLElement; seek: HTMLElement;
  timeNow: HTMLElement; timeEnd: HTMLElement; playBtn: HTMLElement; nextEpBtn: HTMLElement; /** «Previous in queue», where there is no playlist: shown when the queue has an item before. */ prevQBtn?: HTMLElement;
  drawTools(): void; drawCustom(): void; paintFull(on: boolean): void;
  /** A phone's centre cluster (previous, the steps, play, next), put in the middle of the picture. */ centre?: HTMLElement;
  /** A computer's: the play button drawn for the state (playing or not); the seek bar's pill, held place and dot. */
  paintPlay?(playing: boolean): void; pcSeek?: PcSeek;
  /** A computer's title drawn again (its order); the quality chips named again. */ paintTitle?(): void; paintQuality?(): void;
}

export const nextRepeat = (m: RepeatMode): RepeatMode => (m === 'off' ? 'one' : m === 'one' ? 'all' : 'off');
export const repeatKey = (m: RepeatMode): 'repeatOne' | 'repeatAll' | 'repeatOff' => (m === 'one' ? 'repeatOne' : m === 'all' ? 'repeatAll' : 'repeatOff');

// The phone player's rules taken over from REX Player (orientation, background play, the floating window's shape, the
// media buttons, the volume keys, a remote's D-pad), pure so they are tested alone (tests/androidplay.cjs). The
// player (player.ts), its media session (nativeSession.ts) and the key handling read them.
import type { PlayerPrefs, MediaKeyAct } from './prefs';

// ---- C20: the screen's turn
/** The word the phone is told (KtTurn.java): either way of a side (landscape, portrait), the sensor (device), one way
 *  only (…-lock, …-reverse). */
export type TurnWord = 'landscape' | 'portrait' | 'device' | 'landscape-lock' | 'landscape-reverse' | 'portrait-lock' | 'portrait-reverse';
/** The player's turn for the setting: `tall` the video's shape (null while its size is not known yet — «Video» and
 *  «Smart» wait), `saved` the way it was turned by hand for this video («Smart» keeps it), `manual` a turn by the
 *  rotate button since the file opened (it wins over the shape until the next file). */
export function turnFor(o: PlayerPrefs['orientation'], tall: boolean | null, saved?: 'landscape' | 'portrait', manual?: 'landscape' | 'portrait' | null): TurnWord | null {
  switch (o) {
    case 'auto': return 'device';
    case 'landscape': return 'landscape-lock';
    case 'reverseLandscape': return 'landscape-reverse';
    case 'sensor': return 'landscape';
    case 'portrait': return 'portrait-lock';
    case 'reversePortrait': return 'portrait-reverse';
    case 'sensorPortrait': return 'portrait';
    case 'smart': if (manual) return manual; if (saved) return saved; return tall === null ? null : tall ? 'portrait' : 'landscape';
    case 'video': if (manual) return manual; return tall === null ? null : tall ? 'portrait' : 'landscape';
    default: return 'device';
  }
}
/** A video's shape from its size and rotation (metadata before the first frame, REX's way — no jump once it shows). */
export function tallOf(w: number, h: number, rotation = 0): boolean | null {
  if (!(w > 0 && h > 0)) return null; const turned = rotation === 90 || rotation === 270;
  return (turned ? w : h) > (turned ? h : w) * 1.05;
}
/** The browser's own lock for a word (where the phone's bridge is missing). */
export const webLock = (w: TurnWord): string | null => ({ 'landscape-lock': 'landscape-primary', 'landscape-reverse': 'landscape-secondary', 'portrait-lock': 'portrait-primary', 'portrait-reverse': 'portrait-secondary', landscape: 'landscape', portrait: 'portrait', device: null } as Record<TurnWord, string | null>)[w];
export const ORIENTATIONS: PlayerPrefs['orientation'][] = ['auto', 'video', 'smart', 'portrait', 'reversePortrait', 'sensorPortrait', 'landscape', 'reverseLandscape', 'sensor'];

// ---- C24: background play by kind
const AUDIO_EXT = /\.(mp3|m4a|m4b|flac|ogg|oga|opus|wav|aac|wma|ape|aiff?|mka|ac3|dts|alac)$/i;
/** A sound file: by its name, else (once known) a file with no picture. */
export function isAudioOnly(name: string, w: number, h: number, known: boolean): boolean { return AUDIO_EXT.test(name.split('?')[0]) || (known && !(w > 0 && h > 0)); }
/** Whether this file plays on when the app is left: «Play on in the background» on, and the file the kind chosen. */
export function bgPlays(p: Pick<PlayerPrefs, 'backgroundPlay' | 'backgroundKind'>, audioOnly: boolean): boolean {
  if (!p.backgroundPlay) return false; const k = p.backgroundKind ?? 'all'; return k === 'all' || (k === 'audio') === audioOnly;
}

// ---- C21, C26: Back while a video plays
/** What Back does: the floating window (asked and possible), the mini bar (asked, a phone), else the player closes. Paused, it closes. */
export function backDoes(p: Pick<PlayerPrefs, 'pipOnBack' | 'backMini'>, o: { playing: boolean; canPip: boolean; phone: boolean }): 'pip' | 'mini' | 'close' {
  if (!o.playing) return 'close';
  if (p.pipOnBack && o.canPip) return 'pip';
  if (p.backMini && o.phone) return 'mini';
  return 'close';
}

// ---- C22: the floating window
/** The window's shape: mpv's display size (its anamorphic width) when known, else the video's, else 16:9 — held within
 *  0.5…2.39 as REX's (Android refuses past 2.39). */
export function pipShape(dw: number, dh: number, vw: number, vh: number): { w: number; h: number } {
  let r = dw > 0 && dh > 0 ? dw / dh : vw > 0 && vh > 0 ? vw / vh : 16 / 9; r = Math.max(0.5, Math.min(2.39, r));
  return { w: Math.round(r * 1000), h: 1000 };
}
/** Where a picture of shape `aspect` shows inside a box (fitted, letterboxed), in device pixels. */
export function fittedRect(box: { left: number; top: number; width: number; height: number }, aspect: number, dpr: number): { rx: number; ry: number; rw: number; rh: number } {
  let w = box.width, h = box.height; if (aspect > 0 && w > 0 && h > 0) { if (w / h > aspect) w = h * aspect; else h = w / aspect; }
  const x = box.left + (box.width - w) / 2, y = box.top + (box.height - h) / 2;
  return { rx: Math.round(x * dpr), ry: Math.round(y * dpr), rw: Math.round(w * dpr), rh: Math.round(h * dpr) };
}
/** Back from the floating window: the controls shown only when it is paused (REX's). */
export const controlsAfterPip = (paused: boolean): boolean => paused;

// ---- C29, C30, G24: the media buttons
export type MediaRun = { kind: 'track' | 'seek' | 'chapter' | 'playpause' | 'none'; dir: 1 | -1 };
/** What a previous or next press runs: the reader's choice; «track» without one to go to does nothing; «chapter»
 *  without chapters seeks instead. */
export function mediaRun(which: 'next' | 'previous', act: MediaKeyAct, has: { track: boolean; chapters: boolean }): MediaRun {
  const dir = which === 'next' ? 1 : -1;
  if (act === 'track') return { kind: has.track ? 'track' : 'none', dir };
  if (act === 'chapter') return { kind: has.chapters ? 'chapter' : 'seek', dir };
  return { kind: act, dir };
}
/** Whether the session offers a previous or next button at all (so a headset's press reaches the player). */
export const mediaOffers = (act: MediaKeyAct, hasTrack: boolean): boolean => act !== 'none' && (act !== 'track' || hasTrack);

// ---- C31: the volume keys
export interface Vol { step: number; max: number; boost: number }
/** One press of a volume key on the phone's levels: the device's steps first, then the player's boost (10 % a press, up
 *  to `cap`); down, the boost first. */
export function volumeKey(v: Vol, dir: number, cap: number): Vol {
  if (dir > 0) return v.step < v.max ? { ...v, step: v.step + 1, boost: 100 } : { ...v, boost: Math.min(100 + Math.max(0, cap), v.boost + 10) };
  if (dir < 0) return v.boost > 100 ? { ...v, boost: Math.max(100, v.boost - 10) } : { ...v, step: Math.max(0, v.step - 1) };
  return v;
}

// ---- keys-android: a remote's or a controller's D-pad
/** On a phone or a TV box, Up, Down and the centre (Enter) move between the on-screen controls (REX's) unless the reader
 *  gave them a job in Settings → Player → Shortcuts; Left and Right keep the seek. */
export function dpadPasses(combo: string, custom: Partial<Record<string, string[]>>, android: boolean): boolean {
  if (!android || !['ArrowUp', 'ArrowDown', 'Enter'].includes(combo)) return false;
  return !Object.values(custom).some((ks) => ks?.includes(combo));
}

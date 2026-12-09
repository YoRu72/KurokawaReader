// The subtitle choices added by the Harbor lane (S1, S3, A), kept beside the player's prefs: how a track is chosen,
// whether they start off, the sound descriptions hidden, and how a styled (ASS) subtitle takes the reader's style.
export interface SubPrefs {
  /** Prefer the video's own subtitles over ones found elsewhere in the same language. */ preferEmbedded: boolean;
  /** Audio already in a language the reader reads: only the forced (signs) track. */ forcedWhenNativeAudio: boolean;
  /** A better track found later replaces the one turned on by itself. */ autoUpgrade: boolean;
  /** Every video starts with subtitles off (a show's own choice wins). */ startOff: boolean;
  /** Sound descriptions and speaker labels hidden (Latin-script tracks only). */ hideSdh: boolean;
  /** Styled subtitles: 'own' — the file's styling, only its dialogue resized and moved with the size and position;
   *  'override' — its dialogue drawn in the reader's style (signs and typesetting untouched). */ assStyle: 'own' | 'override';
  /** Where the plain lines sit across the picture, and the room added between two lines (0–12 px). */ align: 'left' | 'center' | 'right'; spacing: number;
  /** The looks saved from the appearance bar (subPresets.ts); undefined: the three seeds. */ looks?: import('./subPresets').SubLook[];
  /** The sync pill shown when the delay changes: on, where (nine places) and how big. */ offsetPill: { on: boolean; pos: OffsetPos; size: 'small' | 'medium' | 'large' };
}
export type OffsetPos = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export const SUB_PREFS_DEFAULT: SubPrefs = { preferEmbedded: false, forcedWhenNativeAudio: false, autoUpgrade: false, startOff: false, hideSdh: false, assStyle: 'own', align: 'center', spacing: 0, offsetPill: { on: true, pos: 'bottom', size: 'medium' } };
const KEY = 'kt.player.subs.v1';
let cur: SubPrefs | null = null;
export function subPrefs(): SubPrefs {
  if (cur) return cur;
  try { cur = { ...SUB_PREFS_DEFAULT, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SubPrefs>) }; } catch { cur = { ...SUB_PREFS_DEFAULT }; }
  return cur;
}
export function setSubPrefs(p: Partial<SubPrefs>): SubPrefs { cur = { ...subPrefs(), ...p }; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* full */ } return cur; }

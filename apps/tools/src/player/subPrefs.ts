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
  /** (S9) Dual subtitles: the second language turned on by itself beside the main one ('' off), where its line sits
   *  (the top of the picture, or just above the main line) and its size against the main one (0.4–1.4). */ second: SecondPrefs;
}
export interface SecondPrefs { lang: string; place: 'top' | 'above'; scale: number }
export type OffsetPos = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export const SUB_PREFS_DEFAULT: SubPrefs = { preferEmbedded: false, forcedWhenNativeAudio: false, autoUpgrade: false, startOff: false, hideSdh: false, assStyle: 'own', align: 'center', spacing: 0, offsetPill: { on: true, pos: 'bottom', size: 'medium' }, second: { lang: '', place: 'top', scale: 0.85 } };
const KEY = 'kt.player.subs.v1';
let cur: SubPrefs | null = null;
export function subPrefs(): SubPrefs {
  if (cur) return cur;
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SubPrefs>; cur = { ...SUB_PREFS_DEFAULT, ...o, second: { ...SUB_PREFS_DEFAULT.second, ...(o.second ?? {}) } }; } catch { cur = { ...SUB_PREFS_DEFAULT }; }
  return cur;
}
export function setSubPrefs(p: Partial<SubPrefs>): SubPrefs { cur = { ...subPrefs(), ...p }; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* full */ } return cur; }
export const clampSecondScale = (v: number): number => (Number.isFinite(v) ? Math.round(Math.max(0.4, Math.min(1.4, v)) * 100) / 100 : 0.85);
/** (S9) The player's older subtitle prefs folded in once, then dropped from them (prefs.ts load): the second track's
 *  height from the top (≤ 50 % — the top of the picture, else just above the main line) and its size (a percentage of
 *  the main one); «Subtitles shown at once» has no successor (the «2nd» button sets the second for one video). */
export function foldLegacy(p: Record<string, unknown>): boolean {
  const had = 'sub2Pos' in p || 'sub2Size' in p || 'subsAtOnce' in p; if (!had) return false;
  let stored: Partial<SubPrefs> = {}; try { stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SubPrefs>; } catch { /* none */ }
  if (!stored.second) {
    const pos = typeof p.sub2Pos === 'number' ? p.sub2Pos : 10; const size = typeof p.sub2Size === 'number' ? p.sub2Size : 85;
    stored.second = { ...SUB_PREFS_DEFAULT.second, place: pos <= 50 ? 'top' : 'above', scale: clampSecondScale(size / 100) };
    try { localStorage.setItem(KEY, JSON.stringify(stored)); } catch { /* full */ } cur = null;
  }
  delete p.sub2Pos; delete p.sub2Size; delete p.subsAtOnce; return true;
}

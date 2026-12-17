// The subtitle choices added by the Harbor lane (S1, S3, A), kept beside the player's prefs: how a track is chosen,
// whether they start off, the sound descriptions hidden, and how a styled (ASS) subtitle takes the reader's style.
export interface SubPrefs {
  /** Prefer the video's own subtitles over ones found elsewhere in the same language. */ preferEmbedded: boolean;
  /** Audio already in a language the reader reads: only the forced (signs) track. */ forcedWhenNativeAudio: boolean;
  /** A better track found later replaces the one turned on by itself. */ autoUpgrade: boolean;
  /** Every video starts with subtitles off (a show's own choice wins). */ startOff: boolean;
  /** Sound descriptions and speaker labels hidden (Latin-script tracks only). */ hideSdh: boolean;
  /** (S10) Styled (ASS) subtitles, Harbor's three ways (mpv's sub-ass-override): 'no' — kept as the file has them;
   *  'scale' — the file's look, only resized by the size setting; 'force' — the reader's size, font and colours. */ assMode: AssMode;
  /** (S8) «Auto-sync subtitles»: a subtitle found elsewhere synced to the speech by itself when it comes on (off); and
   *  «Apply automatically»: a result the audio alone found applied, not only offered (off). */ autoSync: boolean; autoSyncApply: boolean;
  /** (S10) With 'no' or 'scale': the dialogue of every styled file drawn at the same size (assHeader.ts; mpv only). */ assNormalize: boolean;
  /** Where the plain lines sit across the picture, and the room added between two lines (0–12 px). */ align: 'left' | 'center' | 'right'; spacing: number;
  /** The looks saved from the appearance bar (subPresets.ts); undefined: the three seeds. */ looks?: import('./subPresets').SubLook[];
  /** The sync pill shown when the delay changes: on, where (nine places) and how big. */ offsetPill: { on: boolean; pos: OffsetPos; size: 'small' | 'medium' | 'large' };
  /** (S9) Dual subtitles: the second language turned on by itself beside the main one ('' off), where its line sits
   *  (the top of the picture, just above the main line, or a place of its own: `pos`) and its size against the main one (0.4–1.4). */ second: SecondPrefs;
  /** (REX) How the lines of a subtitle line up with each other (mpv's sub-justify; styled tracks too, sub-ass-justify):
   *  'auto' leaves them as they are. */ justify: 'auto' | 'left' | 'center' | 'right';
  /** (REX «Scale by window») mpv may put the lines in the black bars around the picture, at a size the window sets
   *  (sub-use-margins and sub-scale-by-window, the second subtitle's too); off, they stay inside the picture. */ scaleByWindow: boolean;
  /** (REX) The subtitle file picker on a phone: it opens at the video's folder, else at the folder chosen here, else
   *  where a file was last picked. */ picker: { atVideo: boolean; folder: string; last: string };
}
export type AssMode = 'no' | 'scale' | 'force';
export interface SecondPrefs { lang: string; place: 'top' | 'above' | 'pos'; scale: number; /** (REX port) Where its line was dragged to by touch, or its own place set by hand ('pos'; mpv's 0–150, 10 when none); none: by `place`. */ pos?: number | null }
export type OffsetPos = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export const SUB_PREFS_DEFAULT: SubPrefs = { preferEmbedded: false, forcedWhenNativeAudio: false, autoUpgrade: false, startOff: false, hideSdh: false, assMode: 'no', assNormalize: false, autoSync: false, autoSyncApply: false, align: 'center', spacing: 0, offsetPill: { on: true, pos: 'bottom', size: 'medium' }, second: { lang: '', place: 'top', scale: 0.85 }, justify: 'auto', scaleByWindow: false, picker: { atVideo: true, folder: '', last: '' } };
const KEY = 'kt.player.subs.v1';
let cur: SubPrefs | null = null;
export function subPrefs(): SubPrefs {
  if (cur) return cur;
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SubPrefs> & { assStyle?: string };
    // (S10: the older two-way choice — the file's styling resized, or the reader's style — as Harbor's «scale» / «force».)
    const oldLooks = (o.looks ?? []).some((l) => 'assStyle' in (l.values as object));
    if (o.assStyle !== undefined || oldLooks) {
      if (o.assStyle !== undefined && !o.assMode) o.assMode = o.assStyle === 'override' ? 'force' : 'scale'; delete o.assStyle;
      o.looks = o.looks?.map((l) => { const v = l.values as typeof l.values & { assStyle?: string }; if (!('assStyle' in v)) return l; const { assStyle, ...rest } = v; return { ...l, values: { ...rest, assMode: assStyle === 'override' ? 'force' : 'scale' } }; });
      try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* full */ }
    }
    cur = { ...SUB_PREFS_DEFAULT, ...o, second: { ...SUB_PREFS_DEFAULT.second, ...(o.second ?? {}) }, picker: { ...SUB_PREFS_DEFAULT.picker, ...(o.picker ?? {}) } };
  } catch { cur = { ...SUB_PREFS_DEFAULT }; }
  return cur;
}
export function setSubPrefs(p: Partial<SubPrefs>): SubPrefs { cur = { ...subPrefs(), ...p }; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* full */ } return cur; }
export const clampSecondScale = (v: number): number => (Number.isFinite(v) ? Math.round(Math.max(0.4, Math.min(1.4, v)) * 100) / 100 : 0.85);
const LEGACY = ['sub2Pos', 'sub2Size', 'subsAtOnce', 'subAssOverride', 'mpvAssPlain', 'subFontAss'];
/** The player's older subtitle prefs folded in once, then dropped from them (prefs.ts load). S9: the second track's
 *  height from the top (≤ 50 % — the top of the picture, else just above the main line) and its size (a percentage of
 *  the main one); «Subtitles shown at once» has no successor (the «2nd» button sets the second for one video). S10:
 *  styled subtitles drawn as plain lines, mpv's «force» and the main font in styled subtitles too — any of them on —
 *  become «Use my style». */
export function foldLegacy(p: Record<string, unknown>): boolean {
  if (!LEGACY.some((k) => k in p)) return false;
  let stored: Partial<SubPrefs> & { assStyle?: string } = {}; try { stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SubPrefs>; } catch { /* none */ }
  let changed = false;
  if (!stored.second && ('sub2Pos' in p || 'sub2Size' in p || 'subsAtOnce' in p)) {
    const pos = typeof p.sub2Pos === 'number' ? p.sub2Pos : 10; const size = typeof p.sub2Size === 'number' ? p.sub2Size : 85;
    stored.second = { ...SUB_PREFS_DEFAULT.second, place: pos <= 50 ? 'top' : 'above', scale: clampSecondScale(size / 100) }; changed = true;
  }
  if (p.subAssOverride === true || p.mpvAssPlain === true || p.subFontAss === true) { stored.assMode = 'force'; delete stored.assStyle; changed = true; }
  if (changed) { try { localStorage.setItem(KEY, JSON.stringify(stored)); } catch { /* full */ } cur = null; }
  for (const k of LEGACY) delete p[k]; return true;
}

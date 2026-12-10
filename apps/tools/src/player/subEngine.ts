// (PLY2) How the phone's mpv is told about subtitle fonts — pure, tested alone. The fonts folder and the family go in
// the options mpv takes BEFORE it loads a file (libass reads them when it builds its renderer); a font changed while
// playing writes the family and then rebuilds the renderer by writing the same folder spelled differently (mpv drops
// a write of the same value; a new value of this option makes it build libass again, which reads the family and the
// folder anew) — the track itself is never switched off, re-selected or re-added.

/** The same folder, spelled differently (the trailing slash toggled); null when there is none. */
export function otherSpelling(dir: string | null | undefined): string | null {
  if (!dir) return null; const alt = dir.endsWith('/') ? dir.replace(/\/+$/, '') : `${dir}/`;
  return alt && alt !== dir ? alt : null;
}
// (0.26.7) The user's font is for plain subtitles (SRT, VTT) and the fallback of a styled one's missing fonts (libass's
// default family = sub-font); a styled (ASS) track keeps its own fonts unless the user turned on «In styled subtitles
// too»: then every STYLE takes his font (sub-ass-style-overrides=FontName=…) from the open on — the lines' own \fn
// (signs, typesetting) keep theirs, as on the page (assFont.ts) —; sub-ass-override is left to the decoding settings.
/** sub-ass-style-overrides for the user's choice. Always Encoding=-1: libass then takes each line's base direction from
 *  its first strong letter (an Arabic-first line right to left) — with any other Encoding it lays every line out left to
 *  right; a line that is Latin first, or carries its own RLE/RLM marks, is drawn as before. */
export const styleOverride = (family: string, useMineOnStyled: boolean): string => (useMineOnStyled && family ? `Encoding=-1,FontName=${family.replace(/[,=]/g, ' ')}` : 'Encoding=-1');
/** libass's font provider: «auto» as Harbor (a font a styled subtitle names that neither the fonts folder nor the video
 *  has may come from the system; the default family, sub-font, is still the app's set); «none» while «Never use system
 *  fonts for subtitles» is on — then a missing face or letter goes to sub-font, never to a system font. */
export const fontProvider = (noSystem: boolean): string => (noSystem ? 'none' : 'auto');
/** The options for the open: the folder, the family, the styled-subtitle rule and the font provider. */
export function fontOpenOptions(family: string, dir: string | null, useMineOnStyled = false, noSystem = false): Record<string, string> {
  const o: Record<string, string> = {}; if (dir) o['sub-fonts-dir'] = dir; if (family) o['sub-font'] = family; o['sub-ass-style-overrides'] = styleOverride(family, useMineOnStyled); o['sub-font-provider'] = fontProvider(noSystem); return o;
}
/** The writes for a font change while playing, in order — the family and the rule first, the renderer rebuilt last
 *  (the folder in its other spelling); `dirNow` is the folder as mpv has it now. (No «secondary-sub-font»: mpv has no
 *  such option — the second subtitle is drawn with sub-font too; tests/mpvreal.cjs.) */
export function fontChangeWrites(family: string, dirNow: string | null, useMineOnStyled = false, noSystem = false): [string, string][] {
  const w: [string, string][] = [['sub-font', family], ['sub-ass-style-overrides', styleOverride(family, useMineOnStyled)], ['sub-font-provider', fontProvider(noSystem)]];
  const alt = otherSpelling(dirNow); if (alt) w.push(['sub-fonts-dir', alt]);
  return w;
}
/** New font files arrived in the folder (the fonts folder copied, a subtitle's fonts put there): the renderer rebuilt
 *  once so libass reads the folder again — the track is not touched. */
export function fontsReadyWrites(dirNow: string | null): [string, string][] { const alt = otherSpelling(dirNow); return alt ? [['sub-fonts-dir', alt]] : []; }

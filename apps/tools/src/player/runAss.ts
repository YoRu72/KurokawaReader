// (mpv, a plain-text subtitle — SRT, VTT, mov_text — whose lines mix Arabic and Latin) the track as ASS with each
// script run in its own font family (scriptRuns.ts): libass takes a character from the first font of a family that has
// it, whatever the letters around it, so a digit inside an English run must be asked of the Latin family and one inside
// an Arabic run of the Arabic family. The families are fontSet.ts copies (RUN_FAMILY): all the set's fonts, ordered for
// that script. The header is mpv's own for a converted SRT, so with sub-ass-override=force the reader's plain style
// applies as for the original track.
import { scriptRuns } from './scriptRuns';
import type { Cue } from './subs';

export const RUN_FAMILY = { ar: 'KT Run Arabic', lat: 'KT Run Latin' } as const;
/** Whether any line has both an Arabic and a Latin run. */
export const mixesScripts = (cues: Cue[]): boolean => cues.some((c) => { const s = new Set(scriptRuns(c.text).map((r) => r[0]).filter(Boolean)); return s.has('ar') && s.has('lat'); });
const time = (s: number): string => { const cs = Math.max(0, Math.round(s * 100)); const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, sec = Math.floor(cs / 100) % 60, c = cs % 100; return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(c).padStart(2, '0')}`; };
const esc = (s: string): string => s.replace(/\\/g, '\\​').replace(/\{/g, '(').replace(/\}/g, ')');
/** One line's text with a font tag at each run (a line break kept as \N). */
export function runLine(text: string): string {
  return text.split('\n').map((l) => scriptRuns(l).map(([sc, s]) => (sc ? `{\\fn${RUN_FAMILY[sc]}}` : '') + esc(s)).join('')).join('\\N');
}
export function cuesToRunAss(cues: Cue[]): string {
  const head = '[Script Info]\nScriptType: v4.00+\nPlayResX: 384\nPlayResY: 288\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,16,&Hffffff,&Hffffff,&H0,&H0,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,-1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
  return head + cues.map((c) => `Dialogue: 0,${time(c.start)},${time(c.end)},Default,,0,0,0,,${c.top ? '{\\an8}' : ''}${runLine(c.text)}`).join('\n') + '\n';
}
/** Every style's Encoding made -1, so libass (mpv, the page's renderer, ffmpeg's burn) lays each line out in the
 *  direction of its first strong letter: with any other Encoding it is always left to right, and an Arabic line with a
 *  Latin word comes out reversed. Lines, their tags and their RLE/RLM marks are left as they are. */
export function autoBaseDir(ass: string): string {
  let sect = ''; let col = -1;
  return ass.split(/(\r?\n)/).map((l) => {
    const t = l.trim(); if (/^\[.*\]$/.test(t)) { sect = t.toLowerCase(); col = -1; return l; }
    if (!/^\[v4\+? styles\]$/.test(sect)) return l;
    const m = /^(Format|Style)\s*:(.*)$/i.exec(t); if (!m) return l;
    const f = m[2].split(',');
    if (m[1].toLowerCase() === 'format') { col = f.findIndex((x) => x.trim().toLowerCase() === 'encoding'); return l; }
    if (col < 0 || col >= f.length || f[col].trim() === '-1') return l;
    f[col] = '-1'; return `${m[1]}:${f.join(',')}`;
  }).join('');
}

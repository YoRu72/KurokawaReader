// A subtitle line cut into script runs, so each run is drawn by its own font: a digit, a space or a punctuation mark
// belongs to the run it sits in — the strong letter before it (as the bidi algorithm reads it), or the one after it at
// the start of the line. «Line 2 of» is all Latin (the 2 drawn by the Latin font); «الحلقة 2 من» all Arabic.
export type Script = 'ar' | 'lat' | '';
const AR = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const LETTER = /\p{L}/u;
/** A character's script: Arabic (letters and Arabic-Indic digits), another script's letter, or neutral (''). */
export const scriptOf = (ch: string): Script => (AR.test(ch) ? 'ar' : LETTER.test(ch) ? 'lat' : '');
/** The runs of a line, in order: [script, text]; a line with no letter at all is one neutral run. */
export function scriptRuns(text: string): [Script, string][] {
  const chars = [...text]; const own = chars.map(scriptOf); const out: [Script, string][] = [];
  const first = own.find((s) => s) ?? ''; let cur: Script = first;
  chars.forEach((c, i) => { if (own[i]) cur = own[i]; const l = out[out.length - 1]; if (l && l[0] === cur) l[1] += c; else out.push([cur, c]); });
  return out;
}

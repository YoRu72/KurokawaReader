// The faces a quote picture is printed in: its own (lay.ts), or those the reader chose in their place («Customise», custom.ts) — the
// font they read in, one of their own, another of the app's. Whichever it is, it is set to look as large as the picture's own one,
// and is slanted only where it has slanted letters of its own: an upright one is not pushed over.
import { wearFont, type FontScript } from '../fonts';
import { fontNamed, getSettings } from '../settings';
import { ensureFont } from '../slim';

export const PARTS = ['quote', 'reply', 'names'] as const;
export type PartName = (typeof PARTS)[number];
/** What was chosen, by the script of the words and the part of the picture: `reading`, the font the reader reads in, or one as the
 *  settings' lists name it. None: the picture's own. */
export type Fonts = Partial<Record<FontScript, Partial<Record<PartName, string>>>>;
/** A choice as it is set: its family and weight, whether its letters slant, how much larger or smaller than the picture's own face
 *  it is set, how tall its words stand (in sizes), and, for the names, whether it has small capitals (`small`): without, its words
 *  are set in its capitals, made as small. */
export interface Choice { family: string; weight: number; slants: boolean; size: number; tall: number; small: boolean }

const READ_IN = { latin: 'latinFont', arabic: 'arabicFont', cjk: 'cjkFont' } as const;
const meant = (s: FontScript, v: string): string => (v === 'reading' ? getSettings()[READ_IN[s]] : v);
/** The font a choice stands for. Null: the picture's own (nothing chosen; the book's own font to read in; one no longer here). */
export function choiceOf(s: FontScript, v?: string): Choice | null {
  const family = typeof v === 'string' && v ? fontNamed(s, meant(s, v)) : 'inherit';
  return family === 'inherit' ? null : { family, weight: v === 'reading' ? getSettings().fontWeight || 400 : 400, slants: false, size: 1, tall: 0, small: false };
}
/** Its files brought to the page: false when they cannot be had. */
export const bring = (s: FontScript, v: string): Promise<boolean> => { const x = meant(s, v); return x.startsWith('custom:') ? wearFont(x.slice(7)) : ensureFont(fontNamed(s, x)); };

const bare = (family: string): string => family.replace(/^\s*['"]|['"]\s*$/g, '');
/** Whether a family has slanted letters of its own. (One that the page did not bring, a system's: its slanted letters are not as
 *  wide as its upright ones, while those a browser slants are.) */
function slants(family: string, ctx: CanvasRenderingContext2D): boolean {
  const faces = [...document.fonts].filter((f) => bare(f.family) === bare(family)); if (faces.length) return faces.some((f) => f.style !== 'normal');
  const [i, r] = ['italic ', ''].map((x) => { ctx.font = `${x}100px ${family}`; return ctx.measureText(LINE.latin).width; }); return Math.abs(i - r) > 0.5;
}
const LINE = { latin: 'the quick brown fox jumps over a lazy dog', arabic: 'العلم في الصغر كالنقش على الحجر' };
/** `c` measured beside the picture's own face for the words it prints. `said`: words as that part has them (`caps`: in small capitals),
 *  100 px large, in the choice or, when it is null, in the picture's own face. (Chinese, Japanese and Korean signs fill the same
 *  square in every face.) */
export function measure(c: Choice, script: FontScript, words: string, caps: boolean, said: (s: string, c: Choice | null) => TextMetrics, ctx: CanvasRenderingContext2D): void {
  c.slants = script === 'latin' && slants(c.family, ctx); c.small = caps;
  // (Some fonts have small capitals for a few letters alone, or none for figures: the others would stand half as high again.)
  if (caps) { const high = said('h', c).actualBoundingBoxAscent; c.small = [...new Set(words.normalize('NFD').match(/[\p{Lu}\p{Ll}\p{Nd}&]/gu))].every((x) => Math.abs(said(x, c).actualBoundingBoxAscent / high - 1) < 0.15); }
  const letters = script === 'latin' && /[a-z]{2}/i.test(words), line = script === 'arabic' ? LINE.arabic : letters ? LINE.latin : words.slice(0, 200);
  const at = (x: Choice | null): number => { const w = said(line, x).width; return letters ? Math.sqrt(w * said('x', x).actualBoundingBoxAscent) : w; };
  const k = script === 'cjk' ? 1 : at(null) / at(c); c.size = k > 0 && k < Infinity ? Math.min(1.35, Math.max(caps && !c.small ? 0.4 : 0.7, k)) : 1;
  const m = said(words, c); c.tall = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100;
}

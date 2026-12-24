// The words a font is shown in: the user's own line, one in Arabic and one in Latin letters, kept on the device; a font
// that has neither is shown in letters it does have, so no row is ever drawn in another font without saying so. And
// all the letters of a script a font has, for its page. Pure but for the storage handed in; tests/fontspagelogic.cjs.
import { SCRIPTS, type ScriptName } from '../../../../shared/font-ts/facts';

export type Written = 'arabic' | 'latin';
export interface Samples { arabic: string; latin: string; /** The line looked at now. */ on: Written }
const KEY = 'kt.fonts.sample'; const MAX = 120;
export const FIRST: Record<Written, string> = { arabic: 'أهلًا بكم في عالم الخطوط', latin: 'The quick brown fox' };
/** A line for the fonts that write neither: each script's own greeting or first letters. */
const OWN: Partial<Record<ScriptName, string>> = {
  kana: 'こんにちは アイウエオ', han: '你好 天地玄黄', hangul: '안녕하세요', cyrillic: 'Привет, мир', greek: 'Καλημέρα κόσμε', hebrew: 'שלום עולם', thai: 'สวัสดี กขคงจ', devanagari: 'नमस्ते अआइई', bengali: 'নমস্কার কখগ', tamil: 'வணக்கம் அஆஇ', armenian: 'Բարեւ աբգդ', georgian: 'გამარჯობა აბგდ',
};
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export const writtenIn = (s: string): Written => (/[\u0600-\u06ff]/.test(s) ? 'arabic' : 'latin');
export function loadSamples(s: Store, arabicFirst: boolean): Samples {
  let v: Partial<Samples> = {}; try { const j: unknown = JSON.parse(s.getItem(KEY) ?? '{}'); if (j && typeof j === 'object') v = j as Partial<Samples>; } catch { /* spoilt: the first ones */ }
  const text = (x: unknown, w: Written): string => (typeof x === 'string' && x.trim() ? x.slice(0, MAX) : FIRST[w]);
  return { arabic: text(v.arabic, 'arabic'), latin: text(v.latin, 'latin'), on: v.on === 'arabic' || v.on === 'latin' ? v.on : arabicFirst ? 'arabic' : 'latin' };
}
/** The user's line typed: kept as the Arabic or the Latin one by its letters; emptied, the first one again. */
export function typed(s: Samples, text: string): Samples { const x = text.replace(/\s+/g, ' ').slice(0, MAX); if (!x.trim()) return { ...s, [s.on]: FIRST[s.on] }; const w = writtenIn(x); return { ...s, [w]: x, on: w }; }
export function saveSamples(s: Store, v: Samples): void { try { s.setItem(KEY, JSON.stringify({ ...(v.arabic !== FIRST.arabic ? { arabic: v.arabic } : {}), ...(v.latin !== FIRST.latin ? { latin: v.latin } : {}), on: v.on })); } catch { /* full */ } }
/** The line for a font that writes these scripts (none known yet: the user's own). */
export function lineFor(scripts: ScriptName[], s: Samples): { text: string; dir: 'rtl' | 'ltr' } {
  const other: Written = s.on === 'arabic' ? 'latin' : 'arabic'; const w = !scripts.length || scripts.includes(s.on) ? s.on : scripts.includes(other) ? other : null;
  if (w) return { text: s[w], dir: w === 'arabic' ? 'rtl' : 'ltr' };
  const own = scripts.map((x) => [x, OWN[x]] as const).find(([, y]) => y); return own ? { text: own[1]!, dir: own[0] === 'hebrew' ? 'rtl' : 'ltr' } : { text: s[s.on], dir: s.on === 'arabic' ? 'rtl' : 'ltr' };
}

/* ---------- the letters of a script ---------- */
const range = (a: string, z: string): number[] => { const x = a.codePointAt(0)!, y = z.codePointAt(0)!; return Array.from({ length: y - x + 1 }, (_, i) => x + i); };
/** The order a script is learnt in, where its code order is not that; digits and marks after the letters. */
const ORDER: Partial<Record<ScriptName, number[]>> = {
  arabic: [...[...'ابتثجحخدذرزسشصضطظعغفقكلمنهويءآأإؤئةى'].map((c) => c.codePointAt(0)!), ...range('٠', '٩'), ...[...'،؛؟'].map((c) => c.codePointAt(0)!), ...[...'پچژگڤک'].map((c) => c.codePointAt(0)!)],
  latin: [...range('A', 'Z'), ...range('a', 'z'), ...range('0', '9'), ...[...'.,:;!?&@#%()-«»“”'].map((c) => c.codePointAt(0)!)],
};
/** Every letter of a script the font has, in its own order. `max`: a script of thousands comes in parts. */
export function lettersOfScript(script: ScriptName, has: (cp: number) => boolean, from = 0, max = 240): { letters: string[]; more: boolean } {
  const first = ORDER[script] ?? []; const seen = new Set(first); const out: string[] = []; let at = 0;
  const take = (cp: number): boolean => { if (!has(cp)) return true; if (at++ < from) return true; if (out.length >= max) return false; out.push(String.fromCodePoint(cp)); return true; };
  for (const cp of first) if (!take(cp)) return { letters: out, more: true };
  for (const [a, z] of SCRIPTS[script].ranges) for (let cp = a; cp <= z; cp++) if (!seen.has(cp) && !take(cp)) return { letters: out, more: true };
  return { letters: out, more: false };
}

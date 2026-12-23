// Family names made comparable, so «Foo-Bold», «foo bold» and «FooBold» meet as one family: case, spaces, dashes and
// underscores, a vertical «@», marks and trailing style words (weights, slants) set aside. Suffixes that name a
// different cut — «MT», «Std», «Pro», «LT», a width such as «Condensed» — are kept: «Foo Pro» is not «Foo».

/** Trailing words that only name a face of the family. */
const STYLE = new Set(['regular', 'normal', 'book', 'roman', 'plain', 'bold', 'italic', 'oblique', 'slanted', 'light', 'thin', 'hairline', 'medium', 'heavy', 'black', 'semibold', 'demibold', 'extrabold', 'ultrabold', 'extralight', 'ultralight', 'semilight', 'extrablack', 'ultrablack', 'bolditalic', 'lightitalic', 'mediumitalic', 'blackitalic', 'it', 'bd', 'rg']);
/** Words that only qualify a style word before them («Extra Bold»). */
const QUALIFIER = new Set(['extra', 'ultra', 'semi', 'demi', 'super']);

/** The words of a name: split at spaces, dashes, underscores, dots and lower→upper case changes. */
function words(s: string): string[] {
  return s.trim().replace(/^@/, '').normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/[\s\-_.,]+/g, ' ').trim().toLowerCase()
    .split(' ').map((w) => w.replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean);
}
/** A family name as compared ('' for a name with no letters or digits — it never matches). */
export function normFamily(name: string): string {
  const w = words(name);
  let styled = false;
  while (w.length > 1) {
    const last = w[w.length - 1];
    if (STYLE.has(last) || /^[1-9]00$/.test(last) || /^w[1-9]$/.test(last)) { w.pop(); styled = true; continue; }
    if (styled && QUALIFIER.has(last)) { w.pop(); continue; }
    break;
  }
  return w.join('');
}
/** Families the user never wants fetched, kept or offered as a stand-in (each by the start of a word of its name). */
const NEVER = ['amiri'];
const NEVER_AR = /^(ال)?[اأ]ميري/;
/** Whether a family is one of those, whatever stands before the name (a foundry's mark, «خط»…) and in Arabic letters
 *  too: never asked of any source, never offered, a file naming it never kept. */
export const isBlocked = (name: string): boolean => { const n = normFamily(name); return !!n && (NEVER.some((x) => n.startsWith(x)) || words(name).some((w) => NEVER.some((x) => w.startsWith(x)) || NEVER_AR.test(w))); };
/** Whether two names are the same family once normalised. */
export const sameFamily = (a: string, b: string): boolean => { const x = normFamily(a); return !!x && x === normFamily(b); };

/** The families a subtitle names that the app cannot supply (its stored fonts, the user's fonts folder, a computer's
 *  installed fonts), each once (by its normalised name), as the subtitle writes them. */
export async function missingFor(ass: string): Promise<string[]> {
  const F = await import('../fonts');
  const have = await F.availableFor(ass);
  for (const u of Object.values(have)) try { URL.revokeObjectURL(u); } catch { /* not one */ }
  // (Fonts embedded in the subtitle itself — its [Fonts] part — are there: never asked of a source.)
  const own = new Set((await import('../assFonts')).assSectionFonts(ass).flatMap((f) => F.familyNames(f.bytes)).map(normFamily));
  const seen = new Set<string>(); const out: string[] = [];
  for (const fam of F.fontsUsed(ass)) {
    const n = normFamily(fam); if (!n || seen.has(n)) continue; seen.add(n);
    if (!have[fam.toLowerCase()] && !own.has(n)) out.push(fam);
  }
  return out;
}

/** The script subsets a subtitle's text needs (its events only, when it has an [Events] part), latin always: Arabic
 *  letters → 'arabic'; kana → 'japanese'; Hangul → 'korean'; Han without kana → 'chinese-simplified'; Cyrillic,
 *  Greek, Hebrew, Thai by their letters. Override tags ({…}) are not text. */
export function subsetsFor(text: string): string[] {
  const at = text.search(/^\[Events\]/im); const s = (at >= 0 ? text.slice(at) : text).replace(/\{[^}]*\}/g, '');
  const out = new Set<string>(['latin']);
  if (/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/.test(s)) out.add('arabic');
  const kana = /[぀-ヿㇰ-ㇿ]/.test(s);
  if (kana) out.add('japanese');
  if (/[가-힯ᄀ-ᇿ㄰-㆏]/.test(s)) out.add('korean');
  if (!kana && /[一-鿿㐀-䶿]/.test(s)) out.add('chinese-simplified');
  if (/[Ѐ-ӿ]/.test(s)) out.add('cyrillic');
  if (/[Ͱ-Ͽ]/.test(s)) out.add('greek');
  if (/[֐-׿]/.test(s)) out.add('hebrew');
  if (/[฀-๿]/.test(s)) out.add('thai');
  return [...out];
}

const WEIGHTS: Record<string, number> = { thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300, semilight: 350, regular: 400, normal: 400, book: 400, roman: 400, plain: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900, extrablack: 950, ultrablack: 950 };
/** A name with its trailing style words taken off, as written («Roboto Medium» → «Roboto», «29LT Bukra Bold» → «29LT
 *  Bukra»); the name itself when it has none. Sources are asked by it when the whole name is not theirs. */
export function baseName(name: string): string {
  const t = name.trim().replace(/^@/, '').split(/[\s_]+/).filter(Boolean); let styled = false;
  while (t.length > 1) { const w = t[t.length - 1].toLowerCase().replace(/[^a-z0-9]/g, ''); if (STYLE.has(w) || /^[1-9]00$/.test(w) || /^w[1-9]$/.test(w)) { t.pop(); styled = true; continue; } if (styled && QUALIFIER.has(w)) { t.pop(); continue; } break; }
  if (styled || t.length !== 1) return t.join(' ');
  // (A style glued on — «Roboto-Bold», «OpenSans-BoldItalic», «LatoBlack»: the family before it, its words spaced.)
  const g = /^(.*?[A-Za-z0-9])(?:-|(?<=[a-z])(?=[A-Z]))((?:Extra|Ultra|Semi|Demi)?(?:Bold|Light|Black|Thin|Medium|Heavy|Regular|Book)?(?:Italic|Oblique)?)$/.exec(t[0]);
  return g && g[2] ? g[1].replace(/-/g, ' ').replace(/(?<=[a-z])(?=[A-Z])/g, ' ') : t.join(' ');
}
/** The weight a name asks for by its trailing words («Roboto Medium» → 500; «Extra Bold» → 800); null for none or a
 *  plain one (Regular). */
export function weightOf(name: string): number | null {
  const t = name.trim().replace(/(?<=[a-z])(?=(?:Extra|Ultra|Semi|Demi)?(?:Bold|Light|Black|Thin|Medium|Heavy)\b)/g, ' ').replace(/\b[Ww]([1-9])$/, '$100').split(/[\s_-]+/).map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')); let w: number | null = null;
  for (let i = t.length - 1; i > 0; i--) { const two = WEIGHTS[t[i - 1] + t[i]]; const one = WEIGHTS[t[i]] ?? WEIGHTS[t[i].replace(/(italic|oblique)$/, '')]; if (two && i > 1) { w = two; break; } if (one) { w = one; break; } if (/^[1-9]00$/.test(t[i])) { w = Number(t[i]); break; } if (!STYLE.has(t[i])) break; }
  return w === 400 ? null : w;
}
/** The script subsets of the lines a family draws in a subtitle (its styles' lines and the runs its \fn tags start),
 *  latin always; null when the text never names it. */
export function subsetsOfFamily(ass: string, family: string): string[] | null {
  const r = runsOf(ass, normFamily(family)); return r.named ? subsetsFor(`[Events]\n${r.runs.join(' ')}`) : null;
}
/** Whether a family's lines in a subtitle are mostly in Arabic letters (counted, as the player's fallback decides);
 *  null when the text never names it or it draws no letters. */
export function arabicRuns(ass: string, family: string): boolean | null {
  const r = runsOf(ass, normFamily(family)); if (!r.named) return null; let a = 0, l = 0;
  for (const s of r.runs) { a += (s.match(/[؀-ۿݐ-ݿﭐ-﻿]/g) ?? []).length; l += (s.match(/[A-Za-zÀ-ɏ]/g) ?? []).length; }
  return a + l ? a >= l : null;
}
/** Whether a family draws any text in a subtitle's lines (a style no line uses, or only drawings: false); null when
 *  the text has no lines at all (only its head was read) — not known. */
export function drawsText(ass: string, family: string): boolean | null {
  const r = runsOf(ass, normFamily(family)); return r.dialogues ? r.runs.some((s) => s.replace(/\s+/g, '') !== '') : null;
}
/** The letters a family draws in a subtitle (each once, at most `max`); '' when it draws none, null when that is not
 *  known: no lines were read, or the text never names it. */
export function lettersOf(ass: string, family: string, max = 240): string | null {
  const r = runsOf(ass, normFamily(family)); return r.named && r.dialogues ? [...new Set(r.runs.join('').replace(/\s+/g, ''))].slice(0, max).join('') : null;
}
/** The text a family draws in a subtitle (its styles' lines, the runs its \\fn tags start) and whether it is named at all. */
function runsOf(ass: string, want: string): { named: boolean; runs: string[]; dialogues: boolean } {
  const fonts = new Map<string, string>(); let sFmt: string[] = []; let eFmt: string[] = []; let sec = ''; const runs: string[] = []; let named = false; let dialogues = false;
  for (const raw of ass.split('\n')) {
    const line = raw.replace(/\r$/, ''); const m = /^\s*\[(.+)\]\s*$/.exec(line); if (m) { sec = m[1].toLowerCase(); continue; }
    if (/^Format:/i.test(line)) { const f = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); if (sec.includes('style')) sFmt = f; else if (sec === 'events') eFmt = f; continue; }
    if (/^Style:/i.test(line)) { const p = line.slice(6).split(','); const ni = Math.max(0, sFmt.indexOf('name')); const fi = sFmt.indexOf('fontname'); const f = normFamily(p[fi >= 0 ? fi : 1] ?? ''); fonts.set((p[ni] ?? '').trim().toLowerCase(), f); if (want && f === want) named = true; continue; }
    if (!/^Dialogue:/i.test(line) || runs.length > 2000) continue;
    const fmt = eFmt.length ? eFmt : ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    const parts = line.slice(line.indexOf(':') + 1).split(','); const ti = fmt.indexOf('text'); if (ti < 0 || parts.length <= ti) continue;
    const base = fonts.get((parts[Math.max(0, fmt.indexOf('style'))] ?? '').trim().replace(/^\*/, '').toLowerCase()) ?? fonts.get('default') ?? '';
    let cur = base; let drawing = false; dialogues = true;
    for (const seg of parts.slice(ti).join(',').split(/(\{[^}]*\})/)) {
      // (\p1 and up: what follows is a drawing — its m/l/b commands are not letters.)
      if (seg.startsWith('{')) { for (const t of seg.matchAll(/\\(fn|r|p)([^\\}]*)/g)) { if (t[1] === 'p') { if (/^\s*\d+\s*$/.test(t[2])) drawing = Number(t[2]) > 0; continue; } cur = t[1] === 'fn' ? (t[2].trim() ? normFamily(t[2]) : base) : (t[2].trim() ? (fonts.get(t[2].trim().toLowerCase()) ?? base) : base); if (want && cur === want) named = true; } continue; }
      if (want && cur === want && seg && !drawing) runs.push(seg.replace(/\\[Nnh]/g, ' '));
    }
  }
  return { named, runs, dialogues };
}

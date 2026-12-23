// The facts of one font file, for its page and for telling two files apart: every name it goes by, its maker, version
// and licence text as the file states them, its scripts and how many letters of each, its weight, width and slant, its
// size, and whether it is damaged — said by a word the page puts into a sentence. Duplicates among several files: the
// same bytes, or the same letters in two files (one renamed, or with other words inside). Pure.
import { cmapOf, faceKey, facesOf, nameId, namesOfFace, tableOf, u16, u32, type Cmap, type Face } from './sfnt';

export type ScriptName = 'latin' | 'arabic' | 'cyrillic' | 'greek' | 'hebrew' | 'thai' | 'devanagari' | 'kana' | 'han' | 'hangul' | 'vietnamese' | 'armenian' | 'georgian' | 'bengali' | 'tamil';
/** Each script's letters (the ranges counted) and the ones a line cannot do without. */
export const SCRIPTS: Record<ScriptName, { ranges: [number, number][]; need: number[] }> = {
  latin: { ranges: [[0x41, 0x5a], [0x61, 0x7a], [0xc0, 0xd6], [0xd8, 0xf6], [0xf8, 0x24f]], need: [...'AZaz'].map((c) => c.charCodeAt(0)) },
  vietnamese: { ranges: [[0x1ea0, 0x1ef9]], need: [0x1ea1, 0x1ebf, 0x1ed9] },
  arabic: { ranges: [[0x620, 0x64a], [0x66e, 0x66f], [0x671, 0x6d3], [0x6fa, 0x6ff], [0x750, 0x77f], [0x8a0, 0x8c9]], need: [0x627, 0x628, 0x62a, 0x644, 0x645, 0x64a, 0x643, 0x647, 0x629] },
  cyrillic: { ranges: [[0x400, 0x52f]], need: [0x410, 0x42f, 0x430, 0x44f] }, greek: { ranges: [[0x386, 0x3ff]], need: [0x391, 0x3a9, 0x3b1, 0x3c9] },
  hebrew: { ranges: [[0x5d0, 0x5ea]], need: [0x5d0, 0x5ea] }, thai: { ranges: [[0xe01, 0xe30], [0xe40, 0xe46]], need: [0xe01, 0xe2e] }, devanagari: { ranges: [[0x904, 0x939], [0x958, 0x961]], need: [0x905, 0x915] },
  bengali: { ranges: [[0x985, 0x9b9]], need: [0x985, 0x995] }, tamil: { ranges: [[0xb85, 0xbb9]], need: [0xb85, 0xb95] }, armenian: { ranges: [[0x531, 0x586]], need: [0x531, 0x561] }, georgian: { ranges: [[0x10a0, 0x10ff]], need: [0x10d0] },
  kana: { ranges: [[0x3041, 0x3096], [0x30a1, 0x30fa]], need: [0x3042, 0x30a2] }, han: { ranges: [[0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff], [0x20000, 0x2ffff]], need: [0x4e00, 0x4e2d, 0x65e5] }, hangul: { ranges: [[0xac00, 0xd7a3]], need: [0xac00, 0xd55c] },
};
/** One script of a font: how many of its letters it has, and whether the ones no line can do without are there. */
export interface ScriptCount { script: ScriptName; letters: number; whole: boolean }
export function scriptsOf(c: Cmap | null): ScriptCount[] {
  if (!c) return []; const out: ScriptCount[] = [];
  for (const [script, s] of Object.entries(SCRIPTS) as [ScriptName, (typeof SCRIPTS)[ScriptName]][]) {
    let n = 0; for (const [a, z] of s.ranges) for (const [x, y] of c.ranges) { const from = Math.max(a, x), to = Math.min(z, y); for (let k = from; k <= to; k++) if (c.glyph(k)) n++; }
    if (n) out.push({ script, letters: n, whole: s.need.every((k) => c.glyph(k) > 0) });
  }
  return out.sort((a, b) => Number(b.whole) - Number(a.whole) || b.letters - a.letters);
}

/** What is wrong with a file. `notFont`: not a font at all; `cut`: a part it names lies past its end (a download that
 *  broke off); `noLetters`: no letters drawn or none mapped; `noName`: it has no name (nothing can ask for it);
 *  `changed`: its letters are not the ones it was saved with (its own check number says so) — it may still draw. */
export type Damage = 'notFont' | 'cut' | 'noLetters' | 'noName' | 'changed';
/** The kinds a player cannot draw a line with. */
export const isBroken = (d: Damage[]): boolean => d.some((x) => x !== 'changed' && x !== 'noName');
export function damageOf(b: Uint8Array): Damage[] {
  const fs = facesOf(b); if (!fs.length) return ['notFont']; const out = new Set<Damage>();
  for (const f of fs) {
    if (!f.tables.length || f.tables.length < u16(b, f.base + 4) || f.tables.some((t) => t.off + t.len > b.length)) out.add('cut');
    const has = (t: string) => f.tables.some((x) => x.tag === t && x.len > 0);
    if (!has('cmap') || !(has('glyf') || has('CFF ') || has('CFF2') || has('CBDT') || has('sbix') || has('COLR') || has('EBDT')) || (!out.has('cut') && !(cmapOf(b, f)?.ranges.length))) out.add('noLetters');
    if (!namesOfFace(b, f).some((n) => n.id === 1 || n.id === 4 || n.id === 6 || n.id === 16)) out.add('noName');
    if (!out.has('cut')) for (const t of f.tables) if ((t.tag === 'glyf' || t.tag === 'CFF ') && t.sum) { let s = 0; const e = t.off + t.len; for (let i = t.off; i < e; i += 4) s = (s + (((b[i] ?? 0) << 24) >>> 0) + ((i + 1 < e ? b[i + 1] : 0) << 16) + ((i + 2 < e ? b[i + 2] : 0) << 8) + (i + 3 < e ? b[i + 3] : 0)) >>> 0; if (s !== t.sum) out.add('changed'); }
  }
  return [...out];
}

export type LicenceKind = 'open' | 'free' | 'personal' | 'paid' | 'unknown';
/** What a licence's words allow, as far as they say it: an open licence, free use, personal use only, or bought. */
export function licenceKind(text: string): LicenceKind {
  if (/\bOFL\b|open font licen[sc]e|apache licen[sc]e|ubuntu font licen[sc]e|public domain|\bCC0\b|\bMIT licen[sc]e|creative commons (zero|attribution)|\bGPL|general public licen[sc]e|bitstream vera/i.test(text)) return 'open';
  if (/personal use( only)?|non-?commercial|not for commercial/i.test(text)) return 'personal';
  if (/freeware|free (for|to) (use|commercial|personal and commercial)|100% free|مجاني/i.test(text)) return 'free';
  return /may not be (copied|redistributed|distributed|reproduced)|end[- ]user licen[sc]e|\bEULA\b|purchased|licensed (to|for)/i.test(text) ? 'paid' : 'unknown';
}

export interface FaceFacts { family: string; style: string; full: string; weight: number; width: number; italic: boolean; mono: boolean; glyphs: number }
export interface FontFacts {
  kind: 'ttf' | 'otf' | 'ttc' | null; size: number;
  /** Every family, full and PostScript name, in every language it states them, the one a subtitle asks by first. */
  names: string[];
  family: string; style: string;
  version?: string; maker?: string; designer?: string; vendor?: string; copyright?: string; trademark?: string;
  licence?: string; licenceUrl?: string; licenceKind: LicenceKind;
  weight: number; /** 1 (narrowest) to 9; 5 is normal. */ width: number; italic: boolean; mono: boolean; variable: boolean; /** A variable font's lightest and heaviest. */ weights?: [number, number];
  glyphs: number; scripts: ScriptCount[]; /** A collection's faces, each one's names. */ faces: FaceFacts[];
  damage: Damage[]; /** What it draws, whatever it is called (sfnt.ts faceKey). */ key: string;
  /** Where it came from: filled by who has the file (a source's name, a folder's path). */ from?: string; fetchedAt?: number;
}
function faceFacts(b: Uint8Array, f: Face): FaceFacts {
  const n = namesOfFace(b, f); const os = tableOf(b, f, 'OS/2'), post = tableOf(b, f, 'post'), head = tableOf(b, f, 'head'), maxp = tableOf(b, f, 'maxp');
  const family = nameId(n, 16, 1) ?? '', style = nameId(n, 17, 2) ?? ''; const wc = os ? u16(os, 4) : 0;
  return { family, style, full: nameId(n, 4) ?? `${family} ${style}`.trim(), weight: wc >= 1 && wc <= 1000 ? (wc < 10 ? wc * 100 : wc) : head && u16(head, 44) & 1 ? 700 : 400, width: os ? Math.min(9, Math.max(1, u16(os, 6) || 5)) : 5,
    italic: !!((os && os.length >= 64 && u16(os, 62) & 1) || (head && u16(head, 44) & 2)), mono: !!((post && u32(post, 12)) || (os && os.length > 36 && os[32] === 2 && os[35] === 9)), glyphs: maxp ? u16(maxp, 4) : 0 };
}
/** Everything a font file says of itself. */
export function factsOf(b: Uint8Array, from?: { from?: string; fetchedAt?: number }): FontFacts {
  const fs = facesOf(b); const f = fs[0]; const damage = damageOf(b);
  if (!f) return { kind: null, size: b.length, names: [], family: '', style: '', licenceKind: 'unknown', weight: 400, width: 5, italic: false, mono: false, variable: false, glyphs: 0, scripts: [], faces: [], damage, key: '', ...from };
  const n = namesOfFace(b, f); const faces = fs.map((x) => faceFacts(b, x)); const all = fs.flatMap((x) => namesOfFace(b, x)); const one = faces[0]; const os = tableOf(b, f, 'OS/2'); const fvar = tableOf(b, f, 'fvar');
  const names = [...new Set([1, 16, 4, 6].flatMap((id) => all.filter((x) => x.id === id).map((x) => x.text)))];
  let weights: [number, number] | undefined; if (fvar) { const at = u16(fvar, 4), size = u16(fvar, 10); for (let i = 0; i < u16(fvar, 8); i++) { const r = at + i * size; if (String.fromCharCode(...fvar.subarray(r, r + 4)) === 'wght') weights = [Math.round(u32(fvar, r + 4) / 65536), Math.round(u32(fvar, r + 12) / 65536)]; } }
  const licence = nameId(n, 13), licenceUrl = nameId(n, 14), copyright = nameId(n, 0); const vendor = os && os.length >= 62 ? String.fromCharCode(...os.subarray(58, 62)).replace(/[^\x21-\x7e]/g, '') : '';
  const opt = { version: nameId(n, 5)?.replace(/^version\s+/i, ''), maker: nameId(n, 8), designer: nameId(n, 9), vendor: vendor || undefined, copyright, trademark: nameId(n, 7), licence, licenceUrl, weights };
  return { kind: fs.length > 1 || String.fromCharCode(b[0], b[1], b[2], b[3]) === 'ttcf' ? 'ttc' : (f.ver as 'ttf' | 'otf'), size: b.length, names, family: one.family, style: one.style, ...(Object.fromEntries(Object.entries(opt).filter(([, v]) => v !== undefined)) as typeof opt),
    licenceKind: licenceKind([licence, licenceUrl, copyright].filter(Boolean).join('\n')), weight: one.weight, width: one.width, italic: one.italic, mono: one.mono, variable: !!fvar, glyphs: one.glyphs, scripts: scriptsOf(cmapOf(b, f)), faces, damage, key: faceKey(b), ...from };
}

/** Files that are the same font: the same bytes, or the same letters under two names or in two versions of the words
 *  inside. Each group once, `bytes` before `letters`. */
export function duplicatesOf<T extends { id: string; key: string; sha256?: string }>(files: T[]): { why: 'bytes' | 'letters'; files: T[] }[] {
  const out: { why: 'bytes' | 'letters'; files: T[] }[] = []; const by = new Map<string, T[]>();
  for (const f of files) if (f.key) by.set(f.key, [...(by.get(f.key) ?? []), f]);
  for (const g of by.values()) if (g.length > 1) out.push({ why: g.every((x) => x.sha256 && x.sha256 === g[0].sha256) ? 'bytes' : 'letters', files: g });
  return out.sort((a, b) => Number(a.why === 'letters') - Number(b.why === 'letters'));
}

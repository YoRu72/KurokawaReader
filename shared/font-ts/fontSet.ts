// (No system fonts) The subtitle font set mpv's libass is given: with its font provider off, libass fills a missing
// face or letter only from fonts of the SAME family name as the one asked (sub-font for a plain or unknown face), never
// across families — so a line mixing Arabic and Latin lost one script whatever else was in the fonts folder (Uthman
// has no Latin letters). The set is copies of the fonts in use, each renamed to the family mpv is given: that font
// itself first (the face a line starts in), then the main Arabic font (Bahij Nassim, Uthman meanwhile) and the app's
// Latin font (Inter), which fill the letters it lacks (tests/mpvreal.cjs draws a mixed line). Nothing but these fonts
// and the video's own is ever used. Pure: bytes in, bytes out.

const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const w16 = (b: Uint8Array, o: number, v: number): void => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; };
const w32 = (b: Uint8Array, o: number, v: number): void => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >> 16) & 255; b[o + 2] = (v >> 8) & 255; b[o + 3] = v & 255; };
const sum = (b: Uint8Array): number => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] ?? 0) << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0; return s; };
const utf16be = (s: string): Uint8Array => { const o = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) w16(o, i * 2, s.charCodeAt(i)); return o; };

/** A name table (format 0, Windows Unicode English) naming the font `family` / Regular, its full and PostScript
 *  names its own (`tag`). */
function nameTable(family: string, tag: string, style = 'Regular'): Uint8Array {
  const ps = `${family}-${tag}`.replace(/[^A-Za-z0-9-]/g, '');
  const recs: [number, string][] = [[1, family], [2, style], [3, ps], [4, `${family} ${tag}`], [6, ps]];
  const strs = recs.map(([, s]) => utf16be(s)); const head = 6 + recs.length * 12; const out = new Uint8Array(head + strs.reduce((a, s) => a + s.length, 0));
  w16(out, 0, 0); w16(out, 2, recs.length); w16(out, 4, head);
  let off = 0;
  recs.forEach(([id], i) => { const r = 6 + i * 12; w16(out, r, 3); w16(out, r + 2, 1); w16(out, r + 4, 0x409); w16(out, r + 6, id); w16(out, r + 8, strs[i].length); w16(out, r + 10, off); out.set(strs[i], head + off); off += strs[i].length; });
  return out;
}

/** The Latin companion's size beside Uthman: its letters drawn at this share of what they would be (Uthman's tall
 *  line box makes its own letters small; Inter at its own size towers over them — mpvreal.cjs draws a mixed line). */
export const LATIN_BESIDE_UTHMAN = 0.72;
/** A font's line box as libass sizes it (OS/2's Windows ascent and descent, as GDI): [ascent, descent], or null. */
export function lineBox(font: Uint8Array): [number, number] | null {
  if (font.length < 12) return null; const n = u16(font, 4);
  for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (String.fromCharCode(font[r], font[r + 1], font[r + 2], font[r + 3]) !== 'OS/2') continue; const o = u32(font, r + 8); if (o + 78 > font.length) return null; const a = u16(font, o + 74), d = u16(font, o + 76); return a + d > 0 ? [a, d] : null; }
  return null;
}
/** How a member is fitted to the face a line starts in: drawn at `scale` of its size, its line box in the same
 *  proportions as that face's `box` (so both sit on one baseline and the line is no taller). */
export interface SetFit { scale: number; box: [number, number] }

/** The weight of a set's member. libass (0.17.2 on) scores a face by 73 × the distance in weight / 256, cut to a whole
 *  number: steps under 4 all score alike, and the folder's order chose the face. Downwards, so that the first member is
 *  the nearest for a bold line (700) as well. */
export const setWeight = (rank: number): number => Math.max(100, 400 - 4 * rank);

/** A TrueType / OpenType font (not a collection, not WOFF) renamed into the set as its `rank`-th member: its family
 *  `family`, its weight 400 − 4 × rank (so with equal styles the first member is the face a line starts in). null when
 *  the bytes are not a single sfnt font. With `fit`, its line box (Windows, typographic and hhea ascent / descent —
 *  libass sizes a font by it) enlarged by 1 / scale and shared out as the first face's: its letters drawn smaller. */
export function intoSet(font: Uint8Array, rank: number, family: string, fit?: SetFit, keep?: { weight: number; italic: boolean }): Uint8Array | null {
  // (`keep`: the face's own weight and slant kept, its style named from them — asFamily.)
  const style = keep ? (keep.weight >= 600 ? (keep.italic ? 'Bold Italic' : 'Bold') : keep.italic ? 'Italic' : 'Regular') : 'Regular';
  const tagOf = keep ? `${style.replace(/\s+/g, '')}${keep.weight}` : `Set ${rank + 1}`; // (A name of another length than the sets before 0.28 had: the file grows, so a phone, which keeps one of the same name and size, takes the new one.)
  const own = fit ? lineBox(font) : null; let asc = 0, desc = 0;
  if (fit && own && fit.scale > 0 && fit.box[0] + fit.box[1] > 0) { const total = Math.round((own[0] + own[1]) / fit.scale); asc = Math.round(total * fit.box[0] / (fit.box[0] + fit.box[1])); desc = total - asc; }
  if (font.length < 12) return null; const ver = u32(font, 0);
  if (ver !== 0x00010000 && ver !== 0x4f54544f /* OTTO */ && ver !== 0x74727565 /* true */) return null;
  const n = u16(font, 4); if (n === 0 || 12 + n * 16 > font.length) return null;
  const tables: { tag: string; data: Uint8Array }[] = [];
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16; const tag = String.fromCharCode(font[r], font[r + 1], font[r + 2], font[r + 3]); const off = u32(font, r + 8), len = u32(font, r + 12);
    if (off + len > font.length) return null;
    let data: Uint8Array = font.slice(off, off + len);
    if (tag === 'name') data = nameTable(family, tagOf, style);
    else if (tag === 'OS/2' && data.length >= 6) { w16(data, 4, keep ? keep.weight : setWeight(rank)); if (asc && data.length >= 78) { w16(data, 68, asc); w16(data, 70, -desc); w16(data, 72, 0); w16(data, 74, asc); w16(data, 76, desc); } }
    else if (tag === 'hhea' && asc && data.length >= 10) { w16(data, 4, asc); w16(data, 6, -desc); w16(data, 8, 0); }
    else if (tag === 'head' && data.length >= 12) w32(data, 8, 0);
    tables.push({ tag, data });
  }
  if (!tables.some((t) => t.tag === 'name')) tables.push({ tag: 'name', data: nameTable(family, tagOf, style) });
  tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const count = tables.length; let size = 12 + count * 16; for (const t of tables) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size); w32(out, 0, ver); w16(out, 4, count);
  let p2 = 1, e = 0; while (p2 * 2 <= count) { p2 *= 2; e++; }
  w16(out, 6, p2 * 16); w16(out, 8, e); w16(out, 10, count * 16 - p2 * 16);
  let at = 12 + count * 16; let headAt = -1;
  tables.forEach((t, i) => {
    const r = 12 + i * 16; for (let k = 0; k < 4; k++) out[r + k] = t.tag.charCodeAt(k);
    w32(out, r + 4, sum(t.data)); w32(out, r + 8, at); w32(out, r + 12, t.data.length); out.set(t.data, at);
    if (t.tag === 'head') headAt = at; at += (t.data.length + 3) & ~3;
  });
  // (The whole font's checksum adjustment, as the format asks.)
  if (headAt >= 0) w32(out, headAt + 8, (0xb1b0afba - sum(out)) >>> 0);
  return out;
}

/** The names libass matches a face by: its family (name ID 1), full (4) and PostScript (6) names, Windows or Unicode
 *  platform. */
export function libassNames(font: Uint8Array): string[] {
  const out: string[] = []; if (font.length < 12) return out; const n = u16(font, 4);
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16; if (r + 16 > font.length) break;
    if (String.fromCharCode(font[r], font[r + 1], font[r + 2], font[r + 3]) !== 'name') continue;
    const t = u32(font, r + 8); if (t + 6 > font.length) break; const count = u16(font, t + 2), strs = t + u16(font, t + 4);
    for (let j = 0; j < count; j++) {
      const q = t + 6 + j * 12; if (q + 12 > font.length) break; const pid = u16(font, q), nid = u16(font, q + 6), len = u16(font, q + 8), so = strs + u16(font, q + 10);
      if ((pid !== 3 && pid !== 0) || ![1, 4, 6].includes(nid) || so + len > font.length) continue;
      let s = ''; for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(u16(font, so + k)); s = s.replace(/\0/g, '').trim(); if (s) out.push(s);
    }
  }
  return out;
}
/** A font renamed to `family` with its own weight and slant kept (OS/2's weight class and italic bit; the style name
 *  read from them), so libass finds it by the name a subtitle asks and still tells its faces apart. null: not a single
 *  sfnt font. */
export function asFamily(font: Uint8Array, family: string): Uint8Array | null { return intoSet(font, 0, family, undefined, faceStyle(font)); }
/** A face's weight class and italic bit (OS/2; 400 upright when it has none). */
export function faceStyle(font: Uint8Array): { weight: number; italic: boolean } {
  let weight = 400, italic = false;
  if (font.length >= 12) for (let i = 0, n = u16(font, 4); i < n; i++) { const r = 12 + i * 16; if (r + 16 > font.length) break; if (String.fromCharCode(font[r], font[r + 1], font[r + 2], font[r + 3]) !== 'OS/2') continue; const o = u32(font, r + 8); if (o + 64 <= font.length) { weight = u16(font, o + 4) || 400; italic = (u16(font, o + 62) & 1) === 1; } }
  return { weight, italic };
}
/** A member's file name: its rank and its family's own mark (`kt-set-1-<hash>.ttf`), so a set of another family never
 *  takes the place of this one's file (the phone's plugin keeps a file of the same name and size as it is). */
export function setFileName(rank: number, family: string, otf = false): string {
  let h = 0x811c9dc5; for (let i = 0; i < family.length; i++) h = Math.imul(h ^ family.charCodeAt(i), 0x01000193) >>> 0;
  return `kt-set-${rank + 1}-${h.toString(16).padStart(8, '0')}.${otf ? 'otf' : 'ttf'}`;
}
/** Whether the bytes are a CFF-flavoured OpenType font (the file then named .otf). */
export const isOtf = (b: Uint8Array): boolean => b.length >= 4 && u32(b, 0) === 0x4f54544f;

/** The script a subtitle track's language is written in, as far as the set's order cares: Arabic letters, Latin
 *  letters, or neither known (null: the order as it is). */
export type SetScript = 'arabic' | 'latin' | null;
const ARABIC_LANGS = /^(ar|ara|fa|per|fas|ur|urd|ps|pus|ku|kur|ckb|sd|snd|ug|uig)$/;
const LATIN_LANGS = /^(en|eng|fr|fre|fra|de|ger|deu|es|spa|it|ita|pt|por|nl|dut|nld|tr|tur|id|ind|ms|may|msa|vi|vie|pl|pol|sv|swe|no|nor|nb|nob|da|dan|fi|fin|cs|cze|ces|sk|slo|slk|ro|rum|ron|hu|hun|hr|hrv|sl|slv|et|est|lv|lav|lt|lit|tl|fil|tgl|ca|cat|eu|baq|eus|gl|glg|sq|alb|sqi|az|aze|uz|uzb|so|som|sw|swa|ha|hau|af|afr)$/;
export function scriptOfLang(lang: string | null | undefined): SetScript {
  const l = (lang ?? '').trim().toLowerCase().split(/[-_]/)[0];
  return ARABIC_LANGS.test(l) ? 'arabic' : LATIN_LANGS.test(l) ? 'latin' : null;
}
/** Whether a font has a glyph for every character of `text` (its cmap: format 4 or 12). */
export function hasChars(font: Uint8Array, text: string): boolean {
  if (font.length < 12) return false; const n = u16(font, 4); let cmap = -1;
  for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (r + 16 > font.length) return false; if (String.fromCharCode(font[r], font[r + 1], font[r + 2], font[r + 3]) === 'cmap') cmap = u32(font, r + 8); }
  if (cmap < 0 || cmap + 4 > font.length) return false;
  let sub = -1, fmt = 0; const tables = u16(font, cmap + 2);
  for (let i = 0; i < tables; i++) { const r = cmap + 4 + i * 8; if (r + 8 > font.length) break; const pid = u16(font, r), eid = u16(font, r + 2), off = cmap + u32(font, r + 4); if (off + 2 > font.length) continue; const f = u16(font, off);
    if ((pid === 3 && eid === 10 && f === 12) || (pid === 0 && f === 12)) { sub = off; fmt = 12; break; } if (((pid === 3 && eid === 1) || pid === 0) && f === 4 && fmt !== 12) { sub = off; fmt = 4; } }
  if (sub < 0) return false;
  const glyph = (c: number): boolean => {
    if (fmt === 12) { const groups = u32(font, sub + 12); for (let g = 0; g < groups; g++) { const r = sub + 16 + g * 12; if (r + 12 > font.length) return false; if (c >= u32(font, r) && c <= u32(font, r + 4)) return true; } return false; }
    const segs = u16(font, sub + 6) / 2; const ends = sub + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ranges = deltas + segs * 2;
    for (let s = 0; s < segs; s++) { if (c > u16(font, ends + s * 2)) continue; const st = u16(font, starts + s * 2); if (c < st) return false; const ro = u16(font, ranges + s * 2);
      if (!ro) return ((c + u16(font, deltas + s * 2)) & 0xffff) !== 0; const at = ranges + s * 2 + ro + (c - st) * 2; return at + 2 <= font.length && u16(font, at) !== 0; }
    return false;
  };
  for (const ch of text) if (!glyph(ch.codePointAt(0)!)) return false;
  return true;
}
/** The set's members ordered for a track's script: the first that has that script's letters and the digits put first
 *  (libass takes a character from the first member that has it, so a line's digits are then drawn in the font of the
 *  letters around them — an English line's in Inter, an Arabic line's in the Arabic font), the rest as they were. */
export function orderForScript<T extends { bytes: Uint8Array }>(members: T[], script: SetScript): T[] {
  const sample = script === 'latin' ? 'Aa0123456789' : script === 'arabic' ? 'بحث0123456789' : '';
  const i = sample ? members.findIndex((m) => hasChars(m.bytes, sample)) : -1;
  return i > 0 ? [members[i], ...members.slice(0, i), ...members.slice(i + 1)] : members;
}

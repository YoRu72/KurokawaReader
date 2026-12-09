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
function nameTable(family: string, tag: string): Uint8Array {
  const ps = `${family}-${tag}`.replace(/[^A-Za-z0-9-]/g, '');
  const recs: [number, string][] = [[1, family], [2, 'Regular'], [3, ps], [4, `${family} ${tag}`], [6, ps]];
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

/** A TrueType / OpenType font (not a collection, not WOFF) renamed into the set as its `rank`-th member: its family
 *  `family`, its weight 400 + rank (so with equal styles the first member is the face a line starts in). null when
 *  the bytes are not a single sfnt font. With `fit`, its line box (Windows, typographic and hhea ascent / descent —
 *  libass sizes a font by it) enlarged by 1 / scale and shared out as the first face's: its letters drawn smaller. */
export function intoSet(font: Uint8Array, rank: number, family: string, fit?: SetFit): Uint8Array | null {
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
    if (tag === 'name') data = nameTable(family, String(rank + 1));
    else if (tag === 'OS/2' && data.length >= 6) { w16(data, 4, 400 + rank); if (asc && data.length >= 78) { w16(data, 68, asc); w16(data, 70, -desc); w16(data, 72, 0); w16(data, 74, asc); w16(data, 76, desc); } }
    else if (tag === 'hhea' && asc && data.length >= 10) { w16(data, 4, asc); w16(data, 6, -desc); w16(data, 8, 0); }
    else if (tag === 'head' && data.length >= 12) w32(data, 8, 0);
    tables.push({ tag, data });
  }
  if (!tables.some((t) => t.tag === 'name')) tables.push({ tag: 'name', data: nameTable(family, String(rank + 1)) });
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

/** A member's file name: its rank and its family's own mark (`kt-set-1-<hash>.ttf`), so a set of another family never
 *  takes the place of this one's file (the phone's plugin keeps a file of the same name and size as it is). */
export function setFileName(rank: number, family: string, otf = false): string {
  let h = 0x811c9dc5; for (let i = 0; i < family.length; i++) h = Math.imul(h ^ family.charCodeAt(i), 0x01000193) >>> 0;
  return `kt-set-${rank + 1}-${h.toString(16).padStart(8, '0')}.${otf ? 'otf' : 'ttf'}`;
}
/** Whether the bytes are a CFF-flavoured OpenType font (the file then named .otf). */
export const isOtf = (b: Uint8Array): boolean => b.length >= 4 && u32(b, 0) === 0x4f54544f;

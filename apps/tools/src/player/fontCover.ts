// Whether a font file has the letters of a text: its character map (cmap formats 4 and 12) read from TrueType,
// OpenType or the first face of a collection. A WOFF/WOFF2 file or one that cannot be read answers null (not known).
// Pure; used where a font is taken only if it really draws the subtitle's script (fontSources.ts, subFallback.ts).

/** The letters worth checking in a text: up to `max` distinct ones outside Basic Latin's punctuation and digits. */
export function sampleOf(text: string, max = 24): number[] {
  const out = new Set<number>();
  for (const ch of text.replace(/\{[^}]*\}/g, '').replace(/\\[Nnh]/g, ' ')) {
    const c = ch.codePointAt(0)!; if (c < 0x41 || (c > 0x5a && c < 0x61) || (c > 0x7a && c < 0xc0) || (c >= 0x2000 && c < 0x2070) || (c >= 0x660 && c <= 0x669) || c === 0x60c || c === 0x61b || c === 0x61f) continue;
    out.add(c); if (out.size >= max) break;
  }
  return [...out];
}
/** Whether the text is mostly Arabic-script letters. */
export const isArabicText = (cps: number[]): boolean => cps.filter((c) => (c >= 0x600 && c <= 0x6ff) || (c >= 0x750 && c <= 0x77f) || (c >= 0xfb50 && c <= 0xfeff)).length * 2 >= cps.length && cps.length > 0;

/** The font's character map as ranges, or null. */
export function charRanges(b: Uint8Array): [number, number][] | null {
  try {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let base = 0;
    const tag = v.getUint32(0);
    if (tag === 0x74746366) base = v.getUint32(12); // 'ttcf': the first face
    else if (tag !== 0x00010000 && tag !== 0x4f54544f && tag !== 0x74727565) return null;
    const n = v.getUint16(base + 4); let cmap = -1;
    for (let i = 0; i < n; i++) { const r = base + 12 + i * 16; if (v.getUint32(r) === 0x636d6170) { cmap = v.getUint32(r + 8); break; } }
    if (cmap < 0) return null;
    const subs = v.getUint16(cmap + 2); let best = -1, bestFmt = 0;
    for (let i = 0; i < subs; i++) {
      const pid = v.getUint16(cmap + 4 + i * 8), eid = v.getUint16(cmap + 6 + i * 8), off = cmap + v.getUint32(cmap + 8 + i * 8);
      if (!(pid === 0 || (pid === 3 && (eid === 1 || eid === 10)))) continue;
      const fmt = v.getUint16(off); if ((fmt === 12 && bestFmt !== 12) || (fmt === 4 && !bestFmt)) { best = off; bestFmt = fmt; }
    }
    if (best < 0) return null; const out: [number, number][] = [];
    if (bestFmt === 4) {
      const seg = v.getUint16(best + 6) / 2; const ends = best + 14, starts = ends + seg * 2 + 2;
      for (let i = 0; i < seg; i++) { const e = v.getUint16(ends + i * 2), s = v.getUint16(starts + i * 2); if (s !== 0xffff) out.push([s, e]); }
    } else {
      const cnt = v.getUint32(best + 12); for (let i = 0; i < cnt; i++) { const r = best + 16 + i * 12; out.push([v.getUint32(r), v.getUint32(r + 4)]); }
    }
    return out;
  } catch { return null; }
}
/** Whether the font has every letter of the sample: true, false, or null when its map cannot be read. */
export function covers(b: Uint8Array, cps: number[]): boolean | null {
  if (!cps.length) return true; const r = charRanges(b); if (!r) return null;
  return cps.every((c) => r.some(([s, e]) => c >= s && c <= e));
}

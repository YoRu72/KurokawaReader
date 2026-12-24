// Arabic fonts made for the Windows of the early nineties: their letters sit in a private range of the character map
// (a «symbol» font, one slot for each written form of a letter) and no Arabic letter has an entry. Every drawer of today
// — libass, mpv, the page — takes such a font for one without letters and draws the line in another. Here it is given
// the map it lacks: each letter and each of its written forms (Unicode's presentation forms, by which the shaper joins
// the letters of a font with no rules of its own) led to the slot that has it. Nothing is redrawn, no name changed.
// The two layouts of the time are told apart by the charset kept in the font (OS/2 fsSelection, high byte), and the
// tables are HarfBuzz's (hb-ot-shaper-arabic-pua.hh; NOTICE.md). Pure (tests/fontoldarabic.cjs).
import { cmapOf, facesOf, tableOf, tag4, u16, u32 } from './sfnt';
import { buildSfnt } from './webfont';

/** `letter:slot+how many`, in hexadecimal; the slot is counted from F000. */
const SIMPLIFIED = '20:120+3 25:125 28:128+4 2c:15e 2d:12d+3 30:1b0+10 3a:13a+2 3d:13d 3f:13f 5b:15b+3 ab:123 bb:124 d7:126 f7:127 60c:12c 61b:13b 61f:13f 621:1ad 622:145 623:143 624:1bb 625:147 626:1ba 627:141 628:14a 629:1a9 62a:14c 62b:14e 62c:151 62d:154 62e:157+4 632:160 633:162 634:164 635:166 636:168+3 639:16e 63a:172 640:15f 641:175 642:178 643:17a 644:17c 645:17e 646:1e1 647:1a4+2 649:1ac 64a:1a8 64b:1c7+2 64d:1cb 64e:1c4+2 650:1ca 651:1c9 652:1c6 660:130+10 66b:15e 66c:15e 200c:10c+4 2018:13c 2019:13e fe81:145+2 fe83:143+2 fe85:1bb fe86:1bb fe87:147+2 fe89:1ba fe8a:1af fe8b:1ae fe8c:1ae fe8d:141+2 fe8f:14a fe90:14a fe91:149 fe92:149 fe93:1a9+2 fe95:14c fe96:14c fe97:14b fe98:14b fe99:14e fe9a:14e fe9b:14d fe9c:14d fe9d:151 fe9e:150 fe9f:14f fea0:14f fea1:154 fea2:153 fea3:152 fea4:152 fea5:157 fea6:156 fea7:155 fea8:155 fea9:158 feaa:158+2 feac:159+2 feae:15a feaf:160 feb0:160 feb1:162 feb2:162 feb3:161 feb4:161 feb5:164 feb6:164 feb7:163 feb8:163 feb9:166 feba:166 febb:165 febc:165 febd:168 febe:168 febf:167 fec0:167 fec1:169 fec2:169 fec3:169 fec4:169+2 fec6:16a fec7:16a fec8:16a fec9:16e feca:16d fecb:16b+2 fecd:172 fece:171 fecf:16f+2 fed1:175 fed2:175 fed3:173+2 fed5:178 fed6:178 fed7:176+2 fed9:17a feda:17a fedb:179 fedc:179 fedd:17c fede:17c fedf:17b fee0:17b fee1:17e fee2:17e fee3:17d fee4:17d fee5:1e1 fee6:1e1 fee7:17f fee8:17f fee9:1a4 feea:1a3 feeb:1a1+2 feed:1a5 feee:1a5 feef:1ac fef0:1ab fef1:1a8 fef2:1a7 fef3:1a6 fef4:1a6 fef5:1c0+2 fef7:1be+2 fef9:1c2+2 fefb:1bd fefc:1bc';
const TRADITIONAL = '20:220+3 25:225 28:228+4 2c:25e 2d:22d+3 3a:23a+2 3d:23d 3f:23f 5b:25b 5d:25d ab:223 bb:224 d7:226 f7:227 60c:22c 61b:23b 61f:23f 621:2d5 622:245 623:243 624:2da 625:247 626:2d9 627:241 628:24c 629:2d1 62a:250 62b:254 62c:258 62d:260 62e:264+2 630:267 631:269 632:26b 633:270 634:274 635:278 636:27e 637:2a2+2 639:2aa 63a:2ae 640:25f 641:2b2 642:2b6 643:2ba 644:2be 645:2c2 646:2c6 647:2ca+2 649:2d4 64a:2d0 64b:2e7+2 64d:2eb 64e:2e4+2 650:2ea 651:2e9 652:2e6 660:230+10 66b:25e 66c:25e 200c:20c+4 201c:23c 201d:23e fc08:202 fc0a:21d fc0e:203 fc10:21e fc12:204 fc32:29f fc3f:212+3 fc42:205 fc43:295 fc44:21c fc4e:206 fc50:21f fc5e:2ef fc60:2ec+2 fc62:2f0 fc6a:215 fc6d:292 fc70:216 fc73:293 fc91:217 fc94:294 fc9c:280+3 fc9f:296 fca1:283+3 fca4:297 fca8:29a fcaa:29b fcac:29c fcb0:218 fcc9:286+3 fccc:29d fccd:21a fcce:289+3 fcd1:29e fcd2:28d+2 fcd5:298 fcda:28f+3 fcdd:299 fd30:219 fd3e:27b fd3f:27d fd88:210 fe81:245+2 fe83:243+2 fe85:2da+2 fe87:247+2 fe89:2d9 fe8a:2d8 fe8b:2d6+2 fe8d:241+2 fe8f:24c fe90:24b fe91:249+2 fe93:2d1+2 fe95:250 fe96:24f fe97:24d+2 fe99:254 fe9a:253 fe9b:251+2 fe9d:258 fe9e:257 fe9f:255+2 fea1:260 fea2:25c fea3:259+2 fea5:264 fea6:263 fea7:261+2 fea9:265+8 feb1:270 feb2:26f feb3:26d+2 feb5:274 feb6:273 feb7:271+2 feb9:278 feba:277 febb:275+2 febd:27e febe:27c febf:279+2 fec1:2a2 fec2:2a1 fec3:27f fec4:2f1 fec5:2a6 fec6:2a5 fec7:2a3+2 fec9:2aa feca:2a9 fecb:2a7+2 fecd:2ae fece:2ad fecf:2ab+2 fed1:2b2 fed2:2b1 fed3:2af+2 fed5:2b6 fed6:2b5 fed7:2b3+2 fed9:2ba feda:2b9 fedb:2b7+2 fedd:2be fede:2bd fedf:2bb+2 fee1:2c2 fee2:2c1 fee3:2bf+2 fee5:2c6 fee6:2c5 fee7:2c3+2 fee9:2ca feea:2c9 feeb:2c7+2 feed:2cb+2 feef:2d4 fef0:2d3 fef1:2d0 fef2:2cf fef3:2cd+2 fef5:2e0+2 fef7:2de+2 fef9:2e2+2 fefb:2dc+2';
/** The same letters under the codes Persian keyboards and the Koran's text give them, and the digits: a line's «12»
 *  is drawn by the font of the line, as it was then. */
const SAME: [number, number, number][] = [[0x30, 0x660, 10], [0xa0, 0x20, 1], [0x6a9, 0x643, 1], [0xfb8e, 0xfed9, 4], [0x6cc, 0x649, 1], [0xfbfc, 0xfeef, 2], [0xfbfe, 0xfef3, 2], [0x671, 0x627, 1], [0xfb50, 0xfe8d, 2]];

/** The font with a map of its Arabic letters, or null when it is not one of these (it has a map of letters, or is laid
 *  out in no way known). */
export function withArabicMap(b: Uint8Array): Uint8Array | null {
  try {
    const t0 = tag4(b, 0); if (b.length < 12 || !(u32(b, 0) === 0x00010000 || t0 === 'true' || t0 === 'OTTO')) return null;
    const f = facesOf(b)[0]; if (!f) return null; const os2 = tableOf(b, f, 'OS/2'); const map = cmapOf(b, f); if (!os2 || os2.length < 64 || !map) return null;
    // (Some give the private range as a Unicode map too: what counts is that no letter of any script is in it.)
    if (!map.ranges.length || map.ranges.some(([s, e]) => e < 0xf000 ? e > 0x20 : s < 0xf000 || s > 0xf8ff)) return null;
    const page = u16(os2, 62) >> 8; const rows = page === 0xb2 ? SIMPLIFIED : page === 0xb3 ? TRADITIONAL : null; if (!rows) return null;
    const to = new Map<number, number>();
    for (const x of rows.split(' ')) { const [, u, s, n] = /^(\w+):(\w+)(?:\+(\d+))?$/.exec(x)!; const a = parseInt(u, 16), z = 0xf000 + parseInt(s, 16); for (let i = 0; i < Number(n ?? 1); i++) { const g = map.glyph(z + i); if (g) to.set(a + i, g); } }
    for (const [u, as, n] of SAME) for (let i = 0; i < n; i++) { const g = to.get(as + i); if (g && !to.has(u + i)) to.set(u + i, g); }
    let letters = 0; for (let c = 0x621; c <= 0x64a; c++) if (to.has(c)) letters++; if (letters < 28) return null;
    // (Its own slots stay where they were, for a line written in them.)
    for (const [s, e] of map.ranges) for (let c = s; c <= e; c++) { const g = map.glyph(c); if (g && !to.has(c)) to.set(c, g); }
    const n = u16(b, f.base + 4); const tables: { tag: string; data: Uint8Array }[] = [];
    for (let i = 0; i < n; i++) {
      const r = f.base + 12 + i * 16; const tag = tag4(b, r); let data: Uint8Array = b.slice(u32(b, r + 8), u32(b, r + 8) + u32(b, r + 12));
      if (tag === 'cmap') data = cmapFrom(to); else if (tag === 'OS/2') data[62] = 0; // (the charset: a plain font now)
      tables.push({ tag, data });
    }
    return buildSfnt(u32(b, 0), tables);
  } catch { return null; }
}
/** A character map (format 4) under both the Unicode and the Windows heading. */
function cmapFrom(to: Map<number, number>): Uint8Array {
  const seg: [number, number, number][] = [];
  for (const c of [...to.keys()].filter((x) => x < 0xffff).sort((a, b) => a - b)) { const d = (to.get(c)! - c) & 0xffff; const l = seg[seg.length - 1]; if (l && c === l[1] + 1 && d === l[2]) l[1] = c; else seg.push([c, c, d]); }
  seg.push([0xffff, 0xffff, 1]); const k = seg.length; let p2 = 1, e = 0; while (p2 * 2 <= k) { p2 *= 2; e++; }
  const v = new DataView(new ArrayBuffer(20 + 16 + k * 8)); const w = (o: number, x: number): void => v.setUint16(o, x);
  w(2, 2); w(4, 0); w(6, 3); v.setUint32(8, 20); w(12, 3); w(14, 1); v.setUint32(16, 20);
  w(20, 4); w(22, 16 + k * 8); w(26, k * 2); w(28, p2 * 2); w(30, e); w(32, (k - p2) * 2);
  seg.forEach(([s, z, d], i) => { w(34 + i * 2, z); w(36 + k * 2 + i * 2, s); w(36 + k * 4 + i * 2, d); });
  return new Uint8Array(v.buffer);
}

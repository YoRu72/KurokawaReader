// node tests/pdf2docxchars.cjs: PDF → Word keeps the page's characters — letters, harakat, digits — and the
// embedded font draws them. A made-up book (pdf-lib), set in a small Arabic font built here (composite ligatures
// of a letter-shape and a dot, as KFGQPC's are; a medial yeh glyph shared by ي and Persian ی, as Arial's is):
// 1. Word's map of a ligature with a haraka between its letters names the mark in the second letter's place
//    ("جُ" for the "جم" ligature drawn with a damma of its own): the letter comes back from the ligature built of
//    the same parts ("خم"), the damma is there once — "جُمله". A ligature no other one settles ("مّ" for "مي")
//    keeps the PDF's name, its shadda once, and the font carried in the document still draws a plain م for م.
// 2. Two harakat drawn one after the other in a colour of their own (Word's red marks, after a space): each goes
//    on the letter under it — "عَلَى", not both on one letter.
// 3. A fatha drawn from an origin below the baseline with its ink high above (a Kufi font's) stays a fatha; one
//    whose ink stands below the baseline is a kasra.
// 4. The PDF says ي for the medial glyph the font also reaches from ی: the text keeps ي.
// 5. A year drawn in two pieces ("144" and "3", touching) on a right-to-left line is stored thousands first.
// 6. A word in brackets keeps its harakat, and a fatha drawn over a «كا» ligature goes on its ك, never on the alef that
//    closes it: "(كَانَ)".
// 7. A word drawn in two pieces, the second starting with the mark of the first's last letter: "الكَل" + "ِم" is "الكَلِم".
// 8. Two marks over one letter's box, one of them at its very edge: the edge one is the neighbour's — "نْسَ".
// 9. A short piece of one letter, its haraka and signs is right to left: "نْ)،".
// 10. Glyphs Word's map names wrongly in a font it names well otherwise: a shadda and its fatha in one glyph (U+FC60) are a
//    mark, not a space, whatever the map calls it; "ة" named a space, or a tanween; "في" in one glyph named "ه": "في جنَّة مدُّة".
// 11. A mark drawn after a space and before its letter, the pen moved back between them: the letter stands where it is drawn, "سَنُ".
// 12. A ligature the PDF's map names by its first letter, where the font itself says U+FC42: both its letters.
// 13. U+FDF2, «الله» by its name, where the font's rules make its glyph of «لله»: it draws no alef, and the text has one, not two.
// 14. Two dammas over one letter's box, drawn after a space, one at its very edge: one is the neighbour's — "نُسُ".
// 15. Marks the file gives a width of their own, the pen moved back over each: the letters after them stand where they are drawn,
//    "لسَنَمَ" in two pieces that touch, one word.
// 16. A line drawn from its left begins with the mark over its last letter, right under the line above, which ends there too: the mark
//    is its own line's, and a fatha — "بجل" over "سنمَ"; one the map calls a fatha, its ink under the letters, is a kasra — "سنمِ".
// 17. Such a kasra by itself (in a colour of its own): after its word, the next line far below — "سنمِ"; two of them before their word —
//    "بجِلِ"; a fatha set an em lower, as an old font has its kasra — "حدِ"; and a true fatha before its word — "رعَ".
// 18. A line that begins with a mark set high up, over its first letter, near the foot of the line above: the mark is not that line's — "بجل"
//    over "سَنم".
// (KR_DIST=<dir> runs it against another build.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const JSZip = require('jszip'); const { PDFDocument, PDFName, PDFString } = require('pdf-lib');
const DIST = path.resolve(process.env.KR_DIST || path.join(__dirname, '../dist'));
const PORT = 5194;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p2d-chars-'));

// ---- The font: glyphs, their Unicode map (cmap), and what the PDF's /ToUnicode will call them. ----
const G = []; // { name, adv, box?: [x0,y0,x1,y1], comps?: [[gid, dx, dy]], uni?: number, tu?: string }
const add = (g) => (G.push(g), G.length - 1);
add({ name: '.notdef', adv: 500 });
const SPACE = add({ name: 'space', adv: 250, uni: 0x20, tu: ' ' });
const L = {};
// (ه is left out of the font's own map, as a subset may leave a letter out: the font is then rebuilt from the
// page's glyphs for the document — the path where what the page's text says of each glyph is learnt.)
'ابتجحخدرسعلمنهوىي'.split('').forEach((ch, i) => { L[ch] = add({ name: ch, adv: 500, box: [40 + i * 3, 0, 440 - i * 4, 500 + i * 10], uni: ch === 'ه' ? undefined : ch.codePointAt(0), tu: ch }); });
// ی comes before ي in the font's rules (so the font's own first reading of the shared medial glyph is ی).
L['ی'] = add({ name: 'farsiyeh', adv: 500, box: [60, -200, 420, 300], uni: 0x6cc, tu: 'ی' });
const FATHA = add({ name: 'fatha', adv: 0, box: [-260, 700, -60, 780], uni: 0x64e, tu: ' ' }); // (Word maps its marks to a space)
const DAMMA = add({ name: 'damma', adv: 0, box: [-240, 690, -80, 840], uni: 0x64f, tu: ' ' });
const SHADDA = add({ name: 'shadda', adv: 0, box: [-280, 700, -40, 820], uni: 0x651, tu: ' ' });
const YEH_MEDI = add({ name: 'yeh.medi', adv: 300, box: [0, -220, 300, 260], tu: 'ي' });
const DOT = add({ name: 'dot', adv: 0, box: [0, 0, 110, 110] });
const SKEL = add({ name: 'skel', adv: 900, box: [20, -100, 880, 450] });
const LIG_JM = add({ name: 'jm', adv: 900, comps: [[SKEL, 0, 0], [DOT, 620, -260]], tu: 'جُ' }); // really "جم": Word's map
add({ name: 'khm', adv: 900, comps: [[SKEL, 0, 0], [DOT, 620, 560]], tu: 'خم' });
const SKEL2 = add({ name: 'skel2', adv: 800, box: [30, -150, 770, 420] });
const LIG_MY = add({ name: 'my', adv: 800, comps: [[SKEL2, 0, 0], [DOT, 120, -300]], tu: 'مّ' }); // really "مي"; nothing settles it
const ALA = add({ name: 'ala', adv: 1000, box: [10, -250, 990, 700], tu: 'على' });
const KASRA = add({ name: 'kasra', adv: 0, box: [-260, -280, -60, -200], uni: 0x650, tu: ' ' });
const LOW = add({ name: 'low stroke', adv: 0, box: [-260, -280, -60, -200], tu: '\u064e' });
const SUKUN = add({ name: 'sukun', adv: 0, box: [-220, 700, -100, 820], uni: 0x652, tu: ' ' });
L['ك'] = add({ name: 'kaf', adv: 500, box: [45, 0, 445, 640], uni: 0x643, tu: 'ك' });
const LIG_KA = add({ name: 'ka', adv: 700, box: [15, -40, 690, 720], tu: 'كا' });
const PAR = {}; [...'()،'].forEach((c, i) => { PAR[c] = add({ name: `par${i}`, adv: 300, box: [60 + i * 5, -100 + i * 9, 240 - i * 5, i === 2 ? 120 : 700], uni: c.codePointAt(0), tu: c }); });
const D = {}; '0123456789'.split('').forEach((d, i) => { D[d] = add({ name: 'd' + d, adv: 500, box: [50 + i * 5, 0, 450 - i * 5, 700], uni: d.charCodeAt(0), tu: d }); });
const SHADDA_FATHA = add({ name: 'shaddafatha', adv: 9, box: [2, 690, 200, 860], uni: 0xfc60, tu: 'َّ' });
const SHADDA_DAMMA = add({ name: 'shaddadamma', adv: 9, box: [4, 690, 210, 880], uni: 0xfc61, tu: ' ' }); // (as Word names it, too)
const LIG_LM = add({ name: 'lm', adv: 800, box: [22, -180, 760, 690], uni: 0xfc42, tu: 'ل' }); // (as Word names it where its letters have harakat)
const HEH_FINA = add({ name: 'heh.fina', adv: 500, box: [33, -20, 420, 560], uni: 0xfeea, tu: 'ه' });
const LILLAH = add({ name: 'lillah', adv: 900, box: [33, -20, 870, 760], uni: 0xfdf2, tu: ' ' }); // (draws «لله»: the rules below make it of those)
const TEH = add({ name: 'teh', adv: 500, box: [48, 0, 430, 655], uni: 0x629, tu: ' ' }), TEH_FINA = add({ name: 'teh.fina', adv: 500, box: [0, 0, 425, 665], uni: 0xfe94, tu: 'ٌ' });
const WIDE = add({ name: 'fatha.wide', adv: 120, box: [-260, 700, -60, 790], tu: 'َ' });
const FI = add({ name: 'fi', adv: 700, box: [12, -230, 688, 610], uni: 0xfc32, tu: 'ه' });

function ttf() {
  const tables = {};
  const be = () => { const b = []; const w = { u8: (v) => (b.push(v & 255), w), u16: (v) => (b.push((v >> 8) & 255, v & 255), w), i16: (v) => w.u16(v & 0xffff), u32: (v) => (w.u16((v >>> 16) & 0xffff), w.u16(v & 0xffff)), tag: (s) => { for (const c of s) b.push(c.charCodeAt(0)); return w; }, bytes: (a) => { for (const x of a) b.push(x); return w; }, b }; return w; };
  // glyf + loca (long offsets)
  const glyf = be(); const loca = [];
  const boxOf = (g) => g.box || (() => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [c, dx, dy] of g.comps) { const b = G[c].box; x0 = Math.min(x0, b[0] + dx); y0 = Math.min(y0, b[1] + dy); x1 = Math.max(x1, b[2] + dx); y1 = Math.max(y1, b[3] + dy); } return [x0, y0, x1, y1]; })();
  for (const g of G) {
    loca.push(glyf.b.length);
    if (g.box) {
      const [x0, y0, x1, y1] = g.box;
      glyf.i16(1).i16(x0).i16(y0).i16(x1).i16(y1).u16(3).u16(0).u8(1).u8(1).u8(1).u8(1);
      const pts = [[x0, y0], [x0, y1], [x1, y1], [x1, y0]]; let px = 0, py = 0;
      for (const [x] of pts) { glyf.i16(x - px); px = x; } for (const [, y] of pts) { glyf.i16(y - py); py = y; }
    } else if (g.comps) {
      const [x0, y0, x1, y1] = boxOf(g); glyf.i16(-1).i16(x0).i16(y0).i16(x1).i16(y1);
      g.comps.forEach(([c, dx, dy], k) => glyf.u16(0x1 | 0x2 | (k + 1 < g.comps.length ? 0x20 : 0)).u16(c).i16(dx).i16(dy));
    }
    while (glyf.b.length % 4) glyf.u8(0);
  }
  loca.push(glyf.b.length);
  tables.glyf = glyf.b; tables.loca = be(); for (const o of loca) tables.loca.u32(o); tables.loca = tables.loca.b;
  const all = G.filter((g) => g.box || g.comps).map(boxOf);
  const bb = [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))];
  tables.head = be().u32(0x10000).u32(0x10000).u32(0).u32(0x5f0f3cf5).u16(0x000b).u16(1000).u32(0).u32(0).u32(0).u32(0).i16(bb[0]).i16(bb[1]).i16(bb[2]).i16(bb[3]).u16(0).u16(8).i16(2).i16(1).i16(0).b;
  tables.hhea = be().u32(0x10000).i16(900).i16(-300).i16(0).u16(1000).i16(bb[0]).i16(-300).i16(bb[2]).i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(G.length).b;
  tables.maxp = be().u32(0x10000).u16(G.length).u16(8).u16(1).u16(8).u16(1).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(2).u16(1).b;
  const hm = be(); for (const g of G) { hm.u16(g.adv).i16(g.box ? g.box[0] : g.comps ? boxOf(g)[0] : 0); } tables.hmtx = hm.b;
  // cmap: format 4, one segment per character
  const cm = G.map((g, i) => [g.uni, i]).filter(([u]) => u !== undefined).sort((a, b) => a[0] - b[0]);
  const segs = [...cm.map(([u, g]) => [u, u, (g - u) & 0xffff]), [0xffff, 0xffff, 1]]; const n = segs.length;
  const sub = be().u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(2 * 2 ** Math.floor(Math.log2(n))).u16(Math.floor(Math.log2(n))).u16(n * 2 - 2 * 2 ** Math.floor(Math.log2(n)));
  for (const s of segs) sub.u16(s[1]); sub.u16(0); for (const s of segs) sub.u16(s[0]); for (const s of segs) sub.u16(s[2]); for (const s of segs) sub.u16(0);
  tables.cmap = be().u16(0).u16(1).u16(3).u16(1).u32(12).bytes(sub.b).b;
  // GSUB: 'medi' — ی then ي (two lookups) to the one medial glyph.
  const lookup = (from) => be().u16(1).u16(0).u16(1).u16(8).u16(2).u16(8).u16(1).u16(YEH_MEDI).u16(1).u16(1).u16(from).b; // type 1, format 2
  const l1 = lookup(L['ی']), l2 = lookup(L['ي']);
  // ل ل ه, joined, to the one glyph named U+FDF2.
  const l3 = be().u16(4).u16(0).u16(1).u16(8).u16(1).u16(20).u16(1).u16(8).u16(1).u16(4).u16(LILLAH).u16(3).u16(L['ل']).u16(HEH_FINA).u16(1).u16(1).u16(L['ل']).b;
  const lookupList = be().u16(3).u16(8).u16(8 + l1.length).u16(8 + l1.length + l2.length).bytes(l1).bytes(l2).bytes(l3).b;
  const featureList = be().u16(1).tag('medi').u16(8).u16(0).u16(2).u16(0).u16(1).b;
  const scriptList = be().u16(1).tag('arab').u16(8).u16(4).u16(0).u16(0).u16(0xffff).u16(1).u16(0).b;
  tables.GSUB = be().u32(0x10000).u16(10).u16(10 + scriptList.length).u16(10 + scriptList.length + featureList.length).bytes(scriptList).bytes(featureList).bytes(lookupList).b;
  tables.post = be().u32(0x30000).u32(0).i16(-100).i16(50).u32(0).u32(0).u32(0).u32(0).u32(0).b;
  const nm = (s) => { const w = be(); for (const c of s) w.u16(c.charCodeAt(0)); return w.b; };
  const names = [[1, 'KrTest Arabic'], [2, 'Regular'], [4, 'KrTest Arabic'], [6, 'KrTestArabic']].map(([id, s]) => [id, nm(s)]);
  const name = be().u16(0).u16(names.length).u16(6 + names.length * 12); let off = 0;
  for (const [id, b] of names) { name.u16(3).u16(1).u16(0x409).u16(id).u16(b.length).u16(off); off += b.length; }
  for (const [, b] of names) name.bytes(b); tables.name = name.b;
  const os2 = be().u16(4).i16(500).u16(400).u16(5).u16(0).i16(650).i16(600).i16(0).i16(75).i16(650).i16(600).i16(0).i16(350).i16(50).i16(250).i16(0);
  for (let i = 0; i < 10; i++) os2.u8(0);
  os2.u32(0x2003).u32(0).u32(0).u32(0).tag('KRTS').u16(0x40).u16(0x20).u16(0x6ff).i16(900).i16(-300).i16(0).u16(900).u16(300).u32(0x40).u32(0).i16(500).i16(700).u16(0).u16(0x20).u16(0);
  tables['OS/2'] = os2.b;
  const tags = Object.keys(tables).sort(); const out = be().u32(0x10000).u16(tags.length).u16(128).u16(3).u16(tags.length * 16 - 128);
  let at = 12 + tags.length * 16; const body = [];
  for (const t of tags) { const d = tables[t]; let sum = 0; for (let i = 0; i < d.length; i += 4) sum = (sum + ((d[i] << 24) | ((d[i + 1] || 0) << 16) | ((d[i + 2] || 0) << 8) | (d[i + 3] || 0))) >>> 0; out.tag(t).u32(sum).u32(at).u32(d.length); body.push(d); at += d.length; while (at % 4) { body.push([0]); at++; } }
  for (const d of body) out.bytes(d);
  return Uint8Array.from(out.b);
}

// ---- The PDF: the font as Word embeds it (Identity-H, its own /ToUnicode), one page per case. ----
const hex = (gids) => `<${gids.map((g) => g.toString(16).padStart(4, '0')).join('')}>`;
const u16hex = (s) => [...s].map((c) => c.codePointAt(0).toString(16).padStart(4, '0')).join('');
async function book() {
  const doc = await PDFDocument.create(); const ctx = doc.context;
  const data = ttf();
  const file = ctx.register(ctx.flateStream(data, { Length1: data.length }));
  const desc = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: 'ABCDEF+KrTestArabic', Flags: 4, FontBBox: [-300, -400, 1000, 900], ItalicAngle: 0, Ascent: 900, Descent: -300, CapHeight: 700, StemV: 80, FontFile2: file }));
  const cid = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'ABCDEF+KrTestArabic', CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: desc, DW: 500, W: [0, G.map((g) => g.adv)], CIDToGIDMap: 'Identity' }));
  const bf = G.map((g, i) => [i, g.tu]).filter(([, t]) => t !== undefined);
  const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${bf.length} beginbfchar\n${bf.map(([g, t]) => `<${g.toString(16).padStart(4, '0')}> <${u16hex(t)}>`).join('\n')}\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
  const tu = ctx.register(ctx.flateStream(cmap));
  const font = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'ABCDEF+KrTestArabic', Encoding: 'Identity-H', DescendantFonts: [cid], ToUnicode: tu }));
  const page = (ops, size = [420, 300]) => { const p = doc.addPage(size); p.node.setFontDictionary(PDFName.of('F1'), font); p.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(ops))); };
  const S = 20; // font size: 1000 units = 20 pt
  // A right-to-left word drawn left to right as Word draws it: its glyphs in visual order from x.
  const word = (x, y, gids) => `BT /F1 ${S} Tf 1 0 0 1 ${x} ${y} Tm ${hex(gids)} Tj ET\n`;
  // A haraka (or two) drawn apart in red, as Word draws coloured harakat: a space at the word's start, then each
  // mark moved to its place (x, y absolute).
  const redMarks = (x0, y, marks) => `BT /F1 ${S} Tf 1 0 0 rg 1 0 0 1 ${x0} ${y} Tm ${hex([SPACE])} Tj ${marks.map(([g, x, my]) => `1 0 0 1 ${x} ${my} Tm ${hex([g])} Tj`).join(' ')} ET\n`;
  // 1. "جُمله": ه ل [جم ligature], the damma over the ligature's right half (its ج); under it "مّ" (the "مي"
  //    ligature, named "مّ") with a shadda over it; then "جم" and "جه" in plain letters, so the font is seen drawing them.
  const w1 = [L['ه'], L['ل'], LIG_JM]; const x1 = 250; const jmX = x1 + 20; // ه 10pt, ل 10pt, then the ligature 18pt
  page(word(x1, 240, w1) + redMarks(x1 + 40, 240, [[DAMMA, jmX + 17, 240]])
    + word(250, 200, [LIG_MY]) + redMarks(270, 200, [[SHADDA, 250 + 12, 200]])
    + word(250, 160, [L['م'], L['ج']]) + word(250, 120, [L['ه'], L['ج']]));
  // 2. "عَلَى": one glyph for the word, two fathas in red over its ع (right third) and its ل (middle third).
  page(word(200, 200, [ALA]) + redMarks(222, 200, [[FATHA, 200 + 20, 200], [FATHA, 200 + 14, 200]]));
  // 3. "وَ": the fatha in the word's run, its origin 5 pt under the baseline (ink 9 pt over it); "بِ": the same
  //    glyph 20 pt under the baseline (its ink under the baseline) — a kasra.
  page(`BT /F1 ${S} Tf 1 0 0 1 200 200 Tm ${hex([L['و']])} Tj 1 0 0 1 208 195 Tm ${hex([FATHA])} Tj ET\n`
    + `BT /F1 ${S} Tf 1 0 0 1 120 200 Tm ${hex([L['ب']])} Tj 1 0 0 1 128 180 Tm ${hex([FATHA])} Tj ET\n`);
  // 4. "بين": ن, the shared medial glyph (named ي by the PDF), ب.
  page(word(200, 200, [L['ن'], YEH_MEDI, L['ب']]));
  // 5. "سنة 1443" on a right-to-left line: the word, then "3" (rightmost digit drawn first), then "144" just left of it.
  page(word(240, 200, [L['ه'], L['ن'], L['س']]) + word(210, 200, [D['3']]) + word(180, 200, [D['1'], D['4'], D['4']]));
  // A word with its marks in one TJ, as Word draws it: each mark after its letters, moved back to its place (its origin at
  // mx), then on to the next letter, all in marked content of its own. `parts`: [gid] or [gid, mark, mx].
  let mcid = 0;
  const marked = (x, y, parts) => { let at = x, out = ''; const go = (to) => { if (Math.abs(to - at) > 1e-6) { out += ` ${(-(to - at) * 1000 / S).toFixed(1)} `; at = to; } };
    for (const [g, m, mx] of parts) { out += hex([g]); at += G[g].adv * S / 1000; if (m !== undefined) { const back = at; go(mx); out += hex([m]); go(back); } }
    return `/P <</MCID ${mcid++}>> BDC BT /F1 ${S} Tf 1 0 0 1 ${x} ${y} Tm [${out}] TJ ET EMC\n`; };
  // 6. ")" 6 pt, ن 10 pt, the ligature 14 pt, "(" 6 pt, by their shapes: "(" stands at the left. (A mark's ink: 1.2–5.2 pt left of its origin.)
  page(marked(200, 200, [[PAR['(']], [L['ن'], FATHA, 206 + 8], [LIG_KA, FATHA, 216 + 10], [PAR[')']]]));
  // 7. "الكَل" from 210, and left of it "م" with the kasra of that ل, which stands under the ل (210–220).
  page(marked(210, 200, [[L['ل']], [L['ك'], FATHA, 220 + 8], [L['ل']], [L['ا']]]) + marked(200, 200, [[L['م'], KASRA, 210 + 8]]));
  // 8. س 200–210 and ن 210–220: a fatha over the middle of س, a sukun whose middle is a hair inside its right edge.
  page(marked(200, 200, [[L['س'], FATHA, 208.2], [L['ن'], SUKUN, 212.7]]));
  // 9. "نْ)،" on its own, after a word: "،" ")" ن from the left.
  page(word(240, 200, [L['س'], L['ن'], L['م']]) + marked(210, 200, [[PAR['،']], [PAR['(']], [L['ن'], SUKUN, 222 + 8]]));
  // 10. Three words, left to right as drawn: "مدُّة" from 120, "جنَّة" from 155, "في" from 190.
  page(marked(120, 200, [[TEH], [L['د'], SHADDA_DAMMA, 133], [L['م']], [SPACE], [TEH_FINA], [L['ن'], SHADDA_FATHA, 168], [L['ج']], [SPACE], [FI]]));
  // 11. "سَنُ", each letter drawn after a space and its mark in one TJ, as Word does for some fonts: ن 200–210, س 210–220.
  const led = (x, mark, mx, g) => `/P <</MCID ${mcid++}>> BDC BT /F1 ${S} Tf 1 0 0 1 ${x} 200 Tm [${hex([SPACE])} ${(-(mx - x - G[SPACE].adv * S / 1000) * 1000 / S).toFixed(1)} ${hex([mark])} ${(-(x - mx) * 1000 / S).toFixed(1)} ${hex([g])}] TJ ET EMC\n`;
  page(led(200, DAMMA, 208.2, L['ن']) + led(210, FATHA, 218.2, L['س']));
  // 12. "لَم", one ligature the map calls "ل", its fatha over the lam.
  page(marked(200, 200, [[LIG_LM, FATHA, 216]]));
  // 13. "والله", its alef a glyph of its own.
  page(marked(200, 200, [[LILLAH], [L['ا']], [L['و']]]));
  // 14. As 8, a damma on each, after a space (195–200): س 200–210, its own at 208.2; that of ن (210–220) at 212.7.
  const by = (d) => ` ${(-d * 1000 / S).toFixed(1)} `;
  page(`/P <</MCID ${mcid++}>> BDC BT /F1 ${S} Tf 1 0 0 1 195 200 Tm [${hex([SPACE])}${by(8.2)}${hex([DAMMA])}${by(-8.2)}${hex([L['س']])}${by(2.7)}${hex([DAMMA])}${by(-2.7)}${hex([L['ن']])}] TJ ET EMC\n`);
  // 15. م ن س from 200, each with such a mark, 2.4 pt wide, and ل right after them.
  page(`/P <</MCID ${mcid++}>> BDC BT /F1 ${S} Tf 1 0 0 1 200 200 Tm [${[L['م'], L['ن'], L['س']].map((g) => `${hex([g])}${by(-1.8)}${hex([WIDE])}${by(-0.6)}`).join('')}] TJ ET EMC\n` + word(230, 200, [L['ل']]));
  // 16. "بجل", under it "سنمَ", then the two again with the low mark: each mark drawn first, over (under) the م, which stands at the left.
  const last = (y, mark) => `BT /F1 ${S} Tf 1 0 0 1 208 ${y} Tm ${hex([mark])} Tj 1 0 0 1 200 ${y} Tm ${hex([L['م'], L['ن'], L['س']])} Tj ET\n`;
  page(word(200, 236, [L['ل'], L['ج'], L['ب']]) + last(206, FATHA) + word(200, 146, [L['ل'], L['ج'], L['ب']]) + last(116, LOW), [360, 300]);
  // 17. "سنم", "بجل", "حد" and "رع", one under the other.
  const red = (x, y, mark) => `1 0 0 rg BT /F1 ${S} Tf 1 0 0 1 ${x} ${y} Tm ${hex([mark])} Tj ET 0 g\n`;
  page(word(200, 330, [L['م'], L['ن'], L['س']]) + red(208, 330, LOW) + red(208, 260, LOW) + red(218, 260, LOW) + word(200, 260, [L['ل'], L['ج'], L['ب']])
    + red(208, 190 - S, FATHA) + word(200, 190, [L['د'], L['ح']]) + red(208, 120, FATHA) + word(200, 120, [L['ع'], L['ر']]), [380, 400]);
  // 18. "بجل" and, 1.7 em under it, "سنم", drawn from its right end, the mark over the س raised by 0.7 em (its ink is about its origin).
  const one = (x, y, g) => `BT /F1 ${S} Tf 1 0 0 1 ${x} ${y} Tm ${hex([g])} Tj ET\n`;
  page(word(200, 236, [L['ل'], L['ج'], L['ب']]) + one(228, 236 - S, LOW) + one(220, 236 - S * 1.7, L['س']) + one(210, 236 - S * 1.7, L['ن']) + one(200, 236 - S * 1.7, L['م']), [340, 300]);
  const f = path.join(tmp, 'p2d-chars.pdf'); fs.writeFileSync(f, await doc.save()); return f;
}

async function convert(browser, file) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage(); page.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await page.goto(`http://127.0.0.1:${PORT}/`); await page.evaluate((r) => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); /* KR_DOCX_RESULT=exact|edit: PDF → Word's «Result» */ if (r) localStorage.setItem('kr.convert', JSON.stringify({ docxResult: r })); }, process.env.KR_DOCX_RESULT || ''); await page.reload(); await page.waitForSelector('.library-view');
  await page.setInputFiles('input[type=file]', [file]); await page.waitForSelector('.book-card', { timeout: 60000 }); await page.waitForTimeout(300);
  const card = await page.$('.book-card'); await card.dispatchEvent('contextmenu'); await page.waitForSelector('.sel-actions');
  if (!(await page.$('.sel-actions button:has-text("Convert")'))) { await page.click('.sel-actions button:has-text("More")'); await page.waitForSelector('.sheet'); await page.click('.sheet button:has-text("Convert")'); } else await page.click('.sel-actions button:has-text("Convert")');
  await page.waitForSelector('.convert-target'); await page.click('.convert-target:has-text("Word")');
  await page.waitForSelector('.convert-result:not([hidden]) button', { timeout: 120000 });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.convert-result button:has-text("Save")')]);
  const out = path.join(tmp, path.basename(file, '.pdf') + '.docx'); await dl.saveAs(out); await ctx.close();
  return JSZip.loadAsync(fs.readFileSync(out));
}

// The embedded fonts of a .docx (de-obfuscated), by family.
async function embedded(zip) {
  const table = await zip.file('word/fontTable.xml').async('string'); const rels = await zip.file('word/_rels/fontTable.xml.rels').async('string');
  const out = new Map();
  for (const m of table.matchAll(/<w:font w:name="([^"]+)">([\s\S]*?)<\/w:font>/g)) {
    const e = /<w:embed\w+ r:id="([^"]+)" w:fontKey="\{([0-9A-F-]+)\}"/.exec(m[2]); if (!e) continue;
    const target = new RegExp(`Id="${e[1]}"[^>]*Target="([^"]+)"`).exec(rels)?.[1]; if (!target) continue;
    const b = new Uint8Array(await zip.file(`word/${target}`).async('uint8array'));
    const kb = e[2].replace(/-/g, '').match(/../g).map((h) => parseInt(h, 16)).reverse();
    for (let i = 0; i < 32; i++) b[i] ^= kb[i % 16];
    out.set(m[1], b);
  }
  return out;
}
// A TrueType font's advance (font units) for the glyph its cmap gives a character (null when it has none).
function advanceOf(b, cp) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const t = {};
  for (let i = 0, n = dv.getUint16(4); i < n; i++) { const r = 12 + i * 16; t[String.fromCharCode(...b.subarray(r, r + 4))] = dv.getUint32(r + 8); }
  let gid = 0;
  for (let i = 0, n = dv.getUint16(t.cmap + 2); i < n && !gid; i++) {
    const s = t.cmap + dv.getUint32(t.cmap + 8 + i * 8); if (dv.getUint16(s) !== 4) continue;
    const seg = dv.getUint16(s + 6) / 2, ends = s + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ros = deltas + seg * 2;
    for (let k = 0; k < seg; k++) {
      const a = dv.getUint16(starts + k * 2), z = dv.getUint16(ends + k * 2); if (cp < a || cp > z) continue;
      const ro = dv.getUint16(ros + k * 2), d = dv.getUint16(deltas + k * 2);
      gid = ro ? (dv.getUint16(ros + k * 2 + ro + (cp - a) * 2) + d) & 0xffff : (cp + d) & 0xffff; break;
    }
  }
  if (!gid) return null;
  const nh = dv.getUint16(t.hhea + 34); const unitsPerEm = dv.getUint16(t.head + 18);
  return dv.getUint16(t.hmtx + Math.min(gid, nh - 1) * 4) * 1000 / unitsPerEm;
}

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch();
  try {
    const zip = await convert(browser, await book());
    const xml = await zip.file('word/document.xml').async('string');
    const pages = xml.split(/<w:sectPr[ >]/).slice(0, -1).map((s) => [...s.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join('')).join('\n'));
    const show = (s) => JSON.stringify(s);
    ok(`eighteen pages, eighteen sections (${pages.length})`, pages.length === 18);
    const p1 = pages[0] ?? '';
    ok(`1. the "جم" ligature named "جُ" gives "جُمله", the letter back and the damma once — ${show(p1)}`, p1.includes('جُمله'));
    ok(`1. the "مي" ligature named "مّ", which nothing settles, keeps the PDF's name with its shadda once — ${show(p1)}`, p1.includes('مّ') && !p1.includes('مّّ') && !p1.includes('مي'));
    ok(`2. two red fathas drawn one after the other go each on its letter: "عَلَى" — ${show(pages[1])}`, (pages[1] ?? '').includes('عَلَى'));
    ok(`3. a fatha drawn from under the baseline with its ink above stays a fatha: "وَ" — ${show(pages[2])}`, (pages[2] ?? '').includes('وَ'));
    ok(`3. one whose ink stands under the baseline is a kasra: "بِ" — ${show(pages[2])}`, (pages[2] ?? '').includes('بِ'));
    ok(`4. the medial yeh the PDF calls ي stays ي, not Persian ی — ${show(pages[3])}`, (pages[3] ?? '').includes('بين') && !(pages[3] ?? '').includes('ی'));
    ok(`5. a year drawn as "144" and "3" is stored thousands first, "1443" — ${show(pages[4])}`, (pages[4] ?? '').includes('1443') && !(pages[4] ?? '').includes('3144'));
    ok(`6. "(كَانَ)": the harakat of a word in brackets, the first on its ك — ${show(pages[5])}`, (pages[5] ?? '').includes('(كَانَ)'));
    ok(`7. the mark a piece starts with goes to the letter before it: "الكَلِم" — ${show(pages[6])}`, (pages[6] ?? '').includes('الكَلِم'));
    ok(`8. a mark at the letter's edge, the letter having one, is the neighbour's: "نْسَ" — ${show(pages[7])}`, (pages[7] ?? '').includes('نْسَ'));
    ok(`9. a short piece with a haraka and signs reads right to left: "نْ)،" — ${show(pages[8])}`, (pages[8] ?? '').includes('نْ)،'));
    ok(`10. a shadda with its fatha, "ة" and "في" in glyphs the map names wrongly: "في جنَّة مدُّة" — ${show(pages[9])}`, (pages[9] ?? '').replace(/\u0640/g, '').includes('في جنَّة مدُّة'));
    ok(`11. a mark drawn before its letter, after a space: "سَنُ", one word — ${show(pages[10])}`, (pages[10] ?? '').trim() === 'سَنُ');
    ok(`12. a ligature the map names by its first letter: "لَم" — ${show(pages[11])}`, (pages[11] ?? '').trim() === 'لَم');
    ok(`13. the glyph named U+FDF2 that the font makes of «لله»: "والله" — ${show(pages[12])}`, (pages[12] ?? '').trim() === 'والله');
    ok(`14. two marks alike over one letter are two letters': "نُسُ" — ${show(pages[13])}`, (pages[13] ?? '').trim() === 'نُسُ');
    ok(`15. marks with a width of their own do not move the letters after them: "لسَنَمَ" — ${show(pages[14])}`, (pages[14] ?? '').trim() === 'لسَنَمَ');
    ok(`16. a line's first glyph, the fatha over its last letter, is no kasra for lying under the line above: "سنمَ", and "سنمِ" where it is — ${show(pages[15])}`, (pages[15] ?? '').replace(/\s+/g, '') === 'بجلسنمَبجلسنمِ');
    ok(`17. a stroke drawn by itself is its own letter's, a kasra where it lies under it and a fatha where it does not: "سنمِ بجِلِ حدِ رعَ" — ${show(pages[16])}`, (pages[16] ?? '').replace(/\s+/g, '') === 'سنمِبجِلِحدِرعَ');
    ok(`18. a mark set high over a line's first letter is not the line's above: "بجل" and "سَنم" — ${show(pages[17])}`, (pages[17] ?? '').replace(/\s+/g, '') === 'بجلسَنم');
    // What Word will show: the font carried for these runs draws ج and م with their own glyphs, not a ligature's.
    const fonts = await embedded(zip); const kr = [...fonts].find(([k]) => /KrTest/i.test(k))?.[1];
    ok(`the test font is carried in the document (${[...fonts.keys()].join(', ')})`, !!kr);
    if (kr) {
      const aj = advanceOf(kr, 0x62c), am = advanceOf(kr, 0x645);
      ok(`its ج and م are their own glyphs (advances ${aj}, ${am}; the ligatures' are 900 and 800)`, aj !== null && am !== null && Math.abs(aj - 500) < 30 && Math.abs(am - 500) < 30);
    }
  } catch (e) { console.log('FAIL', e); fails++; }
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();

// A PDF as Word's «Save as PDF» makes one (tests/pdf2docxword.cjs): a structure tree over marked content, one item to a word,
// spaces drawn as glyphs, a justified right-to-left line stretched as Word stretches it. Nothing here comes from a real
// book: the font is built below, a box for each letter.
const { PDFDocument, PDFName, PDFString } = require('pdf-lib');

const LETTERS = 'ابتةثجحخدذرزسشصضطظعغفقكلمنهوىيءأإآؤئ';
const G = [{ name: '.notdef', adv: 500 }, { name: 'space', adv: 250, uni: 0x20 }, { name: 'tatweel', adv: 300, box: [0, 0, 300, 60], uni: 0x640 }];
[...LETTERS].forEach((ch, i) => G.push({ name: `u${i}`, adv: 450, box: [20 + i, 0, 430 - i, 400 + i * 9], uni: ch.codePointAt(0) }));
[...'()[].,:،؛«»0123456789٠١٢٣٤٥٦٧٨٩'].forEach((ch, i) => G.push({ name: `p${i}`, adv: 300, box: [40 + i, -i * 3, 260 - i, 500], uni: ch.codePointAt(0) }));
// («هـ» and its space in one glyph, as some fonts have them; a text holds it as U+E000. And a dash.)
G.push({ name: 'year', adv: 700, box: [300, 0, 680, 500], uni: 0xe000, says: 'هـ ' }, { name: 'dash', adv: 300, box: [30, 200, 270, 260], uni: 0x2d });
// (The bracket that opens a note's number, which a file may name by its mirror. And a list's sign, U+F07C of Wingdings 3.)
G.push({ name: 'opens', adv: 300, box: [60, -60, 240, 520], uni: 0xe001, says: ')' }, { name: 'sign', adv: 600, box: [60, 0, 540, 480], uni: 0xf07c }, { name: 'emdash', adv: 1000, box: [40, 200, 960, 260], uni: 0x2014 });
// (Vowel signs: they take no room.)
['\u064e', '\u0652'].forEach((ch, i) => G.push({ name: `v${i}`, adv: 0, box: [150, 700 + i * 20, 300, 760 + i * 20], uni: ch.codePointAt(0) }));
const GID = new Map(G.map((g, i) => [g.uni, i]).filter(([u]) => u !== undefined));
const TAT = 0.3, SP = 0.25;
/** Letters that join the one after them: a tatweel can stand behind them. */
const JOINS = /[بتثجحخسشصضطظعغفقكلمنهيئ]/;
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '«': '»', '»': '«' };

/** A font of boxes: `all` its glyphs, { name, adv, box, uni }. */
function ttf(family, all = G) {
  const be = () => { const b = []; const w = { u8: (v) => (b.push(v & 255), w), u16: (v) => (b.push((v >> 8) & 255, v & 255), w), i16: (v) => w.u16(v & 0xffff), u32: (v) => (w.u16((v >>> 16) & 0xffff), w.u16(v & 0xffff)), tag: (s) => { for (const c of s) b.push(c.charCodeAt(0)); return w; }, bytes: (a) => { for (const v of a) b.push(v); return w; }, b }; return w; };
  const T = {}, glyf = be(), loca = [];
  for (const g of all) {
    loca.push(glyf.b.length); if (!g.box) continue;
    const [x0, y0, x1, y1] = g.box; glyf.i16(1).i16(x0).i16(y0).i16(x1).i16(y1).u16(3).u16(0).u8(1).u8(1).u8(1).u8(1);
    let px = 0, py = 0; const pts = [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];
    for (const [x] of pts) { glyf.i16(x - px); px = x; } for (const [, y] of pts) { glyf.i16(y - py); py = y; }
    while (glyf.b.length % 4) glyf.u8(0);
  }
  loca.push(glyf.b.length); T.glyf = glyf.b; const lo = be(); for (const o of loca) lo.u32(o); T.loca = lo.b;
  T.head = be().u32(0x10000).u32(0x10000).u32(0).u32(0x5f0f3cf5).u16(0x000b).u16(1000).u32(0).u32(0).u32(0).u32(0).i16(0).i16(-100).i16(500).i16(800).u16(0).u16(8).i16(2).i16(1).i16(0).b;
  T.hhea = be().u32(0x10000).i16(900).i16(-300).i16(0).u16(500).i16(0).i16(0).i16(500).i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(all.length).b;
  T.maxp = be().u32(0x10000).u16(all.length).u16(4).u16(1).u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).b;
  const hm = be(); for (const g of all) hm.u16(g.adv).i16(g.box ? g.box[0] : 0); T.hmtx = hm.b;
  const segs = [...all.map((g, i) => [g.uni, i]).filter(([u]) => u !== undefined).sort((a, b) => a[0] - b[0]).map(([u, g]) => [u, (g - u) & 0xffff]), [0xffff, 1]], n = segs.length, p2 = 2 ** Math.floor(Math.log2(n));
  const sub = be().u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(2 * p2).u16(Math.log2(p2)).u16(n * 2 - 2 * p2);
  for (const s of segs) sub.u16(s[0]); sub.u16(0); for (const s of segs) sub.u16(s[0]); for (const s of segs) sub.u16(s[1]); for (const s of segs) sub.u16(0);
  T.cmap = be().u16(0).u16(1).u16(3).u16(1).u32(12).bytes(sub.b).b;
  // (Its underline as deep as an Arabic font's, under the tails of its letters.)
  T.post = be().u32(0x30000).u32(0).i16(-340).i16(50).u32(0).u32(0).u32(0).u32(0).u32(0).b;
  const names = [[1, family], [2, 'Regular'], [4, family], [6, family.replace(/ /g, '')]].map(([id, s]) => [id, [...s].flatMap((c) => [0, c.charCodeAt(0)])]);
  const nm = be().u16(0).u16(names.length).u16(6 + names.length * 12); let off = 0;
  for (const [id, b] of names) { nm.u16(3).u16(1).u16(0x409).u16(id).u16(b.length).u16(off); off += b.length; } for (const [, b] of names) nm.bytes(b); T.name = nm.b;
  const os2 = be().u16(4).i16(450).u16(/ Black$/.test(family) ? 900 : 400).u16(5).u16(0).i16(650).i16(600).i16(0).i16(75).i16(650).i16(600).i16(0).i16(350).i16(50).i16(250).i16(0);
  for (let i = 0; i < 10; i++) os2.u8(0);
  T['OS/2'] = os2.u32(0x2003).u32(0).u32(0).u32(0).tag('KRTS').u16(0x40).u16(0x20).u16(0x6ff).i16(900).i16(-300).i16(0).u16(900).u16(300).u32(0x40).u32(0).i16(500).i16(700).u16(0).u16(0x20).u16(0).b;
  // (A font with a table that places its letters, as an Arabic calligrapher's has, here one that asks for nothing.)
  if (/ Thuluth$/.test(family)) T.GPOS = be().u32(0x10000).u16(10).u16(12).u16(24).u16(0).u16(1).tag('curs').u16(8).u16(0).u16(0).u16(0).b;
  // (Letters of a test's own come in a part of a font as most programs leave it in a PDF: no names, no character map, nothing of what it is for.)
  if (all !== G) for (const t of ['OS/2', 'cmap', 'name', 'post']) delete T[t];
  const tags = Object.keys(T).sort(), out = be().u32(0x10000).u16(tags.length).u16(128).u16(3).u16(tags.length * 16 - 128); let at = 12 + tags.length * 16; const body = [];
  for (const t of tags) { const d = T[t]; out.tag(t).u32(0).u32(at).u32(d.length); body.push(d); while (d.length % 4) d.push(0); at += d.length; }
  for (const d of body) out.bytes(d);
  return Uint8Array.from(out.b);
}

/** A note's number after a word, «باب{1}» or «باب{١}»: «(1)» in seven tenths of the size, raised, as an author sets it in brackets;
 *  «{1}» alone is one with a space before it. «{~١}»: the file names its opening bracket by the mirror.
 *  A word in square brackets — a verse's reference — is as small, on the line. */
const REF = 0.7, refOf = (word) => /^(.*?)(?:\{(~?[\d٠-٩]+)\})?$/.exec(word), bare = (n) => n.replace('~', '');
const sizeIn = (word) => (/^\[.*\]$/.test(word) ? REF : 1);
/** A space that keeps its words together: the font has none, so Word draws another font's, never widened, and the file calls it a space. */
const NBSP = '\u00a0', plainWidth = (word) => [...word].reduce((a, c) => a + (c === '\t' ? 0 : c === NBSP ? SP : G[GID.get(c.codePointAt(0))].adv / 1000), 0);
const widthOf = (word) => { const [, w, n] = refOf(word); return plainWidth(w) * sizeIn(w) + (n ? plainWidth(`(${bare(n)})`) * REF : 0); };
const YEAR = /\ue000$/; // (no other space after it)
/** One right-to-left line from its right edge, as [word, x of its left edge]… in em-scaled points. `fill`: how Word fills it
 *  to the left edge: 'both' widens the spaces, 'low' puts one tatweel into a word at a time and leaves the rest to them.
 *  A word that begins with a tab starts at the next of the stops Word has every half inch. */
function layLine(text, left, right, size, fill) {
  const words = text.split(' '), gaps = words.slice(0, -1).filter((w) => !YEAR.test(w)).length; let room = (right - left) / size - words.reduce((a, w) => a + widthOf(w), 0) - SP * gaps;
  if (room < 0) throw new Error(`line too long by ${-room} em: ${text}`);
  if (fill === 'low') for (let i = 0; i < words.length && room >= TAT; i++) {
    const k = [...words[i]].findIndex((c, j, a) => JOINS.test(c) && j + 1 < a.length && LETTERS.includes(a[j + 1]));
    if (k >= 0) { words[i] = words[i].slice(0, k + 1) + '\u0640' + words[i].slice(k + 1); room -= TAT; }
  }
  const gap = SP + (fill ? room / gaps : 0); let x = right; const out = [];
  for (let w of words) { if (w[0] === '\t') { x = right - Math.ceil((right - x - gap * size) / 36) * 36; w = w.slice(1); } x -= widthOf(w) * size; out.push([w, x]); x -= YEAR.test(w) ? 0 : gap * size; }
  return out;
}

/** A paragraph's text broken into lines as Word breaks it: a word that no longer fits starts the next line, and every line
 *  but the last is filled. (`first`: how far in the first line begins.) */
function breakLines(text, left, right, size, fill, first = 0) {
  const lines = []; let cur = [], w = 0;
  for (const word of text.split(' ')) { const d = widthOf(word); if (cur.length && w + SP + d > (right - left - (lines.length ? 0 : first)) / size) { lines.push([cur.join(' '), fill]); cur = []; w = 0; } w += (cur.length ? SP : 0) + d; cur.push(word); }
  return [...lines, [cur.join(' '), null]];
}

/** Paragraphs set on pages as Word sets them: a line is `k` times its font's own line (the font's: nine tenths of its size over
 *  the baseline and three under), its foot three tenths under the baseline; a page is full when the next line does not fit, and
 *  the part of a paragraph on each page is a paragraph of its own, as Word 2010 tags it. `before` is the space over one,
 *  `fresh` one its writer started on a new page. `notes` stand at the foot of the page, under a separator of 13.8 points;
 *  one with `keep` has that many lines there and the rest at the foot of the next. Under the notes, on every page that has any,
 *  Word keeps the line of its continuation notice (`notice` high), which shows only where a note goes on: a dot here. */
function wordBook(paras, { top = 60, bottom = 16 / 25.4 * 72, notice = 12, high = 595 } = {}) {
  const pages = []; let page, y, floor, rest = [];
  // (A raised number makes its line taller: it reaches .963 of the size, the letters nine tenths.)
  const up = (n) => (/\{/.test(n.lines[0][0]) ? (0.7 * 0.9 + 1 / 3 - 0.9) * n.size * (n.k ?? 1) : 0);
  const foot = (notes) => { let need = 0; for (const n of notes) need += n.lines.length * n.pitch + up(n); if (!page.notes.length && need) need += 13.8 + notice; page.notes.push(...notes); floor += need; };
  const turn = () => { page = { body: [], notes: [] }; pages.push(page); y = high - top; floor = bottom; const r = rest; rest = []; foot(r); }; turn();
  for (const p of paras) {
    const size = p.size ?? 16, k = p.k ?? 1, pitch = k * 1.2 * size, rise = 0.9 * size * Math.min(1, k); let part = null;
    if (p.fresh) turn();
    // (A page takes whole lines only; but where it has no notes, what a spacing over one line puts under its last may hang.)
    const fits = (n, over) => y - over - n * pitch + (page.notes.length ? 0 : Math.max(0, k - 1) * 1.2 * size) >= floor - 0.01;
    const all = breakLines(p.text, p.left ?? 60, p.right ?? 360, size, p.fill, p.first);
    all.forEach((l, i) => {
      const over = i ? 0 : p.before ?? 0; if (!fits(!i && p.together ? Math.min(2, all.length) : 1, over)) { turn(); part = null; }
      y -= over + pitch; if (!part) page.body.push(part = { ...p, first: i ? 0 : p.first, mark: i ? undefined : p.mark, lines: [], y: y + pitch - rise, pitch }); part.lines.push(l);
    });
    const notes = (p.notes ?? []).map((n) => ({ tag: 'Note', size: 11, pitch: 13.2 * (n.k ?? 1), ...n, lines: breakLines(n.text, 60, 360, n.size ?? 11, n.fill) }));
    for (const n of notes) if (n.keep) { rest.push({ ...n, lines: n.lines.slice(n.keep) }); n.lines = n.lines.slice(0, n.keep); n.goes = true; }
    foot(notes);
  }
  return pages.map(({ body, notes }) => { let at = bottom + notice; for (const n of [...notes].reverse()) { n.y = at + 0.3 * n.size * Math.min(1, n.k ?? 1) + (n.lines.length - 1) * n.pitch; at += n.lines.length * n.pitch + up(n); } return [...body, ...notes, ...(notes.some((n) => n.goes) ? [{ sign: '.', y: bottom + 0.2 * notice + 4 }] : [])]; });
}

const h4 = (n) => n.toString(16).padStart(4, '0');
/** Such a font put into a PDF, its strings two bytes a glyph; the reference of it. */
function boxFont(ctx, family, all = G) {
  const data = ttf(family, all), base = `ABCDEE+${family.replace(/ /g, '#20')}`;
  const file = ctx.register(ctx.flateStream(data, { Length1: data.length }));
  const desc = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: base, Flags: 32, FontBBox: [0, -300, 500, 900], ItalicAngle: 0, Ascent: 900, Descent: -300, CapHeight: 700, StemV: 80, FontFile2: file }));
  const cid = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: base, CIDToGIDMap: 'Identity', CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: desc, DW: 1000, W: [0, all.map((g) => g.adv)] }));
  const bf = all.map((g, i) => [i, g.says ?? g.uni]).filter(([, u]) => u !== undefined);
  const tu = ctx.register(ctx.flateStream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${bf.length} beginbfchar\n${bf.map(([g, u]) => `<${h4(g)}> <${typeof u === 'string' ? [...u].map((c) => h4(c.charCodeAt(0))).join('') : h4(u)}>`).join('\n')}\nendbfchar\nendcmap\nend\nend`));
  return ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: base, Encoding: 'Identity-H', DescendantFonts: [cid], ToUnicode: tu }));
}

/** The PDF. A page is a list of paragraphs { tag?, size?, y, left?, right?, pitch?, text, fill?, spaces?, wide? }; a note's is tagged Note and
 *  begins with its «{1}». spaces 'F4': its spaces typed in another font; wide: what a line adds to a space written with the space itself, at
 *  every other one, as Word does within one line.
 *  `path` names the elements one stands in, [[role, which], …], in place of its tag; `mark` is a list's sign, `lead` points over its
 *  text, `picture` instead one drawn as a picture, a dash; `tight`: one line, its letters each drawn by itself and so many points nearer to each other than their widths say (a long dash in another font); `near`: its writer set its letters and spaces so many points nearer, no sign over one; `under` its first line's words, from one to before another, that are underlined, as Word draws it; `lines` are its lines as already broken; `folio` a page's number at the line's end, dots up to it; `rule` the height of the notes' separator, `leaf` that of an ornament, `vine` that of one drawn flat in the separator's place, a drawing with a scale of its own as Word makes of a picture of lines, `line` a table's rule, from one point to another; `sign` a mark of Word's own beside the notes, no part of the text;
 *  `photo` [w, h] a picture so large that stands at `left`, `y` its foot, in place of a text; `apart`: the element names its text through objects
 *  of their own; `link` the number of the page a click on it opens. `sign`: words in no element, from `x`; `box`: a drawn one. A page's `size` is its sheet's, [w, h]. `untagged`: no tags. */
async function wordPdf(pages, family = 'KrTest Naskh', { untagged = false } = {}) {
  const doc = await PDFDocument.create(), ctx = doc.context;
  const fontOf = (name) => boxFont(ctx, name), fonts = { F1: fontOf(family), F2: fontOf('KrTest Signs'), F3: fontOf('KrTest Roman'), F4: fontOf('KrTest Sans'), ...(pages.flat().some((p) => p.mark) ? { F5: fontOf('Wingdings 3') } : {}) };
  // (A dash as a picture of 16 by 32: black, clear but for two rows of its middle.)
  const grey = (rows, more) => ctx.register(ctx.flateStream(Uint8Array.from(rows.flatMap((v) => Array(16).fill(v))), { Type: 'XObject', Subtype: 'Image', Width: 16, Height: 32, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...more }));
  const dash = () => grey(Array(32).fill(0), { SMask: grey(Array.from({ length: 32 }, (_x, i) => (i === 15 || i === 16 ? 255 : 0))) });
  const photo = () => ctx.register(ctx.flateStream(Uint8Array.from({ length: 64 * 48 }, (_x, i) => (i * 7 + (i >> 6) * 31) & 255), { Type: 'XObject', Subtype: 'Image', Width: 64, Height: 48, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  const vine = () => ctx.register(ctx.flateStream('0 0.2 0.8 rg 5200 6 m 5500 6 5700 13 5750 14 c 5750 0 l 5700 1 5500 8 5200 8 c h f 0 14 m 60 9 200 8.5 700 8.5 c 5200 8.5 l 5200 5.5 l 700 5.5 l 200 5.5 60 5 0 0 c h f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 5750, 14], Matrix: [0.02, 0, 0, 0.3, 0, 0] }));
  const root = ctx.nextRef(), top = ctx.nextRef(), kids = [], nums = [], made = new Map(), links = [], apart = new Set();
  // (The element a paragraph's text stands in, and those over it, each made once.)
  const elOf = (p, page) => {
    let over = { ref: top, kids };
    for (const [role, which] of p.path ?? [[p.tag ?? 'P']]) {
      let e = which === undefined ? undefined : made.get(`${role} ${which}`);
      if (!e) { e = { role, ref: ctx.nextRef(), over: over.ref, kids: [], page }; over.kids.push(e.ref); made.set(which === undefined ? e : `${role} ${which}`, e); } over = e;
    }
    return over;
  };
  pages.forEach((paras, k) => {
    const page = doc.addPage(paras.size ?? [420, 595]); let ops = '', id = 0, pics = false, shot = false, vines = false; const elems = [];
    for (const p of paras) {
      // (Word's own separator; and what closes a chapter, a drawn figure on a thin line.)
      if (p.rule) { ops += `/Artifact BMC q 0 0.2 0.8 rg 216 ${p.rule} 144 0.75 re f* Q EMC\n`; continue; }
      if (p.leaf) { const w = p.span ?? 140; ops += `/Artifact BMC q 0 0.2 0.8 rg ${210 - w / 2} ${p.leaf - 0.3} ${w} 0.6 re f* 198 ${p.leaf} m 210 ${p.leaf + 12} l 222 ${p.leaf} l 210 ${p.leaf - 12} l h f* Q EMC\n`; continue; }
      if (p.vine) { ops += `/Artifact BMC q 1 0 0 1 245 ${p.vine} cm /X3 Do Q EMC\n`; vines = true; continue; }
      if (p.line) { const [x0, y0, x1, y1] = p.line; ops += `/Artifact BMC q 0.75 w ${x0} ${y0} m ${x1} ${y1} l S Q EMC\n`; continue; }
      // (A table's rules: at each of xs, down, and each of ys, across.)
      if (p.xs) { const [x0, x1] = [p.xs[0], p.xs.at(-1)], [y1, y0] = [p.ys[0], p.ys.at(-1)]; ops += `/Artifact BMC q 0.5 w ${p.xs.map((x) => `${x} ${y0} m ${x} ${y1} l S`).join(' ')} ${p.ys.map((y) => `${x0} ${y} m ${x1} ${y} l S`).join(' ')} Q EMC\n`; continue; }
      if (p.sign) { ops += `/Artifact BMC q BT /F1 12 Tf 1 0 0 1 ${p.x ?? 60} ${p.y.toFixed(3)} Tm <${[...p.sign].reverse().map((c) => h4(GID.get(c.codePointAt(0)))).join('')}> Tj ET Q EMC\n`; continue; }
      if (p.box) { const [x0, y0, x1, y1] = p.box; ops += `/Artifact BMC q 0.75 w ${x0} ${y0} ${x1 - x0} ${y1 - y0} re S Q EMC\n`; continue; }
      const size = p.size ?? 16, left = p.left ?? 60, right = p.right ?? 360, pitch = p.pitch ?? size * 1.6, el = elOf(p, page.ref);
      // (What stands on another page than the element's own names its page.)
      const told = () => { el.kids.push(el.page === page.ref ? id : ctx.obj({ Type: 'MCR', Pg: page.ref, MCID: id })); elems.push(el.ref); id++; };
      const put = (gids, gx, gy, sz, f = 'F1', more = 0) => { ops += `/P <</MCID ${id}>> BDC q BT /${f} ${sz} Tf 1 0 0 1 ${gx.toFixed(3)} ${gy.toFixed(3)} Tm [<${gids.map(h4).join('')}> ${(-more * 1000 / sz).toFixed(2)}] TJ ET Q EMC\n`; told(); };
      if (p.photo) { ops += `/Figure <</MCID ${id}>> BDC q ${p.photo[0]} 0 0 ${p.photo[1]} ${left} ${p.y} cm /X2 Do Q EMC\n`; told(); shot = true; continue; }
      if (p.link !== undefined) links.push([page, p.link, [left, p.y - 0.3 * size, right, p.y + 0.9 * size]]);
      if (p.apart) apart.add(el);
      // (Word draws a sign that is a picture over the height of its line, all of it clear but the sign.)
      if (p.picture) { ops += `/P <</MCID ${id}>> BDC q ${0.6 * size} 0 0 ${2 * size} ${(right + 6).toFixed(2)} ${(p.y - 0.75 * size).toFixed(2)} cm /X1 Do Q EMC\n`; told(); pics = true; }
      if (p.tight) { let x = right; for (const c of p.text) { const g = GID.get(c.codePointAt(0)); x -= G[g].adv / 1000 * size - p.tight; put([g], x, p.y, size, c === '\u2014' ? 'F2' : 'F1'); } continue; }
      if (p.near) {
        const gid = (c) => GID.get(c.codePointAt(0)), n = (t) => [...t].filter((c) => G[gid(c)].adv).length, show = (t, x, y) => { ops += `/P <</MCID ${id}>> BDC q BT /F1 ${size} Tf 1 0 0 1 ${x.toFixed(3)} ${y.toFixed(3)} Tm [${[...t].reverse().map((c) => `<${h4(gid(c))}> ${G[gid(c)].adv ? (p.near * 1000 / size).toFixed(2) : 0}`).join(' ')}] TJ ET Q EMC\n`; told(); };
        breakLines(p.text, left - p.near * 40, right, size, p.fill).forEach(([text, fill], i) => {
          let past = 0; layLine(text, left - p.near * n(text), right, size, fill).forEach(([w, x], j, all) => { past += n(w); show(w, x + p.near * past, p.y - i * pitch); if (all[j + 1]) show(' ', all[j + 1][1] + widthOf(all[j + 1][0]) * size + p.near * ++past, p.y - i * pitch); });
        });
        continue;
      }
      if (p.mark) put([GID.get(p.mark.codePointAt(0))], right + (p.lead ?? 18) - plainWidth(p.mark) * size, p.y, size, p.mark === '-' ? 'F1' : 'F5');
      (p.lines ?? breakLines(p.text, left, right, size, p.fill, p.first)).forEach(([text, fill], i) => {
        const at = layLine(text, left, right - (i ? 0 : p.first ?? 0), size, fill), y = p.y - i * pitch;
        if (p.folio && i === 0) {
          const end = at[at.length - 1][1] - SP * size, from = left + plainWidth(p.folio) * size + SP * size, n = Math.floor((end - from) / size / 0.3);
          put([1], end, y, size); put(Array(n).fill(GID.get(0x2e)), from, y, size); put([...p.folio].map((c) => GID.get(c.codePointAt(0))), left, y, size);
        }
        if (p.under && i === 0) { const [a, b] = p.under, x0 = at[b - 1][1], x1 = at[a][1] + widthOf(at[a][0]) * size; ops += `q 0 0.2 0.8 rg ${x0.toFixed(2)} ${(y - 0.39 * size).toFixed(2)} ${(x1 - x0).toFixed(2)} ${(0.05 * size).toFixed(2)} re f* Q\n`; }
        at.forEach(([w, x], j) => {
          const show = (gids, gx, sz = size, up = 0, f, more) => put(gids, gx, y + up, sz, f, more);
          const [, word, num] = refOf(w), n = num && bare(num), ref = n ? plainWidth(`(${n})`) * REF * size : 0;
          let end = x + ref + plainWidth(word) * sizeIn(word) * size;
          for (const t of word.split(/(\u00a0)/)) { end -= plainWidth(t) * sizeIn(word) * size; if (t === NBSP) show([1], end, size, 0, 'F3'); else if (t) show([...t].reverse().map((c) => GID.get((MIRROR[c] ?? c).codePointAt(0))), end, size * sizeIn(word)); }
          // (A number Word counts is a thing of its own, drawn apart from the brackets typed round it, from right to left. The
          // Arabic ones are set in a font that sets nothing else, as an author's note style may say.)
          const mark = (t, gx) => show([...t].map((c) => GID.get(c.codePointAt(0))), gx, size * REF, size / 3, /[٠-٩]/.test(n) ? 'F2' : 'F1');
          if (n && /[٠-٩]/.test(n)) { let gx = x + ref; for (const t of [')', n, num === n ? '(' : '\ue001']) mark(t, gx -= plainWidth(t) * REF * size); } else if (n) mark(`(${n})`, x);
          // (The space after an even number is raised and small too, as one typed in the number's look is: the next words close up.)
          const high = n && +n % 2 === 0, small = 0.3;
          if (high) for (let k = j + 1; k < at.length; k++) at[k][1] += G[1].adv / 1000 * size * (1 - small);
          // (And the space before a number that stands alone is as small as the number, on the line.)
          const lone = j + 1 < at.length && !refOf(at[j + 1][0])[1]; if (lone) at[j + 1][1] += SP * size * (1 - REF);
          // (Word draws the space that ends a line too, out past its edge.)
          if (j + 1 === at.length && fill) show([1], x - SP * size);
          const from = j + 1 < at.length && at[j + 1][1] + widthOf(at[j + 1][0]) * size;
          if (j + 1 < at.length && !YEAR.test(w)) show([1], from, high ? size * small : lone ? size * REF : size, high ? size * 0.64 : 0, p.spaces, p.wide && j % 2 ? x - from - SP * size : 0);
        });
      });
    }
    if (pics) page.node.setXObject(PDFName.of('X1'), dash()); if (shot) page.node.setXObject(PDFName.of('X2'), photo()); if (vines) page.node.setXObject(PDFName.of('X3'), vine());
    for (const [k, f] of Object.entries(fonts)) page.node.setFontDictionary(PDFName.of(k), f); page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(ops)));
    if (!untagged) page.node.set(PDFName.of('StructParents'), ctx.obj(k)); page.node.set(PDFName.of('Tabs'), PDFName.of('S')); nums.push(k, ctx.obj(elems));
  });
  for (const [page, to, rect] of links) page.node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], Dest: [doc.getPages()[to - 1].ref, 'XYZ', null, null, null] })));
  for (const e of apart) e.kids = e.kids.map((n) => ctx.register(ctx.obj({ Type: 'MCR', Pg: e.page, MCID: n })));
  for (const e of made.values()) ctx.assign(e.ref, ctx.obj({ Type: 'StructElem', S: e.role, P: e.over, Pg: e.page, K: e.kids }));
  ctx.assign(top, ctx.obj({ Type: 'StructElem', S: 'Document', P: root, K: kids }));
  // (The names Office's role map always has: how its files are known.)
  const roles = { Footnote: 'Note', Endnote: 'Note', Textbox: 'Sect', Header: 'Sect', Footer: 'Sect', InlineShape: 'Sect', Annotation: 'Sect', Artifact: 'Sect', Workbook: 'Document', Worksheet: 'Part', Macrosheet: 'Part', Chartsheet: 'Part', Dialogsheet: 'Part', Slide: 'Slide', Chart: 'Sect', Diagram: 'Figure', Title: 'H1' };
  ctx.assign(root, ctx.obj({ Type: 'StructTreeRoot', RoleMap: roles, K: [top], ParentTree: { Nums: nums }, ParentTreeNextKey: pages.length }));
  if (!untagged) { doc.catalog.set(PDFName.of('StructTreeRoot'), root); doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true })); } doc.catalog.set(PDFName.of('Lang'), PDFString.of('ar-SA'));
  doc.setProducer('Microsoft® Word 2010'); doc.setCreator('Microsoft® Word 2010');
  return doc.save({ useObjectStreams: false });
}
/** A paragraph's lines, as the page has them; and how wide a letter is, in em. */
const linesOf = (p) => (p.lines ?? breakLines(p.text, (p.left ?? 60) - (p.near ?? 0) * 40, p.right ?? 360, p.size ?? 16, p.fill, p.first)).map(([text]) => text);
const wide = (c) => (c === NBSP ? SP : (G[GID.get(c.codePointAt(0))]?.adv ?? 0) / 1000);
module.exports = { wordPdf, wordBook, linesOf, wide, boxFont };

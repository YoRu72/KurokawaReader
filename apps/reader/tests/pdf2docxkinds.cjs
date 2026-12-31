// node tests/pdf2docxkinds.cjs: PDF → Word («Easy to edit») on pages of the kinds that once went wrong. All of them untagged and made up here:
// 1. Notes that say the same on every page («Ibid., p. 12.») at the same place are notes, no running foot; one its writer's program printed a page late stands
//    under the number that calls it. A great heading right under the running head is the text's, not the head's.
// 2. A list of fourteen is one list, also from the tenth on, where the number comes near its words; a bibliography is an entry a paragraph, hung, and no list
//    though each begins with an initial; numbered paragraphs and speeches after a dash keep their first line set in; prose that begins with an initial is prose.
//    Its language and its author come from the file.
// 3. A page turned on its side gives its words on a sheet as wide as it is seen, a cropped one on the sheet that is shown.
// 4. A table drawn as one outlined box to a cell is a table.
// 5. A scan with its words hidden over the picture: each word once, the picture gone; the Arabic ones, which a scanning program writes with a mirrored matrix, in
//    the order they are read; and on a sheet that lay askew the lines are whole.
// 6. An Arabic phrase in an English line, each word drawn by itself, reads from the right; a comma drawn in the hole of an Arabic phrase stays there.
// 7. The lines of a Japanese text have their height in points, and its font says which letters it is for; an English text's are told by its font.
// 8. As printed: an entry of a contents that takes two lines breaks once, its page number on the second.
// 9. A list marked I. to VI. is one list, two authors «A. Keller», «B. Durand» with «D. Okada» next none; short speeches after a long dash are paragraphs like
//    the long ones; a note under a sign (†) printed a page late is that sign's; a number after an Arabic phrase in an English line follows it; an Arabic
//    paragraph's line that holds mostly English names is read from the right.
// 10. One row of boxes is one table; a chart of outlined bars is none; pictures in a table's cells stay in their cells, to be seen; a cell as tall as three rows
//    is the table's.
// 11. A scan on tinted paper keeps its photograph, at its size and place, and its cover whole, whose words name it; its heading is one, its notes are small;
//    what recognised the words lends no font. And a crooked one whose words are told level has whole lines.
// 12. A program's text keeps the indent of every line, though one of them happens to stand in the middle and two end alike, between margins alike. A letter's
//    closing words start where they start, its date ends at the margin, and its text's look, not theirs, is the document's own. Notes numbered without a stop,
//    each hung under its words, are one list, the two on the next page too. And those of a web page, under a line as wide as the text, are the notes its text calls.
// 13. As printed: a page without a running head, whose text begins higher, does not pull the others' text up under theirs; a line under a title takes its room from what follows.
// With soffice on the PATH: as many pages as the PDF has. (KR_DIST=<dir> runs it against another build; KR_SETUP_SAVE=<dir> keeps the files.)
const L = require('pdf-lib'); const { ok, prose, wrap, book, save, run } = require('./pdf2docx/drive.cjs'); const { boxFont } = require('./pdf2docx/wordpdf.cjs'); const { textOf, letters, blocks, sections } = require('./pdf2docx/said.cjs');

/** A font of boxes for these letters, half an em each (or `adv`), on that page: draws a string from `x` on, its letters as they stand from left to right. */
function face(doc, name, said, adv = 500) {
  const all = [{ name: '.notdef', adv: 500 }, { name: 'space', adv: 250, uni: 0x20 }, ...[...new Set(said)].map((c, i) => ({ name: `g${i}`, adv, box: [40 + (i % 9), 0, adv - 40 - (i % 7), 420 + (i % 11) * 20], uni: c.codePointAt(0) }))], ref = boxFont(doc.context, name, all), key = L.PDFName.of(name.replace(/ /g, ''));
  const gid = (c) => { const i = all.findIndex((g) => g.uni === c.codePointAt(0)); if (i < 0) throw new Error(`no ${c}`); return i; }, wide = (t, size) => [...t].reduce((n, c) => n + all[gid(c)].adv, 0) * size / 1000;
  const hex = (t) => L.PDFHexString.of([...t].map((c) => gid(c).toString(16).padStart(4, '0')).join(''));
  const put = (page, t, x, y, size, { hidden = false, matrix } = {}) => { page.node.setFontDictionary(key, ref); page.pushOperators(L.beginText(), L.setTextRenderingMode(hidden ? 3 : 0), L.setFontAndSize(key, size), L.setTextMatrix(...(matrix ?? [1, 0, 0, 1]), x, y), L.showText(hex(t)), L.endText()); };
  return { put, wide, hex, key, ref };
}
/** How many of a PNG's points are not wholly transparent, roughly: its bytes that are not 0. */
const inked = (png) => { const parts = []; for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i), kind = png.toString('latin1', i + 4, i + 8); if (kind === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + n)); i += n + 12; } return parts.length ? require('zlib').inflateSync(Buffer.concat(parts)).reduce((n, v) => n + (v > 4 ? 1 : 0), 0) : 0; };
/** A right-to-left text as its letters stand from the left, a number as it is written. */
const back = (t) => t.split(/([٠-٩]+)/).reverse().map((v) => (/[٠-٩]/.test(v) ? v : [...v].reverse().join(''))).join('');

async function notes() {
  const { doc, f, para, sheet } = await book(), body = Array.from({ length: 5 }, (_x, i) => prose(11 + i * 3, 150)), said = ['Ibid., p. 12.', 'Ibid., p. 12.', 'Ibid., p. 12.', 'Ibid., p. 12.', 'The harbour book, p. 30.', 'Ibid., p. 12.'], calls = [[1], [2], [3], [4, 5], [6]], foot = [[1], [2], [3], [4], [5, 6]];
  body.forEach((t, i) => {
    const p = sheet(); p.drawText('On the Lamps of Two Harbours', { x: 72, y: 800, size: 10, font: f }); p.drawText(String(i + 1), { x: 517, y: 800, size: 10, font: f }); let y = 750;
    if (i === 2) { p.drawText('Of the Winter Market', { x: 72, y: 770, size: 18, font: f }); y = 740; }
    const lines = wrap(t, f, 11, 451); para(p, lines, { y }); const put = (n, x, at, size) => p.drawText(String(n), { x, y: at, size, font: f });
    // (The number after the text's last word, small and raised; of two, the first after a word of the second line.)
    calls[i].forEach((n, k) => { const last = k === calls[i].length - 1, at = last ? lines.length - 1 : 1; put(n, 72 + f.widthOfTextAtSize(last ? lines[at] : lines[at].split(' ')[0], 11) + 0.3, y - at * 14 + 4, 5.5); });
    p.drawLine({ start: { x: 72, y: 56 + foot[i].length * 11 }, end: { x: 216, y: 56 + foot[i].length * 11 }, thickness: 0.5 });
    foot[i].forEach((n, k) => { const at = 44 + (foot[i].length - 1 - k) * 11; put(n, 72, at + 3, 5.5); p.drawText(said[n - 1], { x: 77, y: at, size: 9, font: f }); });
  });
  return { file: await save(doc, 'notes'), said, pages: 5 };
}
async function lists() {
  const { doc, f, para, sheet } = await book(), hung = (p, t, y, x = 24) => { const first = wrap(t, f, 11, 451), rest = wrap(first.slice(1).join(' '), f, 11, 451 - x); p.drawText(first[0], { x: 72, y, size: 11, font: f }); rest.forEach((l, i) => l && p.drawText(l, { x: 72 + x, y: y - (i + 1) * 14, size: 11, font: f })); return y - (1 + rest.filter(Boolean).length) * 14 - 4; };
  /** A paragraph whose first line begins `first` further in. */
  const inset = (p, t, y, first) => { const ws = t.split(' '); let head = ''; while (ws.length && f.widthOfTextAtSize(`${head} ${ws[0]}`, 11) < 451 - first) head = head ? `${head} ${ws.shift()}` : ws.shift(); para(p, [head], { x: 72 + first, y, w: 451 - first, last: false }); return para(p, wrap(ws.join(' '), f, 11, 451), { y: y - 14 }) - 5; };
  const all = Array.from({ length: 14 }, (_x, i) => prose(30 + i, 6 + (i * 5) % 9)), who = ['J. Smith and', 'K. Brown,', 'A. Porter,', 'M. Durand,', 'R. Keller and', 'S. Okada,', 'D. Weiss,', 'P. Lind,'], bib = who.map((w, i) => `${w} ${prose(50 + i, 22)}`);
  const legal = ['1.', '2.', '3.', '4.'].map((n, i) => `${n} ${prose(70 + i, 48)}`), talk = [prose(80, 40), `\u2014 Come ${prose(81, 40)}`, prose(82, 40), `\u2014 No, ${prose(83, 40)}`, prose(84, 40)], plain = ['J. Miller wrote', 'The town was', 'I. Stone came', 'After that'].map((w, i) => `${w} ${prose(90 + i, 42)}`);
  let p = sheet(), y = para(p, wrap(prose(28, 60), f, 11, 451), { y: 770 }) - 8;
  all.forEach((t, i) => { p.drawText(`${i + 1}.`, { x: 72, y, size: 11, font: f }); y = para(p, wrap(t, f, 11, 433), { x: 88, y, w: 433 }) - 2; });
  p = sheet(); y = 770; for (const t of bib) y = hung(p, t, y); p = sheet(); y = 770; for (const t of legal) y = inset(p, t, y, 36); for (const t of talk) y = inset(p, t, y, 18);
  p = sheet(); y = 770; for (const t of plain) y = para(p, wrap(t, f, 11, 451), { y }) - 6;
  doc.setLanguage('fr'); doc.setAuthor('A. Writer'); return { file: await save(doc, 'lists'), all, bib, legal, talk, plain, pages: 4 };
}
async function turned() {
  const { doc, f, para, sheet } = await book(), said = Array.from({ length: 3 }, (_x, i) => prose(100 + i * 4, 130)); para(sheet(), wrap(said[0], f, 11, 451), { y: 760 });
  // (Its sheet stands upright and is shown a quarter round; the lines are drawn up it.)
  const p = sheet(); p.setRotation(L.degrees(90)); wrap(said[1], f, 11, 690).forEach((l, i) => p.drawText(l, { x: 80 + i * 14, y: 76, size: 11, font: f, rotate: L.degrees(90) }));
  const q = sheet(); para(q, wrap(said[2], f, 11, 380), { x: 110, y: 740, w: 380 }); q.setCropBox(50, 60, 500, 740);
  return { file: await save(doc, 'turned'), said, pages: 3 };
}
async function cells() {
  const { doc, f, para, sheet } = await book(), p = sheet(), rows = Array.from({ length: 9 }, (_x, i) => Array.from({ length: 4 }, (_y, j) => `r${i}c${j} ${prose(i * 4 + j, 1).slice(0, -1)}`)); let y = para(p, wrap(prose(120, 60), f, 11, 451), { y: 770 }) - 6;
  for (const r of rows) { r.forEach((t, j) => { p.drawRectangle({ x: 72 + j * 112, y: y - 20, width: 112, height: 20, borderWidth: 0.5, borderColor: L.rgb(0, 0, 0) }); p.drawText(t, { x: 77 + j * 112, y: y - 14, size: 10, font: f }); }); y -= 20; }
  para(p, wrap(prose(121, 60), f, 11, 451), { y: y - 24 }); return { file: await save(doc, 'cells'), rows, pages: 1 };
}
const GREY = Uint8Array.from({ length: 62 * 88 }, (_x, i) => 225 + (i * 7 + (i >> 5) * 3) % 28);
/** An RGB picture, a point to the pixel: `at(x, y)` its colour, y from the top. */
const picture = (doc, w, h, at) => { const v = new Uint8Array(w * h * 3); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) for (const c of at(x, y)) v[i++] = Math.max(0, Math.min(255, c)); return doc.context.register(doc.context.flateStream(v, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 })); };
const grain = (x, y, by) => ((x * 31 + y * 17 + ((x * y) >> 3)) % (2 * by + 1)) - by, photo = (x, y) => [120 + 60 * Math.sin(x / 40) + grain(x, y, 9), 130 + 50 * Math.sin((x + y) / 27) + grain(y, x, 9), 150 + 70 * Math.cos(y / 30) + grain(x, y + 5, 9)];
const show = (p, name, ref, x, y, w, h) => { p.node.setXObject(L.PDFName.of(name), ref); p.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(w, 0, 0, h, x, y), L.drawObject(name), L.popGraphicsState()); };
async function marks() {
  const { doc, f, para, sheet } = await book(), items = ['I', 'II', 'III', 'IV', 'V', 'VI'].map((n, i) => [`${n}.`, prose(200 + i, 8 + (i % 3) * 7)]), who = ['A. Keller,', 'B. Durand and', 'D. Okada,', 'M. Porter,'].map((w, i) => `${w} ${prose(210 + i, 24)}`);
  let p = sheet(), y = para(p, wrap(prose(199, 60), f, 11, 451), { y: 770 }) - 8; for (const [n, t] of items) { p.drawText(n, { x: 72, y, size: 11, font: f }); y = para(p, wrap(t, f, 11, 425), { x: 98, y, w: 425 }) - 3; }
  y = para(p, wrap(prose(198, 60), f, 11, 451), { y: y - 10 }) - 10; for (const t of who) { const first = wrap(t, f, 11, 451)[0]; para(p, [first], { y, last: false }); y = para(p, wrap(t.slice(first.length + 1), f, 11, 427), { x: 96, y: y - 14, w: 427 }) - 4; }
  const inset = (t, at) => { const ws = t.split(' '); let head = ws.shift(); while (ws.length && f.widthOfTextAtSize(`${head} ${ws[0]}`, 11) < 433) head = `${head} ${ws.shift()}`; const to = para(p, [head], { x: 90, y: at, w: 433, last: !ws.length }); return ws.length ? para(p, wrap(ws.join(' '), f, 11, 451), { y: to }) : to; };
  const talk = [prose(220, 44), '\u2014 Come in, said the keeper.', '\u2014 Not before the lamps are lit.', '\u2014 As you like.', `\u2014 The ${prose(221, 36)}`, prose(222, 44)]; p = sheet(); y = 770; for (const t of talk) y = inset(t, y);
  // (An English line; its Arabic name stands from the right, the number after it at its left, as every program lays them.)
  const ar = face(doc, 'KrTest Kufi', 'سالمبنخدكتابارسفوصلقجرثذشةهـ،إيع,'), name = ['سالم', 'بن', 'خالد']; y -= 8; let x = 72; const put = (t) => { p.drawText(t, { x, y, size: 11, font: f }); x += f.widthOfTextAtSize(t, 11) + 2.75; };
  put('The seven names of which'); put('1210'); for (const w of [name[0], name[1], `${name[2]},`].reverse()) { ar.put(p, back(w), x, y, 11); x += ar.wide(w, 11) + 2.75; } put('are the oldest'); y -= 24;
  // (An Arabic paragraph: from the right edge on, the English names in it from their own left.)
  const words = 'كتب سالم في الكتاب كل ما قال التاجر بن خالد في السفن ثم قال إن الكتاب وصل قبل السفن ثم ذكر | Harbour Lights, Ltd. | وشركة | Mill, Stone and Sons | في الكتاب', said = words.replace(/ \| /g, ' '); let to = 523;
  for (const part of words.split(' | ')) {
    const latin = /[A-Z]/.test(part), set = (w, x) => (latin ? p.drawText(w, { x, y, size: 11, font: f }) : ar.put(p, back(w), x, y, 11)), wide = (w) => (latin ? f.widthOfTextAtSize(w, 11) : ar.wide(w, 11)), ws = part.split(' '), all = ws.reduce((n, w) => n + wide(w) + 2.75, -2.75);
    if (to - all < 72 && latin) { to = 523; y -= 16; } if (latin) { let x = to - all; for (const w of ws) { set(w, x); x += wide(w) + 2.75; } to -= all + 2.75; continue; }
    for (const w of ws) { if (to - wide(w) < 72) { to = 523; y -= 16; } set(w, to - wide(w)); to -= wide(w) + 2.75; }
  }
  // (The first page calls * and \u2020 and prints the first alone.)
  const notes = ['* See the harbour book.', '\u2020 Late from the mill book.', '* Of the river.'];
  for (const [k, calls, foot] of [[0, ['*', '\u2020'], [notes[0]]], [1, ['*'], [notes[1], notes[2]]]]) {
    p = sheet(); const ls = wrap(prose(230 + k, 90), f, 11, 451); para(p, ls, { y: 760 }); calls.forEach((c, i) => { const last = i === calls.length - 1, at = last ? ls.length - 1 : 1; p.drawText(c, { x: 72 + f.widthOfTextAtSize(last ? ls[at] : ls[at].split(' ')[0], 11) + 0.3, y: 760 - at * 14 + 4, size: 6, font: f }); });
    p.drawLine({ start: { x: 72, y: 64 + foot.length * 11 }, end: { x: 216, y: 64 + foot.length * 11 }, thickness: 0.5 }); foot.forEach((t, i) => p.drawText(t, { x: 72, y: 52 + (foot.length - 1 - i) * 11, size: 9, font: f }));
  }
  return { file: await save(doc, 'marks'), items: items.map((v) => v[1]), who, talk, line: `The seven names of which ${name.join(' ')}, 1210 are the oldest`, said, notes, pages: 4 };
}
async function boxes() {
  const { doc, f, fb, para, sheet } = await book(), black = L.rgb(0, 0, 0), box = (p, x, y, w, h, t) => { p.drawRectangle({ x, y, width: w, height: h, borderWidth: 0.7, borderColor: black }); if (t) p.drawText(t, { x: x + 6, y: y + h / 2 - 3, size: 10, font: f }); };
  let p = sheet(), y = 700; p.drawText('One row alone', { x: 72, y: 780, size: 16, font: fb }); p.drawLine({ start: { x: 72, y: 774 }, end: { x: 523, y: 774 }, thickness: 1, color: L.rgb(0.2, 0.3, 0.6) }); y = para(p, wrap(prose(240, 60), f, 11, 451), { y: 750 }) - 4;
  const row = ['only0', 'only1', 'only2', 'only3']; row.forEach((t, i) => box(p, 72 + i * 112, y - 24, 112, 24, t)); y = para(p, wrap(prose(241, 60), f, 11, 451), { y: y - 44 }) - 8;
  const side = ['Group one', 'g00', 'g01', 'g10', 'g11', 'g20', 'g21']; box(p, 72, y - 66, 150, 66, side[0]); side.slice(1).forEach((t, i) => box(p, 222 + (i % 2) * 150, y - 22 - (i >> 1) * 22, 150, 22, t)); para(p, wrap(prose(242, 60), f, 11, 451), { y: y - 86 });
  p = sheet(); y = para(p, wrap(prose(243, 60), f, 11, 451), { y: 760 }) - 10; const bars = [[45, 60, 90], [60, 30, 45], [30, 45, 60], [90, 30, 30]]; bars.forEach((b, i) => { let at = y - 220; for (const h of b) { box(p, 100 + i * 90, at, 50, h, String(h)); at += h; } }); para(p, wrap(prose(244, 60), f, 11, 451), { y: y - 250 });
  p = sheet(); y = para(p, wrap(prose(245, 60), f, 11, 451), { y: 760 }) - 10; const im = picture(doc, 150, 90, photo), caps = ['Photo one', 'Photo two', 'Photo three', 'Photo four'];
  caps.forEach((t, i) => { const x = 97 + (i % 2) * 200, top = y - (i >> 1) * 130; p.drawRectangle({ x, y: top - 130, width: 200, height: 130, borderWidth: 0.7, borderColor: black }); show(p, 'Ph', im, x + 25, top - 100, 150, 90); p.drawText(t, { x: x + 25, y: top - 118, size: 10, font: f }); }); para(p, wrap(prose(246, 60), f, 11, 451), { y: y - 290 });
  return { file: await save(doc, 'boxes'), row, side, caps, bars, pages: 3 };
}
async function paper() {
  const { doc, f } = await book(), en = L.PDFName.of('En'), title = ['The Lamps of', 'Two Harbours'], head = 'Of the Winter Market', said = [prose(250, 80), prose(251, 80)], foot = [prose(252, 24), prose(253, 24)], ink = [];
  // (Words as a scanning program finds them; `level`: told level though their line is not.)
  const words = (p, line, x, y, size, lean = 0) => { p.node.setFontDictionary(en, f.ref); for (const w of line.split(' ')) { const wide = f.widthOfTextAtSize(w, size), up = (x - 72) * lean; ink.push([p, x, y + up, wide, size]); p.pushOperators(L.beginText(), L.setTextRenderingMode(3), L.setFontAndSize(en, size - 0.5 + (w.length % 3) * 0.5), L.setTextMatrix(1, 0, 0, 1, x, y + up), L.showText(f.encodeText(`${w} `)), L.endText()); x += wide + size * 0.25; } };
  const sheet = (draw, tint) => { const p = doc.addPage([595, 842]), from = ink.length; const at = draw(p); const mine = ink.slice(from), rows = Array.from({ length: 842 }, (_x, y) => mine.filter(([, , b, , size]) => 842 - y < b + size * 0.66 && 842 - y > b)); const im = picture(doc, 595, 842, (x, y) => { if (at) { const c = at(x, y); if (c) return c; } for (const [, l, , w] of rows[y]) if (x >= l && x < l + w && (x - Math.floor(l)) % 3 === 0) return [40, 36, 34]; const g = grain(x, y, 3); return tint.map((c) => c + g); }); show(p, 'Sheet', im, 0, 0, 595, 842); return p; };
  sheet((p) => { title.forEach((t, i) => words(p, t, 150, 640 - i * 44, 34)); return (x, y) => (x > 140 && x < 460 && y > 380 && y < 580 ? photo(x, y) : null); }, [28, 58, 104]);
  sheet((p) => { let y = 770; words(p, head, 72, y, 16); y -= 30; for (const l of wrap(said[0], f, 11, 451)) { words(p, l, 72, y, 11); y -= 16; } y -= 190; for (const l of wrap(said[1], f, 11, 451)) { words(p, l, 72, y, 11); y -= 16; } y -= 40; for (const t of foot) for (const l of wrap(t, f, 8.5, 451)) { words(p, l, 72, y, 8.5); y -= 11; } const top = 842 - (740 - wrap(said[0], f, 11, 451).length * 16) + 6; return (x, y2) => (x > 170 && x < 426 && y2 > top && y2 < top + 160 ? photo(x, y2) : null); }, [250, 242, 224]);
  const lean = [prose(254, 110)]; sheet((p) => { wrap(lean[0], f, 11, 451).forEach((l, i) => words(p, l, 72, 760 - i * 16, 11, 0.014)); }, [252, 252, 250]);
  return { file: await save(doc, 'paper'), title, head, said, foot, lean: lean[0], pages: 3 };
}
async function scan() {
  const { doc, f } = await book(), said = [prose(130, 70), prose(131, 70)], arabic = ['كتاب النهر والسوق الكبير في المدينة', 'يصف الراحل بيوت الساحل وأبوابها'], ar = face(doc, 'KrTest Scan', arabic.join('').replace(/ /g, ''));
  const pic = doc.context.register(doc.context.flateStream(GREY, { Type: 'XObject', Subtype: 'Image', Width: 62, Height: 88, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })), en = L.PDFName.of('En');
  for (const [k, lean] of [[0, 0], [1, 1.4]]) {
    const p = doc.addPage([595, 842]), a = lean * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); p.node.setXObject(L.PDFName.of('Im1'), pic); p.node.setFontDictionary(en, f.ref);
    p.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(c, s, -s, c, 297 - c * 297 + s * 421, 421 - s * 297 - c * 421), L.pushGraphicsState(), L.concatTransformationMatrix(595, 0, 0, 842, 0, 0), L.drawObject('Im1'), L.popGraphicsState());
    // (Word by word, as a scanning program finds them, a little up and down and larger and smaller.)
    wrap(said[k], f, 11, 440).forEach((l, i) => { let x = 72; l.split(' ').forEach((w) => { p.pushOperators(L.beginText(), L.setTextRenderingMode(3), L.setFontAndSize(en, 10.5 + (i % 3) * 0.5), L.setTextMatrix(1, 0, 0, 1, x, 740 - i * 16), L.showText(f.encodeText(`${w} `)), L.endText()); x += f.widthOfTextAtSize(`${w} `, 11); }); });
    if (!k) arabic.forEach((l, i) => { let x = 520; for (const w of l.split(' ')) { ar.put(p, w, x, 500 - i * 20, 12, { hidden: true, matrix: [-1, 0, 0, 1] }); x -= ar.wide(w, 12) + 4; } });
    p.pushOperators(L.popGraphicsState());
  }
  return { file: await save(doc, 'scan'), said, arabic, pages: 2 };
}
async function phrases() {
  const { doc, f, para, sheet } = await book(), ar = face(doc, 'KrTest Naskh', 'بابالنهركتوسقص،٤٥دفيمجل'), p = sheet(); let y = para(p, wrap(prose(140, 80), f, 11, 451), { y: 770 }) - 8;
  // (The words «باب النهر» in an English line: the first at the right.)
  const a = 'The old title ', b = ' was the gate of the river', two = ['باب', 'النهر']; let x = 72 + f.widthOfTextAtSize(a, 11); p.drawText(a.trimEnd(), { x: 72, y, size: 11, font: f });
  for (const w of [...two].reverse()) { ar.put(p, back(w), x, y, 11); x += ar.wide(w, 11) + 3; } p.drawText(b.trimStart(), { x: x + 1, y, size: 11, font: f }); y = para(p, wrap(prose(141, 80), f, 11, 451), { y: y - 14 }) - 14;
  // (Lines from the right; in each the phrase is one string, with a hole where the comma is drawn after it.)
  const lines = []; for (let i = 0; i < 5; i++) {
    const [q, r] = ['كتاب النهر', `ص ٤٥ في المجلد`], gap = 2.75, comma = ar.wide('،', 11), end = 523, wq = ar.wide(q, 11), wr = ar.wide(r, 11), left = end - wq - comma - gap - wr;
    p.node.setFontDictionary(ar.key, ar.ref); p.pushOperators(L.beginText(), L.setTextRenderingMode(0), L.setFontAndSize(ar.key, 11), L.setTextMatrix(1, 0, 0, 1, left, y - i * 18), L.PDFOperator.of('TJ', [doc.context.obj([ar.hex(back(r)), -(gap + comma) * 1000 / 11, ar.hex(back(q))])]), L.endText()); ar.put(p, '،', end - wq - comma, y - i * 18, 11); lines.push(`${q}، ${r}`);
  }
  return { file: await save(doc, 'phrases'), first: `${a}${two.join(' ')}${b}`, lines, pages: 1 };
}
async function eastern() {
  const { doc, f, para, sheet } = await book(), kana = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん', han = '山川水火木金土日月星海空雨雪風花', ja = face(doc, 'KrTest Mincho', `${kana}${han}、。`, 1000), p = sheet(); let y = para(p, wrap(prose(150, 70), f, 11, 451), { y: 770 }) - 12;
  const said = Array.from({ length: 3 }, (_x, k) => `${Array.from({ length: 118 + k * 7 }, (_y, i) => (i % 13 === 12 ? '、' : i % 4 === 1 ? han[(i * 3 + k) % han.length] : kana[(i * 7 + k * 5) % kana.length])).join('')}。`);
  for (const t of said) { for (let i = 0; i * 41 < t.length; i++) ja.put(p, t.slice(i * 41, i * 41 + 41), 72, y - i * 18, 11); y -= Math.ceil(t.length / 41) * 18 + 8; }
  // (A paragraph that begins with large words.)
  const big = `${han.slice(0, 6)}${said[0]}`; ja.put(p, big.slice(0, 6), 72, y - 14, 24); ja.put(p, big.slice(6, 33), 72 + 144, y - 14, 11); for (let i = 0; 33 + i * 41 < big.length; i++) ja.put(p, big.slice(33 + i * 41, 74 + i * 41), 72, y - 32 - i * 18, 11);
  return { file: await save(doc, 'eastern'), said, big, pages: 1 };
}
async function told() {
  const { doc, f, fb, para, sheet } = await book(), p = sheet(), all = [['1 The lamps', 2], ['2 The market of the winter and of the bridges that the river carries', 3], ['3 The orchard', 4], ['4 The meadow', 5]]; p.drawText('Contents', { x: 72, y: 760, size: 18, font: fb }); let y = 725;
  for (const [t, n] of all) { const ls = wrap(t, f, 12, 220); ls.forEach((l, i) => { p.drawText(l, { x: 72, y, size: 12, font: f }); if (i === ls.length - 1) { const no = String(n), x1 = 72 + f.widthOfTextAtSize(l, 12) + 3, x2 = 320 - f.widthOfTextAtSize(no, 12); p.drawText('.'.repeat(Math.floor((x2 - x1 - 3) / f.widthOfTextAtSize('.', 12))), { x: x1, y, size: 12, font: f }); p.drawText(no, { x: x2, y, size: 12, font: f }); } y -= 16; }); }
  for (const [t] of all) { const q = sheet(); q.drawText(t, { x: 72, y: 760, size: 16, font: fb }); para(q, wrap(prose(160 + t.length, 120), f, 12, 451), { y: 730, size: 12, step: 16 }); }
  return { file: await save(doc, 'told'), all, pages: 5, lines: 'printed' };
}

async function program() {
  const { doc, sheet } = await book(), mono = await doc.embedFont(L.StandardFonts.Courier), p = sheet(), said = ['class Boat:', '    def row(self, far):', '        for oar in self.oars:', '            if oar.wet:', '                oar.pull(far)', '        return far', '    def rest(self):', '        pass', 'class Mill:', '    def turn(self):', '        while self.wind:', '            self.grind()', '        return None'];
  said.forEach((t, i) => { const n = t.search(/\S/); p.drawText(t.slice(n), { x: 72 + n * 6, y: 770 - i * 12, size: 10, font: mono }); });
  return { file: await save(doc, 'program'), pages: 1, said };
}

async function letter() {
  const { doc, f, para, sheet } = await book(), p = sheet(), date = '14 March 2031', said = [prose(301, 70), prose(302, 50)], close = ['Yours faithfully,', 'Rosa Keller', 'Keeper of the mill at the river']; let y = 746;
  p.drawText(date, { x: 523 - f.widthOfTextAtSize(date, 11), y: 770, size: 11, font: f }); for (const t of said) y = para(p, wrap(t, f, 11, 451), { y }) - 8;
  close.forEach((t, i) => p.drawText(t, { x: 340, y: y - 10 - i * 16, size: 11, font: f })); return { file: await save(doc, 'letter'), pages: 1, date, said, close };
}

async function counted() {
  const { doc, f, para, sheet } = await book(), said = Array.from({ length: 9 }, (_x, i) => prose(401 + i, 30)); let p = sheet(), y = para(p, wrap(prose(400, 400), f, 11, 451), { y: 770 }) - 20;
  said.forEach((t, i) => { if (i === 7) { p = sheet(); y = 770; } p.drawText(String(i + 1), { x: 72, y, size: 9, font: f }); y = para(p, wrap(t, f, 9, 437), { x: 86, y, w: 437, size: 9, step: 11.5 }); }); return { file: await save(doc, 'counted'), pages: 2, said };
}

async function web() {
  const { doc, f, para, sheet } = await book(), p = sheet(), body = [prose(501, 80), prose(502, 90)], said = [prose(503, 24), prose(504, 26)]; let y = 770;
  body.forEach((t, i) => { const ls = wrap(t, f, 11, 440), end = para(p, ls, { y }); p.drawText(String(i + 1), { x: 73 + f.widthOfTextAtSize(ls[ls.length - 1], 11), y: end + 14 + 4.5, size: 7, font: f }); y = end - 8; });
  p.drawLine({ start: { x: 72, y: 130 }, end: { x: 523, y: 130 }, thickness: 0.75 }); y = 118;
  said.forEach((t, i) => { p.drawText(String(i + 1), { x: 72, y: y + 3.5, size: 6, font: f }); const ls = wrap(t, f, 9, 440); p.drawText(ls[0], { x: 77, y, size: 9, font: f }); y -= 11; for (const l of ls.slice(1)) { p.drawText(l, { x: 72, y, size: 9, font: f }); y -= 11; } });
  return { file: await save(doc, 'web'), pages: 1, body, said };
}

async function stood() {
  const { doc, f, fb, para, mid, sheet } = await book(), pages = [sheet(), sheet(), sheet(), sheet()], text = (k, n) => wrap(prose(k, n), f, 11, 451); pages.slice(0, 2).forEach((p) => mid(p, 'An Essay of the Harbour', 790, 10));
  mid(pages[0], 'The Harbour', 740, 20, fb); pages[0].drawLine({ start: { x: 72, y: 731 }, end: { x: 523, y: 731 }, thickness: 1 });
  const tops = [700, 766, 779, 779]; pages.forEach((p, k) => { let y = tops[k]; for (let i = 0; i < 7; i++) y = para(p, text(k < 2 ? 520 + k * 10 + i : k < 3 ? 536 - i : 530 + (i + 3) % 7, 60), { y }) - 6; });
  return { file: await save(doc, 'stood'), pages: 4, lines: 'printed', tops };
}

run([notes, lists, turned, cells, scan, phrases, eastern, told, marks, boxes, paper, program, letter, counted, web, stood], async (made, out) => {
  const own = (d, t) => d.blocks.find((b) => letters(textOf(b.xml)) === letters(t)), list = (b) => b && /<w:numId w:val="([1-9]\d*)"/.exec(b.xml)?.[1], ind = (d, b, side) => +(d.of(b.xml, new RegExp(`<w:ind [^>]*w:${side}="(-?\\d+)"`))?.[1] ?? 0), all = (d) => letters(d.blocks.map((b) => textOf(b.xml)).join(''));
  { const d = out.notes, says = new Map([...d.notes.matchAll(/<w:footnote (?![^>]*w:type=)[^>]*w:id="(\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g)].map((m) => [m[1], textOf(m[2]).trim()])), at = [...d.xml.matchAll(/<w:footnoteReference [^>]*w:id="(\d+)"/g)].map((m) => says.get(m[1]));
    ok(`1. each number in the text has its note, the late one too (${JSON.stringify(at)})`, JSON.stringify(at) === JSON.stringify(made.notes.said)); ok('1. no running foot says what they say', !Object.entries(d.parts).some(([n, x]) => n.includes('footer') && /Ibid/.test(textOf(x))));
    ok("1. the heading under the running head is the text's", !!own(d, 'Of the Winter Market') && !Object.values(d.parts).some((x) => /Winter Market/.test(textOf(x)))); ok('1. and the running head is a head', Object.entries(d.parts).some(([n, x]) => n.includes('header') && /Two Harbours/.test(textOf(x))) && !/TwoHarbours/.test(all(d))); }
  { const d = out.lists, m = made.lists, es = m.all.map((t) => own(d, t)), ids = new Set(es.map(list)); ok(`2. fourteen items, one list (lost: ${es.map((b, i) => (b ? '' : i + 1)).filter(Boolean).join(' ') || 'none'}; ${[...ids].join(' ')})`, es.every(Boolean) && ids.size === 1 && !ids.has(undefined));
    const bs = m.bib.map((t) => own(d, t)); ok(`2. eight entries of a bibliography, each hung and no list's (${bs.map((b) => (b ? `${ind(d, b, 'start')}/${ind(d, b, 'hanging')}${list(b) ? '!' : ''}` : 'lost')).join(' ')})`, bs.every((b) => b && !list(b) && Math.abs(ind(d, b, 'hanging') - 480) < 30 && Math.abs(ind(d, b, 'start') - 480) < 30));
    const ls = m.legal.map((t) => own(d, t) ?? own(d, t.slice(3))), ts = m.talk.map((t) => own(d, t)); ok(`2. numbered paragraphs are whole, their first line set in (${ls.map((b) => (b ? `${ind(d, b, 'firstLine')}/${ind(d, b, 'start')}` : 'torn')).join(' ')})`, ls.every((b) => b && Math.abs(ind(d, b, 'firstLine') - 720) < 40 && Math.abs(ind(d, b, 'start')) < 20));
    ok(`2. so are speeches after a dash, which stays (${ts.map((b) => (b ? `${ind(d, b, 'firstLine')}${list(b) ? '!' : ''}` : 'torn')).join(' ')})`, ts.every((b) => b && !list(b) && Math.abs(ind(d, b, 'firstLine') - 360) < 30)); const ps = m.plain.map((t) => own(d, t)); ok(`2. an initial makes no list of prose (${ps.map((b) => (b ? (list(b) ? 'list' : 'text') : 'lost')).join(' ')})`, ps.every((b) => b && !list(b)));
    const core = await d.zip.file('docProps/core.xml').async('string'); ok(`2. its language and its author are the file's (${/<w:lang [^>]*>/.exec(d.styles)?.[0]}, ${/<dc:creator>([^<]*)/.exec(core)?.[1]})`, /<w:lang w:val="fr-FR"/.test(d.styles) && /<dc:creator>A\. Writer</.test(core)); }
  { const d = out.turned, sz = [...d.xml.matchAll(/<w:pgSz [^>]*w:w="(\d+)" w:h="(\d+)"/g)].map((m) => `${m[1]}x${m[2]}`); ok(`3. each sheet is as it is shown (${sz.join(' ')})`, sz.length === 3 && sz[0] === '11900x16840' && sz[1] === '16840x11900' && sz[2] === '10000x14800');
    ok('3. and has its words, one paragraph each', made.turned.said.every((t) => own(d, t))); ok('3. no picture of them', !/<w:drawing>|<w:pict>/.test(d.xml)); }
  { const d = out.cells, ts = d.blocks.filter((b) => b.xml.startsWith('<w:tbl>')), rows = ts.length === 1 ? [...ts[0].xml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((r) => [...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) => textOf(c[0]).trim())) : [];
    ok(`4. the boxes are one table of nine rows of four (${ts.length}: ${rows.map((r) => r.length).join(' ')})`, JSON.stringify(rows) === JSON.stringify(made.cells.rows)); ok('4. and no drawing', !/<w:drawing>|<w:pict>/.test(d.xml)); }
  { const d = out.scan, text = all(d), n = (t) => text.split(letters(t)).length - 1; ok(`5. each page's words stand once, in order (${made.scan.said.map(n).join(' ')})`, made.scan.said.every((t) => n(t) === 1)); ok(`5. the Arabic ones too (${made.scan.arabic.map(n).join(' ')})`, made.scan.arabic.every((t) => n(t) === 1));
    ok('5. the picture that shows them is gone', !/<w:drawing>|<w:pict>/.test(d.xml) && !Object.values(d.parts).some((x) => /<w:drawing>|<w:pict>/.test(x))); }
  { const d = out.phrases, text = d.blocks.map((b) => textOf(b.xml)).join('\n'); ok('6. the Arabic phrase reads from the right in the English line', text.includes(made.phrases.first)); const n = made.phrases.lines.filter((l) => text.includes(l)).length; ok(`6. each comma stands in its phrase (${n} of 5)`, text.split(made.phrases.lines[0]).length - 1 === 5); }
  { const d = out.eastern, bs = made.eastern.said.map((t) => own(d, t)), en = d.blocks.find((b) => /[a-z]{4}/.test(textOf(b.xml))), rule = (b) => b && d.of(b.xml, /w:line="\d+" w:lineRule="(\w+)"/)?.[1]; ok(`7. Japanese lines are so many points high, English ones their font's (${bs.map(rule).join(' ')}; ${rule(en)})`, bs.every((b) => rule(b) === 'exact') && rule(en) === 'auto');
    ok(`7. eighteen of them (${bs.map((b) => b && d.of(b.xml, /w:line="(\d+)"/)?.[1]).join(' ')})`, bs.every((b) => b && Math.abs(+d.of(b.xml, /w:line="(\d+)"/)[1] - 360) < 8));
    const table = await d.zip.file('word/fontTable.xml').async('string'), of = /<w:font w:name="KrTest Mincho"[\s\S]*?<\/w:font>/.exec(table)?.[0] ?? '', bits = parseInt(/w:csb0="([0-9A-F]+)"/i.exec(of)?.[1] ?? '0', 16); ok(`7. its font is for Japanese (${bits.toString(16)}, ${/w:charset w:val="(\w+)"/.exec(of)?.[1]}); so is the text (${/<w:lang [^>]*>/.exec(d.styles)?.[0]})`, !!(bits & 0x20000) && /w:charset w:val="80"/.test(of) && /<w:lang [^>]*w:eastAsia="ja-JP"/.test(d.styles)); }
  { const d = out.told, long = made.told.all[1], b = blocks(d.xml).find((x) => letters(textOf(x.xml)).replace(/\.{3,}/g, '') === letters(long[0] + long[1])), after = b ? textOf(b.xml.slice(b.xml.lastIndexOf('<w:br/>'))) : ''; ok(`8. the entry of two lines breaks once, its page number after a word (${b ? (b.xml.match(/<w:br\/>/g) ?? []).length : 'lost'}; «${after}»)`, !!b && (b.xml.match(/<w:br\/>/g) ?? []).length === 1 && /[a-z]\W*3$/.test(after)); }
  { const d = out.marks, m = made.marks, es = m.items.map((t) => own(d, t)), ids = new Set(es.map(list)); ok(`9. six items under I. to VI., one list (${es.map((b) => (b ? list(b) ?? '-' : 'lost')).join(' ')})`, es.every(Boolean) && ids.size === 1 && !ids.has(undefined));
    const ws = m.who.map((t) => own(d, t)), ts = m.talk.map((t) => own(d, t)); ok(`9. four authors are no list (${ws.map((b) => (b ? list(b) ?? '-' : 'lost')).join(' ')})`, ws.every((b) => b && !list(b)));
    ok(`9. every speech a paragraph set in, its dash there (${ts.map((b) => (b ? `${ind(d, b, 'firstLine')}${list(b) ? '!' : ''}` : 'lost')).join(' ')})`, ts.every((b) => b && !list(b) && Math.abs(ind(d, b, 'firstLine') - 360) < 30));
    const says = new Map([...d.notes.matchAll(/<w:footnote (?![^>]*w:type=)[^>]*w:id="(\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g)].map((n) => [n[1], textOf(n[2]).trim()])), at = [...d.xml.matchAll(/<w:footnoteReference [^>]*w:id="(\d+)"/g)].map((n) => says.get(n[1])); ok(`9. each sign has its note, the late one too (${JSON.stringify(at)})`, JSON.stringify(at.map((t) => t && letters(t))) === JSON.stringify(m.notes.map(letters)));
    const text = d.blocks.map((b) => textOf(b.xml)); ok('9. the number follows the Arabic name', text.some((t) => t.includes(m.line))); ok(`9. the Arabic paragraph is one, in order (${text.filter((t) => /Harbour Lights|Mill, Stone/.test(t)).length})`, text.some((t) => t.trim() === m.said)); }
  { const d = out.boxes, m = made.boxes, ts = d.blocks.filter((b) => b.xml.startsWith('<w:tbl>')), of = (b) => [...b.xml.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) => c[0]), said = ts.map((b) => of(b).map((c) => textOf(c).trim()).filter(Boolean).join(' '));
    ok(`10. a row of boxes, a table with a tall cell, one of pictures; none of the chart (${said.join(' | ')})`, JSON.stringify(said) === JSON.stringify([m.row, m.side, m.caps].map((v) => v.join(' '))));
    const its = ts.length === 3 ? of(ts[2]) : []; ok(`10. each picture in its cell (${its.map((c) => (c.match(/<w:drawing>/g) ?? []).length).join(' ')})`, its.length === 4 && its.every((c) => (c.match(/<w:drawing>/g) ?? []).length === 1)); let seen = 0; for (const [n, x] of Object.entries(d.zip.files)) if (/^word\/media\/.*\.png$/.test(n)) seen += inked(await x.async('nodebuffer')); ok(`10. to be seen (${seen})`, seen > 0);
    ok('10. a colour is written as the format has it', !/w:(?:color|fill)="#/.test(d.xml + d.styles)); }
  { const d = out.paper, m = made.paper, text = all(d), ext = (x) => [...x.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map((v) => [v[1] / 12700, v[2] / 12700]), here = ext(d.xml), every = [d.xml, ...Object.values(d.parts)].join(''), h = own(d, m.head), size = (b) => +(d.of(b.xml, /<w:sz w:val="(\d+)"/)?.[1] ?? 0) / 2;
    ok(`11. the photograph stands in the text, as large as it was (${JSON.stringify(here.map((v) => v.map(Math.round)))})`, here.some(([w, t]) => Math.abs(w - 255) < 8 && Math.abs(t - 159) < 8) && d.blocks.findIndex((b) => letters(textOf(b.xml)).includes(letters(m.said[0]).slice(-20))) < d.blocks.findIndex((b) => letters(textOf(b.xml)).includes(letters(m.said[1]).slice(0, 20))));
    ok('11. the cover is whole, named by its words', ext(every).some(([w, t]) => w > 590 && t > 835) && new RegExp(`descr="[^"]*${m.title.join(' ')}`).test(every)); ok(`11. the text stands once, in order (${[...m.said, m.lean].map((t) => text.split(letters(t)).length - 1).join(' ')})`, [...m.said, m.lean].every((t) => text.split(letters(t)).length === 2));
    const b0 = d.blocks.find((b) => letters(textOf(b.xml)) === letters(m.said[0])), n0 = d.blocks.find((b) => letters(textOf(b.xml)).includes(letters(m.foot[0]).slice(0, 30))); ok(`11. the heading is one, the notes are small (${h && d.of(h.xml, /<w:pStyle w:val="([^"]+)"/)?.[1]} ${h && size(h)}; ${b0 && size(b0)}; ${n0 && size(n0)})`, !!h && !!b0 && !!n0 && /Heading|Title/.test(h.xml) && size(h) > size(b0) * 1.2 && size(n0) < size(b0) * 0.9 && Math.abs(size(b0) - 11) < 0.6);
    ok('11. no font of what recognised the words', !/w:embed/.test(await out.scan.zip.file('word/fontTable.xml').async('string'))); }
  { const d = out.eastern, b = own(d, made.eastern.big), rule = b && d.of(b.xml, /w:line="\d+" w:lineRule="(\w+)"/)?.[1]; ok(`7. lines with larger letters among them are as high as those need (${rule})`, !!b && rule !== 'exact'); }
  { const d = out.program, m = made.program, at = m.said.map((t) => { const b = d.blocks.find((x) => textOf(x.xml).trim() === t.trim()); return b ? ind(d, b, 'start') + ind(d, b, 'firstLine') - ind(d, b, 'hanging') : NaN; }), jc = d.blocks.filter((b) => /center|end|right/.test(d.of(b.xml, /<w:jc w:val="(\w+)"/)?.[1] ?? '')).length;
    ok(`12. every line of the program stands in as it did (${at.join(' ')})`, !jc && at.every((v, i) => Math.abs(v - m.said[i].search(/\S/) * 120) < 12)); const [, r, l] = /<w:pgMar [^>]*w:right="(\d+)"[^>]*w:left="(\d+)"/.exec(d.xml); ok(`12. between margins alike (${l} ${r})`, Math.abs(l - 1440) < 12 && l === r); }
  { const d = out.letter, m = made.letter, jc = (b) => b && d.of(b.xml, /<w:jc w:val="(\w+)"/)?.[1], es = m.close.map((t) => own(d, t)); ok(`12. the letter's closing words start at one place (${es.map((b) => (b ? `${jc(b)} ${ind(d, b, 'start')}` : 'lost')).join(', ')})`, es.every((b) => b && jc(b) !== 'end' && Math.abs(ind(d, b, 'start') - 5360) < 30));
    ok(`12. its date ends at the margin (${jc(own(d, m.date))})`, jc(own(d, m.date)) === 'end'); const main = /<w:pStyle w:val="(\w+)"/.exec(own(d, m.said[0])?.xml ?? '')?.[1]; ok(`12. the text's look is the document's own (${main})`, main === 'BodyText'); }
  { const d = out.counted, es = made.counted.said.map((t) => own(d, t)), ids = new Set(es.map(list)); ok(`12. nine numbered notes are one list (${es.map((b) => (b ? list(b) ?? '-' : 'lost')).join(' ')})`, es.every(Boolean) && ids.size === 1 && !ids.has(undefined)); }
  { const d = out.web, m = made.web, says = [...d.notes.matchAll(/<w:footnote (?![^>]*w:type=)[^>]*>([\s\S]*?)<\/w:footnote>/g)].map((n) => letters(textOf(n[1]))), refs = (d.xml.match(/<w:footnoteReference /g) ?? []).length;
    ok(`12. a web page's notes are the text's (${refs}, ${says.length})`, refs === 2 && m.said.every((t, i) => says[i]?.includes(letters(t)) && !d.blocks.some((b) => letters(textOf(b.xml)).includes(letters(t).slice(0, 40))))); }
  { const d = out.stood, m = made.stood, at = [], pt = (x, re) => +(d.of(x, re)?.[1] ?? 0) / 20;
    // (Where each page's first words of the text stand, by what the document says of the margins, and of the lines and the room over them.)
    const tops = [...d.xml.matchAll(/<w:pgMar [^>]*w:top="(\d+)"/g)].map((x) => x[1] / 20), edge = (x, side) => { const e = new RegExp(`<w:${side} [^>]*w:sz="(\\d+)" w:space="(\\d+)"`).exec(x); return e ? e[1] / 8 + +e[2] : 0; }; let y = 0, was = -1;
    for (const { xml: x, sect } of blocks(d.xml)) {
      if (sect !== was || /<w:pageBreakBefore\/>/.test(x)) { was = sect; y = tops[sect]; at.push(0); }
      const line = pt(x, /<w:spacing [^>]*w:line="(\d+)"/), n = (x.match(/<w:br\/>/g) ?? []).length + 1; y += pt(x, /<w:spacing [^>]*w:before="(\d+)"/) + edge(x, 'top'); if (n > 1 && !at[at.length - 1]) at[at.length - 1] = 842 - y - line * 0.8; y += n * line + edge(x, 'bottom');
    }
    ok(`13. as printed: each page's text begins where the page has it: under a running head and a title with a line below it, under the head alone, and higher on the pages without one (${at.map((v) => v.toFixed(1)).join(', ')})`, at.length === 4 && at.every((v, i) => Math.abs(v - m.tops[i]) < 1.2));
    ok(`13. and no page's text is told to begin over the end of its head (${tops.map((v) => v.toFixed(1)).join(', ')})`, tops[0] > 842 - 790 + 2); }
  void sections;
});

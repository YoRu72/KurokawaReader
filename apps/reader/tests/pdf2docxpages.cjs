// node tests/pdf2docxpages.cjs: PDF → Word («Easy to edit») of a file Word itself made gives back its pages: what a page
// end cut is one again, what the writer ended stays ended, and the parts of a document are Word's own. The file is made up:
// tests/pdf2docx/wordpdf.cjs, which sets lines and pages as Word 2010 does.
// 1. A paragraph a page end cuts is tagged as two: it is one, with no break in it. A page its writer ended early keeps its break,
//    a full one has none. A note counts against the room there only from the line that calls it.
// 2. A note a page end cuts is one footnote, on the number that calls it; so is a note whose number the file names by the
//    mirror of its opening bracket, «)١)». The line Word keeps under the notes for a note that goes on is told, and the lower
//    margin is under it, where the pages with no notes have it.
// 3. Titles are Heading 1, the list a list with the sign and the font it has — an item with another sign is another list's —, the
//    contents a field.
// 4. Line spacing is told in lines, as it was typed: 1, and 1.15 (240 and 276 of Word's units), a title of one line too; and the
//    space over a paragraph in whole points, whatever the two spacings (what is over one line stands under the text). A note of
//    one line shows its spacing by where it stands under the note before.
// 5. A paragraph that leaves a line of its own alone at a page's end may do so (widow control off); one that was sent on whole
//    though its first line had room may not, which is why: it has no page break.
// 6. An underline as deep as the font says is its words'.
// 7. Tabs typed in a line are tabs, their stops where the page has the words; three of them do not make a verse of it.
// 8. Verse is a table of halves, an empty one no taller than its row's type. The break of a page that begins with verse stands in
//    a line of its own before the table, a point high, which the first row gives back (LibreOffice passes over some in a cell).
// 9. The file keeps the order the format has for its properties (tests/pdf2docx/order.cjs), or Word may not open it.
// 10. The same pages with no tags are read by their looks, as ever: a section for each page, no notes, no field.
// 11. A page its writer left empty is a page, however full the one before it (its notes reach the foot); a list's sign that is a
//    picture is the list's sign, no paragraph of its own; a line whose letters stand nearer than their widths say is told so
//    where each letter is a thing by itself (vowelled words are).
// 12. Files of other hands, tagged as Office's are (officepdf.cjs). No word of any file here is lost: the words drawn and the
//    words written are counted against each other.
//    - Notes marked «a» or «*» are footnotes with that mark, on every page; one nothing calls, and an endnote after a footnote,
//      are no part of the note before.
//    - Notes numbered on from page to page are numbered on. A title that stands under the end of a paragraph the page before
//      began has no page break. A paragraph longer than a page is one, with no empty one in it.
//    - A table with no rules keeps its cells' words apart; so does a ruled one of Arabic cells of several lines.
//    - Two or three ragged lines set in from the start stay there. A section of narrower lines ends its page. The headings
//      of two columns are headings. Slides, none of them full, each begin a page. Words no tag holds stand at their place, a running head and number as such; a table over two pages is one, its head row, said again there as an artifact, in it once and told to be its head, a row the page end cut whole; its edge is where the page has it.
//      Verse over two pages keeps its columns' width though the second begins with one word. A list counts on from 9 to 10 at one level. A verse a note's call stands beside is verse.
// 13. The file keeps to Word's limits (order.cjs): a picture that ends a page, under it less room than the margin has, stands at its place, though the page begins with the rest of a paragraph;
//    a font's name of more than 31 letters is a shorter one, the same in every run and in the file's own font; a link to a page that begins
//    with a table reaches it, and so does one to a page that begins inside a paragraph; a note that ends in verse ends in a paragraph; a paragraph that names its words through objects of their own
//    has them all. A sheet larger than Word's largest, 22 inches, is that large and all on it with it, the type too; a ruled table of
//    seventy columns, more than Word has, is text where the page has it.
// 14. A page's structure tree is that page's (scripts/patch-pdfjs.mjs): of a table over forty pages each has its own rows, not all of
//    them again, or a table of 400 pages takes minutes and the memory of 160,000 pages' worth.
// 15. The notes' rule is the line over the notes, not that of an ornament that closes the text above them: its picture keeps its
//    middle. A note that ends in verse has a line after the table, as every text of a Word file ends in a paragraph.
// 16. A chart, words in drawn boxes, hangs with its words from an empty line as high as it, in the text: also under the end of a
//    paragraph the page before began, where no section begins. A page that begins with one begins by itself, however full the page
//    before it is, and the ornament under the chart stands where the page has it. The page's own head, wider than the chart, has its
//    number and title at their places. The chart's words are said right to left. In a file without tags the chart stays in the page's
//    head part, which only a page that begins by itself shows: nothing goes on onto such a page.
// 1 to 12, and 15, twice: the pages read by the app itself, and in two lanes (krLanes), as a longer file's are.
// (KR_DIST=<dir> runs it against another build.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os'); const url = require('url');
const JSZip = require('jszip'); const { wordPdf, wordBook } = require('./pdf2docx/wordpdf.cjs'); const { officePdf } = require('./pdf2docx/officepdf.cjs'); const faults = require('./pdf2docx/order.cjs');
const DIST = path.resolve(process.env.KR_DIST || path.join(__dirname, '../dist'));
const PORT = 5193;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p2d-pages-'));

const WORDS = 'الفاعل اسم مرفوع يتقدمه فعل تام أو شبهه ولا يجوز أن يتقدم على رافعه عند البصريين خلافا للكوفيين ويجب إفراد الفعل معه وإن كان مثنى أو مجموعا وقد يحذف عامله جوازا متى تم كلام مفيد من الكلام السابق وتلحق الفعل تاء ساكنة'.split(' ');
/** So many words, none of these texts like another. */
const prose = (from, n) => Array.from({ length: n }, (_x, i) => WORDS[(from * 11 + i * 3 + ((i * i) >> 4)) % WORDS.length]).join(' ');
const at = (text, n, mark) => text.split(' ').map((w, i) => (i === n ? w + mark : w)).join(' ');
const ONE = 'باب الفاعل', TWO = 'باب النائب عنه';
// (The page ends inside CUT where a sentence does: only the file's shape tells that the paragraph goes on.)
const CUT = at(prose(3, 120), 55, '.'), ENDED = prose(7, 40), PLAIN = prose(1, 60), LOOSE = prose(2, 60), ITEMS = [prose(4, 4), prose(5, 5), prose(6, 3)], DASHED = prose(15, 4);
const WHOLE = prose(16, 40), LONE = prose(18, 20), NOTE1 = prose(8, 14), NOTE2 = prose(9, 70), TABS = ['باب النعت', 'باب العطف', 'باب البدل'];
const LATE = prose(23, 48), LATER = [[prose(20, 14), 0.9], [prose(21, 5), 0.9], [prose(22, 5), 1]];
const TEXT = { fill: 'both', first: 24 };
// (Verse as Word sets it, a table of two halves a row, on the last page: a second half is wanting.)
const VERSE = [['باب الفاعل اسم مرفوع', 'فعل تام أو شبهه'], ['يتقدمه فعل تام أو', '']];
const verse = VERSE.flatMap((row, i) => row.map((text, c) => ({ text, y: 395 - i * 19.2, left: c ? 60 : 220, right: c ? 200 : 360, path: [['Table', 'v'], ['TR', `v${i}`], ['TD', `v${i}${c}`], ['P', `v${i}${c}`]] })));
const book = () => { const pages = made(); pages.at(-1).splice(1, 0, ...verse); return [...pages, [...verse.map((v) => ({ ...v, y: v.y + 117.6, path: v.path.map(([r, k]) => [r, `w${k}`]) })), { ...TEXT, text: prose(37, 60), y: 474.2 }]]; };
const made = () => wordBook([
  { tag: 'H1', text: ONE, size: 20 }, { ...TEXT, text: PLAIN, before: 6, under: [1, 3] }, { ...TEXT, text: LOOSE, k: 1.15, before: 6 }, { ...TEXT, text: CUT, before: 6 },
  ...ITEMS.map((text, i) => ({ text, right: 330, mark: '\uf07c', path: [['L', 'a'], ['LI', `a${i}`], ['LBody', `a${i}`]] })), { text: DASHED, right: 330, mark: '-', path: [['L', 'a'], ['LI', 'a3'], ['LBody', 'a3']] }, { ...TEXT, text: prose(10, 30) },
  { ...TEXT, text: at(ENDED, 12, '{~١}'), fresh: true, notes: [{ text: `{١} ${NOTE1}`, fill: 'both' }] },
  { ...TEXT, text: prose(11, 60) }, { ...TEXT, text: at(prose(12, 40), 5, '{٢}'), notes: [{ text: `{٢} ${NOTE2}`, fill: 'both', keep: 3 }] }, { ...TEXT, text: prose(13, 160) },
  { tag: 'H1', text: TWO, size: 20, fresh: true }, { ...TEXT, text: prose(14, 90), before: 6 }, { ...TEXT, text: prose(15, 84) }, { ...TEXT, text: WHOLE, together: true }, { ...TEXT, text: prose(17, 154) }, { ...TEXT, text: LONE },
  { text: ONE, folio: '١', fresh: true, path: [['TOC', 'c'], ['TOCI', 'c1']] }, { text: TWO, folio: '٥', path: [['TOC', 'c'], ['TOCI', 'c2']] }, { text: TABS.join(' \t'), size: 11, before: 12 },
  { ...TEXT, text: prose(24, 166) },
  { ...TEXT, text: ['٣', '٤', '٥'].reduce((t, n, i) => at(t, [30, 33, 47][i], `{${n}}`), LATE), fresh: true, notes: LATER.map(([t, k], i) => ({ text: `{${'٣٤٥'[i]}} ${t}`, fill: 'both', k })) },
]);

const FOOT = prose(30, 12), TIGHT = prose(31, 9), PICS = [prose(32, 5), prose(33, 6)];
const small = () => [...wordBook([{ ...TEXT, text: at(FOOT, 5, '{1}'), notes: [{ text: `{1} ${prose(34, 9)}` }] }]), [],
  [...PICS.map((text, i) => ({ text, right: 330, y: 520 - i * 30, picture: true, path: [['L', 'p'], ['LI', `p${i}`], ['LBody', `p${i}`]] })), { text: TIGHT, tight: 0.8, y: 440 }, { ...TEXT, text: prose(35, 70), y: 400 }],
  [{ ...TEXT, text: at(prose(39, 30), 5, '{2}'), y: 520 }, { leaf: 380 }, { rule: 130 }, { text: `{2} ${prose(38, 6)}`, size: 11, y: 112, path: [['Note', 'n'], ['P', 'n']] },
    ...[0, 1].map((c) => ({ text: VERSE[0][c], size: 11, y: 92, left: c ? 60 : 220, right: c ? 200 : 360, path: [['Note', 'n'], ['Table', 'n'], ['TR', 'n'], ['TD', `n${c}`], ['P', `n${c}`]] }))]];

// (A verse of one row whose second half is called by a note in digits near its own size, raised beside it; a half alone under it.)
const HALVES = [prose(60, 3), prose(61, 3), prose(62, 3)], CALLED = prose(63, 9);
const called = () => {
  const [page] = wordBook([{ ...TEXT, text: prose(64, 24), notes: [{ text: `{1} ${CALLED}` }] }]);
  const on = (r, c) => [['Table', 'h'], ['TR', `h${r}`], ['TD', `h${r}${c}`], ['P', `h${r}${c}`]];
  return [[...page, { text: HALVES[0], left: 220, right: 360, y: 395, path: on(0, 0) }, { text: HALVES[1], left: 74, right: 200, y: 395, path: on(0, 1) }, { text: '1', size: 15, left: 40, right: 72, y: 402, path: on(0, 1) },
    { text: HALVES[2], left: 140, right: 280, y: 365, path: on(1, 0) }]];
};

const TALE = 'the river ran past an old mill where nobody had worked since winter and her brother kept his boat under the broken stairs because rain came through every other roof along that side of town'.split(' ');
const tale = (from, n) => { const t = Array.from({ length: n }, (_x, i) => TALE[(from * 7 + i * 5 + ((i * i) >> 3)) % TALE.length]).join(' '); return `${t[0].toUpperCase()}${t.slice(1)}.`; };
const P = (name) => [['P', name]], noted = (kind, name, mark, text, y) => [{ text: mark, size: 9, x: 60, y, path: [[kind, name], ['Lbl', name]] }, { text, size: 9, x: 76, width: 284, y, path: [[kind, name], ['P', name]] }];
const REMARKS = [tale(1, 9), tale(2, 30), tale(3, 8), tale(4, 9), tale(5, 9), tale(6, 24)];
const signs = () => [
  [{ text: at(tale(7, 240), 9, '{a}'), path: P('s1') }, ...noted('Footnote', 'f1', 'a', REMARKS[0], 74)],
  [{ text: at(tale(8, 230), 9, '{b}'), path: P('s2') }, ...noted('Footnote', 'f2', 'b', REMARKS[1], 88)],
  [{ text: at(at(tale(9, 200), 9, '{*}'), 30, '{c}'), path: P('s3') }, ...noted('Footnote', 'f3', '*', REMARKS[2], 100), ...noted('Footnote', 'f4', 'c', REMARKS[3], 86), ...noted('Footnote', 'f5', 'd', REMARKS[4], 72)],
  [{ text: tale(10, 60), path: P('s4') }, ...noted('Endnote', 'e1', 'i', REMARKS[5], 330)],
];
const OVER = tale(11, 330), LONG = tale(12, 760), TITLES = ['The mill', 'The boat'];
const numbered = (n, y) => noted('Footnote', `g${n}`, String(n), tale(20 + n, 8), y);
const onward = () => [
  [{ text: TITLES[0], size: 18, path: [['H1', 't1']] }, { text: at(at(tale(13, 60), 4, '{1}'), 9, '{2}'), path: P('o1'), gap: 6 }, { text: OVER, path: P('o2'), gap: 6, part: [0, 20] }, ...numbered(1, 90), ...numbered(2, 76)],
  [{ text: OVER, path: P('o2'), part: [20, 99] }, { text: TITLES[1], size: 18, path: [['H1', 't2']], gap: 14 }, { text: at(tale(14, 150), 4, '{3}'), path: P('o3'), gap: 6 }, ...numbered(3, 76)],
  [{ text: at(tale(15, 40), 4, '{4}'), path: P('o4') }, { text: LONG, path: P('o5'), gap: 6, part: [0, 25] }, ...numbered(4, 76)],
  [{ text: LONG, path: P('o5'), part: [25, 58] }], [{ text: LONG, path: P('o5'), part: [58, 999] }, { text: tale(16, 90), path: P('o6'), gap: 6 }],
];
const SIDES = [tale(17, 40), tale(18, 34)], QUOTED = tale(19, 26), NARROW = tale(27, 170), AFTER = tale(28, 120), HEADS = ['1. Of the river', '2. Of the stairs'];
const cell = (i, x) => ({ text: SIDES[i], x, width: 135, y: 400, path: [['Table', 't'], ['TR', 't'], ['TD', `t${i}`], ['P', `c${i}`]] });
const column = (i, x) => [{ text: HEADS[i], x, width: 140, y: 480, path: [['H2', `h${i}`]] }, ...[0, 1, 2].map((k) => ({ text: tale(30 + i * 3 + k, [38, 30, 44][k]), x, width: 140, justify: true, gap: 6, path: P(`k${i}${k}`) }))];
const sides = () => [
  [{ text: tale(29, 80), justify: true, path: P('i1') }, cell(0, 60), cell(1, 220), { text: tale(33, 60), justify: true, y: 280, path: P('i2') }, { text: QUOTED, x: 90, width: 270, gap: 8, path: P('q') }, { text: tale(34, 80), justify: true, gap: 8, path: P('i3') }],
  [{ text: NARROW, x: 110, width: 200, justify: true, path: P('n') }, { text: tale(35, 60), x: 110, width: 200, justify: true, path: P('n2'), gap: 6 }], [{ text: AFTER, justify: true, path: P('n3') }, { text: tale(36, 160), justify: true, path: P('n4') }],
  [{ text: 'A paper in two columns', size: 18, path: [['H1', 'c']] }, ...column(0, 60), ...column(1, 220)],
];
const slides = () => [40, 41, 42].map((i) => [{ text: tale(i, 5), size: 30, y: 380, path: P(`l${i}`) }, { text: tale(i + 3, 60), size: 18, y: 330, path: P(`m${i}`) },
  // (Two short paragraphs side by side: no formula, whose picture would have their words.)
  { text: 'Door 7', size: 18, y: 180, path: P(`n${i}`) }, { text: 'Tea at six', x: 400, size: 18, y: 180, path: P(`o${i}`) }]);
// (Tagged pages another program stamped: a head, one page another's, and the pages' numbers, in no element.)
const stamped = () => [60, 61, 62, 63].map((i, k) => [{ text: tale(i, 110), justify: true, path: P(`s${i}`) }, { bare: true, text: k === 2 ? 'Found later' : 'Own copy', size: 8, x: 190, y: 562 }, { bare: true, text: `${k + 1}`, size: 8, x: 208, y: 24 }]);
// (A ruled table over two pages, its head row said again on the second as an artifact, at the page's top, the row under it the rest of the
// first page's last.)
const long = () => {
  const row = (r, y, a, b) => [[a, 66], [b, 216]].map(([text, x], i) => ({ text, x, y, path: [['Table', 'w'], ['TR', `w${r}`], ['TD', `w${r}${i}`], ['P', `w${r}${i}`]] })).filter((p) => p.text);
  return [[{ text: tale(70, 190), justify: true, path: P('w1') }, { xs: [60, 210, 360], ys: [140, 120, 100, 80] }, ...row(0, 126, 'Name', 'Count'), ...row(1, 106, 'Apples', 'Seven'), ...row(2, 86, 'Plums', 'Eleven and')],
    [{ xs: [60, 210, 360], ys: [560, 540, 520, 500] }, ...row(3, 546, 'Name', 'Count').map((p) => ({ ...p, path: undefined, bare: 'Artifact' })), ...row(2, 526, '', 'a half'), ...row(4, 506, 'Pears', 'Nine'), { text: tale(71, 120), justify: true, y: 470, path: P('w2') }]];
};
// (Verse over two pages: at the second's top only the end of a half that went on there, a short one.)
const HALVED = [...VERSE[0], prose(65, 4), prose(66, 4), 'وقد', prose(67, 4), prose(68, 4)];
const cutVerse = () => {
  const on = (r, c, text, y, left) => ({ text, y, left, right: c ? 200 : 360, path: [['Table', 'x'], ['TR', `x${r}`], ['TD', `x${r}${c}`], ['P', `x${r}${c}`]] });
  return [[{ ...TEXT, text: prose(69, 100), y: 520 }, on(0, 0, HALVED[0], 110, 220), on(0, 1, HALVED[1], 110, 60), on(1, 0, HALVED[2], 80, 220), on(1, 1, HALVED[3], 80, 60)],
    [on(1, 1, HALVED[4], 520, 150), on(2, 0, HALVED[5], 490, 220), on(2, 1, HALVED[6], 490, 60), { ...TEXT, text: prose(70, 60), y: 450 }]];
};
// (A list whose numbers are set flush to their stops: «10.» begins further out than «9.».)
const COUNTED = [8, 9, 10, 11].map((n) => [n, tale(80 + n, 7)]);
const counted = () => [[{ text: tale(79, 60), path: P('y1') }, ...COUNTED.flatMap(([n, text], i) => [{ text: `${n}.`, x: n > 9 ? 60 : 66.1, y: 400 - i * 16, path: [['L', 'y'], ['LI', `y${n}`], ['Lbl', `y${n}`]] }, { text, x: 84, width: 276, y: 400 - i * 16, path: [['L', 'y'], ['LI', `y${n}`], ['LBody', `y${n}`]] }]), { text: tale(78, 90), y: 300, path: P('y2') }]];
const BOXES = [0, 1, 2, 3].map((i) => prose(40 + i, 11 + i));
const ruled = () => [[{ ...TEXT, text: prose(50, 40), y: 520 }, { xs: [60, 210, 360], ys: [400, 325, 250] },
  ...BOXES.map((text, i) => ({ text, left: i % 2 ? 66 : 216, right: i % 2 ? 204 : 354, y: 380 - 75 * (i >> 1), size: 12, path: [['Table', 'r'], ['TR', `r${i >> 1}`], ['TD', `r${i}`], ['P', `r${i}`]] })), { ...TEXT, text: prose(51, 40), y: 220 }]];
/** The words drawn that are not written, and those written that are not drawn (what pages say twice, once): numbers and marks apart. */
const astray = (pages, d) => {
  const count = (t) => { const m = new Map(); for (const w of t.match(/\p{L}{3,}/gu) ?? []) m.set(w, (m.get(w) ?? 0) + 1); return m; };
  const said = count([...new Map(pages.flat().filter((p) => p.text && p.bare !== 'Artifact').map((p) => [`${p.path?.at(-1)} ${p.text}`, p.text])).values()].join(' ').replace(/\{[^}]*\}/g, ' ')), got = count(d.all);
  return [...new Set([...said.keys(), ...got.keys()])].filter((w) => said.get(w) !== got.get(w)).map((w) => `${w} ${said.get(w) ?? 0}:${got.get(w) ?? 0}`);
};
// (Six pages of one text, two of which end in a picture, lower than any page's text; one that begins with a table; a note that ends in verse.)
const NAMED = 'KrTest A Naskh Of Quite A Long Name', APART = prose(41, 60), LINKED = prose(42, 6), INTO = prose(44, 6), SMALLER = prose(47, 5);
const row = (n, texts, y) => texts.map((text, c) => ({ text, y, left: c ? 60 : 220, right: c ? 200 : 360, path: [['Table', n], ['TR', `${n}${y}`], ['TD', `${n}${y}${c}`], ['P', `${n}${y}${c}`]] }));
const shots = () => wordBook([{ ...TEXT, text: prose(43, 1500) }]).slice(0, 6).map((p, k) => (k % 3 === 1 ? [{ ...p[0], lines: p[0].lines.slice(0, 18) }, { photo: [180, 90], y: 40 - k, left: 100 + 10 * k, path: [['P', `f${k}`], ['Figure', `f${k}`]] }] : p));
const limits = () => [
  [{ ...TEXT, text: APART, y: 520, apart: true }, { text: LINKED, y: 330, link: 8 }, { text: INTO, y: 300, link: 3 }], ...shots(),
  [...row('t', ['باب الفاعل اسم', 'فعل تام أو'], 520), ...row('t', ['مرفوع يتقدمه', 'شبهه ولا يجوز'], 500), { ...TEXT, text: at(prose(45, 100), 7, '{1}'), y: 440 },
    { tag: 'Note', size: 11, text: `{1} ${prose(46, 8)}`, y: 110 }, ...[90, 76].flatMap((y) => row('n', ['باب الفاعل اسم مرفوع', 'فعل تام أو شبهه'], y).map((p) => ({ ...p, size: 11, path: [['Note', 'n'], ...p.path] })))],
];
const large = () => { const p = [{ text: prose(48, 6), size: 160, y: 2000, left: 300, right: 2700 }, { ...TEXT, text: prose(49, 60), size: 60, y: 1500, left: 300, right: 2700, first: 0 }]; p.size = [3000, 2400]; return [p, [{ ...TEXT, text: SMALLER, y: 500 }]]; };

// (Words in drawn boxes: under the end of a paragraph, and first on a page after a full one. A number and a title over each page, further
// apart than the boxes.)
const LABELS = ['اسم:', 'فعل', 'تام', 'رافعه', 'خلافا'], SPOTS = [[180, 440], [100, 380], [260, 380], [100, 320], [260, 320]], RUNS = wordBook([{ ...TEXT, text: prose(60, 230) }]);
const over = (n) => [{ sign: n, x: 62, y: 565 }, { sign: 'من ما', x: 330, y: 565 }];
const chart = (name, down) => LABELS.flatMap((text, i) => [{ box: [SPOTS[i][0], SPOTS[i][1] - down, SPOTS[i][0] + 60, SPOTS[i][1] + 30 - down] }, { text, size: 12, left: SPOTS[i][0], right: SPOTS[i][0] + 45, y: SPOTS[i][1] + 10 - down, path: P(`${name}${i}`) }]);
const charted = () => {
  const full = wordBook([{ ...TEXT, text: prose(62, 300) }])[0][0];
  return [[...over('٣'), ...RUNS[0]], [...over('٤'), ...RUNS[1], ...chart('b', 130)], [...over('٥'), { ...full, text: full.lines.map(([t]) => t).join(' ') }], [...over('٦'), ...chart('c', 0), { leaf: 240, span: 90 }], [...over('٧'), { ...TEXT, text: prose(61, 60), y: 520 }]];
};

async function convert(browser, file, lanes) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage(); page.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await page.addInitScript((n) => { globalThis.krLanes = n; }, lanes);
  await page.goto(`http://127.0.0.1:${PORT}/`); await page.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.convert', JSON.stringify({ docxResult: 'edit' })); }); await page.reload();
  await page.setInputFiles('input[type=file]', [file]); await page.waitForSelector('.book-card', { timeout: 60000 }); await page.waitForTimeout(300);
  const card = await page.$('.book-card'); await card.dispatchEvent('contextmenu'); await page.waitForSelector('.sel-actions');
  if (!(await page.$('.sel-actions button:has-text("Convert")'))) { await page.click('.sel-actions button:has-text("More")'); await page.waitForSelector('.sheet'); await page.click('.sheet button:has-text("Convert")'); } else await page.click('.sel-actions button:has-text("Convert")');
  await page.waitForSelector('.convert-target'); await page.click('.convert-target:has-text("Word")');
  await page.waitForSelector('.convert-result:not([hidden]) button', { timeout: 120000 });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.convert-result button:has-text("Save")')]);
  const out = path.join(tmp, 'out.docx'); await dl.saveAs(out); await ctx.close(); if (process.env.KEEP) fs.copyFileSync(out, path.join(process.env.KEEP, `${path.basename(file, '.pdf')}${lanes}.docx`));
  return JSZip.loadAsync(fs.readFileSync(out));
}

/** The document's paragraphs, each with its text (a note's number «#») and a property asked of it: its own, or its style's. */
async function read(zip) {
  const part = async (n) => (await zip.file(`word/${n}.xml`)?.async('string')) ?? ''; const xml = await part('document'), styles = await part('styles');
  const style = new Map([...styles.matchAll(/<w:style [^>]*w:styleId="([^"]+)"[\s\S]*?<\/w:style>/g)].map((m) => [m[1], m[0]]));
  const paras = [...xml.matchAll(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g)].map((m) => {
    const of = (re) => { const own = re.exec(/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(m[0])?.[0] ?? ''); if (own) return own; for (let s = /<w:pStyle w:val="([^"]+)"/.exec(m[0])?.[1]; s; s = /<w:basedOn w:val="([^"]+)"/.exec(style.get(s) ?? '')?.[1]) { const v = re.exec(style.get(s) ?? ''); if (v) return v; } return null; };
    const said = (re) => { for (let s = /<w:pStyle w:val="([^"]+)"/.exec(m[0])?.[1]; s; s = /<w:basedOn w:val="([^"]+)"/.exec(style.get(s) ?? '')?.[1]) { const v = re.exec(style.get(s) ?? ''); if (v) return v; } return null; };
    return { xml: m[0], of, /** What its style says. */ said, text: [...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:footnoteReference /g)].map((x) => x[1] ?? '#').join('').trim() };
  });
  const noteLines = [...(await part('footnotes')).matchAll(/<w:footnote (?![^>]*w:type=)[\s\S]*?<\/w:footnote>/g)].map((m) => { const s = /<w:pStyle w:val="([^"]+)"/.exec(m[0])?.[1]; return +(/w:line="(\d+)"/.exec(m[0]) ?? /w:line="(\d+)"/.exec(style.get(s) ?? '') ?? [0, 0])[1]; });
  const notes = [...(await part('footnotes')).matchAll(/<w:footnote (?![^>]*w:type=)[\s\S]*?<\/w:footnote>/g)].map((m) => [...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join('').replace(/^[\s()]+/, '').trim());
  const under = /w:type="continuationNotice"[\s\S]*?<\/w:footnote>/.exec(await part('footnotes'))?.[0] ?? '';
  const heads = [...new Set(await Promise.all(Object.keys(zip.files).filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n)).map(async (n) => (await zip.file(n).async('string')).replace(/^[\s\S]*?<w:(?:hdr|ftr)[^>]*>/, ''))))].join('');
  const all = (xml + await part('footnotes') + heads).replace(/<wp:(?:posOffset|align)>[^<]*/g, '').replace(/(<w:footnoteReference w:customMarkFollows[^>]*\/>)<w:t>[^<]*<\/w:t>/g, '$1').replace(/<w:instrText[^>]*>[^<]*<\/w:instrText>/g, '').replace(/<w:(?:tab|br)\b[^>]*\/>|<\/w:p>/g, ' ').replace(/<[^>]+>/g, '');
  return { zip, all, settings: await part('settings'), faults: await faults(zip), xml, paras, notes, noteLines, under: +(/w:line="(\d+)"/.exec(under)?.[1] ?? 0), styles, foot: await part('footnotes'), fonts: await part('fontTable'), low: +(/<w:pgMar [^>]*w:bottom="(\d+)"/.exec(xml)?.[1] ?? 0), numbering: await part('numbering') };
}

/** Of each picture: how many of its rows have something drawn in its middle, and how many rows there are. */
async function pixels(browser, pngs) {
  const ctx = await browser.newContext(), page = await ctx.newPage();
  const got = await page.evaluate((all) => Promise.all(all.map(async (b) => {
    const im = new Image(); im.src = `data:image/png;base64,${b}`; await im.decode(); const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(im.width >> 1, 0, 1, im.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return [n, im.height];
  })), pngs); await ctx.close(); return got;
}

/** What each page the document itself starts begins with. */
const breaksOf = (d) => d.paras.map((p, i) => (p.of(/<w:pageBreakBefore\/>/) || /<w:br w:type="page"\/>/.test(p.xml) || /<w:sectPr/.test(d.paras[i - 1]?.xml ?? '') ? p.text.slice(0, 14) : '')).slice(1).filter(Boolean);

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch();
  try {
    const pages = book(), f = path.join(tmp, 'word.pdf'), g = path.join(tmp, 'plain.pdf'); fs.writeFileSync(f, await wordPdf(pages)); fs.writeFileSync(g, await wordPdf(pages, undefined, { untagged: true }));
    if (process.env.KEEP) for (const x of [f, g]) fs.copyFileSync(x, path.join(process.env.KEEP, path.basename(x)));
    ok(`the made-up file has a paragraph and a note cut by a page end, on ten pages (${pages.length})`, pages.length === 10 && pages[0].at(-1).text === CUT && pages[1][0].text === CUT && pages[3].at(-1).tag === 'Note' && pages[5][0].text === WHOLE && pages[6][0].text === LONE);
    for (const lanes of [0, 2]) {
      console.log(lanes ? `in ${lanes} lanes` : 'by the app itself');
      const d = await read(await convert(browser, f, lanes)), by = (t) => d.paras.filter((p) => p.text.replace(/\(#\)/g, '') === t), breaks = breaksOf(d);
      ok(`the file keeps the format's order and declares what it names (${d.faults.join('; ') || 'no fault'})`, !d.faults.length);
      ok('a paragraph a page end cuts is one', by(CUT).length === 1);
      ok(`the pages the writer ended, and only those, begin with a break — ${breaks.join(' | ')}`, breaks.length === 4 && breaks[0] === ENDED.slice(0, 14) && breaks[1] === TWO && breaks[2].startsWith(ONE) && breaks[3] === LATE.slice(0, 14));
      ok(`the footnotes, each whole — ${d.notes.map((t) => t.split(' ').length)} words`, d.notes.length === 5 && [NOTE1, NOTE2, ...LATER.map(([t]) => t)].every((t, i) => d.notes[i] === t));
      ok(`a note of one line spaced as its place says: 0.9, 0.9 and 1 (${d.noteLines.slice(2)})`, `${d.noteLines.slice(2)}` === '216,216,240');
      ok('each called where the page calls it, by a number in its brackets', d.paras.some((p) => p.text === at(ENDED, 12, '(#)')) && d.paras.some((p) => p.text === at(prose(12, 40), 5, '(#)')));
      ok(`the line under the notes is 12 points (${d.under / 20}), the margin under it 1.6 cm (${(d.low / 1440 * 2.54).toFixed(2)})`, Math.abs(d.under - 240) <= 5 && Math.abs(d.low - 907) <= 1);
      ok('titles are Heading 1', [ONE, TWO].every((t) => by(t).length === 1 && by(t)[0].of(/<w:outlineLvl w:val="0"\/>/)));
      const items = ITEMS.map((t) => by(t)[0]?.of(/<w:numId w:val="(\d+)"/)?.[1]), listOf = (id) => { const num = new RegExp(`<w:num w:numId="${id}"[^>]*>\\s*<w:abstractNumId w:val="(\\d+)"`).exec(d.numbering)?.[1]; return new RegExp(`<w:abstractNum [^>]*w:abstractNumId="${num}"[\\s\\S]*?</w:abstractNum>`).exec(d.numbering)?.[0] ?? ''; }, list = listOf(items[0]);
      ok(`the list is one of Word's (${items}), its sign Wingdings 3's own`, !!items[0] && items.every((n) => n === items[0]) && /<w:lvlText w:val="\uf07c"\/>/.test(list) && /<w:rFonts w:ascii="Wingdings 3"/.test(list));
        const dash = by(DASHED)[0]?.of(/<w:numId w:val="(\d+)"/)?.[1], level = listOf(dash);
      ok(`an item with another sign at the same place is another list's (${dash}), its sign as typed`, !!dash && dash !== items[0] && /<w:lvlText w:val="-"\/>/.test(level) && /<w:rFonts w:ascii="KrTest Naskh"/.test(level));
    ok(`the contents are a field, a right tab before each page's number — ${/TOC [^<]*/.exec(d.xml)?.[0]}`, /<w:instrText[^>]*>\s*TOC \\o &quot;1-1&quot;|<w:instrText[^>]*>\s*TOC \\o "1-1"/.test(d.xml) && [`${ONE}١`, `${TWO}٥`].every((t) => d.paras.some((p) => p.text === t && /<w:tab\/>/.test(p.xml))));
      const line = (t) => { const m = by(t)[0]?.of(/<w:spacing [^>]*w:line="(\d+)"[^>]*>/); return m && `${m[1]} ${/w:lineRule="(\w+)"/.exec(m[0])?.[1] ?? 'auto'}`; };
      ok(`line spacing as typed: 1 (${line(PLAIN)}, ${line(CUT)}), 1.15 (${line(LOOSE)})`, [PLAIN, CUT].every((t) => line(t) === '240 auto') && line(LOOSE) === '276 auto');
      const over = (t) => by(t)[0]?.of(/<w:spacing [^>]*w:before="(\d+)"/)?.[1];
      ok(`a title of one line, 1 (${line(TWO)}), and six points between paragraphs of 1 and 1.15, before and after (${[PLAIN, LOOSE, CUT].map(over)})`, line(TWO) === '240 auto' && [PLAIN, LOOSE, CUT].every((t) => over(t) === '120'));
      const lined = [...(by(PLAIN)[0]?.xml ?? '').matchAll(/<w:r[ >](?:(?!<\/w:r>)[\s\S])*<w:u w:val="single"(?:(?!<\/w:r>)[\s\S])*<\/w:r>/g)].map((m) => /<w:t(?: [^>]*)?>([^<]*)/.exec(m[0])?.[1] ?? '').join('');
      ok(`words underlined where their font says, deep under them, are underlined («${lined}»), and no picture is left of the line`, lined.trim() === PLAIN.split(' ').slice(1, 3).join(' ') && !d.xml.includes('<w:drawing'));
      const alone = (t) => { const m = by(t)[0]?.of(/<w:widowControl(?: w:val="(\w+)")?\/>/); return !!by(t)[0] && (!!m && /false|0/.test(m[1] ?? '')); };
      ok('a paragraph that left a line alone may; one sent on whole, its first line having had room, may not, and has no break', by(LONE).length === 1 && alone(LONE) && by(WHOLE).length === 1 && !alone(WHOLE) && !breaks.includes(WHOLE.slice(0, 14)));
      const tabbed = d.paras.find((p) => p.text === TABS.join('')), stops = [...(tabbed?.xml ?? '').matchAll(/<w:tab w:val="\w+" w:pos="(\d+)"/g)].map((m) => +m[1]);
      ok(`tabs typed in a line are tabs, at the stops the page has them at (${stops})`, !!tabbed && tabbed.xml.split('<w:tab/>').length === TABS.length && stops.length === TABS.length - 1 && stops.every((x) => Math.abs(x / 720 - Math.round(x / 720)) < 0.03));
      const cells = [...(/<w:tbl>[\s\S]*?<\/w:tbl>/.exec(d.xml)?.[0] ?? '').matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((m) => [...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)/g)].map((x) => x[1]).join('').trim()), empty = /<w:tc>(?:(?!<\/w:tc>|<w:t[ >])[\s\S])*<\/w:tc>/.exec(d.xml)?.[0] ?? '';
      ok(`verse is a table of its halves (${cells.length}), an empty one a line of its row's type`, `${cells}` === `${VERSE.flat()}` && /w:line="240"[^>]*w:lineRule="auto"/.test(empty) && /<w:sz w:val="32"\/>/.test(empty));
      const turn = /(<w:p><w:pPr>(?:(?!<w:p[ >])[\s\S])*?<\/w:p>)(<w:tbl>(?:(?!<w:tbl>)[\s\S])*?<\/w:tr>)(?:(?!<w:tbl>)[\s\S])*$/.exec(d.xml) ?? ['', '', ''], given = VERSE[0].map((t) => by(t).at(-1)?.of(/w:before="(\d+)"/)?.[1]);
      ok(`the break before a page's first verse is in a line of its own, a point high, and the row stands eight points down all the same (1 + ${given.map((v) => v / 20)})`, turn[1].includes('<w:pageBreakBefore/>') && turn[1].includes('w:line="20" w:lineRule="exact"') && !turn[2].includes('<w:pageBreakBefore/>') && given.every((v) => v === '140'));
      const ends = d.paras.find((p) => p.text.startsWith(LATE.slice(0, 14)))?.xml ?? '', mark = /<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:sz w:val="(\d+)"\/>[\s\S]*?<\/w:pPr>/.exec(ends)?.[1];
      ok(`a paragraph that ends in a note's number has its mark in its words' size (its style's, where it names none), not the number's (${mark ?? 'none'})`, !!ends && (mark ?? '32') === '32');
      const u = await read(await convert(browser, g, lanes));
      const all = u.paras.map((p) => p.text).join(' '), wide = u.paras.find((p) => p.text === PLAIN), far = (+/<w:pgMar [^>]*w:left="(\d+)"/.exec(u.xml)[1] + +(wide?.of(/<w:ind [^>]*w:end="(\d+)"/)?.[1] ?? NaN)) / 20;
      ok(`with no tags: stretched lines end where the page's do, 60 points from its edge (${far})`, Math.abs(far - 60) < 0.8);
      // (The pages share one setup: a full one runs on, one its writer ended early — over notes at its foot too — is followed by a break.)
      const at0 = breaksOf(u); ok(`with no tags: one text (${u.xml.split('<w:sectPr').length - 1} section), the pages its writer ended followed by a break (${at0.join(' | ')}), no note (${u.notes.length}), every word still there`, u.xml.split('<w:sectPr').length === 2 && at0.length === 3 && at0[0] === ENDED.slice(0, 14) && at0[1] === TWO && at0[2].startsWith(ONE) && !u.notes.length && [PLAIN, LOOSE, NOTE1].every((t) => all.includes(t)));
      ok(`with no tags: the contents are the field they were, their first line no end of the paragraph before (${/TOC [^<]*/.exec(u.xml)?.[0]})`, /<w:instrText[^>]*>\s*TOC \\o (?:&quot;|")1-1/.test(u.xml) && [`${ONE}١`, `${TWO}٥`].every((t) => u.paras.some((p) => p.text === t && /<w:tab\/>/.test(p.xml))));
    }
    const other = async (name, pages, bytes) => { const x = path.join(tmp, `${name}.pdf`); fs.writeFileSync(x, bytes); if (process.env.KEEP) fs.copyFileSync(x, path.join(process.env.KEEP, `${name}.pdf`)); const d = await read(await convert(browser, x, 0)), lost = astray(pages, d); ok(`${name}: every word drawn is written, once (${lost.slice(0, 6).join(', ') || d.all.match(/\p{L}{3,}/gu).length})`, !lost.length); ok(`${name}: no fault in the file (${d.faults.join('; ')})`, !d.faults.length); return d; };
    const bare = (t) => t.replace(/\{[^}]*\}/g, '#'), cellsOf = (xml) => [...xml.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((m) => m[0].replace(/<w:br\/>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    {
      const d = await other('signs', signs(), await officePdf(signs())), marks = [...d.xml.matchAll(/<w:footnoteReference w:customMarkFollows="1"[^>]*\/><w:t>([^<]*)/g)].map((m) => m[1]);
      ok(`notes marked with letters and signs are footnotes that keep them (${marks})`, `${marks}` === 'a,b,*,c' && d.notes.length === 4 && ['a', 'b', '*', 'c'].every((m, i) => d.notes[i] === `${m}${REMARKS[i]}`));
      ok('one that nothing calls, and an endnote, stand in the text with their marks', [['d', 4], ['i', 5]].every(([m, i]) => d.paras.some((p) => p.text.replace(/\s+/g, ' ') === `${m} ${REMARKS[i]}` && !/<w:br\/>/.test(p.xml))));
    }
    {
      const d = await other('onward', onward(), await officePdf(onward())), of = (t) => d.paras.filter((p) => p.text === bare(t)), title = of(TITLES[1])[0];
      ok(`notes numbered on from page to page are numbered on (${/<w:numRestart w:val="(\w+)"/.exec(d.settings)?.[1]}), all four`, /<w:numRestart w:val="continuous"\/>/.test(d.settings) && d.notes.length === 4);
      ok('a title under the end of the page before\'s paragraph has no page break', !!title && !title.of(/<w:pageBreakBefore(?: [^>]*)?\/>/) && of(OVER).length === 1);
      ok('a paragraph longer than a page is one, and left no empty one', of(LONG).length === 1 && !d.paras.some((p) => !p.text && !/<w:sectPr/.test(p.xml)));
    }
    {
      const d = await other('sides', sides(), await officePdf(sides())), quote = d.paras.find((p) => p.text === QUOTED), got = cellsOf(d.xml);
      ok(`a table with no rules has its two sides in two cells (${got.length})`, got.length === 2 && got.every((t, i) => t === SIDES[i]) && !/<w:br\/>/.test(/<w:tbl>[\s\S]*?<\/w:tbl>/.exec(d.xml)[0]));
      ok(`ragged lines set in stay at the start (${quote?.of(/<w:jc w:val="(\w+)"/)?.[1] ?? 'start'}, ${quote?.of(/<w:ind [^>]*w:start="(\d+)"/)?.[1]})`, !!quote && !/"(?:end|right|center)"/.test(quote.of(/<w:jc [^>]*>/)?.[0] ?? '') && +(quote.of(/<w:ind [^>]*w:(?:start|left)="(\d+)"/)?.[1] ?? 0) > 400);
      const i = d.paras.findIndex((p) => p.text === AFTER), ends = d.paras.slice(d.paras.findIndex((p) => p.text === NARROW), i).some((p) => /<w:sectPr/.test(p.xml));
      ok('lines of the usual length after a page of narrower ones start their own page', i > 0 && (!!d.paras[i].of(/<w:pageBreakBefore\/>/) || (ends && !/<w:type w:val="continuous"\/>/.test(d.paras.slice(i).find((p) => /<w:sectPr/.test(p.xml))?.xml ?? ''))));
      ok('the headings of two columns are headings, their numbers typed', HEADS.every((t) => d.paras.some((p) => p.text === t && p.of(/<w:outlineLvl w:val="1"\/>/) && !p.of(/<w:numPr>/))));
    }
    {
      const d = await other('slides', slides(), await officePdf(slides(), { w: 800, h: 450 })), starts = d.paras.filter((p, i) => i && (p.of(/<w:pageBreakBefore\/>/) || /<w:type w:val="nextPage"\/>/.test(p.xml))).length;
      ok(`slides, none of them full, begin a page each (${starts})`, starts === 2);
    }
    {
      const d = await other('stamped', stamped(), await officePdf(stamped())), bare = d.paras.map((p) => p.text.trim());
      ok(`a head and numbers no tag holds are the pages' own, one met once is text (${bare.filter((t) => t.length < 20).join(', ')})`, bare.filter((t) => t === 'Found later').length === 1 && !bare.some((t) => t === 'Own copy' || /^\d$/.test(t)) && /Own copy/.test(d.all));
    }
    {
      const d = await other('long', long(), await officePdf(long())), got = cellsOf(d.xml), tables = [...d.xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map((m) => m[0]);
      ok(`a table over two pages is one (${tables.length}), its head row, said again on the second, in it once, a row the page end cut whole (${got.join(', ')})`, tables.length === 1 && `${got}` === 'Name,Count,Apples,Seven,Plums,Eleven and a half,Pears,Nine');
      ok('the head row is told to be one, for Word to repeat, and no other', tables[0].split('<w:tblHeader/>').length === 2 && tables[0].indexOf('<w:tblHeader/>') < tables[0].indexOf('Name'));
      // (In the mode of Word 2010 a table's indent is where the words of its first cell begin, from Word 2013 on where the table does.)
      const inset = +/"compatibilityMode"[^>]*w:val="(\d+)"/.exec(d.settings)[1] < 15 ? +(/<w:tblCellMar>[\s\S]*?<w:(?:left|start) [^>]*w:w="(\d+)"/.exec(tables[0])?.[1] ?? 0) : 0;
      const edge = (+/<w:pgMar [^>]*w:left="(\d+)"/.exec(d.xml)[1] + +/<w:tblInd [^>]*w:w="(-?\d+)"/.exec(tables[0])[1] - inset) / 20;
      ok(`its edge is where the page has it, 60 points from the left (${edge})`, Math.abs(edge - 60) < 0.8);
    }
    {
      const d = await other('cut-verse', cutVerse(), await wordPdf(cutVerse())), tables = [...d.xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map((m) => m[0]), cols = [...tables[0].matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => +m[1] / 20);
      ok(`verse over two pages is one table (${tables.length}), its columns as wide as its halves though the second page begins with a word (${cols})`, tables.length === 1 && cols.length === 2 && cols.every((w) => w > 130) && HALVED.every((t) => cellsOf(d.xml).join(' ').includes(t)));
    }
    {
      const d = await other('counted', counted(), await officePdf(counted())), items = COUNTED.map(([, t]) => d.paras.find((p) => p.text === t)), nums = items.map((p) => `${p?.of(/<w:ilvl w:val="(\d+)"/)?.[1]}/${p?.of(/<w:numId w:val="(\d+)"/)?.[1]}`);
      ok(`a list counts on from 9 to 10 at one level, wherever the numbers begin (${nums})`, new Set(nums).size === 1 && nums[0].startsWith('0/') && /<w:start w:val="8"\/>/.test(d.numbering));
    }
    {
      const d = await other('called', called(), await wordPdf(called())), got = cellsOf(d.xml), row = got.filter(Boolean).map((t) => t.replace(/[\s()]+/g, ' ').trim());
      ok(`a verse whose note's call is a line of its own by its place is a verse, its note a footnote (${d.notes.length}), a half alone a line (${got.length} cells)`, `${row}` === `${HALVES.slice(0, 2)}` && /footnoteReference/.test(/<w:tbl>[\s\S]*?<\/w:tbl>/.exec(d.xml)[0]) && d.notes.length === 1 && d.paras.some((p) => p.text === HALVES[2]));
    }
    {
      const d = await other('ruled', ruled(), await wordPdf(ruled())), got = cellsOf(d.xml);
      ok(`a ruled table's cells of several lines keep their words in order (${got.length} cells)`, got.length === 4 && got.every((t, i) => t === BOXES[i]));
    }
    {
      const d = await other('charted', charted(), await wordPdf(charted())), parts = d.xml.split(/(?<=<\/w:sectPr>)/), sects = parts.map((t) => /<w:sectPr[\s\S]*?<\/w:sectPr>$/.exec(t)?.[0] ?? ''), rels = await d.zip.file('word/_rels/document.xml.rels').async('string');
      const headOf = (s) => { const id = /<w:headerReference w:type="default" r:id="(\w+)"/.exec(s)[1], rel = [...rels.matchAll(/<Relationship [^>]*>/g)].find((m) => m[0].includes(`Id="${id}"`))[0]; return d.zip.file(`word/${/Target="([^"]+)"/.exec(rel)[1]}`).async('string'); };
      const heads = await Promise.all(sects.filter(Boolean).map(headOf)), num = (x, re) => +(re.exec(x)?.[1] ?? NaN) / 20, EMU = 12700;
      // (Each chart: the empty line it hangs from, how far down that begins from where its section's text does, and its words, their baselines so far under it.)
      const rooms = [...d.xml.matchAll(/<w:p><w:pPr>((?:(?!<\/w:pPr>)[\s\S])*)<\/w:pPr>((?:<w:r><w:drawing>(?:(?!<\/w:drawing>)[\s\S])*<\/w:drawing><\/w:r>)+)<\/w:p>/g)].filter((m) => m[2].includes('<w:txbxContent>')).map((m) => ({ pr: m[1], pics: m[2].split('<pic:pic').length - 1,
        words: [...m[2].matchAll(/relativeFrom="(\w+)"><wp:posOffset>(-?\d+)<\/wp:posOffset><\/wp:positionV>(?:(?!<\/w:drawing>)[\s\S])*?<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g)].map((w) => ({ from: w[1], down: +w[2] / EMU, xml: w[3], text: /<w:t(?: [^>]*)?>([^<]*)</.exec(w[3])?.[1] })) }));
      ok(`two charts, each five drawn boxes and their words, hang from a line of the text (${rooms.map((r) => `${r.pics} and ${r.words.length}`)}), no word in a page's head`, rooms.length === 2 && rooms.every((r) => r.pics === 5 && r.words.map((w) => w.text).sort().join() === [...LABELS].sort().join() && r.words.every((w) => w.from === 'line' && w.xml.includes('<w:bidi/>'))) && !heads.some((t) => t.includes('txbxContent')));
      const offs = rooms.flatMap((r) => r.words.map((w) => w.down + 0.8 * 1.3 * 12 - (472 - SPOTS[LABELS.indexOf(w.text)][1] - 10)));
      ok(`the line is as high as the chart, 154 points (${rooms.map((r) => num(r.pr, /w:line="(\d+)" w:lineRule="exact"/))}), and each word on its box's place in it (${Math.max(...offs.map(Math.abs)).toFixed(1)} off at most)`, rooms.every((r) => Math.abs(num(r.pr, /w:line="(\d+)" w:lineRule="exact"/) - 154) < 2) && offs.length === 10 && offs.every((v) => Math.abs(v) < 0.7));
      ok(`the paragraph a page end cuts over the first is one, ${RUNS[1][0].lines.length} of its lines on the chart's page`, RUNS.length === 2 && RUNS[1][0].lines.length > 2 && d.paras.some((p) => p.text === RUNS[0][0].text));
      const k = parts.findLastIndex((t) => t.includes('<w:txbxContent>')), sect = sects[k] ?? '', from0 = num(sect, /<w:pgMar w:top="(\d+)"/) + num(rooms[1]?.pr ?? '', /w:before="(\d+)"/), foot = 595 - num(sect, /<w:pgMar [^>]*w:bottom="(\d+)"/);
      const under = [...(parts[k] ?? '').replace(/[\s\S]*<\/w:txbxContent>/, '').matchAll(/<w:p>(?:(?!<w:p>)[\s\S])*?<\/w:p>/g)].map((m) => m[0]).find((t) => t.includes('<w:drawing>')) ?? '', at0 = from0 + num(rooms[1]?.pr ?? '', /w:line="(\d+)"/) + num(under, /w:before="(\d+)"/);
      // (The second chart from 472 points up the page to 318, the ornament from 252 to 228.)
      ok(`the page that begins with a chart begins by itself (${/<w:type w:val="(\w+)"/.exec(sect)?.[1]}), the chart 123 points down it (${from0.toFixed(1)}), the ornament 343 (${at0.toFixed(1)}), with room for its 24 points (${(foot - at0).toFixed(1)})`, !/<w:type w:val="continuous"/.test(sect) && Math.abs(from0 - 123) < 1.5 && Math.abs(at0 - 343) < 1.5 && foot - at0 > 26);
      // (The number is 3.6 points wide from 62; the title four letters of 5.4 and a space of 3, from 330.)
      const left = num(sect, /<w:pgMar [^>]*w:left="(\d+)"/), line = [...(heads[k] ?? '').matchAll(/<w:p>(?:(?!<w:p>)[\s\S])*?<\/w:p>/g)].map((m) => m[0]).find((p) => p.includes('<w:tab w:val="center"')) ?? '', stops = [...line.matchAll(/<w:tab w:val="center" w:pos="(-?\d+)"/g)].map((m) => +m[1] / 20), from = num(line, /<w:ind w:left="(-?\d+)"/);
      ok(`its head's number and title stand where the page has them, 63.8 and 342.3 (${stops.map((v) => (v + left).toFixed(1))}), the line begun before the first (${(from + left).toFixed(1)})`, stops.length === 2 && Math.abs(stops[0] + left - 63.8) < 0.6 && Math.abs(stops[1] + left - 342.3) < 0.6 && from < stops[0] - 1.8);
    }
    {
      const d = await other('charted-plain', charted(), await wordPdf(charted(), undefined, { untagged: true })), sects = [...d.xml.matchAll(/<w:sectPr>(?:(?!<w:sectPr>)[\s\S])*?<\/w:sectPr>/g)].map((m) => m[0]), rels = await d.zip.file('word/_rels/document.xml.rels').async('string');
      const heads = await Promise.all(sects.map((s) => { const id = /<w:headerReference w:type="default" r:id="(\w+)"/.exec(s)?.[1], rel = [...rels.matchAll(/<Relationship [^>]*>/g)].find((m) => m[0].includes(`Id="${id}"`)); return rel ? d.zip.file(`word/${/Target="([^"]+)"/.exec(rel[0])[1]}`).async('string') : ''; }));
      const on = sects.map((s, i) => [/<w:type w:val="(\w+)"/.exec(s)?.[1], [...heads[i].matchAll(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g)].map((m) => m[0].replace(/<[^>]+>/g, ' ')).join(' ').match(/\p{L}+/gu)?.sort().join() ?? '']), all = LABELS.map((t) => t.replace(/\P{L}/gu, '')).sort().join();
      ok(`without tags: the page of each chart, all its words in its head part, begins by itself (${on.filter(([, t]) => t).map(([t]) => t)})`, on.filter(([t, w]) => t === 'nextPage' && w === all).length === 2 && on.every(([t, w]) => !w || t === 'nextPage'));
    }
    const h = path.join(tmp, 'small.pdf'); fs.writeFileSync(h, await wordPdf(small())); if (process.env.KEEP) fs.copyFileSync(h, path.join(process.env.KEEP, 'small.pdf'));
    const z = await convert(browser, h, 0), d = await read(z), find = (t) => d.paras.findIndex((p) => p.text.replace(/\(#\)/g, '') === t);
    const from = find(FOOT), to = find(PICS[0]), turns = d.paras.slice(from, to).filter((p) => /<w:type w:val="nextPage"\/>/.test(p.xml)).length + (/<w:pageBreakBefore\/>/.test(d.paras[to]?.xml ?? '') ? 1 : 0);
    ok(`an empty page after a full one is a page (${turns} page ends between them)`, from >= 0 && to > from && turns === 2);
    const nums = PICS.map((t) => d.paras[find(t)]?.of(/<w:numId w:val="(\d+)"/)?.[1]);
    ok(`items whose sign is a picture are a list's (${nums}), and it left no empty item`, !!nums[0] && nums[0] === nums[1] && !d.paras.some((p) => !p.text && /<w:numPr>/.test(p.xml)));
    const near = [...(d.paras[find(TIGHT)]?.xml ?? '').matchAll(/<w:spacing w:val="(-?\d+)"\/>/g)].map((m) => +m[1]);
    const pics = await pixels(browser, await Promise.all(Object.keys(z.files).filter((n) => /^word\/media\//.test(n)).map((n) => z.file(n).async('base64'))));
    ok(`an ornament over the notes keeps its middle (${pics.map((v) => v.join('/')).join(', ')} rows drawn)`, pics.some(([full, all]) => all > 40 && full >= all - 2));
    const note = /<w:footnote (?![^>]*w:type=)(?:(?!<\/w:footnote>)[\s\S])*<w:tbl>[\s\S]*?<\/w:footnote>/.exec(await z.file('word/footnotes.xml').async('string'))?.[0] ?? '';
    ok('a note that ends in verse has a line after it, a point high', /<\/w:tbl><w:p><w:pPr>(?:(?!<\/w:pPr>)[\s\S])*w:line="20" w:lineRule="exact"(?:(?!<w:p[ >])[\s\S])*<\/w:p><\/w:footnote>$/.test(note));
    ok(`letters drawn .8 of a point nearer, each by itself, are condensed by that (${near.map((v) => v / 20)})`, near.length > 0 && near.every((v) => v === -16));
    const forty = Array.from({ length: 40 }, (_x, k) => Array.from({ length: 4 }, (_y, i) => row('t', [`${prose(k + i, 3)}`, prose(k * i, 2)], 500 - i * 30).map((p) => ({ ...p, path: p.path.map(([r, n]) => [r, r === 'Table' ? n : `${k}.${n}`]) }))).flat());
    await import(url.pathToFileURL(path.join(DIST, 'assets/pdf.worker.min.mjs')).href); const lib = await import(url.pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href), task = lib.getDocument({ data: await wordPdf(forty), verbosity: 0 }), doc = await task.promise;
    const trees = []; for (const k of [1, 20, 40]) { const t = { cells: 0, ids: 0 }, walk = (n) => { if (n.role === 'TD') t.cells++; if (n.id) t.ids++; (n.children ?? []).forEach(walk); }, pg = await doc.getPage(k); walk(await pg.getStructTree() ?? {}); const own = new Set((await pg.getTextContent({ includeMarkedContent: true })).items.map((x) => x.id).filter(Boolean)); trees.push(`${t.cells} cells, ${t.ids === own.size ? 'all' : t.ids} of its text`); }
    await task.destroy();
    ok(`of a table over ${forty.length} pages, a page's tree has its own eight cells: ${trees.join(' | ')}`, trees.every((t) => t === '8 cells, all of its text'));
    const made = async (name, pages, family) => { const f = path.join(tmp, `${name}.pdf`); fs.writeFileSync(f, pages instanceof Uint8Array ? pages : await wordPdf(pages, family)); if (process.env.KEEP) fs.copyFileSync(f, path.join(process.env.KEEP, `${name}.pdf`)); return read(await convert(browser, f, 0)); };
    const l = await made('limits', limits(), NAMED);
    ok(`the file keeps to what Word takes (${l.faults.join('; ') || 'no fault'})`, !l.faults.length);
    const places = [...l.xml.matchAll(/<wp:positionH relativeFrom="page"><wp:posOffset>([^<]*)</g)].map((m) => +m[1] / 12700);
    ok(`a picture under a page's last line stands where the page has it (${places.map((v) => v.toFixed(1))} points from the left)`, places.length === 2 && Math.abs(places[0] - 110) < 1 && Math.abs(places[1] - 140) < 1);
    const names = new Set([...(l.xml + l.styles).matchAll(/w:ascii="([^"]+)"/g)].map((m) => m[1]).filter((n) => n.startsWith('KrTest A')));
    ok(`a font's long name is one shorter name in every run (${[...names]}), and the file has the font under it`, names.size === 1 && l.fonts.includes(`w:name="${[...names][0]}"`) && !l.fonts.includes(NAMED));
    const into = /<w:hyperlink [^>]*w:anchor="([^"]+)"/.exec(l.paras.find((p) => p.text === INTO)?.xml ?? '')?.[1], first = limits()[2][0].lines[0][0].split(' ').slice(0, 3).join(' ');
    ok(`a link to a page that begins inside a paragraph leads to its first words (${into})`, !!into && new RegExp(`w:name="${into}"/>(?:(?!<w:t[ >])[\\s\\S])*<w:t(?: [^>]*)?>([^<]*)`).exec(l.xml)?.[1].trim().startsWith(first));
    ok('a link to a page that begins with a table', l.paras.some((p) => p.text === LINKED && /<w:hyperlink [^>]*w:anchor="/.test(p.xml)));
    ok('words the element names through objects of their own are all there', l.paras.some((p) => p.text === APART));
    ok('a note that ends in verse: its table, then a paragraph', /<\/w:tbl><w:p>(?:(?!<w:p>).)*<\/w:p><\/w:footnote>/.test(l.foot));
    const g2 = await made('large', large()), sheet = [...g2.xml.matchAll(/<w:pgSz w:w="(\d+)" w:h="(\d+)"/g)].map((m) => [+m[1], +m[2]]), sizes = g2.paras.flatMap((p) => [...p.xml.matchAll(/<w:r>(?:<w:rPr>((?:(?!<\/w:rPr>).)*)<\/w:rPr>)?<w:t[ >]/g)].map((m) => +(/<w:sz w:val="(\d+)"/.exec(m[1] ?? '') ?? p.said(/<w:sz w:val="(\d+)"/) ?? [])[1]));
    ok(`a sheet of 3000 by 2400 points is one of 1584 by 1267 (${sheet.map((s) => s.map((v) => v / 20))}), its type 84 and 31.5 (${[...new Set(sizes)].map((v) => v / 2)}), the next page as it was (${g2.faults.join('; ') || 'no fault'})`, !g2.faults.length && `${sheet[0]}` === '31680,25344' && `${sheet.at(-1)}` === '8400,11900' && Math.max(...sizes) === 168 && sizes.includes(63) && sizes.includes(32));
    const { PDFDocument, StandardFonts } = require('pdf-lib'), wide = await PDFDocument.create(), pg = wide.addPage([1500, 300]), font = await wide.embedFont(StandardFonts.Helvetica);
    for (let c = 0; c <= 70; c++) pg.drawLine({ start: { x: 50 + c * 20, y: 100 }, end: { x: 50 + c * 20, y: 200 }, thickness: 0.5 }); for (let r = 0; r <= 5; r++) pg.drawLine({ start: { x: 50, y: 100 + r * 20 }, end: { x: 1450, y: 100 + r * 20 }, thickness: 0.5 });
    for (let r = 0; r < 5; r++) for (let c = 0; c < 70; c++) pg.drawText(`${r}${String(c).padStart(2, '0')}`, { x: 53 + c * 20, y: 106 + r * 20, size: 7, font });
    const w = await made('wide', await wide.save()), said = w.paras.map((p) => p.text).join(' ');
    ok(`a table of 70 columns: no such table in the file, all its 350 numbers there (${w.faults.join('; ') || 'no fault'})`, !w.faults.length && Array.from({ length: 350 }, (_x, i) => `${Math.floor(i / 70)}${String(i % 70).padStart(2, '0')}`).every((t) => said.includes(t)));
  } catch (e) { console.log('FAIL', e); fails++; }
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();

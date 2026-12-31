// node tests/pdftextrules.cjs: right-to-left line rules of the PDF text (src/pdftext.ts) — a bracket alone keeps
// the turn its place gave it; a number drawn in pieces keeps the order it shows ("١٩٧/٦"); a haraka goes on the letter it
// stands over — and how a justified line was stretched (src/kashida.ts), how large a scan's Arabic
// lines are (src/scanpage.ts), and which text is written down the page (src/pdfvertical.ts).
const esbuild = require('esbuild');
const load = (file) => { const code = esbuild.buildSync({ entryPoints: [file], bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error' }).outputFiles[0].text, m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports; };
const P = load('src/pdftext.ts'), V = load('src/pdfvertical.ts');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
ok('a bracket alone is left as its place made it', P.balanceBrackets('(') === '(' && P.balanceBrackets(')') === ')');
ok('a word ending with an opening bracket is turned round', P.balanceBrackets('اللغة(') === 'اللغة)');
// (Pieces in reading order, each four points wide and as far from the next, save where told: a dot clings to what is before it.)
const spread = (words, rtl) => { let x = 0; return words.split(' ').flatMap((w) => [...w.matchAll(/[()[\]]|[^()[\]]+/g)].map((m, i, all) => { const a = x, b = x + 4; x = b + (i < all.length - 1 ? 0 : 4); return rtl ? { text: m[0], l: 500 - b, r: 500 - a, h: 12 } : { text: m[0], l: a, r: b, h: 12 }; })); }, boxed = (words, rtl) => P.fixLoneBrackets(spread(words, rtl), rtl).join(' ');
ok('empty boxes to tick keep their brackets', boxed('[ ] Yes [ ] No', false) === '[ ] Yes [ ] No' && boxed('see run() now', false) === 'see run ( ) now', [boxed('[ ] Yes [ ] No', false), boxed('see run() now', false)]);
ok('on a right-to-left line too, whichever way the file names them', boxed('[ ] نعم [ ] لا', true) === '[ ] نعم [ ] لا' && boxed('] [ نعم ] [ لا', true) === '[ ] نعم [ ] لا', [boxed('[ ] نعم [ ] لا', true), boxed('] [ نعم ] [ لا', true)]);
ok('brackets round words are told by their words as before', boxed(')أ( )ب(', true) === '( أ ) ( ب )' && boxed('١( )أ(', true) === '١ ) ( أ )', [boxed(')أ( )ب(', true), boxed('١( )أ(', true)]);
// Pieces in reading order (right to left): "٦" then "/" then "١٩٧", the number standing left to right.
const seq = [{ text: 'الأعيان', l: 194, r: 218, h: 11 }, { text: '٦', l: 183.77, r: 188.7, h: 11 }, { text: '/', l: 180.89, r: 183.88, h: 11 }, { text: '١٩٧', l: 168.5, r: 181.07, h: 11 }, { text: 'ص', l: 150, r: 160, h: 11 }];
const out = P.numberRunsForward(seq);
ok('a number in pieces read as it shows: one piece "١٩٧/٦"', out.length === 3 && out[1].text === '١٩٧/٦' && out[1].l === 168.5 && out[1].r === 188.7, out.map((x) => x.text));
const apart = P.numberRunsForward([{ text: '١', l: 100, r: 104, h: 11 }, { text: '/', l: 80, r: 83, h: 11 }, { text: '٢', l: 60, r: 64, h: 11 }]);
ok('numbers apart on the line stay apart', apart.length === 3);
// A bracket that opens after a letter written joined to the next word, or that touches its word, is right as it is.
for (const t of ['بـ(', 'و(', 'فَـ(']) ok(`"${t}" is not turned: what opens there is the next word's`, P.balanceBrackets(t) === t, P.balanceBrackets(t));
ok('one named by its shape after such a letter, its word on it, opens', P.balanceBrackets('فـ)', { after: true }) === 'فـ(' && P.balanceBrackets('عمرو)', { after: true }) === 'عمرو)');
ok('nor a closing bracket at the start of a piece that goes on its word ("الفاضلِ" + ")؛")', P.balanceBrackets(')؛', { before: true }) === ')؛' && P.balanceBrackets('عمرو(', { after: true }) === 'عمرو(');
// «شاكر أحمد)١٩٣/٥)؛»: the number's bracket is drawn with the word before it, and named by its shape.
const cite = (had, next) => P.balanceBrackets('أحمد)', { after: true, line: [had, next] });
ok('a bracket that ends a word on a number opens when the number\'s own closes after it', cite('شاكر ', '١٩٣/٥-١٩٤)؛ مغني') === 'أحمد(' && cite('(شاكر) ', '٣٦٦١(.') === 'أحمد(', cite('شاكر ', '١٩٣/٥-١٩٤)؛ مغني'));
ok('not when one is open before it, when the next opens a word of its own, or when the line has no other', ['(شاكر |١٩٣/٥)', 'شاكر |١٩٣ (مغني)', 'شاكر |١٩٣/٥'].every((x) => cite(...x.split('|')) === 'أحمد)'));
// «القاضِي كما»: from the space the page steps on over the word it draws next, to that word's kasra; the space is told 13 pt wide.
const wide = [{ text: 'كما', l: 243.6, r: 260.2, h: 15 }, { text: ' ', l: 260.1, r: 273.4, h: 15 }, { text: 'القاضِي', l: 262.7, r: 295.1, h: 15 }], kept = P.dropBuriedSpaces(wide, (p) => p.text === ' ');
ok('a space told so wide that it reaches over the next word still parts the two', kept.length === 3 && kept[1].l === 260.1 && kept[1].r === 262.7, kept);
ok('one that lies in a word is none', P.dropBuriedSpaces([wide[0], { text: ' ', l: 262.9, r: 275, h: 15 }, wide[2]], (p) => p.text === ' ').length === 2);
// «الفاضل)؛ ثم»: the bracket and its stop are one piece, touching the word they close.
const lone = [{ text: 'الفاضل', l: 160, r: 200, h: 11 }, { text: '(؛', l: 152, r: 160, h: 11 }, { text: 'ثم', l: 130, r: 148, h: 11 }]; const told = P.fixLoneBrackets(lone, true);
ok('a bracket with its stop closes the word it touches', told[1] === ')؛', told);
// «المتوسط...) إلى»: the bracket closes the word its dots stand on, though the next word is nearer than that word.
const row = (...ps) => { let x = 300; return ps.map((p) => { const [text, w, g, more] = p; x -= g; const r = x; x -= w; return { text, l: x, r, h: 12, ...more }; }); };
const dots = P.fixLoneBrackets(row(['المتوسط', 40, 0], ['...', 12, 0], [')', 4, 0], ['إلى', 14, 3]), true); ok('a bracket after a word with its stops on it closes', dots[2] === ')', dots);
const ayah = P.fixLoneBrackets(row(['لله', 20, 0], ['﴾', 8, 0], ['(', 4, 0, { sup: true }], ['٢', 4, 0, { sup: true }], [')', 4, 0, { sup: true }]), true).join(''); ok('a verse closes before its note number, though both touch', ayah === 'لله﴾(٢)', ayah);
// «(تكلف(٥))»: the number's brackets are its own, inside a bracket of the text.
const up = P.fixLoneBrackets(row(['(', 5, 0], ['تكلف', 30, 0], ['(', 4, 0, { sup: true }], ['٥', 4, 0, { sup: true }], [')', 4, 0, { sup: true }], [')', 5, 0]), true).join(''); ok("a raised number's brackets open and close inside another's", up === '(تكلف(٥))', up);
// «كلمة (كتابك )في السطر»: typed so. On its page the glyph drawn there closes everywhere else.
const g1 = { font: 'o' }, g2 = { font: 'c' }, usual = () => row(['قوله', 20, 0], ['(', 4, 3, g1], ['كتابك', 24, 0], [')', 4, 0, g2], ['أي', 9, 3]), odd = row(['كلمة', 20, 0], ['(', 4, 3, g1], ['كتابك', 24, 0], ['(', 4, 3, g2], ['في', 9, 0]);
ok('by its place alone a bracket set a space off its word opens', P.fixLoneBrackets(odd, true)[3] === '(');
P.sideBrackets([usual(), usual(), odd, usual()], (p) => p.font); const by = P.fixLoneBrackets(odd, true); ok('by its glyph, which closes elsewhere on the page, it closes', by[1] === '(' && by[3] === ')', by);
// «﴿…﴾ [» at a line's end, «النحل: ٨٧]» on the next: a space on either side of it, and only one more of its glyph on the page; the pair's other glyph tells.
const s1 = { font: 'f|[|1' }, s2 = { font: 'f|[|2' }, end = row(['شيئا', 20, 0], [']', 4, 3, s1]), rest = row(['النحل: ٨٧', 40, 0], [']', 4, 0, s2]), more = row(['تعالى', 20, 0], ['[', 4, 3, s1], ['التكوير: ٤٢', 40, 0], [']', 4, 0, s2]);
P.sideBrackets([end, rest, more], (p) => p.font); const turned = P.fixLoneBrackets(end, true); ok('a bracket alone at a line\'s end opens, by the pair\'s other glyph, which closes', turned[1] === '[', turned);
// One in a piece with its word, «[التكوير:», is a witness too; «قال (», whose bracket is the next word's, is none.
const s3 = row(['شيئا', 20, 0], [']', 4, 3, s1]); P.sideBrackets([s3, rest, row(['[التكوير:', 30, 0, s1], ['٤٢', 10, 3], [']', 4, 0, s2])], (p) => p.font); ok('and by one drawn with its word', P.fixLoneBrackets(s3, true)[1] === '[');
const s4 = row(['شيئا', 20, 0], [']', 4, 3, { font: 'f|[|1' }]); P.sideBrackets([s4, row(['قال [', 30, 0, { font: 'f|[|1' }], ['بـ[', 10, 3, { font: 'f|[|1' }])], (p) => p.font); ok('not by one after its word', s4[1].side === undefined, s4[1].side);
// «الْحَر», «لح» one glyph whose sukun reaches over the ح: once the ح's own fatha comes, the sukun is the ل's.
const lh = [[1, 'لحْ', 100, 0, 20, 0.9], [2, 'ا', 118, 0, 20, 0.5]], two = [{ text: 'الحْ', l: 100, r: 128, y: 0, h: 20, codes: lh }, { text: '\u064E', l: 103, r: 103, y: 0, h: 20 }]; const shared = P.attachMarks(two);
ok('two marks over one glyph of two letters go one on each', shared.length === 1 && shared[0].text === 'الْحَ', shared.map((p) => p.text));
const la = [...'لاْ']; ok('not onto an alef, nor in two glyphs', !P.shareLigature(la, 1, '\u064E', [[1, 'لا', 0, 0, 20, 1]]) && !P.shareLigature([...'لحْ'], 1, '\u064E', [[1, 'ل', 10, 0, 20, 1], [2, 'ح', 0, 0, 20, 1]]));
// «مجرورات بـ(لولا)»: «ـ(» one piece, the letter another.
const bi = P.joinLine([{ text: '\u0640(', l: 100, r: 110, h: 12 }]).text; ok('a bracket after a joining stroke opens', bi === '\u0640(', bi);
const wa = (before) => P.balanceBrackets(P.joinLine([{ text: 'و(', l: 100, r: 110, h: 12 }]).text, { before, after: false }); ok('one after «و» alone opens, a space after it or not; one that ends a word closes', wa(false) === 'و(' && wa(true) === 'و)', wa(false), wa(true));
ok('one after «هـ» closes all the same', P.balanceBrackets('٦٧٢هـ(') === '٦٧٢هـ)');
// «٦١٤-٦٢٠»: from the right, as a reader of the text lays it out; «١٩٧/٦» from the left.
const n3 = (sep) => P.numberRunsForward(row(['٦١٤', 12, 0], [sep, 4, 0], ['٦٢٠', 12, 0])).map((p) => p.text).join('|'); ok('a range of Arabic numbers reads from the right, a number and its part from the left', n3('-') === '٦١٤|-|٦٢٠' && n3('/') === '٦٢٠/٦١٤', n3('-'), n3('/'));
// «(المتوسط ...) إلى»: the stops have a space before them, the bracket is on them.
const apartDots = P.fixLoneBrackets(row(['(', 4, 0], ['المتوسط', 40, 3], ['\u2009', 3, 0], ['...', 12, 0], ['(', 4, 3], ['\u2009', 3, 0], ['إلى', 14, 0]), true).join(''); ok('a bracket on stops that stand apart from their word closes', /\.\.\.\)/.test(apartDots), apartDots);
// «زيد)، عمرو», opened on the line before: the comma on the other side of the bracket brings the next word no nearer.
const comma = P.fixLoneBrackets(row(['زيد', 20, 0], ['(', 4, 0], ['،', 4, 0], ['\u2009', 3, 0], ['عمرو', 20, 0]), true).join(''); ok('a comma after a bracket brings no word near', comma.includes('زيد)،'), comma);
// Glyph 0 (a character the font lacks) in a map that names its glyphs wrongly: no text (scripts/pdfjs-font-unicode.js).
const FU = new Function(`${require('fs').readFileSync('scripts/pdfjs-font-unicode.js', 'utf8')}; return krRepairToUnicodeMap;`)();
const abjad = 'ابتثجحخدذرزسشص', wrong = { toUnicode: { _map: ['َ', ...[...abjad].map((c, i) => abjad[(i + 3) % abjad.length])] } }; FU(wrong, new Uint8Array(12), { composite: true }, new Map([...abjad].map((c, i) => [i + 1, c])));
ok('glyph 0 of a font whose map is wrong has no text, the letters their own', wrong.toUnicode._map.join('') === '\u200b' + abjad, wrong.toUnicode._map);
// The Quran's word fonts: Word's map runs on by one past U+FBB1, where the font's codes jump to U+FBD3. Each word keeps the font's code.
const quran = [0xfbb0, 0xfbb1, ...Array.from({ length: 12 }, (_, i) => 0xfbd3 + i)].map((c) => String.fromCharCode(c)), runOn = quran.map((_, i) => String.fromCharCode(0xfbb0 + i)), mendQ = (name, map) => { const f = { toUnicode: { _map: [undefined, ...map] } }; FU(f, new Uint8Array(12), { composite: true, name }, new Map(quran.map((c, i) => [i + 1, c]))); return f.toUnicode._map.slice(1); };
for (const map of [runOn, quran]) { const said = mendQ('ABCDEF+QCF_P103', map); ok('each word of a Quran word font keeps a code of its own', said.join('') === quran.join(''), said.map((c) => c.codePointAt(0).toString(16))); }
const letters = mendQ('ABCDEF+Some Naskh', runOn); ok('another font\'s shaped glyphs are its letters', letters[2] === '\u06ad' && letters[5] === '\u06ad', letters);
// A leftover mark goes on the letter it stands over, by the glyphs' own places: ن is narrow, so an equal share of the word misses it.
const host = [{ text: 'سنم', l: 100, r: 130, y: 0, h: 20, codes: [[1, 'م', 100, 0, 20, 0.7], [2, 'ن', 114, 0, 20, 0.2], [3, 'س', 118, 0, 20, 0.6]] }, { text: '\u064E', l: 112, r: 112, y: 0, h: 20 }]; const put = P.attachMarks(host);
ok('a mark goes on the letter whose glyph it stands over', put.some((x) => x.text === 'سنمَ'), put.map((x) => x.text));

// ---- A rebuilt font's widths (src/fontfix.ts): an alef drawn 0.075 em closer after «و» «ر», at its width after «د» «ذ», is kerned; one drawn so after every letter is that wide.
const F = (() => { const c = esbuild.buildSync({ entryPoints: ['src/fontfix.ts'], bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error' }).outputFiles[0].text; const x = { exports: {} }; new Function('module', 'exports', 'require', c)(x, x.exports, require); return x.exports; })();
const box = { upem: 1000, asc: 900, desc: -300, outline: (g) => ({ adv: g === 1 ? 200 : 400, contours: g ? [[[20, 0], [150, 0], [150, 300 + g * 20], [20, 300 + g * 20]].map(([x, y]) => ({ x, y, on: true }))] : [] }) };
const alefWidth = (words) => { const G = { ا: 1, و: 2, ر: 3, د: 4, ذ: 5 };
  const b = Buffer.from(F.buildFont([box], words.map(([w, kern]) => Object.assign([[G[w], w, 100 + (0.2 + kern) * 10, 0, 10, 0.4], [1, 'ا', 100, 0, 10, 0.2]], { rtl: true })), { family: 'T' }));
  const at = {}; for (let i = 0; i < b.readUInt16BE(4); i++) at[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
  const n = b.readUInt16BE(at.hhea + 34); return Array.from({ length: n }, (_, i) => b.readUInt16BE(at.hmtx + i * 4)); };
const kerned = [...Array(9).fill(['و', -0.075]), ...Array(5).fill(['ر', -0.075]), ['د', 0], ['ذ', 0]];
ok('a letter kerned after some letters keeps its own width', alefWidth(kerned).includes(200) && !alefWidth(kerned).includes(125), alefWidth(kerned));
const pulled = kerned.map(([w]) => [w, -0.075]); ok('one the page draws closer after every letter is that wide', alefWidth(pulled).includes(125) && !alefWidth(pulled).includes(200), alefWidth(pulled));

// Letters drawn as one sign: Word joins «f» and «i» where a run asks for the font's «liga», «ل» and «ا» without being asked, by its «rlig».
const joins = (words) => { const G = new Map(); let x = 0; const b = Buffer.from(F.buildFont([box], words.map(([signs, rtl]) => Object.assign(signs.map((t) => { if (!G.has(t)) G.set(t, G.size + 1); return [G.get(t), t, x += 10, 0, 10, 0.4]; }), { rtl })), { family: 'T' }));
  for (let i = 0; i < b.readUInt16BE(4); i++) if (b.toString('latin1', 12 + i * 16, 16 + i * 16) === 'GSUB') { const at = b.readUInt32BE(20 + i * 16), list = at + b.readUInt16BE(at + 6); return Array.from({ length: b.readUInt16BE(list) }, (_, k) => b.toString('latin1', list + 2 + k * 6, list + 6 + k * 6)); } return []; };
const latin = joins([[['f', 'i', 'n', 'e'], false], [['fi', 'n', 'e'], false]]), arabic = joins([[['ل', 'ا', 'ب'], true], [['لا', 'ب'], true]]);
ok('a Latin sign of two letters stands under «liga»', latin.includes('liga'), latin); ok('an Arabic one under «rlig» alone', arabic.includes('rlig') && !arabic.includes('liga'), arabic);
// Whether a text is to be asked for them (src/kernpairs.ts): where the page draws them so more often than letter by letter; nothing said of a text without any.
const N = (() => { const c = esbuild.buildSync({ entryPoints: ['src/kernpairs.ts'], bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error' }).outputFiles[0].text; const x = { exports: {} }; new Function('module', 'exports', 'require', c)(x, x.exports, require); return x.exports; })();
const asks = (...words) => { const seen = new Map(); for (const w of words) { let x = 0; N.seePairs(w.map((t) => { const c = [0, t, x, 0, 10, 0.4]; x += 4; return c; }), seen); } return N.joinsOf([seen]); };
ok('a text whose «fi» is one sign asks for it, one that spells it does not, one without says nothing', asks(['fi', 'n', 'e'], ['fi', 'x'], ['f', 'i', 'g']) === true && asks(['f', 'i', 'n', 'e']) === false && asks(['p', 'i', 'n', 'e']) === undefined, [asks(['fi', 'n', 'e']), asks(['f', 'i', 'n', 'e']), asks(['p', 'i', 'n', 'e'])]);

// ---- How a line was justified (src/kashida.ts): glyphs [code, text, x, y, em, advance], left to right.
// A line its writer set nearer, letter by letter (a point here): what is the writer's is not taken for the font's own drawing together, and a mark over a letter is no letter to be counted.
{
  // (Letters half an em wide at twenty points, drawn from the right, each `near` points nearer the one before; «د» after «ر» stands a point nearer still by the font. The marks have no width.)
  const drawn = (text, near) => { let x = 400, before = ''; return [...text].map((c) => { const mark = /\p{Mn}/u.test(c); if (!mark) { x -= 10 - (before ? near + (before === 'ر' && c === 'د' ? 1 : 0) : 0); before = c; } return [0, c, x, 700, 20, mark ? 0 : 0.5]; }); };
  const word = 'وَرَدَ', close = (a, b) => Math.abs(a - b) < 0.001, by = N.stepsIn(drawn(word, 1));
  ok('the letters stand apart by their writer and their font', by.length === 2 && close(by[0], -1) && close(by[1], -2), by);
  ok("the font's own part is what is left of it", close(N.drawnIn(drawn(word, 1), -1), -1) && close(N.drawnIn(drawn(word, 0)), -1), [N.drawnIn(drawn(word, 1), -1), N.drawnIn(drawn(word, 0))]);
  ok('a word is spaced by its letters, not its marks', N.spacedIn(word) === 3 && N.spacedIn('في وَرَدَ') === 6, [N.spacedIn(word), N.spacedIn('في وَرَدَ')]);
}
const K = (() => { const c = esbuild.buildSync({ entryPoints: ['src/kashida.ts'], bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error' }).outputFiles[0].text; const x = { exports: {} }; new Function('module', 'exports', 'require', c)(x, x.exports, require); return x.exports; })();
const line = (words, gap, cs = 0) => { let x = 0; const g = []; for (const w of words) { for (const c of [...w].reverse()) { const a = c === 'ـ' ? 0.3 : 0.5; g.push([0, c, x, 0, 10, a]); x += a * 10 + cs; } x += gap * 10; } return K.stretchOf(g, 0.25); };
const plain = ['كتاب', 'علم', 'نحو', 'باب', 'فصل', 'ذكر'], drawn = ['كتـاب', 'عـلم', 'نـحو', 'باب', 'فصل', 'ذكر'];
ok('spaces at their own width and one tatweel a word: «Justify Low»', K.justifyOf([line(drawn, 0.26), line(drawn, 0.27)]) === 'low', [line(drawn, 0.26)]);
ok('widened spaces and no tatweel: «Justify»', K.justifyOf([line(plain, 0.4), line(plain, 0.45)]) === 'both', [line(plain, 0.4)]);
ok('letters set closer take their spaces with them: no room is not «room under nothing»', Math.abs(line(plain, 0.25, -0.4).room) < 0.01, line(plain, 0.25, -0.4));
ok('longer stretches: a higher kind', K.justifyOf([line(['كتـــــاب', 'علم', 'نحو', 'باب', 'فصل'], 0.26)]) === 'high');
ok('a full line that had no room tells nothing', K.justifyOf([line(plain, 0.25)]) === null);
ok('a tatweel before a bracket is writing, not stretching', K.justifyOf([line(['بـ(ما)', 'علم', 'نحو', 'باب', 'فصل'], 0.26)]) === null, [line(['بـ(ما)', 'علم', 'نحو', 'باب', 'فصل'], 0.26)]);

// ---- How large a scan's Arabic lines are (src/scanpage.ts): the words, how wide a letter, the height guessed, the line's place.
const S = load('src/scanpage.ts'), said = 'كتاب في نحو العرب وما قيل فيه عند أهل العلم به';
// A scan's Latin words, 1.28 times as large as their height was guessed: a heading of a few letters grows with the page's words, the longer ones by their own.
{
  const M = { a: 444, b: 500, d: 500, e: 444, h: 500, l: 278, n: 500, o: 500, r: 333, s: 389, t: 278, u: 500, R: 667 }, at = (text, h, y, by = 1.28) => { let l = 60; return text.split(' ').map((t) => { const w = { text: t, l, r: l + [...t].reduce((a, c) => a + M[c], 0) * h * by / 1000, y, h }; l = w.r + 3; return w; }); };
  const head = at('Results', 14, 700), text = [at('the tables on the shore are not sold', 9, 670), at('and the notes at the end stand on other roads', 9, 656)], wide = at('the best route to the desert', 12, 630, 1.3);
  const all = [head, ...text, wide].flat(); S.fitSizes(all); ok('a scan: «Results» grows with the words of its page (14 → 18), a longer line by its own (12 → 15.5)', head[0].h === 18 && text[0][0].h === 11.5 && wide[0].h === 15.5, [head[0].h, text[0][0].h, wide[0].h]);
}
const sized = (rows) => { const all = rows.map(([text, wide, h, y]) => { let r = 500; return text.split(' ').map((t) => { const w = { text: t, l: r - t.length * wide, r, y, h }; r = w.l - 3; return w; }); }); S.evenSizes(all.flat()); return all.map((r) => r[0].h); };
const page = Array.from({ length: 10 }, (_, i) => [said, 5 + (i % 3) * 0.2, [15, 13, 17, 15, 19][i % 5], 600 - i * 17.5]), [title, head, ...under] = sized([['باب في الكلام', 8.8, 15, 700], ['فصل في الاسم', 6.5, 14, 640], ...page, ['قوله هذا من كلام أهل العلم', 4.1, 19, 380], ['وفي نسخة أخرى غير هذه', 4.2, 11, 366]]);
ok('lines guessed high or low by their marks are of one size', new Set(under.slice(0, 10)).size === 1, under);
ok("a title, a heading and notes stand to it as their letters' widths do", Math.abs(title / under[0] - 1.7) < 0.12 && Math.abs(head / under[0] - 1.25) < 0.1 && under.slice(10).every((v) => Math.abs(v / under[0] - 0.8) < 0.08), [title, head, ...under]);
const verses = sized([...page, ...[0, 1, 2, 3].map((i) => [said, 7.2, 15, 380 - i * 17.5])]); ok("a poem's lines, stretched to their measure, are no larger", new Set(verses).size === 1, verses);

// ---- Text written down the page (src/pdfvertical.ts).
// (Lines of twelve points, 17.25 apart, each drawn as one piece; and the same words as characters in columns.)
const words = '港の朝は早い。船が戻ると市が立つ。', across = Array.from({ length: 12 }, (_, i) => ({ text: words, l: 57, r: 57 + 12 * words.length, y: 100 + i * 17.25, h: 12 }));
ok('lines across the page, close under one another, are not columns', !V.findVertical(across).vertical.size, V.findVertical(across).segments.map((x) => x.text));
const down = Array.from({ length: 4 }, (_, i) => [...words].map((c, k) => ({ text: c, l: 500 - i * 24, r: 512 - i * 24, y: 100 + k * 12, h: 12 }))).flat(), cols = V.findVertical(down);
ok('characters under one another are, read from the right', cols.vertical.size === down.length && cols.segments.length === 4 && cols.segments.every((x, i, all) => x.text === words && (!i || x.l < all[i - 1].l)), cols.segments.map((x) => [x.text, x.l]));
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);

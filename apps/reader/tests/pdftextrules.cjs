// node tests/pdftextrules.cjs: right-to-left line rules of the PDF text (src/pdftext.ts) — a bracket alone keeps
// the turn its place gave it; a number drawn in pieces keeps the order it shows ("١٩٧/٦") — and which text is written
// down the page (src/pdfvertical.ts).
const esbuild = require('esbuild');
const load = (file) => { const code = esbuild.buildSync({ entryPoints: [file], bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error' }).outputFiles[0].text, m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports; };
const P = load('src/pdftext.ts'), V = load('src/pdfvertical.ts');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
ok('a bracket alone is left as its place made it', P.balanceBrackets('(') === '(' && P.balanceBrackets(')') === ')');
ok('a word ending with an opening bracket is turned round', P.balanceBrackets('اللغة(') === 'اللغة)');
// (Pieces in reading order, each four points wide and as far from the next, save where told: a dot clings to what is before it.)
const spread = (words, rtl) => { let x = 0; return words.split(' ').flatMap((w) => [...w.matchAll(/[()[\]]|[^()[\]]+/g)].map((m, i, all) => { const a = x, b = x + 4; x = b + (i < all.length - 1 ? 0 : 4); return rtl ? { text: m[0], l: 500 - b, r: 500 - a, h: 12 } : { text: m[0], l: a, r: b, h: 12 }; })); }, turned = (words, rtl) => P.fixLoneBrackets(spread(words, rtl), rtl).join(' ');
ok('empty boxes to tick keep their brackets', turned('[ ] Yes [ ] No', false) === '[ ] Yes [ ] No' && turned('see run() now', false) === 'see run ( ) now', [turned('[ ] Yes [ ] No', false), turned('see run() now', false)]);
ok('on a right-to-left line too, whichever way the file names them', turned('[ ] نعم [ ] لا', true) === '[ ] نعم [ ] لا' && turned('] [ نعم ] [ لا', true) === '[ ] نعم [ ] لا', [turned('[ ] نعم [ ] لا', true), turned('] [ نعم ] [ لا', true)]);
ok('brackets round words are told by their words as before', turned(')أ( )ب(', true) === '( أ ) ( ب )' && turned('١( )أ(', true) === '١ ) ( أ )', [turned(')أ( )ب(', true), turned('١( )أ(', true)]);
// Pieces in reading order (right to left): "٦" then "/" then "١٩٧", the number standing left to right.
const seq = [{ text: 'الأعيان', l: 194, r: 218, h: 11 }, { text: '٦', l: 183.77, r: 188.7, h: 11 }, { text: '/', l: 180.89, r: 183.88, h: 11 }, { text: '١٩٧', l: 168.5, r: 181.07, h: 11 }, { text: 'ص', l: 150, r: 160, h: 11 }];
const out = P.numberRunsForward(seq);
ok('a number in pieces read as it shows: one piece "١٩٧/٦"', out.length === 3 && out[1].text === '١٩٧/٦' && out[1].l === 168.5 && out[1].r === 188.7, out.map((x) => x.text));
const apart = P.numberRunsForward([{ text: '١', l: 100, r: 104, h: 11 }, { text: '/', l: 80, r: 83, h: 11 }, { text: '٢', l: 60, r: 64, h: 11 }]);
ok('numbers apart on the line stay apart', apart.length === 3);
// (Lines of twelve points, 17.25 apart, each drawn as one piece; and the same words as characters in columns.)
const words = '港の朝は早い。船が戻ると市が立つ。', across = Array.from({ length: 12 }, (_, i) => ({ text: words, l: 57, r: 57 + 12 * words.length, y: 100 + i * 17.25, h: 12 }));
ok('lines across the page, close under one another, are not columns', !V.findVertical(across).vertical.size, V.findVertical(across).segments.map((x) => x.text));
const down = Array.from({ length: 4 }, (_, i) => [...words].map((c, k) => ({ text: c, l: 500 - i * 24, r: 512 - i * 24, y: 100 + k * 12, h: 12 }))).flat(), cols = V.findVertical(down);
ok('characters under one another are, read from the right', cols.vertical.size === down.length && cols.segments.length === 4 && cols.segments.every((x, i, all) => x.text === words && (!i || x.l < all[i - 1].l)), cols.segments.map((x) => [x.text, x.l]));
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);

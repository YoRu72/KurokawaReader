// node tests/fontfindlogic.cjs: the parts of the font finder (src/fontfind) that need no page — the fonts a book's styles
// and a PDF name, read from made-up text; what is worth looking for (never the family the owner bans); which faces are
// kept and which list a font belongs to; a font tried without being stored; one set for this book or for all; a request
// that hands a redirect back and stops at its size. No network, no real font.
const esbuild = require('esbuild'); const path = require('path');
const ROOT = path.resolve(__dirname, '..'); let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const load = (code) => { const out = esbuild.buildSync({ stdin: { contents: code, resolveDir: path.join(ROOT, 'src'), loader: 'ts' }, bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error', loader: { '.css': 'text' } }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', out)(m, m.exports, require); return m.exports; };

(async () => {
  const C = load("export * from './fontfind/cssfonts'");
  // ---- 1. a book's styles
  const css = `/* p { font-family: "In A Comment" } */ @font-face { font-family: 'Zeta Text'; src: local("Zeta"), url("../fonts/zeta.otf") format("opentype"), url(zeta.woff); }
    @font-face{font-family:Omega Display;src:url( '../fonts/omega.ttf' )} body, p.main { margin: 0; font-family: "Zeta Text", serif } h1 { font: italic bold 1.4em/1.2 "Omega Display", sans-serif !important }
    @media screen { .note { font-family: 'Comma, Inside', 'Zeta Text' } } .a { font-family: serif } .b { font-family: inherit } .c { font-family: var(--x) } .d { color: red } blockquote { FONT-FAMILY: 'ZETA TEXT' } .e{font-family:\\0041lpha Made}`;
  const r = C.fontsInCss(css); ok('the faces the styles bring, each with the files written for it', r.faces.length === 2 && r.faces[0].family === 'Zeta Text' && r.faces[0].src.join() === '../fonts/zeta.otf,zeta.woff' && r.faces[0].local.join() === 'Zeta' && r.faces[1].src.join() === '../fonts/omega.ttf', r.faces);
  const asked = r.asked.map((x) => x.family); ok('the fonts its rules ask for first: from the shorthand, inside @media, with a comma or an escape in the name; none from a comment, a generic or a variable', asked.join('|') === 'Zeta Text|Omega Display|Comma, Inside|Alpha Made', asked);
  ok('…with every rule that asks, whatever the letters\' case', r.asked[0].selectors.length === 2 && /p\.main/.test(r.asked[0].selectors[0]) && r.asked[0].selectors[1] === 'blockquote', r.asked[0]);
  ok('worth looking for: a real name; not a usual one, a generic one, nor the banned family (Latin, Arabic, behind a maker\'s mark)', C.worthFinding('Zeta Text') && C.worthFinding('خط زيتا') && !['Arial', 'Times New Roman', 'serif', 'Helvetica Neue', '', 'Amiri', 'Amiri Quran', 'AF Amiri', 'الأميري', 'خط أميري'].some(C.worthFinding), ['Arial', 'Amiri', 'الأميري'].map(C.worthFinding));
  const inside = C.fontsInCss(`@font-face { font-family: Zeta Inside; src: url(data:font/ttf;base64,${'AAEC'.repeat(200000)}) format("truetype"); font-weight: 700 } @font-face { font-family: "Paren (Made)"; src: url("a);b.otf") } p { background: url(x;y.png); font-family: "Paren (Made)", serif }`);
  ok('a font written into the styles themselves (a megabyte of it), and names with brackets in them, read whole', inside.faces.length === 2 && inside.faces[0].src[0]?.length > 800000 && inside.faces[1].family === 'Paren (Made)' && inside.faces[1].src[0] === 'a);b.otf' && inside.asked.map((x) => x.family).join() === 'Paren (Made)', [inside.faces.map((f) => [f.family, f.src.map((x) => x.length)]), inside.asked]);
  // ---- 2. a PDF's names
  ok('a PDF\'s font name as a family: the subset\'s mark off, its words apart', C.pdfFamily('ABCDEF+ZetaText-BoldItalic') === 'Zeta Text Bold Italic' && C.pdfFamily('OmegaPSMT') === 'Omega' && C.pdfFamily('Zeta,Bold') === 'Zeta Bold', ['ABCDEF+ZetaText-BoldItalic', 'OmegaPSMT', 'Zeta,Bold'].map(C.pdfFamily));
  ok('the fonts every PDF reader carries are not missing', !['Helvetica', 'Helvetica-Bold', 'ArialMT', 'Arial,Bold', 'Arial-BoldItalicMT', 'TimesNewRomanPS-BoldMT', 'TimesNewRomanPSMT', 'CourierNew', 'Symbol', 'ZapfDingbats', 'ABCDEF+Times-Roman'].some(C.pdfWorth) && C.pdfWorth('ABCDEF+ZetaText-Bold') && !C.pdfWorth('ABCDEF+Amiri-Regular'), ['Helvetica-Bold', 'ArialMT', 'Arial-BoldItalicMT', 'TimesNewRomanPS-BoldMT'].map(C.pdfWorth));
  const B = (s) => Uint8Array.from([...s.padEnd(60, 'x')].map((c) => c.charCodeAt(0))); ok('a font file by its first bytes; a scrambled one is not', C.isFontFile(B('OTTO')) && C.isFontFile(B('wOF2')) && C.isFontFile(B('\0\x01\0\0')) && !C.isFontFile(B('k!z#')) && !C.isFontFile(new Uint8Array(4)));
  // ---- 3. which faces are kept
  const K = load("export { pickFaces, handsOf, mainHand } from './fontfind/keep'"); const f = (weight, italic = false, weights) => ({ facts: { weight, italic, weights } });
  const all = [100, 200, 300, 400, 500, 700, 900].flatMap((w) => [f(w), f(w, true)]); ok('of fourteen faces, the four a page is set in', K.pickFaces(all).map((x) => `${x.facts.weight}${x.facts.italic ? 'i' : ''}`).join() === '400,700,400i,700i', K.pickFaces(all).map((x) => x.facts));
  ok('one weight alone, two that are nearly the same, a variable one', K.pickFaces([f(300)]).length === 1 && K.pickFaces([f(400), f(500)]).length === 1 && K.pickFaces([f(400, false, [100, 900]), f(700)]).length === 1);
  ok('its list: Arabic for one with both, Japanese for one with all, Latin for Cyrillic', K.mainHand(['latin', 'arabic']) === 'arabic' && K.mainHand(['latin', 'kana', 'han']) === 'cjk' && K.mainHand(['cyrillic']) === 'latin' && K.handsOf(['latin', 'arabic']).join() === 'latin,arabic');
  // ---- 4. this book, or all; tried, never stored
  const S = load("export * from './settings'"); const glob = () => JSON.parse(store['kr.visual'] ?? '{}'); const bookV = () => JSON.parse(store['kr.bookVisual'] ?? '{}');
  S.setActiveBook('b1'); S.updateForBook({ latinFont: 'custom:a' }); ok('for this book alone: the others keep theirs', bookV().b1.latinFont === 'custom:a' && glob().latinFont !== 'custom:a' && S.getSettings().latinFont === 'custom:a' && Object.keys(bookV().b1).length === 1, [bookV(), glob().latinFont]);
  S.updateForAll({ latinFont: 'custom:c' }); ok('for all books: this one follows too', glob().latinFont === 'custom:c' && S.getSettings().latinFont === 'custom:c' && !('latinFont' in bookV().b1), [bookV(), glob().latinFont]);
  const before = JSON.stringify([store['kr.visual'], store['kr.bookVisual']]); let told = 0; S.onSettingsChange(() => { told++; }); S.tryFonts({ arabic: 'kf-try1' }); ok('a font tried: the page told, nothing stored', told === 1 && S.fontTrial().arabic === 'kf-try1' && JSON.stringify([store['kr.visual'], store['kr.bookVisual']]) === before); S.tryFonts({});
  // ---- 5. a request with its limits
  globalThis.window = globalThis; globalThis.location = { origin: 'http://made-up.invalid', href: 'http://made-up.invalid/' }; Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, userAgent: 'test' }, configurable: true });
  const N = load("export * from './net'"); let init = null; const big = new Uint8Array(5000).fill(7);
  globalThis.fetch = async (_u, i) => { init = i; return new Response(big, { status: 200, headers: { 'content-type': 'font/ttf' } }); };
  let a = await N.http('http://made-up.invalid/f', { binary: true, noRedirect: true, maxBytes: 1000, timeoutMs: 5000 }); ok('stopped at its size, and said; no redirect followed; nothing of ours sent with it', a.truncated === true && (await N.bodyBytes(a)).length <= 1000 && init.redirect === 'manual' && !init.headers?.['User-Agent'] && init.credentials !== 'include', [a.truncated, init]);
  a = await N.http('http://made-up.invalid/f', { binary: true }); ok('without limits as before: whole', !a.truncated && (await N.bodyBytes(a)).length === 5000 && init.redirect !== 'manual', [a.truncated, init]);
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

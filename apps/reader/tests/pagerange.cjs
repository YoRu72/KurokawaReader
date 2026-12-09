// node tests/pagerange.cjs <en|ar> [shots dir]: page numbers typed for «Save pages as PDF» (src/pdftools.ts parseRanges,
// src/ui/pdftools.ts organizeSheet). 1. parseRanges: every comma, hyphen, digit and invisible mark a phone keyboard
// gives. 2. On a phone, a 400-page PDF: «1-6,327-330» typed as Gboard does (key by key, committed per key or
// composed and then committed, a commit with no last «input», a space after the comma, «-» turned into «–»; its
// Arabic layout's «،» «٫» «٬» and digits) chooses exactly 10 pages, the count says 10, the field keeps what was typed,
// and the saved file has 10 pages; «10-» and «7-3» still mean what they say; a part that cannot be read is named.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const ROOT = path.resolve(__dirname, '..');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.join(ROOT, 'dist');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en'; const SHOTS = process.argv[3];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream', '.mjs': 'text/javascript' };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const esbuild = require(path.join(ROOT, 'node_modules/esbuild'));
const { parseRanges, rangeProblems } = (() => { const out = esbuild.buildSync({ stdin: { contents: "export { parseRanges, rangeProblems } from './src/pdftools';", resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports; })();

// 1. The parser.
const want = [0, 1, 2, 3, 4, 5, 326, 327, 328, 329]; const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const seps = { ',': ',', '،': '،', '٫': '٫', '٬': '٬', '؛': '؛', ';': ';', '，': '，', '、': '、', '.': '.', '·': '·', '/': '/', '+': '+', '؍': '؍', '&': '&', 'space': ' ', 'nbsp': ' ', 'comma+space': ', ', 'comma+nbsp': ', ', 'newline': '\n' };
for (const [k, s] of Object.entries(seps)) ok(`separator «${k}»: 1-6${k}327-330 → 10 pages`, eq(parseRanges(`1-6${s}327-330`, 400), want), parseRanges(`1-6${s}327-330`, 400).length);
const dashes = { '-': '-', '‐': '‐', '‑': '‑', '‒': '‒', '–': '–', '—': '—', '−': '−', '﹣': '﹣', '－': '－', '۔': '۔', 'ـ': 'ـ', '~': '~', '〜': '〜', '～': '～', ' - ': ' - ', ' – ': ' – ' };
for (const [k, d] of Object.entries(dashes)) ok(`hyphen «${k}»: 1${k}6,327${k}330 → 10 pages`, eq(parseRanges(`1${d}6,327${d}330`, 400), want), parseRanges(`1${d}6,327${d}330`, 400));
const marks = { RLM: '‏', LRM: '‎', ALM: '؜', ZWSP: '​', ZWNJ: '‌', ZWJ: '‍', BOM: '﻿', WJ: '⁠', RLE: '‫', PDF: '‬', RLI: '⁧', PDI: '⁩', LRI: '⁦', FSI: '⁨' };
for (const [k, m] of Object.entries(marks)) { const s = `${m}1${m}-${m}6${m},${m}327${m}-${m}330${m}`; ok(`${k} around every digit and mark → 10 pages`, eq(parseRanges(s, 400), want), parseRanges(s, 400)); }
ok('Arabic-Indic digits and «،»', eq(parseRanges('١-٦،٣٢٧-٣٣٠', 400), want));
ok('Persian digits and «٬»', eq(parseRanges('۱-۶٬۳۲۷-۳۳۰', 400), want));
ok('full-width digits, «－» and «，»', eq(parseRanges('１－６，３２７－３３０', 400), want));
ok('Arabic «٫» between Arabic-Indic digits', eq(parseRanges('١-٦٫٣٢٧-٣٣٠', 400), want));
ok('RLM-wrapped Arabic range «‏١‏-‏٦‏،‏٣٢٧‏-‏٣٣٠‏»', eq(parseRanges('‏١‏-‏٦‏،‏٣٢٧‏-‏٣٣٠‏', 400), want));
ok('«1-6,327-330» is exactly pages 1–6 and 327–330', eq(parseRanges('1-6,327-330', 400), want));
ok('«10-» is 10 to the end', eq(parseRanges('10-', 15), [9, 10, 11, 12, 13, 14]));
ok('«7-3» is 7 down to 3', eq(parseRanges('7-3', 15), [6, 5, 4, 3, 2]));
ok('«-3» is 1 to 3', eq(parseRanges('-3', 15), [0, 1, 2]));
ok('«5» alone', eq(parseRanges('5', 15), [4]));
ok('out of range left out', eq(parseRanges('14-20, 99', 15), [13, 14]));
ok('unreadable parts named', eq(rangeProblems('1-6, abc, 3-4-5, 327-330', 400), ['abc', '3-4-5']));
ok('nothing to name in a good list', eq(rangeProblems('١-٦، ٣٢٧–٣٣٠ ,', 400), []));
ok('a page past the end is named', eq(rangeProblems('1-3, 999', 400), ['999']));
ok('«6,327» is not one number', eq(parseRanges('6,327', 400), [5, 326]));

// 2. On a phone.
async function makePdf(file, n) {
  const { PDFDocument, StandardFonts } = require(path.join(ROOT, 'node_modules/pdf-lib'));
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) { const pg = doc.addPage([300, 420]); pg.drawText(String(i), { x: 110, y: 200, size: 60, font }); }
  fs.writeFileSync(file, await doc.save());
}
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
(async () => {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-range-')); const pdf = path.join(TMP, 'book400.pdf'); await makePdf(pdf, 400);
  await new Promise((r) => server.listen(5241, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true }); const p = await ctx.newPage();
  p.on('pageerror', (e) => ok('no page error', false, e.message));
  await p.goto('http://localhost:5241/'); await p.evaluate((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }, LANG); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [pdf]); await p.waitForSelector('.book-card', { timeout: 60000 });
  await p.click('.library-tools .tool-btn[data-icon="file"]'); await p.waitForSelector('.sheet .convert-target');
  await p.click('.sheet .convert-targets .convert-target:nth-child(4)'); await p.waitForSelector('.sheet .dest-row'); await p.click('.sheet .dest-row');
  await p.waitForFunction(() => document.querySelectorAll('.organize-grid .page-tile').length === 400, null, { timeout: 60000 });
  const cdp = await ctx.newCDPSession(p);
  const field = '.organize-range';
  const digits = (s) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  const state = () => p.evaluate(() => ({ on: [...document.querySelectorAll('.organize-grid .page-tile.on')].map((t) => +t.dataset.k), count: document.querySelector('.organize-count').textContent, value: document.querySelector('.organize-range').value, note: document.querySelector('.organize-range-note')?.textContent ?? '', noteShown: !!document.querySelector('.organize-range-note:not([hidden])') }));
  const reset = async () => { await p.evaluate(() => { const f = document.querySelector('.organize-range'); f.blur(); }); await p.click('.organize-tools .chip:nth-child(2)'); await p.click(field); await p.waitForTimeout(50); };
  // (Gboard, digits and symbols: each key committed — beforeinput/input insertText.)
  const commitKeys = async (s, gap) => { for (const ch of s) { await cdp.send('Input.insertText', { text: ch }); if (gap) await p.waitForTimeout(gap); } };
  // (Gboard, composing: the word grows in a composition, then is committed.)
  const composeKeys = async (s, gap) => { let w = ''; for (const ch of s) { w += ch; await cdp.send('Input.imeSetComposition', { text: w, selectionStart: w.length, selectionEnd: w.length }); if (gap) await p.waitForTimeout(gap); } await cdp.send('Input.insertText', { text: w }); };
  // (A commit seen only as compositionend: the field holds the word, no «input» after it.)
  const composeNoInput = async (s, gap) => { let w = ''; for (const ch of [...s].slice(0, -1)) { w += ch; await cdp.send('Input.imeSetComposition', { text: w, selectionStart: w.length, selectionEnd: w.length }); if (gap) await p.waitForTimeout(gap); }
    await p.evaluate((last) => { const f = document.querySelector('.organize-range'); f.value = f.value + last; f.dispatchEvent(new CompositionEvent('compositionend', { data: last, bubbles: true })); }, [...s].pop()); };
  // (Gboard's smart dash: «-» between digits becomes «–» once the next digit comes, as a replacement.)
  const smartDash = async (s, gap) => { for (const ch of s) { await cdp.send('Input.insertText', { text: ch });
    await p.evaluate(() => { const f = document.querySelector('.organize-range'); const m = /(\d)-(\d)$/.exec(f.value); if (!m) return; const at = f.value.length - 2; f.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertReplacementText', data: '–', bubbles: true, cancelable: true })); f.setRangeText('–', at, at + 1); f.setSelectionRange(f.value.length, f.value.length); f.dispatchEvent(new InputEvent('input', { inputType: 'insertReplacementText', data: '–', bubbles: true })); });
    if (gap) await p.waitForTimeout(gap); } };
  const cases = [
    ['key by key (keyboard)', async () => { await p.keyboard.type('1-6,327-330', { delay: 60 }); }],
    ['committed per key, fast', () => commitKeys('1-6,327-330', 0)],
    ['committed per key, phone speed', () => commitKeys('1-6,327-330', 90)],
    ['composed then committed', async () => { await composeKeys('1-6', 40); await commitKeys(',', 40); await composeKeys('327-330', 40); }],
    ['commit with no last input', async () => { await composeKeys('1-6', 40); await commitKeys(',', 40); await composeNoInput('327-330', 40); }],
    ['space after the comma', () => commitKeys('1-6, 327-330', 50)],
    ['«-» made «–»', () => smartDash('1-6,327-330', 50)],
    ['Arabic layout: digits and «،»', () => commitKeys('١-٦،٣٢٧-٣٣٠', 60)],
    ['Arabic layout: «٫»', () => commitKeys('1-6٫327-330', 60)],
    ['Arabic layout: «٬» and RLM', () => commitKeys('‏١-٦٬‏٣٢٧-٣٣٠', 60)],
  ];
  for (const [name, type] of cases) {
    await reset(); await type(); await p.waitForTimeout(700);
    const s = await state();
    ok(`${name}: 10 pages chosen while typing ends`, s.on.length === 10 && eq(s.on, [0, 1, 2, 3, 4, 5, 326, 327, 328, 329]), { on: s.on.length, value: s.value });
    ok(`${name}: count says 10`, digits(s.count).includes('10') && !/\d{3}/.test(digits(s.count)), s.count);
    ok(`${name}: no note`, !s.noteShown, s.note);
  }
  // While still typing: «…,327-» and «…,327-3» do not choose hundreds of pages.
  await reset(); await commitKeys('1-6,327-', 0); await p.waitForTimeout(700); let s = await state();
  ok('«1-6,327-» while still typing: not 327 to the end yet', s.on.length === 6, s.on.length);
  await commitKeys('3', 0); await p.waitForTimeout(700); s = await state();
  ok('«1-6,327-3» while still typing: not 3 to 327', s.on.length < 20, s.on.length);
  await commitKeys('30', 0); await p.waitForTimeout(700); s = await state(); ok('then «330»: 10', s.on.length === 10, s.on.length);
  // Deliberate: «390-» and «7-3» after the field is left.
  await reset(); await commitKeys('390-', 0); await p.keyboard.press('Enter'); await p.waitForTimeout(500); s = await state();
  ok('«390-» with Enter: 390 to 400', s.on.length === 11, s.on.length);
  await reset(); await commitKeys('7-3', 0); await p.evaluate(() => document.querySelector('.organize-range').blur()); await p.waitForTimeout(500); s = await state();
  ok('«7-3» on leaving the field: 5 pages, field still «3-7»', s.on.length === 5 && /3-7/.test(s.value), s);
  // A part that cannot be read: named beside the field, the rest chosen.
  await reset(); await commitKeys('1-6, abc, 327-330', 0); await p.waitForTimeout(700); s = await state();
  ok('«abc» named beside the field, 10 chosen', s.noteShown && s.note.includes('abc') && s.on.length === 10, s);
  // The field and the choice agree after leaving it; the saved file has 10 pages.
  await reset(); await commitKeys('1-6,327-330', 30); await p.waitForTimeout(600);
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `range-${LANG}.png`) }); }
  await p.click('.organize-sheet .sheet-actions .btn.primary'); await p.waitForSelector('.runner-panel .convert-result:not([hidden]) button', { timeout: 120000 });
  s = await state(); ok('after leaving the field it reads «1-6, 327-330»', digits(s.value).replace(/\s/g, '') === '1-6,327-330', s.value);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.runner-panel .convert-result button:nth-child(2)')]);
  const file = path.join(TMP, 'out.pdf'); await dl.saveAs(file);
  const { PDFDocument } = require(path.join(ROOT, 'node_modules/pdf-lib'));
  ok('the saved file has 10 pages', (await PDFDocument.load(fs.readFileSync(file))).getPageCount() === 10);
  await b.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

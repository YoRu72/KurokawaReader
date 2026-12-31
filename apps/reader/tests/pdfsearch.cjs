// node tests/pdfsearch.cjs: searching a PDF — a hit opened shows a bar over the page that steps through the hits
// (↑ ↓) without the panel; the search opened again shows the last one as it was (kept unless the switch is off).
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
// A long book still being searched (a phone's 1,061-page PDF): a hit tapped before the search ends is gone to, and the
// panel opened again shows the same search going on — not started again from the first page. (The book is made here:
// 600 pages, "needle" on every seventh. Each page's text is slowed down from the test side — pdf.js's GetTextContent
// to its worker delayed — and pages past 300 held back until released, so the search is surely still running.)
async function longBook(b, port, errors) {
  const { PDFDocument, StandardFonts } = require('pdf-lib'); const file = path.join(require('os').tmpdir(), 'kr-pdfsearch-long.pdf');
  const d = await PDFDocument.create(); const font = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 600; i++) { const pg = d.addPage([400, 560]); for (let l = 1; l <= 12; l++) pg.drawText(`line ${l}: ${i % 7 === 0 && l === 5 ? 'needle' : 'text'} of page ${i}`, { x: 30, y: 520 - l * 36, size: 14, font }); }
  fs.writeFileSync(file, await d.save());
  const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, locale: 'en', isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    window.__hold = true; const held = []; window.__release = () => { window.__hold = false; held.splice(0).forEach((f) => f()); };
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) {
      if (!m || m.action !== 'GetTextContent') return post.call(this, m, ...rest);
      const send = () => post.call(this, m, ...rest);
      if (window.__hold && m.data && m.data.pageIndex >= 300) held.push(send); else setTimeout(send, 25);
    };
  });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [file]); await p.waitForSelector('.book-card', { timeout: 60000 });
  await p.click('.book-card'); await p.waitForSelector('.pdf-page', { timeout: 30000 }); await p.waitForTimeout(800);
  const status = () => p.evaluate(() => document.querySelector('.panel.open .plain-list')?.previousElementSibling?.textContent ?? '');
  const hits = async () => (await p.$$('.panel.open .hit')).length;
  await p.keyboard.press('/'); await p.waitForSelector('.panel.open input[type=search]');
  await p.fill('.panel.open input[type=search]', 'needle');
  await p.waitForFunction(() => document.querySelectorAll('.panel.open .hit').length >= 6, null, { timeout: 60000 });
  const [s1, k1] = await p.evaluate(() => [document.querySelector('.panel.open .plain-list').previousElementSibling.textContent, document.querySelectorAll('.panel.open .hit').length]); console.log('while searching:', s1, '·', k1, 'listed');
  ok('long book: the search is still running, counting what is listed', /^Searching \d+ of 600/.test(s1) && s1.endsWith(` · ${k1} result(s)`));
  await p.tap('.panel.open .hit >> nth=3');
  // (Its page drawn, the word found is marked and brought to the middle of the screen.)
  await p.waitForFunction(() => document.querySelectorAll('.pdf-page')[27].querySelector('.textLayer .highlight'), null, { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(300);
  const at = await p.evaluate(() => { const r = document.querySelectorAll('.pdf-page')[27].getBoundingClientRect(); const m = document.querySelectorAll('.pdf-page')[27].querySelector('.textLayer .highlight')?.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), mark: m ? Math.round(m.top) : null, count: document.querySelector('.pcount')?.textContent ?? '' }; });
  const nav1 = (await p.$('.search-nav')) ? await p.$eval('.search-nav-text', (e) => e.textContent) : ''; console.log('tapped:', JSON.stringify(at), 'nav:', nav1);
  ok('a hit tapped while searching: the viewer goes to its page (28), the word marked in view', at.mark !== null && at.mark > 80 && at.mark < p.viewportSize().height - 40 && at.top < at.mark && /Page 28 of/.test(at.count));
  ok('… and the hit bar shows it', /^4 \/ \d+ · Page 28/.test(nav1));
  const before = await p.$$eval('.search-nav-text', (e) => e[0].textContent); const n0 = Number(/\/ (\d+)/.exec(before)[1]);
  await p.click('.search-nav button[aria-label="Search in book"]'); await p.waitForSelector('.panel.open .hit');
  const s2 = await status(); const k2 = await hits(); console.log('reopened:', s2, '·', k2, 'listed');
  const done1 = Number(/Searching (\d+)/.exec(s1)?.[1] ?? 0), done2 = Number(/Searching (\d+)/.exec(s2)?.[1] ?? -1);
  ok('reopened: the same query, its results kept (the tapped one marked)', (await p.inputValue('.panel.open input[type=search]')) === 'needle' && k2 >= n0 && k2 >= 6 && !!(await p.$('.panel.open .hit.current')));
  ok('reopened: the search goes on where it was, not from the first page', /^Searching/.test(s2) && done2 >= done1);
  await p.waitForTimeout(700);
  ok('… and is not started again (the list not cleared)', (await hits()) >= k2 && !!(await p.$('.panel.open .hit.current')));
  await p.evaluate(() => window.__release());
  await p.waitForFunction(() => /^\d+ result/.test(document.querySelector('.panel.open .plain-list')?.previousElementSibling?.textContent ?? ''), null, { timeout: 120000 });
  const s3 = await status(); const k3 = await hits(); const nav3 = await p.$eval('.search-nav-text', (e) => e.textContent); console.log('done:', s3, '·', k3, 'listed · nav:', nav3);
  ok('done: the count is final (85 hits, their rows drawn as the list is scrolled, the bar counts them)', s3 === '85 result(s)' && k3 >= 40 && k3 < 85 && /^4 \/ 85 /.test(nav3));
  await ctx.close();
}
// An Arabic page (made here by the browser, set in the app's own font): a hamza as it is written, a colon and a footnote's
// number between two words, a word broken at a line's end — found, and marked on the page as they were found.
async function arabicPage(b, port, errors) {
  const file = path.join(require('os').tmpdir(), 'kr-pdfsearch-ar.pdf');
  { const m = await b.newPage(); const fonts = path.join(DIST, 'assets/fonts'), font = fs.readFileSync(path.join(fonts, fs.readdirSync(fonts).find((f) => /^NotoNaskhArabic-Variable-.*\.woff2$/.test(f)))).toString('base64');
    await m.setContent(`<html lang="ar" dir="rtl"><head><title>صفحة عربية</title><style>@font-face{font-family:N;src:url(data:font/woff2;base64,${font})} body{font:18px/1.9 N} </style></head><body><p>شرب ماء باردا كما قال فيما مضى.</p><p>قال الشيخ(١): كلمة طيبة.</p><p>المسئول عن هذا هو المسؤول.</p><p dir="ltr">extraordi-<br>narily rare</p></body></html>`);
    await m.evaluate(() => document.fonts.ready); await m.pdf({ path: file, format: 'A5' }); await m.close(); }
  const ctx = await b.newContext({ viewport: { width: 1000, height: 860 }, locale: 'en' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [file]); await p.waitForSelector('.book-card', { timeout: 60000 }); await p.click('.book-card'); await p.waitForSelector('.pdf-page .textLayer span', { timeout: 30000 }); await p.waitForTimeout(600);
  const find = async (q) => {
    if (!(await p.$('.panel.open input[type=search]'))) { await p.keyboard.press('/'); await p.waitForSelector('.panel.open input[type=search]'); }
    await p.fill('.panel.open input[type=search]', q); await p.waitForTimeout(1200);
    const hits = await p.$$eval('.panel.open .hit mark', (e) => e.map((x) => x.textContent)); if (hits.length) { await p.evaluate(() => document.querySelector('.panel.open .hit button').click()); await p.waitForTimeout(600); }
    return { hits, marked: await p.$$eval('.textLayer .highlight', (e) => e.map((x) => x.textContent.trim())) };
  };
  let r = await find('ماء'); ok('PDF: «ماء» where there is a hamza, not in «كما»: ' + JSON.stringify(r), r.hits.length === 1 && r.marked.length === 1 && /ماء/.test(r.marked[0]));
  r = await find('مسؤول'); ok('PDF: «مسؤول» finds «مسئول» too: ' + JSON.stringify(r), r.hits.length === 2 && r.marked.length === 2);
  // (Both on one page: the arrow has nothing to scroll, so the one gone to must be told from the other.)
  const now = () => p.$$eval('.textLayer .highlight', (e) => e.map((x) => ({ text: x.textContent.trim(), cur: x.classList.contains('current'), look: getComputedStyle(x).backgroundColor }))); const m1 = await now();
  await p.focus('.panel.open input[type=search]'); await p.keyboard.press('Enter'); await p.waitForTimeout(500); const m2 = await now();
  ok('PDF: two on one page: the one gone to is marked otherwise, and the next one after Enter: ' + JSON.stringify([m1, m2]), m1.length === 2 && m1[0].cur && !m1[1].cur && m2[1]?.cur && !m2[0].cur && m1[0].look !== m1[1].look);
  await p.fill('.panel.open input[type=search]', ''); await p.waitForTimeout(600); ok('PDF: the field emptied: no marks, no bar', !(await now()).length && !(await p.$('.search-nav')));
  r = await find('قال الشيخ كلمة'); ok('PDF: a phrase over a footnote\'s number and a colon, marked: ' + JSON.stringify(r), r.hits.length === 1 && r.marked.length >= 3 && /كلمة/.test(r.marked.join(' ')));
  r = await find('extraordinarily'); ok('PDF: a word broken at a line\'s end, marked: ' + JSON.stringify(r), r.hits.length === 1 && r.marked.length === 2);
  await ctx.close();
}
// A scan with its words hidden over the picture: a scanning program writes the Arabic ones from the right, their matrix mirrored, in the order they are read.
// (They were read backwards, and lay beside their place.)
async function scanPage(b, port, errors) {
  const L = require('pdf-lib'), { boxFont } = require('./pdf2docx/wordpdf.cjs'), file = path.join(require('os').tmpdir(), 'kr-pdfsearch-scan.pdf'), words = ['قارب', 'المرفأ', 'الصغير'];
  const d = await L.PDFDocument.create(), pg = d.addPage([400, 560]), signs = [{ name: '.notdef', adv: 500 }, { name: 'space', adv: 500, uni: 0x20 }, ...[...new Set(words.join(''))].map((c, i) => ({ name: `g${i}`, adv: 500, box: [40, 0, 460, 500], uni: c.codePointAt(0) }))], key = L.PDFName.of('Scan');
  pg.node.setFontDictionary(key, boxFont(d.context, 'KrTest Scan', signs)); const at = []; let x = 360;
  for (const [i, w] of words.entries()) { const wide = w.length * (9 + i); at.push([x - wide, x]); pg.pushOperators(L.beginText(), L.setTextRenderingMode(3), L.setFontAndSize(key, 20), L.setCharacterSqueeze(90 + i * 10), L.setTextMatrix(-1, 0, 0, 1, x, 400), L.showText(L.PDFHexString.of([...`${w} `].map((c) => signs.findIndex((g) => g.uni === c.codePointAt(0)).toString(16).padStart(4, '0')).join(''))), L.endText()); x -= wide + 12; }
  fs.writeFileSync(file, await d.save());
  const ctx = await b.newContext({ viewport: { width: 1000, height: 860 }, locale: 'en' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [file]); await p.waitForSelector('.book-card', { timeout: 60000 }); await p.click('.book-card'); await p.waitForSelector('.pdf-page .textLayer span', { timeout: 30000 }); await p.waitForTimeout(600);
  await p.keyboard.press('/'); await p.waitForSelector('.panel.open input[type=search]'); await p.fill('.panel.open input[type=search]', 'قارب المرفأ الصغير'); await p.waitForTimeout(1200);
  const hits = await p.$$eval('.panel.open .hit mark', (e) => e.map((x) => x.textContent)); if (hits.length) { await p.evaluate(() => document.querySelector('.panel.open .hit button').click()); await p.waitForTimeout(600); }
  const marks = await p.evaluate(() => { const b = document.querySelector('.pdf-page').getBoundingClientRect(), k = 400 / b.width; return [...document.querySelectorAll('.textLayer .highlight')].map((e) => { const t = document.createRange(); t.selectNodeContents(e); const r = t.getBoundingClientRect(); return [e.textContent.trim(), Math.round((r.left - b.left) * k), Math.round((r.right - b.left) * k)]; }); });
  ok('a scan: Arabic words written from the right are found: ' + JSON.stringify(hits), hits.length === 1 && hits[0] === words.join(' '));
  // (A word's mark takes in the space after it.)
  ok('a scan: … and marked where they stand: ' + JSON.stringify([marks, at]), marks.length === 3 && marks.every((m, i) => m[0] === words[i] && Math.abs(m[2] - at[i][1]) <= 1 && m[1] <= at[i][0] + 1 && m[1] > at[i][0] - 11));
  // (Its text kept by 0.69.2, read backwards: read again, not searched as it was.)
  const kept = await p.evaluate((back) => new Promise((done) => { const o = indexedDB.open('kurokawa-reader'); o.onsuccess = () => { const s = o.result.transaction('texts', 'readwrite').objectStore('texts'), c = s.openCursor(); let n = 0; c.onsuccess = () => { const x = c.result; if (!x) { s.transaction.oncomplete = () => { o.result.close(); done(n); }; return; } if (/^v\d+:/.test(x.value.key)) { n++; x.update({ key: x.value.key.replace(/^v\d+/, 'v4'), units: [{ label: '1', text: back }] }); } x.continue(); }; }; }), words.map((w) => [...w].reverse().join('')).join('\n'));
  await p.goto(`http://127.0.0.1:${port}/`); await p.reload(); await p.waitForSelector('.book-card'); await p.click('.book-card'); await p.waitForSelector('.pdf-page .textLayer span', { timeout: 30000 }); await p.waitForTimeout(600);
  await p.keyboard.press('/'); await p.waitForSelector('.panel.open input[type=search]'); await p.fill('.panel.open input[type=search]', words.join(' ')); await p.waitForTimeout(1200);
  const again = await p.$$eval('.panel.open .hit mark', (e) => e.map((x) => x.textContent)); ok('a scan: … its text kept backwards by an earlier version is read again: ' + JSON.stringify([kept, again]), kept === 1 && again.length === 1 && again[0] === words.join(' '));
  await ctx.close();
}
(async () => {
  await new Promise((r) => server.listen(0, r)); const port = server.address().port;
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 412, height: 860 }, locale: 'en' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [path.join(__dirname, 'pdfsearch/sample.pdf')]); await p.waitForSelector('.book-card', { timeout: 60000 });
  await p.click('.book-card'); await p.waitForSelector('.pdf-page', { timeout: 30000 }); await p.waitForTimeout(1200);
  await p.keyboard.press('/'); await p.waitForSelector('.panel.open input[type=search]');
  await p.fill('.panel.open input[type=search]', 'line 3:'); await p.waitForSelector('.panel.open .hit', { timeout: 30000 }); await p.waitForTimeout(2500);
  const n = (await p.$$('.panel.open .hit')).length; console.log('hits:', n);
  await p.click('.panel.open .hit >> nth=0'); await p.waitForTimeout(300);
  if (await p.$('.panel.open')) await p.click('.panel.open .panel-head > button[data-icon="close"]');
  await p.waitForSelector('.search-nav'); const t1 = await p.$eval('.search-nav-text', (e) => e.textContent); console.log('nav:', t1);
  ok('a hit opened: the bar over the page, the first of all', /^1 \/ \d+/.test(t1) && n > 1);
  await p.click('.search-nav button[aria-label="Next result"]'); await p.waitForTimeout(200);
  const t2 = await p.$eval('.search-nav-text', (e) => e.textContent); console.log('next:', t2);
  ok('the next hit without the panel', /^2 \//.test(t2) && /Page 2/.test(t2));
  await p.click('.search-nav button[aria-label="Previous result"]'); await p.click('.search-nav button[aria-label="Previous result"]'); await p.waitForTimeout(200);
  ok('back past the first: the last', new RegExp(`^${n} /`).test(await p.$eval('.search-nav-text', (e) => e.textContent)));
  await p.click('.search-nav button[aria-label="Search in book"]'); await p.waitForSelector('.panel.open .hit');
  ok('opened again: the last search as it was', (await p.inputValue('.panel.open input[type=search]')) === 'line 3:' && (await p.$$('.panel.open .hit')).length === n && !!(await p.$('.panel.open .hit.current')));
  await p.waitForTimeout(150); await p.keyboard.type('Z'); const typed = await p.inputValue('.panel.open input[type=search]'); ok('opened again: what is typed next goes after the words, not before them', typed === 'line 3:Z', typed); await p.keyboard.press('Backspace'); await p.waitForTimeout(500);
  await p.click('.panel.open .search-keep .switch'); await p.click('.panel.open .panel-head > button[data-icon="close"]'); await p.keyboard.press('/'); await p.waitForSelector('.panel.open input[type=search]');
  ok('the switch off: a new search each time', (await p.inputValue('.panel.open input[type=search]')) === '');
  await longBook(b, port, errors);
  await arabicPage(b, port, errors);
  await scanPage(b, port, errors);
  ok('no page errors', !errors.length); if (errors.length) console.log(errors);
  await b.close(); server.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

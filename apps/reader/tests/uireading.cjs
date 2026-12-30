// node tests/uireading.cjs: faults of the look of the reading view, found by walking its sheets, kept from coming back.
//  1. A length in the contents, the key's label in the AI settings: in the interface's language (Japanese here).
//  2. Highlight colours: one row, each named and easy to press, the one in force marked — in a highlight's sheet and a
//     page note's; the list of highlights shows the book's colour, not the browser's bright yellow.
//  3. Percents with Arabic's sign in Arabic.
//  4. Text options: no switch that is on and does nothing; no colour called by its key.
//     Explanations small, grey and right under their control; rows of choices with corners alike; no empty picture frame.
//  5. Titles beside their switch or field are not in capitals (the translator's options).
//  6. PDF, saving pages: no quick choice twice, none of one page only.
//  7. Audio: the sleep timer says minutes and keeps its choice marked; the play button says what it does.
//  8. Arabic: «back» and «on» point outwards; speed reading keeps a word's letters joined, its marks on their letter.
//  9. The reading bar's editor: switches, not check boxes; an item that is off offers no place. The pen's colours are named.
// 10. The word notebook while it is empty: nothing to search, export or clear.
// 11. PDF search: its marks in the page's own ink, gone with the search bar. The PDF tools: a sheet's last buttons equal,
//     a page field seen on its file's row. The button editor on a phone: places and arrows a finger's size, corners alike.
//     The page bar on a small phone: nothing in it over another, nothing wider than it.
// 12. A PDF on a computer: the page bar stands clear of an open side panel and of the strip of pages.
// 13. Picking a colour: the ring of hues is drawn round the triangle.
// 14. A book opened at its last chapter, one chapter at a time: the bars name that chapter (they named an early one), and its
//     place is kept. A long chapter name on the reading bar gives way to the clock. A dark page in a light app: the top
//     bar's words are seen, and the line of how far the book is.
// 15. A small phone in Arabic: a file's dot stands before its ending, the page's choices inside the convert sheet; a
//     picture's buttons on one line.
// 16. A picture of black lines on nothing is on white paper in the gallery and its full view; speed reading's marked
//     letter on its guide line. 17. Back in a PDF puts down the pen, the note to place, the words selected, then leaves.
// The books are made here; nothing is fetched.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os'); const JSZip = require('jszip'); const { PDFDocument, StandardFonts } = require('pdf-lib');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-uireading-'));

const LINE = 'The keeper of the light climbed the ninety-three steps each evening, and each evening he counted them aloud, so that the gulls would know he was coming.';
const AR_LINE = 'كانَ الحارسُ يصعدُ الدَّرجاتِ كلَّ مساءٍ وهو يعدُّها بصوتٍ مسموعٍ حتّى تعلمَ النوارسُ أنَّه قادمٌ إلى المصباح.';
const PIC = 'iVBORw0KGgoAAAANSUhEUgAAAUAAAADwAQAAAABZVoDGAAAAOElEQVR42u3KMQEAAAwCIEvav4oV9g9u0qOIoiiKoiiKoiiKoiiKoiiKoiiKoiiKoiiKoiiKn+MA8Kd0NQaDJV0AAAAASUVORK5CYII=';
async function epub(line = LINE) {
  const z = new JSZip(); const X = (body) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body>${body}</body></html>`; const ch = line === AR_LINE ? ['الحارس', 'العاصفة', 'الجزر'] : ['The Keeper', 'Storm', 'Low Water'];
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' }); z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  ch.forEach((c, i) => z.file(`O/c${i}.xhtml`, X(`<h1>${c}</h1>${`<p>${line}</p>`.repeat(40)}${i ? '' : '<p><img src="a.png" alt="pic"/></p>'}`))); z.file('O/a.png', Buffer.from(PIC, 'base64'));
  z.file('O/nav.xhtml', X(`<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol>${ch.map((c, i) => `<li><a href="c${i}.xhtml">${c}</a></li>`).join('')}</ol></nav>`));
  z.file('O/c.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">kr-uireading</dc:identifier><dc:title>The Lighthouse</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="a.png" media-type="image/png"/>${ch.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${ch.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`);
  const f = path.join(TMP, 'lighthouse.epub'); fs.writeFileSync(f, await z.generateAsync({ type: 'nodebuffer' })); return f;
}
async function pdf() {
  const d = await PDFDocument.create(); const font = await d.embedFont(StandardFonts.TimesRoman);
  for (let i = 0; i < 6; i++) d.addPage([420, 595]).drawText(`Page ${i + 1} of the report`, { x: 50, y: 500, size: 16, font });
  d.setTitle('The Report'); const f = path.join(TMP, 'report.pdf'); fs.writeFileSync(f, await d.save()); return f;
}
function wav() {
  const sr = 8000, n = sr * 60, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  const f = path.join(TMP, 'talk.wav'); fs.writeFileSync(f, b); return f;
}

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  const open = async (lang, files, pc = false) => {
    const ctx = await br.newContext({ ...(pc ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }), serviceWorkers: 'block' }); const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => (r.request().url().startsWith(base) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()));
    await p.addInitScript((l) => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.welcomed', '1'); }, lang);
    await p.goto(base); await p.waitForSelector('.library-view'); if (files.length) await p.setInputFiles('.library-view input[type=file]', files);
    const all = () => p.evaluate(() => new Promise((res) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => { const g = q.result.transaction('books').objectStore('books').getAll(); g.onsuccess = () => res(Object.fromEntries(g.result.map((b) => [b.format, b.id]))); }; }));
    for (let i = 0; i < 100 && Object.keys(await all()).length < files.length; i++) await p.waitForTimeout(300);
    p.ids = await all(); return p;
  };
  const read = async (p, id, sel) => { await p.evaluate((i) => { location.hash = `#/read/${i}`; }, id); await p.waitForSelector(sel); await p.waitForTimeout(1200); };
  const cmd = async (p, c, sel) => { await p.evaluate((x) => document.dispatchEvent(new CustomEvent('kr:command', { detail: x })), c); if (sel) await p.waitForSelector(sel); await p.waitForTimeout(400); };
  const closeAll = async (p) => { for (let i = 0; i < 4 && await p.locator('.sheet, .panel.open').count(); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); } };
  // The row of highlight colours in the sheet open.
  const dots = (p) => p.evaluate(() => [...document.querySelectorAll('.sheet .sel-colors .dot')].map((b) => {
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), name: b.getAttribute('aria-label') || '', on: b.getAttribute('aria-pressed') === 'true', reach: [-20, 20].every((d) => document.elementFromPoint(x, y + d) === b) };
  }));
  const goodDots = (d) => d.length > 2 && new Set(d.map((x) => x.top)).size === 1 && new Set(d.map((x) => x.name)).size === d.length && d.every((x) => x.reach && x.name) && d.filter((x) => x.on).length === 1 && [...d].sort((a, b) => a.left - b.left).every((x, i, a) => !i || x.left - a[i - 1].left - a[i - 1].w >= 8);

  // 1: Japanese
  {
    const p = await open('ja', [await epub()]); await read(p, p.ids.epub, '.reader-flow p');
    await cmd(p, 'toc', '.panel.open .toc-list');
    const len = await p.waitForSelector('.panel.open .toc-len').then((e) => e.textContent(), () => ''); ok('a chapter\'s length in Japanese', /^\d+\s*分/.test(len), len); await closeAll(p);
    await cmd(p, 'glossary', '.ai-sheet .ai-tab'); await p.click('.ai-tab[data-tab="translation"]'); await p.waitForSelector('.ai-panel[data-tab="translation"] .tr-options, .ai-panel[data-tab="translation"] input[type=password]', { state: 'attached' });
    const key = await p.locator('.ai-panel input[type=password]').first().getAttribute('aria-label'); ok('the key\'s label in Japanese', /キー/.test(key), key);
    await p.context().close();
  }

  // 2 to 5, 8, 9: an EPUB, in Arabic and, for capitals, in English
  {
    const p = await open('ar', [await epub(AR_LINE)]); await read(p, p.ids.epub, '.reader-flow p');
    await p.evaluate(() => { const e = [...document.querySelectorAll('.reader-flow p')].filter((x) => x.getClientRects().length)[1]; const n = document.createTreeWalker(e, 4).nextNode(); const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, 27); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
    await p.waitForSelector('.sel-toolbar .sel-colors .dot'); await p.waitForTimeout(400); await p.locator('.sel-toolbar .sel-colors .dot').nth(1).click(); await p.waitForSelector('.reader-flow mark.kr-hl');
    const at = await p.evaluate(() => { const s = getSelection(), m = document.querySelector('.reader-flow mark.kr-hl'); m.click(); return { selection: s.type, words: String(s).slice(0, 40), mark: m.textContent.slice(0, 40), marks: document.querySelectorAll('mark.kr-hl').length, sheets: document.querySelectorAll('.sheet').length }; });
    await p.waitForSelector('.sheet .sel-colors .dot').catch(async (e) => { console.log('     the press on the highlight:', JSON.stringify(at), 'errors:', errors.join(' | '), 'again:', JSON.stringify(await p.evaluate(() => { document.querySelector('.reader-flow mark.kr-hl')?.click(); return { selection: getSelection().type, sheets: document.querySelectorAll('.sheet').length }; }))); throw e; }); await p.waitForTimeout(500);
    const d = await dots(p); ok('a highlight\'s colours: one row, named, easy to press, the one in force marked', goodDots(d) && d[1].on, d); await closeAll(p);
    const tabs = await cmd(p, 'toc', '.panel.open .panel-tabs').then(() => p.waitForTimeout(400)).then(() => p.evaluate(() => [...document.querySelectorAll('.panel.open .panel-tabs button')].map((b) => ({ on: b.getAttribute('aria-selected') === 'true', bg: getComputedStyle(b).backgroundColor.match(/\d+/g).slice(0, 3).map(Number), h: b.getBoundingClientRect().height }))));
    const on = tabs.find((x) => x.on), off = tabs.find((x) => !x.on); ok('the contents panel: the open tab stands out from the others, each a finger high', !!on && Math.abs(on.bg[0] - off.bg[0]) > 60 && tabs.every((x) => x.h >= 48), tabs); await closeAll(p);
    await cmd(p, 'toc', '.panel.open .panel-tabs'); await p.locator('.panel.open .panel-tabs button').nth(3).click(); await p.waitForSelector('.panel.open mark.kr-hl');
    const bg = await p.evaluate(() => getComputedStyle(document.querySelector('.panel.open mark.kr-hl')).backgroundColor); ok('the list of highlights: the book\'s colour, not the browser\'s yellow', bg !== 'rgb(255, 255, 0)', bg); await closeAll(p);

    await cmd(p, 'search', '.panel.open input[type=search]'); await p.fill('.panel.open input[type=search]', 'المصباح'); await p.waitForSelector('.panel.open .hit-pct');
    const pct = await p.locator('.panel.open .hit-pct').first().textContent(); ok('where a hit is, with Arabic\'s percent sign', /٪$/.test(pct), pct); await closeAll(p);

    await cmd(p, 'options', '.panel.open .options-grid');
    const opt = await p.evaluate(() => ({ latin: [...document.querySelectorAll('.panel.open output')].map((o) => o.textContent).filter((x) => /%/.test(x)), typo: !!document.querySelector('.panel.open [data-key="smartTypography"]'), names: [...document.querySelectorAll('.panel.open .options-grid [aria-label], .panel.open .options-grid [title]')].map((e) => e.getAttribute('aria-label') || e.title).filter((x) => /amber|violet/i.test(x)) }));
    ok('the options\' percents with Arabic\'s sign', !opt.latin.length, opt.latin); ok('no typography switch of its own while book formatting does it', !opt.typo); ok('no colour called by its key', !opt.names.length, opt.names);
    // (Each explanation small and grey, right under the control it speaks of; choices in several rows with corners alike.)
    const look = await p.evaluate(() => { const g = document.querySelector('.panel.open .options-grid'); const say = [...g.querySelectorAll(':scope > .hint')], ink = getComputedStyle(g).color;
      const rows = [...g.querySelectorAll('.segmented')].filter((x) => new Set([...x.children].map((b) => b.offsetTop)).size > 1).map((x) => new Set([...x.children].filter((b) => b.getAttribute('aria-pressed') !== 'true').flatMap((b) => { const c = getComputedStyle(b); return [c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomLeftRadius, c.borderBottomRightRadius]; })).size);
      return { n: say.length, far: say.filter((e) => e.getBoundingClientRect().top - e.previousElementSibling.getBoundingClientRect().bottom > 12).length, big: say.filter((e) => parseFloat(getComputedStyle(e).fontSize) > 13.5 || getComputedStyle(e).color === ink).length, rows, empty: g.querySelectorAll('.bg-preview').length }; });
    ok('the options\' explanations under their controls, in small grey type', look.n > 5 && !look.far && !look.big, look); ok('choices in several rows: every corner alike', look.rows.length > 1 && look.rows.every((x) => x === 1), look.rows); ok('no empty frame for a background picture not chosen', !look.empty);
    if (!await p.locator('.panel.open .placed-row').count()) await p.locator('.panel.open label.row:has([data-key="showStatusLine"]) .switch').click(); await p.waitForSelector('.panel.open .placed-row');
    const bar = await p.evaluate(() => { const rows = [...document.querySelectorAll('.panel.open .placed-row')]; return { box: rows.filter((r) => getComputedStyle(r.querySelector('input')).appearance !== 'none').length, off: rows.filter((r) => !r.classList.contains('on') && r.querySelector('.placed-at').getClientRects().length).length, n: rows.length, small: [...document.querySelectorAll('.panel.open .placed-row .icon-btn')].filter((b) => b.getBoundingClientRect().height < 44).length }; });
    ok('the reading bar\'s editor: switches, no place for an item that is off, arrows a finger\'s size', bar.n > 3 && !bar.box && !bar.off && !bar.small, bar); await closeAll(p);
    const more = p.locator('.float-toolbar [data-action="speedReading"]:visible'); if (await more.count()) await more.click(); else { await p.evaluate(() => { document.querySelector('.reader-view')?.classList.remove('immersive'); [...document.querySelectorAll('.float-toolbar > button, .topbar > button')].pop().click(); }); await p.waitForSelector('.panel.open .more-list'); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector('.panel.open .more-list [data-action="speedReading"]').click()); }
    await p.waitForSelector('.rsvp-word');
    const speed = await p.evaluate(() => { const w = document.querySelector('.rsvp-word'), parts = [...w.children].map((x) => x.textContent); return { display: getComputedStyle(w).display, marks: parts.some((x) => /^\p{M}/u.test(x)), flip: [...document.querySelectorAll('.rsvp-controls .icon-btn[data-icon^="chevron"] svg')].map((x) => getComputedStyle(x).transform) }; });
    ok('speed reading: an Arabic word joined, its marks on their letters', speed.display === 'block' && !speed.marks, speed); ok('…its arrows outwards', speed.flip.length === 2 && speed.flip.every((x) => x.startsWith('matrix(-1')), speed.flip);
    // 15
    await p.keyboard.press('Escape'); await p.setViewportSize({ width: 360, height: 740 }); await p.waitForTimeout(700);
    const act = async (id) => { await p.evaluate(() => { document.querySelector('.reader-view')?.classList.remove('immersive'); [...document.querySelectorAll('.float-toolbar > button, .topbar > button')].pop().click(); }); await p.waitForSelector('.panel.open .more-list'); await p.waitForTimeout(300); if (await p.evaluate((x) => { const b = document.querySelector(`.panel.open .more-list [data-action="${x}"]`); b?.click(); return !b; }, id)) { await closeAll(p); await p.evaluate((x) => document.querySelector(`.float-toolbar [data-action="${x}"], .topbar [data-action="${x}"]`).click(), id); } };
    await act('convertFile'); await p.waitForSelector('.sheet .convert-target small'); await p.waitForTimeout(500);
    const conv = await p.evaluate(() => { const B = document.querySelector('.sheet .conv-pdf-opts').getBoundingClientRect(); return { n: document.querySelectorAll('.sheet .conv-pdf-opts .pick-btn').length, out: [...document.querySelectorAll('.sheet .conv-pdf-opts .pick-btn')].filter((x) => { const r = x.getBoundingClientRect(); return !r.width || r.left < B.left - 1 || r.right > B.right + 1; }).length, dir: getComputedStyle(document.querySelector('.sheet .convert-target small')).direction }; });
    ok('converting on a small phone: the page\'s choices whole, a file\'s dot before its ending', conv.n === 2 && !conv.out && conv.dir === 'ltr', conv); await closeAll(p);
    await act('images'); await p.waitForSelector('.gallery-grid button'); await p.waitForTimeout(400); await p.locator('.gallery-grid button').first().click(); await p.waitForSelector('.lightbox .lb-bar'); await p.waitForTimeout(400);
    const lb = await p.evaluate(() => { const B = document.querySelector('.lb-bar').getBoundingClientRect(); const r = [...document.querySelectorAll('.lb-bar button')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect()); return { n: r.length, lines: new Set(r.map((x) => Math.round(x.top))).size, out: r.filter((x) => x.left < B.left || x.right > B.right).length }; });
    ok('a picture\'s buttons on one line on a small phone', lb.n > 4 && lb.lines === 1 && !lb.out, lb);
    await p.context().close();
  }
  {
    const p = await open('en', [await epub()]); await read(p, p.ids.epub, '.reader-flow p');
    // 16 (a transparent picture, black lines on nothing, is on white in the gallery and in its full view: on black it was not seen)
    await cmd(p, 'images', '.gallery-grid img').catch(() => p.keyboard.press('g')); await p.waitForSelector('.gallery-grid img'); await p.locator('.gallery-grid button').first().click(); await p.waitForSelector('.lightbox .lb-img img');
    const paper = await p.evaluate(() => ['.gallery-grid img', '.lightbox .lb-img img'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor)); ok('a picture with no ground of its own is on white paper', paper.every((x) => x === 'rgb(255, 255, 255)'), paper);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    // (Speed reading on a small phone: the marked letter on the guide line, the speed's words on the screen.)
    await p.setViewportSize({ width: 320, height: 640 }); await p.waitForTimeout(500); await p.evaluate(() => { document.querySelector('.reader-view')?.classList.remove('immersive'); [...document.querySelectorAll('.float-toolbar > button')].pop().click(); }); await p.waitForSelector('.panel.open .more-list'); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector('.panel.open [data-action="speedReading"]').click()); await p.waitForSelector('.rsvp-word b');
    const eye = await p.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(), mid = (r) => (r.left + r.right) / 2; return { off: Math.abs(mid(b('.rsvp-word b')) - mid(b('.rsvp-guide'))), wpm: Math.round(b('.rsvp-wpm').right) }; }); ok('speed reading: the marked letter on the guide line, the speed read whole on a small phone', eye.off < 2 && eye.wpm <= 320, eye);
    await p.keyboard.press('Escape'); await p.setViewportSize({ width: 412, height: 915 }); await p.waitForTimeout(500);
    await cmd(p, 'glossary', '.ai-sheet .ai-tab'); await p.click('.ai-tab[data-tab="translation"]'); await p.waitForSelector('.ai-panel[data-tab="translation"] .tr-options .tr-opt', { state: 'attached' });
    const caps = await p.evaluate(() => [...document.querySelectorAll('.ai-panel[data-tab="translation"] .tr-opt > .label')].filter((e) => getComputedStyle(e).textTransform === 'uppercase').map((e) => e.textContent)); ok('the translator\'s options: no title in capitals', !caps.length, caps);
    // 13
    await closeAll(p); await cmd(p, 'options', '.panel.open .options-grid'); await p.locator('.panel.open .color-swatch').first().evaluate((b) => b.click()); await p.waitForSelector('.color-wheel'); await p.waitForTimeout(400);
    const hues = await p.evaluate(() => { const c = document.querySelector('.color-wheel'), x = c.getContext('2d'), R = c.width / 2; return [30, 90, 150, 210, 270, 330].filter((d) => x.getImageData(R + R * 0.915 * Math.cos(d * Math.PI / 180), R + R * 0.915 * Math.sin(d * Math.PI / 180), 1, 1).data[3] > 200).length; });
    ok('picking a colour: the ring of hues is there', hues === 6, hues); await closeAll(p);
    // 14 (the book's map of its chapters is written two seconds after it opened whole; the second opening goes by it)
    await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('kr.visual') || '{}'); Object.assign(v, { readingMode: 'chapters', showStatusLine: true, uiMode: 'light', theme: 'night' }); localStorage.setItem('kr.visual', JSON.stringify(v)); });
    await p.reload(); await p.waitForSelector('.reader-flow p'); await p.waitForTimeout(3000);
    await cmd(p, 'toc', '.panel.open .toc-list'); await p.locator('.panel.open .toc-list button').last().click(); await p.waitForTimeout(600); await closeAll(p);
    await p.evaluate(() => { const r = document.querySelector('.reader-view .reader'); r.scrollTop = r.scrollHeight * 0.5; }); await p.waitForTimeout(2500);
    const where = () => p.evaluate((id) => new Promise((res) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => { const g = q.result.transaction('books').objectStore('books').get(id); g.onsuccess = () => res({ block: g.result.progress?.block, name: document.querySelector('.reader-view .topbar small')?.textContent, foot: document.querySelector('.read-footer .where')?.textContent }); }; }), p.ids.epub);
    const was = await where(); await p.reload(); await p.waitForFunction(() => [...document.querySelectorAll('.reader-flow p')].some((x) => x.getClientRects().length)); await p.waitForTimeout(2500);
    await p.evaluate(() => { document.querySelector('.reader-view .reader').scrollTop += 200; }); await p.waitForTimeout(2500); const now = await where();
    ok('opened again at the last chapter: the bars name it, the place is in it', was.name === 'Low Water' && now.name === 'Low Water' && now.foot === 'Low Water' && now.block >= was.block && now.block < was.block + 12, { was, now });
    const top = await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const lum = (x) => { c.clearRect(0, 0, 1, 1); c.fillStyle = x; c.fillRect(0, 0, 1, 1); const [r, g, b] = c.getImageData(0, 0, 1, 1).data; return 0.3 * r + 0.6 * g + 0.1 * b; }; const b = document.querySelector('.reader-view .topbar'); return [lum(getComputedStyle(b).backgroundColor), lum(getComputedStyle(b.querySelector('.title')).color)]; });
    ok('a dark page in a light app: the top bar\'s words stand out from it', Math.abs(top[0] - top[1]) > 90, top);
    const line = await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const lum = (...x) => { for (const f of x) { c.fillStyle = f; c.fillRect(0, 0, 1, 1); } const [r, g, b] = c.getImageData(0, 0, 1, 1).data; return 0.3 * r + 0.6 * g + 0.1 * b; }; const bg = (s) => getComputedStyle(document.querySelector(s)).backgroundColor; const page = bg('.reader-view .reader'); return [lum(page), lum(page, bg('.read-footer .bar')), lum(page, bg('.read-footer .bar i'))]; });
    ok('…and the line of how far the book is', line[1] - line[0] > 12 && line[2] - line[1] > 25, line);
    const cut = await p.evaluate(() => { document.querySelector('.read-status .rb-chapter').textContent = 'A Letter from the Harbour Master of Upper Wrothingham-on-Sea to the Keeper'; const s = document.querySelector('.read-status').getBoundingClientRect(); const it = [...document.querySelectorAll('.read-status .rb-item:not([hidden])')].map((e) => ({ id: e.className, l: e.getBoundingClientRect().left, r: e.getBoundingClientRect().right, cut: e.scrollWidth > e.clientWidth + 1 })); return { figures: it.filter((x) => x.cut && !/chapter/.test(x.id)).length, over: it.filter((a, i) => it.some((b, j) => j > i && a.l < b.r - 1 && b.l < a.r - 1)).length, out: it.filter((x) => x.l < s.left || x.r > s.right).length, n: it.length }; });
    ok('a long chapter name on the reading bar: the figures whole, nothing over another', cut.n > 3 && !cut.figures && !cut.over && !cut.out, cut);
    await p.context().close();
  }

  // 6, 7: a PDF and a recording
  {
    const p = await open('en', [await pdf(), wav()]); const kinds = Object.keys(p.ids); const pid = p.ids.pdf, aid = p.ids[kinds.find((k) => k !== 'pdf')];
    await read(p, pid, '.pdf-page canvas');
    const more = async (id) => { await p.evaluate(() => { document.querySelector('.reader-view')?.classList.remove('immersive'); [...document.querySelectorAll('.topbar > button')].pop().click(); }); await p.waitForSelector('.panel.open .more-list'); await p.waitForTimeout(300); await p.evaluate((x) => document.querySelector(`.panel.open .more-list [data-action="${x}"]`).click(), id); };
    await more('savePagesRange'); await p.waitForSelector('.sheet .chip.small'); const chips = await p.locator('.sheet .chip.small').allTextContents();
    ok('saving pages: each quick choice once, none of a single page', new Set(chips).size === chips.length && !chips.some((c) => { const m = /^(\d+)–(\d+)$/.exec(c.trim()); return m && m[1] === m[2]; }), chips); await closeAll(p);
    await p.click('.pdf-bar button[data-icon="pen"]'); await p.waitForSelector('.ink-bar:not([hidden]) .ink-color', { state: 'attached' }); const inks = await p.evaluate(() => [...document.querySelectorAll('.ink-color')].map((b) => b.getAttribute('aria-label'))); ok('the pen\'s colours are named', inks.length > 2 && !inks.some((x) => /#/.test(x)), inks);
    ok('the colour taken is the one marked', await p.evaluate(() => { const c = [...document.querySelectorAll('.ink-color')]; c[2].click(); const on = c.map((b, i) => (b.getAttribute('aria-checked') === 'true' ? i : -1)).filter((i) => i >= 0); c[0].click(); return on.length === 1 && on[0] === 2 && c[0].getAttribute('aria-checked') === 'true'; }));
    // 17 (Back in a PDF: the pen put down, the note not placed after all, the words let go — each before the book is left)
    const still = () => p.evaluate(() => ({ book: /#\/read\//.test(location.hash), pen: !!document.querySelector('.inking'), note: !!document.querySelector('.placing-note'), words: !getSelection().isCollapsed }));
    const back = async (what) => { const a = await still(); await p.keyboard.press('Escape'); await p.waitForTimeout(700); const b = await still(); ok(`PDF, Back with ${what}: only that ends, the book stays`, (a.pen || a.note || a.words) && b.book && !b.pen && !b.note && !b.words, { a, b }); if (!b.book) await read(p, pid, '.pdf-page canvas'); };
    await back('the pen on'); await more('noteOnPage'); await p.waitForTimeout(300); await back('a note to place');
    await p.waitForSelector('.textLayer span'); await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.textLayer span')); getSelection().removeAllRanges(); getSelection().addRange(r); }); await p.waitForTimeout(500); await back('words selected');

    // 11
    await p.click('.topbar [data-action="search"]'); await p.waitForSelector('.panel.open input[type=search]'); await p.fill('.panel.open input[type=search]', 'report'); await p.waitForSelector('.panel.open li.hit button'); await p.locator('.panel.open li.hit button').first().click(); await p.waitForSelector('.search-nav'); await p.waitForSelector('.textLayer .highlight');
    const mark = await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = getComputedStyle(document.querySelector('.textLayer .highlight')).backgroundColor; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; });
    ok('PDF search: marks not yellow', mark[3] > 20 && !(mark[0] > mark[2] + 40 && mark[1] > mark[2] + 40), mark);
    await closeAll(p); await p.locator('.search-nav button').last().evaluate((b) => b.click()); await p.waitForTimeout(300); ok('…and gone with the search bar', !(await p.locator('.search-nav, .textLayer .highlight').count()));
    await p.setViewportSize({ width: 360, height: 740 }); await p.waitForTimeout(700);
    const small = await p.evaluate(() => { const bar = document.querySelector('.pdf-bar'), B = bar.getBoundingClientRect(); const k = [...bar.querySelectorAll('button, input')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect()); return { side: bar.dataset.layout, n: k.length, over: k.filter((a, i) => k.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).length, out: k.filter((a) => a.left < B.left || a.right > B.right || a.top < B.top || a.bottom > B.bottom).length }; });
    ok('the page bar on a small phone: nothing over another, nothing outside it', small.n > 6 && !small.over && !small.out, small); await p.setViewportSize({ width: 412, height: 915 }); await p.waitForTimeout(500);
    await more('pdfTools'); await p.waitForSelector('.sheet .convert-target');
    await p.locator('.sheet .convert-target', { hasText: 'Merge' }).first().click(); await p.waitForSelector('.sheet .tool-row input.tool-range'); await p.waitForTimeout(500);
    const merge = await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(), i = s.querySelector('.tool-row input.tool-range'), b = [...s.querySelectorAll('.sheet-actions > .btn')].filter((x) => x.getClientRects().length); return { seen: getComputedStyle(i).backgroundColor !== getComputedStyle(i.closest('.tool-row')).backgroundColor, w: [...new Set(b.map((x) => Math.round(x.offsetWidth)))], h: b.map((x) => x.offsetHeight), all: s.offsetWidth }; });
    ok('the PDF tools: the page field seen on its row, the last buttons equal and wide', merge.seen && merge.w.length === 1 && merge.w[0] * merge.h.length > merge.all * 0.8 && merge.h.every((x) => x >= 48), merge); await closeAll(p);
    await more('customise'); await p.waitForSelector('.buttons-sheet .placed-at.places button');
    const ed = await p.evaluate(() => { const s = document.querySelector('.buttons-sheet'), b = [...s.querySelectorAll('.placed-at.places button, .placed-row .mv-up')].filter((x) => x.getClientRects().length);
      const seg = [...s.querySelectorAll('.segmented')].filter((x) => new Set([...x.children].map((c) => c.offsetTop)).size > 1).map((x) => new Set([...x.children].filter((c) => c.getAttribute('aria-pressed') !== 'true').flatMap((c) => { const k = getComputedStyle(c); return [k.borderTopLeftRadius, k.borderTopRightRadius, k.borderBottomLeftRadius, k.borderBottomRightRadius]; })).size); return { n: b.length, small: b.filter((x) => x.offsetHeight < 44 || x.offsetWidth < 44).length, seg }; });
    ok('the button editor: places and arrows a finger\'s size, corners alike', ed.n > 10 && !ed.small && ed.seg.every((x) => x === 1), ed); await closeAll(p);

    await read(p, aid, '.audio-main'); const play = p.locator('.audio-main button[aria-label="Play"]'); ok('the play button says Play', await play.count() === 1);
    await p.locator('.audio-extra .btn').nth(1).click(); await p.waitForSelector('.sheet .dest-row'); await p.waitForTimeout(400); await p.locator('.sheet .dest-row', { hasText: '15' }).click();
    const said = await p.waitForFunction(() => [...document.querySelectorAll('.toast')].map((x) => x.textContent).find((x) => /15/.test(x)), null, { timeout: 5000 }).then((h) => h.jsonValue(), () => ''); ok('the sleep timer says minutes', /15\s*min/i.test(said), said);
    await p.waitForTimeout(500); await p.locator('.audio-extra .btn').nth(1).click(); await p.waitForTimeout(500);
    const marked = await p.locator('.sheet .dest-row.on').allTextContents(); ok('…and keeps its choice marked', marked.some((x) => /15/.test(x)), marked);
    await p.context().close();
  }

  // 11b. Arabic: the audio player's controls run left to right (‹ −15 ▶ +30 ›), the search's switch ends its line.
  {
    const p = await open('ar', [await pdf(), wav()]); const aid = p.ids[Object.keys(p.ids).find((k) => k !== 'pdf')]; await read(p, aid, '.audio-main');
    const x = await p.evaluate(() => { const l = [...document.querySelectorAll('.audio-controls > *')].map((e) => Math.round(e.getBoundingClientRect().left)); const s = document.querySelector('.audio-seek'); s.value = '0'; const t = [...document.querySelectorAll('.audio-times > *')].map((e) => e.getBoundingClientRect().left); return { l, dir: getComputedStyle(s).direction, times: t[0] < t[1] }; });
    ok('Arabic: the audio player runs left to right', x.l.length > 2 && x.l.every((v, i) => !i || v > x.l[i - 1]) && x.dir === 'ltr' && x.times, x);
    await read(p, p.ids.pdf, '.pdf-page canvas'); await p.keyboard.press('/'); await p.waitForSelector('.panel.open .search-keep .switch');
    const k = await p.evaluate(() => { const b = (e) => e.getBoundingClientRect(); const r = document.querySelector('.panel.open .search-keep'); return { name: b(r.children[0]).right, sw: b(r.querySelector('.switch')).left, l: b(r).left, r: b(r).right }; });
    ok('…and the search\'s switch stands at the end of its line, after its name', Math.abs(k.sw - k.l) < 2 && Math.abs(k.name - k.r) < 2, k);
    await p.context().close();
  }

  // 12
  {
    const p = await open('ar', [await pdf()], true); await read(p, p.ids.pdf, '.pdf-page canvas'); await p.click('.topbar [data-action="toc"]'); await p.waitForSelector('.panel.open'); await p.waitForTimeout(500);
    const box = (s) => p.evaluate((x) => { const r = document.querySelector(x).getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; }, s); const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
    const bar = await box('.pdf-bar'), side = await box('.panel.open'); ok('a computer: the page bar clear of the open side panel', apart(bar, side) && bar.l >= 0 && bar.r <= 1440, { bar, side });
    // (Its search beside the page: the bar from one hit to the next is seen.)
    await p.evaluate(() => [...document.querySelectorAll('.panel.open .panel-head .icon-btn')].pop().click()); await p.waitForTimeout(400); await p.click('.topbar [data-action="search"]'); await p.fill('.panel.open input[type=search]', 'report'); await p.waitForSelector('.panel.open li.hit button'); await p.locator('.panel.open li.hit button').first().click(); await p.waitForSelector('.search-nav', { state: 'attached' }); await p.waitForTimeout(600);
    ok('…the search beside the page: the bar from hit to hit is seen', await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.search-nav')); return s.opacity === '1' && s.visibility === 'visible' && !!document.querySelector('.panel.open.docked'); })); await p.locator('.search-nav button').last().evaluate((b) => b.click());
    await p.evaluate(() => [...document.querySelectorAll('.panel.open .panel-head .icon-btn')].pop().click()); await p.waitForTimeout(400);
    await p.evaluate(() => { [...document.querySelectorAll('.topbar > button')].pop().click(); }); await p.waitForSelector('.panel.open .more-list'); await p.waitForTimeout(300); await p.evaluate(() => (document.querySelector('.panel.open .more-list [data-action="pageStrip"]') ?? document.querySelector('[data-action="pageStrip"]')).click()); await p.waitForSelector('.pdf-strip:not([hidden])'); await p.waitForTimeout(600);
    const strip = await box('.pdf-strip'), at = await box('.pdf-bar'); ok('…and of the strip of pages', apart(strip, at), { strip, at });
    await p.context().close();
  }

  // 10
  {
    const p = await open('en', []); await p.evaluate(() => { location.hash = '#/settings'; }); const b = p.locator('.settings-body button', { hasText: 'Open the notebook' }); await b.waitFor({ state: 'attached' }); await b.evaluate((x) => x.click()); await p.waitForSelector('.sheet .vocab-list');
    ok('an empty notebook: nothing to search, export or clear', !(await p.locator('.sheet .tool-bar, .sheet .sheet-actions').evaluateAll((x) => x.some((e) => e.getClientRects().length))));
    await p.context().close();
  }

  ok('no page errors', !errors.length, errors); await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// node tests/seriesshelf.cjs: the volumes of a series on the shelf (src/series.ts in src/views/library.ts): volumes whose
// titles differ in their marks, the first with no number, and one named only inside its EPUB stand in one card; «Look for
// volumes inside the books» finds those added before the reader kept that; a book taken out of its series stays out.
// Screenshots in KR_SHOTS when given (KR_LANG: their language).
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist'); const JSZip = require(path.resolve(__dirname, '../node_modules/jszip'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); if (!c) fails++; };
async function epub(name, title, meta = '') {
  const z = new JSZip(); z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('c.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body><p>${title}</p></body></html>`);
  z.file('c.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${name}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language>${meta}</metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>`);
  return { name: `${name}.epub`, mimeType: 'application/epub+zip', buffer: await z.generateAsync({ type: 'nodebuffer' }) };
}
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function cbz(name, info) { const z = new JSZip(); z.file('01.png', PIXEL); z.file('02.png', PIXEL); if (info) z.file('ComicInfo.xml', `\uFEFF<?xml version="1.0"?><ComicInfo>${info}</ComicInfo>`, { compression: 'DEFLATE' }); return { name: `${name}.cbz`, mimeType: 'application/vnd.comicbook+zip', buffer: await z.generateAsync({ type: 'nodebuffer' }) }; }
const calibre = (s, n) => `<meta name="calibre:series" content="${s}"/><meta name="calibre:series_index" content="${n}"/>`;
const coll = (s, n) => `<meta property="belongs-to-collection" id="k">${s}</meta><meta refines="#k" property="collection-type">series</meta><meta refines="#k" property="group-position">${n}</meta>`;
(async () => {
  await new Promise((r) => server.listen(0, r)); const lang = process.env.KR_LANG || 'en'; const shots = process.env.KR_SHOTS;
  const files = [await epub('a1', 'شرح ابن عقيل'), await epub('a2', 'شرح ابن عقيل - المجلد الثاني'), await epub('a3', 'شرح ابن عقيل مج٣'), await epub('a12', 'شرح ابن عقيل الجزء الثاني عشر'),
    await epub('o1', 'Overlord, Vol. 1 (light novel)'), await epub('o2', 'Overlord Vol. 2 [Kobo]'), await epub('o3', 'Overlord 3 The Bloody Valkyrie'),
    await epub('w1', 'The Eye of the World', calibre('The Wheel of Time', '1.0')), await epub('w2', 'The Great Hunt', coll('The Wheel of Time', 2)), await epub('x', 'Learning Python'),
    await cbz('scan-0041', '<Series>Blame!</Series><Number>1</Number><Volume>1997</Volume><Writer>Nihei</Writer><Manga>No</Manga>'), await cbz('scan-0077', '<Series>Blame!</Series><Volume>2</Volume><Manga>YesAndRightToLeft</Manga>')];
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, locale: 'en', serviceWorkers: 'block' })).newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(10000);
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.evaluate((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }, lang); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('.library-view input[type=file]', files);
  const idb = (js) => p.evaluate(`new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const d = r.result; const tx = d.transaction('books', 'readwrite'); const s = tx.objectStore('books'); const q = s.getAll(); let out; q.onsuccess = () => { out = (${js})(q.result); for (const x of q.result) s.put(x); }; tx.oncomplete = () => { d.close(); res(out); }; }; })`);
  for (let i = 0; i < 80 && await idb('(l) => l.length') < files.length; i++) await p.waitForTimeout(250);
  const shelf = () => p.evaluate(() => ({ groups: Object.fromEntries([...document.querySelectorAll('.series-card')].map((e) => [e.dataset.series, e.querySelector('.badge.count').textContent])), alone: [...document.querySelectorAll('.book-card:not(.series-card) .bt')].map((e) => e.textContent) }));
  const n = (s, k) => Number((s.groups[k] ?? '0').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))); const reload = async () => { await p.reload(); await p.waitForSelector('.book-card'); await p.waitForTimeout(500); };
  await reload(); const s1 = await shelf();
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `seriesshelf-${lang}.png`) }); }
  ok('Arabic marks of every kind, and the first volume with no number: one card of 4', n(s1, 'شرح ابن عقيل') === 4, s1);
  ok('brackets after the number, a subtitle after it: one card of 3', n(s1, 'overlord') === 3, s1);
  ok('named inside the EPUB (Calibre\'s mark, EPUB 3\'s collection): one card of 2', n(s1, 'the wheel of time') === 2, s1);
  ok('named inside a comic (ComicInfo.xml): one card of 2', n(s1, 'blame') === 2, s1);
  const comics = await idb('(l) => l.filter((x) => x.format === "cbz").sort((a, b) => a.title < b.title ? -1 : 1).map((x) => [x.author ?? null, x.series?.index, x.prefs?.comicMode ?? 0, x.pageCount])');
  ok('its number (not the year), writer, and a direction only where it is not the usual one', JSON.stringify(comics) === '[["Nihei",1,1,2],[null,2,0,2]]', comics);
  ok('a book of no series stands alone', s1.alone.join() === 'Learning Python', s1.alone);

  await idb('(l) => { for (const x of l) if (/World|Hunt|scan/.test(x.title)) delete x.series; }'); await reload();
  ok('(added before that was kept: alone)', !n(await shelf(), 'the wheel of time') && !n(await shelf(), 'blame'));
  await p.click('.filter-btn'); await p.click('.lib-sheet-tabs button:last-child'); await p.waitForSelector('.find-volumes');
  if (shots) { await p.locator('.find-volumes').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(shots, `findvolumes-${lang}.png`) }); }
  await p.click('.find-volumes'); await p.waitForFunction(() => !document.querySelector('.find-volumes')?.disabled); await p.waitForTimeout(500);
  ok('«Look for volumes inside the books» finds them', n(await shelf(), 'the wheel of time') === 2 && n(await shelf(), 'blame') === 2, await shelf());

  await idb('(l) => { for (const x of l) if (x.title === "Overlord Vol. 2 [Kobo]") x.series = { name: "" }; }'); await reload(); const s4 = await shelf();
  ok('a book taken out of its series stays out', n(s4, 'overlord') === 2 && s4.alone.includes('Overlord Vol. 2 [Kobo]'), s4);
  await p.click('.series-card[data-series="overlord"]'); await p.waitForTimeout(400); const inside = await p.$$eval('.book-card .bt', (l) => l.map((e) => e.textContent));
  ok('the series opens with its volumes in order', inside.join('|') === 'Overlord, Vol. 1 (light novel)|Overlord 3 The Bloody Valkyrie', inside);
  ok('no page errors', !errors.length, errors); await b.close(); server.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

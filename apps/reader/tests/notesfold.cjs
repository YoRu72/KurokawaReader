// node tests/notesfold.cjs <book.epub>: Bookmarks & notes — each book's entries start folded; the head opens
// them (and folds them again); the book itself opened by the button beside it.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = path.resolve(process.env.KR_DIST || path.resolve(__dirname, '../dist')); const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
(async () => {
  await new Promise((r) => server.listen(5462, r));
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 420, height: 860 }, locale: 'en' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://localhost:5462/'); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [path.resolve(process.argv[2])]); await p.waitForSelector('.book-card', { timeout: 60000 }); await p.waitForTimeout(800);
  await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const tx = r.result.transaction('books', 'readwrite'); const st = tx.objectStore('books'); const q = st.getAll(); q.onsuccess = () => { const bk = q.result[0]; bk.bookmarks = [{ id: 'b1', label: 'Chapter one', cfi: '', createdAt: Date.now() }, { id: 'b2', label: 'Chapter two', cfi: '', createdAt: Date.now() }]; st.put(bk); tx.oncomplete = res; }; }; }));
  await p.reload(); await p.waitForSelector('.library-view'); await p.evaluate(() => { location.hash = '#/notes'; }); await p.waitForSelector('.notes-book');
  const vis = () => p.evaluate(() => [...document.querySelectorAll('.notes-book .plain-list li')].filter((x) => x.offsetParent).length);
  ok('the entries start folded', (await vis()) === 0 && !!(await p.$('.notes-book.folded')));
  await p.click('.notes-head'); await p.waitForTimeout(200);
  ok('the head opens them', (await vis()) === 2 && (await p.getAttribute('.notes-head', 'aria-expanded')) === 'true');
  await p.screenshot({ path: path.join(process.env.OUT || '/tmp', 'notesfold.png') });
  await p.click('.notes-head'); await p.waitForTimeout(200);
  ok('…and folds them again', (await vis()) === 0);
  await p.click('.notes-head-row > .icon-btn'); await p.waitForTimeout(800);
  ok('the button beside it opens the book', /#\/read\//.test(await p.evaluate(() => location.hash)));
  // Highlights with no note, words in any order.
  await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.library-view'); await p.waitForTimeout(500);
  await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const tx = r.result.transaction('books', 'readwrite'); const st = tx.objectStore('books'); const q = st.getAll(); q.onsuccess = () => { const bk = q.result[0]; bk.bookmarks = []; bk.pins = []; bk.highlights = [{ id: 'h1', text: 'the lantern hung low', color: 'blue', createdAt: 1 }, { id: 'h2', text: 'قال سيبويه في المسألة', note: 'راجع كتاب سيبويه في هذا', color: 'blue', createdAt: 2 }]; st.put(bk); }; tx.oncomplete = res; }; }));
  await p.reload(); await p.waitForSelector('.library-view'); await p.evaluate(() => { location.hash = '#/notes'; }); await p.waitForSelector('.notes-book');
  const rows = () => p.evaluate(() => [...document.querySelectorAll('.notes-book .plain-list li')].filter((x) => x.offsetParent).map((x) => ({ text: x.textContent, marks: [...x.querySelectorAll('mark')].map((m) => m.textContent), del: !!x.querySelector('.del') })));
  const find = async (q) => { await p.fill('.ns-search', q); await p.waitForTimeout(350); return rows(); };
  await p.click('.notes-head'); await p.waitForTimeout(200); let l = await rows(); ok('not searching: the noted ones alone, as before', l.length === 1 && /راجع/.test(l[0].text));
  l = await find('lantern'); ok('a highlight with no note: found by its words, marked, with nothing to delete a note', l.length === 1 && l[0].marks.join() === 'lantern' && !l[0].del);
  l = await find('سيبويه كتاب'); ok('the words of a note in another order: found, each marked', l.length === 1 && l[0].marks.includes('كتاب') && l[0].marks.includes('سيبويه'));
  l = await find('سيبويه lantern'); ok('words that are in no one entry: none', l.length === 0);
  await p.fill('.ns-search', ''); await p.waitForTimeout(300); await p.evaluate(() => [...document.querySelectorAll('.notes-view .folder-chips .chip')].find((c) => c.textContent === 'Highlights')?.click()); await p.waitForTimeout(200);
  if (await p.$('.notes-book.folded')) await p.click('.notes-head'); l = await rows(); ok('the chip «Highlights»: with a note and without', l.length === 2);
  await p.evaluate(() => document.querySelector('.ns-bare button')?.click()); await p.waitForTimeout(800); ok('… a tap opens the book there', /#\/read\//.test(await p.evaluate(() => location.hash)));
  // The word notebook and the history: found without the hamza and the marks.
  await p.evaluate(() => { localStorage.setItem('kr.lang', 'ar'); localStorage.setItem('kr.vocab', JSON.stringify([{ w: 'أُسْلُوب', ctx: 'هذا أسلوبٌ حسن', at: 1 }, { w: 'إمام', ctx: 'الإمام', at: 2 }])); location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.library-view');
  await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('.settings-view, .view input[type=search]'); await p.waitForTimeout(500);
  const set = async (q) => { await p.fill('.view input[type=search]', q); await p.waitForTimeout(300); return p.evaluate(() => [...document.querySelectorAll('section.card')].filter((c) => !c.hidden).length); };
  ok('the settings: a word typed without its hamza finds the same', (await set('الإضاءة')) === (await set('الاضاءه')) && (await set('ألوان')) > 0 && (await set('ألوان')) === (await set('الوان')));
  await p.fill('.view input[type=search]', ''); await p.evaluate(() => { const b = [...document.querySelectorAll('.view button')].find((x) => x.textContent.trim() === 'فتح الدفتر'); b?.click(); });
  const nb = await p.waitForSelector('.vocab-sheet .track-search', { timeout: 4000 }).catch(() => null);
  if (nb) { await p.fill('.vocab-sheet .track-search', 'اسلوب'); await p.waitForTimeout(200); } ok('the word notebook: «اسلوب» finds «أُسْلُوب»', !!nb && (await p.$$eval('.vocab-row .vocab-word', (e) => e.map((x) => x.textContent))).join() === 'أُسْلُوب');
  console.log(fails ? `${fails} FAILED` : 'all passed', 'errors', errors);
  await b.close(); server.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

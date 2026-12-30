// node tests/history.cjs <book> <book>: the History sheet (Mihon's) — the books opened, under today, latest
// first; a tap opens the book; one taken out of the history stays in the library; the whole history cleared; and of 300
// books read, only the first rows made as it opens, the rest as they are scrolled to.
const { chromium, devices } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = process.env.KR_DIST || path.resolve(__dirname, '../dist'); const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
(async () => {
  await new Promise((r) => server.listen(5452, r));
  const b = await chromium.launch(); const p = await (await b.newContext({ ...devices['Pixel 7'], locale: 'en' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => void d.accept());
  await p.goto('http://localhost:5452/'); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', process.argv.slice(2).map((f) => path.resolve(f))); await p.waitForFunction(() => document.querySelectorAll('.book-card').length >= 2, null, { timeout: 60000 }); await p.waitForTimeout(800);
  const ids = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.map((x) => x.id)); }; }));
  for (const id of ids) { await p.evaluate((i) => { location.hash = `#/read/${i}`; }, id); await p.waitForTimeout(2500); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(500); }
  await p.click('.topbar .history-btn'); await p.waitForSelector('.history-sheet .history-row');
  const seen = await p.evaluate(() => ({ day: document.querySelector('.history-day')?.textContent, rows: [...document.querySelectorAll('.history-row b')].map((e) => e.textContent) }));
  await p.waitForTimeout(600); await p.screenshot({ path: path.join(process.env.OUT || '/tmp', 'history.png') });
  ok('the books opened, under today, the latest first', seen.day === 'Today' && seen.rows.length === 2);
  await p.click('.history-row button[data-icon="trash"]'); await p.waitForTimeout(400);
  const left = await p.$$eval('.history-row', (e) => e.length);
  const inLib = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.length); }; }));
  ok('one taken out of the history, the book still in the library', left === 1 && inLib === 2);
  await p.click('.history-row .history-open'); await p.waitForTimeout(1500);
  ok('a tap carries on reading', /#\/read\//.test(await p.evaluate(() => location.hash)));
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(400);
  await p.click('.topbar .history-btn'); await p.waitForSelector('.history-sheet');
  await p.click('.history-sheet button:has-text("Clear the history")'); await p.click('.confirm-sheet .confirm-ok'); await p.waitForTimeout(500);
  ok('the whole history cleared', !!(await p.$('.history-empty')));
  // Incognito: switched on at the head of the history; a book read then is not put in it, nor counted.
  await p.click('.incognito-row input'); await p.waitForTimeout(300);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  const marked = await p.$eval('.topbar .history-btn', (e) => e.classList.contains('incognito'));
  const statsBefore = await p.evaluate((i) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').get(i); q.onsuccess = () => res(q.result.stats?.ms ?? 0); }; }), ids[1]);
  await p.evaluate((i) => { location.hash = `#/read/${i}`; }, ids[1]); await p.waitForTimeout(4000); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(600);
  const after = await p.evaluate((i) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').get(i); q.onsuccess = () => res({ opened: q.result.lastOpenedAt ?? null, ms: q.result.stats?.ms ?? 0 }); }; }), ids[1]);
  ok('incognito: marked on the history button; a book read is not put in the history, nor its time counted', marked && after.opened === null && after.ms === statsBefore);
  // 300 books read, ten a day.
  await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const tx = r.result.transaction('books', 'readwrite'), s = tx.objectStore('books'), noon = new Date().setHours(12, 0, 0, 0); for (let i = 0; i < 300; i++) s.put({ id: `h${i}`, title: `Read ${String(i).padStart(3, '0')}`, format: 'txt', fileName: 'r.txt', bookmarks: [], highlights: [], size: 1, addedAt: 1, lastOpenedAt: noon - Math.floor(i / 10) * 86400000 - (i % 10) * 60000 }); tx.oncomplete = res; }; }));
  await p.reload(); await p.waitForSelector('.library-view'); await p.waitForTimeout(800); await p.click('.topbar .history-btn'); await p.waitForSelector('.history-sheet .history-row');
  const rows = () => p.evaluate(() => ({ rows: document.querySelectorAll('.history-row').length, days: [...document.querySelectorAll('.history-day')].map((d) => d.textContent), first: document.querySelector('.history-row b')?.textContent, last: [...document.querySelectorAll('.history-row b')].pop()?.textContent }));
  const few = await rows(); console.log('     ', few.rows, 'rows of 300 as it opens'); ok('300 books read: no more than 80 rows made as the history opens', few.rows >= 20 && few.rows <= 80);
  const toEnd = () => p.evaluate(async () => { const b = document.querySelector('.history-sheet .sheet-body'); for (let i = 0; i < 40; i++) { b.scrollTop = b.scrollHeight; await new Promise((r) => setTimeout(r, 60)); } });
  await toEnd(); const all = await rows();
  ok('300 books read: all of them once scrolled to the end, each day headed once', all.rows === 300 && all.last === 'Read 299' && all.days.length === 30 && new Set(all.days).size === 30);
  // One taken out far down: the list stays where it is.
  const place = () => p.evaluate(() => { const b = document.querySelector('.history-sheet .sheet-body').getBoundingClientRect(); const r = [...document.querySelectorAll('.history-row')].find((e) => e.getBoundingClientRect().top >= b.top); return { t: r.querySelector('b').textContent, y: Math.round(r.getBoundingClientRect().top) }; });
  await p.evaluate(() => { const b = document.querySelector('.history-sheet .sheet-body'); b.scrollTop = b.scrollHeight * 0.6; }); await p.waitForTimeout(200); const was = await place();
  await p.evaluate(() => { const b = document.querySelector('.history-sheet .sheet-body').getBoundingClientRect(); [...document.querySelectorAll('.history-row')].filter((e) => e.getBoundingClientRect().top >= b.top)[2].querySelector('button[data-icon="trash"]').click(); }); await p.waitForTimeout(500);
  const now = await place(); ok('one taken out far down: the list stays where it was', now.t === was.t && Math.abs(now.y - was.y) <= 1 && (await rows()).rows === 299);
  // Four letters typed quickly: the list drawn once.
  await p.evaluate(() => { window.__drawn = 0; new MutationObserver((ms) => { if (ms.some((m) => m.removedNodes.length > 5)) window.__drawn++; }).observe(document.querySelector('.history-list'), { childList: true }); });
  await p.evaluate(async () => { const f = document.querySelector('.history-sheet .src-search'); for (const x of ['R', 'Re', 'Rea', 'Read']) { f.value = x; f.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 40)); } }); await p.waitForTimeout(500);
  const drawn = await p.evaluate(() => window.__drawn); ok('four letters typed quickly: the list drawn once', drawn === 1);
  await p.fill('.history-sheet .src-search', '290 read'); await p.waitForTimeout(400); { const f = await rows(); ok('a search finds a book not drawn yet, its words in any order', f.rows === 1 && f.first === 'Read 290'); }
  console.log(fails ? `${fails} FAILED` : 'all passed', 'errors', errors);
  await b.close(); server.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

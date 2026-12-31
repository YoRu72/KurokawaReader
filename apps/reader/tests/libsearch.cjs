// node tests/libsearch.cjs: the search across books (src/booksearch.ts, src/ui/librarysearch.ts, src/textmatch.ts) — what it
// finds, and where a tap on a result lands: the very words, in their chapter, marked — or that chapter's start, and a word
// about it. Arabic hamza, punctuation and footnotes between words, whole words with joined particles, all the words near
// each other, ruby, a Shamela book by volume and page, a scan that has no text. (The books are made here: no fixtures.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-libsearch-'));

async function makeEpub(name, title, lang, chapters) {
  const JSZip = require('jszip'); const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  chapters.forEach(([t, body], i) => z.file(`O/c${i + 1}.xhtml`, `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}"${lang === 'ar' ? ' dir="rtl"' : ''}><head><title>${t}</title></head><body><h1>${t}</h1>${body}</body></html>`));
  z.file('O/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Nav</title></head><body><nav epub:type="toc"><ol>${chapters.map(([t], i) => `<li><a href="c${i + 1}.xhtml">${t}</a></li>`).join('')}</ol></nav></body></html>`);
  z.file('O/c.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">kr-libsearch-${name}</dc:identifier><dc:title>${title}</dc:title><dc:language>${lang}</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters.map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`);
  const file = path.join(TMP, `${name}.epub`); fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer' })); return file;
}
const P = (s) => `<p>${s}</p>`; const fill = (n) => Array.from({ length: n }, (_, i) => P(`سطر للحشو رقم ${i + 1} ليس فيه شيءٌ يذكر.`)).join('');
async function makePdfs() {
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  let d = await PDFDocument.create(); const font = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) { const pg = d.addPage([420, 595]); for (let k = 0; k < 12; k++) pg.drawText(`Page ${i}, line ${k + 1}: words that say little and fill the page.`, { x: 40, y: 540 - k * 20, size: 11, font }); if (i === 2) { pg.drawText('Of all of them this one was extraordi-', { x: 40, y: 200, size: 11, font }); pg.drawText('narily rare in those days.', { x: 40, y: 184, size: 11, font }); } }
  const a = path.join(TMP, 'hyphen.pdf'); d.setTitle('Broken Lines'); fs.writeFileSync(a, await d.save());
  d = await PDFDocument.create(); for (let i = 0; i < 4; i++) d.addPage([420, 595]).drawRectangle({ x: 60, y: 60, width: 300, height: 460 }); d.setTitle('Scanned Pages');
  const b = path.join(TMP, 'scan.pdf'); fs.writeFileSync(b, await d.save()); return [a, b];
}
/** A Shamela book of six pages in two volumes, its file holding `have` of them. */
const shamela = (have) => ({ v: 1, id: 77, title: 'المغني في الاختبار', author: 'مؤلف', authorId: 1, meta: [{ label: 'الكتاب', value: 'المغني في الاختبار' }], pages: 6, volumes: [], toc: [{ title: 'باب الطهارة', page: 1, level: 0 }, { title: 'باب الصلاة', page: 4, level: 0 }], content: Object.fromEntries(have.map((n) => [n, { p: String(n < 4 ? 10 + n : 40 + n), part: n < 4 ? '1' : '2', html: `<div class="kr-para">متن الصفحة ${['', 'الأولى قبل سمرقند', 'الثانية وفيها بخارى', 'الثالثة آخرها غزنة', 'الرابعة أولها ترمذ', 'الخامسة ونيسابور', 'السادسة وخوارزم'][n]}</div>` }])) });

const putShamela = (p, have) => p.evaluate(async ([info]) => {
  const file = new File([JSON.stringify(info)], 'mughni.shamela.json', { type: 'application/x-kurokawa-shamela+json' });
  const d = await new Promise((r) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => r(q.result); });
  await new Promise((r) => { const tx = d.transaction(['books', 'files'], 'readwrite'); tx.objectStore('books').put({ id: 'sh1', title: info.title, author: info.author, language: 'ar', format: 'shamela', fileName: file.name, mime: file.type, size: file.size, addedAt: Date.now(), pageCount: info.pages, bookmarks: [], highlights: [], remote: { source: 'shamela', id: '77', online: true } }); tx.objectStore('files').put(file, 'sh1'); tx.oncomplete = r; });
  d.close();
}, [shamela(have)]);

const home = async (p) => { await p.evaluate(() => { sessionStorage.removeItem('kr.searchReturn'); location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.library-view'); await p.waitForTimeout(500); };
/** Search the library afresh; what the sheet says, and its books with their results. */
async function search(p, q, o = {}) {
  await p.evaluate((o) => localStorage.setItem('kr.libsearch', JSON.stringify({ mode: o.mode ?? 'phrase', wholeWord: !!o.whole, exact: !!o.exact, formats: [], noFormats: [], tags: [], noTags: [], recent: [] })), o);
  if (await p.$('.libsearch-sheet') || !(await p.$('.library-view'))) await home(p);
  await p.evaluate(() => document.querySelector('.library-tools .tool-btn[data-icon="search"]').click()); await p.waitForSelector('.libsearch-sheet .ls-input');
  return again(p, q);
}
async function again(p, q) {
  await p.fill('.ls-input', q); await p.evaluate(() => document.querySelector('.ls-go.primary').click());
  await p.waitForFunction(() => !document.querySelector('.ls-go.primary').hidden, null, { timeout: 60000 });
  return p.evaluate(() => ({ status: document.querySelector('.ls-status').textContent, tip: [...document.querySelectorAll('.ls-skipped li')].map((x) => x.textContent).join(' · '), groups: [...document.querySelectorAll('.ls-group')].map((g) => ({ title: g.querySelector('.ls-title b').textContent, n: Number(g.querySelector('.ls-count').textContent.replace('+', '')), hits: [...g.querySelectorAll('.ls-hit')].map((x) => ({ where: x.querySelector('.ls-where').textContent, match: x.querySelector('mark').textContent, ctx: x.querySelector('.ls-ctx').textContent })) })) }));
}
/** Tap the k-th result of the first book: what is marked, in which chapter or page, whether it is in view, what was said. */
async function tap(p, k = 0) {
  await p.evaluate(async (k) => { const g = document.querySelector('.ls-group'); if (!g) return; while (g.querySelectorAll('.ls-hit').length <= k && !g.querySelector('.ls-more').hidden) g.querySelector('.ls-more').click(); g.querySelectorAll('.ls-hit')[k].click(); }, k);
  await p.waitForFunction(() => CSS.highlights.get('kr-search-current')?.size || document.querySelector('.textLayer .highlight') || [...document.querySelectorAll('.toast')].some((t) => /أول الفصل/.test(t.textContent)), null, { timeout: 8000 }).catch(() => undefined);
  await p.waitForTimeout(700);
  return p.evaluate(() => {
    const said = [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|');
    const r = [...(CSS.highlights.get('kr-search-current') ?? [])][0];
    if (r) { const b = r.getBoundingClientRect(); const ch = r.startContainer.parentElement.closest('.kr-chapter'); const pre = document.createRange(); pre.setStart(r.startContainer, Math.max(0, r.startOffset - 3)); pre.setEnd(r.startContainer, r.startOffset); const f = r.cloneContents(); f.querySelectorAll('rt').forEach((e) => e.remove()); return { text: f.textContent.replace(/\s+/g, ' '), pre: pre.toString(), chapter: [...ch.parentElement.querySelectorAll(':scope > .kr-chapter')].indexOf(ch) + 1, inView: b.height > 0 && b.top >= 0 && b.bottom <= innerHeight, said }; }
    const m = [...document.querySelectorAll('.textLayer .highlight')]; if (m.length) return { text: m.map((e) => e.textContent.trim()).join(' '), page: Number(m[0].closest('.pdf-page').dataset.page), said };
    const top = [...document.querySelectorAll('.kr-content > .kr-chapter')].findIndex((c) => { const b = c.getBoundingClientRect(); return b.top < innerHeight / 2 && b.bottom > innerHeight / 2; }) + 1; return { text: null, top, said };
  });
}

// ---- the search as it is used: the sheet, the library's own field, the bar over the book, the way back
/** A PDF of sixty pages, «needle» on the 50th; the test holds its pages' text back. */
async function longPdf() {
  const { PDFDocument, StandardFonts } = require('pdf-lib'); const d = await PDFDocument.create(); const font = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 60; i++) d.addPage([400, 560]).drawText(`page ${i} has ${i === 50 ? 'a needle' : 'nothing'} in it`, { x: 30, y: 300, size: 14, font });
  d.setTitle('Sixty Pages'); const f = path.join(TMP, 'sixty.pdf'); fs.writeFileSync(f, await d.save()); return f;
}
const textsOf = (p) => p.evaluate(async () => { const d = await new Promise((r) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => r(q.result); }); const s = d.transaction('texts').objectStore('texts'); const [k, v] = await Promise.all([s.getAllKeys(), s.getAll()].map((q) => new Promise((r) => { q.onsuccess = () => r(q.result); }))); d.close(); return Object.fromEntries(k.map((x, i) => [x, { key: v[i].key, n: (v[i].units ?? []).length }])); });
const setBooks = (p, times) => p.evaluate(async (times) => { const d = await new Promise((r) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => r(q.result); }); await new Promise((r) => { const tx = d.transaction('books', 'readwrite'), s = tx.objectStore('books'), q = s.getAll(); q.onsuccess = () => { for (const b of q.result) { const t = Object.entries(times).find(([k]) => b.title.includes(k)); if (t) s.put({ ...b, lastOpenedAt: t[1] }); } }; tx.oncomplete = r; }); d.close(); }, times);
const openSheet = async (p) => { await p.evaluate(() => document.querySelector('.library-tools .tool-btn[data-icon="search"]').click()); await p.waitForSelector('.libsearch-sheet .ls-input'); };
const finished = (p) => p.waitForFunction(() => document.querySelector('.libsearch-sheet .ls-go.primary') && !document.querySelector('.ls-go.primary').hidden && document.querySelector('.ls-status').textContent, null, { timeout: 60000 });
const titles = (p) => p.$$eval('.ls-group .ls-title b', (e) => e.map((x) => x.textContent));
async function inUse(br, port, errors) {
  const tale = (n, title, extra = '') => makeEpub(n, title, 'ar', [['الفصل الأول', fill(20) + P('وكان عند العنقاء عشٌّ عظيم.') + extra + fill(6)], ['الفصل الثاني', fill(12) + P('ثم طارت العنقاء إلى الجبل.') + fill(30)]]);
  const files = [await tale('t1', 'حكاية أولى'), await tale('t2', 'قصة العنقاء'), await tale('t3', 'حكاية ثالثة', P('ولا أحد يعرف سرّ الغول القديم.'))];
  const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, locale: 'ar', serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('kr.test.noIdle')) window.requestIdleCallback = () => 0;
    window.__asked = []; const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) { if (!m || m.action !== 'GetTextContent') return post.call(this, m, ...rest); window.__asked.push(m.data.pageIndex); setTimeout(() => post.call(this, m, ...rest), 60); };
  });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/`);
  await p.evaluate(() => { localStorage.setItem('kr.lang', 'ar'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); sessionStorage.setItem('kr.test.noIdle', '1'); });
  await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('.library-view input[type=file]', files); await p.waitForFunction(() => document.querySelectorAll('.book-card').length >= 3, null, { timeout: 60000 }); await p.waitForTimeout(500);

  // the order: the books read already first; of them a title with the words, then the last opened
  let r = await search(p, 'العنقاء'); await setBooks(p, { أولى: 5000, العنقاء: 1000, ثالثة: 9000 }); await home(p);
  r = await search(p, 'العنقاء'); let want = ['قصة العنقاء', 'حكاية ثالثة', 'حكاية أولى'];
  ok('results: the title that has the words, then the last opened', JSON.stringify(r.groups.map((g) => g.title)) === JSON.stringify(want), r.groups.map((g) => g.title));
  await setBooks(p, { ثالثة: 1, أولى: 99000 }); // (as if another had been read meanwhile)
  await p.evaluate(() => document.querySelectorAll('.ls-group')[1].querySelector('.ls-hit').click()); await p.waitForSelector('.reader-flow .kr-content', { timeout: 30000 });

  // the bar over the book: this result's place among the book's, and on to the next
  const bar = await p.waitForSelector('.search-nav', { timeout: 8000 }).then(() => p.$eval('.search-nav-text', (e) => e.textContent), () => '');
  ok('a result opened from the library: the bar with its place, «1 / 2»', /^[1١] \/ [2٢] · .*الأول/.test(bar), bar);
  const seen = () => p.evaluate(() => { const c = [...(CSS.highlights.get('kr-search-current') ?? [])][0], b = document.querySelector('.search-nav')?.getBoundingClientRect(); if (!c || !b) return null; const r = c.getBoundingClientRect(); const over = [...document.querySelectorAll('.jump-back, .reader-view .topbar, .reader-view .topbar button, .bottombar')].filter((e) => { const x = e.getBoundingClientRect(), s = getComputedStyle(e); return x.width && s.opacity !== '0' && s.visibility !== 'hidden' && x.top < b.bottom && x.bottom > b.top && x.left < b.right && x.right > b.left; }).map((e) => e.className); return { ch: [...document.querySelectorAll('.kr-content > .kr-chapter')].indexOf(c.startContainer.parentElement.closest('.kr-chapter')) + 1, clear: r.top > b.bottom || r.bottom < b.top, inView: r.top > 0 && r.bottom < innerHeight, over }; });
  if (bar) {
    await p.tap('.search-nav button[data-icon="chevronDown"]'); await p.waitForTimeout(900); let m = await seen();
    ok('… its arrow goes to the next one, not under the bar', m && m.ch === 2 && m.clear && m.inView, m);
    ok('… and the bar lies over no other bar or button', m && !m.over.length, m);
    await p.tap('.search-nav button[data-icon="search"]'); await p.waitForSelector('.panel.open .hit');
    ok('… its search opens with the words, the list, this one marked in it', (await p.inputValue('.panel.open input[type=search]')) === 'العنقاء' && (await p.$$('.panel.open .hit')).length === 2 && await p.evaluate(() => document.querySelectorAll('.panel.open .hit')[1].classList.contains('current')));
    await p.tap('.panel.open .panel-head > button[data-icon="close"]'); await p.waitForTimeout(300);
    await p.tap('.search-nav button[data-icon="close"]'); await p.waitForTimeout(200); ok('… closed: gone, and the marks with it', !(await p.$('.search-nav')) && await p.evaluate(() => !CSS.highlights.get('kr-search-current')?.size));
  } else for (const x of ['the next', 'the bar', 'the list', 'closed']) ok(`… ${x}`, false);
  await p.evaluate(() => history.back()); await p.waitForSelector('.libsearch-sheet', { timeout: 8000 }); await finished(p).catch(() => {});
  ok('back: the books in the order they had', JSON.stringify(await titles(p)) === JSON.stringify(want), await titles(p));

  // the phone: the results in sight
  await p.evaluate(() => localStorage.setItem('kr.libsearch', JSON.stringify({ mode: 'phrase', wholeWord: true, exact: false, formats: ['epub'], noFormats: [], tags: [], noTags: [], recent: Array.from({ length: 12 }, (_, i) => `كلمة سابقة ${i + 1}`) }))); await home(p);
  await openSheet(p); await p.tap('.ls-input'); await p.fill('.ls-input', 'سطر للحشو'); await p.keyboard.press('Enter'); await finished(p); await p.waitForTimeout(500);
  const seenRows = await p.evaluate(() => ({ typing: document.activeElement === document.querySelector('.ls-input'), whole: [...document.querySelectorAll('.ls-hit')].filter((e) => { const b = e.getBoundingClientRect(); return b.height && b.top >= document.querySelector('.ls-bar').getBoundingClientRect().bottom && b.bottom <= innerHeight; }).length, head: document.querySelector('.ls-filters > summary').textContent }));
  ok('on a phone: the keyboard put away, four results and more in sight', !seenRows.typing && seenRows.whole >= 4, seenRows);
  ok('… the filters in force said on their closed head', /كلمات كاملة|كلمة كاملة|الكلم/.test(seenRows.head) && /EPUB/.test(seenRows.head), seenRows.head);

  // closed by a slip, opened again
  await p.evaluate(() => { const b = document.querySelector('.libsearch-sheet .sheet-body'); b.scrollTop = 300; }); await p.waitForTimeout(200);
  const at = await p.$eval('.libsearch-sheet .sheet-body', (e) => e.scrollTop);
  await p.evaluate(() => document.querySelector('.libsearch-sheet [data-icon="close"]').click()); await p.waitForSelector('.libsearch-sheet', { state: 'detached' });
  await openSheet(p); await p.waitForTimeout(1200);
  const back = await p.evaluate(() => ({ q: document.querySelector('.ls-input').value, n: document.querySelectorAll('.ls-group').length, at: document.querySelector('.libsearch-sheet .sheet-body').scrollTop }));
  ok('closed and opened again: the words, the results and the place are there', back.q === 'سطر للحشو' && back.n === 3 && at > 50 && Math.abs(back.at - at) < 4, { back, at });
  await p.evaluate(() => localStorage.setItem('kr.libsearch', '{}')); await home(p);
  await openSheet(p); r = await again(p, 'الجبل طارت'); ok('several words, none found as a phrase: a button to look for all of them', !r.groups.length && !!(await p.$('.ls-all')), r);
  if (await p.$('.ls-all')) { await p.tap('.ls-all'); await finished(p); await p.waitForTimeout(300); } ok('… which finds them', (await titles(p)).length === 3);

  // the library's field
  await home(p); const field = '.library-tools input[type=search]';
  const cards = () => p.$$eval('.library-view .book-card', (e) => e.filter((x) => x.offsetParent).length);
  await p.fill(field, 'العنقاء، قصة'); await p.waitForTimeout(500); ok('the library\'s field: punctuation between the words does not matter', (await cards()) === 1);
  await p.fill(field, 'العنكاء'); await p.waitForTimeout(700); let ways = await p.$$eval('.library-view .empty button', (e) => e.map((x) => x.textContent));
  ok('one letter off: the word meant is offered', ways.includes('العنقاء'), ways);
  if (ways.includes('العنقاء')) { await p.evaluate(() => [...document.querySelectorAll('.library-view .empty button')].find((x) => x.textContent === 'العنقاء').click()); await p.waitForTimeout(500); } ok('… and a tap on it finds the book', (await cards()) === 1);
  if (!(await cards())) { await p.fill(field, 'العنقاء'); await p.waitForTimeout(500); }
  await p.tap('.library-view .book-card'); await p.waitForFunction(() => /^#\/(book|read)\//.test(location.hash) && !document.querySelector('.library-view')); await p.waitForTimeout(800); await p.evaluate(() => history.back()); await p.waitForSelector('.library-view'); await p.waitForTimeout(600);
  ok('back from the book found: the words are still in the field, the list as it was', (await p.inputValue(field)) === 'العنقاء' && (await cards()) === 1, [await p.inputValue(field), await cards()]);
  await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('kr.visual') ?? '{}'); localStorage.setItem('kr.visual', JSON.stringify({ ...v, formatFilter: ['pdf'] })); }); await home(p);
  await p.fill(field, 'العنقاء'); await p.waitForTimeout(700); ways = await p.$$eval('.library-view .empty button', (e) => e.map((x) => x.textContent));
  ok('hidden by a filter: how many there are without it', ways.some((x) => /تصفية.*كتاب/.test(x)), ways);
  if (ways.length) { await p.evaluate(() => [...document.querySelectorAll('.library-view .empty button')].find((x) => /تصفية/.test(x.textContent)).click()); await p.waitForTimeout(600); } ok('… and a tap shows them', (await cards()) === 1);
  await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('kr.visual') ?? '{}'); localStorage.setItem('kr.visual', JSON.stringify({ ...v, formatFilter: [] })); }); await home(p);
  await p.fill(field, 'سرّ الغول'); await p.waitForTimeout(700); const inside = await p.evaluate(() => { const b = [...document.querySelectorAll('.library-view .empty button')].find((x) => /الغول/.test(x.textContent)); b?.click(); return !!b; });
  if (inside) { await p.waitForSelector('.libsearch-sheet'); await finished(p); } ok('in no title: the same words looked for inside the books', inside && JSON.stringify(await titles(p)) === JSON.stringify(['حكاية ثالثة']));

  // from a book: its words looked for in all the books, and back to it
  await home(p); await p.evaluate(() => [...document.querySelectorAll('.library-view .book-card')].find((x) => /أولى/.test(x.textContent)).click()); await p.waitForFunction(() => /^#\/(book|read)\//.test(location.hash)); await p.evaluate(() => { location.hash = location.hash.replace('book', 'read'); }); await p.waitForSelector('.reader-flow .kr-content', { timeout: 30000 }); await p.waitForTimeout(800); const from = await p.evaluate(() => location.hash);
  await p.evaluate(() => { const e = [...document.querySelectorAll('.reader-flow p')].find((x) => x.textContent.includes('عشٌّ')), n = e.firstChild, i = n.data.indexOf('العنقاء'); e.scrollIntoView({ block: 'center' }); const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + 7); const s = getSelection(); s.removeAllRanges(); s.addRange(g); });
  await p.waitForSelector('.sel-toolbar button', { timeout: 6000 }); await p.evaluate(() => [...document.querySelectorAll('.sel-toolbar button')].find((x) => /المزيد/.test(x.textContent + x.title + x.getAttribute('aria-label'))).click()); await p.waitForSelector('.sheet .plain-list');
  const mine = await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet .plain-list button')].find((x) => /في كتبي/.test(x.textContent)); b?.click(); return !!b; });
  if (mine) { await p.waitForSelector('.libsearch-sheet', { timeout: 8000 }); await finished(p); } ok('words selected in a book, «search in my books»: found in the three', mine && (await titles(p)).length === 3);
  if (mine) { await p.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3 }))); await p.waitForTimeout(500); ok('… back: the search closed', !(await p.$('.libsearch-sheet')) && !/read/.test(await p.evaluate(() => location.hash))); await p.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3 }))); await p.waitForTimeout(900); }
  ok('… and back again: the book', mine && (await p.evaluate(() => location.hash)) === from, await p.evaluate(() => location.hash));

  // a long book being read: a new search, the sheet closed
  await home(p); await p.setInputFiles('.library-view input[type=file]', [await longPdf()]); await p.waitForSelector('.sheet .btn.primary, .sheet-actions button', { timeout: 15000 }).then((e) => e.click()).catch(() => {}); await p.waitForFunction(() => document.querySelectorAll('.book-card').length >= 4, null, { timeout: 60000 }); await p.waitForTimeout(500);
  await openSheet(p); await p.fill('.ls-input', 'needle'); await p.keyboard.press('Enter'); await p.waitForFunction(() => window.__asked.length > 6, null, { timeout: 20000 });
  await p.fill('.ls-input', 'nothing'); await p.keyboard.press('Enter');
  let lost = 0; for (let i = 0; i < 120; i++) { const x = await p.evaluate(() => ({ stop: !document.querySelector('.ls-go:not(.primary)')?.hidden, found: !!document.querySelector('.ls-group') })); if (x.found) break; if (!x.stop) lost++; await p.waitForTimeout(50); }
  await finished(p); ok('a second search while the first reads a book: its «Stop» stays till it is done', lost === 0 && (await titles(p)).join() === 'Sixty Pages', { lost });
  await p.evaluate(async () => { const d = await new Promise((r) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => r(q.result); }); await new Promise((r) => { const tx = d.transaction('texts', 'readwrite'); tx.objectStore('texts').clear(); tx.oncomplete = r; }); d.close(); localStorage.setItem('kr.libsearch', '{}'); }); await home(p);
  await openSheet(p); await p.fill('.ls-input', 'needle'); await p.keyboard.press('Enter'); await p.waitForFunction(() => window.__asked.length > 12, null, { timeout: 20000 });
  await p.evaluate(() => document.querySelector('.libsearch-sheet [data-icon="close"]').click()); await p.waitForTimeout(500); const n1 = await p.evaluate(() => window.__asked.length); await p.waitForTimeout(1200); const n2 = await p.evaluate(() => window.__asked.length);
  ok('the sheet closed: the book is read no further', n2 === n1 && n1 < 40, { n1, n2 });
  const part = Object.values(await textsOf(p)).map((x) => x.n); ok('… what was read of it is kept', part.some((n) => n >= 8 && n < 60), part);
  await p.evaluate(() => { window.__asked = []; }); await openSheet(p); await p.waitForTimeout(400); ok('… opened again: the words are there, nothing read unasked', (await p.inputValue('.ls-input')) === 'needle' && (await p.evaluate(() => window.__asked.length)) === 0);
  await p.keyboard.press('Enter'); await p.evaluate(() => document.querySelector('.ls-go.primary:not([hidden])')?.click()); await finished(p); const asked = await p.evaluate(() => window.__asked);
  ok('… and the search goes on from there', (await titles(p)).join() === 'Sixty Pages' && Math.min(...asked) >= 8, asked.slice(0, 5));
  // the books kept come first
  await p.evaluate(async () => { const d = await new Promise((r) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => r(q.result); }); const bk = await new Promise((r) => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result.find((x) => /قصة العنقاء/.test(x.title))); }); await new Promise((r) => { const tx = d.transaction('texts', 'readwrite'), s = tx.objectStore('texts'); s.delete(bk.id); const q = s.get('#kept'); q.onsuccess = () => { if (q.result) s.put({ ...q.result, units: q.result.units.filter((u) => u.label !== bk.id) }, '#kept'); }; tx.oncomplete = r; }); d.close(); }); await home(p);
  r = await search(p, 'العنقاء'); ok('a book not read yet comes after those that were', r.groups.length === 3 && r.groups[2].title === 'قصة العنقاء', r.groups.map((g) => g.title));

  // the library left alone: a book not read yet is read — not while the reader is at something
  await p.evaluate(async () => { sessionStorage.removeItem('kr.test.noIdle'); const d = await new Promise((r) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => r(q.result); }); await new Promise((r) => { const tx = d.transaction('texts', 'readwrite'); tx.objectStore('texts').clear(); tx.oncomplete = r; }); d.close(); }); await home(p);
  for (let i = 0; i < 14; i++) { await p.mouse.move(200, 400); await p.evaluate(() => window.dispatchEvent(new Event('scroll'))); await p.waitForTimeout(1000); }
  const busy = Object.keys(await textsOf(p)).length; let left = 0; for (let i = 0; i < 40 && left < 4; i++) { await p.waitForTimeout(1000); left = Object.entries(await textsOf(p)).filter(([k, v]) => !k.startsWith('#') && !k.includes(':') && !/part/.test(v.key)).length; }
  ok('the library left alone: its books read for searching, none while it is touched', busy === 0 && left === 4, { busy, left });
  await ctx.close();
}

/** A result far down its book, words of one piece with signs inside them, a long chapter's name in the bar, the text laid out afresh. */
async function onward(br, port, errors) {
  const files = [
    await makeEpub('far', 'كتاب الأقوال', 'ar', [...Array.from({ length: 6 }, (_, i) => [`باب ${i + 1}`, P('قال كذا وكذا في هذا.').repeat(120)]), ['الباب 7: في ذكر ما جرى للشيخ مع أهل المدينة وما كان منهم ومنه من بعد', fill(3) + P('قال صاحب المعجم الفريد كلامًا.') + P('المعجم كبير والمعجم صغير.') + fill(20)]]),
    await makeEpub('fa', 'کتاب فارسی', 'fa', [['یک', P('او هر روز به مدرسه می\u200cرود و درس می\u200cخواند.') + P('An ex\u00adtra\u00ador\u00addi\u00adnary day.') + fill(20)]]),
    await makeEpub('cat', 'Whole Words', 'en', [['One, of what befell the traveller upon the long road to the city', P('Concatenate the cats, scatter.').repeat(20) + P('A cat sat here.') + fill(20)], ['Two', P('Another cat came.') + fill(30)]]),
  ];
  const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, locale: 'ar', serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'ar'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('.library-view input[type=file]', files); await p.waitForFunction(() => document.querySelectorAll('.book-card').length >= 3, null, { timeout: 60000 }); await p.waitForTimeout(500);
  const at = () => p.evaluate(() => { const r = [...(CSS.highlights.get('kr-search-current') ?? [])][0], c = r?.startContainer.parentElement.closest('.kr-chapter'); return { bar: (document.querySelector('.search-nav-text')?.textContent ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), ch: c ? [...c.parentElement.querySelectorAll(':scope > .kr-chapter')].indexOf(c) + 1 : 0, around: r ? r.startContainer.data.slice(Math.max(0, r.startOffset - 3), r.endOffset) : '' }; });
  const go = async (icon) => { await p.evaluate((i) => document.querySelector(`.search-nav button[data-icon="${i}"]`).click(), icon); await p.waitForTimeout(1200); return at(); };

  await search(p, 'قال المعجم', { mode: 'all' }); await tap(p); await p.waitForFunction(() => document.querySelector('.search-nav-text'), null, { timeout: 8000 }).catch(() => {}); let m = await at();
  ok('a result after 720 others: its true place in the book', /^721 \/ 721 /.test(m.bar) && m.ch === 7, m);
  // (The bar's name is cut at its end, whichever way it reads, and the count stands before it: to its right in Arabic's interface.)
  const cutName = () => p.evaluate(() => { const e = document.querySelector('.search-nav-text'), w = document.createTreeWalker(e.lastElementChild, NodeFilter.SHOW_TEXT); let n = w.nextNode(); while (n.data.trim().length < 5) n = w.nextNode(); const box = e.getBoundingClientRect(), g = document.createRange(); g.setStart(n, 0); g.setEnd(n, 5); const r = g.getBoundingClientRect(); g.selectNodeContents(n); const c = e.querySelector('b').getBoundingClientRect(); return { cut: g.getBoundingClientRect().width > box.width - c.width, begins: r.left >= box.left - 1 && r.right <= box.right + 1, count: c.left >= r.right - 1 && c.right <= box.right + 1, name: n.data.slice(0, 5) }; });
  let name = await cutName(); ok('… the chapter\'s long name in the bar begins at its beginning, after the count', name.cut && name.begins && name.count, name);
  m = await go('chevronUp'); ok('… the one before it is the one before', /^720 \//.test(m.bar) && m.ch === 6, m);
  m = await go('chevronDown'); m = await go('chevronDown'); ok('… and after the last comes the first', /^1 \//.test(m.bar) && m.ch === 1, m);

  const pick = async (word) => {
    await home(p); await p.evaluate(() => [...document.querySelectorAll('.library-view .book-card')].find((x) => /فارسی/.test(x.textContent)).click()); await p.waitForFunction(() => /^#\/(book|read)\//.test(location.hash)); await p.evaluate(() => { location.hash = location.hash.replace('book', 'read'); }); await p.waitForSelector('.reader-flow .kr-content', { timeout: 30000 }); await p.waitForTimeout(800);
    await p.evaluate((w) => { const e = [...document.querySelectorAll('.reader-flow p')].find((x) => x.textContent.includes(w)), n = e.firstChild, i = n.data.indexOf(w); e.scrollIntoView({ block: 'center' }); const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + w.length); const s = getSelection(); s.removeAllRanges(); s.addRange(g); }, word);
    await p.waitForSelector('.sel-toolbar button', { timeout: 6000 }); await p.evaluate(() => [...document.querySelectorAll('.sel-toolbar button')].find((x) => /المزيد/.test(x.textContent + x.title + x.getAttribute('aria-label'))).click()); await p.waitForSelector('.sheet .plain-list');
    await p.evaluate(() => [...document.querySelectorAll('.sheet .plain-list button')].find((x) => /في كتبي/.test(x.textContent)).click()); await p.waitForSelector('.libsearch-sheet', { timeout: 8000 }); await finished(p); return [await p.inputValue('.ls-input'), (await titles(p)).join()];
  };
  let got = await pick('می\u200cرود'); ok('«search in my books» on a word with a zero-width non-joiner in it: found', got[0] === 'می\u200cرود' && got[1] === 'کتاب فارسی', got);
  got = await pick('ex\u00adtra\u00ador\u00addi\u00adnary'); ok('… and on one with soft hyphens in it', got[0] === 'extraordinary' && got[1] === 'کتاب فارسی', got);

  await search(p, 'cat', { whole: true }); await tap(p); m = await at(); const first = m.bar; name = await cutName(); ok('a long English name in the Arabic interface: its beginning is there too', name.cut && name.begins && name.count, name);
  await p.evaluate(() => document.querySelector('.reader-view').dispatchEvent(new CustomEvent('kr-rerender', { bubbles: true }))); await p.waitForTimeout(1500); m = await go('chevronDown');
  ok('whole words, the text laid out afresh: the arrow still goes by whole words', /^1 \/ 2 /.test(first) && /^2 \/ 2 /.test(m.bar) && m.ch === 2 && m.around === 'er cat', { first, m });
  await ctx.close();
}

(async () => {
  const files = [
    await makeEpub('ar', 'كتاب التجارب', 'ar', [
      ['الباب الأول', fill(30) + P('ثم استحال الأمر الى غيره.') + P('المُزْنَ حالَ مَصابِهِ دون السُّرى، وكل ذلك في الليل.') + fill(4) + P('كما قال من قبل، وفيما مضى من المال.') + P('شَرِبَ ماءً باردا.')],
      ['الباب الثاني', fill(25) + P('اشترى الزعفران من السوق.') + P('وفي الدار خنفشار يابس.') + fill(3) + P('هذا آخر سطر فيه زمهرير') + P('قلقلة أول السطر الذي يليه.') + '<div class="verse"><span>البيداء تعرفني</span><span>والسيف والرمح</span></div>' + fill(20)],
      ['الباب الثالث', P('المعلم يعلمهم. ').repeat(600) + P('وهذا عِلْمٌ نافع لمن طلبه.')],
      ['الباب الرابع', P('قال كذا. ').repeat(250) + fill(12) + P('ثم قال سيبويه في المسألة الزنبورية ما هو مشهور.') + fill(3)],
      ['الباب الخامس', P('هو المسئول عن الناس.') + P('وهو المسؤول عنهم.') + P('في العروس والدروس.') + P('وقال الشافعي(١): إن المسألة مشهورة.') + P('الجاحظ [٤٦/ب] ومن معه.') + P('عن ابي الهيجا في كتابه.') + P('بلغ ٣٫٥٪ عام كذا.') + P('ذَٰلِكَ ٱلۡكِتَٰبُ لَا رَيۡبَۛ فِيهِۛ') + P('والكتاب وبكتابهم، لا الكتابة.')],
    ]),
    await makeEpub('ja', 'ルビの本', 'ja', [['一', P('窓の外では雨が降り続いていた。').repeat(20) + P('<ruby>彼女<rt>かのじょ</rt></ruby>は<ruby>静<rt>しず</rt></ruby>かに<ruby>扉<rt>とびら</rt></ruby>を開けた。') + P('猫が鳴いた。')]]),
    ...await makePdfs(),
  ];
  await new Promise((r) => server.listen(0, r)); const port = server.address().port;
  const br = await chromium.launch(); const errors = [];
  const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, locale: 'ar', serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => void d.dismiss());
  await p.goto(`http://127.0.0.1:${port}/`);
  await p.evaluate(() => { localStorage.setItem('kr.lang', 'ar'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); });
  await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('.library-view input[type=file]', files);
  await p.waitForFunction((n) => document.querySelectorAll('.book-card').length >= n, files.length, { timeout: 60000 }); await p.waitForTimeout(500);
  const flatHits = (r) => r.groups.flatMap((g) => g.hits);
  let r;

  // ---- what is found
  r = await search(p, 'ماء'); ok('«ماء» is found where there is a hamza, not in every «ما»', r.groups.length === 1 && r.groups[0].n === 1 && r.groups[0].hits[0].match === 'ماءً', r);
  r = await again(p, 'مسؤول'); ok('«مسؤول» finds «مسئول» too', r.groups[0]?.n === 2, r);
  r = await again(p, 'رءوس'); ok('«رءوس», in no book: looked for loosely then, as before', r.groups[0]?.n === 2 && flatHits(r)[0].match === 'روس', r);
  r = await again(p, 'أبي الهيجاء'); ok('a book printed without the hamza: found all the same', r.groups[0]?.n === 1, r);
  r = await again(p, 'وقال الشافعي إن المسألة'); ok('a phrase over a colon and a footnote\'s number', r.groups[0]?.n === 1 && flatHits(r)[0].match === 'وقال الشافعي(١): إن المسألة', r);
  r = await again(p, 'الجاحظ ومن معه'); ok('… and over «[٤٦/ب]»', r.groups[0]?.n === 1, r);
  r = await again(p, 'ذلك الكتاب لا ريب'); ok('a verse in the Quran\'s script', r.groups[0]?.n === 1, r);
  r = await again(p, '3.5%'); ok('«3.5%» finds «٣٫٥٪»', r.groups[0]?.n === 1, r);
  r = await again(p, '彼女は静かに'); ok('Japanese under its readings: found, the readings out of the excerpt', r.groups[0]?.n === 1 && !/かのじょ|しず|とびら/.test(flatHits(r)[0].ctx), r);
  r = await again(p, 'かのじょ'); ok('… and the reading alone is not the text', !r.groups.length, r);
  r = await again(p, '猫'); ok('one kanji is a word', r.groups[0]?.n === 1 && flatHits(r)[0].match === '猫', r);
  r = await again(p, 'م'); ok('one letter: refused, and the results of before are not left under it', /حرفين/.test(r.status) && !r.groups.length, r);
  r = await again(p, 'غضنفر'); ok('none: said so, and the scan counted as not searched', /لا/.test(r.status) && /لم يُبحث في كتاب واحد/.test(r.status) && /Scanned Pages.*مصوّرة/.test(r.tip), r);
  r = await search(p, 'كتاب', { whole: true }); ok('whole words: with what is joined to them, not «الكتابة»', JSON.stringify(flatHits(r).map((x) => x.match)) === JSON.stringify(['كتابه', 'والكتاب', 'وبكتابهم']), r);
  r = await search(p, 'قال الزنبورية', { mode: 'all' }); ok('all the words: the one passage that has them near each other', r.groups[0]?.n === 1 && /سيبويه/.test(flatHits(r)[0].ctx) && /الزنبورية/.test(flatHits(r)[0].match), r);
  r = await again(p, 'خنفشار زمهرير'); ok('… in one chapter but far apart: that chapter, once', r.groups[0]?.n === 1, r);

  // ---- where a tap lands
  r = await search(p, 'الزعفران خنفشار', { mode: 'all' }); let m = await tap(p); ok('all words, in two paragraphs: lands on the word, in its chapter', m.text === 'الزعفران' && m.chapter === 2 && m.inView, m);
  r = await search(p, 'زمهرير قلقلة'); m = await tap(p); ok('a phrase over two paragraphs: marked over both', m.text === 'زمهريرقلقلة' && m.chapter === 2 && m.inView, m);
  r = await search(p, 'تعرفني والسيف'); m = await tap(p); ok('… over the halves of a verse', m.text === 'تعرفنيوالسيف' && m.chapter === 2, m);
  r = await search(p, 'حال', { whole: true }); m = await tap(p); ok('a whole word: that word, not «استحال»', r.groups[0]?.n === 1 && m.text === 'حالَ' && !/ست/.test(m.pre) && m.chapter === 1 && m.inView, { r, m });
  r = await search(p, 'علم', { whole: true }); m = await tap(p); ok('a whole word after 600 looser matches', r.groups[0]?.n === 1 && /^عِلْمٌ?$/.test(m.text ?? '') && m.chapter === 3 && m.inView, { r, m });
  r = await search(p, 'ماء'); m = await tap(p); ok('«ماء»: the word itself', m.text === 'ماءً' && m.chapter === 1 && m.inView, m);
  r = await search(p, 'extraordinarily'); m = await tap(p); ok('a word broken at a PDF\'s line end: marked', /extraordi-.*narily/.test(m.text ?? '') && m.page === 2, m);
  { const nav = await p.$eval('.search-nav-text', (e) => e.textContent).catch(() => ''); ok('… and in a PDF too the bar over it, with its place', /^[1١] \/ [1١] · /.test(nav), nav); }
  r = await search(p, 'خنفشار');
  await p.evaluate(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'kr.searchJump') v = JSON.stringify({ ...JSON.parse(v), match: 'كلمة ليست هناك' }); return s.call(this, k, v); }; });
  m = await tap(p); ok('the words no longer there: the chapter\'s start, and said so', m.text === null && m.top === 2 && /أول الفصل/.test(m.said), m);

  // ---- a Shamela book
  await putShamela(p, [1, 2, 4]); await home(p);
  r = await search(p, 'بخارى'); ok('a Shamela book is searched: the result with its chapter, volume and page', r.groups[0]?.n === 1 && /باب الطهارة/.test(flatHits(r)[0].where) && /[1١]\/[12١٢]{2}/.test(flatHits(r)[0].where) && !/\[/.test(flatHits(r)[0].ctx), r);
  ok('… and the pages not on the device are counted', /(3|٣) صفحات/.test(r.status), r.status);
  m = await tap(p); ok('… opened at the words', m.text === 'بخارى' && m.chapter === 1 && m.inView, m);
  await p.evaluate(() => { document.dispatchEvent(new CustomEvent('kr:command', { detail: 'search' })); }); await p.waitForSelector('.panel.open input[type=search]'); await p.fill('.panel.open input[type=search]', 'نيسابور'); await p.waitForTimeout(1200);
  const note = await p.evaluate(() => { const e = document.querySelector('.search-missing'); return e && !e.hidden ? e.textContent : ''; });
  ok('the open book says so too, with a button to fetch them', /صفحات/.test(note) && !!(await p.$('.search-missing button')), note);
  await home(p); r = await search(p, 'الرابعة'); ok('… the second volume\'s page', /[2٢]\/(44|٤٤)/.test(flatHits(r)[0]?.where ?? ''), r);
  await putShamela(p, [1, 2, 3, 4, 5]); await home(p); r = await search(p, 'نيسابور'); ok('more of it fetched: the new pages are searched', r.groups[0]?.n === 1 && /صفحة واحدة/.test(r.status), r);

  await inUse(br, port, errors);
  await onward(br, port, errors);
  ok('no page errors', !errors.length, errors);
  await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

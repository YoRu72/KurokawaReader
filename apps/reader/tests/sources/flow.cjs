// The sources, end to end against tests/sources/server.cjs: the hub; archive.org browsed (shelf, search, tag,
// filter), a book's page and a file fetched into the library; Shamela's categories, a category's list, a
// book's page with its contents, reading it online (pages arriving as scrolled), fetching it whole, the
// catalogue of titles and a title search; a work in parts fetched merged and as a series; the format marks;
// the whole library as a shelf; a page split at the chapters starting on it; the back button returning to
// the view a book was opened from. node tests/sources/flow.cjs <dir with alice-in-wonderland.epub>
const { chromium, devices } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process');
// (The pictures go to the temp folder, not into the repository.)
const SHOTDIR = require('path').join(require('os').tmpdir(), 'kr-sources-shots'); require('fs').mkdirSync(SHOTDIR, { recursive: true });
const DIST = path.resolve(__dirname, '../../dist'); const BOOKS = path.resolve(process.argv[2] || '.');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
(async () => {
  await new Promise((r) => server.listen(5402, r));
  const mock = spawn('node', [path.join(__dirname, 'server.cjs'), '5401', BOOKS], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 600));
  const browser = await chromium.launch(); const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'en' }); const page = await ctx.newPage();
  // (The placement asked for a volume — into the library, tagged, or to the device alone — answered «into the library» by a hand of the test's.)
  await page.addInitScript(() => { setInterval(() => { const b = [...document.querySelectorAll('.sheet .tag-pick')].map((p) => p.closest('.sheet')?.querySelector('.sheet-actions .btn.primary')).find(Boolean); if (b) b.click(); }, 150); });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  const ok = (name, cond) => console.log((cond ? 'ok  ' : 'FAIL'), name);
  const base = 'http://localhost:5402/';
  try {
    await page.goto(base); await page.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.shamela.base', 'http://localhost:5401'); localStorage.setItem('kr.archive.base', 'http://localhost:5401'); }); await page.reload(); await page.waitForSelector('.library-view');
    // The hub, from the settings.
    await page.goto(base + '#/settings'); await page.waitForSelector('.settings-view, .view');
    // (A couple of sections opened on the way down, so the Sources button sits below the first screen.)
    for (const name of ['Appearance', 'Reader']) await page.click(`section.card h3:has-text("${name}")`).catch(() => undefined);
    await page.click('section.card h3:has-text("Browse")'); await page.waitForTimeout(300);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.settings-body .btn')].find((x) => x.textContent.trim() === 'Browse'); b.scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(300);
    ok('the settings scrolled to the Sources section', await page.evaluate(() => document.querySelector('.settings-body').scrollTop > 200));
    await page.click('.settings-body .btn:text-is("Browse")'); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    ok('hub lists both sources', (await page.$$('.source-card')).length === 2);
    // Back from the sources: the settings as they were left — the Sources section open, scrolled where it was.
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForSelector('.settings-body', { timeout: 15000 }); await page.waitForTimeout(600);
    const settingsBack = await page.evaluate(() => { const card = [...document.querySelectorAll('section.card')].find((c) => /Browse/.test(c.querySelector('h3')?.textContent || '')); const r = card?.querySelector('button')?.getBoundingClientRect(); return { hash: location.hash, open: card && !card.classList.contains('collapsed'), visible: !!r && r.top >= 0 && r.bottom <= window.innerHeight }; });
    ok('back from the sources: the settings, the Sources section still open and in view', settingsBack.hash === '#/settings' && settingsBack.open && settingsBack.visible);
    if (!(settingsBack.hash === '#/settings' && settingsBack.open && settingsBack.visible)) console.log('  settings:', JSON.stringify(settingsBack));
    await page.click('.settings-body .btn:text-is("Browse")'); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTDIR, 'hub.png') });
    // archive.org: the default shelf.
    await page.click('.source-card >> nth=0 >> .source-head'); await page.waitForSelector('.src-grid .src-card', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('archive shelf shows books (lending-only left out)', (await page.$$('.src-grid .src-card')).length === 4);
    ok('tags offered from results', (await page.$$('.src-tags .chip')).length >= 1);
    // The format marks: EPUB where it is, "EPUB (not available)" in red where it is not, the other formats after.
    const marks = await page.evaluate(() => [...document.querySelectorAll('.src-card')].map((c) => [...c.querySelectorAll('.src-fmt')].map((m) => (m.classList.contains('missing') ? '-' : '+') + m.textContent).join(' ')));
    ok('cards mark the formats (EPUB present or not available, in red)', marks.length === 4 && marks.filter((m) => /^\+EPUB \+PDF$/.test(m)).length === 1 && marks.filter((m) => /^-EPUB \(not available\) \+PDF$/.test(m)).length === 2 && marks.includes('+EPUB'));
    if (marks.length !== 4) console.log('  marks:', JSON.stringify(marks));
    await page.screenshot({ path: path.join(SHOTDIR, 'archive.png') });
    // A tag narrows.
    await page.click('.src-tags .chip:has-text("Fantasy")'); await page.waitForTimeout(800);
    ok('tag narrows to two', (await page.$$('.src-grid .src-card')).length === 2);
    // Search.
    await page.fill('.src-search', 'Adab'); await page.press('.src-search', 'Enter'); await page.waitForTimeout(800);
    ok('search finds the Arabic book', await page.evaluate(() => /مقامات/.test(document.querySelector('.src-grid')?.textContent || '')));
    // The book: files, fetch.
    await page.click('.src-grid .src-card'); await page.waitForSelector('.src-files .src-file', { timeout: 15000 });
    ok('details show an EPUB file', await page.evaluate(() => /EPUB/.test(document.querySelector('.src-files')?.textContent || '')));
    await page.click('.src-files .src-file'); await page.waitForSelector('.src-files .btn.primary', { timeout: 60000 });
    ok('file fetched into the library', true);
    // A work in three volumes: the parts together, with their real sizes; the derivatives left out.
    await page.goto(base + '#/sources/archive/book/history-parts-test'); await page.waitForSelector('.src-parts', { timeout: 15000 }); await page.waitForTimeout(300);
    const partsHead = await page.$eval('.src-parts-head', (e) => e.textContent);
    ok('parts offered together with the real total size', /3 parts/.test(partsHead) && /\d KB/.test(partsHead) && (await page.$$('.src-parts')).length === 1 && !(await page.$('.src-actions > .src-files > .src-file')));
    if (!/3 parts/.test(partsHead) || !/\d KB/.test(partsHead)) console.log('  parts head:', partsHead);
    ok('book page marks EPUB not available, PDF present', await page.evaluate(() => { const m = [...document.querySelectorAll('.src-actions .src-fmt')].map((x) => x.className.replace('src-fmt ', '') + ':' + x.textContent); return m.join(' ') === 'missing:EPUB (not available) ok:PDF'; }));
    await page.click('.src-parts-toggle'); await page.waitForTimeout(200);
    ok('each part on its own, with its size', (await page.$$('.src-part-list .src-file:visible')).length === 3 && /KB/.test(await page.$eval('.src-part-list .src-file small', (e) => e.textContent)));
    await page.screenshot({ path: path.join(SHOTDIR, 'archive-parts.png') });
    await page.click('.src-parts button:has-text("separate books")'); await page.waitForSelector('.src-parts .btn.primary', { timeout: 60000 });
    ok('fetched as separate books', /separate books/.test(await page.$eval('.src-parts .btn.primary', (e) => e.textContent)));
    await page.click('.src-parts button:has-text("merged")'); await page.waitForFunction(() => document.querySelectorAll('.src-parts .btn.primary').length === 2, null, { timeout: 60000 });
    await page.click('.src-parts .btn.primary:has-text("merged")'); await page.waitForSelector('.pdf-page canvas', { timeout: 60000 }); await page.waitForTimeout(500);
    ok('merged into one PDF of every volume\'s pages', (await page.$$('.pdf-page')).length === 6);
    await page.goto(base + '#/'); await page.waitForSelector('.book-card'); await page.waitForTimeout(400);
    const titles = await page.$$eval('.book-card', (cards) => cards.map((c) => c.textContent));
    // (The three volumes show as one series card — «3 volumes» — beside the merged book.)
    ok('the library holds the EPUB, the three volumes as one series, and the merged book', titles.length === 3 && titles.filter((x) => /History of Everything/.test(x)).length === 2 && titles.some((x) => /History of Everything/.test(x) && /3 volumes/.test(x)));
    if (titles.length !== 5) console.log('  titles:', JSON.stringify(titles));
    // archive.org: a file the archive names "Unknown", known by its extension; an item with no files at all.
    await page.goto(base + '#/sources/archive/book/unknown-label-test'); await page.waitForSelector('.src-files .src-file', { timeout: 15000 });
    ok('archive: a file of an unknown kind offered by its extension', /EPUB/.test(await page.$eval('.src-files', (e) => e.textContent)));
    await page.goto(base + '#/sources/archive/book/empty-item-test'); await page.waitForFunction(() => /no readable files/.test(document.body.textContent || ''), null, { timeout: 15000 }).catch(() => undefined);
    ok('archive: an item with no files says so', await page.evaluate(() => /This item has no readable files\./.test(document.body.textContent || '')));
    // Shamela: a site whose pages are not recognised says so (not an empty shelf).
    await page.evaluate(() => localStorage.setItem('kr.shamela.base', 'http://localhost:5401/broken')); await page.reload();
    await page.goto(base + '#/sources/shamela'); await page.waitForFunction(() => /changed its layout/.test(document.body.textContent || ''), null, { timeout: 15000 }).catch(() => undefined);
    ok('shamela: a page it does not recognise is said so', await page.evaluate(() => /Shamela's page could not be read/.test(document.body.textContent || '')));
    await page.evaluate(() => localStorage.setItem('kr.shamela.base', 'http://localhost:5401')); await page.reload();
    // Shamela: categories as shelves.
    await page.goto(base + '#/sources/shamela'); await page.waitForSelector('.src-shelves .chip', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('shamela categories as shelves', (await page.$$('.src-shelves .chip')).length >= 3);
    // "All": the whole library, category after category.
    await page.waitForSelector('.src-grid .src-card', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('the All shelf shows the books of every category, each once', await page.$$eval('.src-grid .src-card', (e) => e.length >= 2 && new Set(e.map((x) => x.querySelector('.src-title')?.textContent)).size === e.length) && (await page.$eval('.src-shelves .chip', (e) => e.classList.contains('on'))));
    await page.click('.src-shelves .chip >> nth=1'); await page.waitForFunction(() => document.querySelectorAll('.src-grid .src-card').length === 2 && document.querySelectorAll('.src-shelves .chip')[1].classList.contains('on'), null, { timeout: 15000 });
    ok('a category lists its books', (await page.$$('.src-grid .src-card')).length === 2);
    await page.screenshot({ path: path.join(SHOTDIR, 'shamela.png') });
    // A book's page: contents, read online.
    await page.click('.src-grid .src-card >> nth=1'); await page.waitForSelector('.src-chapters li', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('book page shows the contents', (await page.$$('.src-chapters li')).length >= 5);
    ok('book page shows pages and card', await page.evaluate(() => /pages/.test(document.querySelector('.src-chips')?.textContent || '') && /الناشر/.test(document.querySelector('.src-meta')?.textContent || '')));
    await page.screenshot({ path: path.join(SHOTDIR, 'shamela-book.png') });
    await page.click('.src-files .btn.primary'); await page.waitForSelector('.reader-scroll .kr-shamela', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('.kr-shamela .kr-page:not(.pending)').length >= 2 && !!document.querySelector('.kr-shamela .kr-page[data-page="1"]:not(.pending) .kr-page-body'), null, { timeout: 20000 });
    const shown = await page.evaluate(() => ({ pages: document.querySelectorAll('.kr-shamela .kr-page').length, loaded: document.querySelectorAll('.kr-shamela .kr-page:not(.pending)').length, first: document.querySelector('.kr-shamela .kr-page[data-page="1"]:not(.pending) .kr-page-body')?.textContent?.slice(0, 40) }));
    ok('reads online: pages arrive as scrolled', shown.pages >= 92 && shown.loaded >= 2 && /بِسم الله|بَيَان/.test(shown.first || ''));
    if (!(shown.pages >= 92 && shown.loaded >= 2)) console.log('  shown:', JSON.stringify(shown));
    await page.screenshot({ path: path.join(SHOTDIR, 'shamela-read.png') });
    // Scroll on: more pages load.
    // Reading on — the next chapters, one after another (the reader shows a chapter at a time), or scrolled to
    // the first page not here yet when it shows the whole book: the pages come as they are reached.
    const loadedNow = await page.evaluate(() => document.querySelectorAll('.kr-shamela .kr-page:not(.pending)').length);
    let more = false;
    for (let i = 0; i < 6 && !more; i++) {
      const moved = await page.evaluate(() => { const next = document.querySelector('.cn-btn.primary'); if (next) { next.click(); return 'chapter'; } const sc = document.querySelector('.reader-scroll'); const p = document.querySelector('.kr-shamela .kr-page.pending'); if (p && p.getClientRects().length) { sc.scrollTop = p.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 200; return 'scroll'; } return ''; });
      if (!moved) break;
      more = await page.waitForFunction((n) => document.querySelectorAll('.kr-shamela .kr-page:not(.pending)').length > n, loadedNow, { timeout: 4000 }).then(() => true, () => false);
    }
    ok('more pages as the book is read on', more);
    // The library shows it as online; back to the source page and fetch whole.
    await page.goto(base + '#/'); await page.waitForSelector('.book-card'); await page.waitForTimeout(400);
    ok('library badge: online book', !!(await page.$('.book-card .badge.online')));
    await page.goto(base + '#/sources/shamela/book/6388'); await page.waitForSelector('.src-files', { timeout: 15000 }); await page.waitForTimeout(500);
    await page.click('.src-files button:has-text("Fetch")'); await page.waitForFunction(() => /reads offline/.test(document.querySelector('.src-files')?.textContent || ''), null, { timeout: 120000 });
    ok('fetched whole for offline', true);
    await page.goto(base + '#/'); await page.waitForSelector('.book-card'); await page.waitForTimeout(400);
    ok('library badge gone once offline', !(await page.$('.book-card .badge.online')));
    // The catalogue of titles, and a title search without a sign-in.
    await page.goto(base + '#/sources'); await page.waitForSelector('.source-status button', { timeout: 15000 });
    await page.click('.source-status button:has-text("Fetch")'); await page.waitForFunction(() => /titles, fetched/.test(document.querySelector('.source-status')?.textContent || ''), null, { timeout: 60000 });
    ok('catalogue fetched', true);
    await page.goto(base + '#/sources/shamela?q=' + encodeURIComponent('الفقه')); await page.waitForSelector('.src-grid .src-card', { timeout: 15000 });
    ok('title search over the catalogue', (await page.$$('.src-grid .src-card')).length >= 1);
    // Text search asks for the sign-in.
    await page.evaluate(() => localStorage.setItem('kr.src.shamela.filters', JSON.stringify({ mode: 'texts' })));
    await page.goto(base + '#/sources/shamela?q=' + encodeURIComponent('الذكر') + '&v=1'); await page.waitForTimeout(1200);
    await page.waitForSelector('.src-grid .hit-row', { timeout: 15000 }).catch(() => undefined);
    const hit = await page.evaluate(() => ({ n: document.querySelectorAll('.src-grid .hit-row').length, text: document.querySelector('.src-grid .hit-row')?.textContent || '', marks: document.querySelectorAll('.src-grid .hit-row mark').length }));
    ok('text search on the site, no account: hits with the page, the author and a snippet', hit.n >= 3 && /ص 9/.test(hit.text) && /أبو حنيفة/.test(hit.text) && !/عرض المزيد/.test(hit.text) && hit.marks >= 1);
    if (!(hit.n >= 3 && /ص 5/.test(hit.text) && /أبو حنيفة/.test(hit.text))) console.log('  hit:', JSON.stringify(hit));
    await page.evaluate(() => { document.querySelector('.src-body').scrollTop = 99999; window.scrollTo(0, 99999); }); await page.waitForTimeout(1200);
    ok('every page of hits (the short pages ask for the next)', (await page.$$('.src-grid .hit-row')).length === 4);
    // Chapter titles need وصلة الشاملة: a sign-in note, not an error.
    await page.evaluate(() => localStorage.setItem('kr.src.shamela.filters', JSON.stringify({ mode: 'chapters' })));
    await page.goto(base + '#/sources/shamela?q=الإيمان&v=2'); await page.waitForTimeout(1500);
    ok('chapter-title search asks to sign in', await page.evaluate(() => /sign in/i.test(document.querySelector('.src-status')?.textContent || '')));
    // Searching inside a book, on the site.
    await page.goto(base + '#/sources/shamela/book/6388'); await page.waitForSelector('.src-book-search input', { timeout: 15000 }); await page.waitForTimeout(400);
    await page.fill('.src-book-search input', 'الإيمان'); await page.press('.src-book-search input', 'Enter'); await page.waitForTimeout(1500);
    ok('in-book search on the site finds the pages', (await page.$$('.src-hits .src-hit')).length === 2 && /mark/.test(await page.$eval('.src-hits', (e) => e.innerHTML)));
    ok('… each with its printed page, not the site\'s own number', (await page.$$eval('.src-hits .src-hit b', (e) => e.map((x) => x.textContent))).join() === 'ص 9,ص 13');
    // A page two chapters start on is cut at their titles, each piece in its chapter.
    await page.goto(base + '#/sources/shamela/book/23635'); await page.waitForSelector('.src-files .btn.primary', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('a book in volumes: its volumes from the pager, its folded contents listed', await page.evaluate(() => /2 volumes/.test(document.querySelector('.src-chips')?.textContent || '')) && (await page.$$('.src-chapters li')).length >= 2);
    await page.click('.src-files .btn.primary'); await page.waitForSelector('.reader-scroll .kr-shamela', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('.kr-shamela .kr-page[data-page="3"]:not(.pending) .kr-page-body').length >= 3, null, { timeout: 20000 });
    const split = await page.evaluate(() => [...document.querySelectorAll('.kr-shamela .kr-page[data-page="3"]')].map((p) => ({ part: p.dataset.part, hidden: p.hidden, head: (p.previousElementSibling?.matches('h3') ? p.previousElementSibling.textContent : '') , text: p.querySelector('.kr-page-body')?.textContent?.slice(0, 14) })));
    ok('a page with two chapters starting on it is cut at their titles', split.length === 3 && split.every((p) => !p.hidden) && /^بقية الكلام/.test(split[0].text) && split[1].head === 'تفسير البسملة' && /^تفسير البسملة/.test(split[1].text) && split[2].head === 'نعم الله تعالى التي لا تحصى' && /^نعم الله/.test(split[2].text));
    if (split.length !== 3) console.log('  split:', JSON.stringify(split));
    ok('the page mark once, on the first piece', (await page.$$('.kr-shamela .kr-page[data-page="3"] .kr-page-mark')).length === 1);
    // The contents reach the pieces: the entry of the second chapter on the page jumps to its own piece.
    ok('contents entries point at the chapter pieces', await page.evaluate(() => { const h3 = [...document.querySelectorAll('.kr-shamela h3')].find((x) => x.textContent === 'نعم الله تعالى التي لا تحصى'); return !!h3 && !!h3.id && h3.nextElementSibling?.dataset.part === '2'; }));
    // Back: the reader returns to the book's page, the page to the shelf, the shelf to the hub — not the library.
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForTimeout(600);
    ok('back from the reader: the book\'s page', (await page.evaluate(() => location.hash)) === '#/sources/shamela/book/23635');
    // (A fresh start on the shelf, as when the app opens on it.)
    await page.goto(base + '#/sources/shamela'); await page.reload(); await page.waitForSelector('.src-grid .src-card', { timeout: 15000 }); await page.waitForTimeout(300);
    await page.click('.src-grid .src-card'); await page.waitForSelector('.src-files .btn.primary', { timeout: 15000 }); await page.waitForTimeout(300);
    const bookHash = await page.evaluate(() => location.hash);
    await page.click('.src-files .btn.primary'); await page.waitForSelector('.reader-scroll .kr-shamela', { timeout: 20000 }); await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForTimeout(600);
    ok('shelf → book → reader → back: the book', (await page.evaluate(() => location.hash)) === bookHash && !!(await page.$('.src-files .btn.primary')));
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForTimeout(600);
    ok('… → back: the shelf, as it was', (await page.evaluate(() => location.hash)) === '#/sources/shamela' && (await page.$$('.src-grid .src-card')).length >= 2);
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForTimeout(600);
    ok('… → back: the hub', (await page.evaluate(() => location.hash)) === '#/sources' && !!(await page.$('.sources-hub')));
    // The same for a book of the library (the EPUB fetched above opens on its page): library → page → reader → back → page → back → library.
    await page.goto(base + '#/'); await page.reload(); await page.waitForSelector('.book-card'); await page.waitForTimeout(400);
    await page.click('.book-card:has-text("مقامات")'); await page.waitForSelector('.fab.book-resume', { timeout: 15000 }); await page.waitForTimeout(300);
    const epubPage = await page.evaluate(() => location.hash);
    await page.click('.fab.book-resume'); await page.waitForSelector('.reader-scroll, .reader-view', { timeout: 20000 }); await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForTimeout(600);
    ok('EPUB: back from the reader is the book\'s page', (await page.evaluate(() => location.hash)) === epubPage && /^#\/book\//.test(epubPage) && !!(await page.$('.fab.book-resume')));
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForTimeout(600);
    ok('EPUB: back from the page is the library', ['#/', '', '#'].includes(await page.evaluate(() => location.hash)) && !!(await page.$('.library-view')));
    // A web folder, added by its address from the + sheet: its listing read (Apache's table), browsed, searched, fetched from.
    await page.goto(base + '#/sources'); await page.reload(); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    await page.click('.topbar-actions button[data-icon="plus"]'); await page.waitForSelector('.sheet input[type=url]');
    await page.fill('.sheet input[type=url]', 'http://localhost:5401/library'); await page.press('.sheet input[type=url]', 'Enter');
    await page.waitForSelector('.folder-card', { timeout: 20000 }); await page.waitForTimeout(400);
    ok('a web folder added by its address (sent to its slash, read as a listing)', /library/.test(await page.$eval('.folder-card b', (e) => e.textContent)) && /localhost:5401\/library/.test(await page.$eval('.folder-card small', (e) => e.textContent)));
    await page.click('.folder-card .source-head'); await page.waitForSelector('.src-grid .src-card', { timeout: 15000 }); await page.waitForTimeout(400);
    const dirId = (await page.evaluate(() => location.hash)).replace(/^#\/sources\//, '').replace(/[?].*$/, '');
    const plain = (x) => (x || '').replace(/[⁦-⁩]/g, '').trim();
    // The root (Apache's table): the subfolders as cards, the folder's own books as rows after them — no series'
    // card over a shelf of folders (pictures and archives left out).
    const root = await page.evaluate(() => ({ head: document.querySelector('.series-head h2')?.textContent, folders: [...document.querySelectorAll('.src-card.folder .src-title')].map((e) => e.textContent), rows: [...document.querySelectorAll('.vol-row')].map((r) => `${r.querySelector('.vol-title')?.textContent}|${r.querySelector('.vol-sub')?.textContent}`) }));
    ok('the root: its two folders as cards, its two books as rows after them, no series\' card over them', root.head === undefined && root.folders.join() === 'Alpha Series,Beta' && root.rows.length === 2 && /^readme\|.*1\.5 KB/.test(plain(root.rows[0])) && /^sample\|.*1\.2 MB/.test(plain(root.rows[1])));
    if (root.rows.length !== 2 || root.head !== undefined) console.log('  root:', JSON.stringify(root));
    await page.screenshot({ path: path.join(SHOTDIR, 'folder.png') });
    // Into a subfolder (nginx's <pre> listing): a series' page, every volume with its size, its cover and contents read from the file by range.
    await page.click('.src-card.folder >> nth=0'); await page.waitForFunction(() => /Alpha Series/.test(document.querySelector('.topbar .title')?.textContent || ''), null, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('.vol-row .vol-cover img').length === 2 && document.querySelectorAll('.vol-row .vol-toc').length === 2, null, { timeout: 30000 });
    const sub = await page.evaluate(() => ({ head: document.querySelector('.series-head h2')?.textContent, cover: (document.querySelector('.series-head .series-cover img')?.getAttribute('src') || '').slice(0, 15), rows: [...document.querySelectorAll('.vol-row')].map((r) => ({ title: r.querySelector('.vol-title')?.textContent, sub: r.querySelector('.vol-sub')?.textContent, cover: (r.querySelector('.vol-cover img')?.getAttribute('src') || '').slice(0, 15), toc: r.querySelectorAll('.vol-toc-list li').length, more: r.querySelector('.vol-toc-more')?.textContent, meta: r.querySelector('.vol-meta')?.textContent })) }));
    ok('a subfolder: the series card, its volumes in order with their sizes (the zip left out)', sub.head === 'Alpha Series' && sub.rows.length === 2 && sub.rows[0].title === 'Alpha 1' && /200 KB/.test(plain(sub.rows[0].sub)) && sub.rows[1].title === 'Alpha 2' && /311 KB/.test(plain(sub.rows[1].sub)));
    const pic = (src) => /^blob:|^data:image\//.test(src);
    ok('every volume\'s cover and contents, read from the file without fetching it', sub.rows.every((r) => pic(r.cover) && r.toc >= 3) && /Show all/.test(sub.rows[0].more || '') && /Lewis Carroll/.test(sub.rows[0].meta || '') && pic(sub.cover));
    if (!sub.rows.every((r) => pic(r.cover) && r.toc >= 3)) console.log('  sub:', JSON.stringify(sub));
    // The series' cover opens on its own (Mihon's cover view); so does a volume's, on its page (read from the file).
    await page.click('.series-head .series-cover'); await page.waitForSelector('.cover-view img', { timeout: 5000 }).catch(() => {});
    const seriesView = !!(await page.$('.cover-view img'));
    if (seriesView) await page.click('.cover-view .lb-close');
    const here = await page.evaluate(() => location.hash);
    await page.click('.vol-row .vol-cover'); await page.waitForSelector('.src-head .src-cover.big img', { timeout: 15000 }).catch(() => {});
    await page.click('.src-head .src-cover.big'); await page.waitForSelector('.cover-view img', { timeout: 5000 }).catch(() => {});
    const volView = !!(await page.$('.cover-view img'));
    // (The shelf's small copy at once, then the cover at its own size, read from the file.)
    const fullH = await page.waitForFunction(() => { const i = document.querySelector('.cover-view img'); return i && i.complete && i.naturalHeight > 1000 ? i.naturalHeight : 0; }, null, { timeout: 15000 }).then((x) => x.jsonValue()).catch(() => 0);
    ok('a volume\'s cover opens at full size (1350 px, not the shelf\'s 480)', fullH === 1350);
    if (volView) await page.click('.cover-view .lb-close');
    ok('covers open on their own: the series\' and a volume\'s (read from its file)', seriesView && volView);
    await page.goBack(); await page.waitForSelector('.series-head', { timeout: 15000 }); await page.waitForTimeout(400);
    if ((await page.evaluate(() => location.hash)) !== here) console.log('  not back at', here);
    const got = await (await fetch('http://localhost:5401/__otl/ranges')).json();
    ok('… by ranges of the files (never a whole volume)', got.some((r) => /^alice-in-wonderland\.epub \d+-\d+$/.test(r)) && got.every((r) => { const [a, b] = r.split(' ')[1].split('-').map(Number); return b - a < 1024 * 1024; }));
    await page.screenshot({ path: path.join(SHOTDIR, 'folder-series.png') });
    // Back: the root folder, then the hub.
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForTimeout(600);
    ok('back from a subfolder: the folder above', (await page.evaluate(() => location.hash)) === `#/sources/${dirId}` && (await page.$$('.src-card.folder')).length === 2);
    // A search walks the folders (the Python <ul> one and the JSON one too): names matched with their folder's.
    await page.goto(base + `#/sources/${dirId}?q=` + encodeURIComponent('alpha 2')); await page.waitForSelector('.vol-row', { timeout: 20000 }); await page.waitForTimeout(400);
    ok('a search finds a volume by its folder and name', (await page.$$('.vol-row')).length === 1 && (await page.$$('.src-card')).length === 0 && /Alpha 2/.test(await page.$eval('.vol-row .vol-title', (e) => e.textContent)) && /Alpha Series/.test(await page.$eval('.vol-row .vol-sub', (e) => e.textContent)) && /1 found/.test(await page.$eval('.topbar .title', (e) => e.textContent)));
    await page.goto(base + `#/sources/${dirId}?q=deep`); await page.waitForSelector('.vol-row', { timeout: 20000 }); await page.waitForTimeout(400);
    ok('… down to a JSON listing: the folder and the file named so', (await page.$$('.src-card.folder')).length === 1 && (await page.$$('.vol-row')).length === 1 && /^deep$/.test(await page.$eval('.vol-row .vol-title', (e) => e.textContent)) && /Beta \/ Deep · 5\.9 KB/.test(plain(await page.$eval('.vol-row .vol-sub', (e) => e.textContent))));
    // A file's page (from its cover): the PDF's first page as its cover, read by range; the file with its size.
    await page.click('.vol-row .vol-cover'); await page.waitForSelector('.src-files .src-file', { timeout: 30000 }); await page.waitForTimeout(300);
    { const detail = await page.evaluate(() => JSON.stringify({ fmts: [...document.querySelectorAll('.src-actions .src-fmt')].map((x) => x.className + ':' + x.textContent), file: document.querySelector('.src-files .src-file')?.textContent, meta: document.querySelector('.src-meta')?.textContent, cover: (document.querySelector('.src-cover img')?.getAttribute('src') || '').slice(0, 30) }));
      if (!/"cover":"(blob|data)/.test(detail)) { console.log('  file page:', detail, 'cover log:', await page.evaluate(() => JSON.stringify((globalThis.krPeekLog || []).slice(-6)))); } }
    ok('a file\'s page: its kind marked, its size, its folder, its first page as the cover', await page.evaluate(() => /ok:PDF/.test([...document.querySelectorAll('.src-actions .src-fmt')].map((x) => x.className.replace('src-fmt ', '') + ':' + x.textContent).join(' ')) && /5\.9 KB/.test(document.querySelector('.src-files .src-file')?.textContent || '') && /deep\.pdf/.test(document.querySelector('.src-meta')?.textContent || '') && /^blob:|^data:image\//.test(document.querySelector('.src-cover img')?.getAttribute('src') || '')));
    await page.click('.src-files .src-file'); await page.waitForSelector('.src-files .btn.primary', { timeout: 60000 });
    await page.reload(); await page.waitForSelector('.src-files', { timeout: 30000 }); await page.waitForTimeout(800);
    ok('… once fetched, its page opens it from the library', /In your library/.test(await page.$eval('.src-files', (e) => e.textContent)));
    // The series' button: every volume not yet in the library, into a folder of the library named after it.
    await page.goto(base + `#/sources/${dirId}?shelf=Alpha%2520Series`); await page.waitForSelector('.series-head .series-all', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('the series offers all its volumes', /Download all 2 volumes/.test(await page.$eval('.series-head .series-all', (e) => e.textContent)));
    // Kept in the library without its volumes: a card that opens the series here.
    const followHash = await page.evaluate(() => location.hash);
    await page.click('.series-head .series-follow'); await page.waitForTimeout(800);
    const followed = await page.$eval('.series-head .series-follow', (e) => e.classList.contains('on'));
    await page.goto(base + '#/'); await page.waitForSelector('.library-view'); await page.waitForTimeout(800);
    const followCard = await page.$('.book-card:has-text("Alpha Series")');
    if (followCard) { await followCard.click(); await page.waitForTimeout(1500); }
    const opened = await page.evaluate(() => location.hash);
    ok('a series kept in the library without its volumes; its card opens the series on its source', followed && !!followCard && decodeURIComponent(opened) === decodeURIComponent(followHash));
    if (!(followed && followCard && decodeURIComponent(opened) === decodeURIComponent(followHash))) console.log('  follow:', followed, !!followCard, opened, followHash);
    await page.waitForSelector('.series-head .series-follow', { timeout: 15000 }); await page.click('.series-head .series-follow'); await page.waitForTimeout(600);
    ok('… and taken out again from the same button', /Add to library/.test(await page.$eval('.series-head .series-follow', (e) => e.textContent)));
    await page.click('.series-head .series-all'); await page.waitForFunction(() => /All in the library/.test(document.querySelector('.series-head .series-all')?.textContent || ''), null, { timeout: 60000 });
    ok('… fetched: every row opens its book now', (await page.$$('.vol-row .vol-actions .btn.primary')).length === 2);
    await page.goto(base + '#/'); await page.reload(); await page.waitForSelector('.book-card'); await page.waitForTimeout(400);
    const lib = await page.$$eval('.book-card .bt', (es) => es.map((e) => e.textContent));
    const chips = await page.$$eval('.folder-chips .chip', (es) => es.map((e) => e.textContent));
    ok('the library holds the PDF (by its own title); the volumes as one series card, no folder made for them', lib.includes('Sample Report') && lib.includes('Alpha Series') && !chips.some((c) => /Alpha Series/.test(c)));
    if (chips.some((c) => /Alpha Series/.test(c)) || !lib.includes('Sample Report')) console.log('  library:', JSON.stringify({ lib, chips }));
    // (The card opens the series on its source — the volumes with their covers and contents, every one in the
    // library opening from there; the library's own view of the volumes is behind a long press.)
    await page.click('.series-card:has-text("Alpha Series")'); await page.waitForSelector('.series-head', { timeout: 20000 }); await page.waitForTimeout(500);
    ok('… the series card opens the series on its source, its volumes all in the library', /Alpha Series/.test(await page.$eval('.topbar .title', (e) => e.textContent)) && (await page.$$('.vol-row .vol-actions .btn.primary')).length === 2 && /All in the library/.test(await page.$eval('.series-head .series-all', (e) => e.textContent)));
    await page.goto(base + '#/'); await page.waitForSelector('.series-card'); await page.waitForTimeout(300);
    await page.$eval('.series-card:has-text("Alpha Series")', (el) => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })));
    await page.waitForSelector('.sheet .dest-row'); await page.click('.sheet .dest-row:has-text("Volumes")'); await page.waitForTimeout(400);
    ok('… the library\'s own view of the series: its two volumes', (await page.$$('.book-card')).length === 2 && !!(await page.$('.series-bar')));
    await page.click('.series-bar .chip'); await page.waitForTimeout(300);
    ok('… and back to the shelf', !!(await page.$('.series-card')) && !(await page.$('.series-bar')));
    // The folder's address given a second time is refused as already added.
    await page.goto(base + '#/sources'); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    await page.click('.topbar-actions button[data-icon="plus"]'); await page.waitForSelector('.sheet input[type=url]');
    await page.fill('.sheet input[type=url]', 'http://localhost:5401/library/'); await page.press('.sheet input[type=url]', 'Enter'); await page.waitForTimeout(1500);
    ok('the same folder again is refused', /already/i.test(await page.$eval('.sheet .hint', (e) => e.textContent)) && (await page.$$('.folder-card')).length === 1);
    // The hidden extension: "OTL" in the + sheet fetches its manifest from the app's repository (listed
    // nowhere) and adds server.elscione.com's folder — an h5ai server, here a mock shaped like the real one.
    await ctx.route('https://raw.githubusercontent.com/YoRu72/KurokawaReader/main/repo/reader/otl.json', async (route) => route.fulfill({ response: await route.fetch({ url: 'http://localhost:5401/extensions/otl.json' }) }));
    await ctx.route('https://server.elscione.com/**', async (route) => {
      const req = route.request(); const u = new URL(req.url());
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
      return route.fulfill({ response: await route.fetch({ url: 'http://localhost:5401' + u.pathname + u.search }) });
    });
    // AniList, for the series' genres and tags (the manifest asks): each name found as itself; a series whose name
    // starts with "B" an action one, the others a romance; "Zeta" unknown.
    let alAsked = 0;
    await page.addInitScript(() => { globalThis.krTagsPace = 30; });
    await ctx.route('https://graphql.anilist.co/**', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' } });
      alAsked++;
      const { variables } = JSON.parse(req.postData() || '{}'); const data = {};
      // (A series' synopsis, asked by its AniList id.)
      if (variables && typeof variables.id === 'number') return route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ data: { Media: { description: `The story of series ${variables.id}.<br><br>It goes on &amp; on.` } } }) });
      // (A search by another name: the romaji of «The Apothecary Diaries».)
      if (variables && typeof variables.q === 'string') return route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ data: { a: { media: /kusuriya/i.test(variables.q) ? [{ id: 9, title: { romaji: 'Kusuriya no Hitorigoto', english: 'The Apothecary Diaries', native: '薬屋のひとりごと' }, synonyms: ['Drugstore Soliloquy'] }] : [] }, b: { media: [] } } }) });
      for (const [k, q] of Object.entries(variables || {})) data[`s${k.slice(1)}`] = { media: /^Zeta/.test(q) ? [] : [{ id: q.length, title: { romaji: q, english: q }, synonyms: [], genres: /^B/.test(q) ? ['Action', 'Fantasy'] : ['Romance'], averageScore: 70, countryOfOrigin: /^B/.test(q) ? 'KR' : 'JP', tags: [{ name: /^B/.test(q) ? 'Isekai' : 'School', rank: 90, category: 'Theme-Fantasy' }, { name: 'Spoilery', rank: 95, isMediaSpoiler: true, category: 'Theme-Drama' }] }] };
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ data }) });
    });
    await page.keyboard.press('Escape'); await page.goto(base + '#/sources'); await page.reload(); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    ok('nothing hints at the word', !/OTL|elscione/i.test(await page.evaluate(() => document.body.textContent)));
    await page.click('.topbar-actions button[data-icon="plus"]'); await page.waitForSelector('.sheet input[type=url]');
    ok('… not in the add sheet either', !/OTL|elscione/i.test(await page.$eval('.sheet', (e) => e.textContent)));
    await page.fill('.sheet input[type=url]', 'OTL'); await page.press('.sheet input[type=url]', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('.folder-card').length === 2, null, { timeout: 20000 }); await page.waitForTimeout(300);
    const otl = await page.$$eval('.folder-card', (cs) => cs.map((c) => `${c.querySelector('b')?.textContent}|${c.querySelector('small')?.textContent}`));
    ok('"OTL" installs the extension from its manifest: the Officially Translated Light Novels folder, under "Web folders"', otl.some((x) => x === 'Officially Translated Light Novels|server.elscione.com/Officially Translated Light Novels') && /Web folders/.test(await page.$eval('.repos', (e) => e.textContent)));
    // Opened: indexed at once — one request to h5ai's search — and the series shelf drawn from the index.
    await page.click('.folder-card:has-text("Officially Translated") .source-head');
    await page.waitForFunction(() => /Indexed: 116 series/.test(document.querySelector('.src-index')?.textContent || '') && document.querySelectorAll('.src-card.folder .src-badge').length >= 20, null, { timeout: 40000 });
    const posted = await (await fetch('http://localhost:5401/__otl/posts')).json(); const postsAtIndex = posted.length;
    ok('opened: indexed by one request to h5ai\'s search; every series counted', posted.filter((b) => /"search"/.test(b)).length === 1 && /Indexed: 116 series, \d+ volumes · Today/.test(await page.$eval('.src-index', (e) => e.textContent)));
    const shelf = await page.$$eval('.src-card.folder', (cs) => cs.slice(0, 14).map((c) => `${c.querySelector('.src-title')?.textContent}|${c.querySelector('.src-badge.left')?.textContent ?? ''}|${c.querySelector('.src-author')?.textContent ?? ''}`));
    ok('the series by name, each with its volumes counted and its publisher', shelf.length === 14 && shelf[0] === 'Alpha Saga|4 volumes|' && shelf.some((x) => x === 'Black Summoner|7 volumes|Seven Seas') && shelf.some((x) => x === 'Monogatari Series|13 volumes|Dark Horse') && shelf.some((x) => /^Didn't I Say to Make My Abilities Average\|\d+ volumes\|J-Novel Club$/.test(x)));
    if (shelf[0] !== 'Alpha Saga|4 volumes|' || !shelf.some((x) => /^Black Summoner/.test(x))) console.log('  shelf:', JSON.stringify(shelf));
    ok('the shelves of the top: All, Recently updated, New volumes, In my library', (await page.$$eval('.src-shelves .chip', (cs) => cs.map((c) => c.textContent))).join() === 'All,Recently updated,New volumes,In my library');
    await page.waitForFunction(() => document.querySelectorAll('.src-card.folder .src-cover.has-img img').length >= 6, null, { timeout: 60000 });
    ok('the first volume\'s cover on each series as it comes near', (await page.$$('.src-card.folder .src-cover.has-img img')).length >= 6);
    await page.screenshot({ path: path.join(SHOTDIR, 'otl.png') });
    const otlHash = await page.evaluate(() => location.hash);
    const hits = async () => (await fetch('http://localhost:5401/__otl/files')).json();
    const postsNow = async () => (await fetch('http://localhost:5401/__otl/posts')).json();
    // A series whose first volume is a premium PDF beside a store EPUB: its card shows volume 1's cover, from
    // the EPUB — never the second volume's, never the PDF's page.
    await page.waitForFunction(() => !!document.querySelector('.src-card.folder[title="Delta Omnibus"] .src-cover.has-img img'), null, { timeout: 30000 });
    const delta = (await hits()).filter((h) => h[0].startsWith('Delta Omnibus/')).map((h) => h[0]);
    ok('a series\' card: its first volume\'s cover, read from that volume\'s EPUB (not the PDF, not volume 2)', delta.length >= 1 && delta.every((x) => x === 'Delta Omnibus/Delta Omnibus - Volume 01 [Yen Press][Kobo].epub'));
    if (!delta.every((x) => /Volume 01 \[Yen Press\]\[Kobo\]\.epub$/.test(x))) console.log('  delta:', JSON.stringify(delta));
    ok('… each read in a few ranges of the file (its two ends at once, then its cover)', delta.length <= 4);
    // The shelf's covers come from the index: no folder asked of the site for them (but those h5ai leaves to a
    // page of their own, which the index cannot know).
    const itemPosts = (await postsNow()).slice(postsAtIndex).filter((b) => /"items"/.test(b) && !/EPUB|Reader/.test(b));
    ok('the shelf\'s covers found through the index: no folder listed for them', itemPosts.length === 0);
    if (itemPosts.length) console.log('  items asked:', itemPosts.length, itemPosts.slice(0, 3));
    // Its page: on top, the same cover at once (the file read once for both); volume 1 shown as its EPUB, the PDF
    // beside it; the PDF chosen, the cover still the EPUB's (the PDF not read for it).
    const beforeSeries = (await hits()).length;
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent('Delta%20Omnibus')); await page.waitForSelector('.series-block', { timeout: 20000 });
    const headAtOnce = await page.evaluate(() => !!document.querySelector('.series-head .series-cover img'));
    ok('its page: the series\' cover on top at once, the very one its card showed', headAtOnce);
    // (Covers are read as their rows come near the screen: the rows brought into view.)
    await page.evaluate(() => document.querySelectorAll('.vol-row')[1]?.scrollIntoView({ block: 'center' }));
    await page.waitForFunction(() => document.querySelectorAll('.vol-row .vol-cover img').length === 2, null, { timeout: 30000 });
    const dRows = await page.$$eval('.vol-row', (rs) => rs.map((r) => `${r.querySelector('.vol-title')?.textContent}|${r.querySelector('.vol-kind')?.textContent}|${[...r.querySelectorAll('.vol-editions .chip')].map((c) => c.textContent + (c.classList.contains('on') ? '*' : '')).join('/')}`));
    ok('volume 1 shown as its EPUB first, the premium PDF beside it', dRows[0] === 'Volume 1|EPUB|Kobo · EPUB*/Premium · PDF' && dRows[1] === 'Volume 2|EPUB|');
    if (dRows[0] !== 'Volume 1|EPUB|Kobo · EPUB*/Premium · PDF') console.log('  delta rows:', JSON.stringify(dRows));
    await page.click('.vol-row >> nth=0 >> .vol-editions .chip:has-text("PDF")'); await page.waitForTimeout(800);
    const dHits = (await hits()).slice(beforeSeries).map((h) => h[0]);
    ok('… the PDF chosen: the volume\'s cover still its EPUB\'s, the PDF not read for it', !!(await page.$('.vol-row >> nth=0 >> .vol-cover img')) && !dHits.some((x) => /\.pdf$/.test(x)) && !dHits.includes('Delta Omnibus/Delta Omnibus - Volume 01 [Yen Press][Kobo].epub'));
    if (dHits.some((x) => /\.pdf$/.test(x))) console.log('  hits on the series page:', JSON.stringify(dHits));
    // A folder h5ai leaves to a page of its own: read from that page; one whose page lists nothing says so, with
    // the folder a tap away on the site.
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=EPUB'); await page.waitForSelector('.vol-row', { timeout: 20000 }); await page.waitForTimeout(300);
    ok('a folder with a page of its own ("EPUB"): its volumes read from that page', (await page.$$eval('.vol-row .vol-title', (es) => es.map((e) => e.textContent))).join() === 'Volume 1,Volume 2');
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=Reader'); await page.waitForSelector('.src-status .empty', { timeout: 20000 }); await page.waitForTimeout(300);
    const reader = await page.$eval('.src-status', (e) => e.textContent);
    ok('… one whose page is no list ("Reader"): said so, with "Open this folder on the site"', /page of its own on the site instead of a list of files \(“OTL Web Reader”\)/.test(reader) && /Open this folder on the site/.test(reader) && !/No results/.test(reader));
    if (!/page of its own/.test(reader)) console.log('  reader:', reader.slice(0, 200));
    // The covers kept on the device: the app opened again, the shelf's covers without a byte asked again.
    const seen = new Set((await hits()).map((h) => h[0])); const hitsBefore = (await hits()).length;
    await page.goto(base + '#/sources'); await page.reload(); await page.waitForSelector('.sources-hub');
    await page.goto(base + otlHash); await page.waitForFunction(() => document.querySelectorAll('.src-card.folder .src-cover.has-img img').length >= 6, null, { timeout: 30000 }); await page.waitForTimeout(1500);
    const again2 = (await hits()).slice(hitsBefore).filter((h) => seen.has(h[0]));
    ok('the app opened again: the covers from the device, no file read again for them', again2.length === 0);
    if (again2.length) console.log('  read again:', JSON.stringify(again2.slice(0, 5)));
    // Searching the whole folder from the index; three searches, then back: the page before, not each search.
    for (const q of ['goblin', 'monogatari', 'spice']) { await page.fill('.src-search', q); await page.press('.src-search', 'Enter'); await page.waitForFunction((w) => new RegExp(w, 'i').test(document.querySelector('.src-grid')?.textContent || '') && /found/.test(document.querySelector('.topbar .title')?.textContent || ''), q, { timeout: 20000 }); }
    const found = await page.evaluate(() => ({ series: [...document.querySelectorAll('.src-card.folder .src-title')].map((e) => e.textContent), rows: [...document.querySelectorAll('.vol-row .vol-title')].map((e) => e.textContent), title: document.querySelector('.topbar .title')?.textContent }));
    ok('a search over the index: the series, then its volumes (editions together, one row each)', found.series.join() === 'Spice and Wolf' && found.rows.length === 2 && /^Spice and Wolf - Volume 01$/.test(found.rows[0]) && /^3 found/.test(found.title));
    if (found.rows.length !== 2) console.log('  found:', JSON.stringify(found));
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForSelector('.sources-hub', { timeout: 15000 });
    ok('three searches, then back once: the sources (no step per search)', (await page.evaluate(() => location.hash)) === '#/sources');
    await page.goto(base + otlHash); await page.waitForSelector('.src-card.folder', { timeout: 20000 });
    // The newest volumes of the whole folder.
    await page.click('.src-shelves .chip:has-text("New volumes")'); await page.waitForSelector('.vol-row', { timeout: 20000 });
    ok('"New volumes": the latest files of every series, newest first', /^Series 110 Chronicle of Tides - Volume 06$/.test(await page.$eval('.vol-row .vol-title', (e) => e.textContent)) && (await page.$$('.vol-row')).length >= 20);
    await page.click('.src-shelves .chip:has-text("All")'); await page.waitForSelector('.src-card.folder', { timeout: 20000 });
    // A series of J-Novel Club's: two editions of the even volumes, Premium first; another chosen, fetched.
    await page.fill('.src-search', "didn't i say"); await page.press('.src-search', 'Enter'); await page.waitForSelector('.src-card.folder', { timeout: 20000 });
    await page.click('.src-card.folder'); await page.waitForSelector('.series-block', { timeout: 20000 }); await page.waitForTimeout(400);
    const dis = await page.evaluate(() => [...document.querySelectorAll('.vol-row')].map((r) => `${r.querySelector('.vol-title')?.textContent}|${[...r.querySelectorAll('.vol-editions .chip')].map((c) => c.textContent + (c.classList.contains('on') ? '*' : '')).join('/')}`));
    ok('a series\' page: "Volume N" rows, the editions of a volume together (Premium chosen first)', dis[0] === 'Volume 1|' && dis[1] === 'Volume 2|Premium*/Kobo' && dis.length >= 2);
    if (dis[1] !== 'Volume 2|Premium*/Kobo') console.log('  editions:', JSON.stringify(dis));
    await page.waitForFunction(() => !!document.querySelector('.series-about:not([hidden])')?.textContent, null, { timeout: 30000 });
    ok('the series\' blurb (its first volume\'s), folded to a few lines', (await page.$eval('.series-about', (e) => e.classList.contains('clamped') && e.textContent.length > 40)));
    await page.click('.vol-row >> nth=1 >> .vol-editions .chip:has-text("Kobo")'); await page.waitForTimeout(300);
    ok('another edition chosen', await page.$eval('.vol-row >> nth=1', (r) => r.querySelector('.vol-editions .chip.on')?.textContent === 'Kobo'));
    await page.click('.vol-row >> nth=1 >> .vol-actions button'); await page.waitForSelector('.vol-row >> nth=1 >> .vol-actions .btn.primary', { timeout: 60000 });
    ok('… fetched: the row opens it, its chip marked', await page.$eval('.vol-row >> nth=1', (r) => r.querySelector('.vol-editions .chip.have')?.textContent === 'Kobo'));
    await page.screenshot({ path: path.join(SHOTDIR, 'otl-series.png') });
    // Side folders of a series ("!Side Stories", a scan group's) after its volumes; a volume "01.5" with its subtitle.
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent('Ascendance%20of%20a%20Bookworm')); await page.waitForSelector('.series-block', { timeout: 20000 }); await page.waitForTimeout(300);
    ok('side folders after the volumes, named plainly', (await page.$$eval('.src-card.folder .src-title', (es) => es.map((e) => e.textContent))).join() === 'Ozymandias,Side Stories');
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent('Monogatari%20Series')); await page.waitForSelector('.series-block', { timeout: 20000 }); await page.waitForTimeout(300);
    ok('"Volume 01.5 - Bakemonogatari (Part 2)" read as volume 1.5 with its subtitle', (await page.$$eval('.vol-row .vol-title', (es) => es.map((e) => e.textContent))).includes('Volume 1.5 — Bakemonogatari (Part 2)'));
    // A scan beside a store edition: shown, or left out when the reader says so.
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent('Goblin%20Slayer')); await page.waitForSelector('.series-block', { timeout: 20000 }); await page.waitForTimeout(300);
    ok('a scan beside the store edition (the store\'s first)', (await page.$eval('.vol-row', (r) => [...r.querySelectorAll('.vol-editions .chip')].map((c) => c.textContent).join('/'))) === 'Kobo/OCR · Anon');
    await page.evaluate((id) => { const k = `kr.src.${id}.filters`; const v = JSON.parse(localStorage.getItem(k) || '{}'); v.scans = false; localStorage.setItem(k, JSON.stringify(v)); }, decodeURIComponent(otlHash.replace(/^#\/sources\//, '').replace(/[?].*$/, '')));
    await page.reload(); await page.waitForSelector('.series-block', { timeout: 20000 }); await page.waitForTimeout(300);
    ok('… scans left out when asked', !(await page.$('.vol-row .vol-editions')) && !/OCR/.test(await page.$eval('.vol-row', (r) => r.textContent)));
    // Volumes in reading order (1, 2, 10, then the side story); one fetched by its own button.
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent('Alpha%20Saga')); await page.waitForSelector('.series-block', { timeout: 20000 });
    await page.waitForFunction(() => { const b = document.querySelector('.sources-view .src-body'); if (b) b.scrollTop += 300; return document.querySelectorAll('.vol-row .vol-cover img').length === 4; }, null, { timeout: 60000, polling: 400 });
    await page.evaluate(() => { document.querySelector('.sources-view .src-body').scrollTop = 0; });
    const saga = await page.$$eval('.vol-row', (rs) => rs.map((r) => `${r.querySelector('.vol-title')?.textContent}|${r.querySelector('.vol-kind')?.textContent}`));
    ok('the volumes in reading order (1, 2, 10, then the side story), every one with its cover', saga.join() === 'Volume 1|EPUB,Volume 2|EPUB,Volume 10|EPUB,Alpha Saga - Side Story|PDF');
    if (saga.length !== 4 || saga[0] !== 'Volume 1|EPUB') console.log('  saga:', JSON.stringify(saga));
    ok('… with a button for all of them', /Download all 4 volumes/.test(await page.$eval('.series-head .series-all', (e) => e.textContent)) && /4 volumes/.test(await page.$eval('.series-head .src-chips', (e) => e.textContent)));
    await page.click('.vol-row >> nth=1 >> .vol-actions button'); await page.waitForSelector('.vol-row >> nth=1 >> .vol-actions .btn.primary', { timeout: 60000 });
    ok('one volume by its own button; the series\' button counts the rest', /Download all 3 volumes/.test(await page.$eval('.series-head .series-all', (e) => e.textContent)));
    // A series searched by another of its names (AniList's romaji): found though the folder names it in English.
    await page.goto(base + otlHash.replace(/\?.*$/, '')); await page.waitForSelector('.src-search', { timeout: 20000 });
    await page.fill('.src-search', 'Kusuriya no Hitorigoto'); await page.press('.src-search', 'Enter'); await page.waitForTimeout(2500);
    const byAlias = await page.$$eval('.src-card.folder .src-title', (es) => es.map((e) => e.textContent));
    ok('a series found by another of its names (AniList\'s romaji)', byAlias.includes('The Apothecary Diaries'));
    if (!byAlias.includes('The Apothecary Diaries')) console.log('  found:', JSON.stringify(byAlias));
    await page.goBack(); await page.waitForTimeout(300);
    // Genres and tags from AniList: on the series' page (no spoiler tags), a filter of the shelf, and in search.
    await page.waitForFunction(() => true); await page.reload(); await page.waitForSelector('.series-head', { timeout: 20000 }); await page.waitForTimeout(400);
    const genreChips = await page.$$eval('.series-head .tags-block .genre-chips .genre, .series-head .tags-block .top-tags .genre', (es) => es.map((e) => e.textContent));
    ok('a series\' genres and tags from AniList on its page (spoilers left out)', alAsked > 0 && genreChips.join() === 'Romance,School');
    if (genreChips.join() !== 'Romance,School') console.log('  chips:', JSON.stringify(genreChips), alAsked);
    await page.click('.series-head .tags-more'); await page.waitForTimeout(200);
    const groups = await page.$$eval('.series-head .tag-group h4', (es) => es.map((e) => e.textContent));
    ok('… every tag on a tap, in its kind; the spoilers behind their own button', groups.join() === 'Themes' && !!(await page.$('.series-head .spoilers[hidden]')));
    await page.waitForFunction(() => /The story of series/.test(document.querySelector('.series-about')?.textContent || ''), null, { timeout: 10000 }).catch(() => undefined);
    ok('the series\' synopsis from AniList, its breaks and marks as text', await page.$eval('.series-about', (e) => /^The story of series \d+\.\n\nIt goes on & on\.$/.test(e.textContent || '') && !e.hidden).catch(() => false));
    await page.click('.series-head .tag-group .genre:has-text("School")'); await page.waitForTimeout(1200);
    const bySchool = await page.$$eval('.src-card.folder .src-title', (es) => es.map((e) => e.textContent));
    ok('… a tag tapped: the shelf filtered by it — the series tagged so, not the others', bySchool.length > 5 && !bySchool.some((x) => /^B/.test(x)));
    ok('… the tag shown over the shelf, a tap from being taken off', /School/.test(await page.$eval('.picked-tags', (e) => e.textContent).catch(() => '')));
    await page.evaluate((id) => { const k = `kr.src.${id}.filters`; const v = JSON.parse(localStorage.getItem(k) || '{}'); v.genre = ['Action']; v.tag = []; localStorage.setItem(k, JSON.stringify(v)); }, decodeURIComponent(otlHash.replace(/^#\/sources\//, '').replace(/[?].*$/, '')));
    await page.goto(base + otlHash.replace(/\?.*$/, '')); await page.waitForSelector('.src-card.folder', { timeout: 20000 }); await page.waitForTimeout(600);
    const action = await page.$$eval('.src-card.folder .src-title', (es) => es.map((e) => e.textContent));
    ok('the shelf filtered by genre', action.length >= 1 && action.every((x) => /^B/.test(x)) && action.includes('Black Summoner'));
    await page.evaluate((id) => { const k = `kr.src.${id}.filters`; const v = JSON.parse(localStorage.getItem(k) || '{}'); v.genre = ['!Action']; v.type = ['JP']; localStorage.setItem(k, JSON.stringify(v)); }, decodeURIComponent(otlHash.replace(/^#\/sources\//, '').replace(/[?].*$/, '')));
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?v=2'); await page.waitForSelector('.src-card.folder', { timeout: 20000 }); await page.waitForTimeout(600);
    const notAction = await page.$$eval('.src-card.folder .src-title', (es) => es.map((e) => e.textContent));
    ok('… a genre left out, a type (JP) asked for', notAction.length > 3 && !notAction.some((x) => /^B/.test(x)));
    // The filter sheet: Reset and Filter on top, sections that fold, a genre ticked twice to leave it out.
    await page.click('.topbar-actions button[data-icon="filter"]'); await page.waitForSelector('.filter-sheet .fs-bar');
    await page.click('.filter-sheet .fs-head:has-text("Genres")'); await page.waitForTimeout(150);
    const rom = '.filter-sheet .fs-sec.open .fs-opt:has-text("Romance")';
    await page.click(rom); await page.click(rom); await page.waitForTimeout(100);
    ok('the filter sheet: folding sections, a genre ticked twice is left out (✕)', await page.getAttribute(rom, 'aria-checked') === 'mixed' && /left out/.test(await page.$eval('.filter-sheet .fs-sec.open .fs-sum', (e) => e.textContent)));
    await page.click('.filter-sheet .fs-head:has-text("Sort")'); await page.click('.filter-sheet .fs-sort .fs-opt:has-text("Name")'); await page.waitForTimeout(100);
    ok('… a sort tapped again turns round (its arrow up)', !!(await page.$('.filter-sheet .fs-sort .fs-opt.on [data-icon], .filter-sheet .fs-sort .fs-opt.on svg')) && /↑/.test(await page.$eval('.filter-sheet .fs-sec.open .fs-sum, .filter-sheet .fs-sec:has(.fs-sort) .fs-sum', (e) => e.textContent)));
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.evaluate((id) => { const k = `kr.src.${id}.filters`; const v = JSON.parse(localStorage.getItem(k) || '{}'); delete v.genre; delete v.tag; delete v.type; localStorage.setItem(k, JSON.stringify(v)); }, decodeURIComponent(otlHash.replace(/^#\/sources\//, '').replace(/[?].*$/, '')));
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent('Alpha%20Saga')); await page.waitForSelector('.series-head', { timeout: 20000 });
    // Back from a volume — its page, or the reader — is the series where it was left, not the main page.
    const seriesHash = await page.evaluate(() => location.hash);
    const placeOf = () => page.evaluate(() => { const body = document.querySelector('.sources-view .src-body'); const r = document.querySelectorAll('.vol-row')[2]?.getBoundingClientRect(); return { hash: location.hash, top: body?.scrollTop ?? -1, rowTop: r ? Math.round(r.top) : -1, rows: document.querySelectorAll('.vol-row').length }; });
    await page.evaluate(() => { const body = document.querySelector('.sources-view .src-body'); const row = document.querySelectorAll('.vol-row')[2]; body.scrollTop = row.offsetTop - body.offsetTop - 80; }); await page.waitForTimeout(400);
    const before = await placeOf();
    await page.click('.vol-row >> nth=2 >> .vol-cover'); await page.waitForSelector('.src-files .src-file, .src-files .btn', { timeout: 30000 }); await page.waitForTimeout(300);
    ok('a volume\'s page from its cover', /book\/f/.test(await page.evaluate(() => location.hash)));
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForSelector('.vol-row', { timeout: 15000 }); await page.waitForTimeout(500);
    const after = await placeOf();
    ok('back from a volume\'s page: the series, scrolled where it was', after.hash === seriesHash && after.rows === 4 && before.top > 100 && Math.abs(after.top - before.top) <= 4 && Math.abs(after.rowTop - before.rowTop) <= 4);
    if (!(after.hash === seriesHash && Math.abs(after.top - before.top) <= 4)) console.log('  place:', JSON.stringify({ before, after, seriesHash }));
    await page.evaluate(() => { const body = document.querySelector('.sources-view .src-body'); const row = document.querySelectorAll('.vol-row')[1]; body.scrollTop = row.offsetTop - body.offsetTop - 40; }); await page.waitForTimeout(400);
    const before2 = await placeOf();
    await page.click('.vol-row >> nth=1 >> .vol-actions .btn.primary'); await page.waitForSelector('.reader-view, .reader-scroll', { timeout: 30000 }); await page.waitForTimeout(1500);
    ok('a volume opens in the reader', /^#\/read\//.test(await page.evaluate(() => location.hash)));
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForSelector('.vol-row', { timeout: 15000 }); await page.waitForTimeout(500);
    const after2 = await placeOf();
    ok('back from the reader: the series, scrolled where it was (not the library)', after2.hash === seriesHash && Math.abs(after2.top - before2.top) <= 4);
    if (!(after2.hash === seriesHash && Math.abs(after2.top - before2.top) <= 4)) console.log('  place2:', JSON.stringify({ before2, after2, seriesHash }));
    // The series with books in the library, on their own shelf and marked on their covers.
    await page.goto(base + otlHash); await page.waitForSelector('.src-card.folder', { timeout: 20000 }); await page.waitForTimeout(600);
    await page.click('.src-shelves .chip:has-text("In my library")'); await page.waitForFunction(() => document.querySelectorAll('.src-card.folder').length === 2, null, { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('.src-card.folder .src-badge.have').length === 2, null, { timeout: 30000 });
    const mine = await page.$$eval('.src-card.folder', (cs) => cs.map((c) => `${c.querySelector('.src-title')?.textContent}|${c.querySelector('.src-badge.have')?.textContent}`));
    ok('"In my library": the series with volumes fetched, each marked with how many of how many', mine.join() === "Alpha Saga|1/4,Didn't I Say to Make My Abilities Average|1/" + mine[1]?.split('/')[1] && /^Didn't I Say/.test(mine[1] ?? ''));
    if (!/^Alpha Saga\|1\/4$/.test(mine[0] ?? '')) console.log('  mine:', JSON.stringify(mine));
    // Fetched from a series' page: remembered as volumes of that series (no folder made), and so a single
    // volume stands on the shelf by its own title with its series on its book page.
    await page.goto(base + '#/'); await page.reload(); await page.waitForSelector('.library-view'); await page.waitForTimeout(400);
    const libChips = await page.$$eval('.folder-chips .chip', (es) => es.map((e) => e.textContent));
    const seriesOfBooks = await page.evaluate(async () => { const req = indexedDB.open('kurokawa-reader'); const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); }); const tx = dbx.transaction('books'); const all = await new Promise((r) => { const q = tx.objectStore('books').getAll(); q.onsuccess = () => r(q.result); }); return all.map((b) => b.series?.name).filter(Boolean); });
    ok('volumes fetched from a series\' page remember their series, and no folder is made for them', !libChips.some((c) => /Alpha Saga|Didn't I Say/.test(c)) && seriesOfBooks.some((n) => /Alpha Saga/.test(n)) && seriesOfBooks.some((n) => /Didn't I Say/.test(n)));
    if (!seriesOfBooks.length) console.log('  series:', JSON.stringify(seriesOfBooks));
    // The next volume after the last one in the library, a tap away.
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent("Didn't%20I%20Say%20to%20Make%20My%20Abilities%20Average")); await page.waitForSelector('.series-block', { timeout: 20000 }); await page.waitForTimeout(500);
    ok('a series with volumes in the library offers the next one', /Next: Volume 3/.test(await page.$eval('.series-actions', (e) => e.textContent)));
    await page.click('.series-actions button:has-text("Next: Volume 3")'); await page.waitForFunction(() => /Next: Volume 4/.test(document.querySelector('.series-actions')?.textContent || ''), null, { timeout: 60000 });
    ok('… fetched, the next one after it offered', (await page.$$('.vol-row .vol-actions .btn.primary')).length === 2);
    // A volume published in a followed series: the check finds it — in the bell, on the series' cover — until the series is opened.
    await fetch('http://localhost:5401/__otl/add?folder=' + encodeURIComponent("Didn't I Say to Make My Abilities Average") + '&name=' + encodeURIComponent("Didn't I Say to Make My Abilities Average - Volume 10 [J-Novel Club][Premium].epub"));
    await page.goto(base + '#/sources'); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    // (The bell shows only once something waits: opened by its handler, and the check run from its sheet.)
    await page.evaluate(() => document.querySelector('.bell-btn').click()); await page.waitForSelector('.sheet'); await page.click('.sheet .upd-state button');
    await page.waitForFunction(() => /New volumes/.test(document.querySelector('.sheet')?.textContent || ''), null, { timeout: 30000 });
    ok('the check finds the new volume of a followed series (in the bell)', await page.$eval('.sheet', (e) => /Didn't I Say to Make My Abilities Average/.test(e.textContent) && /\+1/.test(e.textContent)));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    ok('… the bell counts it', (await page.$eval('.bell-btn .count', (e) => e.textContent).catch(() => '')) === '1');
    await page.goto(base + otlHash); await page.waitForSelector('.src-card.folder', { timeout: 20000 });
    await page.click('.src-shelves .chip:has-text("In my library")'); await page.waitForSelector('.src-card.folder .fresh-mark', { timeout: 20000 });
    ok('… marked on the series\' cover, the series first on "In my library"', await page.$eval('.src-card.folder', (c) => /Didn't I Say/.test(c.textContent) && c.querySelector('.fresh-mark')?.textContent.replace(/[\u2066-\u2069]/g, '') === '+1'));
    await page.click('.src-card.folder:has-text("Didn\'t I Say")'); await page.waitForSelector('.series-block', { timeout: 20000 }); await page.waitForTimeout(400);
    ok('… the new volume on its page', (await page.$$eval('.vol-row .vol-title', (es) => es.map((e) => e.textContent))).includes('Volume 10'));
    await page.evaluate(() => document.querySelector('.view .topbar button[data-icon="back"]').click()); await page.waitForSelector('.src-card.folder', { timeout: 20000 }); await page.waitForTimeout(500);
    ok('… seen: the mark gone', !(await page.$('.src-card.folder .fresh-mark')));
    // A series' page from an index some minutes old: drawn from it at once, the site asked out of sight — a
    // volume published since appears on its own.
    await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const db = r.result; const tx = db.transaction('meta', 'readwrite'); const st = tx.objectStore('meta'); const all = st.getAllKeys(); all.onsuccess = () => { const k = all.result.find((x) => String(x).startsWith('dir:index:') && !/library/.test(String(x))); const g = st.get(k); g.onsuccess = () => { const v = g.result; v.at = Date.now() - 20 * 60000; st.put(v, k); }; }; tx.oncomplete = () => ok(); }; }));
    await fetch('http://localhost:5401/__otl/add?folder=' + encodeURIComponent('Gamma Chronicles') + '&name=' + encodeURIComponent('Gamma Chronicles v03.epub'));
    await page.goto(base + '#/'); await page.reload(); await page.waitForSelector('.library-view');
    await page.evaluate(() => { window.__changed = 0; window.addEventListener('kr:shelf-changed', () => { window.__changed++; }); });
    await page.goto(base + otlHash.replace(/\?.*$/, '') + '?shelf=' + encodeURIComponent('Gamma%20Chronicles')); await page.waitForSelector('.vol-row', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('.vol-row').length === 3, null, { timeout: 20000 }).catch(() => undefined);
    const gamma = await page.$$eval('.vol-row .vol-title', (es) => es.map((e) => e.textContent));
    const redrawn = await page.evaluate(() => window.__changed);
    ok('a series\' page from the index at once; a volume published since appears when the site has answered', redrawn === 1 && gamma.join() === 'Volume 1,Volume 2,Volume 3');
    if (redrawn !== 1 || gamma.length !== 3) console.log('  gamma:', JSON.stringify({ redrawn, gamma }));
    // A repository whose list is gone: the refresh fails, the reason shown where it is listed; a refresh that works clears it.
    const MANIFEST_URL = 'https://raw.githubusercontent.com/YoRu72/KurokawaReader/main/repo/reader/otl.json';
    const gone = (route) => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '404: Not Found' });
    await page.route(MANIFEST_URL, gone);
    const refresh = async () => { await page.goto(base + '#/sources'); await page.waitForSelector('.folder-card', { timeout: 15000 }); await page.waitForTimeout(300); await page.click('.folder-card:has-text("Officially Translated") button[data-icon="more"]'); await page.waitForSelector('.sheet'); await page.click('.sheet button:has-text("Fetch the list again")'); await page.waitForTimeout(1200); };
    await refresh();
    await page.goto(base + '#/sources'); await page.waitForSelector('.folder-card', { timeout: 15000 }); await page.waitForTimeout(300);
    const warn = await page.$eval('.folder-card:has-text("Officially Translated")', (c) => c.querySelector('.hint.warn')?.textContent || '');
    ok('a repository whose list is gone says so where it is listed (not a bare HTTP 404)', /no longer at its address/.test(warn) && !/HTTP 404/.test(warn));
    if (!/no longer at its address/.test(warn)) console.log('  warn:', JSON.stringify(warn));
    await page.unroute(MANIFEST_URL, gone);
    await refresh();
    await page.goto(base + '#/sources'); await page.waitForSelector('.folder-card', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('… and a refresh that works clears it', !(await page.$eval('.folder-card:has-text("Officially Translated")', (c) => !!c.querySelector('.hint.warn'))));
    // Removed, and added again by the site's own address: found to be h5ai's, indexed at once.
    await page.goto(base + '#/sources'); await page.waitForSelector('.folder-card', { timeout: 15000 }); await page.waitForTimeout(300);
    await page.click('.folder-card:has-text("Officially Translated") button[data-icon="more"]'); await page.waitForSelector('.sheet .btn.danger'); await page.click('.sheet .btn.danger'); await page.click('.confirm-sheet .confirm-ok'); await page.waitForTimeout(800);
    ok('the extension removed', !(await page.$('.folder-card:has-text("Officially Translated")')));
    await page.click('.topbar-actions button[data-icon="plus"]'); await page.waitForSelector('.sheet input[type=url]');
    await page.fill('.sheet input[type=url]', 'https://server.elscione.com/Officially%20Translated%20Light%20Novels/'); await page.press('.sheet input[type=url]', 'Enter');
    await page.waitForSelector('.folder-card:has-text("Officially Translated")', { timeout: 20000 });
    await page.click('.folder-card:has-text("Officially Translated") .source-head');
    const again = await page.waitForFunction(() => /Indexed: 116 series/.test(document.querySelector('.src-index')?.textContent || '') && document.querySelectorAll('.src-card.folder .src-badge.left').length >= 20, null, { timeout: 40000 }).then(() => true, () => false);
    ok('added again by the site\'s own address: recognised as h5ai, indexed at once', again);
    // And the word again: already added.
    await page.goto(base + '#/sources'); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    await page.click('.topbar-actions button[data-icon="plus"]'); await page.waitForSelector('.sheet input[type=url]');
    await page.fill('.sheet input[type=url]', 'otl'); await page.press('.sheet input[type=url]', 'Enter'); await page.waitForTimeout(1200);
    ok('"otl" again: already in your sources', /already in your sources/i.test(await page.$eval('.sheet .hint', (e) => e.textContent)) && (await page.$$('.folder-card')).length === 2);
  } finally { console.log('errors', errors); await browser.close(); server.close(); mock.kill(); }
})();

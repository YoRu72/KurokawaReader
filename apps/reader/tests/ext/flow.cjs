// Extension repositories end to end against tests/ext/server.cjs: a repo added from the "+" (and refused the
// second time), an LNReader plugin browsed (popular, latest, search, filters), a novel's page, reading it
// from the site (chapters arriving as scrolled), fetching it whole; a Mangayomi repo and extension (chapters
// listed newest-first on the site, read first-to-last here); the bell: a chapter added on the site found
// by the check, the mark on the book; a site behind a browser check named as such; a Shosetsu repo
// recognised and listed as not runnable. node tests/ext/flow.cjs
const { chromium, devices } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process');
// (The pictures go to the temp folder, not into the repository.)
const SHOTDIR = require('path').join(require('os').tmpdir(), 'kr-ext-shots'); require('fs').mkdirSync(SHOTDIR, { recursive: true });
const DIST = path.resolve(__dirname, '../../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
const SITE = 'http://localhost:5403';
(async () => {
  await new Promise((r) => server.listen(5404, r));
  const mock = spawn('node', [path.join(__dirname, 'server.cjs'), '5403'], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 600));
  const browser = await chromium.launch(); const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'en' });
  // (Only this machine: any other address is refused, so the catalogues are unreachable as the test assumes, wherever it runs.)
  await ctx.route((u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), (r) => r.abort());
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404|503|ERR_|net::/.test(m.text())) errors.push(m.text()); });
  let fails = 0; const ok = (name, cond) => { console.log((cond ? 'ok  ' : 'FAIL'), name); if (!cond) fails++; };
  const base = 'http://localhost:5404/';
  const addRepo = async (url) => { await page.click('.sources-view .topbar-actions button[data-icon="plus"]'); await page.waitForSelector('.sheet input[type=url]'); await page.fill('.sheet input[type=url]', url); await page.click('.sheet .btn.primary'); await page.waitForTimeout(1500); };
  try {
    await page.goto(base); await page.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.sources.autoCheck', 'off'); }); await page.reload(); await page.waitForSelector('.library-view');
    await page.goto(base + '#/sources'); await page.waitForSelector('.sources-hub'); await page.waitForTimeout(300);
    ok('hub shows no repo by default, only the +', !!(await page.$('.repos-empty')) && !(await page.$('.repo-section')) && !!(await page.$('.topbar-actions button[data-icon="plus"]')));
    // An LNReader repo, from its index.
    await addRepo(`${SITE}/repo/plugins.min.json`);
    // (A repository added opens its list, to pick extensions from it: both added here.)
    await page.waitForSelector('.ext-pick-list', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('the repo\'s list opens, with language chips for the two languages', (await page.$$('.ext-pick-row')).length === 2 && (await page.$$('.sheet .ext-langs .chip')).length === 3);
    for (const b of await page.$$('.ext-pick-row .btn.primary')) { await b.click(); await page.waitForTimeout(400); }
    ok('… both extensions added from it', (await page.$$('.ext-pick-row .btn.tonal')).length === 2);
    await page.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove())); await page.waitForTimeout(300);
    await page.evaluate(() => location.reload()); await page.waitForSelector('.repo-section', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('repo section appears with the extensions added as its children', (await page.$$('.repo-section .ext-card')).length === 2 && /LNReader/.test(await page.$eval('.repo-head', (e) => e.textContent)) && /2 of 2/.test(await page.$eval('.repo-head', (e) => e.textContent)));
    // The same repo again: refused.
    await addRepo(`${SITE}/repo/plugins.min.json`); await page.waitForTimeout(300);
    ok('the same repo is refused', /already/.test(await page.$eval('.sheet', (e) => e.textContent)) && (await page.$$('.repo-section')).length === 1);
    await page.click('.sheet .sheet-close, .sheet button:has-text("Close")').catch(() => page.keyboard.press('Escape')); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove()));
    // A Mangayomi repo, from its site address (the index found at the usual names) — and a Shosetsu one.
    await addRepo(`${SITE}/myrepo`); await page.waitForSelector('.ext-pick-list', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('Mangayomi repo recognised: its one runnable JS novel extension offered (the Dart one not)', (await page.$$('.ext-pick-row')).length === 1);
    for (const b of await page.$$('.ext-pick-row .btn.primary')) { await b.click(); await page.waitForTimeout(400); }
    await page.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove())); await page.evaluate(() => location.reload()); await page.waitForSelector('.repo-section', { timeout: 15000 }); await page.waitForTimeout(300);
    ok('… added as the second repo\'s child', (await page.$$('.repo-section')).length === 2 && (await page.$$('.repo-section >> nth=1 >> .ext-card')).length === 1);
    await addRepo(`${SITE}/shosetsu/index.json`); await page.waitForTimeout(800);
    ok('Shosetsu repo recognised and not runnable', (await page.$$('.repo-section')).length === 3 && /Shosetsu/.test(await page.$eval('.repo-section >> nth=2 >> .repo-head', (e) => e.textContent)) && (await page.$$('.repo-section >> nth=2 >> .ext-card')).length === 0 && /cannot run|not run|run here/i.test(await page.$eval('.repo-section >> nth=2', (e) => e.textContent)));
    // One extension by the link to its code, no repository: a repo of its own, added at once.
    await page.click('.sources-view .topbar-actions button[data-icon="plus"]'); await page.waitForSelector('.sheet .add-kinds'); await page.click('.sheet .add-kinds button:nth-child(2)');
    await page.fill('.sheet input[type=url]', `${SITE}/repo/other.js`); await page.click('.sheet .btn.primary'); await page.waitForTimeout(1200);
    ok('an extension added by its own link stands as a repo of one, its card a child', (await page.$$('.repo-section')).length === 4 && /Other Site/.test(await page.$eval('.repo-section >> nth=3 >> .repo-head', (e) => e.textContent)) && (await page.$$('.repo-section >> nth=3 >> .ext-card')).length === 1 && /added by its link/.test(await page.$eval('.repo-section >> nth=3 >> .repo-head', (e) => e.textContent)));
    await page.click('.repo-section >> nth=3 >> .ext-card'); await page.waitForFunction(() => /Other Site/.test(document.querySelector('.topbar .title')?.textContent || ''), null, { timeout: 20000 }); await page.waitForTimeout(400);
    ok('… and it runs (its page opens)', /Other Site/.test(await page.$eval('.topbar .title', (e) => e.textContent)));
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.waitForTimeout(300);
    await page.$eval('.repo-section >> nth=3 >> .ext-card', (el) => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))); await page.waitForSelector('.sheet .dest-row.danger');
    await page.click('.sheet .dest-row.danger'); await page.click('.confirm-sheet .confirm-ok'); await page.waitForTimeout(600);
    ok('… removed from its menu, the repo of one with it', (await page.$$('.repo-section')).length === 3);
    await page.screenshot({ path: path.join(SHOTDIR, 'hub.png') });
    // Discover: AniList's trending light novels on the hub; a tap searches every source.
    {
      await page.route('https://graphql.anilist.co/**', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ data: { trending: { media: [{ id: 1, title: { english: 'Beta Blossom', romaji: 'Beta' }, coverImage: { large: '' }, averageScore: 81 }] }, popular: { media: [{ id: 2, title: { romaji: 'Alpha Ascension' } }] }, top: { media: [] } } }) }));
      await page.evaluate(() => localStorage.removeItem('kr.discover')); await page.reload(); await page.waitForSelector('.repo-section'); await page.waitForTimeout(1500);
      ok('Discover: not shown until an AniList account is linked', !(await page.$('.discover')));
      await page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); s.anilistEnabled = true; localStorage.setItem(k, JSON.stringify(s)); localStorage.setItem('kr.anilist.token', 'test'); localStorage.setItem('kr.anilist.user', JSON.stringify({ id: 1, name: 'Tester' })); }, 'kr.visual');
      await page.reload(); await page.waitForSelector('.discover .migrate-hit', { timeout: 15000 });
      const rows = await page.$$eval('.discover .discover-row h4', (es) => es.map((e) => e.textContent));
      await page.click('.discover .migrate-hit:has-text("Beta Blossom")'); await page.waitForFunction(() => /~all\?q=Beta/.test(location.hash), null, { timeout: 10000 });
      ok('Discover: trending and popular light novels from AniList; a tap searches every source', rows.length === 2 && /Trending/.test(rows[0]));
      await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section');
    }
    // The LNReader plugin: popular, latest, search, filters.
    await page.click('.repo-section >> nth=0 >> .ext-card >> nth=0'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(500);
    const popular = await page.$$eval('.src-grid .src-title', (els) => els.map((e) => e.textContent));
    ok('popular list, more pages loaded as scrolled', popular.length >= 3 && popular[0] === 'Alpha Ascension');
    // Paging as LNReader has it: a later page that fails is asked again (here once, then it answers); one that
    // keeps failing says so at the bottom, with a button, and the shelf goes on after it; a site that gives
    // page 1 for every page shows each novel once and stops.
    {
      const titles = () => page.$$eval('.src-grid .src-title', (els) => els.map((e) => e.textContent));
      const knob = (q) => page.evaluate((u) => fetch(u).then((r) => r.json()), `${SITE}/admin/knobs?${q}`);
      await knob('failPage=2&failTimes=1'); await page.reload(); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 });
      await page.waitForFunction(() => document.querySelectorAll('.src-grid .src-card').length >= 4, null, { timeout: 15000 }).catch(() => undefined);
      ok('a later page that failed once is asked again, the shelf whole', (await titles()).length === 4);
      await knob('failPage=2&failTimes=9'); await page.reload(); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 });
      await page.waitForSelector('.src-tail .empty', { timeout: 15000 }).catch(() => undefined);
      ok('… one that keeps failing says so at the bottom, not at the top', !!(await page.$('.src-tail .empty')) && !(await page.$('.src-status .empty')) && (await titles()).length === 2);
      await knob('failTimes=0'); await page.click('.src-tail .empty button:has-text("Try again"), .src-tail .empty button >> nth=0');
      await page.waitForFunction(() => document.querySelectorAll('.src-grid .src-card').length >= 4, null, { timeout: 15000 }).catch(() => undefined);
      ok('… and its button goes on with the shelf', (await titles()).length === 4 && !(await page.$('.src-tail .empty')));
      await knob('repeat=1'); await page.reload(); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(2500);
      const rep = await titles();
      ok('a site giving page 1 for every page: each novel once, and the shelf ends', rep.length === 2 && new Set(rep).size === 2);
      await knob('repeat=0&failPage=0'); await page.reload(); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(800);
    }
    ok('shelf chips popular/latest', (await page.$$('.src-shelves .chip')).length === 2);
    await page.click('.src-shelves .chip:has-text("Latest")'); await page.waitForTimeout(1200);
    ok('latest shelf reversed', (await page.$eval('.src-grid .src-title', (e) => e.textContent)) === 'Locked Legend');
    await page.fill('.src-search', 'beta'); await page.press('.src-search', 'Enter'); await page.waitForTimeout(1200);
    ok('search finds Beta', (await page.$$('.src-grid .src-card')).length === 1 && /Beta/.test(await page.$eval('.src-grid .src-title', (e) => e.textContent)));
    // One search, every source: the extension's row has Beta (the catalogues, unreachable here, go to the end).
    const here = await page.evaluate(() => location.hash);
    await page.evaluate(() => { location.hash = '#/sources'; }); await page.waitForSelector('.sources-hub');
    await page.click('.topbar-actions button[data-icon="search"]'); await page.waitForSelector('.gs-form input');
    await page.fill('.gs-form input', 'beta'); await page.press('.gs-form input', 'Enter');
    await page.waitForFunction(() => !!document.querySelector('.gs-card') && document.querySelector('.gs-status')?.hidden, null, { timeout: 30000 }).catch(() => {});
    const gs = await page.evaluate(() => ({ first: document.querySelector('.gs-found .gs-section .gs-head b')?.textContent, cards: [...document.querySelectorAll('.gs-found .gs-card')].map((e) => e.textContent), sections: document.querySelectorAll('.gs-section').length }));
    await page.screenshot({ path: path.join(SHOTDIR, 'globalsearch.png') });
    await page.click('.gs-card'); await page.waitForSelector('.src-details .src-head h2', { timeout: 20000 }).catch(() => {});
    const opened = await page.$eval('.src-details .src-head h2', (e) => e.textContent).catch(() => '');
    ok('search every source: each source a row, Beta found, its page opens', gs.cards.length >= 1 && gs.cards.every((c) => /Beta/.test(c)) && gs.sections >= 2 && /Beta/.test(opened));
    if (!(gs.cards.length >= 1 && /Beta/.test(opened))) console.log('  gs', JSON.stringify(gs), opened);
    await page.evaluate((h) => { location.hash = h; }, here); await page.waitForSelector('.src-grid .src-card'); await page.waitForTimeout(300);
    // Held on the shelf: the card's cover on its own.
    await page.waitForSelector('.src-grid .src-card .src-cover img', { timeout: 10000 }).catch(() => {});
    // Held (Mihon's long press in Browse): into the library at once — its chapters left on the site —, the tags asked.
    await page.dispatchEvent('.src-grid .src-card', 'contextmenu'); await page.waitForSelector('.sheet .btn.primary');
    await page.click('.sheet .btn.primary'); await page.waitForTimeout(1500);
    const added = await page.$eval('.src-grid .src-card', (e) => e.classList.contains('in-library')).catch(() => false);
    const inDb = await page.evaluate(async () => { const r = indexedDB.open('kurokawa'); return await new Promise((ok) => { r.onsuccess = () => { try { const q = r.result.transaction('books').objectStore('books').count(); q.onsuccess = () => ok(q.result); q.onerror = () => ok(-1); } catch { ok(-2); } }; r.onerror = () => ok(-3); }); });
    ok('held on a shelf: added to the library in one step, marked so', added, JSON.stringify({ added, inDb }));
    // Held again (in the library now): the sheet of choices, the cover among them.
    await page.dispatchEvent('.src-grid .src-card', 'contextmenu'); await page.waitForSelector('.sheet .dest-row');
    const viewRow = await page.$('.sheet .dest-row:has-text("View the cover")');
    if (viewRow) { await viewRow.click(); await page.waitForSelector('.cover-view img', { timeout: 5000 }).catch(() => {}); }
    ok('held on a shelf: «View the cover» opens it', !!viewRow && !!(await page.$('.cover-view img')));
    if (await page.$('.cover-view')) await page.click('.cover-view .lb-close'); else await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.click('.topbar-actions button[aria-label="Filters"]'); await page.waitForSelector('.sheet'); await page.waitForTimeout(200);
    ok('filter sheet shows the plugin filters', /Sort by/.test(await page.$eval('.sheet', (e) => e.textContent)) && /Genres/.test(await page.$eval('.sheet', (e) => e.textContent)));
    await page.click('.sheet .fs-head:has-text("Genres")'); await page.click('.sheet .fs-sec.open .fs-opt:has-text("Romance")'); await page.click('.sheet .fs-bar .btn.primary'); await page.waitForTimeout(1500);
    await page.evaluate(() => { location.hash = location.hash.replace(/\?.*$/, '').replace(/&v=.*$/, ''); }); await page.waitForTimeout(1200);
    ok('genre filter applied to the shelf', (await page.$$('.src-grid .src-card')).length === 1 && /Beta/.test(await page.$eval('.src-grid .src-title', (e) => e.textContent)));
    await page.screenshot({ path: path.join(SHOTDIR, 'browse.png') });
    // Reset the filter, open Alpha.
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('kr.src.ext:')) localStorage.removeItem(k); });
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.click('.repo-section >> nth=0 >> .ext-card >> nth=0'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(400);
    await page.click('.src-grid .src-card:has-text("Alpha")'); await page.waitForSelector('.src-details .src-chapters', { timeout: 20000 }); await page.waitForTimeout(300);
    const detail = await page.evaluate(() => ({ title: document.querySelector('.src-head h2').textContent, author: document.querySelector('.src-author-line')?.textContent, chapters: document.querySelectorAll('.novel-chapters li').length, tags: document.querySelectorAll('.src-tags .chip').length, first: document.querySelector('.novel-chapters li')?.textContent }));
    ok('novel page: title, author, 6 chapters, tags', detail.title === 'Alpha Ascension' && detail.author === 'A. Writer' && detail.chapters === 6 && detail.tags === 2 && /Chapter 1/.test(detail.first));
    await page.screenshot({ path: path.join(SHOTDIR, 'novel.png') });
    // The cover tapped: on its own (Mihon's cover view); not in the library, so share and save only.
    await page.click('.src-head .src-cover.big'); await page.waitForSelector('.cover-view img');
    const cv = await page.$$eval('.cover-view .cv-bar .icon-btn', (els) => els.map((e) => e.dataset.icon).join(','));
    await page.evaluate(() => { const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.krSaved = this.download; return c.call(this); }; });
    await page.click('.cover-view .icon-btn[data-icon="download"]'); await page.waitForTimeout(800);
    ok('cover view from the novel page: close, share, save; saving fetches the picture', cv === 'close,share,download' && /^Alpha Ascension\.png$/.test(await page.evaluate(() => window.krSaved || '')));
    await page.click('.cover-view .lb-close'); await page.waitForTimeout(200);
    // Read from the site.
    await page.click('.src-files .btn.primary'); await page.waitForSelector('.kr-webnovel', { timeout: 20000 }); await page.waitForTimeout(2500);
    const read = await page.evaluate(() => ({ chapters: document.querySelectorAll('.kr-webnovel .kr-novel-chapter').length, loaded: document.querySelectorAll('.kr-webnovel .kr-chap:not(.pending)').length, text: document.querySelector('.kr-webnovel .kr-chap:not(.pending)')?.textContent, ads: !!document.querySelector('.kr-webnovel .ads, .kr-webnovel script') }));
    ok('reading: chapters laid out, the first ones fetched, ads and scripts gone', read.chapters === 6 && read.loaded >= 2 && /Chapter 1\s+of Alpha/.test(read.text) && !read.ads);
    await page.screenshot({ path: path.join(SHOTDIR, 'read.png') });
    // The book is in the library with the online mark.
    await page.goto(base + '#/'); await page.waitForSelector('.library-view'); await page.waitForTimeout(600);
    ok('library shows the novel as online', !!(await page.$('.book-card .badge.online, .card .badge.online, .badge.online')));
    // Fetch the whole novel.
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.click('.repo-section >> nth=0 >> .ext-card >> nth=0'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(400);
    await page.click('.src-grid .src-card:has-text("Alpha")'); await page.waitForSelector('.src-files', { timeout: 20000 }); await page.waitForTimeout(300);
    ok('novel page knows the book is in the library', /In your library/.test(await page.$eval('.src-actions', (e) => e.textContent)));
    // (Fetched slowly here: the library, opened meanwhile, shows the novel dimmed under its progress, then clear.)
    await page.evaluate((u) => fetch(u), `${SITE}/admin/knobs?slowMs=700`);
    const novelAt = await page.evaluate(() => location.hash);
    await page.click('.src-files .btn.tonal'); await page.waitForTimeout(400);
    await page.evaluate(() => { location.hash = '#/'; }); await page.waitForSelector('.library-view'); await page.waitForTimeout(500);
    const busyShown = !!(await page.$('.book-card.busy .busy-veil .busy-bar'));
    await page.evaluate((u) => fetch(u), `${SITE}/admin/knobs?slowMs=0`);
    await page.waitForFunction(() => !document.querySelector('.book-card.busy'), null, { timeout: 20000 }).catch(() => undefined);
    ok('the library shows the novel dimmed under its progress while its chapters come, clear after', busyShown && !(await page.$('.book-card.busy')));
    await page.evaluate((h) => { location.hash = h; }, novelAt); await page.waitForSelector('.src-files', { timeout: 20000 }); await page.waitForTimeout(1500);
    ok('whole novel fetched for offline', /reads offline/.test(await page.$eval('.src-actions', (e) => e.textContent)));
    // The novel saved as an EPUB file: the card, every chapter, the package naming it.
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.src-files button:has-text("Save as EPUB")')]);
    const JSZip = require(path.join(__dirname, '../../node_modules/jszip'));
    const z = await JSZip.loadAsync(fs.readFileSync(await dl.path()));
    const opf = await z.file('OEBPS/content.opf').async('string'); const xhtml = Object.keys(z.files).filter((n) => /^OEBPS\/ch\d+\.xhtml$/.test(n));
    ok('saved as an EPUB: the card and every chapter, the title and author in the package', dl.suggestedFilename() === 'Alpha Ascension.epub' && (await z.file('mimetype').async('string')) === 'application/epub+zip' && /<dc:title>Alpha Ascension<\/dc:title>/.test(opf) && /A\. Writer/.test(opf) && xhtml.length === 7 && /Chapter 1 of Alpha/.test(await z.file('OEBPS/ch2.xhtml').async('string')) && /<nav/.test(await z.file('OEBPS/nav.xhtml').async('string')));
    if (xhtml.length !== 7) console.log('  epub:', dl.suggestedFilename(), JSON.stringify(Object.keys(z.files)));
    // A chapter tapped on the novel's page opens that chapter — found in the book by its address.
    await page.click('.novel-chapters li button:has-text("Chapter 4")'); await page.waitForSelector('.kr-webnovel', { timeout: 20000 }); await page.waitForTimeout(1500);
    const shownCh = await page.evaluate(() => [...document.querySelectorAll('.kr-novel-chapter')].filter((x) => !x.hidden && x.getBoundingClientRect().height > 0).map((x) => x.querySelector('.kr-chapter-title')?.textContent ?? ''));
    if (!(shownCh.length >= 1 && /Chapter 4/.test(shownCh[0]))) console.log('  shown:', JSON.stringify(shownCh), await page.evaluate(() => location.hash), await page.evaluate(() => [...document.querySelectorAll('.novel-chapters li')].length));
    ok('a chapter tapped on the novel\'s page opens that chapter', shownCh.length >= 1 && /Chapter 4/.test(shownCh[0]));
    // Every picture of the novel's chapters, from its page.
    await page.goBack(); await page.waitForSelector('.src-files', { timeout: 20000 }); await page.waitForTimeout(500);
    await page.click('.src-files button:has-text("Pictures in its chapters")'); await page.waitForSelector('.gallery-grid img', { timeout: 20000 }).catch(() => undefined);
    ok('"Pictures in its chapters": each chapter\'s picture in the gallery', (await page.$$('.gallery-grid button')) .length >= 6);
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.click('.repo-section >> nth=0 >> .ext-card >> nth=0'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(400);
    // A chapter the site has inside a form (and a <template>): read whole, not cut where the form begins.
    await page.evaluate((u) => fetch(u), `${SITE}/admin/knobs?formWrap=1`);
    await page.click('.src-grid .src-card:has-text("Gamma")'); await page.waitForSelector('.src-files', { timeout: 20000 }); await page.waitForTimeout(300);
    await page.click('.src-files .btn.primary'); await page.waitForSelector('.kr-webnovel', { timeout: 20000 }); await page.waitForFunction(() => /paragraph two/.test(document.querySelector('.kr-chap:not(.pending)')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => undefined);
    const gtext = await page.evaluate(() => document.querySelector('.kr-chap:not(.pending)')?.textContent ?? '');
    ok('a chapter inside a form on the site is read whole', /begins here/.test(gtext) && /paragraph two/.test(gtext) && /And ends/.test(gtext));
    await page.evaluate((u) => fetch(u), `${SITE}/admin/knobs?formWrap=0`);
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.click('.repo-section >> nth=0 >> .ext-card >> nth=0'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(400);
    await page.click('.src-grid .src-card:has-text("Alpha")'); await page.waitForSelector('.src-files', { timeout: 20000 }); await page.waitForTimeout(300);
    // A chapter arrives on the site; the check finds it.
    await page.evaluate((site) => fetch(site + '/admin/add-chapter?slug=alpha').then((r) => r.json()), SITE);
    // (The bell shows only once something waits: the check is asked for from Settings, whose section shows for the followed work.)
    await page.goto(base + '#/settings'); await page.waitForSelector('.upd-card:not([hidden])', { timeout: 10000 }); await page.evaluate(() => document.querySelector('.upd-card').classList.remove('collapsed'));
    await page.click('.upd-card .upd-check .btn'); await page.waitForTimeout(3500);
    await page.goto(base + '#/sources'); await page.waitForSelector('.bell-btn:not([hidden])', { timeout: 10000 }); await page.waitForTimeout(300);
    await page.click('.bell-btn'); await page.waitForSelector('.sheet'); await page.waitForTimeout(200);
    const sheet = await page.$eval('.sheet', (e) => e.textContent);
    ok('check finds the new chapter', /New chapters/.test(sheet) && /Alpha Ascension/.test(sheet));
    ok('bell carries the count', (await page.$eval('.bell-btn .count', (e) => e.textContent).catch(() => '')) === '1');
    await page.screenshot({ path: path.join(SHOTDIR, 'bell.png') });
    await page.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove()));
    await page.goto(base + '#/'); await page.waitForSelector('.library-view'); await page.waitForTimeout(600);
    ok('library marks the book with (!) and the count', (await page.$eval('.badge.alert', (e) => e.textContent).catch(() => '')) === '!1');
    await page.screenshot({ path: path.join(SHOTDIR, 'library.png') });
    // Opening the book clears the mark and shows the new chapter.
    await page.click('.badge.alert'); await page.waitForSelector('.kr-webnovel', { timeout: 20000 }); await page.waitForTimeout(800);
    ok('the new chapter is in the book', (await page.$$('.kr-webnovel .kr-novel-chapter')).length === 7);
    await page.goto(base + '#/'); await page.waitForSelector('.library-view'); await page.waitForTimeout(600);
    ok('mark gone once opened', !(await page.$('.badge.alert')));
    // Moved to another source (the Mangayomi extension of the same site): its place and offline chapters go with it.
    {
      const idb = (fn) => page.evaluate(`new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const st = r.result.transaction('books', 'readwrite').objectStore('books'); const q = st.getAll(); q.onsuccess = () => { const b = q.result.find((x) => x.title === 'Alpha Ascension'); (${fn})(b, st); res(b && { id: b.id, src: b.remote && b.remote.source, rid: b.remote && b.remote.id, toc: b.progress && b.progress.toc, ch: b.progress && b.progress.chapter, n: b.chapters, online: b.remote && b.remote.online }); }; }; })`);
      const before = await idb(`(b, st) => { b.progress = { bookId: b.id, toc: 4, chapter: 3, block: 12, pct: 0.5 }; st.put(b); }`);
      await page.reload(); await page.waitForSelector('.library-view'); await page.waitForTimeout(400);
      await page.goto(base + '#/book/' + before.id); await page.waitForSelector('.book-tiles');
      await page.click('.book-tiles .book-tile:has-text("Migrate")'); await page.waitForSelector('.migrate-sheet .migrate-hit', { timeout: 30000 });
      const srcs = await page.$$eval('.migrate-sheet .migrate-src h4', (es) => es.map((e) => e.textContent));
      await page.click('.migrate-sheet .migrate-src:has-text("Mangayomi") .migrate-hit:has-text("Alpha")'); await page.click('.confirm-sheet .confirm-ok');
      await page.waitForFunction(() => !document.querySelector('.migrate-sheet'), null, { timeout: 30000 }); await page.waitForTimeout(800);
      const after = await idb('() => {}');
      ok('a library novel moved to another source: the Mangayomi one, its place carried over (chapter 4), still the same book', srcs.some((x) => /Mangayomi/.test(x)) && after.id === before.id && after.src !== before.src && /^ext:/.test(after.src) && after.toc === 4 && after.ch === 3, { before, after, srcs });
    }
    // The Mangayomi extension.
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.click('.repo-section >> nth=1 >> .ext-card:not(.off)'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 }); await page.waitForTimeout(400);
    ok('Mangayomi extension browses popular', (await page.$$('.src-grid .src-card')).length >= 3);
    await page.click('.topbar-actions button[aria-label="Filters"]'); await page.waitForSelector('.sheet'); await page.waitForTimeout(200);
    ok('Mangayomi filters shown', /Status/.test(await page.$eval('.sheet', (e) => e.textContent)));
    await page.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove()));
    await page.click('.src-grid .src-card:has-text("Beta")'); await page.waitForSelector('.src-details .src-chapters', { timeout: 20000 }); await page.waitForTimeout(300);
    const my = await page.evaluate(() => ({ chapters: document.querySelectorAll('.novel-chapters li').length, first: document.querySelector('.novel-chapters li')?.textContent, status: document.querySelector('.src-chips')?.textContent }));
    ok('Mangayomi novel: chapters in reading order, status', my.chapters === 4 && /Chapter 1/.test(my.first) && /Completed/.test(my.status));
    // Chapters picked (a long press), the ones between added, fetched for offline: marked afterwards.
    // (A right-click, which brings its own pointer events: a second bare «contextmenu» a moment after a hold is taken for that
    // hold's duplicate and dropped on purpose — src/ui/hold.ts.)
    await page.click('.novel-chapters li:nth-child(2) button', { button: 'right' }); await page.waitForTimeout(150);
    await page.click('.novel-chapters li:nth-child(4) button', { button: 'right' }); await page.waitForTimeout(150);
    const picked2 = (await page.$$('.novel-chapters button.on')).length;
    await page.click('.chapter-sel button[title="Select the chapters between"]'); await page.waitForTimeout(150);
    const picked3 = (await page.$$('.novel-chapters button.on')).length;
    await page.click('.chapter-sel .btn.primary'); await page.waitForTimeout(3000);
    const haveN = (await page.$$('.novel-chapters button.have')).length;
    ok('chapters picked by a long press, the ones between added, and fetched for offline', picked2 === 2 && picked3 === 3 && haveN === 3 && !(await page.$$('.chapter-sel:not([hidden])')).length);
    if (!(picked2 === 2 && picked3 === 3 && haveN === 3)) console.log('  picked:', picked2, picked3, haveN);
    // The offline copy of one of them let go: its mark gone, the others kept.
    await page.dispatchEvent('.novel-chapters li:nth-child(3) button', 'contextmenu'); await page.waitForTimeout(150);
    await page.click('.chapter-sel button[title="Remove the offline copies"]'); await page.waitForTimeout(1200);
    ok('the offline copy of a picked chapter removed, the others kept', (await page.$$('.novel-chapters button.have')).length === 2 && !(await page.$('.novel-chapters li:nth-child(3) button.have')));
    // Read marks and bookmarks (LNReader's and Mihon's): two chapters marked read, one bookmarked; the filters.
    const rows = () => page.$$eval('.novel-chapters li', (els) => els.map((e) => (e.className || '-') + (e.querySelector('.star') ? '*' : '') + (e.querySelector('.have') ? '+' : '')));
    await page.dispatchEvent('.novel-chapters li:nth-child(1) button', 'contextmenu'); await page.waitForTimeout(100);
    await page.click('.novel-chapters li:nth-child(2) button'); await page.waitForTimeout(100);
    await page.click('.chapter-sel button[title="Mark read"]'); await page.waitForTimeout(600);
    await page.dispatchEvent('.novel-chapters li:nth-child(4) button', 'contextmenu'); await page.waitForTimeout(100);
    await page.click('.chapter-sel button[title="Bookmark"]'); await page.waitForTimeout(600);
    const marked = await rows();
    await page.click('.src-chapter-tools button[data-icon="filter"]'); await page.waitForTimeout(200);
    const unreadOnly = (await page.$$('.novel-chapters li')).length;
    await page.click('.src-chapter-tools button[data-icon="filter"]'); await page.click('.src-chapter-tools button[data-icon="bookmark"]'); await page.waitForTimeout(200);
    const starredOnly = await rows();
    await page.click('.src-chapter-tools button[data-icon="bookmark"]'); await page.click('.src-chapter-tools button[data-icon="sortAsc"]'); await page.waitForTimeout(200);
    const lastFirst = await page.$eval('.novel-chapters li button', (e) => e.textContent);
    await page.click('.src-chapter-tools button[data-icon="sortAsc"]'); await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTDIR, 'chapters.png') });
    ok('chapters marked read and bookmarked; hide read, bookmarked only, newest first', /read/.test(marked[0]) && /read/.test(marked[1]) && /\*/.test(marked[3]) && unreadOnly === marked.length - 2 && starredOnly.length === 1 && /\*/.test(starredOnly[0]) && !/Chapter 1\b/.test(lastFirst));
    if (!(unreadOnly === marked.length - 2 && starredOnly.length === 1)) console.log('  rows', marked, unreadOnly, starredOnly, lastFirst);
    await page.click('.src-files .btn.primary'); await page.waitForSelector('.kr-webnovel', { timeout: 20000 }); await page.waitForTimeout(2500);
    ok('Mangayomi chapter text read', /Chapter 1\s+of Beta/.test(await page.$eval('.kr-webnovel .kr-chap:not(.pending)', (e) => e.textContent).catch(() => '')));
    // Extension settings sheet.
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.click('.repo-section >> nth=1 >> .ext-card:not(.off)'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 });
    await page.click('.topbar-actions button[aria-label="Extension settings"]'); await page.waitForSelector('.sheet'); await page.waitForTimeout(200);
    ok('extension settings list the site address', /Site address/.test(await page.$eval('.sheet', (e) => e.textContent)));
    ok('… and how fast its chapters are fetched (at once, pause)', /Chapters at once/.test(await page.$eval('.sheet', (e) => e.textContent)) && /Pause after each chapter/.test(await page.$eval('.sheet', (e) => e.textContent)));
    await page.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove()));
    // A site behind a browser check.
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section'); await page.click('.repo-section >> nth=0 >> .ext-card >> nth=0'); await page.waitForSelector('.src-grid .src-card', { timeout: 20000 });
    await page.click('.src-shelves .chip:has-text("Latest")'); await page.waitForTimeout(1200);
    await page.click('.src-grid .src-card:has-text("Locked")'); await page.waitForTimeout(2500);
    ok('browser check named, with the way through', /make sure you’re a person/.test(await page.$eval('.src-details', (e) => e.textContent)) && /Confirm I’m human/.test(await page.$eval('.src-details .btn.primary', (e) => e.textContent)));
    // Removing a repo.
    await page.goto(base + '#/sources'); await page.waitForSelector('.repo-section');
    await page.click('.repo-section >> nth=2 >> .repo-head button[data-icon="more"]'); await page.waitForSelector('.sheet'); await page.click('.sheet .btn.danger'); await page.click('.confirm-sheet .confirm-ok'); await page.waitForTimeout(600);
    ok('repo removed', (await page.$$('.repo-section')).length === 2);
  } finally { console.log(`\n${fails ? fails + " failed" : "all passed"}; errors`, errors); await browser.close(); server.close(); mock.kill(); process.exitCode = fails || errors.length ? 1 : 0; }
})();

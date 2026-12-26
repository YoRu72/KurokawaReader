// node tests/uilibrary.cjs: how the library's screens read and look, kept as they were put right.
//  1. The two tags the app keeps for itself (Favourites, To read) are named wherever tags are written, never as their signs.
//  2. Dates, digits, percentages and lists of names follow the interface's language, not the device's.
//  3. What AniList says of a work (NOVEL, RELEASING…) is said in words.
//  4. The rating's stars are in the app's colour, and a finger's size on a phone; the review card's choices show no tick box.
//  5. A catalogue's language is a name, and an address stays left to right.
//  6. Rows of buttons are even: no tool alone on a line, a book's actions in columns, the selection bar's words whole.
//  7. A name in the other writing direction begins where its row begins; a number stands over its label; an empty field's
//     placeholder runs in the interface's direction.
// The books are made here; nothing is fetched.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };

/** Books put straight into the library: one with everything a book can carry, and a few plain ones. */
const seed = async () => {
  const day = 864e5, now = Date.now();
  const B = (id, title, o = {}) => ({ id, title, format: 'epub', fileName: `${id}.epub`, size: 1.4e6, addedAt: now - day * 9, bookmarks: [], highlights: [], ...o });
  const books = [
    B('b1', 'The Lantern Keeper of the Northern Harbour', { author: 'A. Montgomery', lastOpenedAt: now - day * 5, progress: { bookId: 'b1', pct: 0.42 }, rating: 4, review: 'A slow, quiet book.', tags: ['★', '◷', 'Evenings', 'History'], pageCount: 312,
      stats: { ms: 4e6, words: 9000, sessions: 3, pages: 40, days: { [new Date(now - day).toISOString().slice(0, 10)]: { ms: 9e5, words: 3000, pct: 0.1, sessions: 1 } } },
      track: { service: 'anilist', media: { id: 1, title: 'The Lantern Keeper', format: 'NOVEL', status: 'RELEASING', year: 2019, score: 81, chapters: 40, url: 'https://anilist.co/manga/1' }, entry: { id: 3, status: 'CURRENT', progress: 12, score: 7 }, updatedAt: now, reviewCheckedAt: now } }),
    B('b2', 'Harbour Tales', { author: 'M. Okafor', tags: ['◷'], pageCount: 14, progress: { bookId: 'b2', pct: 0.3 } }), B('b3', 'Night Watch'), B('b4', 'Paper Boats')];
  await new Promise((res, rej) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => { const tx = q.result.transaction(['books'], 'readwrite'); for (const b of books) tx.objectStore('books').put(b); tx.oncomplete = res; tx.onerror = rej; }; });
};
/** A colour's hue lies among the yellows, ambers and oranges (and it is a colour, not a grey). */
const yellowish = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; if (M < 60 || d / M < 0.35) return false; let h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; return h > 22 && h < 68; };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }, PC = { viewport: { width: 1440, height: 900 } };
  const open = async (o, lang) => {
    const ctx = await br.newContext({ ...o, locale: 'en-US', serviceWorkers: 'block' }); const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => { p.said = d.message(); void d.dismiss(); });
    await p.route('**/*', (r) => (r.request().url().startsWith(base) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()));
    await p.addInitScript((l) => { if (!localStorage.getItem('kr.lang')) { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.visual', JSON.stringify({ anilistEnabled: true, libraryView: 'cards' })); localStorage.setItem('kr.anilist.token', 'T'); localStorage.setItem('kr.anilist.user', JSON.stringify({ id: 7, name: 'Reader', scoreFormat: 'POINT_10' })); } localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.welcomed', '1'); }, lang);
    await p.goto(base); await p.waitForSelector('.library-view'); await p.evaluate(seed); await p.reload(); await p.waitForSelector('.book-card[data-book=b1]'); return p;
  };
  const top = (p) => p.evaluate(() => [...document.querySelectorAll('.sheet')].pop()?.textContent ?? '');
  const close = (p) => p.evaluate(() => { document.querySelectorAll('.sheet').forEach((s) => s.__close?.()); });
  const button = (p, icon) => p.evaluate((i) => document.querySelector(`.library-view [data-icon="${i}"]`).click(), icon);
  /** An action of the selection bar for the book `id`, the ones behind «More» included; found by its icon's drawing. */
  const act = async (p, id, label) => {
    await p.evaluate(() => { if (!document.querySelector('.selection-bar:not([hidden])')) document.querySelector('.library-tools .tool-btn[aria-pressed]').click(); });
    await p.evaluate((id) => { const c = document.querySelector(`.book-card[data-book="${id}"]`); if (c.getAttribute('aria-selected') !== 'true') c.click(); }, id);
    const bar = p.locator('.selection-bar .sel-act'); const direct = bar.filter({ hasText: label });
    if (await direct.count()) await direct.first().click(); else { await bar.last().click(); await p.locator('.sheet .dest-row', { hasText: label }).first().click(); }
    await p.waitForTimeout(300);
  };

  /** What the element's words take on the screen, not its box. */
  const INK = 'window.ink = (el) => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); }';

  // The filter: a switch for every choice of which several can be on; it is seen to move, and «Clear filters» is there only while it has work.
  {
    const p = await open(PHONE, 'en'); await p.click('.filter-btn'); const sheet = p.locator('.lib-sheet-panel').last(); await sheet.waitFor();
    const clear = sheet.locator('.btn.tonal'), look = () => p.evaluate(() => ({ status: JSON.parse(localStorage.getItem('kr.visual')).statusFilter, cards: document.querySelectorAll('.library-view .book-card').length, h: Math.min(...[...document.querySelectorAll('.lib-sheet-panel .switch-row')].map((x) => x.offsetHeight)) }));
    ok('a filter of several choices is switches, no tick boxes', await sheet.locator('.switch-row input[role=switch]').count() >= 3 && !await sheet.locator('.lib-box:not(.one)').count());
    ok('nothing chosen: no «Clear filters»', !await clear.isVisible());
    const row = sheet.locator('.switch-row').filter({ hasText: /^In progress$/ }), box = row.locator('input'); await box.evaluate((x) => { x.mark = 1; }); await row.click(); let v = await look();
    ok('the switch stays the same one, on, and the library is filtered', await box.evaluate((x) => x.checked && x.mark === 1) && v.status.join() === 'reading' && v.cards === 2 && v.h >= 48, v);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    await clear.click(); v = await look(); ok('«Clear filters» puts every switch off', !v.status.length && v.cards === 4 && !await sheet.locator('input:checked').count() && !await clear.isVisible(), v);
    await p.context().close();
  }
  // A phone, in Arabic.
  {
    const p = await open(PHONE, 'ar'); await p.evaluate(INK);
    for (const width of [360, 412]) {
      await p.setViewportSize({ width, height: 800 }); await p.waitForTimeout(150);
      const rows = await p.evaluate(() => { const m = new Map(); for (const b of document.querySelectorAll('.library-tools :is(.tool-btn, .sort-btn)')) { const r = b.getBoundingClientRect(); if (!r.width) continue; const k = Math.round(r.top); m.set(k, [...(m.get(k) ?? []), { w: Math.round(r.width), h: Math.round(r.height), icon: b.matches('.tool-btn') }]); } return [...m.values()]; });
      ok(`the library's tools at ${width}: a finger's size, one height, none alone on a line`, rows.flat().every((b) => b.h === 48 && b.w >= 48) && rows.every((row) => row.length > 1 || !row[0].icon), rows);
    }
    await p.setViewportSize(PHONE.viewport);
    await button(p, 'chart'); await p.waitForSelector('.stats-tile');
    const tiles = await p.evaluate(() => [...document.querySelectorAll('.stats-tile')].map((x) => Math.round(ink(x.querySelector('b')).right - ink(x.querySelector('span')).right)));
    ok('a number of the statistics stands over its label', tiles.length === 6 && tiles.every((d) => Math.abs(d) <= 3), tiles); await close(p);
    const badge = await p.evaluate(() => document.querySelector('.book-card[data-book=b1] .badge.pct')?.textContent ?? '');
    ok('a percentage is written as Arabic writes it', badge === '42٪' || /^42‎?٪‎?/.test(badge), badge);
    await button(p, 'clock'); await p.waitForSelector('.history-row');
    const field = () => p.evaluate(() => getComputedStyle(document.querySelector('.history-sheet input[type=search]')).direction);
    const empty = await field(); await p.fill('.history-sheet input[type=search]', 'lantern'); const typed = await field(); await p.fill('.history-sheet input[type=search]', ''); await p.waitForSelector('.history-row');
    ok('an empty field’s placeholder runs as Arabic does, typed English as English does', empty === 'rtl' && typed === 'ltr', { empty, typed });
    const hist = await top(p); ok('the history speaks Arabic with the interface’s digits', !/[٠-٩]/.test(hist) && /[ء-ي]/.test(await p.locator('.history-day').first().textContent()), hist); await close(p);
    await act(p, 'b1', 'الوسوم'); const tags = await top(p);
    ok('the tags’ sheet names «To read»', !tags.includes('◷') && !tags.includes('★'), tags); await close(p);
    await act(p, 'b1', 'التفاصيل'); const det = await top(p); ok('so do a book’s details', !det.includes('◷') && !det.includes('★ ·'), det);
    const gap = await p.evaluate(() => { const [a, b] = document.querySelectorAll('.sheet table tr:first-child td'); const r = (el) => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); }; const x = r(a), y = r(b); return Math.max(x.left - y.right, y.left - x.right); });
    ok('a label stands apart from its value', gap >= 8, gap);
    const acts = await p.evaluate(() => [...document.querySelectorAll('.details-acts > .btn')].map((b) => { const r = b.getBoundingClientRect(); return { x: Math.round(r.left), w: Math.round(r.width), h: r.height }; }));
    ok('a book’s actions stand in even columns, a finger’s size', acts.length > 5 && new Set(acts.map((a) => a.w)).size <= 2 && new Set(acts.map((a) => a.x)).size <= 3 && acts.every((a) => a.h >= 48) && await p.evaluate(() => document.querySelectorAll('.details-sheet .sheet-actions > .btn').length === 1), acts);
    const star = await p.evaluate(() => { const on = document.querySelector('.sheet .stars .star.on'), r = on.getBoundingClientRect(); return { color: getComputedStyle(on).color, w: r.width, h: r.height, wide: document.querySelector('.sheet .stars').getBoundingClientRect().right <= innerWidth }; });
    ok('the rating’s stars: a finger’s size, not yellow', star.w >= 48 && star.h >= 48 && star.wide && !yellowish(star.color), star); await close(p);
    await act(p, 'b1', 'تحويل'); await p.waitForSelector('.conv-pdf-opts .pick-btn');
    const conv = await p.evaluate(() => ({ picks: [...document.querySelectorAll('.conv-pdf-opts .pick-btn')].map((b) => { const r = b.getBoundingClientRect(), l = b.closest('label').getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width), in: r.left >= l.left - 1 && r.right <= l.right + 1 && r.right <= innerWidth }; }), native: document.querySelectorAll('.sheet select').length, ext: [...document.querySelectorAll('.sheet small')].filter((x) => /^\.\w+$/.test(x.textContent)).map((x) => x.dir) }));
    ok('the converter’s two pickers alike, a finger high and inside the sheet, and «.docx» keeps its dot in front', conv.picks.length === 2 && !conv.native && conv.picks.every((b) => b.in && b.h >= 48 && Math.abs(b.w - conv.picks[0].w) <= 1) && conv.ext.length > 3 && conv.ext.every((d) => d === 'ltr'), conv); await close(p);
    await p.evaluate(() => { location.hash = '#/book/b1'; }); await p.waitForSelector('.book-hero'); const page = await p.evaluate(() => document.querySelector('.view').textContent);
    ok('the book’s page names its tags and its progress', !page.includes('◷') && page.includes('42') && !page.includes('٪42'), page.slice(0, 300));
    await p.evaluate(() => document.querySelectorAll('.book-tile')[2].click()); await p.waitForSelector('.track-head');
    const head = await p.evaluate(() => document.querySelector('.track-head .src').textContent); ok('AniList’s words are said in Arabic', !/[A-Z_]{4,}/.test(head) && /رواية/.test(head), head); await close(p);
    await p.evaluate(() => document.querySelectorAll('.book-tile')[1].click()); await p.waitForSelector('.book-days'); const info = await top(p); ok('the reading days have no English unit', !/w\/m/.test(info), info.slice(-300));
    await p.context().close();
  }
  // A computer, in Japanese, on a device set to English.
  {
    const p = await open(PC, 'ja'); await button(p, 'clock'); await p.waitForSelector('.history-day');
    const day = await p.locator('.history-day').first().textContent(); ok('a day in the history is in the interface’s language, not the device’s', /月.*日/.test(day), day);
    await p.context().close();
  }
  // A computer, in Arabic: the page's heading and the book being read begin at the right, as everything under them does.
  {
    const p = await open(PC, 'ar'); await p.evaluate(INK); await p.waitForSelector('.resume-card:not([hidden]) .bt');
    const at = await p.evaluate(() => { const end = (e) => e.getBoundingClientRect().right - parseFloat(getComputedStyle(e).paddingRight); const hero = document.querySelector('.library-hero'), text = document.querySelector('.resume-card .bt'); return { heading: end(hero) - ink(hero.querySelector('.display')).right, title: end(text) - ink(text).right, fits: ink(text).width < text.clientWidth }; });
    ok('on a computer in Arabic the heading and the title being read begin at the right', Math.abs(at.heading) < 4 && Math.abs(at.title) < 4 && at.fits, at);
    await p.context().close();
  }
  // A computer, in English.
  {
    const p = await open(PC, 'en'); await p.evaluate(INK);
    await p.evaluate(() => document.querySelector('.library-tools .tool-btn[aria-pressed]').click()); await p.click('.book-card[data-book=b2]'); await p.waitForSelector('.selection-bar .sel-act:not(:disabled)');
    const bar = await p.evaluate(() => { const b = document.querySelector('.selection-bar').getBoundingClientRect(); return { left: b.left, right: b.right, rail: parseFloat(getComputedStyle(document.querySelector('#app')).paddingLeft), all: ink(document.querySelector('.sel-head .btn')).height, cut: [...document.querySelectorAll('.sel-act span')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent) }; });
    ok('the selection bar: its words whole, over the books and not the sidebar', !bar.cut.length && bar.all < 26 && bar.rail > 0 && bar.left >= bar.rail && bar.right <= 1440, bar);
    await p.evaluate(() => { const c = document.querySelector('.selection-bar [data-icon=close]'); (c ?? document.querySelector('.library-tools .tool-btn[aria-pressed]')).click(); });
    await p.evaluate(() => { document.documentElement.dataset.cardLook = 'list'; });
    const list = await p.evaluate(() => [...document.querySelectorAll('.book-card .cover')].map((c) => { const r = c.getBoundingClientRect(); return { title: [...c.querySelectorAll('.gen .t')].some((x) => x.getClientRects().length), cut: [...c.querySelectorAll('.badge')].some((b) => { const q = b.getBoundingClientRect(); return b.scrollWidth > b.clientWidth + 1 || q.left < r.left || q.right > r.right; }) }; }));
    ok('in rows, a small cover repeats no title and its badges are whole', list.length > 3 && list.every((c) => !c.title && !c.cut), list); await p.evaluate(() => { document.documentElement.dataset.cardLook = 'comfortable'; });
    await act(p, 'b1', 'Details'); await p.waitForSelector('.details-acts > .btn');
    const rows = await p.evaluate(() => { const all = [...document.querySelectorAll('.details-acts > .btn')], by = {}; for (const b of all) { const y = Math.round(b.getBoundingClientRect().top); (by[y] ??= []).push(b.getBoundingClientRect().width); } return { n: Object.values(by).map((r) => r.length), last: Object.values(by).at(-1)[0], whole: document.querySelector('.details-acts').clientWidth }; });
    ok('a book’s actions on a computer: no lone button on the last row', rows.n.at(-1) > 1 || rows.last >= rows.whole - 1, rows); await close(p);
    await act(p, 'b1', 'Rate & review'); await p.waitForSelector('.review-text');
    await p.locator('.sheet-actions .btn', { hasText: 'Share as an image' }).or(p.locator('.sheet-actions .btn').nth(-2)).first().click(); await p.waitForSelector('.review-opts [data-show]');
    const chips = await p.evaluate(() => [...document.querySelectorAll('.review-opts [data-show][aria-pressed]')].map((c) => ({ on: c.getAttribute('aria-pressed') === 'true', seen: !!c.querySelector('input'), bg: getComputedStyle(c).backgroundColor })));
    const lit = new Set(chips.filter((c) => c.on).map((c) => c.bg)), unlit = new Set(chips.filter((c) => !c.on).map((c) => c.bg));
    ok('the review card’s choices are lit chips, no tick box', chips.length > 2 && chips.every((c) => !c.seen) && [...lit].every((c) => !unlit.has(c)), chips);
    ok('nothing of the review card’s choices is past the sheet’s edge', await p.evaluate(() => [...document.querySelectorAll('.review-opts')].every((r) => r.scrollWidth <= r.clientWidth + 1))); await close(p);
    await p.evaluate(() => { location.hash = '#/catalog'; }); await p.waitForSelector('.catalog-hint'); await p.locator('.topbar-actions button').click(); await p.waitForSelector('.sheet input[type=url]');
    ok('a catalogue’s address stays left to right', await p.evaluate(() => document.querySelector('.sheet input[type=url]').dir === 'ltr'));
    await p.context().close();
  }
  // The sort button's words stay inside it, whatever the order chosen is called (they ran under the filter's button).
  for (const lang of ['en', 'ar']) {
    const p = await open(PHONE, lang); await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('kr.visual')); localStorage.setItem('kr.visual', JSON.stringify({ ...v, librarySort: 'title' })); }); await p.reload(); await p.waitForSelector('.book-card[data-book=b1]'); await p.waitForTimeout(400);
    const s = await p.evaluate(() => { const b = document.querySelector('.library-tools .sort-btn'), B = b.getBoundingClientRect(), w = b.querySelector('span').getBoundingClientRect(); return { words: b.textContent, b: [B.left, B.right], w: [w.left, w.right] }; });
    ok(`${lang}: the sort button's words are inside it`, s.w[0] >= s.b[0] && s.w[1] <= s.b[1], s); await p.context().close();
  }
  ok('no script error', !errors.length, errors);
  await br.close(); server.close(); console.log(fails ? `${fails} failed` : 'all good'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

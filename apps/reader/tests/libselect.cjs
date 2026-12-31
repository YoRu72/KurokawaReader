// node tests/libselect.cjs: choosing books in the library (src/views/library.ts) — «Select all» chooses what is listed
// now (a search's books, not the whole library), books no longer listed after the search changes are let go, and
// deleting many says how many and that it cannot be undone. The list stays where it was read when it is drawn again: a
// selection begun and ended, a favourite, a pin, a book come, marked as read or deleted; another list starts at its top.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist'); const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
// (Small books made here: the sample books are not in the repository.)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-libselect-'));
const names = ['apple one', 'apple two', 'apple three', 'apple four', 'apple five', 'pear', 'plum'];
const files = names.map((n) => { const f = path.join(dir, `${n}.txt`); fs.writeFileSync(f, `${n}\n\n` + `Words of ${n}. `.repeat(30)); return f; });
(async () => {
  await new Promise((r) => server.listen(0, r)); const port = server.address().port;
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1000, height: 900 }, locale: 'en' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const dialogs = []; p.on('dialog', (d) => { dialogs.push(d.message()); void d.accept(); });
  await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', files); await p.waitForFunction((n) => document.querySelectorAll('.book-card[data-book]').length >= n, files.length, { timeout: 60000 }); await p.waitForTimeout(500);
  const count = () => p.$eval('.sel-count', (e) => e.textContent).catch(() => '');
  const search = async (q) => { await p.fill('.library-view input[type=search]', q); await p.waitForTimeout(700); };
  await search('apple');
  ok('the search lists the five apples', (await p.$$('.book-card[data-book]')).length === 5, (await p.$$('.book-card[data-book]')).length);
  await p.click('.library-view [aria-label="Select"]'); await p.waitForSelector('.sel-head');
  await p.click('.sel-head .btn:has-text("Select all")'); await p.waitForTimeout(200);
  ok('«Select all» under a search chooses the five listed, not all seven', /^5 selected/.test(await count()), await count());
  ok('and then offers «Select none»', (await p.$('.sel-head .btn:has-text("Select none")')) !== null);
  // The search narrowed: the books no longer listed let go.
  await search('apple two');
  ok('narrowing the search lets go of the books no longer listed', /^1 selected/.test(await count()), await count());
  await search('apple');
  ok('widening it again does not bring them back', /^1 selected/.test(await count()), await count());
  await p.click('.sel-head .btn:has-text("Select all")'); await p.waitForTimeout(200);
  // Delete: the five, said with their number, and that it cannot be undone.
  await p.evaluate(() => { const b = [...document.querySelectorAll('.sel-act, .dest-row')].find((x) => /Delete/.test(x.textContent)); if (b) b.click(); else [...document.querySelectorAll('.sel-act')].find((x) => /More/.test(x.textContent)).click(); });
  // (The app's own dialog — src/ui/deletebooks.ts —, behind «More» on a narrow bar.)
  if (!(await p.$('.del-sheet'))) { await p.waitForSelector('.sheet .dest-row'); await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row')].find((x) => /Delete/.test(x.textContent)).click()); }
  await p.waitForSelector('.del-sheet .del-go');
  const said = await p.$eval('.del-sheet .sheet-body', (e) => e.textContent);
  ok('the confirmation says five and that it cannot be undone', dialogs.length === 0 && /\b5\b/.test(said) && /undone/i.test(said), said);
  await p.click('.del-sheet .del-go');
  // (Held for «Undo» a few seconds; put away, the deletion is made at once.)
  await p.waitForFunction(() => !document.querySelector('.del-sheet'));
  await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  for (let i = 0; i < 200; i++) { const n = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').count(); q.onsuccess = () => res(q.result); }; })); if (n <= 2) break; await p.evaluate(() => new Promise((r) => requestAnimationFrame(r))); }
  const left = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.map((b) => b.title).sort()); }; }));
  ok('only the five listed were deleted: the pear and the plum are still there', left.join() === 'pear,plum', left);

  // ---- The place in the list, on a phone and on a computer.
  for (const [kind, opts] of [['phone', { viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true }], ['computer', { viewport: { width: 1366, height: 768 } }]]) {
    const ctx = await b.newContext({ ...opts, locale: 'en', serviceWorkers: 'block' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); const tag = `[${kind}] `;
    await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.sort', 'title'); }); await p.reload(); await p.waitForSelector('.library-view');
    const put = (from, n) => p.evaluate(([from, n]) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const t = r.result.transaction('books', 'readwrite'); for (let i = from; i < from + n; i++) t.objectStore('books').put({ id: `b${i}`, title: `${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))} leaves`, format: 'epub', fileName: `b${i}.epub`, size: 1000 + i, addedAt: 1e12 + i, lastOpenedAt: i === 105 ? 1e12 : undefined, progress: i === 105 ? { bookId: 'b105', pct: 0.4 } : undefined, bookmarks: [], highlights: [] }); t.oncomplete = () => { r.result.close(); new BroadcastChannel('kr-db').postMessage('books'); res(); }; }; }), [from, n]);
    await put(100, 200); await p.reload(); await p.waitForSelector('.book-card[data-book]'); await p.waitForTimeout(900);
    const place = () => p.evaluate(() => { const b = document.querySelector('.library-body'), e = b.getBoundingClientRect().top; const c = [...document.querySelectorAll('.book-card[data-book]')].map((x) => [x.dataset.book, Math.round(x.getBoundingClientRect().top - e), Math.round(x.getBoundingClientRect().bottom - e)]).filter((x) => x[2] > 0 && x[1] < b.clientHeight); return { top: Math.round(b.scrollTop), cards: Object.fromEntries(c.map((x) => [x[0], x[1]])), names: c.map((x) => x[0]) }; });
    const scrollTo = async (px) => { await p.evaluate(async (px) => { const b = document.querySelector('.library-body'); b.scrollTop = 0; for (let i = 0; i < 40 && b.scrollTop < px - 5; i++) { b.scrollTop = Math.min(px, b.scrollTop + 900); await new Promise((r) => setTimeout(r, 60)); } }, px); await p.waitForTimeout(300); };
    // (Held: the cards on the screen before are there after, each where it was — but for the ones that went.)
    const same = (a, z, gone = []) => { const k = a.names.filter((x) => !gone.includes(x)); const mid = k[k.length >> 1]; return mid in z.cards && k.filter((x) => Math.abs((z.cards[x] ?? 1e6) - a.cards[x]) <= 2).length >= k.length - 2; };
    const hold = async (id) => { const at = await p.evaluate((id) => { const r = document.querySelector(`.book-card[data-book="${id}"]`).getBoundingClientRect(); const e = document.querySelector('.library-body').getBoundingClientRect(); return { x: r.x + r.width / 2, y: (Math.max(r.top, e.top) + Math.min(r.bottom, e.bottom)) / 2 }; }, id);
      if (kind === 'phone') { const c = await ctx.newCDPSession(p); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); await p.waitForTimeout(700); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
      else { await p.mouse.move(at.x, at.y); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); }
      await p.waitForSelector('.selection-bar .sel-head'); await p.waitForTimeout(500); };
    const act = async (re) => { await p.evaluate((re) => { const f = () => [...document.querySelectorAll('.sel-act, .sheet .dest-row')].find((x) => new RegExp(re).test(x.textContent)); if (!f()) [...document.querySelectorAll('.sel-act')].find((x) => /More/.test(x.textContent)).click(); window.__act = f; }, re); await p.waitForFunction(() => window.__act()); await p.evaluate(() => window.__act().click()); await p.waitForTimeout(1200); };
    const pick = async () => { const w = await place(); return w.names[w.names.length >> 1]; };
    await scrollTo(3000); const a0 = await place(); await hold(await pick()); const a1 = await place();
    ok(tag + 'a book held: the list stays where it was', a0.top > 2000 && same(a0, a1), [a0, a1]);
    await p.click('.selection-bar .sel-head button:last-child'); await p.waitForTimeout(500); const a2 = await place();
    ok(tag + 'the selection let go: the list stays where it was', same(a0, a2), [a0, a2]);
    await hold(await pick()); await act('Favourite'); const a3 = await place(); ok(tag + 'a favourite made: the list stays where it was', same(a0, a3), [a0, a3]);
    await put(10, 1); await p.waitForFunction(() => /201/.test(document.querySelector('.library-view').textContent), null, { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(600); const a4 = await place();
    ok(tag + 'a book come from elsewhere: the list stays where it was, though one more stands before it', same({ ...a0, names: a0.names.slice(0, 1) }, a4), [a0, a4]);
    // (The first on the screen goes first in the library, or goes altogether: the list does not go with it.)
    const b0 = await place(); await hold(b0.names[0]); await act('^Pin$'); const b1 = await place(); ok(tag + 'the first book on the screen pinned: the list stays', b1.top > 2000 && b1.names.filter((x) => b0.names.includes(x)).length >= b0.names.length - 4 && !b1.names.includes(b0.names[0]), [b0, b1]);
    const c0 = await place(); await hold(c0.names[0]); await act('Mark as read'); const c1 = await place(); ok(tag + 'a book marked as read: the list stays', same(c0, c1), [c0, c1]);
    await hold(c0.names[0]); await act('Delete'); await p.waitForSelector('.del-sheet .del-go'); await p.click('.del-sheet .del-go'); await p.waitForTimeout(1200); const d1 = await place();
    ok(tag + 'the first book on the screen deleted: the list stays with the ones after it', d1.top > 2000 && !d1.names.includes(c0.names[0]) && c0.names.slice(1).filter((x) => d1.names.includes(x)).length >= c0.names.length - 4, [c0, d1]);
    // Another list starts at its top.
    await scrollTo(3000); await p.evaluate(() => { const i = document.querySelector('.library-view input[type=search]'); i.value = 'leaves'; i.dispatchEvent(new Event('input')); }); await p.waitForTimeout(800); const e1 = await place();
    ok(tag + 'a search typed: its list is at its beginning', e1.names[0] in e1.cards && e1.top < 700 && await p.evaluate(() => { const r = document.querySelector('.book-card[data-book]').getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }), e1);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
  console.log(fails ? `${fails} failed` : 'all passed');
  await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

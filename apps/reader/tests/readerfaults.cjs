// node tests/readerfaults.cjs: faults found by walking the app, kept from coming back.
//  1. Settings: a digits choice shows the one chosen at once, the page and the search where they were; the update choices show theirs;
//     in Arabic, Back points right.
//  2. Settings search on a phone: emptied, the sections fold again as they were; nothing found is said.
//  3. Settings on a computer: the section last seen is in view in the side list when Settings opens.
//  4. Import: a file that cannot be read is named beside the count of the ones added.
//  5. A book chosen from its menu does not stay chosen when choosing starts again; a book dragged is not an import.
//  6. A full backup says which linked books' files are not in it; a backup that fails says so.
//  7. An address that is not well formed («%») opens the app all the same.
//  8. A sheet's own words are in the interface's font.
//  9. A long text opens at the line it was left at on a busy device too, whose frames come late; a small scroll with no
//     input (a screen reader's) is not taken back.
// The books are made here; nothing is fetched.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-faults-'));
const file = (name, text) => { const f = path.join(TMP, name); fs.writeFileSync(f, text); return f; };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  const open = async (o, lang, hash = '', init = null) => {
    const ctx = await br.newContext({ ...o, serviceWorkers: 'block', acceptDownloads: true }); const p = await ctx.newPage(); if (init) await p.addInitScript(init); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => (r.request().url().startsWith(base) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()));
    await p.addInitScript((l) => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.welcomed', '1'); }, lang);
    await p.goto(base + hash); return p;
  };
  const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }, PC = { viewport: { width: 1440, height: 900 } };
  const settings = async (p) => { await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('.settings-body .card.collapsed, .settings-body.pc-one'); };

  // 1, 2: a phone, in Arabic (the digits are its setting)
  {
    const p = await open(PHONE, 'ar'); await settings(p);
    await p.evaluate(() => { document.querySelectorAll('.settings-body > .card').forEach((c, i) => { if (i < 2) c.classList.remove('collapsed'); }); });
    const seg = p.locator('.settings-body .segmented', { hasText: '٣' }).first();
    await seg.scrollIntoViewIfNeeded(); const top = await p.evaluate(() => document.querySelector('.settings-body').scrollTop);
    const other = await seg.locator('button').evaluateAll((bs) => bs.findIndex((b) => b.getAttribute('aria-pressed') !== 'true'));
    const label = await seg.locator('button').nth(other).textContent(); await seg.locator('button').nth(other).click();
    await p.waitForFunction((l) => [...document.querySelectorAll('.settings-body .segmented button')].some((b) => b.textContent === l && b.getAttribute('aria-pressed') === 'true'), label).then(() => ok('the digits chosen are the ones marked, at once', true), () => ok('the digits chosen are the ones marked, at once', false, label));
    const st = await p.evaluate(() => ({ open: [...document.querySelectorAll('.settings-body > .card:not(.collapsed)')].length, top: document.querySelector('.settings-body').scrollTop }));
    ok('…the open sections and the place on the page kept', st.open >= 2 && Math.abs(st.top - top) < 60, { ...st, was: top });
    const folded = () => p.evaluate(() => [...document.querySelectorAll('.settings-body > .card')].map((c) => (c.classList.contains('collapsed') ? 1 : 0)).join(''));
    const was = await folded(); await p.fill('.settings-search', 'خط'); const during = await folded(); await p.fill('.settings-search', '');
    ok('a search emptied: the sections folded as they were', (await folded()) === was && during !== was, { was, during, now: await folded() });
    await p.fill('.settings-search', 'zzqq'); ok('nothing found is said', await p.locator('.settings-none').isVisible()); await p.fill('.settings-search', '');
    ok('…and only then', !(await p.locator('.settings-none').isVisible()));
    await p.fill('.settings-search', '١٢٣'); const found = p.locator('.settings-body .segmented:visible', { hasText: '٣' }).first(); await found.waitFor(); await found.locator('button[aria-pressed=false]').first().click(); await p.waitForTimeout(600);
    ok('a choice made in what a search found: the search stays', (await p.inputValue('.settings-search')) === '١٢٣' && await p.locator('.settings-body .segmented:visible', { hasText: '٣' }).first().isVisible());
    await p.fill('.settings-search', ''); ok('…and once emptied, the sections fold as they were', (await folded()) === was, { was, now: await folded() });
    ok('Back points right in Arabic', /^matrix\(-1,/.test(await p.$eval('.settings-view .topbar [data-icon=back] svg', (s) => getComputedStyle(s).transform)));
    await p.context().close();
  }

  // 1, 3: a computer
  {
    const p = await open(PC, 'en'); await settings(p);
    const lastSec = await p.evaluate(() => [...document.querySelectorAll('.settings-nav [data-sec]')].filter((b) => !b.hidden).pop().dataset.sec);
    await p.evaluate((s) => localStorage.setItem('kr.settings.sec', s), lastSec); await p.setViewportSize({ width: 1440, height: 700 }); await p.reload(); await p.waitForSelector('.settings-body.pc-one'); await p.waitForTimeout(400);
    const seen = await p.evaluate(() => { const b = document.querySelector('.settings-nav .on'); const r = b.getBoundingClientRect(); const box = b.closest('.settings-head').getBoundingClientRect(); return { sec: b.dataset.sec, in: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 }; });
    ok('the section last seen is in view in the side list', seen.sec === lastSec && seen.in, seen);
    await p.locator('.settings-nav .chip', { hasText: 'App updates' }).click();
    const radio = p.locator('.settings-body .segmented[role=radiogroup] button[aria-checked=true]:visible').first(), off = p.locator('.settings-body .segmented[role=radiogroup] button[aria-checked=false]:visible').first();
    await radio.waitFor(); const bg = (l) => l.evaluate((b) => getComputedStyle(b).backgroundColor);
    ok('the update choice made looks chosen', (await bg(radio)) !== (await bg(off)), await bg(radio));
    await p.context().close();
  }

  // 4, 5, 6: the library on a computer
  {
    const p = await open(PC, 'en'); await p.waitForSelector('.library-view');
    await p.setInputFiles('.library-view input[type=file]', [file('One.txt', 'The first book.\n\nIts second paragraph.'), file('Broken.cbr', 'not an archive at all'), file('Two.txt', 'The second book.\n\nIts second paragraph.')]);
    await p.waitForFunction(() => document.querySelectorAll('.library-view .book-card').length >= 2);
    const said = await p.waitForFunction(() => { const x = document.querySelector('.toast.error'); return x && x.textContent; }, null, { timeout: 6000 }).then((h) => h.jsonValue(), () => p.evaluate(() => 'no error: ' + [...document.querySelectorAll('.toast, .bt')].map((x) => x.textContent).join('|')));
    ok('the file that could not be added is named, with the count of those added', /Broken\.cbr/.test(said) && /2/.test(said.split('\n')[0]), said);

    const first = p.locator('.library-view .book-card').first();
    await first.click({ button: 'right' }); await p.waitForSelector('.sheet, .menu'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelector('.library-view .topbar, .library-tools') && [...document.querySelectorAll('.library-view button')].find((b) => b.getAttribute('aria-label') === 'Select' || b.title === 'Select')?.click());
    await p.waitForTimeout(300);
    const chosen = await p.evaluate(() => document.querySelectorAll('.book-card[aria-selected=true]').length); const mode = await p.evaluate(() => !!document.querySelector('.selection-bar, .book-card .check'));
    ok('choosing starts with nothing chosen', mode && chosen === 0, { mode, chosen });
    await p.keyboard.press('Escape');

    const drag = (types) => p.evaluate((types) => { const dt = new DataTransfer(); for (const t of types) { if (t === 'Files') dt.items.add(new File(['x'], 'x.txt')); else dt.setData(t, '1'); } document.querySelector('.library-view').dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt })); const on = !!document.querySelector('.drop-overlay'); document.querySelector('.library-view').dispatchEvent(new DragEvent('dragleave', { bubbles: true, dataTransfer: dt })); return on; }, types);
    ok('files brought over the window: the import is offered', await drag(['Files']));
    ok('a book of the library dragged: it is not', !(await drag(['text/kr-book'])));

    // (A linked book whose file is gone: its record alone, pointing nowhere.)
    await p.evaluate(() => new Promise((res) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => { const tx = q.result.transaction(['books', 'files'], 'readwrite'); const s = tx.objectStore('books'); const g = s.getAll(); g.onsuccess = () => { const b = g.result.find((x) => /One/.test(x.title + x.fileName)); b.source = { path: '/gone/One.txt' }; b.title = 'The Gone One'; s.put(b); tx.objectStore('files').delete(b.id); }; tx.oncomplete = () => res(); }; }));
    await p.reload(); await p.waitForSelector('.library-view'); await settings(p);
    await p.locator('.settings-nav .chip', { hasText: 'Backup' }).click();
    await Promise.all([p.waitForEvent('download'), p.locator('.settings-body button', { hasText: 'Full backup' }).click()]);
    const left = await p.waitForFunction(() => document.querySelector('.bk-status')?.textContent.includes('Gone') && document.querySelector('.bk-status').textContent).then((h) => h.jsonValue(), () => '');
    ok('a full backup says whose file is not in it', /The Gone One/.test(left), left);
    await p.evaluate(() => { URL.createObjectURL = () => { throw new Error('no room'); }; });
    await p.locator('.settings-body button', { hasText: 'Back up settings' }).click();
    const failed = await p.waitForSelector('.toast.error', { timeout: 6000 }).then((e) => e.textContent(), () => '');
    ok('a backup that fails says so', /no room/.test(failed), failed);
    await p.context().close();
  }

  // 7, 8: a malformed address; a sheet's font
  {
    const p = await open(PHONE, 'en', '#/sources/x/book/%'); await p.waitForFunction(() => document.querySelector('#app, body').textContent.trim().length > 5);
    ok('a malformed address opens the app all the same', !errors.some((e) => /URI/.test(e)), errors);
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view');
    await p.locator('.library-view .topbar button[data-icon=stats], .library-view .topbar button[aria-label="Reading statistics"]').first().click(); await p.waitForSelector('.sheet .sheet-body');
    ok('a sheet\'s own words are in the interface\'s font', /Inter|Sultan/.test(await p.$eval('.sheet .sheet-body', (b) => getComputedStyle(b).fontFamily.split(',')[0])));
    await p.context().close();
  }
  // 9: a long text's place, the frame after it is put there drawn 260 ms late (a slow phone, a loaded machine): the scroll
  // event of the placing comes in that frame, just before the layout change that moves the text
  {
    const late = () => { if (!sessionStorage.getItem('late')) return; const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'); let n = 0;
      Object.defineProperty(Element.prototype, 'scrollTop', { ...d, set(v) { d.set.call(this, v); if (v > 1000 && n < 3 && this.classList.contains('reader-scroll')) { n++; queueMicrotask(() => { const t = performance.now(); while (performance.now() - t < 260); }); } } }); };
    const p = await open({ viewport: { width: 1100, height: 800 } }, 'en', '', late); await p.waitForSelector('.library-view');
    await p.setInputFiles('.library-view input[type=file]', [file('Long Text.txt', ['Long Text', ...Array.from({ length: 260 }, (_, i) => `[P${i + 1}] ` + `Words of paragraph ${i + 1}, a line to read on and on. `.repeat(6))].join('\n\n'))]);
    await p.waitForSelector('.library-view .book-card');
    const book = () => p.evaluate(() => new Promise((res) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => { const g = q.result.transaction('books').objectStore('books').getAll(); g.onsuccess = () => res({ id: g.result[0].id, at: g.result[0].progress }); }; }));
    const { id } = await book();
    const read = async () => { await p.evaluate((id) => { location.hash = `#/read/${id}`; }, id); await p.waitForFunction(() => [...document.querySelectorAll('.reader-flow p')].some((e) => e.offsetParent)); await p.waitForTimeout(3200); };
    await read();
    await p.evaluate(() => { const sc = document.querySelector('.reader-scroll'); const el = [...document.querySelectorAll('.reader-flow p')].find((x) => x.textContent.startsWith('[P120]')); sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 2; });
    await p.waitForTimeout(1500);
    const small = await p.evaluate(async () => { const sc = document.querySelector('.reader-scroll'); const was = sc.scrollTop; sc.scrollTop += 30; await new Promise((r) => setTimeout(r, 600)); return Math.round(sc.scrollTop - was); });
    ok('a small scroll with no input is not taken back', Math.abs(small - 30) <= 2, small); await p.waitForTimeout(900);
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(800);
    const { at } = await book(); await p.evaluate(() => sessionStorage.setItem('late', '1')); await p.reload(); await p.waitForSelector('.library-view'); await read();
    // (How far the line at the top of the text is from the one saved: the block and the share through it — db.ts Locator.)
    const off = await p.evaluate((at) => { const sc = document.querySelector('.reader-scroll').getBoundingClientRect(); const ps = [...document.querySelectorAll('.reader-flow .kr-content :is(p, h1, h2)')]; const e = ps[at.block]; const r = e.getBoundingClientRect(); return { px: Math.round(r.top - sc.top - 8 + at.offset * r.height), para: e.textContent.slice(0, 7) }; }, at);
    ok('a long text opens at the line it was left at, on a device whose frames come late', at.block > 100 && Math.abs(off.px) <= 2, { off, at });
    await p.context().close();
  }
  ok('no page errors', !errors.length, errors);
  await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });

// node tests/uitools.cjs: interface faults of the tools — PDF tools, converter, comics, Anki, vocabulary, small sheets —
// kept from coming back.
//  1. PDF tools: the buttons of a row of one height (48 px and more on a phone) and one width, each line filled; a file's name
//     asked for only once there is something to make; «Add» waits for a choice; an empty library offers no button.
//  2. Anki: how long until a card comes back in the app's language; no amber; a search that finds nothing says so; the keys
//     named on a computer only, where its buttons stand at the end of the bar.
//  3. Vocabulary: empty, it offers no search and no export; a search that finds nothing is not «no words yet».
//  4. Comics: the same settings look the same in Settings as in the book; what only bends another choice comes with it.
//  5. The new picture of an icon: its fill is a switch at the end, its colour there once it is filled.
//  6. The PDF tools named in the language chosen, Japanese too.
//  7. Buttons that hold their words («Organize pages», the vocabulary); a tool that could not start says no «Cancelled»; the
//     scanner explains its pages once there are some; a damaged comic is said in plain words and leaves no empty page; the
//     comic reader's Arabic has room between its words.
//  8. Every icon asked for by name is one the app has (an unknown name is drawn as «more», three dots).
// The files are made here; nothing is fetched.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const JSZip = require('jszip'); const { DatabaseSync } = require('node:sqlite'); const { PDFDocument } = require('pdf-lib');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist'); const SHOTS = process.env.KR_SHOTS;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-uitools-'));

/** A small Anki deck (the older form: a SQLite file in a ZIP). */
async function deck(name, cards) {
  const f = path.join(TMP, 'c.anki2'); fs.rmSync(f, { force: true }); const d = new DatabaseSync(f);
  d.exec(`create table col(id integer, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text);
    create table notes(id integer primary key, guid text, mid integer, mod integer, usn integer, tags text, flds text, sfld text, csum integer, flags integer, data text);
    create table cards(id integer primary key, nid integer, did integer, ord integer, mod integer, usn integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, left integer, odue integer, odid integer, flags integer, data text);`);
  const model = { 1: { id: 1, name: 'Basic', type: 0, css: '', flds: [{ name: 'Front', ord: 0 }, { name: 'Back', ord: 1 }], tmpls: [{ name: 'Card 1', ord: 0, qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] } };
  d.prepare('insert into col values(1,0,0,0,11,0,0,0,?,?,?,?,?)').run('{}', JSON.stringify(model), JSON.stringify({ 10: { id: 10, name } }), '{}', '{}');
  cards.forEach(([q, a], i) => { d.prepare('insert into notes values(?,?,1,0,0,?,?,?,0,0,?)').run(1000 + i, String(i), '', `${q}\x1f${a}`, q, ''); d.prepare('insert into cards values(?,?,10,0,0,0,0,0,?,0,0,0,0,0,0,0,0,?)').run(2000 + i, 1000 + i, i, ''); });
  d.close(); const z = new JSZip(); z.file('collection.anki2', fs.readFileSync(f)); z.file('media', '{}'); const out = path.join(TMP, `${name}.apkg`); fs.writeFileSync(out, await z.generateAsync({ type: 'nodebuffer' })); return out;
}
async function pdf(name, pages) { const d = await PDFDocument.create(); for (let i = 0; i < pages; i++) d.addPage([300, 420]).drawText(`Page ${i + 1}`, { x: 60, y: 300 }); const f = path.join(TMP, name); fs.writeFileSync(f, await d.save()); return f; }

(async () => {
  const files = { deck: await deck('Words', [['sky', 'a'], ['river', 'b'], ['stone', 'c']]), pdf: await pdf('Rivers.pdf', 3), pdf2: await pdf('Lakes.pdf', 2) };
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, PC = { viewport: { width: 1440, height: 900 } };
  const open = async (o, lang, hash = '') => {
    const ctx = await br.newContext({ ...o, serviceWorkers: 'block', acceptDownloads: true }); const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => (r.request().url().startsWith(base) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()));
    await p.addInitScript((l) => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.welcomed', '1'); }, lang);
    await p.goto(base + hash); return p;
  };
  const add = async (p, ...fs2) => { await p.waitForSelector('.library-view input[type=file]', { state: 'attached' }); const had = await p.locator('.library-view .book-card').count(); await p.setInputFiles('.library-view input[type=file]', fs2); await p.waitForFunction((n) => document.querySelectorAll('.library-view .book-card').length >= n, had + fs2.length); };
  const read = async (p, format) => { const id = await p.evaluate((f) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.find((b) => b.format === f)?.id); }; }), format); await p.evaluate((i) => { location.hash = `#/read/${i}`; }, id); };
  const top = (p) => p.locator('.sheet').last(); const esc = async (p) => { await p.keyboard.press('Escape'); await p.waitForTimeout(250); };
  let shots = 0; const shot = async (p, n) => { if (SHOTS) { await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `uitools-${String(++shots).padStart(2, '0')}-${n}.png`) }); } };
  /** The buttons of a row: their boxes, line by line. */
  const row = (p, sel) => p.evaluate((s) => { const el = [...document.querySelectorAll(s)].filter((e) => e.offsetParent).pop(); if (!el) return null; const box = el.getBoundingClientRect(); const lines = new Map(); for (const b of el.children) { const r = b.getBoundingClientRect(); if (!r.width || !b.matches('.btn')) continue; const k = Math.round(r.top); lines.set(k, [...(lines.get(k) ?? []), r]); }
    return [...lines.values()].map((rs) => ({ n: rs.length, w: rs.map((r) => Math.round(r.width)), h: rs.map((r) => Math.round(r.height)), full: Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left)) >= box.width - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight) - 2 })); }, sel);
  const even = (ls, min) => !!ls?.length && ls.every((l) => l.full && Math.max(...l.h) - Math.min(...l.h) <= 1 && Math.min(...l.h) >= min) && ls.every((l) => Math.max(...l.w) - Math.min(...l.w) <= 2);
  /** The buttons whose words run out of them, or that touch the next one. */
  const spills = (p, sel) => p.evaluate((s) => { const el = [...document.querySelectorAll(s)].filter((e) => e.offsetParent).pop(); const bs = [...el.children].filter((b) => b.offsetParent);
    return bs.filter((b) => { const range = document.createRange(); range.selectNodeContents(b); const t = range.getBoundingClientRect(), r = b.getBoundingClientRect(); return t.left < r.left - 1 || t.right > r.right + 1; }).map((b) => b.textContent.trim()); }, sel);
  const tool = async (p, ic) => { await p.evaluate((i) => document.querySelector(`.library-tools [data-icon="${i}"]`).click(), ic); await p.waitForSelector('.sheet .convert-target'); };
  const tile = async (p, i) => { await p.locator('.convert-target').nth(i).click(); await p.waitForFunction(() => !document.querySelector('.sheet .convert-targets') || document.querySelectorAll('.sheet').length > 1); await p.waitForTimeout(150); };

  // 1. PDF tools on a phone, in Arabic
  {
    const p = await open(PHONE, 'ar'); await p.waitForSelector('.library-view', { state: 'attached' });
    await tool(p, 'file'); await tile(p, 4);   // (joining PDFs)
    ok('joining PDFs, nothing chosen yet: no file name asked for', !(await top(p).locator('.run-name-input').isVisible().catch(() => false)));
    ok('…where the files come from: buttons of one height and width, a finger\'s size', even(await row(p, '.sheet .tool-bar.even'), 48), await row(p, '.sheet .tool-bar.even')); await shot(p, 'merge-empty');
    await top(p).locator('.tool-bar .btn').first().click(); await p.waitForTimeout(250);
    ok('an empty library: said, and no «Add» button', await top(p).locator('.sheet-actions .btn').evaluateAll((bs) => bs.every((b) => !b.offsetParent)) && (await top(p).locator('.sheet-body').innerText()).trim().length > 5); await shot(p, 'pick-none');
    await p.reload(); await add(p, files.pdf, files.pdf2);
    await tool(p, 'file'); await tile(p, 4); await top(p).locator('.tool-bar .btn').first().click(); await p.waitForTimeout(250);
    const go = top(p).locator('.sheet-actions .btn').last(); const before = await go.isDisabled(); await top(p).locator('.dest-row').nth(0).click(); await top(p).locator('.dest-row').nth(1).click();
    ok('«Add» waits for a choice, then says how many', before && !(await go.isDisabled()) && /[2٢]/.test(await go.innerText()), { before, text: await go.innerText() }); await shot(p, 'pick-two');
    await go.click(); await top(p).locator('.tool-row').nth(1).waitFor();
    ok('two PDFs: now the file\'s name', await top(p).locator('.run-name-input').isVisible());
    ok('…its fields a finger\'s height', await top(p).locator('.tool-range, .run-name-input').evaluateAll((es) => es.every((e) => e.getBoundingClientRect().height >= 47.5)));
    await top(p).locator('.sheet-actions .btn').last().click(); await p.waitForSelector('.convert-result:not([hidden]) .btn');
    ok('made: what to do with it, buttons of one height and each line filled', (await row(p, '.convert-result')).every((l) => l.full && Math.max(...l.h) - Math.min(...l.h) <= 1 && Math.min(...l.h) >= 48), await row(p, '.convert-result')); await shot(p, 'merge-done');
    await p.context().close();
  }

  // 2, 3. Anki and the vocabulary, in Arabic on a phone; the keys on a computer
  {
    const p = await open(PHONE, 'ar'); await add(p, files.deck); await read(p, 'anki'); await p.waitForSelector('.anki-study');
    await p.click('.anki-study'); await p.click('.anki-show'); await p.waitForSelector('.anki-grade'); await shot(p, 'anki');
    const g = await p.evaluate(() => [...document.querySelectorAll('.anki-grade')].map((b) => ({ when: b.querySelector('small').textContent, c: getComputedStyle(b.querySelector('span')).color })));
    ok('Anki, in Arabic: when a card comes back is in Arabic', g.length === 4 && g.every((x) => !/[A-Za-z]/.test(x.when) && /[\u0600-\u06ff]/.test(x.when)), g);
    const amber = (rgb) => p.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const [r, gg, b] = x.getImageData(0, 0, 1, 1).data; const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); if (mx - mn < 40) return false; const hue = (((mx === r ? (gg - b) / (mx - mn) : mx === gg ? (b - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4) * 60) + 360) % 360; return hue > 18 && hue < 72; }, rgb);
    const hot = []; for (const x of g) if (await amber(x.c)) hot.push(x.c); ok('…its grades in no yellow, amber or orange', !hot.length, hot);
    await p.locator('.topbar [data-icon="search"]').click(); await top(p).locator('input[type=search]').fill('zzqq');
    ok('…a search of the cards that finds nothing says so', (await top(p).locator('.plain-list').innerText()).trim() === 'لا نتائج'); await esc(p);
    await p.locator('.topbar [data-icon="settings"]').click(); const hint = await top(p).locator('.sheet-body').innerText(); ok('…no keyboard\'s keys named on a phone', !hint.includes('المفاتيح'), hint);
    ok('…the options\' two buttons even', even(await row(p, '.sheet .sheet-actions'), 48), await row(p, '.sheet .sheet-actions')); await esc(p);
    // (The notebook, from Settings.)
    const vocab = async () => { await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('.settings-body'); await p.evaluate(() => [...document.querySelectorAll('.settings-body button')].find((b) => b.textContent.trim() === 'فتح الدفتر').click()); await p.waitForSelector('.vocab-list'); };
    await vocab();
    ok('no words kept: no search field, no export buttons', !(await top(p).locator('input[type=search]').isVisible()) && !(await top(p).locator('.sheet-actions').isVisible())); await shot(p, 'vocab-empty');
    const empty = (await top(p).locator('.vocab-list').innerText()).trim(); await esc(p);
    await p.evaluate(() => localStorage.setItem('kr.vocab', JSON.stringify([{ w: 'river', ctx: 'The river ran black.', def: 'a stream', title: 'The Black River', at: Date.now() }]))); await p.reload(); await vocab();
    const vr = await row(p, '.sheet .sheet-actions'), vs = await spills(p, '.sheet .sheet-actions');
    ok('a word kept: the search, and buttons that fill their lines and hold their words', await top(p).locator('input[type=search]').isVisible() && vr.every((l) => l.full && Math.min(...l.h) >= 48) && !vs.length, { vr, vs }); await shot(p, 'vocab');
    await top(p).locator('input[type=search]').fill('zzqq'); const none = (await top(p).locator('.vocab-list').innerText()).trim();
    ok('a search that finds nothing is not «no words yet»', none === 'لا نتائج' && none !== empty, none);
    await p.context().close();
    const c = await open(PC, 'en'); await add(c, files.deck); await read(c, 'anki'); await c.waitForSelector('.anki-study');
    const gap = await c.evaluate(() => { const b = document.querySelector('.topbar').getBoundingClientRect(), last = [...document.querySelectorAll('.topbar > .icon-btn')].at(-1).getBoundingClientRect(); return Math.round(b.right - last.right); });
    ok('…its search and options at the end of the bar on a computer', gap >= 0 && gap < 40, gap); await shot(c, 'anki-pc'); await c.locator('.topbar [data-icon="settings"]').click();
    ok('on a computer the keys are named', (await top(c).locator('.sheet-body').innerText()).includes('Keys:')); await c.context().close();
  }

  // 4. Comics: the settings in Settings (English: where a label out of its place shows in CAPITALS)
  {
    const p = await open(PHONE, 'en'); await p.waitForSelector('.library-view', { state: 'attached' });
    await p.evaluate(() => localStorage.setItem('kr.visual', JSON.stringify({ ...JSON.parse(localStorage.getItem('kr.visual') || '{}'), comicBrightOn: true, comicTintOn: true })));
    await p.reload(); await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('.cm-settings-group .cm-slider-row', { state: 'attached' });
    await p.evaluate(() => { document.querySelector('.cm-settings-group').closest('.card').classList.remove('collapsed'); document.querySelector('.cm-settings-group .cm-slider-row').scrollIntoView({ block: 'center' }); }); await shot(p, 'comic-settings');
    const s = await p.evaluate(() => { const g = document.querySelector('.cm-settings-group'); return { caps: [...g.querySelectorAll('.label')].filter((l) => getComputedStyle(l).textTransform === 'uppercase').map((l) => l.textContent), w: [...g.querySelectorAll('.cm-slider-row')].map((r) => Math.round((r.querySelector('input').getBoundingClientRect().width / r.getBoundingClientRect().width) * 100)), end: [...g.querySelectorAll('.cm-slider-row')].every((r) => r.querySelector('output').getBoundingClientRect().right >= r.getBoundingClientRect().right - 2) }; });
    ok('Settings → Reader: the comics\' labels in ordinary letters', !s.caps.length, s.caps); ok('…their sliders across the card, each value at the end of its line', s.w.length >= 5 && s.w.every((x) => x > 95) && s.end, s);
    const has = (k) => p.locator(`.cm-settings-group [data-key="${k}"]`).count(); const flip = (k) => p.evaluate((key) => document.querySelector(`.cm-settings-group [data-key="${key}"] input`).click(), k);
    const b4 = [await has('comicSplitInvert'), await has('comicRotateInvertStrip')]; await flip('comicSplit'); await flip('comicRotateStrip');
    ok('«halves reversed» and «the other way round» come with the choice they bend', !b4[0] && !b4[1] && (await has('comicSplitInvert')) === 1 && (await has('comicRotateInvertStrip')) === 1, b4);
    await p.context().close();
  }

  // 6. The tools in Japanese: their words are Japanese ones
  {
    const p = await open(PHONE, 'ja'); await p.waitForSelector('.library-view', { state: 'attached' }); await tool(p, 'file'); await shot(p, 'tools-ja');
    const foreign = await p.evaluate(() => [...document.querySelectorAll('.sheet .convert-target :is(b, small), .sheet .hint, .sheet .src')].map((e) => e.textContent.trim()).filter((x) => x && !/[\u3040-\u30ff\u4e00-\u9fff]/.test(x)));
    ok('the PDF tools in Japanese are in Japanese', !foreign.length, foreign); await p.context().close();
  }

  // 5. An icon's picture: the fill
  {
    const p = await open(PHONE, 'en'); await p.waitForSelector('.library-view', { state: 'attached' });
    const chunk = fs.readdirSync(path.join(DIST, 'assets')).find((f) => /^chunk-iconCrop-.*\.js$/.test(f) && /as cropIcon\b/.test(fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').slice(-900)));
    await p.evaluate(async (f) => { const c = document.createElement('canvas'); c.width = 300; c.height = 420; c.getContext('2d').fillRect(0, 0, 300, 420); const m = await import(`/assets/${f}`); void m.cropIcon(c.toDataURL('image/png'), false); }, chunk); await p.waitForSelector('.ic-fill');
    const at = () => p.evaluate(() => { const r = document.querySelector('.ic-fill').getBoundingClientRect(), t = document.querySelector('.ic-fill > span').getBoundingClientRect(), i = document.querySelector('.ic-fill input[type=checkbox]').getBoundingClientRect(), c = document.querySelector('.ic-fill input[type=color]'); return { text: t.left - r.left < 40, end: r.right - i.right < 40 && i.left > t.left, h: r.height, colour: !!c.offsetParent }; });
    const a = await at(); await p.click('.ic-fill input[type=checkbox]'); const b = await at(); await shot(p, 'icon-fill');
    ok('an icon\'s fill: its words first, the switch at the end, its colour once it is on', a.text && a.end && a.h >= 48 && !a.colour && b.colour && b.end, { a, b });
    await p.context().close();
  }

  // 7. Organising, protecting, scanning; a comic that is damaged
  {
    const p = await open(PHONE, 'en'); await add(p, files.pdf);
    await tool(p, 'file'); const titles = await p.locator('.convert-target b').allInnerTexts();
    await tile(p, titles.indexOf('Organize pages')); await top(p).locator('.dest-row').first().click(); await p.waitForSelector('.organize-grid .page-tile'); await shot(p, 'organize');
    const or = await row(p, '.organize-sheet .sheet-actions'), os2 = await spills(p, '.organize-sheet .sheet-actions');
    ok('organising pages: every button holds its words, every line filled', or.every((l) => l.full && Math.min(...l.h) >= 48) && !os2.length, { or, os2 }); await p.reload(); await p.waitForSelector('.library-view .book-card', { state: 'attached' });
    await tool(p, 'file'); await tile(p, titles.indexOf('Protect with a password')); await top(p).locator('.dest-row').first().click(); await p.waitForSelector('.perm-list'); await top(p).locator('.sheet-actions .btn').last().click(); await p.waitForTimeout(500);
    const pr = await p.evaluate(() => ({ caps: getComputedStyle(document.querySelector('.perm-list .label')).textTransform, said: [...document.querySelectorAll('.runner-panel > :not([hidden])')].map((e) => e.innerText).join(' ') }));
    ok('protecting without a password: no «Cancelled», no idle bar; the permissions\' title in ordinary letters', !/cancel/i.test(pr.said) && pr.caps === 'none' && !(await p.locator('.runner-panel .progress-bar').isVisible()), pr); await shot(p, 'protect');
    await p.reload(); await p.waitForSelector('.library-view .book-card', { state: 'attached' }); await tool(p, 'file'); await tile(p, titles.indexOf('Scan documents')); await p.waitForSelector('.scan-sheet .scan-empty');
    ok('the scanner with no page yet does not say how to handle its pages', !(await top(p).locator('.sheet-body > .hint').isVisible())); await p.context().close();
    const a = await open(PHONE, 'ar'); await a.waitForSelector('.library-view', { state: 'attached' });
    const z = new JSZip(); for (let i = 1; i <= 3; i++) z.file(`${i}.png`, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    const cbz = path.join(TMP, 'Vol.cbz'); fs.writeFileSync(cbz, await z.generateAsync({ type: 'nodebuffer' })); await add(a, cbz); await read(a, 'cbz'); await a.waitForSelector('.cm-bar'); await a.waitForTimeout(600);
    await a.evaluate(() => { document.querySelector('.cm-zones')?.remove(); document.querySelector('.reader-view').classList.remove('immersive'); }); await a.waitForTimeout(400); await shot(a, 'comic-bar');
    const bar = await a.evaluate(() => { const B = document.querySelector('.cm-bar').getBoundingClientRect(); return [...document.querySelectorAll('.cm-bar button')].map((b) => [b.className.replace(/icon-btn|cm-quick/g, '').trim() || b.title, b.getBoundingClientRect()]).filter(([, r]) => r.width).map(([n, r]) => ({ n, in: r.left >= B.left && r.right <= B.right, w: Math.round(r.width), h: Math.round(r.height) })); });
    ok('the comic bar on a 360 px phone: every button inside it and a finger\'s size', bar.length >= 6 && bar.every((b) => b.in && b.w >= 48 && b.h >= 48), bar); await a.evaluate(() => { location.hash = '#/'; }); await a.waitForSelector('.library-view');
    const gaps = await a.evaluate(() => { const d = document.createElement('div'); d.innerHTML = '<div class="reader-view comic-reader"><div class="reader comic-stage"><p>لا جزء تاليا</p></div></div><input type="password" placeholder="مثل كلمة المرور">'; document.body.append(d); const r = [getComputedStyle(d.querySelector('p')).wordSpacing, getComputedStyle(d.querySelector('input'), '::placeholder').wordSpacing]; d.remove(); return r; });
    ok('Arabic words of the comic reader and of what a field asks for keep their gap', gaps.every((g) => parseFloat(g) > 1), gaps);
    await a.evaluate(() => new Promise((res, rej) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => { const db = q.result; const w = db.transaction(['books', 'files'], 'readwrite'); const now = Date.now();
      w.objectStore('books').put({ id: 'bad', title: 'Broken', format: 'cbz', fileName: 'broken.cbz', addedAt: now, size: 40, progress: 0 }); const st = w.objectStore('files'); const b = new Blob(['PK this is not a comic, only words']); if (st.keyPath) st.put({ [st.keyPath]: 'bad', file: b, blob: b }); else st.put(b, 'bad'); w.oncomplete = () => res(); w.onerror = () => rej(w.error); }; }));
    await a.evaluate(() => { location.hash = '#/read/bad'; }); await a.waitForSelector('.toast'); const said = await a.locator('.toast').innerText(); await a.waitForTimeout(500);
    ok('a damaged comic: said in plain Arabic, back at the library', !/[A-Za-z]/.test(said) && (await a.locator('.library-view').count()) === 1, { said, hash: await a.evaluate(() => location.hash) }); await a.context().close();
  }

  // 8. The icons by their names
  {
    const src = path.resolve(__dirname, '../src'); const dom = fs.readFileSync(path.join(src, 'ui/dom.ts'), 'utf8'); const block = dom.slice(dom.indexOf('const PATHS'), dom.indexOf('export function icon('));
    const have = new Set([...block.matchAll(/(?:^|[{,])\s*'?([a-zA-Z][\w-]*)'?: ?['"`]</gm)].map((m) => m[1])); const missing = [];
    for (const f of fs.readdirSync(src, { recursive: true }).filter((x) => /\.ts$/.test(x) && !/i18n/.test(x))) { const text = fs.readFileSync(path.join(src, f), 'utf8');
      for (const m of [...text.matchAll(/\b(?:icon|iconButton)\('([\w-]+)'/g), ...text.matchAll(/\bicon: '([\w-]+)', (?:label|run)/g), ...text.matchAll(/\bicon\([^()']*\? '([\w-]+)' : '([\w-]+)'\)/g)]) for (const n of m.slice(1)) if (!have.has(n) && n !== 'pencil') missing.push(`${f}: ${n}`); }
    ok('every icon asked for by name is one the app has', have.size > 80 && !missing.length, { have: have.size, missing });
  }

  ok('no errors in the pages', !errors.length, errors);
  await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('XX', e); process.exit(1); });

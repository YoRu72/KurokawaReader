// The bottom bar: each place lights its own tab (Files lit Files, not Search), a tab goes to its own last place, and
// tapping the open tab goes to its start. More places than a phone's bar holds: four main ones and «≡» (the rest —
// a tap opens one and lights «≡», a long press pins it), the split chosen in the customise sheet and kept; Arabic
// mirrors it; a computer's rail shows every place and no «≡».
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 860 } }); p.setDefaultTimeout(6000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const named = new Set(); const check = (what, ok, x) => { named.add(what); console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(x ?? '')); if (!ok) errors.push(what); };
  await p.addInitScript(() => { if (sessionStorage.getItem('kt.test')) return; sessionStorage.setItem('kt.test', '1'); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files', 'player', 'anime'] })); });
  const lit = () => p.$$eval('.bottom-nav .active, .nav-rail .active', (e) => e.map((x) => x.dataset.dest || 'more'));
  const bar = () => p.$$eval('.bottom-nav > *', (e) => e.map((x) => x.dataset.dest || 'more'));
  // (A place on the bar is tapped there; one in «≡» through it.)
  const tab = async (d) => { if (await p.$(`.bottom-nav [data-dest="${d}"]`)) await p.click(`.bottom-nav [data-dest="${d}"]`); else { await p.click('.nav-more'); await p.click(`.nav-menu-go[data-dest="${d}"]`); } await p.waitForTimeout(250); };
  await p.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await p.goto(base + '#/'); await p.waitForSelector('.bottom-nav .nav-more');
  check('seven places: four on the bar, then «≡»', JSON.stringify(await bar()) === '["downloads","search","anime","videos","more"]', await bar());
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-sheet');
  const rows = await p.$$eval('.nav-menu-go', (e) => e.map((x) => x.dataset.dest));
  check('«≡» holds the rest, Settings last', JSON.stringify(rows) === '["capture","files","settings"]', rows);
  const gaps = await p.evaluate(() => { const r = [...document.querySelectorAll('.nav-menu-row, .nav-menu-edit')].map((e) => e.getBoundingClientRect()); const sh = document.querySelector('.nav-menu-sheet').getBoundingClientRect(); return { touch: r.slice(1).some((b, i) => b.top < r[i].bottom + 2), out: r[r.length - 1].bottom > sh.bottom + 1 }; });
  check('its rows do not touch and the last is not cut off', !gaps.touch && !gaps.out, gaps);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await tab('files'); check('Files, from «≡», lights «≡»', JSON.stringify(await lit()) === '["more"]' && (await p.evaluate(() => location.hash)) === '#/files', await lit());
  await p.evaluate(() => { location.hash = '#/files?p=%2Fsdcard%2FMovies'; }); await p.waitForTimeout(300);
  check('a folder in Files still lights «≡»', JSON.stringify(await lit()) === '["more"]', await lit());
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-row.on');
  check('«≡» marks the open place', (await p.$eval('.nav-menu-row.on .nav-menu-go', (e) => e.dataset.dest)) === 'files'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await tab('search'); const h1 = await p.evaluate(() => location.hash);
  check('Search goes to Search, not to Files\' folder', h1.startsWith('#/search'), h1); check('Search lit', JSON.stringify(await lit()) === '["search"]', await lit());
  await tab('files'); const h2 = await p.evaluate(() => decodeURIComponent(location.hash));
  check('Files comes back to its folder', h2 === '#/files?p=/sdcard/Movies', h2);
  await tab('files'); const h3 = await p.evaluate(() => location.hash); check('the open tab tapped: its start', h3 === '#/files', h3);
  await p.evaluate(() => { location.hash = '#/courses'; }); await p.waitForTimeout(300);
  check('Courses lights Videos', JSON.stringify(await lit()) === '["videos"]', await lit());
  // A long press pins a place of «≡» in place of the bar's last, which goes to «≡».
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-go[data-dest="capture"]');
  const cb = await p.$eval('.nav-menu-go[data-dest="capture"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.move(cb.x, cb.y); await p.mouse.down(); await p.waitForTimeout(800); await p.mouse.up(); await p.waitForTimeout(300);
  check('a long press pins Capture in place of Videos', JSON.stringify(await bar()) === '["downloads","search","anime","capture","more"]' && !(await p.$('.nav-menu-sheet')), await bar());
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-sheet');
  check('Videos now in «≡»', (await p.$$eval('.nav-menu-go', (e) => e.map((x) => x.dataset.dest))).includes('videos'));
  await p.click('.nav-menu-row:has([data-dest="videos"]) .icon-btn'); await p.waitForTimeout(300);
  check('the pin button pins too (Videos back for Capture)', JSON.stringify(await bar()) === '["downloads","search","anime","videos","more"]', await bar());
  // The bar as the reader wants it («≡» → Customize the bar): Videos to the menu, Files to the bar and to the front,
  // Capture left off; kept across a reload.
  await p.click('.nav-more'); await p.click('.nav-menu-edit'); await p.waitForSelector('.nav-custom [data-in="bar"]');
  const inRow = (where, name) => p.locator(`.nav-custom .dest-row[data-in="${where}"]`, { hasText: name });
  check('the customise sheet: four in the bar, the rest in the menu', (await p.$$('.nav-custom [data-in="bar"]')).length === 4 && (await p.$$('.nav-custom [data-in="menu"]')).length === 2);
  check('a full bar takes no more', await inRow('menu', 'Files').locator('button[aria-label="Move to the bar"]').isDisabled());
  await inRow('bar', 'Videos').locator('button[aria-label="Move to the menu"]').click(); await p.waitForTimeout(80);
  await inRow('menu', 'Files').locator('button[aria-label="Move to the bar"]').click(); await p.waitForTimeout(80);
  for (let i = 0; i < 4; i++) { await inRow('bar', 'Files').locator('button[aria-label="Up"]').click(); await p.waitForTimeout(60); }
  await inRow('menu', 'Capture').locator('input').uncheck(); await p.waitForTimeout(300);
  const want = '["files","downloads","search","anime","more"]';
  check('the bar as chosen: Files first, Videos in «≡»', JSON.stringify(await bar()) === want, await bar());
  await p.reload(); await p.waitForSelector('.bottom-nav .nav-more');
  check('the split kept across a reload', JSON.stringify(await bar()) === want, await bar());
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-sheet');
  const rows2 = await p.$$eval('.nav-menu-go', (e) => e.map((x) => x.dataset.dest));
  check('«≡»: Videos and Settings, Capture left off', JSON.stringify(rows2) === '["videos","settings"]', rows2);
  // Arabic: the bar and «≡» mirrored — «≡» at the inline end (the left).
  await p.evaluate(() => localStorage.setItem('kr.lang', 'ar')); await p.reload(); await p.waitForSelector('.bottom-nav .nav-more');
  const ar = await p.evaluate(() => { const n = document.querySelector('.bottom-nav'); const m = n.querySelector('.nav-more').getBoundingClientRect(); const f = n.querySelector('[data-dest="files"]').getBoundingClientRect(); return { dir: document.documentElement.dir, more: m.x, first: f.x, label: n.querySelector('.nav-more').textContent }; });
  check('Arabic: «≡» at the left end, the first place at the right', ar.dir === 'rtl' && ar.more < ar.first && ar.label === 'المزيد', ar);
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-sheet');
  const arRow = await p.evaluate(() => { const r = document.querySelector('.nav-menu-row'); const go = r.querySelector('.nav-menu-go svg').getBoundingClientRect(); const rr = r.getBoundingClientRect(); return { gap: Math.round(rr.right - go.right) }; });
  check('Arabic: the rows mirrored (the icon at the right)', arRow.gap < 40, arRow);
  // A computer: the rail as before — every place, no «≡».
  const pc = await br.newPage({ viewport: { width: 1280, height: 800 } }); pc.on('pageerror', (e) => errors.push(e.message));
  await pc.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await pc.addInitScript(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files', 'player', 'anime'], navMain: ['files'] })); });
  await pc.goto(base + '#/'); await pc.waitForSelector('.nav-rail .rail-item');
  const rail = await pc.$$eval('.nav-rail [data-dest]', (e) => e.map((x) => x.dataset.dest));
  check('a computer: the rail has every place and no «≡»', rail.length === 7 && rail[6] === 'settings' && !(await pc.$('.nav-more')), rail);
  check('no page errors', !errors.filter((e) => !named.has(e)).length, errors.filter((e) => !named.has(e)));
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });

// The bottom bar: each place lights its own tab (Files lit Files, not Search), a tab goes to its own last place, and
// tapping the open tab goes to its start. More places than a phone's bar holds: three to five main ones (four until chosen) and «≡» (every
// place as a tile, who is using the app, Settings), the split chosen in the customise sheet and kept; Arabic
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
  check('«≡» holds every place, Settings last', JSON.stringify(rows) === '["downloads","search","anime","videos","capture","files","settings"]', rows);
  check('who is using the app on top', !!(await p.$('.nav-menu-sheet .nav-find:first-child + .lk-card .nav-me .prof-av')));
  check('«Search» on the bar is one line', await p.$eval('.bottom-nav [data-dest="search"] .nav-label', (e) => e.getClientRects().length === 1 && e.getBoundingClientRect().height < 24));
  const gaps = await p.evaluate(() => { const r = [...document.querySelectorAll('.nav-places > .tile')].map((e) => e.getBoundingClientRect()); const sh = document.querySelector('.nav-menu-sheet').getBoundingClientRect(); const last = document.querySelector('.nav-menu-edit').getBoundingClientRect(); return { touch: r.some((a, i) => r.slice(i + 1).some((b) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom) < 7.5)), small: r.some((b) => b.width < 48 || b.height < 48), across: new Set(r.map((b) => Math.round(b.left))).size, out: last.bottom > sh.bottom + 1 }; });
  check('its tiles, three to a row, do not touch, and the last row is not cut off', !gaps.touch && !gaps.small && gaps.across === 3 && !gaps.out, gaps);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await tab('files'); check('Files, from «≡», lights «≡»', JSON.stringify(await lit()) === '["more"]' && (await p.evaluate(() => location.hash)) === '#/files', await lit());
  await p.evaluate(() => { location.hash = '#/files?p=%2Fsdcard%2FMovies'; }); await p.waitForTimeout(300);
  check('a folder in Files still lights «≡»', JSON.stringify(await lit()) === '["more"]', await lit());
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-go.on');
  check('«≡» marks the open place', (await p.$eval('.nav-menu-go.on', (e) => e.dataset.dest + e.getAttribute('aria-current'))) === 'filespage'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await tab('search'); const h1 = await p.evaluate(() => location.hash);
  check('Search goes to Search, not to Files\' folder', h1.startsWith('#/search'), h1); check('Search lit', JSON.stringify(await lit()) === '["search"]', await lit());
  await tab('files'); const h2 = await p.evaluate(() => decodeURIComponent(location.hash));
  check('Files comes back to its folder', h2 === '#/files?p=/sdcard/Movies', h2);
  await tab('files'); const h3 = await p.evaluate(() => location.hash); check('the open tab tapped: its start', /^#\/files(\?p=%2F)?$/.test(h3), h3);
  await p.evaluate(() => { location.hash = '#/courses'; }); await p.waitForTimeout(300);
  check('Courses lights Videos', JSON.stringify(await lit()) === '["videos"]', await lit());
  // The bar as the reader wants it («≡» → Customize the bar): Videos to the menu, Files to the bar and to the front,
  // Capture left off; kept across a reload.
  await p.click('.nav-more'); await p.click('.nav-menu-edit'); await p.waitForSelector('.nav-custom .ro-row');
  const cut = () => p.$$eval('.nav-custom > *', (e) => e.map((x) => (x.dataset.k === '^' ? '' : x.dataset.k)).join(' ').trim());
  const step = async (k, key, n = 1) => { for (let i = 0; i < n; i++) { await p.focus(`.nav-custom [data-k="${k}"] .ro-handle`); await p.keyboard.press(`Alt+${key}`); await p.waitForTimeout(60); } };
  check('the customise sheet: four in the bar, a line, the rest in the menu', (await cut()) === 'downloads search anime videos | capture files settings', await cut());
  await step('files', 'ArrowUp', 2); check('Files over the line: a fifth on the bar', (await cut()) === 'downloads search anime videos files | capture settings', await cut());
  await step('capture', 'ArrowUp'); check('a full bar: a sixth takes the last one\'s place', (await cut()) === 'downloads search anime videos capture | files settings', await cut());
  // (Dragged by its handle: Files to the front of the bar; then Videos and Capture back to the menu.)
  // (Taken hold of once it has come to rest: a row still sliding is not where it was measured.)
  { await p.waitForFunction(() => !document.querySelector('.nav-custom').getAnimations({ subtree: true }).some((a) => a.playState === 'running')); const grip = await p.locator('.nav-custom [data-k="files"] .ro-handle').boundingBox(); const to = await p.locator('.nav-custom [data-k="downloads"]').boundingBox();
    await p.mouse.move(grip.x + 20, grip.y + 20); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(grip.x + 20, grip.y + 20 + ((to.y + 4 - grip.y - 20) * i) / 8); await p.mouse.up(); await p.waitForTimeout(150); }
  check('dragged by its handle to the front', (await cut()) === 'files downloads search anime videos | capture settings', await cut());
  await step('videos', 'ArrowDown');
  await p.locator('.nav-custom [data-k="capture"] .switch').click(); await p.waitForTimeout(300);
  const want = '["files","downloads","search","anime","more"]';
  check('the bar as chosen: Files first, Videos in «≡»', JSON.stringify(await bar()) === want, await bar());
  await p.reload(); await p.waitForSelector('.bottom-nav .nav-more');
  check('the split kept across a reload', JSON.stringify(await bar()) === want, await bar());
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-sheet');
  const rows2 = await p.$$eval('.nav-menu-go', (e) => e.map((x) => x.dataset.dest));
  check('«≡»: Videos and Settings there, Capture left off', rows2.includes('videos') && rows2.includes('settings') && !rows2.includes('capture'), rows2);
  // Arabic: the bar and «≡» mirrored — «≡» at the inline end (the left).
  await p.evaluate(() => localStorage.setItem('kr.lang', 'ar')); await p.reload(); await p.waitForSelector('.bottom-nav .nav-more');
  const ar = await p.evaluate(() => { const n = document.querySelector('.bottom-nav'); const m = n.querySelector('.nav-more').getBoundingClientRect(); const f = n.querySelector('[data-dest="files"]').getBoundingClientRect(); return { dir: document.documentElement.dir, more: m.x, first: f.x, label: n.querySelector('.nav-more').textContent }; });
  check('Arabic: «≡» at the left end, the first place at the right', ar.dir === 'rtl' && ar.more < ar.first && ar.label === 'المزيد', ar);
  await p.click('.nav-more'); await p.waitForSelector('.nav-menu-sheet');
  const arRow = await p.evaluate(() => { const [a, b] = [...document.querySelectorAll('.nav-places > .tile')].map((e) => e.getBoundingClientRect()); const r = document.querySelector('.nav-menu-edit'); return { tiles: a.left > b.left, gap: Math.round(r.getBoundingClientRect().right - r.querySelector('svg').getBoundingClientRect().right) }; });
  check('Arabic: the tiles from the right, the rows mirrored (the icon at the right)', arRow.tiles && arRow.gap < 40, arRow);
  await p.keyboard.press('Escape');
  // A phone on its side: the bar stands at the start edge — the right, in Arabic — and the page has the whole height.
  await p.setViewportSize({ width: 860, height: 412 }); await p.waitForTimeout(300);
  const side = await p.evaluate(() => { const n = document.querySelector('.bottom-nav').getBoundingClientRect(); const v = document.querySelector('#app > .view').getBoundingClientRect(); const it = [...document.querySelectorAll('.bottom-nav > *')].map((e) => e.getBoundingClientRect()); return { n: [n.left, n.right, n.top, n.bottom].map(Math.round), v: [v.left, v.right, v.top, v.bottom].map(Math.round), tall: Math.min(...it.map((b) => b.height)), column: it.every((b, i) => !i || b.top >= it[i - 1].bottom - 1) }; });
  check('on its side: a slim bar at the start edge, the page beside it at full height', side.n[1] === 860 && side.n[1] - side.n[0] <= 90 && side.n[3] - side.n[2] >= 408 && side.v[1] <= side.n[0] + 1 && side.v[3] >= 408 && side.tall >= 48 && side.column, side);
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

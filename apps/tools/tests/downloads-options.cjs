// The Downloads options on a stubbed phone, one sheet of cards: Filter (kind), Sort (name, turned round by a second tap and
// by the direction's chip), Display (names only, grouped by state), Fields (size off), all kept over a reload; tiles 48 px;
// the search, and selecting several for one action.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const DIST = path.join(__dirname, '..', 'dist'); const lang = process.argv[2] || 'en';
const srv = http.createServer((q, r) => { let p = q.url.split('?')[0]; if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.woff2') ? 'font/woff2' : 'text/html' }); fs.createReadStream(f).pipe(r); }).listen(0, async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 412, height: 900 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((lang) => {
    localStorage.setItem('kr.lang', lang); const now = Date.now(); window.__calls = [];
    const mk = (id, name, kind, state, done, total, ago, extra = {}) => ({ id, kind, name, source: kind === 'torrent' ? { magnet: 'magnet:?xt=urn:btih:' + id.padEnd(40, '0') } : { url: 'https://x/' + name }, dir: '/d', state, done, total, downSpeed: state === 'downloading' ? 2e6 : 0, upSpeed: 0, eta: state === 'downloading' ? 90 : undefined, peers: 12, seeds: 40, files: [], addedAt: now - ago * 3600e3, engine: 'native', ...extra });
    const tasks = [mk('a', 'Frieren - 05 (1080p).mkv', 'torrent', 'downloading', 4e8, 1.4e9, 1), mk('b', 'ubuntu-26.04.iso', 'http', 'done', 6e9, 6e9, 30), mk('c', 'Song.mp3', 'http', 'paused', 2e6, 8e6, 2), mk('d', 'Big Buck Bunny.mp4', 'http', 'failed', 0, 5e8, 200, { error: 'HTTP 404' }), mk('e', 'Lecture.webm', 'video', 'done', 9e7, 9e7, 50, { meta: { kind: 'video' } })];
    const plugin = new Proxy({ addListener: () => ({ remove() {} }), list: async () => ({ tasks }), pause: async (o) => window.__calls.push(['pause', o.id]), resume: async (o) => window.__calls.push(['resume', o.id]), remove: async (o) => window.__calls.push(['remove', o.id, o.deleteFiles]) }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  }, lang);
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForSelector('.task-card');
  const names = async () => p.$$eval('.task-list > *', (e) => e.map((x) => x.classList.contains('task-group') ? '# ' + x.innerText.replace(/\s+/g, ' ') : x.querySelector('.task-name').textContent));
  console.log('initial:', (await names()).join(' | '));
  // (A phone: one sheet of cards — Sort by tiles with the direction's chip, Display tiles, Filters chips, Fields folded.)
  await p.click('.opt-badge'); await p.waitForSelector('.dl-opt-sheet .opt-card'); console.log('sheet:', (await p.$eval('.dl-opt-sheet .sheet-body', (e) => e.innerText)).replace(/\n+/g, ' / ').slice(0, 300));
  const R = {}; await p.waitForTimeout(300);
  // (The Filter button opens the sheet at Filter, not scrolled to the sort above it.)
  R.atFilter = await p.evaluate(() => { const b = document.querySelector('.dl-opt-sheet .sheet-body'); const f = b.querySelector('[data-card="filter"]').getBoundingClientRect(); const r = b.getBoundingClientRect(); return { top: Math.round(f.top - r.top), st: Math.round(b.scrollTop), max: b.scrollHeight - b.clientHeight }; });
  R.titles = await p.$$eval('.dl-opt-sheet .opt-card-title', (e) => e.map((x) => x.textContent));
  R.tiles = await p.$$eval('.dl-opt-sheet .opt-tile', (e) => e.filter((x) => x.offsetParent).map((x) => { const r = x.getBoundingClientRect(); return Math.min(r.width, r.height); }));
  await p.click('.dl-opt-sheet .opt-chip:has-text("' + (lang === 'ar' ? 'روابط مباشرة' : 'Direct links') + '")'); R.direct = (await names()).join(' | '); console.log('direct only:', R.direct, '| badge', await p.$eval('.opt-badge', (e) => e.dataset.n));
  await p.click('.dl-opt-sheet [data-seg="sort"] [data-v="name"]'); R.name = (await names()).join(' | '); console.log('by name:', R.name);
  await p.click('.dl-opt-sheet [data-seg="sort"] [data-v="name"]'); R.rev = (await names()).join(' | '); console.log('by name again (reversed):', R.rev);
  R.dirDown = await p.$eval('.dl-opt-sheet .opt-dir', (e) => e.dataset.dir);
  R.dirText = await p.$eval('.dl-opt-sheet .opt-dir span', (e) => e.textContent);
  await p.click('.dl-opt-sheet .opt-dir'); R.flip = (await names()).join(' | '); R.dirUpText = await p.$eval('.dl-opt-sheet .opt-dir', (e) => e.dataset.dir + ' ' + e.textContent); console.log('direction chip:', R.flip, R.dirDown);
  await p.click('.dl-opt-sheet [data-seg="look"] [data-v="minimal"]'); await p.click('.dl-opt-sheet [data-seg="group"] [data-v="state"]');
  await p.click('.dl-opt-sheet .opt-fold-head'); await p.click('.dl-opt-sheet [data-field="size"]');
  R.sizeShown = await p.$$eval('.task-card', (e) => e.some((x) => /MB|GB|ميغا|غيغا/.test(x.innerText)));
  await p.screenshot({ path: path.join(__dirname, `shot-dlopts-sheet-${lang}.png`) });
  await p.click('.sheet-head button'); console.log('minimal, grouped by state:', (await names()).join(' | '), '| look', await p.$eval('.task-list', (e) => e.className));
  // (Kept over a reload: the sort, the look, the grouping, the fields, the Fields card open.)
  await p.reload(); await p.waitForSelector('.task-card'); await p.click('.opt-badge'); await p.waitForSelector('.dl-opt-sheet .opt-card');
  R.kept = await p.evaluate(() => { const on = (s) => document.querySelector(`.dl-opt-sheet [data-seg="${s}"] [aria-pressed="true"]`)?.dataset.v; return [on('sort'), on('look'), on('group'), document.querySelector('.dl-opt-sheet [data-field="size"]')?.getAttribute('aria-pressed'), document.querySelector('.dl-opt-sheet [data-field="speed"]')?.getAttribute('aria-pressed')].join(); });
  console.log('kept over a reload:', R.kept); await p.click('.sheet-head button');
  // search
  await p.click('.topbar-actions button[aria-label="' + (lang === 'ar' ? 'ابحث' : 'Search') + '"]').catch(async () => p.click('.topbar-actions button >> nth=0')); await p.fill('.dl-search input', 'song'); await p.waitForTimeout(250); R.search = (await names()).join(' | '); console.log('search song:', R.search);
  await p.fill('.dl-search input', ''); 
  // select: long-press (contextmenu) then act
  await p.click('.task-card >> nth=0', { button: 'right' }); await p.waitForSelector('.select-bar:not([hidden])'); console.log('select bar:', (await p.$eval('.select-bar', (e) => e.innerText)).replace(/\s+/g, ' '));
  await p.screenshot({ path: path.join(__dirname, `shot-dlopts-${lang}.png`) });
  await p.click('.select-bar button[aria-label="' + (lang === 'ar' ? 'حدِّد الكل' : 'Select all') + '"]'); R.sel = await p.$eval('.select-bar .grow', (e) => e.textContent); console.log('selected:', R.sel);
  const checks = { titles: R.titles.length === 4, tiles48: R.tiles.length >= 16 && R.tiles.every((x) => x >= 48), flip: R.flip === R.name && R.dirDown === 'down', sizeHidden: !R.sizeShown, kept: R.kept === 'name,minimal,state,false,true', atFilter: R.atFilter.st > 0 && R.atFilter.top >= 0 && (R.atFilter.top <= 24 || R.atFilter.st >= R.atFilter.max - 1),
    dirWords: R.dirText === (lang === 'ar' ? 'تنازليًّا' : 'descending') && R.dirUpText === (lang === 'ar' ? 'up تصاعديًّا' : 'up ascending') };
  for (const [k, v] of Object.entries(checks)) console.log((v ? 'ok   ' : 'FAIL ') + k, v ? '' : JSON.stringify(R));
  const pass = Object.values(checks).every(Boolean) && !errs.length && R.direct === 'Song.mp3 | ubuntu-26.04.iso | Big Buck Bunny.mp4' && R.name === 'Big Buck Bunny.mp4 | Song.mp3 | ubuntu-26.04.iso' && R.rev === 'ubuntu-26.04.iso | Song.mp3 | Big Buck Bunny.mp4' && /Song\.mp3$/.test(R.search) && /3/.test(R.sel);
  console.log(errs.length ? 'ERRORS ' + errs.join(' ; ') : pass ? 'all passed' : 'FAILED'); await b.close(); srv.close(); process.exit(pass ? 0 : 1); });

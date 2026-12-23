// node tests/dlshow.cjs [en|ar]: the Downloads page grouped by show (D9) — each show's episodes under one head with its
// cover, «N episodes · size» and its title a way to the show's page, in season/episode order; tasks with no show under
// «Other»; the filter chips with their counts (a chip with none left out); «Go to show» on a download's own page; and the
// folder chip in the status bar (D13): the folder's name, its «Saving to» sheet with the whole path and Reset.
// A stubbed phone (KT_VP=<w>x<h> another size; KT_SHOTS=<dir> pictures), no network.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const DIST = path.join(__dirname, '..', 'dist'); const lang = process.argv[2] || 'en'; const SHOTS = process.env.KT_SHOTS;
const srv = http.createServer((q, r) => { let p = q.url.split('?')[0]; if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0, async () => {
  let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
  const [VW, VH] = (process.env.KT_VP || '412x900').split('x').map(Number); const TAG = process.env.KT_VP ? `-${VW}` : '';
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: VW, height: VH } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
  await p.addInitScript((lang) => {
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ lang, dl: { group: 'show' }, downloadDir: '/storage/emulated/0/Download/Anime' })); const now = Date.now();
    const mk = (id, name, state, done, total, ago, meta) => ({ id, kind: 'torrent', name, source: { magnet: 'magnet:?xt=urn:btih:' + id.padEnd(40, '0') }, dir: '/d', state, done, total, downSpeed: state === 'downloading' ? 2e6 : 0, upSpeed: 0, files: [], addedAt: now - ago * 3600e3, engine: 'native', meta });
    const fr = { anilistId: 154587, title: 'Frieren', cover: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2236%22 height=%2252%22%3E%3Crect width=%2236%22 height=%2252%22 fill=%22%23557%22/%3E%3C/svg%3E' };
    const tasks = [mk('a', 'Frieren - 07.mkv', 'downloading', 4e8, 1.4e9, 1, { ...fr, episode: 7 }), mk('b', 'Frieren - 02.mkv', 'done', 1e9, 1e9, 3, { ...fr, episode: 2 }), mk('c', 'ubuntu-26.04.iso', 'done', 6e9, 6e9, 30),
      mk('d', 'Severance S02E03.mkv', 'done', 2e9, 2e9, 5, { imdbId: 'tt11280740', title: 'Severance', season: 2, episode: 3 }), mk('e', 'Severance S01E09.mkv', 'done', 2e9, 2e9, 6, { imdbId: 'tt11280740', title: 'Severance', season: 1, episode: 9 }),
      mk('f', 'Dune Part Two.mkv', 'done', 5e9, 5e9, 8, { imdbId: 'tt15239678', title: 'Dune: Part Two' })];
    const plugin = new Proxy({ addListener: () => ({ remove() {} }), list: async () => ({ tasks }) }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  }, lang);
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForSelector('.task-card');
  const rows = await p.$$eval('.task-list > *', (e) => e.map((x) => x.classList.contains('task-group') ? '# ' + (x.querySelector('.sg-title')?.textContent ?? x.firstChild.textContent) : x.dataset.id));
  console.log('rows:', rows.join(' | '));
  ok('grouped by show, episodes in order', rows.join(' ') === `# Frieren b a # Severance e d # Dune: Part Two f # ${lang === 'ar' ? 'غير ذلك' : 'Other'} c`, rows);
  const heads = await p.$$eval('.show-group', (e) => e.map((x) => ({ img: !!x.querySelector('img'), line: x.querySelector('small').textContent, h: x.querySelector('.sg-go').getBoundingClientRect().height })));
  ok('show head: cover, episodes · size', heads[0].img && /2/.test(heads[0].line) && /GB|غ/.test(heads[0].line) && /·/.test(heads[0].line), heads[0]);
  ok('film head: size only', !/·/.test(heads[2].line), heads[2]);
  ok('head tap target ≥ 48 px', heads.every((x) => x.h >= 48), heads.map((x) => x.h));
  const chips = await p.$$eval('.filter-chips .chip:has(.chip-n)', (e) => e.map((x) => x.textContent));
  console.log('chips:', chips.join(' | '));
  ok('chips carry counts, «Failed» (none) left out', chips.length === 3 && /6$|٦$/.test(chips[0]) && /1$|١$/.test(chips[1]) && /5$|٥$/.test(chips[2]), chips);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `dlshow${TAG}-${lang}.png`) });
  // (The slim status line: a tap opens the speeds, the limits and the folder.)
  await p.click('.dl-status .dl-line'); await p.waitForSelector('.dl-speed .dl-folder');
  const chip = await p.$eval('.dl-speed .dl-folder', (e) => ({ name: e.querySelector('small').textContent, label: e.getAttribute('aria-label'), h: e.getBoundingClientRect().height }));
  ok('folder row: the folder\'s name, «Saving to» in its label', /Anime/.test(chip.name) && /Anime/.test(chip.label) && chip.label.length > 'Anime'.length + 20 && chip.h >= 48, chip);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `dlline${TAG}-${lang}.png`) });
  await p.click('.dl-speed .dl-folder'); await p.waitForSelector('.dl-saving-path', { timeout: 5000 }).catch(() => {});
  const sheet = await p.evaluate(() => ({ path: document.querySelector('.dl-saving-path')?.textContent ?? '', reset: !!document.querySelector('[data-act="reset"]'), change: !!document.querySelector('[data-act="change"]') }));
  ok('«Saving to» sheet: whole path, Change, Reset', /\/storage\/emulated\/0\/Download\/Anime/.test(sheet.path) && sheet.reset && sheet.change, sheet);
  if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `dlfolder${TAG}-${lang}.png`) }); }
  await p.click('[data-act="reset"]'); await p.waitForTimeout(150);
  ok('Reset: back to the default folder', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).downloadDir === ''), null);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.click('.show-group .sg-go >> nth=1'); await p.waitForFunction(() => /#\/tv\/series\/tt11280740/.test(location.hash), null, { timeout: 5000 }).catch(() => {});
  ok('the head opens the show', /#\/tv\/series\/tt11280740/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
  await p.goto(`http://127.0.0.1:${srv.address().port}/#/task/a`); await p.waitForSelector('[data-act="show"]', { timeout: 8000 }).catch(() => {});
  ok('«Go to show» on the download\'s page', !!(await p.$('[data-act="show"]')));
  await p.click('[data-act="show"]').catch(() => {}); await p.waitForTimeout(300);
  ok('it goes to the anime', /#\/anime\/154587/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
  ok('no page errors', !errs.length, errs);
  await b.close(); srv.close(); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
});

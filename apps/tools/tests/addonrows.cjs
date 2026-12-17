// A manifest add-on's catalogue on the TV Discover page, with fakes only: the built-in catalogue, the pictures and
// the add-on answered by routes (no site is asked). Checked on a phone and a computer: the add-on's row comes after
// the built-in ones with its name under the title; a title from it opens the title page built from the add-on's
// title data (its episodes from `videos`), with «More like this» from the same row; and hiding the row.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.env.SHOTS;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
// (The movie and series Top 10 now show their ranks in the rank display face — fetched once from the address the app's
// own font catalogue gives, repo/tools/fonts.json: that catalogue and the rank face's pinned file are the only outside
// addresses allowed below.)
const CATALOGUE = /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/tools\/fonts\.json$/; // (the build's own repository)
const FACES = new Set([...require('../../../repo/tools/fonts.json').fonts.filter((f) => f.id === 'rank').flatMap((f) => f.faces.map((x) => x.url))]);
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const pic = (seed) => `https://img.example/${seed}.svg`;
const TV = (i, type) => ({ id: `tt10000${i}`, imdb_id: `tt10000${i}`, type, name: `${type === 'movie' ? 'Film' : 'Series'} ${i}`, poster: pic(`p${type}${i}`), background: pic(`bg${type}${i}`), releaseInfo: '2024', imdbRating: '8.1', genres: ['Drama'] });
const FK = (i) => ({ id: `fk:${i}`, type: 'series', name: `Fake ${i}`, poster: pic(`fk${i}`), releaseInfo: '2023', genres: [i % 2 ? 'Drama' : 'Comedy'] });
const RECORD = { id: 'stremio:fake', name: 'Fake Add-on', version: '1.0.0', format: 'stremio', code: 'https://addon.example.test/u', repo: 'https://addon.example.test/u/manifest.json?k=1', query: '?k=1', enabled: true,
  serves: ['catalog', 'meta'], catalogs: [{ type: 'series', id: 'picks', name: 'Fake picks', extra: [{ name: 'skip' }] }], metaRes: { types: ['series'], idPrefixes: ['fk:'] }, hints: { configurable: true } };

(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const errors = []; const check = (what, ok) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) errors.push(what); };
  for (const [vw, vh, tag] of [[420, 900, 'phone'], [1440, 900, 'pc']]) {
    const p = await br.newPage({ viewport: { width: vw, height: vh } });
    p.on('pageerror', (e) => errors.push(e.message));
    const outside = [];
    await p.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith(`http://127.0.0.1:${port}/`)) return r.continue(); outside.push(u); return r.fulfill({ status: 404, headers: cors, body: '' }); });
    await p.route('https://img.example/**', (r) => r.fulfill({ headers: cors, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="#468"/></svg>' }));
    await p.route('https://cinemeta-catalogs.strem.io/**', (r) => { const type = r.request().url().includes('/movie/') ? 'movie' : 'series'; r.fulfill({ headers: cors, json: { metas: Array.from({ length: 12 }, (_, i) => TV(i, type)) } }); });
    await p.route('https://v3-cinemeta.strem.io/**', (r) => r.fulfill({ headers: cors, json: { meta: TV(1, 'series') } }));
    const addonAsked = [];
    await p.route('https://addon.example.test/**', (r) => {
      const u = r.request().url(); addonAsked.push(u);
      if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: cors, body: '' });
      if (u === 'https://addon.example.test/u/catalog/series/picks.json?k=1') return r.fulfill({ headers: cors, json: { metas: Array.from({ length: 8 }, (_, i) => FK(i + 1)) } });
      if (u.startsWith('https://addon.example.test/u/catalog/series/picks/skip=')) return r.fulfill({ headers: cors, json: { metas: [] } });
      if (u === 'https://addon.example.test/u/meta/series/fk%3A1.json?k=1') return r.fulfill({ headers: cors, json: { meta: { ...FK(1), name: 'Fake One', description: 'From the add-on.', background: pic('fkbg'),
        videos: [{ id: 'fk:1:1:1', title: 'Pilot', season: 1, episode: 1, released: '2023-01-01T00:00:00Z' }, { id: 'fk:1:1:2', title: 'Second', season: 1, episode: 2, released: '2023-01-08T00:00:00Z' }, { id: 'fk:1:1:3', title: 'Third', season: 1, episode: 3, released: '2023-01-15T00:00:00Z' }] } } });
      return r.fulfill({ status: 404, headers: cors, body: '' });
    });
    await p.addInitScript((lang) => { if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv'], lang })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.tv.tab', 'discover'); }, process.env.LANG_UI || 'en');
    await p.goto(`http://127.0.0.1:${port}/#/tv?tab=discover`); await p.waitForSelector('.dc-poster', { timeout: 15000 });
    // (The add-on installed as the app keeps it, then the page opened again.)
    await p.evaluate((rec) => new Promise((res, rej) => { const o = indexedDB.open('kurokawa-tools', 1); o.onupgradeneeded = () => { for (const s of ['meta', 'files']) if (!o.result.objectStoreNames.contains(s)) o.result.createObjectStore(s); }; o.onsuccess = () => { const tx = o.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put([rec], 'anime:providers'); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }; o.onerror = () => rej(o.error); }), RECORD);
    await p.reload(); await p.waitForSelector('.dc-addon-rail', { timeout: 15000 });
    const order = await p.evaluate(() => { const rails = [...document.querySelectorAll('.dc-rail')]; const i = rails.findIndex((r) => r.classList.contains('dc-addon-rail')); return { i, n: rails.length }; });
    check(`${tag}: the add-on's row comes after the built-in rows`, order.i === order.n - 1 && order.i >= 7);
    await p.evaluate(() => document.querySelector('.dc-addon-rail').scrollIntoView()); await p.waitForSelector('.dc-addon-rail .dc-poster', { timeout: 10000 });
    check(`${tag}: its title and the add-on's name under it`, (await p.textContent('.dc-addon-rail .dc-title')) === 'Fake picks · Series' && (await p.textContent('.dc-addon-rail .dc-caption')) === 'Fake Add-on');
    check(`${tag}: its titles, then «more»`, (await p.$$('.dc-addon-rail .dc-poster')).length === 8 && (await p.$$('.dc-addon-rail .dc-more')).length === 1);
    await p.click('.dc-addon-rail .dc-more'); await p.waitForFunction(() => !document.querySelector('.dc-addon-rail .dc-more'), null, { timeout: 5000 }).catch(() => undefined);
    check(`${tag}: «more» asks the next page (skip); an empty one ends the row`, (await p.$$('.dc-addon-rail .dc-more')).length === 0 && (await p.$$('.dc-addon-rail .dc-poster')).length === 8 && addonAsked.some((u) => u.includes('/picks/skip=8.json?k=1')));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/addonrow-${tag}.png` });
    await p.click('.dc-addon-rail .dc-poster >> nth=0');
    await p.waitForSelector('.tv-entry h2', { timeout: 10000 });
    check(`${tag}: the title page built from the add-on's title data`, (await p.textContent('.tv-entry h2')) === 'Fake One' && (await p.$$('.tv-entry .ep-row')).length === 3 && (await p.textContent('.tv-entry .ep-row')).includes('Pilot'));
    check(`${tag}: no IMDb link for an add-on's own id`, !(await p.$$eval('.tv-entry button', (bs) => bs.some((b) => b.textContent.trim() === 'IMDb'))));
    check(`${tag}: «More like this» from the same row (same genre)`, (await p.$$('.tv-like .dc-poster')).length === 3);
    check(`${tag}: the add-on asked with its query string, only for what it serves`, addonAsked.length > 0 && addonAsked.every((u) => u.endsWith('?k=1')) && !addonAsked.some((u) => /\/(stream|subtitles)\//.test(u)));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/addontitle-${tag}.png` });
    // hiding the row
    await p.goBack(); await p.waitForSelector('.dc-addon-rail'); await p.evaluate(() => document.querySelector('.dc-addon-rail').scrollIntoView());
    await p.click('.dc-addon-rail .dc-head button[aria-label="Hide this row"]');
    check(`${tag}: a hidden row is gone and remembered`, await p.evaluate(() => document.querySelector('.dc-addon-rail').hidden && JSON.parse(localStorage.getItem('kt.settings')).tvHiddenRows.includes('fake:series:picks')));
    check(`${tag}: nothing asked outside the fakes`, outside.every((u) => !/^https?:\/\/(?!127\.0\.0\.1)/.test(u) || /fonts\.|data:/.test(u) || FACES.has(u) || CATALOGUE.test(u)) || (console.log('outside', outside), false));
    await p.close();
  }
  console.log(errors.length ? 'errors ' + JSON.stringify(errors) : 'all passed'); await br.close(); web.close(); process.exit(errors.length ? 1 : 0);
})();

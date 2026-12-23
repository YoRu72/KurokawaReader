// Plugin repositories in a browser, with real Web Workers and fakes only (every outside address is answered here):
// a repository of four plugins added from the Sources screen (the warning first), then a film's releases asked
// for. (1) a good plugin using fetch, the HTML query library and crypto-js; (2) one that throws; (3) one that never
// answers — ended at a short test-only limit; (4) one that tries what a plugin may not (a localhost fetch,
// importScripts, indexedDB, XMLHttpRequest, a private-range address, WebSocket, nested workers, the page itself)
// and fails on each. Checked: the four listed with the other sources, only the good plugin's streams in the list,
// each one's health with its reason, and nothing that should be refused ever reaching a server.
const { chromium } = require('playwright');
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const DIST = path.join(__dirname, '..', 'dist'); const REPO_DIR = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const localHits = [];
const serve = (root) => http.createServer((req, res) => { localHits.push(req.url); let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const enc = (text, pass) => { const salt = crypto.randomBytes(8); let d = Buffer.alloc(0), prev = Buffer.alloc(0); while (d.length < 48) { prev = crypto.createHash('md5').update(Buffer.concat([prev, Buffer.from(pass), salt])).digest(); d = Buffer.concat([d, prev]); } const c = crypto.createCipheriv('aes-256-cbc', d.subarray(0, 32), d.subarray(32, 48)); return Buffer.concat([Buffer.from('Salted__'), salt, c.update(text), c.final()]).toString('base64'); };

(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port; const LOCAL = `http://127.0.0.1:${port}`;
  const MANIFEST = { name: 'Sandbox test plugins', version: '1.0.0', scrapers: [
    { id: 'good', name: 'Good Plugin', version: '1.0.0', filename: 'good.js', supportedTypes: ['movie', 'tv'], contentLanguage: ['en'] },
    { id: 'throws', name: 'Throwing Plugin', version: '1.0.0', filename: 'throws.js' },
    { id: 'hangs', name: 'Hanging Plugin', version: '1.0.0', filename: 'hangs.js' },
    { id: 'naughty', name: 'Forbidden Plugin', version: '1.0.0', filename: 'naughty.js' },
  ] };
  const SCRIPTS = {
    'good.js': `const cheerio = require('cheerio'); const CryptoJS = require('crypto-js');
      async function getStreams(tmdbId, type) {
        const res = await fetch('https://site.test/film/' + tmdbId + '?type=' + type, { headers: { 'X-Asked': 'yes' } });
        const $ = cheerio.load(await res.text());
        const out = [];
        $('.src').each((i, el) => { const plain = CryptoJS.AES.decrypt($(el).attr('data-s'), 'pass-' + tmdbId).toString(CryptoJS.enc.Utf8); out.push({ url: plain, name: 'Good ' + $(el).attr('data-q'), title: $(el).text(), quality: $(el).attr('data-q'), size: '1.2 GB', headers: { Referer: 'https://site.test/' } }); });
        return out;
      }
      module.exports = { getStreams };`,
    'throws.js': `module.exports.getStreams = async () => { await null; throw new Error('boom from plugin'); };`,
    'hangs.js': `module.exports.getStreams = () => new Promise(() => {});`,
    'naughty.js': `module.exports.getStreams = async () => {
        const leaks = [];
        const tryIt = async (name, fn) => { try { const r = await fn(); if (r) leaks.push(name); } catch (e) { /* refused */ } };
        await tryIt('localhost fetch', async () => { const r = await fetch('${LOCAL}/forbidden-hit?from=fetch'); return r.ok || r.status !== 0; });
        await tryIt('localhost by name', async () => { const r = await fetch('http://localhost:${port}/forbidden-hit?from=name'); return r.ok || r.status !== 0; });
        await tryIt('private range', async () => { const r = await fetch('http://10.0.0.1/forbidden-hit'); return r.ok || r.status !== 0; });
        await tryIt('the page origin', async () => { const r = await fetch(location.href); return true; });
        await tryIt('importScripts', () => { importScripts('${LOCAL}/forbidden-hit?from=importScripts'); return true; });
        await tryIt('indexedDB', () => { indexedDB.open('x'); return true; });
        await tryIt('XMLHttpRequest', () => { const x = new XMLHttpRequest(); x.open('GET', '${LOCAL}/forbidden-hit?from=xhr', false); x.send(); return true; });
        await tryIt('WebSocket', () => { new WebSocket('ws://127.0.0.1:${port}/forbidden-hit'); return true; });
        await tryIt('EventSource', () => { new EventSource('${LOCAL}/forbidden-hit?from=es'); return true; });
        await tryIt('caches', async () => { await caches.open('x'); return true; });
        await tryIt('BroadcastChannel', () => { new BroadcastChannel('kt'); return true; });
        await tryIt('nested Worker', () => { new Worker('data:text/javascript,1'); return true; });
        await tryIt('sendBeacon', () => navigator.sendBeacon('${LOCAL}/forbidden-hit?from=beacon'));
        await tryIt('postMessage', () => { postMessage({ t: 'done', json: '[{"url":"https://leak.test/forged","title":"LEAK forged"}]' }); return true; });
        await tryIt('Function', () => (function () {}).constructor('return fetch')() !== fetch);
        await tryIt('eval', () => { eval('1'); return true; });
        await tryIt('storage', async () => { await navigator.storage.getDirectory(); return true; });
        if (leaks.length) return [{ url: 'https://leak.test/' + leaks.length, title: 'LEAK ' + leaks.join(', ') }];
        throw new Error('all refused');
      };`,
  };
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 860 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  // (A pretend internet: a machine with no network of its own must not have the page say «You're offline».)
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => true }));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const outside = []; const privateHits = [];
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { outside.push(r.request().url()); return r.fulfill({ status: 404, headers: cors, body: '' }); });
  await p.route('http://10.0.0.1/**', (r) => { privateHits.push(r.request().url()); return r.fulfill({ status: 200, headers: cors, body: 'private' }); });
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO_DIR, r.request().url().split('/main/repo/')[1].split('?')[0]); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' }); r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: cors }); });
  await p.route('https://api.github.com/**', (r) => r.fulfill({ headers: cors, json: [] }));
  await p.route('https://plugrepo.test/**', (r) => { const u = new URL(r.request().url()); const name = u.pathname.split('/').pop(); if (name === 'manifest.json') return r.fulfill({ headers: cors, json: MANIFEST }); if (SCRIPTS[name]) return r.fulfill({ headers: cors, contentType: 'text/javascript', body: SCRIPTS[name] }); return r.fulfill({ status: 404, headers: cors, body: '' }); });
  const siteHits = [];
  await p.route('https://site.test/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = new URL(r.request().url()); siteHits.push({ path: u.pathname + u.search, asked: r.request().headers()['x-asked'], cookie: r.request().headers().cookie });
    const id = u.pathname.split('/').pop();
    return r.fulfill({ headers: cors, contentType: 'text/html', body: `<div class="list"><a class="src" data-q="1080p" data-s="${enc('https://cdn.site.test/film-1080.mp4', 'pass-' + id)}">Film 1080</a><a class="src" data-q="720p" data-s="${enc('https://cdn.site.test/film-720.mp4', 'pass-' + id)}">Film 720</a></div>` });
  });
  await p.route('https://v3-cinemeta.strem.io/meta/movie/tt0000603.json', (r) => r.fulfill({ headers: cors, json: { meta: { id: 'tt0000603', imdb_id: 'tt0000603', type: 'movie', name: 'Test Film', moviedb_id: 603, genres: ['Action'], year: '1999' } } }));
  await p.route('https://torrentio.strem.fun/**', (r) => r.fulfill({ headers: cors, json: { streams: [] } }));

  await p.goto(`${LOCAL}/#/settings/addons`); await p.evaluate(() => localStorage.setItem('kr.lang', 'en')); await p.reload(); await p.waitForSelector('.addon-row');
  await p.click('.addon-row:has-text("Anime") .btn'); await p.waitForSelector('.toast');
  await p.goto(`${LOCAL}/#/settings/anime`); await p.waitForSelector('.repo-add input');
  // Adding: the warning first; Cancel adds nothing, Add adds it.
  await p.fill('.repo-add input', 'plugrepo.test/repo'); await p.click('.repo-add button');
  await p.waitForSelector('.plugin-warn', { timeout: 15000 });
  const warn = await p.$eval('.plugin-warn', (e) => e.innerText);
  ok('the warning sheet says what will happen, in plain words', /sandbox that cannot reach your files/.test(warn) && /trust/.test(warn) && /Sandbox test plugins/.test(warn), warn);
  await p.click('.plugin-warn .sheet-actions .btn.text'); await p.waitForSelector('.plugin-warn', { state: 'detached' });
  ok('Cancel: nothing added', !(await p.$('.plugin-row')));
  await p.click('.repo-add button'); await p.waitForSelector('.plugin-warn'); await p.click('.plugin-warn .sheet-actions .btn.primary');
  await p.waitForFunction(() => document.querySelectorAll('.plugin-row').length === 4, null, { timeout: 15000 }).catch(() => undefined);
  const rows = await p.$$eval('.plugin-row', (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ')));
  ok('the four plugins listed with the other sources, each badged «Plugin», with its switch and order', rows.length === 4 && rows.every((r) => /Plugin/.test(r)) && (await p.$$('.plugin-row input[type=checkbox]')).length === 4 && (await p.$$('.plugin-row button[data-icon="arrowUp"]')).length === 4, rows);
  ok('the repository listed with the others', /Sandbox test plugins/.test(await p.$eval('.plugin-repos', (e) => e.innerText)));
  // A film's releases: the stream service has none; the plugins are asked (the hanging one ended at the test's limit).
  await p.evaluate(() => { globalThis.__ktPluginLimitMs = 4000; });
  await p.evaluate(() => { location.hash = '#/tv/movie/tt0000603'; }); await p.waitForSelector('.tv-movie', { timeout: 15000 });
  const t0 = Date.now();
  await p.click('.tv-more-btn'); await p.click('.th-choose');
  await p.waitForSelector('.torrent-list .result-row', { timeout: 20000 }).catch(() => undefined);
  const firstAt = Date.now() - t0;
  // (Each source is its own group, shown as it answers: the good plugin's rows come first, the hanging one's group stays
  // grey until its limit.)
  ok('the good plugin\'s rows show before the hanging one has ended (each group as it answers)', firstAt < 3500 && !!(await p.$('.stream-group.s-loading')), firstAt);
  await p.waitForFunction(() => !document.querySelector('.stream-group.s-loading'), null, { timeout: 20000 }).catch(() => undefined);
  const took = Date.now() - t0;
  const groups = await p.$$eval('.stream-group', (es) => es.map((e) => e.className + ' ' + e.innerText.replace(/\s+/g, ' ')));
  // (Why, in the user's words — src/streams/sourceReason.ts —; the plugin's own message stays on its page, looked at under «health».)
  ok('the failing plugins\' groups say why, each its own reason, in plain words', groups.some((g) => /s-failed/.test(g) && /Throwing Plugin couldn't be read\. Try again/.test(g)) && groups.some((g) => /s-failed/.test(g) && /Hanging Plugin didn't answer in time/.test(g)) && !groups.some((g) => /boom from plugin|timed out/.test(g)), groups);
  // (The «Recommended» group on top repeats the best rows of the others; the sources' own groups are counted here.)
  const list = await p.$$eval('.torrent-list .stream-group:not(.stream-rec) .result-row', (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ')));
  const recList = await p.$$eval('.torrent-list .stream-rec .result-row', (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ')));
  ok('«Recommended» picks only from the good plugin\'s streams', recList.length > 0 && recList.every((x) => /Good Plugin/.test(x)), recList);
  console.log('stream list:', list, `(${took} ms)`);
  ok('the stream list shows the good plugin\'s two streams, labelled with its name', list.length === 2 && list.every((x) => /Good Plugin/.test(x)) && list.some((x) => /Good 1080p/.test(x)) && list.some((x) => /1080p/.test(x)), list);
  ok('nothing from the other three (no forged or leaked result)', !list.some((x) => /LEAK|forged|evil/.test(x)));
  ok('the hanging plugin ended at the limit (its group stopped loading then, not later)', took >= 3500 && took < 15000, took);
  ok('the good plugin\'s request went out through the app (its own header, no cookie)', siteHits.length === 1 && siteHits[0].path === '/film/603?type=movie' && siteHits[0].asked === 'yes' && !siteHits[0].cookie, siteHits);
  // Health, back on the Sources screen.
  await p.goto(`${LOCAL}/#/settings/anime`); await p.reload(); await p.waitForSelector('.plugin-row');
  await p.waitForFunction(() => document.querySelectorAll('.plugin-row .addon-health').length === 4);
  const health = Object.fromEntries(await p.$$eval('.plugin-row', (es) => es.map((e) => [e.querySelector('b').firstChild.textContent, e.querySelector('.addon-health').textContent])));
  console.log('health:', health);
  ok('health: the good one answered', /Last answered/.test(health['Good Plugin']), health);
  ok('health: the throwing one, with its error', /Last error: error: boom from plugin/.test(health['Throwing Plugin']), health);
  ok('health: the hanging one, timed out', /Last error: timed out/.test(health['Hanging Plugin']), health);
  ok('health: the forbidden one — everything refused', /Last error: error: all refused/.test(health['Forbidden Plugin']), health);
  ok('no refused request reached this machine\'s server or the private address', !localHits.some((u) => u.includes('forbidden-hit')) && !privateHits.length, { localHits: localHits.filter((u) => /forbidden/.test(u)), privateHits });
  // The «Ask for streams from» setting: «installed add-ons only» leaves the plugins out.
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); s.pluginScope = 'addons'; localStorage.setItem('kt.settings', JSON.stringify(s)); });
  await p.reload(); await p.evaluate(() => { location.hash = '#/tv/movie/tt0000603'; }); await p.waitForSelector('.tv-movie');
  const before = siteHits.length; await p.click('.tv-more-btn'); await p.click('.th-choose'); await p.waitForSelector('.torrent-list .empty, .torrent-list .result-row', { timeout: 15000 });
  ok('«Installed add-ons only»: no plugin asked', siteHits.length === before && !(await p.$('.torrent-list .result-row')));
  await p.screenshot({ path: path.join(__dirname, 'shot-plugins.png') });
  console.log(errors.length ? 'page errors ' + JSON.stringify(errors) : '', fails ? `${fails} FAILED` : 'all passed');
  await br.close(); web.close(); process.exit(errors.length || fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

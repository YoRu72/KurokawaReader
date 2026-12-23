// The play queue (src/library/queue.ts, views/queueSheet.ts, the player's end and buttons), in a browser with fakes
// only (one stand-in add-on, the catalogue answered here, made-up titles, the video made here by ffmpeg). Checked:
// episodes queued from their row's menu, a title from its page and from a card's menu; the queue sheet from the
// library — its order changed (Alt+↓ on a handle), a row taken off and Undo, cleared and Undo —; in the player, at the
// natural end of a queued episode the item after it starts (not the show's next episode, no next-episode card), the
// one watched leaves the queue, «Next» plays the queue's next item and «Previous in queue» shows; «Up next in queue» in
// a computer's episodes drawer. `--shots <dir>`: the pictures (phone and computer, dark; Arabic).
const { chromium } = require('playwright');
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-queue-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '70', '-c:v', 'libvpx', '-b:v', '60k', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'ep.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : null; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
// (Posters drawn here: no picture is fetched from anywhere.)
const pic = (c1, c2) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="90"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="60" height="90" fill="url(#g)"/></svg>`)}`;
const SHOW = 'tt0000777', FILM = 'tt0000778';

(async () => {
  web.listen(0); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`;
  const asked = [];
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', deviceScaleFactor: SHOTS ? 2 : 1 }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const ctxRoute = async (r) => {
    const u = new URL(r.request().url()); const path_ = decodeURIComponent(u.pathname);
    const repo = /\/main\/repo\/(.*)$/.exec(u.pathname); if (repo) { const f = path.join(REPO, repo[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: cors }) : r.fulfill({ status: 404, body: '', headers: cors }); }
    if (u.host === 'good.example.test') {
      if (path_.endsWith('/manifest.json')) return r.fulfill({ headers: cors, json: { id: 'test.good', name: 'Good source', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } });
      const m = /\/stream\/series\/tt0000777:(\d+):(\d+)\.json$/.exec(path_);
      if (m) { asked.push(Number(m[2])); return r.fulfill({ headers: cors, json: { streams: [{ name: 'Good 1080p', title: `Harbour Lights S01E0${m[2]} 1080p WEB`, url: `${BASE}/media/ep.webm?e=${m[2]}` }] } }); }
      return r.fulfill({ headers: cors, json: { streams: [] } });
    }
    if (/\/meta\/series\/tt0000777\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: SHOW, imdb_id: SHOW, type: 'series', name: 'Harbour Lights', poster: pic('#3a5fb0', '#14213d'), genres: ['Drama'], year: '2021–', videos: [1, 2, 3, 4].map((e) => ({ id: `${SHOW}:1:${e}`, season: 1, episode: e, name: `Tide ${e}`, released: `2021-01-0${e}T00:00:00.000Z` })) } } });
    if (/\/meta\/movie\/tt0000778\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: FILM, imdb_id: FILM, type: 'movie', name: 'Glass Orchard', poster: pic('#2bb3a3', '#0d3b36'), genres: ['Drama'], year: '2019' } } });
    if (/\/stream\//.test(u.pathname)) return r.fulfill({ headers: cors, json: { streams: [] } });
    return r.fulfill({ status: 404, headers: cors, body: '' });
  };
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, ctxRoute);
  await ctx.addInitScript(() => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); if (!localStorage.getItem('kt.player')) localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never' })); });
  const setup = async (pg) => {
    const settings = (o) => pg.evaluate((x) => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); Object.assign(s, x); localStorage.setItem('kt.settings', JSON.stringify(s)); }, o);
    await pg.goto(`${BASE}/#/settings/addons`);
    await settings({ addons: ['player', 'anime', 'tv'], playerWith: 'app', uiMode: 'dark', streamPick: { streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlayNextEpisodeEnabled: true, streamAutoPlayTimeoutSeconds: 1 } });
    await pg.goto(`${BASE}/#/settings/anime`); await pg.reload(); await pg.waitForSelector('.repo-add input'); await pg.waitForTimeout(800);
    await pg.fill('.repo-add input', 'https://good.example.test/manifest.json'); await pg.waitForTimeout(200); await pg.click('.repo-add button');
    await pg.waitForFunction(() => document.body.innerText.includes('Good source'), null, { timeout: 20000 });
  };
  await setup(p);
  const clean = () => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim, .toast').forEach((e) => e.remove()));
  const queue = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.queue') || '[]').map((x) => `${x.mid}${x.episode !== undefined ? `:${x.episode}` : ''}`));
  const menuPick = async (sel, label) => { await p.dispatchEvent(sel, 'contextmenu'); await p.waitForSelector('.dest-row'); await p.locator('.dest-row', { hasText: label }).first().click(); await sleep(200); await clean(); };
  const playing = async (e) => p.waitForFunction((n) => { const v = document.querySelector('.kt-player video.kt-video'); return !!v && v.readyState >= 1 && (v.currentSrc || v.src).includes(`e=${n}`); }, e, { timeout: 25000 }).then(() => true, () => false);

  // ---- adding: episodes from their row's menu, the film from its page, the show from a card's menu
  await p.evaluate((id) => { location.hash = `#/tv/series/${id}`; }, SHOW); await p.waitForSelector('.ep-row', { timeout: 15000 }); await clean();
  for (const n of [1, 3, 2]) await menuPick(`.ep-row[data-se="1:${n}"]`, 'Add to queue');
  ok('episodes queued from their rows, in the order chosen', JSON.stringify(await queue()) === JSON.stringify([`${SHOW}:1`, `${SHOW}:3`, `${SHOW}:2`]), await queue());
  await menuPick('.ep-row[data-se="1:3"]', 'Remove from queue'); await menuPick('.ep-row[data-se="1:3"]', 'Add to queue');
  ok('«Remove from queue» on a queued row; added again it goes to the end', JSON.stringify(await queue()) === JSON.stringify([`${SHOW}:1`, `${SHOW}:2`, `${SHOW}:3`]), await queue());
  await p.evaluate((id) => { location.hash = `#/tv/movie/${id}`; }, FILM); await p.waitForSelector('.tv-more-btn', { timeout: 15000 }); await clean();
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'title-phone.png') });
  await p.click('.tv-more-btn'); await p.click('.queue-btn'); await sleep(300); await p.click('.tv-more-btn');
  const btn = await p.$eval('.queue-btn', (b) => ({ on: b.classList.contains('is-on'), text: b.textContent })).catch(() => null);
  ok('a film\'s page: «Add to queue» puts it in, the button then says «In queue»', (await queue()).includes(FILM) && btn?.on && /In queue/.test(btn.text), btn);
  await p.evaluate(() => { const s = { id: 'tt0000779', type: 'series', name: 'Quiet Meridian', poster: undefined, added: Date.now() }; localStorage.setItem('kt.tv.watchlist', JSON.stringify([s])); });
  await p.evaluate(() => { location.hash = '#/tv?tab=watchlist'; }); await p.waitForSelector('.lib-grid .tv-card', { timeout: 15000 }); await clean();
  await menuPick('.lib-grid .tv-card', 'Add to queue');
  ok('a card\'s menu: a series queued as its next episode to watch', (await queue()).at(-1) === 'tt0000779', await queue());

  // ---- the sheet: the order, a row off with Undo, cleared with Undo
  const sheetNames = () => p.$$eval('.q-sheet .q-row', (rs) => rs.map((r) => r.querySelector('.q-name').textContent + '|' + r.querySelector('.q-sub').textContent));
  await p.click('.lib-queue'); await p.waitForSelector('.q-sheet .q-row');
  const rows0 = await sheetNames();
  ok('the library\'s «Queue · 5» opens the sheet: each item with what it is', rows0.length === 5 && /Harbour Lights\|S01 · E01/.test(rows0[0]) && /Glass Orchard\|Film/.test(rows0[3]) && /Quiet Meridian\|Next episode to watch/.test(rows0[4]), rows0);
  await p.focus('.q-sheet .q-row >> nth=1 >> .ro-handle'); await p.keyboard.press('Alt+ArrowDown'); await sleep(200);
  ok('Alt+↓ on a handle moves the row down', JSON.stringify((await queue()).slice(0, 3)) === JSON.stringify([`${SHOW}:1`, `${SHOW}:3`, `${SHOW}:2`]), await queue());
  await p.click('.q-sheet .q-row >> nth=4 >> .q-del'); await sleep(200);
  ok('a row taken off', (await queue()).length === 4 && !(await queue()).includes('tt0000779'));
  await p.locator('.toast button', { hasText: 'Undo' }).first().click(); await sleep(200);
  ok('…Undo puts it back', (await queue()).includes('tt0000779') && (await p.$$('.q-sheet .q-row')).length === 5);
  if (SHOTS) { await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.screenshot({ path: path.join(SHOTS, 'sheet-phone.png') }); }
  await p.click('.q-clear'); await sleep(200);
  ok('cleared: the sheet says the queue is empty', (await queue()).length === 0 && !!(await p.$('.q-sheet .q-empty')));
  await p.locator('.toast button', { hasText: 'Undo' }).first().click(); await sleep(200);
  ok('…Undo brings all five back', (await queue()).length === 5);
  await p.click('.q-sheet [data-sw="queue-stop"]'); const armed = await p.evaluate(() => localStorage.getItem('kt.queue.stopAtEnd'));
  await p.click('.q-sheet [data-sw="queue-stop"]'); const disarmed = await p.evaluate(() => localStorage.getItem('kt.queue.stopAtEnd'));
  ok('the sheet\'s «Stop when the queue ends» switch arms and disarms', armed === '1' && disarmed === null, { armed, disarmed });
  await clean();

  // ---- the player: at the end of a queued episode, the queue's next item (episode 3, not 2); the watched one leaves
  await p.evaluate((id) => { location.hash = `#/tv/series/${id}`; }, SHOW); await p.waitForSelector('.ep-row', { timeout: 15000 }); await clean();
  await p.click('.ep-row[data-se="1:1"]'); await p.waitForSelector('.dest-row'); await p.locator('.dest-row', { hasText: 'Watch now' }).first().click();
  // (Picked from its list when the list comes: the queue's advance is what is checked, not the first pick.)
  await p.waitForSelector('.stream-group[data-source="stremio:test.good"] .result-play, .kt-player video', { timeout: 15000 }).catch(() => undefined);
  if (await p.$('.stream-group[data-source="stremio:test.good"] .result-play')) await p.click('.stream-group[data-source="stremio:test.good"] .result-play');
  const p1 = await playing(1);
  ok('episode 1 plays', p1);
  const nextShown = await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-ctr button, .kt-bottom button')].find((x) => x.getAttribute('aria-label') === 'Next episode'); return b ? !b.hidden : null; });
  ok('«Next episode» shows', nextShown === true, nextShown);
  await p.evaluate(() => { const v = document.querySelector('.kt-player video.kt-video'); v.currentTime = v.duration - 1.5; void v.play(); });
  // (Started as the next-episode rules start one: played by itself, or — nothing picked — its list, the picked one played.)
  const viaList = async (e) => { await p.waitForFunction((n) => { const v = document.querySelector('.kt-player video.kt-video'); return (!!v && (v.currentSrc || v.src).includes(`e=${n}`)) || document.querySelector('.stream-sheet-list')?.innerText.includes(`S1 E${n}`); }, e, { timeout: 25000 }).catch(() => undefined);
    const list = await p.$eval('.stream-sheet-list', (x) => x.innerText.split('\n')[0]).catch(() => ''); if (list) { await p.click('.stream-group[data-source="stremio:test.good"] .result-play'); } return { list, playing: await playing(e) }; };
  const third = await viaList(3);
  ok('at its natural end the queue\'s next item starts (episode 3, not the show\'s episode 2)', third.playing && asked.includes(3) && !asked.includes(2) && (!third.list || /S1 E3/.test(third.list)), { asked, third });
  ok('no next-episode card came for episode 2', !asked.includes(2));
  await sleep(300);
  ok('the one watched left the queue; the one playing stays', JSON.stringify(await queue()) === JSON.stringify([`${SHOW}:3`, `${SHOW}:2`, FILM, 'tt0000779']), await queue());
  await p.evaluate(() => document.querySelector('.kt-player')?.classList.remove('hide-ui'));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'player-phone.png') });
  // (Its button pressed directly: headless Chromium may lay the player's «picture can't be shown» sheet over the tiny video.)
  await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-ctr button, .kt-bottom button')].find((x) => x.getAttribute('aria-label') === 'Next episode'); b?.click(); });
  const second = await viaList(2);
  ok('«Next» plays the queue\'s next item (episode 2)', second.playing && (!second.list || /S1 E2/.test(second.list)), { asked, second });
  const prevQ = await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-ctr button, .kt-bottom button')].find((x) => x.getAttribute('aria-label') === 'Previous in queue'); return b ? !b.hidden : null; });
  ok('«Previous in queue» shows (episode 3 is before it, unfinished)', prevQ === true, prevQ);
  // («Stop when the queue ends»: episode 2 made the last item; at its end the player closes, nothing else starts.)
  await p.evaluate(() => { localStorage.setItem('kt.queue', JSON.stringify(JSON.parse(localStorage.getItem('kt.queue')).filter((x) => x.mid === 'tt0000777'))); localStorage.setItem('kt.queue.stopAtEnd', '1'); });
  await p.evaluate(() => { const v = document.querySelector('.kt-player video.kt-video'); v.currentTime = v.duration - 1.5; void v.play(); });
  const closed = await p.waitForSelector('.kt-player', { state: 'detached', timeout: 15000 }).then(() => true, () => false);
  ok('armed, the end of the queue\'s last item closes the player and disarms the switch', closed && (await p.evaluate(() => localStorage.getItem('kt.queue.stopAtEnd'))) === null, closed);
  await clean();

  // ---- a computer: the sheet (↑/↓ kept), «Up next in queue» in the episodes drawer; Arabic
  const pc = await br.newContext({ viewport: { width: 1258, height: 800 }, colorScheme: 'dark', deviceScaleFactor: SHOTS ? 2 : 1 }); const q = await pc.newPage(); q.on('pageerror', (e) => errors.push(e.message));
  await pc.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => ctxRoute(r));
  await q.addInitScript(() => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); if (!localStorage.getItem('kt.player')) localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never' })); });
  await setup(q);
  await q.evaluate((posters) => { const now = Date.now(); localStorage.setItem('kt.queue', JSON.stringify([
    { id: 'q1', kind: 'tv', mid: 'tt0000777', type: 'series', name: 'Harbour Lights', poster: posters[0], season: 1, episode: 3, added: now },
    { id: 'q2', kind: 'tv', mid: 'tt0000778', type: 'movie', name: 'Glass Orchard', poster: posters[1], added: now },
    { id: 'q3', kind: 'anime', mid: '4242', name: 'Lantern Season', poster: posters[2], season: 1, episode: 7, added: now },
    { id: 'q4', kind: 'tv', mid: 'tt0000779', type: 'series', name: 'Quiet Meridian', added: now }])); }, [pic('#3a5fb0', '#14213d'), pic('#2bb3a3', '#0d3b36'), pic('#8a6cf0', '#2a1d5c')]);
  await q.evaluate(() => { location.hash = '#/tv?tab=watchlist'; }); await q.waitForSelector('.lib-queue', { timeout: 20000 });
  ok('a computer: the library\'s button counts the queue', /Queue · 4/.test(await q.$eval('.lib-queue', (b) => b.textContent)));
  await q.click('.lib-queue'); await q.waitForSelector('.q-sheet .q-row'); await sleep(400);
  if (SHOTS) { await q.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await q.screenshot({ path: path.join(SHOTS, 'sheet-pc.png') }); }
  ok('a computer\'s rows keep their ↑/↓ buttons', await q.evaluate(() => getComputedStyle(document.querySelectorAll('.q-sheet .q-row')[1].querySelector('.ro-up')).display !== 'none'));
  await q.click('.q-sheet .q-row >> nth=0 >> .ro-down'); await sleep(200);
  ok('↓ moves the first item down', await q.evaluate(() => JSON.parse(localStorage.getItem('kt.queue'))[1].id === 'q1'));
  await q.click('.q-sheet .q-row >> nth=1 >> .ro-up'); await sleep(200); await q.keyboard.press('Escape'); await sleep(200);
  await q.evaluate((id) => { location.hash = `#/tv/series/${id}`; }, SHOW); await q.waitForSelector('.ep-row', { timeout: 15000 }); await q.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim, .toast').forEach((e) => e.remove()));
  if (SHOTS) await q.screenshot({ path: path.join(SHOTS, 'title-pc.png') });
  await q.click('.ep-row[data-se="1:3"]'); await q.waitForSelector('.dest-row'); await q.locator('.dest-row', { hasText: 'Watch now' }).first().click();
  await q.waitForSelector('.stream-group[data-source="stremio:test.good"] .result-play, .kt-player video', { timeout: 15000 }).catch(() => undefined);
  if (await q.$('.stream-group[data-source="stremio:test.good"] .result-play')) await q.click('.stream-group[data-source="stremio:test.good"] .result-play');
  const pcPlaying = await q.waitForFunction(() => { const v = document.querySelector('.kt-player video.kt-video'); return !!v && v.readyState >= 1 && (v.currentSrc || v.src).includes('e=3'); }, null, { timeout: 25000 }).then(() => true, () => false);
  ok('a computer: the queued episode plays', pcPlaying);
  await q.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove()); document.querySelector('.kt-player video')?.pause(); });
  await q.keyboard.press('Shift+E'); await q.waitForSelector('.pcx-epd-row[data-key^="q:"]', { timeout: 10000 }).catch(() => undefined); await sleep(500);
  const drawer = await q.$$eval('.pcx-epd-row', (rs) => rs.map((r) => r.dataset.key + '|' + (r.querySelector('.pcx-epd-facts')?.textContent ?? '')));
  ok('the episodes drawer: «Up next in queue» lists the items after the one playing', drawer.filter((x) => x.startsWith('q:')).length === 3 && drawer.some((x) => /^q:q2\|Up next in queue · Film/.test(x)), drawer);
  if (SHOTS) await q.screenshot({ path: path.join(SHOTS, 'drawer-pc.png') });
  await q.keyboard.press('Escape'); await q.evaluate(() => document.querySelector('.kt-top button[data-icon="back"]')?.click()); await sleep(500);
  if (SHOTS) {
    await q.evaluate(() => localStorage.setItem('kr.lang', 'ar')); await q.evaluate(() => { location.hash = '#/tv?tab=watchlist'; }); await q.reload(); await q.waitForSelector('.lib-queue', { timeout: 20000 }); await q.click('.lib-queue'); await q.waitForSelector('.q-sheet .q-row'); await sleep(400);
    await q.screenshot({ path: path.join(SHOTS, 'sheet-pc-ar.png') });
    ok('Arabic: the sheet runs right to left', await q.evaluate(() => getComputedStyle(document.querySelector('.q-sheet .q-row')).direction === 'rtl'));
  }
  await pc.close();

  console.log(errors.length ? 'errors ' + JSON.stringify(errors) : '');
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  console.log(fails || errors.length ? 'FAILED' : 'all passed'); process.exit(fails || errors.length ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });

// The next episode's card in the player (src/streams/nextUp.ts), in a browser with fakes only (one stand-in add-on,
// the catalogue answered here, the video made here by ffmpeg). Checked: near the end of a series' episode the card comes;
// with «I choose» and nothing ready it has no countdown, starts nothing by itself and offers «Choose a release» (the
// next episode's list); with «the first stream» it counts down, Cancel stops it, and when it runs out the next
// episode's stream is picked by the mode and plays; «Play the next one» off: no card.
const { chromium } = require('playwright');
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-nextup-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '75', '-c:v', 'libvpx', '-b:v', '60k', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'ep.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  // (The look at a link before it plays by itself — streams/preflight.ts — asks for two bytes: no whole size told, else this small clip is a stub; nor kept by the browser, which would tell it.)
  if (range?.[0] === 'bytes=0-1') { res.writeHead(206, { 'content-type': type, 'content-range': 'bytes 0-1/*', 'cache-control': 'no-store', 'content-length': 2 }); fs.createReadStream(f, { start: 0, end: 1 }).pipe(res); return; }
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'content-length': size }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : null; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  web.listen(0); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`;
  const asked = []; // the episodes whose streams were asked for
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await br.newPage({ viewport: { width: 412, height: 860 } }); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url()); const path_ = decodeURIComponent(u.pathname);
    const repo = /\/main\/repo\/(.*)$/.exec(u.pathname); if (repo) { const f = path.join(REPO, repo[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: cors }) : r.fulfill({ status: 404, body: '', headers: cors }); }
    if (u.host === 'good.example.test') {
      if (path_.endsWith('/manifest.json')) return r.fulfill({ headers: cors, json: { id: 'test.good', name: 'Good source', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } });
      const m = /\/stream\/series\/tt0000888:(\d+):(\d+)\.json$/.exec(path_);
      if (m) { asked.push(Number(m[2])); return r.fulfill({ headers: cors, json: { streams: [{ name: 'Good 1080p', title: `Show S01E0${m[2]} 1080p WEB`, url: `${BASE}/media/ep.webm?e=${m[2]}` }] } }); }
      return r.fulfill({ headers: cors, json: { streams: [] } });
    }
    if (/\/meta\/series\/tt0000888\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: 'tt0000888', imdb_id: 'tt0000888', type: 'series', name: 'Test Show', genres: ['Drama'], year: '2020–', videos: [1, 2, 3].map((e) => ({ id: `tt0000888:1:${e}`, season: 1, episode: e, name: `Part ${e}`, released: `2020-01-0${e}T00:00:00.000Z` })) } } });
    if (/\/stream\//.test(u.pathname)) return r.fulfill({ headers: cors, json: { streams: [] } });
    return r.fulfill({ status: 404, headers: cors, body: '' });
  });
  await p.addInitScript(() => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); if (!localStorage.getItem('kt.player')) localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never' })); });
  const settings = (o) => p.evaluate((x) => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); Object.assign(s, x); localStorage.setItem('kt.settings', JSON.stringify(s)); }, o);
  await p.goto(`${BASE}/#/settings/addons`);
  await settings({ addons: ['player', 'anime', 'tv'], playerWith: 'app', streamPick: { streamAutoPlayMode: 'MANUAL' } });
  await p.goto(`${BASE}/#/settings/anime`); await p.reload(); await p.waitForSelector('.repo-add input'); await p.waitForTimeout(800);
  await p.fill('.repo-add input', 'https://good.example.test/manifest.json'); await p.waitForTimeout(200); await p.click('.repo-add button');
  await p.waitForFunction(() => document.body.innerText.includes('Good source'), null, { timeout: 20000 }); await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));

  const clean = () => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim, .toast').forEach((e) => e.remove()));
  const show = async () => { await p.evaluate(() => { location.hash = '#/tv/series/tt0000888'; }); await p.waitForSelector('.ep-row', { timeout: 15000 }); await clean(); };
  const epSheet = async (label) => { await p.click('.ep-row >> nth=0'); await p.waitForSelector('.ep-sheet .dest-row, .ep-menu .dest-row'); await p.locator('.dest-row', { hasText: label }).first().click(); };
  const playing = async (e) => p.waitForFunction((n) => { const v = document.querySelector('.kt-player video.kt-video'); return !!v && v.readyState >= 1 && (v.currentSrc || v.src).includes(`e=${n}`); }, e, { timeout: 25000 }).then(() => true, () => false);
  const nearEnd = () => p.evaluate(() => { const v = document.querySelector('.kt-player video.kt-video'); v.currentTime = v.duration - 18; void v.play(); });
  const leave = async () => { await clean(); await p.evaluate(() => document.querySelector('.kt-player')?.classList.remove('hide-ui')); await p.click('.kt-player:not(.kt-start) .kt-top button[data-icon="back"]', { timeout: 5000 }).catch((e) => console.log('leave click failed', String(e).slice(0, 300))); await p.waitForSelector('.kt-player', { state: 'detached', timeout: 8000 }).catch(() => undefined); await clean(); };

  // «I choose», nothing ready: the card offers the list, no countdown, nothing starts by itself.
  await show(); await epSheet('Choose a release'); await p.waitForSelector('.stream-group[data-source="stremio:test.good"] .result-play', { timeout: 15000 });
  await p.click('.stream-group[data-source="stremio:test.good"] .result-play');
  ok('episode 1 plays (chosen from the list)', await playing(1));
  await nearEnd(); const manual = await p.waitForSelector('.kt-next', { timeout: 8000 }).then(() => true, () => false);
  const mc = await p.evaluate(() => { const c = document.querySelector('.kt-next'); return c ? { cls: c.className, text: c.innerText.replace(/\s+/g, ' '), count: !!c.querySelector('.kt-next-count'), choose: !!c.querySelector('.kt-next-choose') } : null; });
  ok('«I choose»: the card comes near the end, names the next episode, offers «Choose a release», no countdown', manual && /manual/.test(mc?.cls) && /Test Show/.test(mc?.text) && /S01E02/.test(mc?.text) && mc.choose && !mc.count, mc);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'shot-nextup-manual.png') });
  const before = asked.length; await sleep(11500);
  ok('…and nothing starts by itself', asked.length === before && (await playing(1)) && !!(await p.$('.kt-next')), { asked });
  await p.$eval('.kt-next-choose', (b) => b.click());
  await p.waitForSelector('.stream-sheet-list', { timeout: 10000 }).catch(() => undefined);
  const sheetTitle = await p.$eval('.stream-sheet-list', (e) => e.innerText.split('\n')[0]).catch(() => '');
  ok('«Choose a release» leaves the player and opens the next episode\'s list', !(await p.$('.kt-player')) && /S1 E2/.test(sheetTitle), sheetTitle);
  await clean();

  // Left for the next one from its card, before the watched point (90 %): the episode is finished all the same.
  const seenOne = () => p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('kt.tv.seen') || '{}')).includes('tt0000888:1:1'));
  await p.evaluate(() => localStorage.removeItem('kt.tv.seen')); await p.reload(); await show(); await epSheet('Choose a release'); await p.waitForSelector('.stream-group[data-source="stremio:test.good"] .result-play', { timeout: 15000 });
  await p.click('.stream-group[data-source="stremio:test.good"] .result-play'); await playing(1); await nearEnd(); await p.waitForSelector('.kt-next-choose', { timeout: 8000 });
  const unseen = !(await seenOne()); const at = await p.evaluate(() => { const v = document.querySelector('.kt-player video.kt-video'); return v.currentTime / v.duration; });
  await p.$eval('.kt-next-choose', (b) => b.click()); await p.waitForSelector('.stream-sheet-list', { timeout: 10000 }).catch(() => undefined);
  ok('left from the card at about 77 %: the episode is marked watched', unseen && at < 0.9 && (await p.waitForFunction(() => 'tt0000888:1:1' in JSON.parse(localStorage.getItem('kt.tv.seen') || '{}'), null, { timeout: 3000 }).then(() => true, () => false)), { unseen, at });
  await clean();

  // «The first stream», «next episode» playing on: the card counts down; its X stops it.
  await settings({ streamPick: { streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlayNextEpisodeEnabled: true, streamAutoPlayTimeoutSeconds: 1 } }); await p.reload();
  await show(); await epSheet('Watch now'); ok('episode 1 plays (picked by itself)', await playing(1));
  // (The mouse off where the card comes: a mouse resting on it pauses the countdown.)
  await p.mouse.move(2, 2); await nearEnd(); await p.waitForSelector('.kt-next.auto', { timeout: 8000 }).catch(() => undefined);
  const c0 = await p.$eval('.kt-next-count', (e) => e.textContent).catch(() => ''); await sleep(2300); const c1 = await p.$eval('.kt-next-count', (e) => e.textContent).catch(() => '');
  ok('the card counts down', /Starts in 10 s/.test(c0) && /Starts in [78] s/.test(c1), [c0, c1]);
  // (A mouse on the card — entered, then resting, no move — pauses the countdown the whole time; leaving goes on.)
  const pe = (type, kind) => p.evaluate(([type, kind]) => document.querySelector('.kt-next')?.dispatchEvent(new PointerEvent(type, { pointerType: kind, pointerId: 3 })), [type, kind]);
  const cnt = () => p.$eval('.kt-next-bar i', (e) => parseFloat(e.style.width) || 0).catch(() => -1);
  await pe('pointerenter', 'mouse'); const h0 = await cnt(); await sleep(1500); const h1 = await cnt(); await pe('pointerleave', 'mouse'); await sleep(700); const h2 = await cnt();
  ok('a mouse resting on the card pauses the countdown; leaving it goes on', h0 > 0 && Math.abs(h1 - h0) < 0.5 && h2 > h1 + 2, [h0, h1, h2]);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'shot-nextup-auto.png') });
  // (Headless Chromium may not paint the tiny test video, so the player's «picture can't be shown» sheet can lie over it: the button pressed directly.)
  await p.$eval('.kt-next-close', (b) => b.click()); const asked0 = asked.filter((x) => x === 2).length; await sleep(10000);
  ok('its X: the card goes and nothing more happens', !(await p.$('.kt-next')) && asked.filter((x) => x === 2).length === asked0 && (await playing(1)), { asked });
  await leave();

  // (P15) The card never over the controls; Esc puts it away on a computer, a swipe (down or sideways, past 60 px) on a
  // phone — a short one brings it back —; the player stays, nothing starts.
  const swipe = (dx, dy) => p.evaluate(([dx, dy]) => { const c = document.querySelector('.kt-next'); const b = c.querySelector('.kt-next-text').getBoundingClientRect(); const x = b.left + 10, y = b.top + 5; const ev = (type, xx, yy) => c.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: xx, clientY: yy }));
    ev('pointerdown', x, y); for (let i = 1; i <= 6; i++) ev('pointermove', x + (dx * i) / 6, y + (dy * i) / 6); ev('pointerup', x + dx, y + dy); }, [dx, dy]);
  await show(); await epSheet('Watch now'); await playing(1); await nearEnd(); await p.waitForSelector('.kt-next.auto', { timeout: 8000 }).catch(() => undefined);
  await p.evaluate(() => document.querySelector('.kt-player')?.classList.remove('hide-ui')); await sleep(300);
  const place = await p.evaluate(() => { const c = document.querySelector('.kt-next').getBoundingClientRect(); const b = [...document.querySelectorAll('.kt-bottom button, .kt-bottom .kt-seek')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()); return { card: c.bottom, top: Math.min(...b.map((x) => x.top)) }; });
  ok('the card sits above the bottom controls, never over them', place.card <= place.top + 1, place);
  await clean(); await p.click('.kt-next .kt-next-title'); await sleep(1300);
  const tapped = await p.evaluate(() => { const c = document.querySelector('.kt-next'); return c ? { stopped: c.classList.contains('stopped'), count: c.querySelector('.kt-next-count')?.hidden } : null; });
  ok('a tap on the card (off its buttons) stops the countdown; the card stays', !!tapped && tapped.stopped && tapped.count === true, tapped);
  await p.keyboard.press('Escape'); await sleep(400);
  ok('Esc puts the card away; the player stays', !(await p.$('.kt-next')) && !!(await p.$('.kt-player')), { asked });
  const nextBtn = (act) => p.evaluate((a) => { const b = [...document.querySelectorAll('.kt-ctr button, .kt-bottom button')].find((x) => x.getAttribute('aria-label') === 'Next episode'); if (b && a) b.click(); return b ? !b.hidden : null; }, act);
  await nextBtn(true);
  ok('the card closed, the controls\' «Next episode» still plays the next one', await playing(2), { asked });
  await leave();
  // The last episode: «Next episode» says there is none, and goes.
  await show(); await p.click('.ep-row >> nth=2'); await p.waitForSelector('.ep-sheet .dest-row, .ep-menu .dest-row'); await p.locator('.dest-row', { hasText: 'Watch now' }).first().click(); await playing(3);
  const b0 = await nextBtn(false); await nextBtn(true);
  const none = await p.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('No next episode')), null, { timeout: 8000 }).then(() => true, () => false);
  ok('the last episode: «Next episode» says there is none and goes', b0 === true && none && (await nextBtn(false)) === false && !(await p.$('.kt-next')), { b0, none });
  await leave();
  await show(); await epSheet('Watch now'); await playing(1); await nearEnd(); await p.waitForSelector('.kt-next.auto', { timeout: 8000 }).catch(() => undefined);
  await swipe(0, 30); await sleep(400);
  ok('a short swipe: the card comes back', await p.$eval('.kt-next', (c) => c.style.transform === '' && !c.classList.contains('leaving')).catch(() => false));
  await swipe(0, 110); await sleep(400);
  ok('a swipe down past 60 px puts it away; the player stays', !(await p.$('.kt-next')) && !!(await p.$('.kt-player')));
  await leave();

  // …and when it runs out, the next episode's stream is picked by the mode and plays.
  await show(); await epSheet('Watch now'); await playing(1); await nearEnd();
  await p.waitForSelector('.kt-next.auto', { timeout: 8000 }).catch(() => undefined);
  // (The pick announced with 3-2-1 before it plays — src/player/starting.ts countdown, P07.)
  const counted = await p.waitForSelector('.kt-start.counting .kt-count-big', { timeout: 20000 }).then(() => true, () => false);
  ok('the countdown ran out: the picked stream announced with 3-2-1 first', counted);
  ok('the countdown ran out: episode 2 picked and playing', await playing(2), { asked, dom: await p.evaluate(() => ({ players: [...document.querySelectorAll('.kt-player')].map((e) => e.className + ' ' + e.getAttribute('aria-label') + ' ' + (e.querySelector('video')?.currentSrc ?? '')), sheets: [...document.querySelectorAll('.sheet')].map((e) => e.innerText.slice(0, 80)), toasts: [...document.querySelectorAll('.toast')].map((e) => e.textContent) })) });
  ok('…its stream asked for from the source', asked.includes(2), asked);
  await leave();

  // «Play the next one» off: no card.
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.player') || '{}'); s.autoplayNext = false; localStorage.setItem('kt.player', JSON.stringify(s)); }); await p.reload();
  await show(); await epSheet('Watch now'); await playing(1); await nearEnd(); await sleep(3000);
  ok('«Play the next one» off: no card', !(await p.$('.kt-next')));
  await leave();

  // Right to left: the card at the end side (the left).
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.player') || '{}'); s.autoplayNext = true; localStorage.setItem('kt.player', JSON.stringify(s)); localStorage.setItem('kr.lang', 'ar'); }); await p.reload();
  await show(); await p.click('.ep-row >> nth=0'); await p.waitForSelector('.dest-row'); await p.locator('.dest-row').first().click(); await playing(1); await nearEnd();
  await p.waitForSelector('.kt-next', { timeout: 8000 }).catch(() => undefined);
  const r = await p.evaluate(() => { const c = document.querySelector('.kt-next')?.getBoundingClientRect(); return c ? { l: c.left, r: innerWidth - c.right, dir: getComputedStyle(document.querySelector('.kt-next')).direction } : null; });
  ok('Arabic: the card mirrors', !!r && r.dir === 'rtl' && r.l <= r.r + 1, r);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'shot-nextup-ar.png') });

  console.log(errors.length ? 'page errors ' + JSON.stringify(errors) : '', fails ? `${fails} FAILED` : 'all passed');
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); process.exit(errors.length || fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

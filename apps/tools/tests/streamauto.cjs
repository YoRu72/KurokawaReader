// A film's streams from three stand-in add-ons, in a browser, with fakes only (every outside address answered here,
// the videos made here by ffmpeg): one slow, one failing, one good. Checked: the stream list shows a group per
// source as each answers — the slow one grey while it is still asking, the failing one with its reason, the good one
// with its rows and badges —, its chips (per source, per quality) and refresh; a bad pattern is refused in Settings
// with its reason; Watch now picks by the pattern and, when the picked stream does not start, moves on to the next
// matching one (a message names the source), which plays; the list then marks it as the last used.
const { chromium } = require('playwright');
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-streamauto-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '4', '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', path.join(MEDIA, 'good.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
const mediaHits = [];
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p.startsWith('/media/')) mediaHits.push(req.url);
  // (The stub preflight's two-byte probe answered as for a full-size film — the test videos are tiny — so a picked
  // link is played, and fails or not, as the case wants.)
  if (p.startsWith('/media/') && req.headers.range === 'bytes=0-1') { res.writeHead(206, { 'content-type': 'video/webm', 'content-range': 'bytes 0-1/2000000000', 'content-length': 2, 'access-control-allow-origin': '*' }); res.end('xx'); return; }
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

(async () => {
  web.listen(0); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`;
  const man = (id, name) => ({ id: `test.${id}`, name, version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] });
  const GOOD = [
    { name: 'Good 720p', title: 'Test Film 720p H.264\n💾 700 MB', url: `${BASE}/media/good.webm?q=720` },
    { name: 'Good 1080p A', title: 'Test Film 1080p WEB x265\n💾 1.5 GB', url: `${BASE}/media/missing.webm` },
    { name: 'Good 1080p B', title: 'Test Film 1080p WEB\n💾 1.4 GB', url: `${BASE}/media/good.webm?q=1080`, behaviorHints: { filename: 'Test.Film.1080p.webm', videoSize: 1503238553 } },
  ];
  const SLOW = [{ name: 'Slow 480p', title: 'Slow copy 480p', url: `${BASE}/media/good.webm?q=slow` }];
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await br.newPage({ viewport: { width: 420, height: 860 } }); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  let slowMs = 5000;
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    const repo = /\/main\/repo\/(.*)$/.exec(u.pathname); if (repo) { const f = path.join(REPO, repo[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: cors }) : r.fulfill({ status: 404, body: '', headers: cors }); }
    if (u.host.endsWith('.example.test')) {
      const who = u.host.split('.')[0];
      if (u.pathname.endsWith('/manifest.json')) return r.fulfill({ headers: cors, json: man(who, who[0].toUpperCase() + who.slice(1) + ' source') });
      if (who === 'failing') return r.fulfill({ status: 500, headers: cors, body: 'down' });
      if (who === 'slow') { await new Promise((ok2) => setTimeout(ok2, slowMs)); return r.fulfill({ headers: cors, json: { streams: SLOW } }); }
      return r.fulfill({ headers: cors, json: { streams: GOOD } });
    }
    if (/\/meta\/movie\/tt0000777\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'movie', name: 'Test Film', genres: ['Drama'], year: '2001', runtime: '1 min' } } });
    if (/\/stream\/movie\//.test(u.pathname)) return r.fulfill({ headers: cors, json: { streams: [] } });
    return r.fulfill({ status: 404, headers: cors, body: '' });
  });
  await p.addInitScript(() => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never' })); });
  await p.goto(`${BASE}/#/settings/addons`);
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); Object.assign(s, { addons: ['player', 'anime', 'tv'], playerWith: 'app', streamPick: { streamAutoPlayMode: 'REGEX_MATCH', streamAutoPlayRegex: '1080p', streamAutoPlayTimeoutSeconds: 2, streamAutoPlayFallbackOnFailure: true, streamAutoPlayFallbackMaxSources: 3, streamAutoPlayFallbackStartupTimeoutSeconds: 10 } }); localStorage.setItem('kt.settings', JSON.stringify(s)); });
  // The three add-ons installed from Settings, in this order: slow, failing, good.
  await p.goto(`${BASE}/#/settings/anime`); await p.reload(); await p.waitForSelector('.repo-add input');
  await p.waitForTimeout(800);
  for (const who of ['slow', 'failing', 'good']) { await p.fill('.repo-add input', `https://${who}.example.test/manifest.json`); await p.waitForTimeout(200); await p.click('.repo-add button'); await p.waitForFunction((n) => document.body.innerText.includes(n), `${who[0].toUpperCase()}${who.slice(1)} source`, { timeout: 20000 }); await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await p.waitForTimeout(600); }

  // A bad pattern in Settings is refused with its reason.
  await p.goto(`${BASE}/#/settings/streaming`); await p.waitForSelector('#streaming', { timeout: 15000 }); await p.locator('#streaming .stream-regex').scrollIntoViewIfNeeded(); await p.waitForSelector('.stream-regex', { timeout: 15000 });
  await p.fill('.stream-regex', '^(a+)+$'); const slowWhy = await p.$eval('.stream-regex-error', (e) => e.textContent);
  await p.fill('.stream-regex', '(1080'); const badWhy = await p.$eval('.stream-regex-error', (e) => e.textContent);
  await p.fill('.stream-regex', '1080p'); const goodWhy = await p.$eval('.stream-regex-error', (e) => e.textContent);
  ok('Settings: a catastrophic or invalid pattern refused with its reason, a good one accepted', /too long on some streams/.test(slowWhy) && /not valid/.test(badWhy) && !goodWhy && (await p.$$('.stream-presets .chip')).length >= 10, [slowWhy, badWhy, goodWhy]);

  // The list: a group per source as each answers.
  await p.evaluate(() => { location.hash = '#/tv/movie/tt0000777'; }); await p.waitForSelector('.tv-movie', { timeout: 15000 });
  await p.click('.tv-more-btn'); await p.click('.th-choose');
  await p.waitForSelector('.stream-group[data-source="stremio:test.good"] .result-row', { timeout: 15000 });
  const early = await p.$$eval('.stream-group', (es) => es.map((e) => ({ cls: e.className, head: e.querySelector('.stream-group-head').innerText.replace(/\s+/g, ' '), skel: e.querySelectorAll('.stream-skel').length, rows: e.querySelectorAll('.result-row').length })));
  console.log('early:', JSON.stringify(early));
  const g = (re) => early.find((x) => re.test(x.head)) ?? {};
  ok('the slow source still asking: its group grey (skeleton rows)', /s-loading/.test(g(/Slow source/).cls) && g(/Slow source/).skel === 2, g(/Slow source/));
  ok('the failing source: its group with the reason', /s-failed/.test(g(/Failing source/).cls) && /problem on its side/.test(g(/Failing source/).head), g(/Failing source/));
  ok('the good source: its three rows already', g(/Good source/).rows === 3, g(/Good source/));
  ok('«Recommended» first, then the groups in the sources\' order (the built-in torrents first)', /stream-rec/.test(early[0]?.cls ?? '') && early.filter((x) => !/stream-rec/.test(x.cls)).map((x) => x.head.split(' ')[0]).join(',').replace(/^Built-in,/, '') === 'Slow,Failing,Good', early.map((x) => x.head));
  const badges = await p.$$eval('.stream-group[data-source="stremio:test.good"] .result-row', (es) => es.map((e) => [...e.querySelectorAll('.rel-tag')].map((x) => x.textContent).filter(Boolean).join(',')));
  ok('badges: quality, release, size, codec', badges[0] === '720p,700 MB,H.264' && /^1080p,WEB-DL,1\.5 GB,HEVC$/.test(badges[1]) && /^1080p,WEB-DL,1\.4 GB$/.test(badges[2]), badges);
  await p.click('.src-filter-btn');
  ok('chips: every source and each quality', (await p.$$eval('.stream-src-chips .chip', (es) => es.map((e) => e.textContent))).join('|').includes('Good source') && (await p.$$('.stream-qual-chips .chip')).length === 5);
  await p.click('.stream-qual-chips .chip:has-text("720p")');
  ok('the quality chip shows only that quality', (await p.$$eval('.stream-list .result-row', (es) => es.length)) === 1);
  await p.click('.stream-qual-chips .chip:has-text("All")');
  await p.waitForFunction(() => !document.querySelector('.stream-group.s-loading'), null, { timeout: 15000 });
  ok('the slow source\'s row comes in when it answers', (await p.$$('.stream-group[data-source="stremio:test.slow"] .result-row')).length === 1);
  await p.click('.stream-src-chips .chip:has-text("Good source")');
  ok('a source chip shows only that source', (await p.$$eval('.stream-group:not(.stream-rec)', (es) => es.length)) === 1);
  await p.click('.stream-src-chips .chip:has-text("All sources")');
  const lastRow = await p.$eval('.stream-list', (e) => { e.lastElementChild.scrollIntoView({ block: 'end' }); const r = e.lastElementChild.getBoundingClientRect(); const sh = e.closest('.sheet'); const act = sh?.querySelector('.sheet-actions'); return { bottom: r.bottom, actTop: act ? act.getBoundingClientRect().top : Infinity, scroll: sh ? sh.scrollHeight : 0 }; });
  ok('the last row is not under the sheet\'s footer', lastRow.bottom <= lastRow.actTop + 1 || lastRow.actTop === Infinity, lastRow);
  await p.screenshot({ path: path.join(__dirname, 'shot-streamlist.png') });
  // A refresh asks again (the slow one grey again).
  slowMs = 1500; await p.click('.stream-refresh'); await p.waitForSelector('.stream-group.s-loading', { timeout: 5000 }).catch(() => undefined);
  ok('refresh: the sources asked again', !!(await p.$('.stream-group.s-loading')));
  await p.waitForFunction(() => !document.querySelector('.stream-group.s-loading'), null, { timeout: 15000 });
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));

  // Watch now: picked by the pattern; the first match does not start; the next matching one plays.
  mediaHits.length = 0;
  await p.click('.tv-movie .btn.primary');
  await p.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /Moved to/.test(t.textContent)), null, { timeout: 30000 }).catch(() => undefined);
  const toasts = await p.$$eval('.toast', (es) => es.map((e) => e.textContent));
  ok('the picked stream did not start: a message names the source it moved to', toasts.some((x) => /Moved to Good source/.test(x)), toasts);
  await p.waitForFunction(() => { const v = document.querySelector('.kt-player video.kt-video'); return v && v.readyState >= 1 && /q=1080/.test(v.currentSrc || v.src); }, null, { timeout: 20000 }).catch(() => undefined);
  const src = await p.$eval('.kt-player video.kt-video', (v) => v.currentSrc || v.src).catch(() => '');
  ok('the next matching stream plays (the first match tried first, the 720p never)', /good\.webm\?q=1080/.test(src) && mediaHits.some((u) => u.startsWith('/media/missing.webm')) && !mediaHits.some((u) => /q=720/.test(u)), { src, mediaHits });
  ok('the slow source\'s stream (earlier in the list, not matching) was not taken', !mediaHits.some((u) => /q=slow/.test(u)));
  await p.click('.kt-top button[data-icon="back"]').catch(() => undefined); await p.waitForSelector('.kt-player', { state: 'detached', timeout: 8000 }).catch(() => undefined);
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  // The list marks it as the last used.
  await p.click('.tv-more-btn'); await p.click('.th-choose'); await p.waitForSelector('.stream-list .result-row');
  const marked = await p.$$eval('.result-row.last-used', (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ')));
  ok('the last used stream is marked in the list', marked.length === 1 && /1080p B|Test Film 1080p WEB/.test(marked[0]) && /Last used/.test(marked[0]), marked);
  // Right-to-left: the sheet mirrors.
  await p.evaluate(() => { localStorage.setItem('kr.lang', 'ar'); }); await p.reload(); await p.waitForSelector('.tv-movie', { timeout: 15000 });
  await p.click('.tv-more-btn'); await p.click('.th-choose'); await p.waitForSelector('.stream-list .result-row');
  const dir = await p.evaluate(() => getComputedStyle(document.querySelector('.stream-group-head')).direction);
  ok('Arabic: the list runs right to left', dir === 'rtl', dir);
  await p.screenshot({ path: path.join(__dirname, 'shot-streamlist-ar.png') });

  console.log(errors.length ? 'page errors ' + JSON.stringify(errors) : '', fails ? `${fails} FAILED` : 'all passed');
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); process.exit(errors.length || fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

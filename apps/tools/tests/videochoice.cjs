// node tests/videochoice.cjs [en|ar]: the video sheet on a stubbed desktop bridge. Only the heights the page has, each with its size;
// Sound only → MP3 → 320 adds the exact argument list; without the ffmpeg pack an ffmpeg-needing choice shows the get-ffmpeg card and
// adds nothing, while M4A taken as it is still adds (no -x, no embedding); the choice is remembered; «use my default» adds in one tap;
// the page is read ONCE for the sheet and the add; a video link with a list offers this video / the whole list, and a list's videos are
// ticked one by one or from–to (one task a video, numbered by its place); one downloaded before is marked and left out. No page errors.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const lang = process.argv[2] || 'en';
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const MANIFEST = { version: '1.0.0', packs: { ffmpeg: { 'linux-x64': { file: 'ffmpeg-linux-x64.zip', size: 40e6, sha256: 'bb' } } } };
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 900 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1].split('?')[0]); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } }); });
  await p.route(/i\.ytimg\.com/, (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#c33"/></svg>' }));
  await p.addInitScript(([lang, manifest, first]) => {
    if (first && !sessionStorage.getItem('seeded')) { localStorage.clear(); sessionStorage.setItem('seeded', '1'); }
    localStorage.setItem('kr.lang', lang); window.__added = []; window.__info = []; window.__ff = sessionStorage.getItem('ffmissing') ? { version: null, size: 0 } : { version: '1.0.0', size: 4e7 };
    const raw = { id: 'abc', title: 'A short film about trains', thumbnail: 'https://i.ytimg.com/vi/abc/hq.jpg', duration: 754, extractor_key: 'Youtube', webpage_url: 'https://www.youtube.com/watch?v=abc', uploader: 'Rail Channel', subtitles: { en: [] }, automatic_captions: { en: [], de: [] }, chapters: [{}, {}],
      formats: [{ format_id: '140', url: 'x', vcodec: 'none', acodec: 'mp4a.40.2', abr: 128, ext: 'm4a', filesize: 9e6 }, { format_id: '137', url: 'x', vcodec: 'avc1', acodec: 'none', height: 1080, fps: 30, tbr: 4000, ext: 'mp4', filesize: 300e6 }, { format_id: '22', url: 'x', vcodec: 'avc1', acodec: 'mp4a', height: 720, fps: 30, tbr: 2000, ext: 'mp4', filesize: 120e6 }, { format_id: '18', url: 'x', vcodec: 'avc1', acodec: 'mp4a', height: 360, fps: 30, tbr: 500, ext: 'mp4', filesize: 40e6 }] };
    const list = { _type: 'playlist', title: 'Rail Mix', webpage_url: 'https://www.youtube.com/playlist?list=PL1', extractor_key: 'YoutubeTab', entries: [1, 2, 3, 4].map((n) => ({ url: 'https://www.youtube.com/watch?v=e' + n, title: 'Part ' + n, id: 'e' + n, ie_key: 'Youtube' })) };
    window.kurokawaTools = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => [], add: async (o) => { window.__added.push(o); return { id: 't' + window.__added.length, name: o.video?.title || o.source.url, ...o }; }, pause: async () => {}, resume: async () => {}, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {}, torrentInfo: async () => null, open: async () => {}, defaultDir: async () => '/home/u/Downloads', pickDir: async () => null, onTasks: (cb) => { cb([]); return () => {}; },
      http: async (o) => (/KurokawaTools-packs\.json$/.test(o.url) ? { status: 200, url: o.url, headers: {}, body: JSON.stringify(manifest) } : { status: 404, url: o.url, headers: {}, body: '' }),
      packStatus: async () => ({ ffmpeg: window.__ff, platform: 'linux', arch: 'x64' }), packInstall: async () => {}, packCancel: async () => {}, packRemove: async () => {}, onPackProgress: () => () => {},
      videoReady: async () => true, videoInfo: async (o) => { window.__info.push({ url: o.url, playlist: !!o.playlist, items: o.items }); await new Promise((r) => setTimeout(r, 120)); if (!/youtube/.test(o.url)) throw new Error('Unsupported URL'); return o.playlist ? list : raw; }, videoVersion: async () => ({ version: '2026.10.10', ready: true }), videoUpdate: async () => ({ version: '2026.10.22', updated: true }) };
  }, [lang, MANIFEST, true]);
  const base = `http://127.0.0.1:${port}/`;
  const openSheet = async (url) => { if (await p.$('.sheet')) { await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached', timeout: 4000 }).catch(() => 0); } await p.goto(base + '#/'); await p.waitForSelector('.fab'); await p.click('.fab'); await p.click('.fab-item >> nth=0'); await p.waitForSelector('.sheet'); await p.fill('.add-input', url); };
  const k = (x) => `[data-k="${x}"]`; const on = (x) => p.$eval(k(x), (e) => e.classList.contains('on')).catch(() => false);
  const A = (i) => p.evaluate((n) => window.__added[n], i); const reads = () => p.evaluate(() => window.__info);
  const URLV = 'https://www.youtube.com/watch?v=abc'; const GO = '.add-sheet .sheet-actions .btn.primary';

  // 1. only the heights the page has, with sizes; the page is read once
  await openSheet(URLV); await p.waitForSelector('.vp-rows', { timeout: 10000 });
  const q = await p.$$eval('.vp-row', (cs) => cs.map((c) => ({ k: c.dataset.k, t: c.querySelector('b')?.textContent ?? '', s: c.querySelector('.vp-size')?.textContent ?? '' })));
  ok('the choices: Best (this page\'s 1080p), 720p, the small file, the sound; nothing the page has not', q[0].k === 'q:best0' && q.some((x) => x.k === 'q:h720') && q.some((x) => /^q:least/.test(x.k)) && q[q.length - 1].k === 'q:audio0' && !q.some((x) => /h2160|h1440|h1080/.test(x.k)), q);
  ok('each with its size', q.every((x) => /\d/.test(x.s)), q);
  ok('…and the button says the chosen one\'s', await p.$eval(GO, (e) => /\d/.test(e.textContent)));
  await p.screenshot({ path: path.join(__dirname, `shot-videochoice-${lang}.png`) });
  // 2. sound → MP3 → 320 → add
  await p.click(k('q:audio0')); await p.waitForSelector('.vp-sound'); ok('the sound is «Original» first', await on('snd:original'));
  await p.click(k('snd:mp3')); await p.waitForTimeout(100);
  ok('MP3 at 320 kbps is the first choice made', await on('snd:mp3') && await p.$$eval('.vp-sound .vp-chip.on', (cs) => cs.some((c) => /^320/.test(c.textContent.trim()))));
  await p.click(GO); await p.waitForFunction(() => window.__added.length === 1);
  const v0 = (await A(0)).video; const a0 = v0.args.join(' ');
  ok('MP3 320 passes the exact arguments to the bridge', a0.startsWith('-f ') && a0.includes(' -x --audio-format mp3 --audio-quality 320K --embed-thumbnail --convert-thumbnails jpg --embed-metadata --embed-chapters --no-playlist -o %(title).165B [%(id).32B].%(ext)s') && /-N \d+ --http-chunk-size 10M/.test(a0), a0);
  ok('…and no folder or program option came from the page', !/(^| )-P |--ffmpeg-location|--exec|--cookies/.test(a0));
  ok('the video\'s own key goes with it (for «Downloaded»)', v0.vkey === 'youtube:abc', v0.vkey);
  ok('the page was read once for the sheet and the add', (await reads()).length === 1, await reads());
  // 3. remembered
  await openSheet(URLV); await p.waitForSelector('.vp-rows');
  ok('the last choice is the default next time (sound, MP3)', await on('q:audio0') && await on('snd:mp3'));
  ok('…and the link read again does not run yt-dlp again', (await reads()).length === 1);
  // 4. no ffmpeg pack: MP3 needs it → the card, nothing added; M4A as is still adds
  await p.evaluate(() => { window.__ff.version = null; window.__ff.size = 0; sessionStorage.setItem('ffmissing', '1'); });
  await p.click(GO); await p.waitForSelector('.get-card', { timeout: 8000 });
  ok('MP3 without ffmpeg: the get-ffmpeg card appears', true);
  ok('…and nothing was added', (await p.evaluate(() => window.__added.length)) === 1);
  await p.click('.get-card .btn.text'); await p.waitForTimeout(300);
  await p.click(k('snd:m4a')); await p.waitForTimeout(200);
  ok('M4A (as is) says without ffmpeg the cover and tags are left out', !!(await p.$('.video-ffmpeg')));
  await p.click(GO); await p.waitForFunction(() => window.__added.length === 2, null, { timeout: 8000 });
  const a1 = (await A(1)).video.args;
  ok('M4A as is adds with no ffmpeg need: no -x, nothing embedded', a1[0] === '-f' && a1[1].endsWith('ba[ext=m4a]/ba') && !a1.includes('-x') && !a1.some((x) => /^--embed/.test(x)), a1);
  ok('…without the card', await p.waitForSelector('.get-card', { state: 'detached', timeout: 3000 }).then(() => true, () => false));
  // 5. M4A remembered; «use my default» in one tap
  await openSheet(URLV); await p.waitForSelector('.vp-rows');
  ok('M4A is the default now', await on('snd:m4a'));
  await p.click(k('fold:more')); await p.click(k('ask')); await p.waitForTimeout(100);
  await openSheet(URLV); await p.waitForSelector('.video-using');
  ok('with «always ask» off the sheet shows one line and Change, not the choices', !(await p.$('.vp-rows')) && !!(await p.$('.video-using button')));
  await p.click(GO); await p.waitForFunction(() => window.__added.length === 3);
  ok('one tap adds with the default (the same arguments as the last add)', JSON.stringify((await A(2)).video.args) === JSON.stringify(a1));
  await openSheet(URLV); await p.waitForSelector('.video-using'); await p.click('.video-using button');
  ok('Change opens the choices', !!(await p.waitForSelector('.vp-rows', { timeout: 3000 }).catch(() => null)));
  // 6. a video link with a list: this video, or the whole list to tick from
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.videoAsk = true; localStorage.setItem('kt.settings', JSON.stringify(s)); });
  await p.reload();
  await openSheet(URLV + '&list=PL1'); await p.waitForSelector('.vp-rows');
  ok('a video link with a list offers this video / the whole list, on this video first', await p.$eval(k('one'), (e) => e.getAttribute('aria-pressed') === 'true') && !!(await p.$(k('all'))));
  ok('…read once so far', (await reads()).length === 1, await reads());
  await p.click(k('all')); await p.waitForSelector('.vp-item');
  ok('the list is read (flat) once when it is asked for', (await reads()).map((i) => i.playlist).join() === 'false,true', await reads());
  ok('its videos stand there to tick, all of them ticked', (await p.$$('.vp-item')).length === 4 && (await p.$$('.vp-item.on')).length === 4);
  await p.click(k('range')); await p.waitForSelector('.vp-range input'); const ins = await p.$$('.vp-range input'); await ins[0].fill('2'); await ins[1].fill('3'); await p.click('.sheet.stacked .btn.primary'); await p.waitForTimeout(200);
  ok('from 2 to 3 ticks those two', (await p.$$('.vp-item.on')).length === 2);
  await p.click(GO); await p.waitForFunction(() => window.__added.length === 2, null, { timeout: 8000 });
  const [l1, l2] = [(await A(0)).video, (await A(1)).video];
  ok('…added as their own tasks, each with its place in the list', (await p.evaluate(() => window.__added.map((a) => a.source.url))).join() === 'https://www.youtube.com/watch?v=e2,https://www.youtube.com/watch?v=e3' && l1.playlistIndex === 2 && l2.playlistIndex === 3 && l1.args.includes('--no-playlist') && l1.playlistTitle === 'Rail Mix', [l1, l2]);
  // 7. a plain playlist link: the list at once; one downloaded before is marked and not ticked
  await p.evaluate(() => localStorage.setItem('kt.videoArchive.done', JSON.stringify([['youtube:e4', 1764800000000, 'Part 4']]))); await p.reload();
  await openSheet('https://www.youtube.com/playlist?list=PL1'); await p.waitForSelector('.vp-item.had');
  ok('a playlist link opens its list, not «this video»', !(await p.$(k('one'))) && (await p.$$('.vp-item')).length === 4);
  ok('the one downloaded before is marked and left out', (await p.$$('.vp-item.on')).length === 3 && (await p.$$('.vp-item.had')).length === 1);
  ok('english and arabic render without page errors', errors.length === 0, errors);
  console.log(fails ? `${fails} FAILED` : 'all passed'); await br.close(); web.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

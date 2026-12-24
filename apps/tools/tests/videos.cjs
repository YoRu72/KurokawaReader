// The Videos tab (the Player add-on's library; the Android plugin faked): access asked, the phone's videos by
// folder with their counts, a folder's videos with how far each was watched, search; the recent ones; a media server
// server signed in to (its address typed bare, the usual port found), whether each server answers (an offline one; one
// moved to another address found there), its libraries browsed, a film played from where it was left with its outside
// subtitles and IMDb identity, the server told what plays, its watched mark set and taken away, a lower quality asked
// (the server's transcode, the subtitles inside the file then offered), an episode's show identity; a WebDAV folder listed.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
// (A made-up clip long enough to be reported to the server — 160 s; the server reports nothing under 150 s.)
const CLIP = path.join(os.tmpdir(), `kt-videos-srv-${process.pid}.webm`);
// (Made by the system's ffmpeg, else by the one Playwright installs beside its Chromium — a CI runner may have no other —:
// that one reads only JPEG frames from a pipe and writes VP8, so the clip is one small JPEG, 320 times at 2 a second.)
const FRAME = Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgUFBcUFxsbGxsbGyAeICEhISAgICAhISEkJCQqKiokJCQhISQkKCgqKi4vLisrKisvLzIyMjw8OTlGRkhWVmf/xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAAAAUQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAA2AGADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCZAVk0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB//2Q==', 'base64');
const ffmpegs = () => { const out = ['ffmpeg']; const dir = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache', 'ms-playwright');
  try { for (const d of fs.readdirSync(dir).filter((x) => /^ffmpeg-\d+$/.test(x)).sort().reverse()) for (const f of ['ffmpeg-linux', 'ffmpeg-mac', 'ffmpeg-win64.exe']) if (fs.existsSync(path.join(dir, d, f))) out.push(path.join(dir, d, f)); } catch { /* none there */ }
  return out; };
// (Playwright's ffmpeg writes VP8 in its older builds and VP9 in its newer: both are tried.)
const made = ffmpegs().some((ff) => ['libvpx', 'libvpx-vp9'].some((enc) => { try { execFileSync(ff, ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', '2', '-c:v', 'mjpeg', '-i', 'pipe:0', '-c:v', enc, '-b:v', '20k', '-an', CLIP], { input: Buffer.concat(Array(320).fill(FRAME)), stdio: ['pipe', 'ignore', 'pipe'] }); return fs.statSync(CLIP).size > 0; } catch { return false; } }));
if (!made) { console.log('FAIL no ffmpeg to make the test clip with (neither the system\'s nor Playwright\'s)'); process.exit(1); }
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 860 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const check = (what, ok) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) errors.push(what); };
  await p.addInitScript(() => {
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', mediaServers: [
      { id: 'dead', type: 'jellyfin', name: 'Gone Box', url: 'http://dead.local:8096', user: 'me', token: 'T0', userId: 'U0' },
      { id: 'moved', type: 'jellyfin', name: 'Moved Box', url: 'http://moved.local', user: 'me', token: 'T9', userId: 'U9' }] }));
    localStorage.setItem('kt.player.memory', JSON.stringify({ '/sdcard/Movies/Film A.mkv': { pos: 600, duration: 1200, at: Date.now() - 1000 }, '/sdcard/DCIM/clip.mp4': { pos: 10, duration: 10, watched: true, at: Date.now() - 5000 }, 'https://nas.local/dav/movie%20three.mkv': { pos: 30, duration: 30, watched: true, at: Date.now() - 9000 } }));
    window.__calls = []; let granted = false;
    const V = (id, p, folder, d, size, mt) => ({ id, path: p, name: p.split('/').pop(), folder, duration: d, size, width: 1920, height: 1080, mtime: mt });
    const api = {
      addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }),
      mediaAccess: async (o) => { if (o.ask) { window.__calls.push('ask'); setTimeout(() => { granted = true; }, 300); } return { granted }; },
      mediaVideos: async () => ({ videos: [V(1, '/sdcard/Movies/Film A.mkv', 'Movies', 7200000, 2e9, 3), V(2, '/sdcard/Movies/Film B.mp4', 'Movies', 5400000, 1.5e9, 2), V(3, '/sdcard/DCIM/clip.mp4', 'Camera', 10000, 2e7, 5)] }),
      videoThumb: async () => { throw new Error('none'); }, localUrl: async (o) => ({ url: 'http://127.0.0.1:1/x' }),
      httpRequest: async (r) => {
        window.__calls.push([r.method || 'GET', r.url]);
        if (/System\/Info\/Public/.test(r.url)) return /^(http:\/\/jelly\.local:8096|https:\/\/moved\.local:8096)\//.test(r.url) ? { status: 200, headers: {}, body: '{"ServerName":"Box"}' } : { status: 404, headers: {}, body: '' };
        if (/\/Sessions\/Playing|\/PlayedItems\//.test(r.url)) { window.__calls.push(['report', r.method, r.url, r.body || '']); return { status: 204, headers: {}, body: '' }; }
        if (/\/Items\/ser1\?Fields=ProviderIds/.test(r.url)) return { status: 200, headers: {}, body: JSON.stringify({ Id: 'ser1', Name: 'Paper Lanterns', ProviderIds: { Imdb: 'tt0000002' } }) };
        if (/AuthenticateByName/.test(r.url) && !r.url.startsWith('http://jelly.local:8096/')) return { status: 404, headers: {}, body: '' };
        if (/AuthenticateByName/.test(r.url)) return { status: 200, headers: {}, body: JSON.stringify({ AccessToken: 'TOK', User: { Id: 'U1' } }) };
        if (/\/Users\/U1\/Views/.test(r.url)) return { status: 200, headers: {}, body: JSON.stringify({ Items: [{ Id: 'lib1', Name: 'Films', Type: 'CollectionFolder', IsFolder: true }] }) };
        if (/ParentId=lib1/.test(r.url)) return { status: 200, headers: {}, body: JSON.stringify({ Items: [
          { Id: 'm1', Name: 'Big Film', Type: 'Movie', IsFolder: false, ProductionYear: 2024, RunTimeTicks: 72000000000, ProviderIds: { Imdb: 'tt0000001' }, UserData: { PlayedPercentage: 40, PlaybackPositionTicks: 600000000 },
            MediaSources: [{ Id: 'src1', Bitrate: 8000000, MediaStreams: [{ Type: 'Video', Index: 0, Height: 1080 }, { Type: 'Subtitle', Index: 2, Codec: 'subrip', Language: 'eng', DisplayTitle: 'English', IsExternal: true }, { Type: 'Subtitle', Index: 3, Codec: 'ass', Language: 'jpn', DisplayTitle: 'Japanese', IsExternal: false, IsTextSubtitleStream: true }] }] },
          { Id: 'e1', Name: 'Pilot', Type: 'Episode', IsFolder: false, SeriesId: 'ser1', SeriesName: 'Paper Lanterns', IndexNumber: 1, ParentIndexNumber: 1, RunTimeTicks: 15000000000, MediaSources: [{ Id: 'src2', MediaStreams: [{ Type: 'Video', Index: 0, Height: 480 }] }] }] }) };
        if (r.method === 'PROPFIND') return { status: 207, headers: {}, body: '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response><d:response><d:href>/dav/Shows/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response><d:response><d:href>/dav/movie%20one.mkv</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>1000000</d:getcontentlength></d:prop></d:propstat></d:response><d:response><d:href>/dav/movie%20two.mkv</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>1000000</d:getcontentlength></d:prop></d:propstat></d:response><d:response><d:href>/dav/movie%20three.mkv</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>1000000</d:getcontentlength></d:prop></d:propstat></d:response><d:response><d:href>/dav/notes.txt</d:href><d:propstat><d:prop><d:resourcetype/></d:prop></d:propstat></d:response></d:multistatus>' };
        return { status: 404, headers: {}, body: '' };
      },
      proxyUrl: async (o) => { window.__calls.push(['proxy', o.url, o.headers && o.headers.Authorization]); if (window.__noRelay && o.url.includes(window.__noRelay)) throw new Error('offline'); return { url: `http://127.0.0.1:1/proxied?e=${Date.now()}` }; },
    };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  });
  // (The server's video and subtitle files: the made-up clip and a cue, at the server's made-up address.)
  await p.route(/^https?:\/\/jelly\.local:8096\/Videos\//, (route) => { const u = route.request().url(); if (/Subtitles/.test(u)) return route.fulfill({ status: 200, contentType: 'text/vtt', body: 'WEBVTT\n\n00:00:01.000 --> 00:00:05.000\nHello\n' }); if (/master\.m3u8/.test(u)) return route.fulfill({ status: 404, body: '' }); const all = fs.readFileSync(CLIP); const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || ''); if (!m) return route.fulfill({ status: 200, contentType: 'video/webm', headers: { 'accept-ranges': 'bytes' }, body: all }); const a = Number(m[1]), b = m[2] ? Math.min(Number(m[2]), all.length - 1) : all.length - 1; return route.fulfill({ status: 206, contentType: 'video/webm', headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${all.length}` }, body: all.subarray(a, b + 1) }); });
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('[data-dest="videos"]');
  check('a Videos tab with the Player add-on', true);
  await p.click('[data-dest="videos"]'); await p.waitForSelector('.videos-view');
  await p.locator('.videos-view .btn.primary', { hasText: 'Allow access' }).click();
  await p.waitForSelector('.video-folder', { timeout: 8000 }); check('access asked, then the folders', await p.evaluate(() => window.__calls.includes('ask')));
  const folders = await p.$$eval('.video-folder b', (e) => e.map((x) => x.textContent)); console.log('folders:', folders.join(' | '));
  check('folders newest first, with counts', folders.join() === 'Camera,Movies' && /Videos: 2/.test(await p.$eval('.video-folder >> nth=1', (e) => e.textContent)));
  await p.click('.video-folder >> nth=1'); await p.waitForSelector('.video-row');
  const rows = await p.$$eval('.video-row', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' '))); console.log('rows:', rows.join(' | '));
  check('a folder\'s videos with length, quality and where they were left', rows.length === 2 && /1080p/.test(rows[0]) && /Left at 10:00/.test(rows[0]) && !!(await p.$('.video-row .video-prog')));
  // (LIB-17) Inside a folder the search is that folder's; «All folders» widens it.
  await p.click('.videos-view .hd-search'); await p.fill('.videos-tools input[type=search]', 'clip'); await p.waitForTimeout(250);
  check('search inside the folder only', (await p.$$('.video-row')).length === 0);
  await p.click('.vl-scope'); await p.waitForTimeout(250);
  check('search across folders', (await p.$$('.video-row')).length === 1);
  // Recent.
  await p.locator('.videos-view .chip', { hasText: 'Recent' }).click(); await p.waitForSelector('.videos-view .chip.on:has-text("Recent")'); await p.waitForSelector('.video-row');
  const rec = await p.$$eval('.video-row b', (e) => e.map((x) => x.textContent)); console.log('recent:', rec.join(' | '));
  check('recent: the last played first', rec[0] === 'Film A.mkv' && rec[1] === 'clip.mp4');
  // a media server.
  await p.locator('.videos-view .chip', { hasText: 'Servers' }).click(); await p.waitForSelector('.srv-state');
  await p.waitForFunction(() => [...document.querySelectorAll('.srv-state')].every((e) => !/Checking/.test(e.textContent)), null, { timeout: 8000 });
  const states = await p.$$eval('.video-folder', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' '))); console.log('servers:', states.join(' | '));
  check('a server that does not answer is shown offline', /Gone Box.*Offline/.test(states[0]) && !!(await p.$('.srv-state.offline')));
  check('a server moved to another address of its host found there, and kept', /Moved Box.*Online.*https:\/\/moved\.local:8096/.test(states[1]) && await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).mediaServers.find((x) => x.id === 'moved').url === 'https://moved.local:8096'));
  await p.locator('.videos-view .btn.primary', { hasText: 'Add a server' }).click();
  await p.fill('.sheet input[type=url]', 'jelly.local'); await p.fill('.sheet input[autocomplete=username]', 'me'); await p.fill('.sheet input[type=password]', 'pw');
  await p.locator('.sheet .btn.primary', { hasText: 'Connect' }).click(); await p.waitForSelector('.video-folder b:has-text("Films")', { timeout: 8000 });
  const jf = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).mediaServers.find((x) => x.token === 'TOK'));
  check('signed in to Jellyfin, its libraries listed', !!jf);
  check('an address typed bare: http, then the usual port, tried — the one that answered kept', jf && jf.url === 'http://jelly.local:8096' && await p.evaluate(() => window.__calls.some((c) => c[1] === 'http://jelly.local/Users/AuthenticateByName')));
  await p.click('.video-folder:has-text("Films")'); await p.waitForSelector('.video-row:has-text("Big Film")');
  const film = await p.$eval('.video-row', (e) => e.innerText.replace(/\s+/g, ' ')); console.log('film:', film);
  check('a film with its year and length, its progress', /2024/.test(film) && /2:00:00/.test(film) && !!(await p.$('.video-row .video-prog')));
  check('a watched switch beside each server video', (await p.$$('.video-row .srv-seen')).length === 2 && await p.$eval('.video-row .srv-seen', (b) => b.getAttribute('aria-pressed') === 'false' && /Mark as watched/.test(b.getAttribute('aria-label'))));
  await p.click('.video-row:has-text("Big Film") .grow'); await p.waitForSelector('.kt-player video', { timeout: 8000 });
  const src = await p.$eval('.kt-player video', (v) => v.getAttribute('src')); console.log('plays:', src);
  check('played straight from Jellyfin (the file as it is)', src === 'http://jelly.local:8096/Videos/m1/stream?static=true&MediaSourceId=src1&api_key=TOK');
  await p.waitForFunction(() => { const v = document.querySelector('.kt-player video'); return v && v.currentTime >= 59; }, null, { timeout: 10000 }).catch(() => undefined);
  check('started where it was left on the server (1:00)', await p.$eval('.kt-player video', (v) => v.currentTime >= 59 && v.currentTime < 70));
  await p.waitForFunction(() => window.__calls.some((c) => c[0] === 'report' && /\/Sessions\/Playing$/.test(c[2])), null, { timeout: 8000 }).catch(() => undefined);
  const playing = await p.evaluate(() => window.__calls.find((c) => c[0] === 'report' && /\/Sessions\/Playing$/.test(c[2]))); console.log('playing:', playing && playing[3]);
  check('the server told it plays (item, source, method)', !!playing && /"ItemId":"m1"/.test(playing[3]) && /"MediaSourceId":"src1"/.test(playing[3]) && /"PlayMethod":"DirectPlay"/.test(playing[3]));
  const subs = await p.evaluate(() => window.__calls.filter((c) => /Subtitles/.test(String(c[1]))).map((c) => c[1])); console.log('subtitles:', subs.join(' '));
  check('its outside subtitles offered to the player', subs.some((u) => /\/Videos\/m1\/src1\/Subtitles\/2\/Stream\.vtt\?api_key=TOK/.test(u)) && !subs.some((u) => /Subtitles\/3\//.test(u)));
  await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.pause(); });
  await p.waitForFunction(() => window.__calls.some((c) => c[0] === 'report' && /Playing\/Progress$/.test(c[2]) && /"IsPaused":true/.test(c[3])), null, { timeout: 5000 }).catch(() => undefined);
  check('a pause reported with where it is', await p.evaluate(() => window.__calls.some((c) => c[0] === 'report' && /Playing\/Progress$/.test(c[2]) && /"IsPaused":true/.test(c[3]) && /"PositionTicks":(59|6\d)\d{7}\b/.test(c[3]))));
  await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close')));
  await p.waitForFunction(() => window.__calls.some((c) => c[0] === 'report' && /Playing\/Stopped$/.test(c[2])), null, { timeout: 5000 }).catch(() => undefined);
  check('the server told it stopped, with the position', await p.evaluate(() => window.__calls.some((c) => c[0] === 'report' && /Playing\/Stopped$/.test(c[2]) && /"PlaySessionId":"/.test(c[3]))));
  check('played under its IMDb identity (tracking, Continue watching)', await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('kt.player.memory') || '{}')).includes('online:tt0000001::')));
  // The watched mark on the server.
  await p.waitForSelector('.video-row:has-text("Big Film") .srv-seen');
  await p.click('.video-row:has-text("Big Film") .srv-seen'); await p.waitForSelector('.video-row.seen:has-text("Big Film") .srv-seen[aria-pressed="true"]', { timeout: 5000 });
  check('marked watched on the server', await p.evaluate(() => window.__calls.some((c) => c[0] === 'report' && c[1] === 'POST' && /\/Users\/U1\/PlayedItems\/m1$/.test(c[2]))));
  await p.click('.video-row:has-text("Big Film") .srv-seen'); await p.waitForSelector('.video-row:not(.seen):has-text("Big Film") .srv-seen[aria-pressed="false"]', { timeout: 5000 });
  check('and back to not watched', await p.evaluate(() => window.__calls.some((c) => c[0] === 'report' && c[1] === 'DELETE' && /\/PlayedItems\/m1$/.test(c[2]))));
  // A lower quality: the server's transcode, capped, with the subtitles inside the file offered too.
  await p.click('.videos-crumb .srv-quality'); await p.locator('.sheet .dest-row', { hasText: '720p' }).first().click();
  check('the quality kept for this server', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).mediaServers.find((x) => x.token === 'TOK').quality === '720p-4'));
  // (A web view that plays no HLS — on a phone without mpv — gets the file itself; mpv, or a web view that does, the capped transcode.)
  await p.evaluate(() => { const o = HTMLMediaElement.prototype.canPlayType; window.__hls = ''; window.__plat = window.Capacitor.getPlatform; window.Capacitor.getPlatform = () => 'ios'; HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? window.__hls : o.call(this, t); }; });
  {
    await p.click('.video-row:has-text("Big Film") .grow'); await p.waitForSelector('.kt-player video', { timeout: 8000 });
    const dsrc = await p.$eval('.kt-player video', (v) => v.getAttribute('src')); console.log('no hls:', dsrc);
    check('a web view without HLS plays the file itself', /\/Videos\/m1\/stream\?static=true/.test(dsrc));
    await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close')));
    await p.waitForSelector('.kt-player', { state: 'detached', timeout: 5000 }).catch(() => undefined);
    await p.evaluate(() => { window.__hls = 'maybe'; window.Capacitor.getPlatform = window.__plat; });
  }
  await p.click('.video-row:has-text("Big Film") .grow'); await p.waitForSelector('.kt-player video', { timeout: 8000 });
  const tsrc = await p.$eval('.kt-player video', (v) => v.getAttribute('src')); console.log('transcode:', tsrc);
  check('a file above the quality asked as the server\'s HLS transcode, capped', /\/Videos\/m1\/master\.m3u8\?/.test(tsrc) && /MaxHeight=720/.test(tsrc) && /MaxStreamingBitrate=4000000/.test(tsrc) && /api_key=TOK/.test(tsrc));
  await p.waitForTimeout(1500);
  check('transcoded: the text subtitles inside the file offered as well', await p.evaluate(() => window.__calls.some((c) => /Subtitles\/3\/Stream\.ass/.test(String(c[1])))));
  await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close')));
  await p.waitForSelector('.kt-player', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  // An episode: its show's IMDb id asked of the server, with the season and episode.
  await p.click('.video-row:has-text("Pilot") .grow'); await p.waitForSelector('.kt-player video', { timeout: 8000 });
  check('an episode under its show\'s identity', await p.evaluate(() => window.__calls.some((c) => /\/Users\/U1\/Items\/ser1\?Fields=ProviderIds/.test(c[1]))));
  await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close')));
  await p.waitForSelector('.kt-player', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  // WebDAV.
  await p.evaluate(() => { location.hash = '#/videos?tab=servers'; }); await p.waitForTimeout(300);
  await p.locator('.videos-view .btn.primary', { hasText: 'Add a server' }).click();
  await p.locator('.sheet .row', { hasText: 'Kind' }).locator('.pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: 'WebDAV' }).last().click();
  await p.fill('.sheet input[type=url]', 'https://nas.local/dav'); await p.fill('.sheet input[autocomplete=username]', 'u'); await p.fill('.sheet input[type=password]', 'p');
  await p.locator('.sheet .btn.primary', { hasText: 'Connect' }).click(); await p.waitForSelector('.video-row:has-text("movie one.mkv")', { timeout: 8000 });
  const dav = await p.$$eval('.videos-list > *', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' '))); console.log('webdav:', dav.join(' | '));
  check('WebDAV: folders first, videos, nothing else', dav.length === 4 && /Shows/.test(dav[0]) && /movie one/.test(dav[1]) && /movie three/.test(dav[2]) && /movie two/.test(dav[3]), dav);
  await p.click('.video-row:has-text("movie one.mkv")'); await p.waitForTimeout(800);
  const px = await p.evaluate(() => window.__calls.find((c) => c[0] === 'proxy')); console.log('proxy:', JSON.stringify(px));
  check('a WebDAV video played through the signed relay', !!px && px[1] === 'https://nas.local/dav/movie%20one.mkv' && /^Basic /.test(px[2]));
  // (The whole folder is the queue, but only the tapped video asks the relay up front; the next asks when it plays.)
  const proxies = () => p.evaluate(() => window.__calls.filter((c) => c[0] === 'proxy').map((c) => c[1]));
  check('WebDAV: one relay address asked when the folder opens, not one per video', (await proxies()).length === 1, await proxies());
  // (The queue sheet: a stub not played yet — its address a kt-lazy: one — ticked as watched by the file's own address,
  // the key the player keeps it under once it plays, the relay's address being signed anew each time.)
  await p.evaluate(() => { const b = document.querySelector('.kt-player .kt-top button[data-icon="more"]'); b?.click(); }); await p.waitForTimeout(500);
  await p.evaluate(() => { const r = [...document.querySelectorAll('.sheet .dest-row, .sheet button')].find((x) => /^Playlist/.test(x.textContent.trim())); r?.click(); }); await p.waitForTimeout(600);
  check('WebDAV: a relayed stub watched earlier is ticked in the queue sheet before it plays', await p.$eval('[data-menu="playlist"] .kt-plrow:has-text("movie three")', (e) => e.dataset.seen === 'watched').catch(() => false));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // (The next file's relay address cannot be had: skipped for the one after it, and said.)
  await p.evaluate(() => { window.__noRelay = 'movie%20three'; document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-player button[aria-label="Next"]')?.click(); }); await p.waitForTimeout(1000);
  check('WebDAV: the folder queued — Next asks the relay for the next video only then', JSON.stringify(await proxies()) === JSON.stringify(['https://nas.local/dav/movie%20one.mkv', 'https://nas.local/dav/movie%20three.mkv', 'https://nas.local/dav/movie%20two.mkv']), await proxies());
  const toasts = await p.$$eval('.toast', (e) => e.map((x) => x.textContent).join(' | '));
  check('WebDAV: a video whose address cannot be had is skipped, and named', /Couldn.t open «movie three\.mkv»/.test(toasts), toasts);
  check('WebDAV: what played is remembered under the file\'s own address, not the relay\'s', await p.evaluate(() => { const m = JSON.parse(localStorage.getItem('kt.player.memory')); return !!m['https://nas.local/dav/movie%20one.mkv'] && !Object.keys(m).some((k) => /proxied/.test(k)); }));
  check('WebDAV: the next video playing, its name shown', await p.evaluate(() => /movie two/.test(document.querySelector('.kt-player')?.textContent ?? '')));
  check('no page errors', !errors.length);
  await br.close(); web.close(); try { fs.unlinkSync(CLIP); } catch { /* */ }
  if (errors.length) { console.log('errors', errors.slice(0, 3)); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });

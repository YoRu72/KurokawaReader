// A post's media by its link (the desktop bridge faked, the sites' APIs answered from saved replies): an X post's
// video at its best MP4 and photos at their original size, a Bluesky post's four photos — named after the post —,
// and the Add sheet offering the post's media when such a link is pasted.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const FX = path.join(__dirname, 'data');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const PHOTOS = { code: 200, message: 'OK', tweet: { id: '1700000000000000001', text: 'Two photos', author: { screen_name: 'someone' }, media: { all: [
  { type: 'photo', url: 'https://pbs.twimg.com/media/AAAA1111.jpg', width: 4096, height: 2048 },
  { type: 'photo', url: 'https://pbs.twimg.com/media/BBBB2222?format=png&name=small', width: 800, height: 600 }] } } };
const GIF = { code: 200, tweet: { id: '1700000000000000077', text: 'a gif', author: { screen_name: 'sample_gifs' }, media: { all: [{ type: 'gif', url: 'https://video.twimg.com/tweet_video/GGGG.mp4', thumbnail_url: 'https://pbs.twimg.com/tweet_video_thumb/GGGG.jpg', width: 480, height: 270 }] } } };
// A post quoting another (made up): its own video in two qualities — the larger picture at the lower bitrate, so a
// pick by bitrate alone would be wrong —, and the quoted post's photo, kept apart and marked.
const QUOTE = { code: 200, tweet: { id: '1700000000000000088', text: 'look at this', author: { screen_name: 'quoter' }, media: { all: [{ type: 'video', url: 'https://video.twimg.com/ext_tw_video/88/pu/pl/x.m3u8', thumbnail_url: 'https://pbs.twimg.com/ext_tw_video_thumb/88/pu/img/t.jpg', duration: 12.4, formats: [
  { url: 'https://video.twimg.com/ext_tw_video/88/pu/pl/x.m3u8', container: 'm3u8' },
  { url: 'https://video.twimg.com/ext_tw_video/88/pu/vid/1280x720/hi-bitrate.mp4', container: 'mp4', bitrate: 5000000 },
  { url: 'https://video.twimg.com/ext_tw_video/88/pu/vid/1920x1080/best.mp4', container: 'mp4', bitrate: 4000000 }] }] },
  quote: { id: '1700000000000000099', text: 'the original', author: { screen_name: 'quoted' }, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/QQQQ.jpg', width: 1200, height: 900 }] } } } };
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 860 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const check = (what, ok) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) errors.push(what); };
  const cors = { 'access-control-allow-origin': '*' };
  await p.route('https://api.fxtwitter.com/**', (r) => r.fulfill({ headers: cors, contentType: 'application/json', body: /1700000000000000042/.test(r.request().url()) ? fs.readFileSync(path.join(FX, 'fxtwitter-video.json')) : /1700000000000000077/.test(r.request().url()) ? JSON.stringify(GIF) : /1700000000000000088/.test(r.request().url()) ? JSON.stringify(QUOTE) : JSON.stringify(PHOTOS) }));
  await p.route('https://public.api.bsky.app/**', (r) => r.fulfill({ headers: cors, contentType: 'application/json', body: fs.readFileSync(path.join(FX, 'bsky-post.json')) }));
  await p.route(/pbs\.twimg\.com|cdn\.bsky\.app/, (r) => r.fulfill({ status: 404 }));
  await p.addInitScript(() => {
    const tasks = []; window.__added = [];
    window.__gdl = 0; window.kurokawaTools = { platform: 'desktop', available: true, os: 'linux', galleryList: async () => { window.__gdl++; throw new Error('gallery-dl: X needs an account'); }, ready: async () => ({}), list: async () => tasks, add: async (o) => { window.__added.push(o); return { id: 't' + window.__added.length, name: o.name || 'x', ...o }; }, pause: async () => {}, resume: async () => {}, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {}, torrentInfo: async () => null, open: async () => {}, defaultDir: async () => '/home/u/Downloads', pickDir: async () => '/x', onTasks: (cb) => { cb(tasks); return () => {}; } };
  });
  const grab = async (link) => {
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.fab'); await p.evaluate(() => { window.__added = []; });
    await p.click('.fab'); await p.locator('.fab-item', { hasText: 'Grab' }).click(); await p.waitForSelector('.sheet input[type=url]');
    await p.fill('.sheet input[type=url]', link); await p.press('.sheet input[type=url]', 'Enter'); await p.waitForSelector('.grab-row', { timeout: 10000 });
    return p.$$eval('.grab-row', (r) => r.map((x) => ({ title: x.querySelector('.result-title').textContent, sub: x.querySelector('.src')?.textContent ?? '', thumb: !!x.querySelector('.grab-thumb'), quote: !!x.querySelector('.grab-from'), on: x.querySelector('input').checked })));
  };
  // An X video (fixupx link): one row, the 1080p MP4.
  let rows = await grab('https://fixupx.com/sample_user/status/1700000000000000042?s=20');
  console.log('x video:', JSON.stringify(rows)); check('x video listed with its thumbnail', rows.length === 1 && rows[0].thumb && /1080p/.test(rows[0].title));
  await p.click('.sheet .btn.primary'); await p.waitForFunction(() => window.__added.length);
  let added = await p.evaluate(() => window.__added); console.log('added:', JSON.stringify(added.map((a) => [a.source.url, a.name])));
  check('the best MP4, named after the post', /1920x1080\/aeoVUvTgj4wHShhN\.mp4/.test(added[0].source.url) && added[0].name === 'sample_user-1700000000000000042-1.mp4');
  // An X GIF (x.com link, on a computer that has gallery-dl): the GIF's MP4 from FxTwitter, gallery-dl not asked.
  rows = await grab('https://x.com/sample_gifs/status/1700000000000000077');
  check('an x.com GIF post on a computer: the GIF, through the X reader (not gallery-dl)', rows.length === 1 && (await p.evaluate(() => window.__gdl)) === 0);
  await p.click('.sheet .btn.primary'); await p.waitForFunction(() => window.__added.length);
  added = await p.evaluate(() => window.__added);
  check('a GIF is its MP4, named as a GIF', added.length === 1 && added[0].source.url === 'https://video.twimg.com/tweet_video/GGGG.mp4' && added[0].name === 'sample_gifs-1700000000000000077-1-gif.mp4', added.map((a) => [a.source.url, a.name]));
  // A post quoting another: its own video at its best quality first, then the quoted post's photo, marked.
  rows = await grab('https://x.com/quoter/status/1700000000000000088');
  console.log('quote:', JSON.stringify(rows));
  check('the post\'s own video first, the quoted post\'s photo after it, marked', rows.length === 2 && !rows[0].quote && rows[1].quote && rows.every((r) => r.thumb));
  check('the video\'s resolution and duration shown', /1080p/.test(rows[0].sub) && /0:12/.test(rows[0].sub), rows[0].sub);
  await p.click('.sheet .btn.primary'); await p.waitForFunction(() => window.__added.length === 2);
  added = await p.evaluate(() => window.__added);
  check('the best quality by resolution, not bitrate alone', /1920x1080\/best\.mp4/.test(added[0].source.url) && added[0].name === 'quoter-1700000000000000088-1.mp4', added.map((a) => [a.source.url, a.name]));
  check('the quoted post\'s photo named after the quoted post, at its original size', added[1].source.url === 'https://pbs.twimg.com/media/QQQQ.jpg?name=orig' && added[1].name === 'quoted-1700000000000000099-1.jpg', added.map((a) => [a.source.url, a.name]));
  await p.evaluate(() => document.querySelectorAll('.sheet, .scrim').forEach((x) => x.remove()));
  // X photos (x.com link): the original size.
  rows = await grab('https://x.com/someone/status/1700000000000000001');
  check('two photos', rows.length === 2);
  await p.click('.sheet .btn.primary'); await p.waitForFunction(() => window.__added.length === 2);
  added = await p.evaluate(() => window.__added); console.log('added:', JSON.stringify(added.map((a) => [a.source.url, a.name])));
  check('photos at their original size', added[0].source.url === 'https://pbs.twimg.com/media/AAAA1111.jpg?name=orig' && added[1].source.url === 'https://pbs.twimg.com/media/BBBB2222?format=png&name=orig' && added[1].name === 'someone-1700000000000000001-2.png');
  // Bluesky: four photos.
  rows = await grab('https://bsky.app/profile/bsky.app/post/3myx7vphq3s2j');
  await p.screenshot({ path: 'shot-social.png' }); console.log('bluesky:', rows.length, rows[0]?.title); check('bluesky photos', rows.length === 4 && rows.every((r) => r.on));
  await p.click('.sheet .btn.primary'); await p.waitForFunction(() => window.__added.length === 4);
  added = await p.evaluate(() => window.__added); check('named after the post', added.every((a, i) => a.name === `bsky.app-3myx7vphq3s2j-${i + 1}.jpg` && /cdn\.bsky\.app\/img\/feed_fullsize/.test(a.source.url)));
  // The Add sheet: a post link offers its media.
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.fab'); await p.click('.fab'); await p.click('.fab-item >> nth=0'); await p.waitForSelector('.sheet textarea');
  // «Auto-grab»: the post's photos read in the Add sheet itself, ticked; Download adds them at full size (never the page).
  const pics = []; p.on('request', (r) => { if (/pbs\.twimg\.com\/media\//.test(r.url())) pics.push(r.url()); });
  await p.fill('.sheet textarea', 'https://twitter.com/someone/status/1700000000000000001'); await p.waitForSelector('.post-tile', { timeout: 6000 });
  const tiles = await p.$$eval('.post-tile', (e) => e.map((x) => x.classList.contains('on')));
  check('a post typed in the add sheet: its photos listed there, all ticked', tiles.length === 2 && tiles.every(Boolean) && !!(await p.$('.add-sheet.as-post')), tiles);
  await p.locator('.post-tile').nth(1).click(); await p.evaluate(() => { window.__added = []; });
  await p.click('.add-sheet .sheet-actions .btn.primary'); await p.waitForTimeout(600);
  added = await p.evaluate(() => window.__added);
  check('Download adds the ticked ones, at full size', added.length === 1 && added[0].source.url === 'https://pbs.twimg.com/media/AAAA1111.jpg?name=orig', added);
  check('photo tiles load a small size, never the full image', pics.length >= 2 && pics.every((u) => /name=small/.test(u)), pics);
  await p.click('.fab'); await p.click('.fab-item >> nth=0'); await p.waitForSelector('.sheet textarea');
  // The quoted post's media in the Add sheet: a group of its own, under a heading; the video's tile says 1080p · 0:12.
  await p.fill('.sheet textarea', 'https://x.com/quoter/status/1700000000000000088'); await p.waitForSelector('.post-quote-head', { timeout: 6000 });
  const groups = await p.$$eval('.post-panel .post-grid', (g) => g.map((x) => x.querySelectorAll('.post-tile').length));
  check('the quoted post\'s media in their own group, with a heading', JSON.stringify(groups) === '[1,1]' && /quoted post/.test(await p.textContent('.post-quote-head')), groups);
  check('a video tile shows its resolution and duration', (await p.textContent('.post-tile .post-meta')) === '1080p · 0:12');
  check('no page errors', !errors.filter((e) => e !== 'no page errors').length);
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });

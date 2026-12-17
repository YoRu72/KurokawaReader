// node tests/playerscrub.cjs
// The player on a phone (the Android plugin faked, a 40 s WebM made by ffmpeg and served here, nothing real reached):
// - the seek bar dragged to 95 % and held there, then back to 40 % before it is let go: not watched, no next-episode
//   card; played past 90 % afterwards: watched.
// - a pinch of 20 moves on the picture: the video's memory written once, when the fingers lift, the zoom kept.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-scrub-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '40', '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', path.join(MEDIA, 'clip.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg', '.webm': 'video/webm' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*' }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c || x === undefined ? '' : JSON.stringify(x)); if (!c) fails++; };
(async () => {
  const web = serve().listen(0); const port = web.address().port;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await br.newPage({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript((port) => {
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app' }));
    const task = { id: 'v', kind: 'http', name: 'clip.webm', source: { url: 'https://x/clip.webm' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now(), engine: 'native' };
    const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: [] }), openWith: async () => {} };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
    // (Every write of the videos' memory counted.)
    window.__memWrites = 0; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/kt\.player\.memory/.test(k)) window.__memWrites++; return set.call(this, k, v); };
  }, port);
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card');
  await p.click('.task-card button[aria-label="Play"]'); await p.waitForSelector('.kt-player video.kt-video');
  await p.waitForFunction(() => { const v = document.querySelector('.kt-video'); return v.currentTime > 0.3 && v.duration > 30; }, null, { timeout: 15000 });
  const mem = () => p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/kt\.player\.memory/.test(k)) return JSON.parse(localStorage.getItem(k))['/sdcard/Download/clip.webm'] ?? null; } return null; });

  // ---- the seek bar dragged to 95 % and held there, dragged back to 40 %, then let go (a drag counts from where
  // playback was — 5 s — and the video waits while dragged: another player's bar, seekDrag.ts)
  await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.currentTime = 5; });
  await p.waitForTimeout(300);
  const at = await p.evaluate(() => { const b = document.querySelector('.kt-seek').getBoundingClientRect(); return { y: b.top + b.height / 2, x0: b.left + b.width * 0.1, w: b.width }; });
  // (Real touches, through the browser's own input: a pointer the page can capture.)
  const cdp = await p.context().newCDPSession(p);
  const tp = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
  await tp('touchStart', [[1, at.x0, at.y]]);
  for (let i = 1; i <= 5; i++) { await tp('touchMove', [[1, at.x0 + (at.w * 0.825 * i) / 5, at.y]]); await p.waitForTimeout(60); }
  // (Held there: the place 95 %, the video waiting.)
  await p.waitForTimeout(1500);
  const held = await p.evaluate(() => ({ f: document.querySelector('.kt-video').currentTime / document.querySelector('.kt-video').duration, paused: document.querySelector('.kt-video').paused }));
  for (let i = 1; i <= 5; i++) { await tp('touchMove', [[1, at.x0 + at.w * 0.825 - ((at.w * 0.55) * i) / 5, at.y]]); await p.waitForTimeout(60); }
  await tp('touchEnd', []); await p.waitForTimeout(800);
  const m1 = await mem(); const t1 = await p.evaluate(() => document.querySelector('.kt-video').currentTime / document.querySelector('.kt-video').duration);
  ok('the bar dragged to 95 % and held (the video waiting there), dragged back to 40 %: not watched', held.f > 0.9 && held.paused && !m1?.watched && t1 < 0.6, { held, t1, m1 });
  ok('…and no next-episode card', !(await p.$('.kt-next')));
  // ---- played past 90 %: watched
  await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.currentTime = v.duration * 0.91; void v.play(); });
  await p.waitForFunction(() => document.querySelector('.kt-video').currentTime / document.querySelector('.kt-video').duration > 0.93, null, { timeout: 10000 });
  await p.waitForTimeout(300);
  ok('played past 90 %: watched', !!(await mem())?.watched);

  // ---- a pinch of 20 moves: one write of the memory, when the fingers lift
  await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 10; });
  await p.waitForTimeout(400);
  const c = await p.evaluate(() => { const r = document.querySelector('.kt-stage').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.35 }; });
  // (Above the middle: the paused video's big play button is there.)
  await tp('touchStart', [[1, c.x - 40, c.y], [2, c.x + 40, c.y]]);
  await p.waitForTimeout(80);
  const before = await p.evaluate(() => window.__memWrites);
  for (let i = 1; i <= 20; i++) await tp('touchMove', [[1, c.x - 40 - i * 4, c.y], [2, c.x + 40 + i * 4, c.y]]);
  await p.waitForTimeout(50);
  const during = (await p.evaluate(() => window.__memWrites)) - before;
  await tp('touchEnd', []);
  await p.waitForTimeout(100);
  const after = (await p.evaluate(() => window.__memWrites)) - before; const z = (await mem())?.zoom;
  ok('pinch: the memory not written while the fingers move', during === 0, { during });
  ok('pinch: written once when they lift, the zoom kept', after === 1 && z > 1.2, { after, z });

  ok('no page errors', errors.length === 0, errors);
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

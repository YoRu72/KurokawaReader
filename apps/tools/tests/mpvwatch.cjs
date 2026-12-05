// node tests/mpvwatch.cjs — PLY2 G: the player's time, length, play/pause and track list come from mpv even when its
// property events are lost. On a stubbed phone (mpv) the file loads but NO property event arrives (the recording's
// «0:00 / --:-- / play button while the picture runs / No subtitles»): the player reads them back after the load
// (time, duration, pause, track-list, sid), and a watchdog notices the place moving while the screen does not and
// reads again within ~1 s.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 200000).unref();

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(() => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
    // (mpv's real state, readable on demand — its events are never sent.)
    window.__mpv = { 'time-pos': '30.000000', duration: '1420.000000', pause: 'no', sid: '1', 'secondary-sid': 'no', 'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic', selected: true }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English' }]) };
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
      mpvOpen: async () => { setTimeout(() => window.__emit('mpv', { event: 'loaded' }), 100); }, mpvSet: async () => undefined, mpvCommand: async () => undefined, mpvClose: async () => undefined,
      mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
      localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
  await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(1500);
  const ui = () => p.evaluate(() => ({ time: [...document.querySelectorAll('.kt-time')].map((x) => x.textContent).join(' / '), play: document.querySelector('.kt-play')?.getAttribute('aria-label') ?? '' }));
  let u = await ui(); console.log('ui:', JSON.stringify(u));
  ok('after the load: the time read back (0:30, not 0:00)', /0?:30/.test(u.time), u);
  ok('after the load: the length read back (23:40, not --:--)', /23:40/.test(u.time) && !/[-–]{1,2}:[-–]{2}/.test(u.time), u);
  ok('after the load: playing shown (the button offers Pause)', /pause/i.test(u.play), u);
  await p.evaluate(() => { window.__mpv['time-pos'] = '35.000000'; }); await p.waitForTimeout(1600);
  u = await ui(); ok('watchdog: the place moved in mpv, the screen follows within ~1 s', /0?:35/.test(u.time), u);
  await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle/i.test(x.getAttribute('aria-label') || ''))?.click());
  await p.waitForSelector('.sheet', { timeout: 5000 }); await p.waitForTimeout(300);
  const sh = await p.evaluate(() => document.querySelector('.sheet').textContent);
  ok('the track sheet lists what mpv reports (Arabic, English), Arabic on', /Arabic/.test(sh) && /English/.test(sh) && !/No subtitles/.test(sh) && (await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subrow')].some((r) => /Arabic/.test(r.textContent) && r.querySelector('input')?.checked))), sh.slice(0, 200));
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();

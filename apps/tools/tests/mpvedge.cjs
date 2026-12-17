// node tests/mpvedge.cjs — the phone player's mpv edges (stubbed mpv): a file mpv refuses («start» then «end», never
// «loaded») is an error — recovery's software retry opens it again —, not a spinner for ever; each new file sends the
// place's rate (the last player may have left it at the hidden controls' 500 ms); a seek mpv refuses ends (no ring left);
// a stream that stops short (eof at 1:40 of 23:40) is asked again at the last good place, never the episode's end; one
// close of the player tells mpv once (a second close reached the next file's open on Android).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist');
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 200000).unref();

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(() => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
    window.__mpv = { 'paused-for-cache': 'no', 'video-params/w': '1920', 'video-params/h': '1080', 'time-pos': '30.000000', duration: '1420.000000', pause: 'no', sid: 'no', 'secondary-sid': 'no', 'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }]) };
    // (What the next open does: «refuse» — mpv starts the file and gives up —, else it loads.)
    window.__next = 'refuse'; window.__seekFails = false;
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => { listeners[ev] = (listeners[ev] || []).filter((x) => x !== fn); } }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
      mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); const how = window.__next; window.__next = 'load';
        setTimeout(() => { window.__emit('mpv', { event: 'start' }); if (how === 'refuse') { window.__emit('mpv', { log: 'cplayer: Failed to recognize file format.' }); window.__emit('mpv', { event: 'end' }); } else window.__emit('mpv', { event: 'loaded' }); }, 100); },
      mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); },
      mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); if (o.args[0] === 'seek' && window.__seekFails) throw new Error('Cannot seek in this stream'); },
      mpvClose: async () => { window.__calls.push(['close']); }, mpvTimeRate: async (o) => { window.__calls.push(['rate', o.ms]); },
      mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
      localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
  await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 });
  const calls = () => p.evaluate(() => window.__calls);
  const opens = async () => (await calls()).filter((c) => c[0] === 'open');
  // (1) Refused: an error after the moment's wait, then recovery's retry in software — a second open.
  await p.waitForFunction(() => window.__calls.filter((c) => c[0] === 'open').length >= 2, null, { timeout: 8000 }).catch(() => undefined);
  let o = await opens(); ok('a file mpv refuses is an error: opened again (software decoding)', o.length >= 2 && o[1][2].hwdec === 'no', o.map((x) => x[2]));
  let c = await calls(); const first = c.findIndex((x) => x[0] === 'open'); const second = c.findIndex((x, i) => i > first && x[0] === 'open');
  ok('…the first player closed once (mpv told once)', c.slice(first, second).filter((x) => x[0] === 'close').length === 1, c.slice(first, second));
  await p.waitForTimeout(800); c = await calls();
  ok('each open sends the place\'s rate (200 ms, the controls shown)', c.slice(second).some((x) => x[0] === 'rate' && x[1] === 200), c.slice(second));
  // (2) A seek mpv refuses: no ring left.
  await p.evaluate(() => { window.__seekFails = true; document.querySelector('.kt-mpv-video').currentTime = 600; }); await p.waitForTimeout(300);
  ok('a seek mpv refuses ends: not waiting, not seeking', await p.evaluate(() => { const v = document.querySelector('.kt-mpv-video'); return !v.ktWaiting && !v.seeking; }));
  await p.evaluate(() => { window.__seekFails = false; });
  // (3) A stream stopping short: eof at 100 s of 1420 s. The player left (Back), a stream opened as another app hands one over.
  const closes = async () => (await calls()).filter((x) => x[0] === 'close').length; const cl0 = await closes();
  await p.click('.kt-player .kt-top button[data-icon="back"], .kt-player .kt-top button[aria-label="Back"]').catch(() => undefined); await p.waitForTimeout(800);
  ok('Back: mpv told to close once', (await closes()) - cl0 === 1, (await closes()) - cl0);
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: 'http://127.0.0.1:9/ep04.mkv', name: 'Ep 04' } })));
  await p.waitForFunction(() => window.__calls.filter((c) => c[0] === 'open').at(-1)?.[1] === 'http://127.0.0.1:9/ep04.mkv', null, { timeout: 15000 }).catch(() => undefined);
  await p.waitForTimeout(1500); const before = (await opens()).length; const url = (await opens()).at(-1)[1];
  await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1420 }); e('mpv', { prop: 'pause', value: false }); for (let s = 90; s <= 100; s++) e('mpv', { prop: 'time-pos', value: s }); window.__mpv['time-pos'] = '100'; });
  await p.waitForTimeout(2500); await p.evaluate(() => window.__emit('mpv', { prop: 'eof-reached', value: true }));
  await p.waitForTimeout(1500); o = await opens();
  ok('a stream ended at 1:40 of 23:40: asked again at the last good place (not the end)', url === 'http://127.0.0.1:9/ep04.mkv' && o.length === before + 1 && Number(o.at(-1)[2].start) > 1, { url, opens: o.slice(before - 1).map((x) => [x[1], x[2].start]) });
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `mpvedge: ${fails} FAILED` : 'mpvedge: all passed'); process.exit(fails ? 1 : 0);
})();

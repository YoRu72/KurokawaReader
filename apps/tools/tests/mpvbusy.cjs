// node tests/mpvbusy.cjs — Tools 0.26.7: the phone player's «waiting» ring (stubbed mpv). Paused with the data there:
// nothing. Paused for cache for 300 ms: nothing (no flicker). For 2 s: the ring after ~0.4 s, placed above the subtitle
// zone (the lower part of the picture), no words drawn. A seek while paused: the ring until playback restarts, then gone
// at once although the picture stays paused.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist');
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 200000).unref();

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(() => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
    // (mpv's real state, readable on demand — its events are never sent.)
    window.__mpv = { 'paused-for-cache': 'no', 'video-params/w': '1920', 'video-params/h': '1080', 'time-pos': '30.000000', duration: '1420.000000', pause: 'no', sid: '1', 'secondary-sid': 'no', 'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic', selected: true }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English' }]) };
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
  const st = () => p.evaluate(() => {
    const c = document.querySelector('.kt-centre'); const cr = c.getBoundingClientRect(); const a = getComputedStyle(c, '::after');
    const busy = c.classList.contains('busy') && a.content !== 'none' && a.display !== 'none';
    const ring = busy ? { top: cr.top + parseFloat(a.top), left: cr.left + parseFloat(a.left), w: parseFloat(a.width), h: parseFloat(a.height) } : null;
    const root = document.querySelector('.kt-player'); const cs = getComputedStyle(root); const vt = parseFloat(cs.getPropertyValue('--vr-t')) || 0, vh = parseFloat(cs.getPropertyValue('--vr-h')) || 0;
    const stage = root.getBoundingClientRect();
    const vtop = stage.top + vt + vh * 0.6; const words = [...document.querySelectorAll('.kt-wait')].filter((e) => { const r = e.getBoundingClientRect(); return !e.hidden && r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden' && r.bottom > vtop; }).map((e) => e.textContent);
    return { busy, ring, subTop: stage.top + vt + vh * 0.6, picTop: stage.top + vt, picBottom: stage.top + vt + vh, words };
  });
  const emit = (d) => p.evaluate((x) => { if (x.prop) window.__mpv[x.prop] = typeof x.value === 'boolean' ? (x.value ? 'yes' : 'no') : String(x.value); window.__emit('mpv', x); }, d);
  await emit({ prop: 'pause', value: true }); await emit({ prop: 'paused-for-cache', value: false }); await p.waitForTimeout(800);
  let s = await st(); ok('paused, the data there: no ring, no words over the subtitles', !s.busy && !s.words.length, s);
  await emit({ prop: 'pause', value: false });
  await emit({ prop: 'paused-for-cache', value: true }); await p.waitForTimeout(300); const s1 = await st(); await emit({ prop: 'paused-for-cache', value: false }); await p.waitForTimeout(400); const s2 = await st();
  ok('paused for cache for 300 ms: no ring (no flicker)', !s1.busy && !s2.busy, [s1.busy, s2.busy]);
  await emit({ prop: 'paused-for-cache', value: true }); await p.waitForTimeout(250); const s3 = await st(); await p.waitForTimeout(1750); const s4 = await st(); if (process.env.KT_SHOTS) await p.screenshot({ path: path.join(process.env.KT_SHOTS, 'buffering-ring-en-412.png') });
  ok('paused for cache for 2 s: not at once, the ring after the delay', !s3.busy && s4.busy, [s3.busy, s4.busy]);
  ok(`…the ring sits in the picture above the subtitle zone (ring ${s4.ring && Math.round(s4.ring.top + s4.ring.h)} ≤ ${Math.round(s4.subTop)})`, !!s4.ring && s4.ring.top >= s4.picTop - 1 && s4.ring.top + s4.ring.h <= s4.subTop, s4);
  ok('…no words drawn over the subtitle zone', s4.words.length === 0, s4.words);
  await emit({ prop: 'paused-for-cache', value: false }); await p.waitForTimeout(100); s = await st(); ok('the data comes: the ring goes at once', !s.busy, s);
  // A seek while paused: the ring until mpv's playback-restart, then gone though still paused.
  await emit({ prop: 'pause', value: true }); await p.waitForTimeout(200);
  await p.evaluate(() => { document.querySelector('.kt-mpv-video').currentTime = 600; }); await emit({ prop: 'seeking', value: true }); await p.waitForTimeout(900);
  const s5 = await st(); await emit({ prop: 'seeking', value: false }); await p.waitForTimeout(150); const s5b = await st(); await emit({ event: 'restart' }); await emit({ prop: 'time-pos', value: 600 }); await p.waitForTimeout(150); const s6 = await st();
  ok('seek while paused: the ring while it seeks', s5.busy, s5); ok('…still there until playback restarts', s5b.busy, s5b);
  ok('…gone at once after playback-restart (still paused)', !s6.busy && !s6.words.length, s6);
  await p.waitForTimeout(2500); s = await st(); ok('…and does not come back (the watchdog reads the state back)', !s.busy, s);
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `mpvbusy: ${fails} FAILED` : 'mpvbusy: all passed'); process.exit(fails ? 1 : 0);
})();
